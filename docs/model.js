'use strict';
/* Pravidla CRM: číslování, stavy, převod poptávky, vyhledávání. Bez vazby na stránku, aby šla testovat. */
(function (root) {
  const SECTIONS = {
    poptavka: { label: 'Poptávky', short: 'Poptávky', one: 'Poptávka', add: 'Nová poptávka', path: 'poptavky' },
    zakazka: { label: 'Zakázky', short: 'Zakázky', one: 'Zakázka', add: 'Nová zakázka', path: 'zakazky' },
    horrman: { label: 'Zakázky Hörmann', short: 'Hörmann', one: 'Zakázka Hörmann', add: 'Nová zakázka Hörmann', path: 'hormann' },
    servis: { label: 'Servis', short: 'Servis', one: 'Servis', add: 'Nový servis', path: 'servis' },
  };
  const CATEGORIES = { vnitrni: 'Vnitřní stínění', venkovni: 'Venkovní stínění', vrata: 'Vrata', ostatni: 'Ostatní' };
  const SUBTYPES = { montaz: 'Montáž', servis: 'Servis' };
  const METHODS = { hotove: 'Hotově', prevod: 'Převodem', karta: 'Kartou' };
  const JOB_STEPS = {
    zamereno: 'Zaměřeno', objednano: 'Objednáno', fap: 'Faktura od dodavatele', montaz: 'Namontováno',
    fav: 'Faktura vystavena', zaplaceno: 'Zaplaceno od zákazníka', dokonceno: 'Dokončeno',
  };
  const STEPS = {
    poptavka: { kontakt: 'Zákazník kontaktován', zamereno: 'Zaměřeno', nabidka: 'Nabídka odeslána' },
    zakazka: JOB_STEPS,
    horrman: JOB_STEPS,
    servis: {
      zamereno: 'Zaměřeno', objednano: 'Objednáno', fap: 'Faktura od dodavatele',
      fav: 'Faktura vystavena', zaplaceno: 'Zaplaceno od zákazníka', dokonceno: 'Hotovo',
    },
  };

  class UserError extends Error {}

  const pad = (n, len = 2) => String(n).padStart(len, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = (plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); return iso(d); };
  const thisYear = () => new Date().getFullYear();
  /** Malá písmena bez diakritiky, aby „zaluzie“ našlo „Žaluzie“. */
  const fold = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  /** 2026-11-04 → 4. 11. (rok jen když není letošní) */
  function d(date) {
    if (!date) return '';
    const [y, m, day] = date.slice(0, 10).split('-').map(Number);
    return `${day}. ${m}.` + (y === thisYear() ? '' : ` ${y}`);
  }
  const kc = (n) => `${String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0')}\u00a0Kč`;

  function emptyState() {
    const s = {
      version: 1, lastId: 0, me: 0,
      settings: { last: { zakazka: 0, horrman: 0, servis: 0 }, lastYear: thisYear(), yearly: true },
      users: [], suppliers: [], cases: [],
    };
    const people = [['Patrik', 'P', '#3d5a80', false], ['Montér A', 'A', '#8a5a00', true], ['Montér B', 'B', '#c2410c', true],
      ['Montér G', 'G', '#b0307a', true], ['Montér M', 'M', '#2f7d32', true], ['Montér V', 'V', '#1f6fa8', true]];
    for (const [name, mark, color, installer] of people) s.users.push({ id: newId(s), name, mark, color, installer, active: true });
    s.me = s.users[0].id;
    for (const name of ['Alfa', 'Alupra', 'Climax', 'Hörmann', 'Suys', 'Trido']) s.suppliers.push({ id: newId(s), name, phone: '', email: '', note: '', active: true });
    return s;
  }
  const newId = (s) => ++s.lastId;

  /* ---------- Čísla ---------- */

  function formatNumber(section, year, seq) {
    const yy = pad(year % 100);
    const letter = { poptavka: 'P', horrman: 'H', servis: 'S' }[section];
    if (letter) return `${letter}${yy}-${pad(seq, 3)}`;
    return year === thisYear() ? String(seq) : `${seq}/${yy}`;
  }
  const numberOf = (c) => (c.section === 'poptavka' ? formatNumber('poptavka', c.inqYear, c.inqSeq) : formatNumber(c.section, c.year, c.seq));

  function nextSeq(s, section, year) {
    if (section === 'poptavka') return 1 + Math.max(0, ...s.cases.filter((c) => c.inqYear === year).map((c) => c.inqSeq));
    const yearly = section !== 'zakazka' || s.settings.yearly;
    const used = s.cases.filter((c) => c.section === section && (!yearly || c.year === year)).map((c) => c.seq);
    const last = !yearly || s.settings.lastYear === year ? s.settings.last[section] : 0;
    return 1 + Math.max(0, last, ...used);
  }

  /** „508“, „508/26“ nebo „H26-130“ → [rok, pořadí] */
  function parseNumber(section, text, year) {
    const t = text.toUpperCase().replace(/\s/g, '');
    const letter = { poptavka: 'P', horrman: 'H', servis: 'S' }[section];
    const m = letter ? t.match(new RegExp(`^(?:${letter}(\\d\\d)-)?(\\d{1,6})$`)) : t.match(/^()(\d{1,6})(?:\/(\d\d))?$/);
    if (!m) throw new UserError(`Číslo „${text}“ nemá správný tvar.`);
    const yy = m[1] || m[3];
    return [yy ? 2000 + Number(yy) : year, Number(m[2])];
  }

  /* ---------- Záznamy ---------- */

  function find(s, id) {
    const c = s.cases.find((x) => x.id === Number(id) && !x.deleted);
    if (!c) throw new UserError('Záznam neexistuje.');
    return c;
  }

  function log(s, c, text, kind = 'zmena') {
    const n = new Date();
    c.events.unshift({ user: s.me, kind, text, at: `${iso(n)} ${pad(n.getHours())}:${pad(n.getMinutes())}` });
  }

  /** Založí nebo upraví záznam. Prázdné číslo znamená přidělit další volné. */
  function saveCase(s, id, section, data, number = '') {
    const old = id ? find(s, id) : null;
    const [y, q] = section === 'poptavka' ? ['inqYear', 'inqSeq'] : ['year', 'seq'];
    const year = old ? old[y] : Number(data.receivedOn.slice(0, 4));
    const num = {};
    if (number && !(old && number === numberOf(old))) {
      const [ny, nq] = parseNumber(section, number, year);
      if (s.cases.some((c) => c !== old && (section === 'poptavka' || c.section === section) && c[y] === ny && c[q] === nq)) {
        throw new UserError(`Číslo ${formatNumber(section, ny, nq)} už je použité.`);
      }
      Object.assign(num, { [y]: ny, [q]: nq });
    } else if (!old) {
      Object.assign(num, { [y]: year, [q]: nextSeq(s, section, year) });
    }
    if (old) {
      Object.assign(old, data, num);
      log(s, old, 'Upraveny údaje');
      return old;
    }
    const c = {
      id: newId(s), section, category: 'ostatni', subtype: '', customer: '', contact: '', phone: '', email: '', address: '', description: '',
      plannedOn: '', plannedTime: '', price: null, invoiceNo: '', cancelled: false, deleted: false,
      users: [], steps: {}, items: [], purchases: [], payments: [], photos: [], events: [], ...data, ...num,
    };
    s.cases.push(c);
    log(s, c, SECTIONS[section].add);
    return c;
  }

  /** Z poptávky zakázka, nebo přesun zakázky do jiné sekce. Vše vyplněné zůstává. */
  function convert(s, id, target) {
    const c = find(s, id);
    if (!SECTIONS[target] || target === 'poptavka') throw new UserError('Vyberte, kam se má záznam převést.');
    if (c.section === target) return c;
    const from = `${SECTIONS[c.section].one} ${numberOf(c)}`;
    const year = thisYear();
    const seq = nextSeq(s, target, year);
    Object.assign(c, { section: target, year, seq, cancelled: false });
    log(s, c, `${from} → ${SECTIONS[target].one} ${numberOf(c)}`);
    syncPurchases(s, c);
    return c;
  }

  function setStep(s, c, step, date) {
    const label = STEPS[c.section][step];
    if (!label) throw new UserError('Neznámý krok.');
    if (!date) {
      delete c.steps[step];
      log(s, c, `Zrušen krok: ${label}`);
      return;
    }
    c.steps[step] = date;
    if (step === 'objednano') c.purchases.forEach((p) => { p.orderedOn ||= date; });
    log(s, c, `${label} ${d(date)}`);
  }

  /** Odškrtne objednávku a fakturu dodavatele, až když je mají všechny nákupy. Nikdy nic neruší. */
  function syncPurchases(s, c) {
    if (c.section === 'poptavka' || !c.purchases.length) return;
    const latest = (k) => c.purchases.map((p) => p[k]).sort().at(-1);
    if (!c.steps.objednano && c.purchases.every((p) => p.orderedOn)) setStep(s, c, 'objednano', latest('orderedOn'));
    if (!c.steps.fap && c.purchases.every((p) => p.invoiceNo)) setStep(s, c, 'fap', latest('invoiceOn') || today());
  }

  function addPayment(s, c, { date, amount, method, note = '' }) {
    c.payments.push({ id: newId(s), date, amount, method, note });
    log(s, c, `Platba ${kc(amount)}, ${METHODS[method].toLowerCase()}${note ? `, ${note}` : ''}`);
  }
  const paid = (c) => c.payments.reduce((sum, p) => sum + p.amount, 0);

  function status(c) {
    if (c.cancelled) return ['Zrušeno', 'off'];
    const defs = STEPS[c.section];
    if (defs.dokonceno && c.steps.dokonceno) return c.steps.zaplaceno ? [defs.dokonceno, 'done'] : [`${defs.dokonceno}, nezaplaceno`, 'warn'];
    const last = Object.keys(defs).filter((k) => c.steps[k]).at(-1);
    return last ? [defs[last], 'run'] : ['Nové', 'new'];
  }

  /* ---------- Seznamy ---------- */

  const job = (c) => c.section !== 'poptavka' && !c.cancelled;
  const open = (c) => !c.cancelled && !c.steps.dokonceno;
  function filters(section) {
    if (section === 'poptavka') {
      const inq = (c) => c.section === 'poptavka' && !c.cancelled;
      return {
        aktivni: ['Otevřené', inq],
        zamerit: ['K zaměření', (c) => inq(c) && !c.steps.zamereno],
        nabidka: ['Čeká na nabídku', (c) => inq(c) && c.steps.zamereno && !c.steps.nabidka],
        prevedene: ['Převedené na zakázku', (c) => c.section !== 'poptavka' && c.inqSeq],
        zrusene: ['Zrušené', (c) => c.section === 'poptavka' && c.cancelled],
      };
    }
    return {
      aktivni: ['Rozpracované', open],
      objednat: ['Čeká na objednání', (c) => job(c) && open(c) && !c.steps.objednano],
      fap: ['Čeká na fakturu dodavatele', (c) => job(c) && open(c) && c.steps.objednano && !c.steps.fap],
      fakturovat: ['K fakturaci', (c) => job(c) && (c.steps.montaz || c.steps.dokonceno) && !c.steps.fav && !c.steps.zaplaceno],
      nezaplaceno: ['Nezaplaceno', (c) => job(c) && (c.steps.fav || c.steps.montaz || c.steps.dokonceno) && !c.steps.zaplaceno],
      hotove: ['Dokončené', (c) => job(c) && c.steps.dokonceno],
      zrusene: ['Zrušené', (c) => c.cancelled],
      vse: ['Vše', () => true],
    };
  }

  function haystack(s, c) {
    const sup = (id) => s.suppliers.find((x) => x.id === id)?.name;
    return fold([numberOf(c), c.seq, c.inqSeq && formatNumber('poptavka', c.inqYear, c.inqSeq), c.customer, c.contact, c.phone.replace(/\s/g, ''),
      c.email, c.address, c.description, c.invoiceNo, ...c.items.flatMap((i) => [i.name, i.place, i.note]),
      ...c.purchases.flatMap((p) => [sup(p.supplier), p.invoiceNo])].join(' '));
  }

  /** Hledání bez zvoleného stavu prochází všechno, i dokončené. */
  function search(s, section, f = {}) {
    const words = fold(f.q).split(/\s+/).filter(Boolean);
    const defs = filters(section);
    const test = defs[f.stav]?.[1] ?? (words.length ? () => true : defs.aktivni[1]);
    const inCategory = (x) => x.category === f.kat && (f.kat !== 'vrata' || !f.typ || x.subtype === f.typ);
    return s.cases.filter((c) => {
      if (c.deleted || !test(c)) return false;
      if (section && c.section !== section && !(section === 'poptavka' && f.stav === 'prevedene')) return false;
      if (f.kat && !inCategory(c) && !c.items.some(inCategory)) return false;
      if (f.kdo && !c.users.includes(Number(f.kdo))) return false;
      if (f.dod && !c.purchases.some((p) => p.supplier === Number(f.dod))) return false;
      if (!words.length) return true;
      const hay = haystack(s, c);
      return words.every((w) => hay.includes(w));
    }).sort((a, b) => (section
      ? (b.year ?? b.inqYear) - (a.year ?? a.inqYear) || (b.seq ?? b.inqSeq) - (a.seq ?? a.inqSeq)
      : b.receivedOn.localeCompare(a.receivedOn) || b.id - a.id));
  }

  /** Vymyšlené záznamy na vyzkoušení. */
  function addSamples(s) {
    const user = (mark) => s.users.find((u) => u.mark === mark)?.id;
    const supplier = (name) => s.suppliers.find((x) => x.name === name)?.id;
    const add = (section, category, subtype, customer, phone, address, description, who, planned, sup) => {
      const c = saveCase(s, 0, section, {
        category, subtype, customer, phone, address, description, receivedOn: today(), plannedOn: planned === null ? '' : today(planned),
        users: who.split('').map(user).filter(Boolean),
      });
      if (sup && supplier(sup)) c.purchases.push({ id: newId(s), supplier: supplier(sup), orderedOn: '', invoiceNo: '', invoiceOn: '', note: '' });
      return c;
    };
    const item = (c, category, name, place, width, height, qty = 1, note = '', subtype = '') =>
      c.items.push({ id: newId(s), category, subtype, name, place, width, height, qty, note });
    let c = add('poptavka', 'vnitrni', '', 'Jana Ukázková', '601 000 001', 'Vzorová 12, Tábor', 'Plisé do dvou oken v kuchyni, barva krémová.', 'B', 0, 'Climax');
    item(c, 'vnitrni', 'Plisé', 'kuchyň, levé okno', 900, 1400, 1, 'Ovládání dole.');
    item(c, 'vnitrni', 'Plisé', 'kuchyň, pravé okno', 1200, 1400);
    convert(s, c.id, 'zakazka');
    setStep(s, c, 'zamereno', today(-9));
    setStep(s, c, 'objednano', today(-7));
    addPayment(s, c, { date: today(-7), amount: 5000, method: 'hotove', note: 'záloha' });
    c.price = 12400;
    add('poptavka', 'venkovni', '', 'Karel Příklad', '601 000 002', 'Ukázková 5, Písek', 'Venkovní žaluzie, 3 okna, zaměřit.', 'V', 1);
    add('poptavka', 'ostatni', '', 'Eva Zkušební', '601 000 003', '', 'Sítě do oken.', '', null);
    c = add('horrman', 'vrata', 'montaz', 'Vzorová stavební s.r.o.', '601 000 004', 'Testovací 8, Milevsko', 'Sekční garážová vrata.', 'MG', 3, 'Hörmann');
    item(c, 'vrata', 'Sekční vrata', 'garáž', 2500, 2125, 1, '', 'montaz');
    add('servis', 'vrata', 'servis', 'Petr Zkouška', '601 000 005', 'Příkladná 3, Bechyně', 'Vrata nejdou zavřít.', 'M', -2);
    c = add('zakazka', 'venkovni', '', 'Ukázka a.s.', '601 000 006', 'Vzor 1, Benešov', 'Screenové rolety.', 'A', -1, 'Alfa');
    setStep(s, c, 'objednano', today(-20));
    setStep(s, c, 'montaz', today(-1));
    setStep(s, c, 'dokonceno', today(-1));
  }

  const api = {
    SECTIONS, CATEGORIES, SUBTYPES, METHODS, STEPS, UserError, today, d, kc, fold, emptyState, newId, formatNumber, numberOf, nextSeq,
    find, log, saveCase, convert, setStep, syncPurchases, addPayment, paid, status, filters, search, addSamples,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.CRM = api;
})(globalThis);

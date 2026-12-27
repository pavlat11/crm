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
    zamereno: 'Zaměřeno', objednano: 'Objednáno', fap: 'Faktura od dodavatele', termin: 'Termín montáže', montaz: 'Namontováno',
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
      // Přeplánovaná montáž: krok drží stejné datum jako termín záznamu.
      if (old.steps.termin && old.plannedOn) old.steps.termin = old.plannedOn;
      else delete old.steps.termin;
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
      if (step === 'termin') Object.assign(c, { plannedOn: '', plannedTime: '' });
      log(s, c, `Zrušen krok: ${label}`);
      return;
    }
    c.steps[step] = date;
    if (step === 'termin') c.plannedOn = date;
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
    if (last === 'termin') return [`Montáž ${d(c.steps.termin)}`, 'plan'];
    return last ? [defs[last], 'run'] : ['Nové', 'new'];
  }

  /* ---------- Seznamy ---------- */

  const job = (c) => c.section !== 'poptavka' && !c.cancelled;
  const install = (c) => job(c) && open(c) && c.section !== 'servis' && !c.steps.montaz;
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
    const all = {
      aktivni: ['Rozpracované', open],
      objednat: ['Čeká na objednání', (c) => job(c) && open(c) && !c.steps.objednano],
      fap: ['Čeká na fakturu dodavatele', (c) => job(c) && open(c) && c.steps.objednano && !c.steps.fap],
      planovat: ['Domluvit montáž', (c) => install(c) && c.steps.fap && !c.steps.termin],
      montaz: ['Montáž naplánovaná', (c) => install(c) && c.steps.termin],
      fakturovat: ['K fakturaci', (c) => job(c) && (c.steps.montaz || c.steps.dokonceno) && !c.steps.fav && !c.steps.zaplaceno],
      nezaplaceno: ['Nezaplaceno', (c) => job(c) && (c.steps.fav || c.steps.montaz || c.steps.dokonceno) && !c.steps.zaplaceno],
      hotove: ['Dokončené', (c) => job(c) && c.steps.dokonceno],
      zrusene: ['Zrušené', (c) => c.cancelled],
      vse: ['Vše', () => true],
    };
    if (section === 'servis') { delete all.planovat; delete all.montaz; }
    return all;
  }

  /** Všechen text záznamu po polích: [kde, text]. Z historie jen ručně psané poznámky, ne automatické zápisy. */
  function texts(s, c) {
    const sup = (id) => s.suppliers.find((x) => x.id === id)?.name;
    const user = (id) => s.users.find((x) => x.id === id)?.name;
    const kind = (x) => [CATEGORIES[x.category], SUBTYPES[x.subtype]].filter(Boolean).join(' ');
    return [
      ['Číslo', [numberOf(c), c.inqSeq && formatNumber('poptavka', c.inqYear, c.inqSeq)].filter(Boolean).join(' ')],
      ['Zákazník', c.customer], ['Kontaktní osoba', c.contact], ['Telefon', c.phone], ['E-mail', c.email], ['Adresa', c.address],
      ['Požadavek', c.description], ['Sekce', SECTIONS[c.section].one], ['Kategorie', kind(c)], ['Stav', status(c)[0]],
      ['Vydaná faktura', c.invoiceNo], ['Termín', c.plannedOn && d(c.plannedOn)], ['Cena', c.price ? String(c.price) : ''],
      ...c.users.map((id) => ['Montér', user(id)]),
      ...c.items.flatMap((i) => [['Produkt', [i.name, i.place].filter(Boolean).join(', ')], ['Kategorie', kind(i)],
        ['Rozměr', i.width || i.height ? `${i.width ?? '?'} × ${i.height ?? '?'}` : ''], ['Poznámka k produktu', i.note]]),
      ...c.purchases.flatMap((p) => [['Dodavatel', sup(p.supplier)], ['Faktura dodavatele', p.invoiceNo], ['Poznámka k objednávce', p.note]]),
      ...c.payments.flatMap((p) => [['Platba', String(p.amount)], ['Poznámka k platbě', p.note]]),
      ...c.events.filter((e) => e.kind === 'poznamka').map((e) => ['Poznámka', e.text]),
    ].filter(([, t]) => t);
  }
  const wordsOf = (q) => fold(q).split(/\s+/).filter(Boolean);
  const haystack = (s, c) => fold([...texts(s, c).map(([, t]) => t), c.phone.replace(/\s/g, '')].join(' '));

  /** Hledání bez zvoleného stavu prochází všechno, i dokončené. */
  function search(s, section, f = {}) {
    const words = wordsOf(f.q);
    const exact = (c) => (words.length === 1 && fold(numberOf(c)) === words[0] ? 1 : 0);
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
    }).sort((a, b) => exact(b) - exact(a) || (section
      ? (b.year ?? b.inqYear) - (a.year ?? a.inqYear) || (b.seq ?? b.inqSeq) - (a.seq ?? a.inqSeq)
      : b.receivedOn.localeCompare(a.receivedOn) || b.id - a.id));
  }

  /* Vymyšlené záznamy na vyzkoušení. Telefony 601 000 xxx a firmy „Vzor“ či „Ukázka“ nejsou skutečné. */
  const SAMPLE_NAMES = ['Jana Ukázková', 'Karel Příklad', 'Eva Zkušební', 'Petr Zkouška', 'Vzorová stavební s.r.o.', 'Ukázka a.s.', 'Lenka Testová', 'Milan Vzorek',
    'Hana Příkladová', 'Autoservis Ukázka', 'Tomáš Modelový', 'Alena Cvičná', 'Základní škola Vzorov', 'Josef Pokusný', 'Ivana Názorná', 'Penzion Příklad',
    'Radek Vzorný', 'Zemědělské družstvo Vzorov', 'Marie Zkušená', 'David Ukázka', 'Truhlárna Vzorek', 'Monika Příkladná', 'Bytové družstvo Ukázka', 'Pavel Testovací',
    'Zdeňka Vzorová', 'Sklad Příklad s.r.o.', 'Ondřej Zkušební', 'Věra Modelová'];
  const SAMPLE_TOWNS = ['Tábor', 'Písek', 'Milevsko', 'Bechyně', 'Soběslav', 'Sezimovo Ústí', 'Planá nad Lužnicí', 'Mladá Vožice', 'Chýnov', 'Benešov'];
  const SAMPLE_STREETS = ['Vzorová', 'Ukázková', 'Příkladná', 'Testovací', 'Zkušební'];
  const SAMPLE_PLACES = ['kuchyň', 'obývací pokoj', 'ložnice', 'dětský pokoj', 'pracovna', 'koupelna'];
  // [kategorie, typ, produkt, požadavek, dodavatelé, šířka, výška, cena za kus]
  const SAMPLE_GOODS = [
    ['vnitrni', '', 'Plisé', 'Plisé do oken, barva krémová.', 'Climax', 900, 1400, 2900],
    ['vnitrni', '', 'Horizontální žaluzie', 'Žaluzie do plastových oken, bílé.', 'Climax', 1200, 1350, 1100],
    ['venkovni', '', 'Venkovní žaluzie Z90', 'Venkovní žaluzie na motor, antracit.', 'Climax', 1800, 2200, 14500],
    ['vnitrni', '', 'Látková roleta den a noc', 'Rolety den a noc, vzorník ukázat u zákazníka.', 'Suys', 800, 1300, 1900],
    ['venkovni', '', 'Screenová roleta', 'Screen na jižní stranu, šedá látka.', 'Alfa', 2400, 2300, 16900],
    ['ostatni', '', 'Síť proti hmyzu', 'Sítě do oken a jedna do balkonových dveří.', 'Climax', 700, 1200, 950],
    ['vrata', 'montaz', 'Sekční garážová vrata', 'Nová garážová vrata s pohonem, stará demontovat.', 'Trido', 2500, 2125, 42000],
    ['venkovni', '', 'Předokenní roleta', 'Předokenní rolety, ovládání na pásek.', 'Alupra', 1100, 1500, 6800],
  ];
  const SAMPLE_HORRMAN = [
    ['vrata', 'montaz', 'Sekční vrata RenoMatic', 'Garážová vrata s pohonem, dva ovladače.', 'Hörmann', 2500, 2125, 39900],
    ['vrata', 'montaz', 'Průmyslová sekční vrata', 'Vrata do haly s integrovanými dveřmi.', 'Hörmann', 4000, 4200, 118000],
    ['vrata', 'servis', 'Pružiny k vratům', 'Výměna prasklé pružiny.', 'Hörmann', null, null, 5400],
    ['ostatni', '', 'Vchodové dveře', 'Vchodové dveře, zaměřit po vybourání.', 'Hörmann', 1100, 2100, 56000],
  ];
  const SAMPLE_SERVICE = [
    ['vrata', 'servis', 'Garážová vrata', 'Vrata nejdou zavřít, vyjíždějí z kolejnice.', 'Hörmann', null, null, 1800],
    ['vrata', 'servis', 'Ovladač k vratům', 'Dva nové ovladače, dojet naprogramovat.', 'Hörmann', null, null, 2600],
    ['vnitrni', '', 'Žaluzie', 'Prasklý řetízek u dvou žaluzií.', 'Climax', null, null, 600],
    ['venkovni', '', 'Venkovní žaluzie', 'Motor nereaguje na ovladač.', 'Climax', null, null, 3900],
    ['vrata', 'servis', 'Průmyslová vrata', 'Pravidelná roční kontrola vrat.', '', null, null, 3200],
    ['ostatni', '', 'Markýza', 'Markýza se zasekává v půlce.', 'Alfa', null, null, 2200],
  ];

  function addSamples(s) {
    const crew = s.users.filter((u) => u.installer && u.active).map((u) => u.id);
    const supplier = (name) => s.suppliers.find((x) => x.name === name)?.id;
    let n = 0;
    let fap = 1001;

    /** age = před kolika dny přišel, done = kolik obvyklých kroků má za sebou, plan = termín za kolik dní */
    const add = (section, goods, age, done, plan = null, viaInquiry = false) => {
      const i = n++;
      const [category, subtype, product, description, sup, width, height, price] = goods;
      const who = i % SAMPLE_NAMES.length;
      const c = saveCase(s, 0, viaInquiry ? 'poptavka' : section, {
        category, subtype, customer: SAMPLE_NAMES[who], phone: `601 000 ${pad(who + 1, 3)}`, email: who % 3 ? '' : `zakaznik${who + 1}@example.com`,
        address: `${SAMPLE_STREETS[who % 5]} ${who * 7 + 3}, ${SAMPLE_TOWNS[who % 10]}`, description, receivedOn: today(-age),
        plannedOn: plan === null ? '' : today(plan), plannedTime: plan === null ? '' : ['08:00', '10:30', '13:00', '15:30'][i % 4],
        users: plan === null && !done ? [] : [...new Set([crew[i % crew.length], i % 4 ? undefined : crew[(i + 2) % crew.length]])].filter(Boolean),
      });
      const stamp = (days) => { c.events[0].at = `${today(-days)} ${pad(8 + (i % 8))}:${pad((i * 13) % 60)}`; };
      stamp(age);
      const count = width ? 1 + (i % 3) : 1;
      for (let k = 0; k < count; k++) {
        c.items.push({
          id: newId(s), category, subtype, name: product, place: category === 'vrata' ? 'garáž' : width ? SAMPLE_PLACES[(i + k) % 6] : '',
          width: width && width + k * 150, height, qty: 1, note: k ? '' : ['', 'Ovládání vpravo.', 'Vrtat do rámu.', 'Pozor na parapet.'][i % 4],
        });
      }
      if (sup && supplier(sup)) c.purchases.push({ id: newId(s), supplier: supplier(sup), orderedOn: '', invoiceNo: '', invoiceOn: '', note: '' });
      if (i % 4 === 1) { log(s, c, ['Volat předem.', 'Doma až po 15. hodině.', 'Klíče u sousedů.'][i % 3], 'poznamka'); stamp(age); }
      if (viaInquiry) { convert(s, c.id, section); stamp(Math.max(0, age - 1)); }
      if (section !== 'poptavka' && i % 5) c.price = price * count;

      Object.keys(STEPS[section]).filter((k) => k !== 'termin').slice(0, done).forEach((step, k) => {
        if (!c.purchases.length && (step === 'objednano' || step === 'fap')) return;
        const ago = Math.max(0, Math.round(age - ((k + 1) * age) / (done + 1)));
        const date = today(-ago);
        if (step === 'fap') c.purchases.forEach((p) => Object.assign(p, { invoiceNo: String(fap + Math.floor(i / 4)), invoiceOn: date }));
        if (step === 'fav') c.invoiceNo = `FAV${date.slice(0, 4)}${pad(i + 1, 4)}`;
        if (step === 'zaplaceno' && c.price) { addPayment(s, c, { date, amount: c.price - paid(c), method: ['hotove', 'prevod', 'karta'][i % 3] }); stamp(ago); }
        if (step === 'montaz') { setStep(s, c, 'termin', date); stamp(ago); }
        setStep(s, c, step, date);
        stamp(ago);
        if (step === 'objednano' && c.price > 8000) { addPayment(s, c, { date, amount: Math.round(c.price * 0.3 / 1000) * 1000, method: 'hotove', note: 'záloha' }); stamp(ago); }
      });
      if (STEPS[section].termin && done === 3 && plan > 0) { setStep(s, c, 'termin', today(plan)); stamp(0); }
      return c;
    };
    const G = SAMPLE_GOODS, H = SAMPLE_HORRMAN, V = SAMPLE_SERVICE;

    // Nejdřív starší hotové, ať čísla jdou podle času.
    [[82, 7], [76, 7], [71, 7], [64, 7], [58, 7], [51, 7], [47, 7], [41, 5], [36, 4], [31, 5], [27, 3], [24, 3], [21, 3], [18, 2], [15, 2], [12, 2], [9, 1], [7, 1], [4, 0], [2, 0]]
      .forEach(([age, done], i) => add('zakazka', G[i % 8], age, done, done >= 4 ? null : [0, 1, 1, 2, 3, 5, 6, 8, null, null][i % 10], i % 3 !== 0));
    [[70, 7], [62, 7], [49, 7], [38, 5], [29, 3], [22, 2], [16, 2], [10, 1], [5, 0], [3, 0]]
      .forEach(([age, done], i) => add('horrman', H[i % 4], age, done, done >= 5 ? null : [0, 2, 4, 7, 9, null][i % 6], i % 2 === 0));
    [[55, 6], [44, 6], [33, 6], [25, 4], [19, 3], [14, 2], [11, 1], [8, 0], [6, 0], [4, 0], [2, 0], [1, 0]]
      .forEach(([age, done], i) => add('servis', V[i % 6], age, done, done >= 4 ? null : [-2, 0, 1, 3, -1, 2, 6, 4, null][i % 9], i % 2 === 1));
    [[20, 3], [17, 3], [13, 2], [11, 2], [9, 2], [7, 1], [6, 1], [5, 1], [3, 1], [2, 0], [1, 0], [1, 0], [0, 0], [0, 0]]
      .forEach(([age, done], i) => add('poptavka', i % 5 === 4 ? H[0] : i % 5 === 3 ? V[i % 6] : G[(i * 3) % 8], age, done, done >= 2 ? null : [1, 2, 4, 5][i % 4]));
    for (const [section, goods, age, why] of [['poptavka', G[4], 1, 'zákazník vybral jinou firmu'], ['zakazka', G[1], 1, 'zákazník si to rozmyslel']]) {
      const c = add(section, goods, age, 1);
      c.cancelled = true;
      log(s, c, `Zrušeno: ${why}`);
    }
  }

  const api = {
    SECTIONS, CATEGORIES, SUBTYPES, METHODS, STEPS, UserError, today, d, kc, fold, emptyState, newId, formatNumber, numberOf, nextSeq,
    find, log, saveCase, convert, setStep, syncPurchases, addPayment, paid, status, filters, search, texts, wordsOf, addSamples,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.CRM = api;
})(globalThis);

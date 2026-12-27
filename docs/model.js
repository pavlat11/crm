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
  const JOB_STEPS = {
    zamereno: 'Zaměřeno', objednano: 'Objednáno', fap: 'Faktura od dodavatele', termin: 'Termín montáže', montaz: 'Namontováno',
    fav: 'Faktura vystavena', zaplaceno: 'Zaplaceno od zákazníka',
  };
  const STEPS = {
    poptavka: { kontakt: 'Zákazník kontaktován', zamereno: 'Zaměřeno', nabidka: 'Nabídka odeslána' },
    zakazka: JOB_STEPS,
    horrman: JOB_STEPS,
    servis: {
      zamereno: 'Zaměřeno', objednano: 'Objednáno', fap: 'Faktura od dodavatele', montaz: 'Servis proveden',
      fav: 'Faktura vystavena', zaplaceno: 'Zaplaceno od zákazníka',
    },
  };

  class UserError extends Error {}

  const pad = (n, len = 2) => String(n).padStart(len, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = (plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); return iso(d); };
  const at = (date) => new Date(`${date}T12:00`);
  const addDays = (date, n) => { const x = at(date); x.setDate(x.getDate() + n); return iso(x); };
  /** 31. 8. + 6 měsíců = 28. 2., ne začátek března. */
  function addMonths(date, n) {
    const x = at(date);
    const day = x.getDate();
    x.setDate(1);
    x.setMonth(x.getMonth() + n);
    x.setDate(Math.min(day, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()));
    return iso(x);
  }
  const monday = (date) => addDays(date, -((at(date).getDay() + 6) % 7));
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

  /** Po kolika dnech se záznam připomene. */
  const WATCH = { ozvat: 3, nabidka: 14, dodani: 21, splatnost: 14 };

  /* Texty pro zákazníka. Řádek, ve kterém chybí údaj ke značce, se vynechá. */
  const MAILS = {
    prijeti: ['Poptávka přijata', 'Přijali jsme vaši poptávku', 'Dobrý den,\n\nděkujeme za vaši poptávku: {produkty}.\nBrzy se vám ozveme a domluvíme další postup.\n\n{podpis}'],
    zamereni: ['Termín zaměření', 'Termín zaměření {den}', 'Dobrý den,\n\npotvrzujeme termín zaměření: {termin}.\nAdresa: {adresa}\nPřijede: {monteri}\n\nPokud vám termín nevyhovuje, dejte nám prosím vědět.\n\n{podpis}'],
    nabidka: ['Nabídka odeslána', 'Cenová nabídka', 'Dobrý den,\n\nposíláme vám nabídku na: {produkty}.\nCena: {cena}\n\nMáte-li dotaz nebo chcete něco změnit, stačí odpovědět na tento e-mail.\n\n{podpis}'],
    objednano: ['Objednáno', 'Vaše zakázka {cislo} je objednaná', 'Dobrý den,\n\nobjednali jsme pro vás: {produkty}.\nJakmile zboží dorazí, domluvíme s vámi termín montáže.\n\n{podpis}'],
    termin: ['Termín montáže', 'Termín montáže {den}', 'Dobrý den,\n\npotvrzujeme termín montáže: {termin}.\nAdresa: {adresa}\nMontujeme: {produkty}\nPřijede: {monteri}\n\nPokud vám termín nevyhovuje, dejte nám prosím vědět.\n\n{podpis}'],
    servis: ['Termín servisu', 'Termín servisu {den}', 'Dobrý den,\n\npotvrzujeme termín servisu: {termin}.\nAdresa: {adresa}\nPřijede: {monteri}\n\nPokud vám termín nevyhovuje, dejte nám prosím vědět.\n\n{podpis}'],
    montaz: ['Namontováno', 'Zakázka {cislo} je namontovaná', 'Dobrý den,\n\nmontáž je hotová: {produkty}.\nKdyby cokoli nefungovalo, jak má, ozvěte se nám.\n\nDěkujeme za důvěru.\n\n{podpis}'],
    fav: ['Faktura vystavena', 'Faktura {faktura}', 'Dobrý den,\n\nvystavili jsme vám fakturu za: {produkty}.\nČíslo faktury: {faktura}\nSplatnost: {splatnost}\n\n{podpis}'],
    upominka: ['Upomínka platby', 'Připomínka platby, faktura {faktura}', 'Dobrý den,\n\ndovolujeme si připomenout neuhrazenou fakturu.\nČíslo faktury: {faktura}\nSplatnost byla: {splatnost}\n\nPokud jste už platili, berte tento e-mail jako bezpředmětný.\n\n{podpis}'],
    zaplaceno: ['Zaplaceno', 'Potvrzení platby', 'Dobrý den,\n\npotvrzujeme přijetí platby za zakázku {cislo}. Děkujeme.\n\n{podpis}'],
    dokonceno: ['Servis proveden', 'Servis {cislo} je hotový', 'Dobrý den,\n\nservis je hotový: {produkty}.\nKdyby cokoli nefungovalo, jak má, ozvěte se nám.\n\n{podpis}'],
    pravidelny: ['Nabídka pravidelného servisu', 'Blíží se pravidelný servis', 'Dobrý den,\n\nblíží se termín pravidelného servisu: {produkty}.\nMáme naplánovat návštěvu? Stačí odpovědět na tento e-mail a domluvíme den.\n\n{podpis}'],
    objednavka: ['Objednávka dodavateli', 'Objednávka, zakázka {cislo}', 'Dobrý den,\n\nobjednáváme u vás:\n\n{polozky}\n\nProsíme o potvrzení objednávky a termín dodání.\nNaše číslo zakázky: {cislo}\n\n{podpis}'],
    volny: ['Vlastní text', '', 'Dobrý den,\n\n\n\n{podpis}'],
  };
  const MAIL_FIELDS = { produkty: 'produkty', cislo: 'číslo zakázky', zakaznik: 'jméno zákazníka', termin: 'den i čas', den: 'jen den', cas: 'jen čas', adresa: 'adresa', monteri: 'montéři',
    cena: 'cena', faktura: 'číslo faktury', splatnost: 'splatnost', podpis: 'váš podpis', polozky: 'produkty s rozměry po řádcích', dodavatel: 'název dodavatele' };

  /* Co se má u výrobku zaměřit. Řádek je jeden údaj, hvězdička = povinný, za dvojtečkou výběr, „(mm)“ = číslo. Šířka a výška jsou povinné vždy. */
  const FORMS = [
    ['Horizontální žaluzie', 'vnitrni', 'Barva lamel *\nOvládání *: vlevo | vpravo\nUchycení *: do křídla | do stropu | na stěnu\nOkno: plastové | dřevěné | hliníkové | střešní'],
    ['Plisé', 'vnitrni', 'Látka a barva *\nOvládání *: madlem | šňůrkou vlevo | šňůrkou vpravo | motorem\nUchycení *: do zasklívací lišty | na křídlo | do stropu | na stěnu'],
    ['Látková roleta', 'vnitrni', 'Látka a barva *\nOvládání *: vlevo | vpravo | motorem\nUchycení *: na křídlo | do stropu | na stěnu'],
    ['Venkovní žaluzie', 'venkovni', 'Lamela *: Z90 | Z70 | C80 | C65 | F80\nBarva lamel *\nBarva lišt a krycího plechu *\nOvládání *: motor s ovladačem | motor na vypínač | klika\nHloubka ostění (mm) *\nMísto nad oknem na svinutí (mm) *\nPřívod elektřiny *: vlevo | vpravo | není'],
    ['Předokenní roleta', 'venkovni', 'Barva boxu a lišt *\nBarva lamel *\nOvládání *: pásek vlevo | pásek vpravo | klika | motor\nUmístění boxu *: do ostění | na fasádu\nPřívod elektřiny: vlevo | vpravo | není'],
    ['Screenová roleta', 'venkovni', 'Látka a barva *\nBarva konstrukce *\nOvládání *: motor s ovladačem | motor na vypínač | klika\nUmístění *: do ostění | na fasádu\nPřívod elektřiny *: vlevo | vpravo | není'],
    ['Síť proti hmyzu', 'ostatni', 'Provedení *: okenní pevná | dveřní otočná | posuvná | rolovací\nBarva rámu *\nPanty: vlevo | vpravo'],
    ['Garážová vrata', 'vrata', 'Výška překladu (mm) *\nOstění vlevo (mm) *\nOstění vpravo (mm) *\nHloubka garáže (mm) *\nBarva a povrch *\nPohon *: ano | ne\nPočet ovladačů\nElektřina u stropu *: ano | ne\nDemontáž starých vrat *: ano | ne'],
    ['Dveře', 'ostatni', 'Otevírání *: dovnitř vlevo | dovnitř vpravo | ven vlevo | ven vpravo\nBarva a povrch *\nTloušťka stěny (mm) *\nDemontáž starých dveří *: ano | ne'],
    ['Jiný výrobek', '', 'Barva nebo provedení'],
  ].map(([name, category, fields], i) => ({ id: i + 1, name, category, fields }));
  function parseFields(text) {
    return text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
      const [head, ...rest] = line.split(':');
      const label = head.replace('*', '').trim();
      return { label, required: head.includes('*'), number: /\(mm\)/.test(label), options: rest.join(':').split('|').map((x) => x.trim()).filter(Boolean) };
    }).filter((x) => x.label);
  }
  /** Povinné údaje, které u produktu ještě chybí. */
  function missing(s, it) {
    const form = s.settings.forms.find((x) => x.id === it.form);
    return [!form && 'typ výrobku', !it.width && 'šířka', !it.height && 'výška',
      ...(form ? parseFields(form.fields).filter((x) => x.required && !it.params[x.label]).map((x) => x.label.toLowerCase()) : [])].filter(Boolean);
  }

  /** Zakázka se uzavře sama, když je práce hotová a zaplacená, nebo se za ni neplatí. Datum uzavření je steps.dokonceno. */
  function syncDone(c) {
    if (c.steps.montaz && (c.steps.zaplaceno || c.free)) c.steps.dokonceno = [c.steps.montaz, c.free ? '' : c.steps.zaplaceno].sort().at(-1);
    else delete c.steps.dokonceno;
  }

  /** Doplní údaje, které starší uložená data ještě nemají. */
  function upgrade(s) {
    s.settings.watch = { ...WATCH, ...s.settings.watch };
    s.settings.hours ??= 1;
    s.settings.mails ??= {};
    s.settings.signature ??= 'S pozdravem\nFirma Janů';
    s.settings.forms ??= FORMS.map((x) => ({ ...x }));
    for (const c of s.cases) {
      for (const i of c.items) {
        i.supplier ??= c.purchases.length === 1 ? c.purchases[0].supplier : 0;
        i.form ??= 0;
        i.params ??= {};
      }
      // Dřív šel krok odškrtnout i bez zapsaných faktur. Co je hotové, zůstane hotové.
      if (!s.invoicesLinked && c.steps.fap) c.purchases.forEach((p) => { p.invoiceOn ||= c.steps.fap; });
      if (!s.ordersLinked) c.purchases.forEach((p) => { p.orderedOn ||= c.steps.objednano || p.invoiceOn || p.arrivedOn || ''; });
      c.free ??= false;
      // Dřív se Dokončeno odškrtávalo zvlášť, hotová práce se z něj převezme.
      if (c.steps.dokonceno) c.steps.montaz ??= c.steps.dokonceno;
      if (c.section !== 'poptavka') syncDone(c);
      c.plannedHours ??= 0;
      c.serviceEvery ??= 0;
      c.serviceOn ??= '';
      c.serviceNext ??= 0;
      c.invoiceDue ??= '';
      c.snooze ??= {};
    }
    s.invoicesLinked = s.ordersLinked = true;
    return s;
  }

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
    return upgrade(s);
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
      plannedOn: '', plannedTime: '', plannedHours: 0, price: null, invoiceNo: '', invoiceDue: '', free: false, serviceEvery: 0, serviceOn: '', serviceNext: 0, snooze: {}, cancelled: false, deleted: false,
      users: [], steps: {}, items: [], purchases: [], photos: [], events: [], ...data, ...num,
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
      syncDone(c);
      if (step === 'termin') Object.assign(c, { plannedOn: '', plannedTime: '' });
      if (step === 'objednano') c.purchases.forEach((p) => { p.orderedOn = ''; });
      log(s, c, `Zrušen krok: ${label}`);
      return;
    }
    c.steps[step] = date;
    syncDone(c);
    if (step === 'termin') c.plannedOn = date;
    // Splněné zaměření uvolní termín, aby nezůstalo viset jako nesplněná montáž.
    if (step === 'zamereno' && c.section !== 'servis' && !c.steps.termin && c.plannedOn && c.plannedOn <= date) Object.assign(c, { plannedOn: '', plannedTime: '', plannedHours: 0 });
    if (step === 'objednano') c.purchases.forEach((p) => { p.orderedOn ||= date; });
    if (step === 'fap') c.purchases.forEach((p) => { p.invoiceOn ||= date; p.orderedOn ||= date; });
    log(s, c, `${label} ${d(date)}`);
  }

  /** Faktura přišla. Číslo se může doplnit později. */
  const invoiced = (p) => Boolean(p.invoiceNo || p.invoiceOn);
  /** Kolik dodavatelů má krok hotový: [hotovo, celkem]. */
  function progress(c, step) {
    const done = { objednano: (p) => !pending(p), fap: invoiced }[step];
    return done && c.section !== 'poptavka' ? [c.purchases.filter(done).length, c.purchases.length] : [0, 0];
  }
  /** Rozpracovaný krok jako „1 ze 2“, jinak prázdné. */
  function partial(c, step) {
    const [n, all] = progress(c, step);
    return n && n < all ? `${n} ${all < 5 ? 'ze' : 'z'} ${all}` : '';
  }
  /** Krok přestane být hotový, když se ukáže, že u některého dodavatele chybí. */
  function reopen(c) {
    for (const step of ['objednano', 'fap']) {
      const [n, all] = progress(c, step);
      if (n < all) delete c.steps[step];
    }
  }

  /** Objednávka a faktura dodavatele jsou hotové, až když je mají všechny nákupy. */
  function syncPurchases(s, c) {
    if (c.section === 'poptavka' || !c.purchases.length) return;
    const latest = (k) => c.purchases.map((p) => p[k]).sort().at(-1);
    if (!c.steps.objednano && c.purchases.every((p) => p.orderedOn)) setStep(s, c, 'objednano', latest('orderedOn'));
    if (c.purchases.every(invoiced)) {
      const date = latest('invoiceOn') || today();
      if (c.steps.fap) c.steps.fap = date;
      else setStep(s, c, 'fap', date);
    }
    reopen(c);
  }

  /* ---------- Dodavatelé u produktů ---------- */

  /** Každý dodavatel, od kterého se na zakázce něco bere, má svou objednávku. */
  function ensurePurchase(s, c, supplier) {
    if (supplier && !c.purchases.some((p) => p.supplier === supplier)) {
      const first = c.purchases.length ? {} : c.steps; // krok odškrtnutý ještě bez dodavatele platí pro prvního
      c.purchases.push({ id: newId(s), supplier, orderedOn: first.objednano ?? '', dueOn: '', arrivedOn: '', invoiceNo: '', invoiceOn: first.fap ?? '', note: '' });
      reopen(c);
    }
  }
  function setSupplier(s, c, it, supplier) {
    const before = it.supplier;
    it.supplier = supplier;
    ensurePurchase(s, c, supplier);
    // Nevyužitá prázdná objednávka u předchozího dodavatele zmizí, rozjednaná zůstává.
    if (before !== supplier && !c.items.some((x) => x.supplier === before)) {
      c.purchases = c.purchases.filter((p) => p.supplier !== before || p.orderedOn || invoiced(p) || p.dueOn || p.arrivedOn || p.note);
    }
  }
  const itemsOf = (c, p) => c.items.filter((i) => i.supplier === p.supplier);
  const pending = (p) => !p.orderedOn;
  /** Zaměřená zakázka, na které ještě zbývá něco objednat. */
  const toOrder = (c) => Boolean(c.steps.zamereno) && !c.steps.fap && !c.steps.montaz && !c.steps.dokonceno && (!c.steps.objednano || c.purchases.some(pending) || c.items.some((i) => !i.supplier && c.purchases.length));

  /** Objednáno u jednoho dodavatele. Prázdné datum objednání zruší. */
  function setOrdered(s, c, id, date) {
    const p = c.purchases.find((x) => x.id === id);
    if (!p) throw new UserError('Dodavatel už v zakázce není.');
    p.orderedOn = date;
    log(s, c, `${date ? 'Objednáno' : 'Zrušeno objednání'}: ${s.suppliers.find((x) => x.id === p.supplier).name}`);
    syncPurchases(s, c);
  }

  /** Které faktury k zakázce už přišly. marks: id nákupu → { invoiceNo, invoiceOn }, nebo null, když se na ni čeká. */
  function setInvoices(s, c, marks) {
    for (const p of c.purchases) {
      const m = marks[p.id];
      if (m === undefined) continue;
      const [invoiceNo, invoiceOn] = m ? [m.invoiceNo, m.invoiceOn || today()] : ['', ''];
      if (p.invoiceNo === invoiceNo && p.invoiceOn === invoiceOn) continue;
      Object.assign(p, { invoiceNo, invoiceOn });
      p.orderedOn ||= invoiceOn; // co přišlo, muselo být objednané
      log(s, c, `Faktura dodavatele ${s.suppliers.find((x) => x.id === p.supplier).name}: ${m ? invoiceNo || `přišla ${d(invoiceOn)}` : 'zatím nepřišla'}`);
    }
    syncPurchases(s, c);
  }
  /** Jedna faktura dodavatele k objednávkám z více zakázek najednou. */
  function invoiceMany(s, supplier, invoiceNo, invoiceOn, ids, arrived) {
    if (!invoiceNo) throw new UserError('Vyplňte číslo faktury.');
    const hit = s.cases.filter((c) => !c.deleted).flatMap((c) => c.purchases.filter((p) => p.supplier === supplier && ids.includes(p.id)).map((p) => [c, p]));
    if (!hit.length) throw new UserError('Zaškrtněte aspoň jednu zakázku.');
    for (const [c, p] of hit) {
      Object.assign(p, { invoiceNo, invoiceOn }, arrived && !p.arrivedOn ? { arrivedOn: invoiceOn } : {});
      p.orderedOn ||= invoiceOn;
      log(s, c, `Faktura dodavatele ${s.suppliers.find((x) => x.id === supplier).name}: ${invoiceNo}`);
      syncPurchases(s, c);
    }
    return hit.length;
  }

  /** Poslední hotový krok. Platba předem se nepočítá, práce ještě pokračuje. */
  const PAY = ['fav', 'zaplaceno'];
  function stage(c) {
    const keys = Object.keys(STEPS[c.section]);
    if (c.steps.dokonceno) return 'zaplaceno';
    return keys.filter((k) => c.steps[k] && !(PAY.includes(k) && c.steps.zaplaceno)).at(-1) ?? '';
  }
  function nextStep(c) {
    if (c.cancelled || c.steps.dokonceno) return '';
    const keys = Object.keys(STEPS[c.section]).filter((k) => !(PAY.includes(k) && (c.free || c.steps.zaplaceno)));
    return keys[keys.findLastIndex((k) => c.steps[k]) + 1] ?? (c.section !== 'poptavka' && !c.steps.montaz ? 'montaz' : '');
  }
  function setFree(s, c, free) {
    c.free = free;
    syncDone(c);
    log(s, c, free ? 'Bez placení' : 'Zakázka se bude platit');
  }

  function status(c) {
    if (c.cancelled) return ['Zrušeno', 'off'];
    if (c.steps.dokonceno) return ['Dokončeno', 'done'];
    const last = stage(c);
    const early = c.steps.zaplaceno ? ', zaplaceno' : '';
    const keys = Object.keys(STEPS[c.section]);
    for (const [k, label] of [['objednano', 'Objednáno'], ['fap', 'Faktury']]) {
      if (partial(c, k) && keys.indexOf(last) <= keys.indexOf(k)) return [`${label} ${partial(c, k)}${early}`, 'part'];
    }
    if (!last) return early ? ['Zaplaceno předem', 'run'] : ['Nové', 'new'];
    if (last === 'termin') return [`Montáž ${d(c.steps.termin)}${early}`, 'plan'];
    return [STEPS[c.section][last] + early, 'run'];
  }

  /* ---------- Plánování ---------- */

  /** Co se v naplánovaný den bude dělat. Zakázka bez jediného kroku se jede teprve zaměřit. */
  function kindOf(c) {
    if (c.section === 'servis') return 'servis';
    return c.section === 'poptavka' || !Object.keys(c.steps).length ? 'zamereni' : 'montaz';
  }
  const KINDS = { zamereni: 'Zaměření', montaz: 'Montáž', servis: 'Servis' };
  const DONE_STEP = { zamereni: 'zamereno', montaz: 'montaz', servis: 'montaz' };
  const planDone = (c) => Boolean(c.steps.montaz || c.steps.dokonceno);

  function plan(s, c, { date, time = c.plannedTime, hours = c.plannedHours, users = c.users }, install = kindOf(c) === 'montaz') {
    if (install && c.section !== 'poptavka' && c.section !== 'servis') {
      if (date || c.steps.termin) setStep(s, c, 'termin', date || null);
    } else log(s, c, date ? `Termín: ${KINDS[kindOf(c)].toLowerCase()} ${d(date)}${time ? ` ${time}` : ''}` : 'Zrušen termín');
    Object.assign(c, { plannedOn: date, plannedTime: date ? time : '', plannedHours: date ? hours : 0, users });
  }

  /** Přesun v kalendáři: jiný den, případně jiný montér místo původního. */
  function move(s, c, date, from, to) {
    let users = c.users;
    if (from !== to && !(to && users.includes(to))) users = [...users.filter((u) => u !== from), ...(to ? [to] : [])];
    if (date !== c.plannedOn) plan(s, c, { date, users });
    else if (users !== c.users) {
      c.users = users;
      log(s, c, `Montéři: ${users.map((id) => s.users.find((u) => u.id === id)?.name).join(', ') || 'nikdo'}`);
    }
  }

  /** Kolize je překryv časů. Víc zakázek za den nevadí, bez zadané délky se počítá obvyklá z Nastavení. */
  const span = (s, c) => { const [hh, mi] = c.plannedTime.split(':').map(Number); const from = hh * 60 + mi; return [from, from + (c.plannedHours || s.settings.hours) * 60]; };
  /** Záznamy, které stejnému montérovi ve stejnou dobu překážejí. Bez zadaného času se kolize nepozná. */
  function clashes(s, c) {
    if (!c.plannedOn || !c.plannedTime || c.cancelled || planDone(c)) return [];
    const [a, b] = span(s, c);
    return s.cases.filter((x) => {
      if (x === c || x.deleted || x.cancelled || x.plannedOn !== c.plannedOn || !x.plannedTime || planDone(x) || !x.users.some((u) => c.users.includes(u))) return false;
      const [from, to] = span(s, x);
      return from < b && a < to;
    });
  }

  /** Záznamy, které čekají na termín. */
  const needsPlan = (c) => !c.deleted && !c.cancelled && !c.plannedOn && !planDone(c)
    && (c.section === 'servis' || c.section === 'poptavka' ? !c.steps.zamereno : Boolean(c.steps.fap) || !Object.keys(c.steps).length);

  /** Obec z adresy „Ulice 1, Obec, PSČ“ */
  const town = (c) => c.address.split(',').map((x) => x.replace(/\d{3} ?\d{2}(?!\d)/, '').trim()).filter(Boolean).at(-1) ?? '';
  const place = (c) => fold(town(c)).replace(/ - .*|\d+.*/g, '').trim();
  const zip = (c) => c.address.match(/(?:^|[^\d])(\d{3}) ?\d{2}(?!\d)/)?.[1] ?? '';
  /** Kam by se dalo zajet při jedné cestě: stejná obec, nebo okolí podle začátku PSČ. */
  function nearby(s, c) {
    if (!c.address.includes(',') && !zip(c)) return [];
    return s.cases.filter((x) => x !== c && !x.deleted && !x.cancelled && !planDone(x) && (x.plannedOn >= today() || needsPlan(x)))
      .map((x) => ({ c: x, same: place(x) === place(c) })).filter(({ c: x, same }) => (same && x.address.includes(',')) || (zip(c) && zip(x) === zip(c)))
      .sort((a, b) => b.same - a.same || (a.c.plannedOn || '9').localeCompare(b.c.plannedOn || '9') || a.c.id - b.c.id);
  }

  /* ---------- Pravidelný servis ---------- */

  const alive = (s, id) => s.cases.find((x) => x.id === id && !x.deleted && !x.cancelled);
  /** Kdy má být další servis. Prázdné, když se nehlídá, zakázka není hotová nebo už je servis založený. */
  function serviceDue(s, c) {
    if (!c.serviceEvery || c.cancelled || c.section === 'poptavka' || alive(s, c.serviceNext)) return '';
    return c.serviceOn || (c.steps.montaz ? addMonths(c.steps.montaz, c.serviceEvery) : '');
  }
  function createService(s, id) {
    const c = find(s, id);
    if (alive(s, c.serviceNext)) throw new UserError('Další servis už je založený.');
    const next = saveCase(s, 0, 'servis', {
      category: c.category, subtype: c.category === 'vrata' ? 'servis' : '', customer: c.customer, contact: c.contact, phone: c.phone, email: c.email, address: c.address,
      description: `Pravidelný servis, navazuje na ${numberOf(c)}.`, receivedOn: today(), serviceEvery: c.serviceEvery,
    });
    next.items = c.items.map((i) => ({ ...i, id: newId(s), supplier: 0 }));
    c.serviceNext = next.id;
    log(s, c, `Založen pravidelný servis ${numberOf(next)}`);
    return next;
  }

  /* ---------- Hlídání zapomenutého ---------- */

  const invoiceDue = (s, c) => c.invoiceDue || (c.steps.fav ? addDays(c.steps.fav, s.settings.watch.splatnost) : '');
  /** Co nejdéle čeká, je první: [{ kind, c, since, text }] */
  function watch(s) {
    const now = today();
    const { ozvat, nabidka, dodani } = s.settings.watch;
    const out = [];
    for (const c of s.cases) {
      if (c.deleted || c.cancelled) continue;
      const add = (kind, since, text) => { if (!(c.snooze[kind] > now)) out.push({ kind, c, since, text }); };
      if (c.section === 'poptavka') {
        if (!Object.keys(c.steps).length && !c.plannedOn && addDays(c.receivedOn, ozvat) <= now) add('ozvat', c.receivedOn, 'Poptávka bez odezvy');
        else if (c.steps.nabidka && addDays(c.steps.nabidka, nabidka) <= now) add('nabidka', c.steps.nabidka, 'Nabídka bez odpovědi');
        continue;
      }
      if (!planDone(c) && !c.steps.fap) {
        const rows = c.purchases.length ? c.purchases : [{ orderedOn: c.steps.objednano }];
        const waits = rows.filter((p) => p.orderedOn && !invoiced(p) && !p.arrivedOn).map((p) => [p.dueOn || addDays(p.orderedOn, dodani), p]).filter(([due]) => due < now).sort()[0];
        if (waits) add('dodani', waits[0], `Zboží nedorazilo, objednáno ${d(waits[1].orderedOn)}`);
      }
      if (c.steps.fav && !c.steps.zaplaceno && !c.free && invoiceDue(s, c) < now) add('splatnost', invoiceDue(s, c), `Faktura po splatnosti ${d(invoiceDue(s, c))}`);
      const due = serviceDue(s, c);
      if (due && addDays(due, -30) <= now) add('servis', due, `Pravidelný servis ${d(due)}`);
    }
    return out.sort((a, b) => a.since.localeCompare(b.since));
  }

  /* ---------- Zákazníci ---------- */

  const phoneKey = (c) => { const n = c.phone.split(/[,;/]/)[0].replace(/\D/g, ''); return n.length >= 9 ? n.slice(-9) : ''; };
  /** Zákazník se pozná podle telefonu, bez něj podle jména. Údaje jsou z nejnovějšího záznamu, který je má. */
  function customers(s) {
    const byKey = new Map();
    const byName = new Map();
    const put = (key, c) => {
      if (!byKey.has(key)) byKey.set(key, { key, cases: [] });
      byKey.get(key).cases.push(c);
      const name = fold(c.customer);
      if (!byName.has(name)) byName.set(name, new Set());
      byName.get(name).add(key);
    };
    const list = s.cases.filter((c) => !c.deleted);
    list.filter(phoneKey).forEach((c) => put(phoneKey(c), c));
    for (const c of list.filter((x) => !phoneKey(x))) {
      const known = byName.get(fold(c.customer));
      put(known?.size === 1 ? [...known][0] : `~${fold(c.customer)}`, c);
    }
    return [...byKey.values()].map((x) => {
      x.cases.sort((a, b) => b.receivedOn.localeCompare(a.receivedOn) || b.id - a.id);
      for (const k of ['customer', 'contact', 'phone', 'email', 'address']) x[k] = x.cases.find((c) => c[k])?.[k] ?? '';
      return x;
    });
  }

  /* ---------- E-maily ---------- */

  function goods(c) {
    const sum = new Map();
    for (const i of c.items) {
      const name = i.name || CATEGORIES[i.category];
      sum.set(name, (sum.get(name) ?? 0) + i.qty);
    }
    return [...sum].map(([name, n]) => (n > 1 ? `${n}× ${name}` : name)).join(', ');
  }
  const dims = (i) => [i.width, i.height].some(Boolean) ? `${i.width || '?'} × ${i.height || '?'} mm (š × v)` : '';
  /** Produkty pro dodavatele: „1. Plisé, 900 × 1400 mm (š × v), 2 ks“ a pod tím podrobnosti. */
  const itemLines = (items) => items.map((i, n) => [`${n + 1}. ${[i.name || CATEGORIES[i.category], dims(i), `${i.qty} ks`].filter(Boolean).join(', ')}`,
    ...Object.entries(i.params).map(([k, v]) => `   ${k}: ${v}`), i.place && `   Umístění: ${i.place}`, i.note && `   Poznámka: ${i.note.replace(/\s*\n\s*/g, ' ')}`].filter(Boolean).join('\n')).join('\n');
  const mailText = (s, key) => { const own = s.settings.mails[key]; return { subject: own?.subject ?? MAILS[key][1], body: own?.body ?? MAILS[key][2] }; };
  function mail(s, c, key, purchase = null) {
    const day = c.plannedOn && `${at(c.plannedOn).toLocaleDateString('cs-CZ', { weekday: 'long' })} ${d(c.plannedOn)}`;
    // {zbyva} už není v nabídce, ale může zůstat ve vlastní šabloně: její řádek se vynechá.
    const v = {
      produkty: goods(c) || CATEGORIES[c.category].toLowerCase(), cislo: numberOf(c), zakaznik: c.customer, den: d(c.plannedOn), cas: c.plannedTime,
      termin: day && day + (c.plannedTime ? ` v ${c.plannedTime}` : ''), adresa: c.address, monteri: c.users.map((id) => s.users.find((u) => u.id === id)?.name).filter(Boolean).join(', '),
      cena: c.price === null ? '' : kc(c.price), zbyva: '', faktura: c.invoiceNo, splatnost: d(invoiceDue(s, c)), podpis: s.settings.signature,
      polozky: itemLines(purchase ? itemsOf(c, purchase) : c.items), dodavatel: purchase ? s.suppliers.find((x) => x.id === purchase.supplier)?.name ?? '' : '',
    };
    const fill = (t) => t.replace(/\{(\w+)\}/g, (all, k) => v[k] ?? all);
    const t = mailText(s, key);
    const missing = (line) => [...line.matchAll(/\{(\w+)\}/g)].some(([, k]) => v[k] === '');
    return {
      subject: fill(t.subject).replace(/[\s,]+$/, ''),
      body: t.body.split('\n').filter((line) => !missing(line)).map(fill).join('\n').replace(/\u00a0/g, ' '),
    };
  }

  /* ---------- Seznamy ---------- */

  const job = (c) => c.section !== 'poptavka' && !c.cancelled;
  const install = (c) => job(c) && open(c) && c.section !== 'servis' && !c.steps.montaz;
  const open = (c) => !c.cancelled && !c.steps.dokonceno;
  /** Vyřízené: dokončené a zrušené. V pracovních seznamech nejsou, mají vlastní stránku. */
  const CLOSED = {
    vyrizene: ['Všechny vyřízené', (c) => !open(c)],
    hotove: ['Dokončené', (c) => job(c) && c.steps.dokonceno && !c.cancelled],
    zrusene: ['Zrušené', (c) => c.cancelled],
  };
  const closedOn = (c) => (open(c) ? '' : !c.cancelled ? c.steps.dokonceno : c.events.map((e) => e.at.slice(0, 10)).sort().at(-1) ?? c.receivedOn);
  function filters(section) {
    if (section === 'poptavka') {
      const inq = (c) => c.section === 'poptavka' && !c.cancelled;
      return {
        aktivni: ['Otevřené', inq],
        zamerit: ['K zaměření', (c) => inq(c) && !c.steps.zamereno],
        nabidka: ['Čeká na nabídku', (c) => inq(c) && c.steps.zamereno && !c.steps.nabidka],
        prevedene: ['Převedené na zakázku', (c) => c.section !== 'poptavka' && c.inqSeq],
      };
    }
    const all = {
      aktivni: ['Rozpracované', open],
zamerit: ['K zaměření', (c) => job(c) && open(c) && !c.steps.zamereno && !c.steps.objednano && !c.steps.fap && !c.steps.montaz],
      objednat: ['Čeká na objednání', (c) => job(c) && open(c) && toOrder(c)],
      fap: ['Čeká na fakturu dodavatele', (c) => job(c) && open(c) && c.steps.objednano && !c.steps.fap],
      planovat: ['Domluvit montáž', (c) => install(c) && c.steps.fap && !c.steps.termin],
      montaz: ['Montáž naplánovaná', (c) => install(c) && c.steps.termin],
      fakturovat: ['K fakturaci', (c) => job(c) && !c.free && c.steps.montaz && !c.steps.fav && !c.steps.zaplaceno],
      nezaplaceno: ['Nezaplaceno', (c) => job(c) && !c.free && (c.steps.fav || c.steps.montaz) && !c.steps.zaplaceno],
      ...(section ? {} : { ...CLOSED, vse: ['Vše', () => true] }),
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
        ['Rozměr', i.width || i.height ? `${i.width ?? '?'} × ${i.height ?? '?'}` : ''], ['Poznámka k produktu', i.note], ['Zaměření', Object.entries(i.params ?? {}).map((x) => x.join(': ')).join(', ')]]),
      ...c.purchases.flatMap((p) => [['Dodavatel', sup(p.supplier)], ['Faktura dodavatele', p.invoiceNo], ['Poznámka k objednávce', p.note]]),
      ...c.events.filter((e) => e.kind === 'poznamka').map((e) => ['Poznámka', e.text]),
    ].filter(([, t]) => t);
  }
  const wordsOf = (q) => fold(q).split(/\s+/).filter(Boolean);
  const haystack = (s, c) => fold([...texts(s, c).map(([, t]) => t), c.phone.replace(/\s/g, '')].join(' '));

  /** Hledání bez zvoleného stavu prochází všechno, i dokončené. */
  function search(s, section, f = {}) {
    const words = wordsOf(f.q);
    const exact = (c) => (words.length === 1 && fold(numberOf(c)) === words[0] ? 1 : 0);
    const defs = { ...filters(section), ...CLOSED };
    const test = defs[f.stav]?.[1] ?? (words.length && !section ? () => true : defs.aktivni[1]);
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

  /** Vyplní zaměření prvními možnostmi, ať je vidět, jak vypadá hotové. */
  function sampleMeasure(s, it) {
    const form = s.settings.forms.find((x) => fold(it.name).includes(fold(x.name).split(' ').at(-1)) && x.category === it.category);
    if (!form) return;
    it.form = form.id;
    for (const x of parseFields(form.fields)) if (x.required) it.params[x.label] = x.options[0] ?? (x.number ? '250' : 'bílá');
  }

  function addSamples(s) {
    const crew = s.users.filter((u) => u.installer && u.active).map((u) => u.id);
    const supplier = (name) => s.suppliers.find((x) => x.name === name)?.id;
    const first = s.cases.length;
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
          width: width && width + k * 150, height, qty: 1, supplier: supplier(sup) ?? 0, form: 0, params: {}, note: k ? '' : ['', 'Ovládání vpravo.', 'Vrtat do rámu.', 'Pozor na parapet.'][i % 4],
        });
      }
      if (sup && supplier(sup)) c.purchases.push({ id: newId(s), supplier: supplier(sup), orderedOn: '', invoiceNo: '', invoiceOn: '', note: '' });
      if (width && done) for (const it of c.items) sampleMeasure(s, it);
      if (i % 4 === 1) { log(s, c, ['Volat předem.', 'Doma až po 15. hodině.', 'Klíče u sousedů.'][i % 3], 'poznamka'); stamp(age); }
      if (viaInquiry) { convert(s, c.id, section); stamp(Math.max(0, age - 1)); }
      if (section !== 'poptavka' && i % 5) c.price = price * count;

      Object.keys(STEPS[section]).filter((k) => k !== 'termin').slice(0, done).forEach((step, k) => {
        if (!c.purchases.length && (step === 'objednano' || step === 'fap')) return;
        const ago = Math.max(0, Math.round(age - ((k + 1) * age) / (done + 1)));
        const date = today(-ago);
        if (step === 'fap') c.purchases.forEach((p) => Object.assign(p, { invoiceNo: String(fap + Math.floor(i / 4)), invoiceOn: date }));
        if (step === 'fav') c.invoiceNo = `FAV${date.slice(0, 4)}${pad(i + 1, 4)}`;
        if (step === 'montaz' && STEPS[section].termin) { setStep(s, c, 'termin', date); stamp(ago); }
        setStep(s, c, step, date);
        stamp(ago);
      });
      if (STEPS[section].termin && done === 3 && plan > 0) { setStep(s, c, 'termin', today(plan)); stamp(0); }
      return c;
    };
    // Žaluzie a vrata na jedné zakázce, každé od jiného dodavatele.
    const mixed = (age, waiting) => {
      const c = add('zakazka', SAMPLE_GOODS[6], age, 1);
      const it = { id: newId(s), category: 'vnitrni', subtype: '', name: 'Horizontální žaluzie', place: 'kuchyň', width: 1200, height: 1350, qty: 2, note: '', supplier: 0, form: 0, params: {} };
      c.items.push(it);
      sampleMeasure(s, it);
      if (supplier('Climax')) setSupplier(s, c, it, supplier('Climax'));
      if (!waiting || c.purchases.length < 2) return;
      // Objednáno u obou, faktura zatím přišla jen od jednoho.
      setStep(s, c, 'objednano', today(1 - age));
      setInvoices(s, c, { [c.purchases[0].id]: { invoiceNo: '1040', invoiceOn: today(-1) } });
    };
    const G = SAMPLE_GOODS, H = SAMPLE_HORRMAN, V = SAMPLE_SERVICE;

    // Nejdřív starší hotové, ať čísla jdou podle času.
    [[82, 7], [76, 7], [71, 7], [64, 7], [58, 7], [51, 7], [47, 7], [41, 5], [36, 4], [31, 5], [27, 3], [24, 3], [21, 3], [18, 2], [15, 2], [12, 2], [9, 1], [7, 1], [4, 0], [2, 0]]
      .forEach(([age, done], i) => add('zakazka', G[i % 8], age, done, done >= 4 ? null : [0, 1, 1, 2, 3, 5, 6, 8, null, null][i % 10], i % 3 !== 0));
    [[70, 7], [62, 7], [49, 7], [38, 5], [29, 3], [22, 2], [16, 2], [10, 1], [5, 0], [3, 0]]
      .forEach(([age, done], i) => add('horrman', H[i % 4], age, done, done >= 5 ? null : [0, 2, 4, 7, 9, null][i % 6], i % 2 === 0));
    [[55, 6], [44, 6], [33, 6], [25, 4], [19, 3], [14, 2], [11, 1], [8, 0], [6, 0], [4, 0], [2, 0], [1, 0]]
      .forEach(([age, done], i) => add('servis', V[i % 6], age, done, done >= 4 ? null : [-2, 0, 1, 3, -1, 2, 6, 4, null][i % 9], i % 2 === 1));
    [[20, 3], [17, 3], [13, 2], [11, 2], [9, 2], [7, 1], [6, 1], [5, 0], [3, 1], [2, 0], [1, 0], [1, 0], [0, 0], [0, 0]]
      .forEach(([age, done], i) => add('poptavka', i % 5 === 4 ? H[0] : i % 5 === 3 ? V[i % 6] : G[(i * 3) % 8], age, done, done >= 2 || age === 5 ? null : [1, 2, 4, 5][i % 4]));
    mixed(3);
    mixed(6, true);
    // Od každého hlídání jeden příklad do přehledu.
    const fresh = s.cases.slice(first);
    const late = fresh.find((c) => c.steps.objednano && !c.steps.fap && c.purchases.length);
    if (late) late.purchases[0].dueOn = today(-2);
    const unpaid = fresh.find((c) => c.steps.fav && !c.steps.zaplaceno);
    if (unpaid) unpaid.invoiceDue = today(-3);
    // Starší hotová vrata mají roční servis, dvěma se blíží.
    fresh.filter((c) => c.category === 'vrata' && c.steps.dokonceno).forEach((c, i) => Object.assign(c, { serviceEvery: 12, serviceOn: [today(-4), today(12)][i] ?? '' }));
    for (const [section, goods, age, why] of [['poptavka', G[4], 1, 'zákazník vybral jinou firmu'], ['zakazka', G[1], 1, 'zákazník si to rozmyslel']]) {
      const c = add(section, goods, age, 1);
      c.cancelled = true;
      log(s, c, `Zrušeno: ${why}`);
    }
  }

  const api = {
    FORMS, parseFields, missing, ensurePurchase, setSupplier, itemsOf, pending, toOrder, invoiceMany, setInvoices, setOrdered, invoiced, partial, needsPlan, town, place, nearby,
    WATCH, MAILS, MAIL_FIELDS, KINDS, DONE_STEP, upgrade, addDays, addMonths, monday, kindOf, planDone, plan, move, clashes, serviceDue, createService,
    invoiceDue, watch, customers, goods, mailText, mail, SECTIONS, CATEGORIES, SUBTYPES, STEPS, UserError, today, d, kc, fold, emptyState, newId, formatNumber, numberOf, nextSeq,
    find, log, saveCase, convert, setStep, setFree, stage, nextStep, syncPurchases, status, CLOSED, closedOn, filters, search, texts, wordsOf, addSamples,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.CRM = api;
})(globalThis);

'use strict';
/* Pravidla CRM: číslování, stavy, objednávka z poptávky, plánování, vyhledávání. Bez vazby na stránku, aby šla testovat. */
(function (root) {
  /* Dva seznamy. Servis je druh poptávky, objednávka vždy vzniká z poptávky. Hörmann má vlastní seznam i číselnou řadu. */
  const SECTIONS = {
    poptavka: { label: 'Poptávky', one: 'Poptávka', add: 'Nová poptávka', path: 'poptavky' },
    servis: { label: 'Servis', one: 'Servis', add: 'Nový servis', path: 'poptavky' },
    zakazka: { label: 'Objednávky', one: 'Objednávka', add: 'Nová objednávka', path: 'objednavky' },
  };
  const CATEGORIES = { vnitrni: 'Vnitřní stínění', venkovni: 'Venkovní stínění', vrata: 'Vrata', ostatni: 'Ostatní' };
  /** Stavy poptávky a servisu jdou po řadě, u objednávky se kroky odškrtávají zvlášť. Bez dat. */
  const STEPS = {
    poptavka: { zamerit: 'Zaměřit', zamereno: 'Zaměřeno', nabidka: 'Nabídka', vyrizeno: 'Vyřízeno' },
    servis: { nevyrizeno: 'Nevyřízeno', vyrizeno: 'Vyřízeno' },
    zakazka: { objednano: 'Objednáno', fap: 'Faktura přijatá', fav: 'Faktura vydaná' },
  };
  /** Nabídka názvů k typu výrobku, napsat jde i cokoli jiného. */
  const NAMES = {
    vnitrni: ['Horizontální žaluzie', 'Vertikální žaluzie', 'Plisé', 'Látková roleta', 'Roleta den a noc', 'Římská roleta'],
    venkovni: ['Venkovní žaluzie', 'Předokenní roleta', 'Screenová roleta', 'Markýza', 'Pergola'],
    vrata: ['Garážová vrata', 'Průmyslová vrata', 'Pohon vrat', 'Ovladač k vratům'],
    ostatni: ['Síť proti hmyzu', 'Vchodové dveře', 'Vnitřní parapet'],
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
  const workday = (date) => { let x = addDays(date, 1); while ([0, 6].includes(at(x).getDay())) x = addDays(x, 1); return x; };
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

  const AWAY = { dovolena: 'Dovolená', nemoc: 'Nemoc', jine: 'Volno' };
  const LOST = ['Cena', 'Termín', 'Vybral jinou firmu', 'Rozmyslel si to', 'Neozval se'];

  const newId = (s) => ++s.lastId;
  const NEW_CASE = { customer: '', contact: '', phone: '', email: '', address: '', description: '', state: '', steps: {}, fap: {}, fav: '', mounted: false, suppliers: [], deposit: null, claim: '',
    plannedOn: '', plannedTime: '', plannedHours: 0, days: 1, past: [], users: [], items: [], photos: [], events: [], legacy: [], cancelled: false, closeReason: '', closedOn: '', deleted: false, hormann: false, year: 0, no: 0, inqNo: 0 };

  function emptyState() {
    const s = { version: 2, lastId: 0, me: 0, settings: { hours: 1, deposit: '' }, users: [], suppliers: [], cases: [], absences: [], events: [], eventNo: 0 };
    const people = [['Patrik', 'P', '#3d5a80', false], ['Montér A', 'A', '#8a5a00', true], ['Montér B', 'B', '#c2410c', true],
      ['Montér G', 'G', '#b0307a', true], ['Montér M', 'M', '#2f7d32', true], ['Montér V', 'V', '#1f6fa8', true]];
    for (const [name, mark, color, installer] of people) s.users.push({ id: newId(s), name, mark, color, installer, active: true });
    s.me = s.users[0].id;
    for (const name of ['Alfa', 'Alupra', 'Climax', 'Hörmann', 'Suys', 'Trido']) s.suppliers.push({ id: newId(s), name, phone: '', email: '', note: '', active: true });
    return s;
  }

  /* ---------- Převod dat ze starší, podrobnější verze ---------- */

  /** Co nová podoba nemá vlastní políčko, zůstane u záznamu jako text „Údaje ze starší verze“ a jde i vyhledat. */
  function upgrade(s) {
    if (s.version >= 2) return s;
    const supplier = (id) => s.suppliers.find((x) => x.id === id)?.name ?? '';
    const names = (ids) => (ids ?? []).map((id) => s.users.find((u) => u.id === id)?.name).filter(Boolean).join(', ');
    const PAY = { hotove: 'hotově', prevodem: 'převodem' };
    const STEP = { kontakt: 'Kontaktován', zamereno: 'Zaměřeno', nabidka: 'Nabídka', objednano: 'Objednáno', fap: 'Faktura dodavatele', dorazilo: 'Zboží dorazilo', termin: 'Termín montáže', montaz: 'Namontováno', fav: 'Vyfakturováno', zaplaceno: 'Zaplaceno', dokonceno: 'Vyřízeno' };
    const SUB = { montaz: 'Montáž', servis: 'Servis' };
    const oldNo = (section, year, seq) => {
      const yy = pad(year % 100);
      const letter = { poptavka: 'P', horrman: 'H', servis: 'S' }[section];
      return letter ? `${letter}${yy}-${pad(seq, 3)}` : year === thisYear() ? String(seq) : `${seq}/${yy}`;
    };
    const said = (p) => [supplier(p.supplier), p.orderedOn && `objednáno ${d(p.orderedOn)}`, p.dueOn && `slíbeno ${d(p.dueOn)}`, p.arrivedOn && `dorazilo ${d(p.arrivedOn)}`, (p.invoiceNo || p.invoiceOn) && `faktura ${[p.invoiceNo, p.invoiceOn && d(p.invoiceOn)].filter(Boolean).join(' z ')}`, p.stornoOn && `zrušeno ${d(p.stornoOn)}`, p.note].filter(Boolean).join(', ');
    const maker = s.cases.some((c) => c.section === 'horrman') && (s.suppliers.find((x) => isHormann(x))?.id ?? (s.suppliers.push({ id: newId(s), name: 'Hörmann', phone: '', email: '', note: '', active: true }), s.lastId));
    const origin = new Map(s.cases.map((c) => [c.id, c.section === 'poptavka' ? oldNo('poptavka', c.inqYear, c.inqSeq) : oldNo(c.section, c.year, c.seq)]));
    s.cases = s.cases.map((c) => {
      const t = c.steps ?? {};
      const buys = c.purchases ?? [];
      const complaints = c.complaints ?? [];
      const open = complaints.filter((x) => !x.solvedOn);
      const extra = c.extra ?? [];
      const wasOrder = c.section === 'zakazka' || c.section === 'horrman';
      // Nezaměřená zakázka, na které se ještě nic nedělalo, patří v nové podobě mezi poptávky ve stavu Zaměřit.
      const back = wasOrder && !c.cancelled && !['zamereno', 'objednano', 'fap', 'dorazilo', 'termin', 'montaz', 'fav', 'zaplaceno', 'dokonceno'].some((k) => t[k]) && !buys.some((p) => p.orderedOn || p.invoiceNo || p.invoiceOn);
      const section = back ? 'poptavka' : c.section === 'horrman' ? 'zakazka' : c.section;
      const n = { ...structuredClone(NEW_CASE), id: c.id, section, receivedOn: c.receivedOn, cancelled: false, deleted: Boolean(c.deleted), events: c.events ?? [] };
      for (const k of ['customer', 'contact', 'phone', 'email', 'address', 'description', 'plannedOn', 'plannedTime']) n[k] = c[k] ?? '';
      n.plannedHours = c.plannedHours || 0;
      n.users = c.users ?? [];
      n.photos = (c.photos ?? []).map(({ id, item, at: on, kind }) => ({ id, item: item ?? 0, at: on, kind: kind ?? '' }));
      // Rozměr, kusy a pozice se složí do Rozměrů, zaměřené údaje a poznámka do Konfigurace.
      n.items = (c.items ?? []).map((i) => ({ id: i.id, category: CATEGORIES[i.category] ? i.category : 'ostatni', name: i.name ?? '', note: [i.qty > 1 && `${i.qty} ks`, (i.width || i.height) && `${i.width || '?'} × ${i.height || '?'} mm`, i.place].filter(Boolean).join(', '), note2: [i.subtype && SUB[i.subtype].toLowerCase(), ...Object.entries(i.params ?? {}).map(([k, v]) => `${k}: ${v}`), i.note].filter(Boolean).join(', ') }));
      if (!n.items.length && CATEGORIES[c.category]) n.items.push({ id: newId(s), category: c.category, name: '', note: c.subtype ? SUB[c.subtype] : '', note2: '' });
      n.suppliers = [...new Set([...buys.map((p) => p.supplier), ...(c.items ?? []).map((i) => i.supplier), c.section === 'horrman' ? maker : 0].filter(Boolean))];
      if (c.section === 'horrman' && !back) Object.assign(n, { hormann: true, year: c.year, no: c.seq });
      const old = (label, ...text) => { const x = text.filter(Boolean).join(', '); if (x) n.legacy.push([label, x]); };
      old('Původní číslo', origin.get(c.id), wasOrder && c.inqSeq ? `z poptávky ${oldNo('poptavka', c.inqYear, c.inqSeq)}` : '');
      old('Vrata', c.subtype && SUB[c.subtype]);
      old('Kroky', ...Object.entries(STEP).filter(([k]) => t[k]).map(([k, l]) => `${l} ${d(t[k])}`));
      old('Cena', c.price !== null && c.price !== undefined && kc(c.price), c.free && 'bez placení');
      old('Platba', PAY[c.pay]);
      for (const p of c.payments ?? []) old('Zaplaceno', `${kc(p.amount)} ${PAY[p.pay] ?? ''}`.trim(), d(p.on), p.note);
      if (c.deposit) old('Záloha', c.deposit.percent && `${c.deposit.percent} %`, c.deposit.amount && kc(c.deposit.amount), c.deposit.no && `faktura ${c.deposit.no}`, c.deposit.issuedOn && `vystavená ${d(c.deposit.issuedOn)}`, c.deposit.dueOn && `splatná ${d(c.deposit.dueOn)}`);
      for (const p of buys) old('Objednávka u dodavatele', said(p));
      old('Splatnost naší faktury', d(c.invoiceDue));
      for (const e of extra) old(e.unfinished ? 'Nedokončená návštěva' : e.done ? 'Návštěva' : 'Další den', d(e.on), e.time, names(e.users));
      if (c.again) old('Přijet znovu', d(c.again.on), c.again.note);
      if (c.part) old('Čekalo se na díl', c.part.note || d(c.part.on));
      if (c.serviceEvery) old('Pravidelný servis', `každých ${c.serviceEvery} měsíců`, c.serviceOn && `příště ${d(c.serviceOn)}`);
      if (c.origin && origin.has(c.origin)) old('Navazuje na', origin.get(c.origin));
      for (const x of complaints) old(x.solvedOn ? 'Vyřešená reklamace' : 'Reklamace', x.title, x.name, x.text, supplier(x.supplier), x.vendorNo && `číslo ${x.vendorNo}`, x.verdict && { uznano: 'uznáno', zamitnuto: 'zamítnuto' }[x.verdict], x.solvedOn && `vyřešeno ${d(x.solvedOn)}`, ...(x.talks ?? []).map((y) => `${d(y.on)} ${y.with}: ${y.text}`));
      n.claim = open.map((x) => [x.title || x.name, x.text].filter(Boolean).join(': ')).join('\n');
      if (c.deposit) {
        const amount = c.deposit.amount ?? (c.deposit.percent && c.price ? Math.round((c.price * c.deposit.percent) / 100) : null);
        const got = (c.payments ?? []).reduce((sum, p) => sum + p.amount, 0);
        n.deposit = { size: [c.deposit.percent && `${c.deposit.percent} %`, amount && (c.deposit.percent ? `(${kc(amount)})` : kc(amount))].filter(Boolean).join(' '), paid: Boolean(t.zaplaceno || (got > 0 && got >= (amount ?? 0))) };
      }
      n.past = extra.filter((e) => e.done).map((e) => ({ on: e.on, time: e.time, hours: e.hours, users: e.users, kind: e.kind }));
      n.days = 1 + extra.filter((e) => !e.done).length;
      const done = t.montaz || t.dokonceno;
      if (section === 'poptavka') {
        n.state = c.cancelled ? 'vyrizeno' : t.nabidka ? 'nabidka' : t.zamereno ? 'zamereno' : 'zamerit';
        if (c.cancelled) n.closeReason = c.cancelReason || 'Zrušeno';
      } else if (section === 'servis') {
        n.state = c.cancelled || done ? 'vyrizeno' : 'nevyrizeno';
        if (c.cancelled) n.closeReason = c.cancelReason || 'Zrušeno';
        const bills = buys.map((p) => p.invoiceNo).filter(Boolean);
        if (c.invoiceNo) old('Naše faktura', c.invoiceNo);
        if (bills.length) old('Faktura dodavatele', bills.join(', '));
      } else {
        for (const p of buys) if (p.invoiceNo) n.fap[p.supplier] = [n.fap[p.supplier], p.invoiceNo].filter(Boolean).join(', ');
        if (t.objednano || buys.some((p) => p.orderedOn) || t.fap || t.dorazilo || done) n.steps.objednano = true;
        // Přijatá faktura teď znamená, že je vše připravené. Dřív to samé říkalo i Zboží dorazilo.
        if (t.fap || t.dorazilo || done) n.steps.fap = true;
        n.mounted = Boolean(done);
        n.cancelled = Boolean(c.cancelled);
        if (c.cancelled) n.closeReason = c.cancelReason || '';
        if (done && (t.fav || t.zaplaceno || c.free)) { n.steps.fav = true; n.fav = c.invoiceNo ?? ''; }
        else if (done) n.fav = '';
        // Vydaná faktura zakázku uzavírá, proto se ta vystavená před montáží jen poznamená.
        if (!n.steps.fav && c.invoiceNo) old('Naše faktura vystavená předem', c.invoiceNo, t.fav && d(t.fav));
      }
      if (planDone(n) && section === 'poptavka' && n.plannedOn) { n.past.push({ on: n.plannedOn, time: n.plannedTime, hours: n.plannedHours, users: n.users, kind: 'zamereni' }); n.plannedOn = n.plannedTime = ''; }
      if (!n.plannedOn) n.days = 1;
      const lastDay = [done, t.dokonceno, c.cancelled && c.cancelledOn].filter(Boolean).sort().at(-1);
      n.closedOn = isOpen(n) ? '' : lastDay || n.events[0]?.at.slice(0, 10) || c.receivedOn;
      if (back) n.events.unshift({ user: s.me, kind: 'zmena', text: `Zakázka ${origin.get(c.id)} ještě nebyla zaměřená, proto je mezi poptávkami`, at: `${today()} 00:00`, n: ++s.eventNo });
      n.hadInquiry = c.section === 'poptavka' || c.section === 'servis' || back || Boolean(c.inqSeq);
      return n;
    });
    // Čísla od 1 podle toho, jak záznamy vznikaly. Koš číslo dostane až při obnovení.
    const order = s.cases.filter((c) => !c.deleted).sort((a, b) => a.receivedOn.localeCompare(b.receivedOn) || a.id - b.id);
    order.filter((c) => c.hadInquiry).forEach((c, i) => { c.inqNo = i + 1; });
    order.filter((c) => c.section === 'zakazka' && !c.hormann).forEach((c, i) => { c.no = i + 1; });
    s.cases.forEach((c) => { delete c.hadInquiry; });
    s.settings = { hours: s.settings.hours || 1, deposit: s.settings.deposit ? `${s.settings.deposit} %` : '' };
    s.absences ??= [];
    s.events ??= [];
    for (const k of ['invoicesLinked', 'ordersLinked', 'visitsLinked', 'serviceSimple', 'samplesClean', 'claimsLinked']) delete s[k];
    s.version = 2;
    logShared(s, 'CRM převedené na jednodušší verzi');
    return s;
  }

  /* ---------- Čísla ---------- */

  const isOrder = (c) => c.section === 'zakazka';
  /** Objednávky 1, 2, 3… bez ohledu na rok. Hörmann jako na papíře H26-001, každý rok znovu. Poptávky a servis P1, P2, P3… */
  const numberOf = (c) => (!isOrder(c) ? (c.inqNo ? `P${c.inqNo}` : '–') : !c.no ? '–' : c.hormann ? `H${pad(c.year % 100)}-${pad(c.no, 3)}` : String(c.no));
  const top = (list) => 1 + Math.max(0, ...list);
  const nextInquiry = (s) => top(s.cases.filter((c) => !c.deleted).map((c) => c.inqNo));
  const nextOrder = (s, hormann = false, year = thisYear()) => top(s.cases.filter((c) => !c.deleted && isOrder(c) && c.hormann === hormann && (!hormann || c.year === year)).map((c) => c.no));
  /** Po obnovení z koše nesmí být dvě stejná čísla. */
  function renumber(s, c) {
    const taken = (test) => s.cases.some((x) => x !== c && !x.deleted && test(x));
    if (c.inqNo ? taken((x) => x.inqNo === c.inqNo) : !isOrder(c)) { c.inqNo = 0; c.inqNo = nextInquiry(s); }
    if (isOrder(c) && (!c.no || taken((x) => isOrder(x) && numberOf(x) === numberOf(c)))) { c.no = 0; c.no = nextOrder(s, c.hormann, c.year || thisYear()); }
  }
  /** Přesun mezi objednávkami a Hörmannem: dostane další číslo druhé řady. */
  function setSeries(s, c, hormann) {
    if (!isOrder(c) || c.hormann === hormann) return;
    const from = numberOf(c);
    Object.assign(c, { no: nextOrder(s, hormann), hormann, year: hormann ? thisYear() : 0 });
    log(s, c, `Číslo ${from} změněné na ${numberOf(c)}`);
  }

  /* ---------- Stavy ---------- */

  const isHormann = (x) => /^ho?r+man/.test(fold(x.name).replace(/^hoer/, 'hor'));
  /** Podle dodavatele se předvybere, do které řady objednávka patří. */
  const fromHormann = (s, c) => c.suppliers.some((id) => s.suppliers.some((x) => x.id === id && isHormann(x)));
  /** Na kolik dodavatelských faktur se čeká: každý dodavatel má svou, bez dodavatele je jedna. */
  const fapKeys = (c) => (c.suppliers.length ? c.suppliers : [0]);
  const fapCount = (c) => fapKeys(c).filter((k) => c.fap[k]).length;
  /** Hotovo je, až když je zapsaná faktura od každého dodavatele, nebo když to člověk odškrtne bez čísla. */
  const hasFap = (c) => Boolean(c.steps.fap) || fapKeys(c).every((k) => c.fap[k]);
  const hasFav = (c) => Boolean(c.steps.fav || c.fav);
  const stepDone = (c, k) => (k === 'fap' ? hasFap(c) : k === 'fav' ? hasFav(c) : Boolean(c.steps[k]));
  /** Objednávka je otevřená až do vydané faktury, poptávka a servis do Vyřízeno. */
  const isOpen = (c) => !c.cancelled && (isOrder(c) ? !hasFav(c) : c.state !== 'vyrizeno');
  /** Ještě je co řešit: nedokončený záznam, nebo hotový s reklamací. Do seznamu rozpracovaných se hotový nevrací. */
  const isActive = (c) => !c.cancelled && (isOpen(c) || Boolean(c.claim));
  /** Všechno zboží je tady, může se montovat. Z montáží zmizí až vydanou fakturou. */
  const toMount = (c) => isOrder(c) && isOpen(c) && hasFap(c);

  /** Kde objednávka je: nova, objednano, fap, hotovo, fav. */
  const stage = (c) => (!isOrder(c) ? c.state : hasFav(c) ? 'fav' : c.mounted ? 'hotovo' : hasFap(c) ? 'fap' : c.steps.objednano || fapCount(c) ? 'objednano' : 'nova');
  function status(c) {
    if (c.cancelled) return ['Zrušeno', 'off'];
    if (!isOrder(c)) return [STEPS[c.section][c.state], c.state === 'vyrizeno' ? 'done' : c.state === 'zamerit' || c.state === 'nevyrizeno' ? 'new' : 'run'];
    const n = fapCount(c);
    return { nova: ['Objednat', 'new'], objednano: n ? [`Faktura ${n} ${fapKeys(c).length < 5 ? 'ze' : 'z'} ${fapKeys(c).length}`, 'part'] : ['Objednáno', 'run'], fap: ['K montáži', 'plan'], hotovo: ['Hotovo, chybí faktura', 'part'], fav: ['Vyřízeno', 'done'] }[stage(c)];
  }
  function touch(c) {
    if (isOpen(c)) c.closedOn = '';
    else c.closedOn ||= today();
  }

  /** Posun poptávky nebo servisu na zvolený stav, i zpátky. */
  function setState(s, c, state, reason = '') {
    const label = STEPS[c.section]?.[state];
    if (isOrder(c) || !label) throw new UserError('Neznámý stav.');
    if (c.state === state) return;
    const keys = Object.keys(STEPS.poptavka);
    if (c.section === 'poptavka') {
      if (c.state === 'zamerit') archive(c);
      // Zpátky k zaměření se vrátí i jeho termín.
      if (state === 'zamerit' && keys.indexOf(c.state) > 0 && c.past.at(-1)?.kind === 'zamereni') {
        const e = c.past.pop();
        Object.assign(c, { plannedOn: e.on, plannedTime: e.time, plannedHours: e.hours, users: e.users });
      }
    }
    c.state = state;
    c.closeReason = state === 'vyrizeno' ? reason : '';
    touch(c);
    log(s, c, `Stav: ${label}${c.closeReason ? `, ${c.closeReason}` : ''}`);
  }
  /** Krok objednávky bez data. Zrušený krok smaže i čísla faktur, jinak by zůstal hotový. */
  function setStep(s, c, step, on) {
    if (!isOrder(c) || !STEPS.zakazka[step]) throw new UserError('Neznámý krok.');
    if (on) {
      c.steps[step] = true;
      if (step === 'fap') c.steps.objednano = true;
    }
    else {
      delete c.steps[step];
      if (step === 'fap') c.fap = {};
      if (step === 'fav') c.fav = '';
    }
    touch(c);
    log(s, c, `${on ? '' : 'Zrušen krok: '}${STEPS.zakazka[step]}`);
  }
  const clean = (t) => String(t ?? '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).join(', ');
  /** Čísla přijatých faktur: { id dodavatele: „FAP1, FAP2“ }. Neuvedení dodavatelé zůstanou. */
  function setFap(s, c, bills) {
    for (const k of Object.keys(bills)) {
      const no = clean(bills[k]);
      if ((c.fap[k] ?? '') === no) continue;
      if (no) { c.fap[k] = no; c.steps.objednano = true; } // bez objednání by faktura nepřišla
      else { delete c.fap[k]; delete c.steps.fap; }
      const name = s.suppliers.find((x) => x.id === Number(k))?.name;
      log(s, c, `Faktura přijatá${name ? ` ${name}` : ''}: ${no || 'číslo smazáno'}`);
    }
    touch(c);
  }
  function setFav(s, c, text) {
    const no = clean(text);
    if (c.fav === no) return;
    c.fav = no;
    if (!no) delete c.steps.fav;
    touch(c);
    log(s, c, `Faktura vydaná: ${no || 'číslo smazáno'}`);
  }
  function setMounted(s, c, on) {
    c.mounted = on;
    log(s, c, on ? 'Montáž hotová' : 'Montáž zatím není hotová');
  }
  function setSuppliers(s, c, ids) {
    const loose = [...Object.keys(c.fap)].filter((k) => !ids.includes(Number(k)));
    const nos = loose.map((k) => c.fap[k]);
    loose.forEach((k) => { delete c.fap[k]; });
    c.suppliers = ids;
    // Číslo faktury se výměnou dodavatele neztratí.
    if (nos.length) { const k = fapKeys(c)[0]; c.fap[k] = clean([c.fap[k], ...nos].filter(Boolean).join(',')); }
  }
  /** Výše zálohy: „5000“ je 5 000 Kč, procenta i jiný text zůstanou, jak je člověk napsal. */
  const depositSize = (text) => { const t = String(text ?? '').trim(); const n = t.replace(/[\s\u00a0]|Kč|,-$/gi, ''); return /^\d+$/.test(n) ? kc(Number(n)) : t.replace(/(\d)\s*%/g, '$1 %'); };
  /** Záloha je štítek s výší a s tím, jestli už je zaplacená. */
  function setDeposit(s, c, deposit) {
    const same = JSON.stringify(c.deposit) === JSON.stringify(deposit);
    if (same) return;
    const old = c.deposit;
    c.deposit = deposit;
    log(s, c, !deposit ? 'Záloha zrušena' : deposit.paid && !old?.paid ? 'Záloha zaplacená' : old?.paid && !deposit.paid ? 'Záloha zatím nezaplacená' : `Potřeba záloha${deposit.size ? ` ${deposit.size}` : ''}`);
  }
  /** Reklamace je jen štítek s poznámkou, prázdná poznámka ho sundá. */
  function setClaim(s, c, text) {
    const t = text.trim();
    if (t === c.claim) return;
    log(s, c, !t ? `${SOLVED}${c.claim}` : c.claim ? `Reklamace upravená: ${t}` : `Reklamace: ${t}`);
    c.claim = t;
  }
  function setCancelled(s, c, cancelled, reason = '') {
    Object.assign(c, { cancelled, closeReason: cancelled ? reason : '' });
    touch(c);
    log(s, c, cancelled ? `Zrušeno${reason ? `: ${reason}` : ''}` : 'Obnoveno');
  }

  /* ---------- Záznamy ---------- */

  function find(s, id) {
    const c = s.cases.find((x) => x.id === Number(id) && !x.deleted);
    if (!c) throw new UserError('Záznam neexistuje.');
    return c;
  }
  function log(s, c, text, kind = 'zmena') {
    const n = new Date();
    c.events.unshift({ user: s.me, kind, text, at: `${iso(n)} ${pad(n.getHours())}:${pad(n.getMinutes())}`, n: ++s.eventNo });
  }
  /** Založí poptávku či servis, nebo upraví kterýkoli záznam. Objednávka se zakládá jen z poptávky. */
  function saveCase(s, id, section, { suppliers, ...data }) {
    if (id) {
      const c = find(s, id);
      if (section !== c.section && !isOrder(c)) {
        if (!['poptavka', 'servis'].includes(section)) throw new UserError('Objednávku vytvoříte z poptávky.');
        const done = c.state === 'vyrizeno';
        c.section = section;
        c.state = done ? 'vyrizeno' : section === 'servis' ? 'nevyrizeno' : 'zamerit';
        log(s, c, `Změněno na ${SECTIONS[section].one.toLowerCase()}`);
      }
      Object.assign(c, data);
      if (!c.plannedOn) Object.assign(c, { plannedTime: '', days: 1 });
      if (suppliers) setSuppliers(s, c, suppliers);
      touch(c);
      log(s, c, 'Upraveny údaje');
      return c;
    }
    if (!['poptavka', 'servis'].includes(section)) throw new UserError('Objednávku vytvoříte z poptávky.');
    const c = { ...structuredClone(NEW_CASE), id: newId(s), section, receivedOn: today(), state: section === 'servis' ? 'nevyrizeno' : 'zamerit', inqNo: nextInquiry(s), ...data, suppliers: suppliers ?? [] };
    s.cases.push(c);
    log(s, c, SECTIONS[section].add);
    return c;
  }
  /** Z poptávky objednávka s dalším číslem v řadě. Vše vyplněné zůstává a zboží je tím objednané. */
  function toOrder(s, c, hormann = fromHormann(s, c)) {
    if (isOrder(c)) return c;
    if (c.section === 'servis') throw new UserError('Servis nejdřív v úpravě údajů změňte na poptávku.');
    const from = numberOf(c);
    if (c.state === 'zamerit') archive(c);
    Object.assign(c, { no: nextOrder(s, hormann), hormann, year: hormann ? thisYear() : 0, section: 'zakazka', state: '', closeReason: '', steps: { ...c.steps, objednano: true } });
    touch(c);
    log(s, c, `Objednávka ${numberOf(c)} vytvořená z poptávky ${from}`);
    return c;
  }

  /** Den založení. Poptávka a servis ho mají v údajích, u objednávky je to den, kdy vznikla, podle zápisu v historii (i ze starší verze). Když tam není, zůstane prázdný. */
  const MADE = /^Objednávka .* vytvořená z poptávky| → Zakázka|^Nová zakázka/;
  const madeOn = (c) => (isOrder(c) ? c.events.find((e) => e.kind !== 'poznamka' && MADE.test(e.text))?.at.slice(0, 10) ?? '' : c.receivedOn);

  /** Vyřešené reklamace záznamu: { text, on }. Čtou se z historie a z údajů starší verze, tam je den na konci textu. */
  const SOLVED = 'Reklamace vyřešená: ';
  const UNDONE = 'Poslední krok vrácený zpět';
  const solvedClaims = (c) => [
    // Zápis, po kterém hned následuje vrácení kroku, neplatí. Historie jde od nejnovějšího.
    ...c.events.filter((e) => e.kind !== 'poznamka').filter((e, i, all) => e.text.startsWith(SOLVED) && all[i - 1]?.text !== UNDONE).map((e) => ({ text: e.text.slice(SOLVED.length), on: e.at.slice(0, 10) })),
    ...c.legacy.filter(([k]) => k === 'Vyřešená reklamace').map(([, text]) => ({ text, on: '' })),
  ];

  /* ---------- Historie změn ---------- */

  const NO = '–';
  const cut = (t) => { const x = String(t).replace(/[ \n\r\t]+/g, ' ').trim(); return x.length > 90 ? `${x.slice(0, 90)}…` : x; };
  const productName = (i) => i.name || CATEGORIES[i.category];
  /** Produkty jedním řádkem, stejné se sečtou: „3× Plisé, Síť proti hmyzu“. */
  const goods = (c) => {
    const names = c.items.map(productName);
    return [...new Set(names)].map((n) => { const count = names.filter((x) => x === n).length; return count > 1 ? `${count}× ${n}` : n; }).join(', ');
  };
  const depositText = (x) => (x ? [x.size || 'ano', x.paid ? 'zaplacená' : 'nezaplacená'].join(', ') : '');
  /** Rozdíly dvou podob jednoho záznamu jako [co, dřív, teď]. Nové pole záznamu patří i sem. */
  function differences(s, a, b) {
    const out = [];
    const put = (label, x, y) => { const [p, q] = [cut(x ?? ''), cut(y ?? '')]; if (p !== q) out.push([label, p || NO, q || NO]); };
    const names = (list, from) => list.map((id) => from.find((u) => u.id === id)?.name).filter(Boolean).join(', ');
    const when = (x) => (x.plannedOn ? `${d(x.plannedOn)}${x.plannedTime ? ` ${x.plannedTime}` : ''}` : '');
    for (const [k, label] of [['customer', 'Zákazník'], ['contact', 'Kontaktní osoba'], ['phone', 'Telefon'], ['email', 'E-mail'], ['address', 'Adresa'], ['description', 'Požadavek'], ['fav', 'Faktura vydaná'], ['claim', 'Reklamace'], ['closeReason', 'Důvod']]) put(label, a[k], b[k]);
    if (a.section === b.section && !isOrder(b)) put('Stav', STEPS[a.section][a.state], STEPS[b.section][b.state]);
    if (a.section === b.section && isOrder(b)) for (const [k, label] of Object.entries(STEPS.zakazka)) put(label, stepDone(a, k) ? 'hotovo' : '', stepDone(b, k) ? 'hotovo' : '');
    for (const k of new Set([...Object.keys(a.fap), ...Object.keys(b.fap)])) put(`Faktura přijatá ${names([Number(k)], s.suppliers)}`.trim(), a.fap[k], b.fap[k]);
    put('Montáž hotová', a.mounted ? 'ano' : 'ne', b.mounted ? 'ano' : 'ne');
    put('Přijato', d(a.receivedOn), d(b.receivedOn));
    put('Termín', when(a), when(b));
    put('Délka', a.plannedHours ? `${a.plannedHours} h` : '', b.plannedHours ? `${b.plannedHours} h` : '');
    put('Počet dní', a.days, b.days);
    put('Montéři', names(a.users, s.users), names(b.users, s.users));
    put('Dodavatel', names(a.suppliers, s.suppliers), names(b.suppliers, s.suppliers));
    put('Záloha', depositText(a.deposit), depositText(b.deposit));
    for (const i of b.items) {
      const was = a.items.find((x) => x.id === i.id);
      if (!was) continue;
      const name = productName(i);
      for (const [label, show] of [['typ', (x) => CATEGORIES[x.category]], ['název', (x) => x.name], ['rozměry', (x) => x.note], ['konfigurace', (x) => x.note2]]) put(`${name}, ${label}`, show(was), show(i));
    }
    return out;
  }
  /** Zápis mimo zakázky: lidé, dodavatelé, volno a nastavení. */
  function logShared(s, text, detail = []) {
    const n = new Date();
    s.events.unshift({ user: s.me, kind: 'zmena', text, detail, at: `${iso(n)} ${pad(n.getHours())}:${pad(n.getMinutes())}`, n: ++s.eventNo });
  }
  /** Porovná stav před změnou a po ní. Doplní „dřív → teď“ a zapíše i to, co akce sama nezapsala. */
  function audit(old, s) {
    const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    const before = new Map(old.cases.map((c) => [c.id, c]));
    for (const c of s.cases) {
      const a = before.get(c.id);
      if (!a || same(a, c)) continue;
      const diff = differences(s, a, c);
      let fresh = c.events.slice(0, c.events.length - a.events.length);
      if (!fresh.length) {
        log(s, c, 'Upraveny údaje');
        fresh = [c.events[0]];
      }
      // Co už je v textu zápisu, se neopakuje.
      const said = fold(fresh.map((e) => e.text).join(' '));
      const detail = diff.filter(([label, x, y]) => !(x === NO && said.includes(fold(y))) && !(y === 'hotovo' && said.includes(fold(label))) && !(label === 'Stav' && said.includes(fold(y))) && !(label === 'Montáž hotová' && said.includes('montaz')));
      if (detail.length) (fresh.find((e) => e.kind !== 'poznamka') ?? fresh[0]).detail = detail;
    }
    const lists = [['users', 'člověk', (u) => u.name], ['suppliers', 'dodavatel', (x) => x.name],
      ['absences', 'volno', (a) => `${s.users.find((u) => u.id === a.user)?.name}, ${AWAY[a.kind].toLowerCase()} ${d(a.from)}${a.to === a.from ? '' : ` až ${d(a.to)}`}`]];
    const WORDS = { name: 'Jméno', phone: 'Telefon', email: 'E-mail', note: 'Poznámka', mark: 'Písmeno', color: 'Barva', admin: 'Správce', installer: 'Jezdí na montáže', active: 'Aktivní' };
    const role = (u) => ({ ...u, admin: isAdmin(u) });
    const show = (v) => (v === true ? 'ano' : v === false ? 'ne' : v || NO);
    for (const [key, word, name] of lists) {
      for (const x of s[key]) {
        const a = old[key].find((y) => y.id === x.id);
        if (!a) logShared(s, `Přidáno: ${word} ${name(x)}`);
        else if (!a.gone !== !x.gone) logShared(s, `${x.gone ? 'Smazáno' : 'Vráceno'}: ${word} ${name(x)}`);
        else if (!same(a, x)) logShared(s, `Upraveno: ${word} ${name(x)}`, ((p, q) => Object.keys(WORDS).filter((k) => p[k] !== q[k]).map((k) => [WORDS[k], show(p[k]), show(q[k])]))(...(key === 'users' ? [role(a), role(x)] : [a, x])));
      }
      for (const a of old[key]) if (!s[key].some((x) => x.id === a.id)) logShared(s, `Zrušeno: ${word} ${name(a)}`);
    }
    const [m, n] = [old.settings, s.settings];
    if (m.hours !== n.hours) logShared(s, 'Nastavení: kalendář', [['Obvyklá délka práce', `${m.hours} h`, `${n.hours} h`]]);
    if ((m.deposit ?? '') !== (n.deposit ?? '')) logShared(s, 'Nastavení: obvyklá záloha', [['Výše', m.deposit || NO, n.deposit || NO]]);
    const seen = Object.keys(SEES).filter((k) => installerSees(old, k) !== installerSees(s, k));
    if (seen.length) logShared(s, 'Nastavení: co vidí montér', seen.map((k) => [SEES[k][0], show(installerSees(old, k)), show(installerSees(s, k))]));
    if (old.me !== s.me) logShared(s, `S CRM teď pracuje ${s.users.find((u) => u.id === s.me)?.name}`);
  }
  const wordsOf = (q) => fold(q).split(/\s+/).filter(Boolean);
  /** Celá historie od nejnovějšího: { e, c }, u nastavení je c prázdné. f: kdo, od, do, sekce, q. */
  function history(s, f = {}) {
    const words = wordsOf(f.q);
    const all = [...s.cases.flatMap((c) => c.events.map((e) => ({ e, c }))), ...s.events.map((e) => ({ e, c: null }))];
    return all.filter(({ e, c }) => (!f.kdo || e.user === Number(f.kdo)) && (!f.od || e.at.slice(0, 10) >= f.od) && (!f.do || e.at.slice(0, 10) <= f.do)
      && (!f.sekce || (c ? c.section === f.sekce : f.sekce === 'nastaveni'))
      && (!words.length || ((t) => words.every((w) => t.includes(w)))(fold([e.text, ...(e.detail ?? []).flat(), c ? `${numberOf(c)} ${c.customer}` : ''].join(' ')))))
      .sort((a, b) => b.e.at.localeCompare(a.e.at) || (b.e.n ?? 0) - (a.e.n ?? 0));
  }

  /* ---------- Plánování: datum je vždy nepovinné ---------- */

  const KINDS = { zamereni: 'Zaměření', montaz: 'Montáž', servis: 'Servis' };
  const kindOf = (c) => c.visitKind ?? { poptavka: 'zamereni', servis: 'servis', zakazka: 'montaz' }[c.section];
  function planDone(c) {
    return Boolean(c.visitDone) || c.cancelled || (isOrder(c) ? c.mounted || hasFav(c) : c.section === 'servis' ? c.state === 'vyrizeno' : c.state !== 'zamerit');
  }
  /** Proběhlé zaměření uvolní termín pro montáž a zůstane v kalendáři jako záznam. */
  function archive(c) {
    if (!c.plannedOn) return;
    c.past.push({ on: c.plannedOn, time: c.plannedTime, hours: c.plannedHours, users: [...c.users], kind: kindOf(c) });
    Object.assign(c, { plannedOn: '', plannedTime: '', plannedHours: 0, days: 1 });
  }
  /** Všechny dny v kalendáři. Vícedenní práce má pro každý pracovní den vlastní pohled, day je jeho pořadí. */
  function visits(c) {
    const view = (o) => Object.assign(Object.create(c), o);
    const out = c.past.map((e) => view({ plannedOn: e.on, plannedTime: e.time, plannedHours: e.hours, users: e.users, visitKind: e.kind, visitDone: true, day: 0 }));
    for (let i = 0, x = c.plannedOn; c.plannedOn && i < (c.days || 1); i++, x = workday(x)) out.push(view({ plannedOn: x, day: i }));
    return out.sort((a, b) => a.plannedOn.localeCompare(b.plannedOn) || (a.plannedTime ?? '').localeCompare(b.plannedTime ?? ''));
  }
  const allVisits = (s) => s.cases.filter((c) => !c.deleted && !c.cancelled && (c.plannedOn || c.past.length)).flatMap(visits);

  function plan(s, c, { date, time = c.plannedTime, hours = c.plannedHours, users = c.users, days = c.days }) {
    Object.assign(c, { plannedOn: date, plannedTime: date ? time : '', plannedHours: date ? hours : 0, users: [...users], days: date ? days : 1 });
    log(s, c, date ? `Termín: ${KINDS[kindOf(c)].toLowerCase()} ${d(date)}${time ? ` ${time}` : ''}` : 'Zrušen termín');
  }

  /** Nedokončená práce montéra, po jeho smazání zůstane bez montéra. */
  const openJobsOf = (s, user) => s.cases.filter((c) => c.users.includes(user) && isOpen(c) && !c.mounted);
  /** Smazaný člověk zmizí z výběrů i z nedokončené práce. U hotové práce a v historii jeho jméno zůstane. */
  /* Role: správce vidí vše, montér to, co mu správce v Nastavení zapne. Není to ochrana, zatím se nikdo nepřihlašuje. */
  const isAdmin = (u) => Boolean(u && (u.admin ?? !u.installer)); // starší data roli nemají
  /** Co jde montérovi zapnout: [název, výchozí, vysvětlení]. */
  const SEES = {
    kalendar: ['Kalendář', true, ''],
    vsechny: ['Práci všech montérů', true, 'Vypnuté: jen svou a tu, která ještě nikoho nemá.'],
    penize: ['Faktury a zálohy', true, 'Čísla FAP a FAV, výši zálohy a zda je zaplacená.'],
    poptavky: ['Seznam poptávek', false, ''], objednavky: ['Seznam objednávek', false, 'I objednávky Hörmann.'],
    vyrizene: ['Vyřízené', false, ''], zakaznici: ['Seznam zákazníků', false, ''],
  };
  const installerSees = (s, k) => s.settings.see?.[k] ?? SEES[k][1];
  const sees = (s, k) => isAdmin(s.users.find((u) => u.id === s.me)) || installerSees(s, k);
  /** Smí člověk, který s CRM pracuje, tenhle záznam vidět? */
  const canSee = (s, c) => sees(s, 'vsechny') || !c.users.length || c.users.includes(s.me) || c.past.some((p) => p.users.includes(s.me));
  function needAdmin(s) {
    if (!s.users.some((u) => u.active && !u.gone && isAdmin(u))) throw new UserError('Aspoň jeden aktivní správce musí zůstat, jinak by se nikdo nedostal do Nastavení.');
  }
  function removeUser(s, id) {
    const u = s.users.find((x) => x.id === id && !x.gone);
    if (!u) throw new UserError('Tenhle člověk už je smazaný.');
    if (id === s.me) throw new UserError(`S CRM teď pracuje ${u.name}. Nejdřív nahoře vyberte někoho jiného, pak půjde smazat.`);
    const undo = { id, active: u.active, cases: openJobsOf(s, id).map((c) => c.id), absences: s.absences.filter((a) => a.user === id) };
    for (const c of s.cases.filter((x) => undo.cases.includes(x.id))) {
      c.users = c.users.filter((x) => x !== id);
      log(s, c, `${u.name} smazán z montérů, práce je ${c.users.length ? 'bez něj' : 'bez montéra'}`);
    }
    s.absences = s.absences.filter((a) => a.user !== id);
    Object.assign(u, { active: false, gone: true });
    needAdmin(s);
    return undo;
  }
  function restoreUser(s, { id, active, cases, absences }) {
    const u = s.users.find((x) => x.id === id);
    u.active = active;
    delete u.gone;
    for (const c of s.cases) if (cases.includes(c.id) && !c.users.includes(id)) { c.users.push(id); log(s, c, `${u.name} vrácen mezi montéry`); }
    s.absences.push(...absences);
  }

  const awayOn = (s, user, date) => s.absences.find((a) => a.user === user && a.from <= date && date <= a.to);
  /** Montéři, kteří v den termínu nejsou v práci: [[montér, důvod]] */
  const awayCrew = (s, v) => (v.plannedOn && !planDone(v) ? v.users.map((id) => [s.users.find((u) => u.id === id), awayOn(s, id, v.plannedOn)]).filter(([, a]) => a) : []);

  /** Kolize je překryv časů. Víc prací za den nevadí, bez zadané délky se počítá obvyklá z Nastavení. */
  const span = (s, c) => { const [hh, mi] = c.plannedTime.split(':').map(Number); const from = hh * 60 + mi; return [from, from + (c.plannedHours || s.settings.hours) * 60]; };
  function clashes(s, c) {
    if (!c.plannedOn || !c.plannedTime || planDone(c)) return [];
    const [a, b] = span(s, c);
    return s.cases.filter((x) => x.id !== c.id && !x.deleted && !x.cancelled && x.plannedOn && x.plannedTime).flatMap(visits).filter((x) => {
      if (x.plannedOn !== c.plannedOn || planDone(x) || !x.users.some((u) => c.users.includes(u))) return false;
      const [from, to] = span(s, x);
      return from < b && a < to;
    });
  }
  /** Co může dostat termín: zaměřit, připravená montáž, nevyřízený servis. */
  const needsPlan = (c) => !c.deleted && !c.plannedOn && !planDone(c) && (!isOrder(c) || hasFap(c));

  /** Obec z adresy „Ulice 1, Obec, PSČ“ */
  const town = (c) => c.address.split(',').map((x) => x.replace(/\d{3} ?\d{2}(?!\d)/, '').trim()).filter(Boolean).at(-1) ?? '';
  const place = (c) => fold(town(c)).replace(/ - .*|\d+.*/g, '').trim();
  const zip = (c) => c.address.match(/(?:^|[^\d])(\d{3}) ?\d{2}(?!\d)/)?.[1] ?? '';
  /** Kam by se dalo zajet při jedné cestě: stejná obec, nebo okolí podle začátku PSČ. */
  function nearby(s, c) {
    if (!c.address.includes(',') && !zip(c)) return [];
    return s.cases.filter((x) => x.id !== c.id && !x.deleted && !planDone(x) && (x.plannedOn >= today() || needsPlan(x)))
      .map((x) => ({ c: x, same: place(x) === place(c) })).filter(({ c: x, same }) => (same && x.address.includes(',')) || (zip(c) && zip(x) === zip(c)))
      .sort((a, b) => b.same - a.same || (a.c.plannedOn || '9').localeCompare(b.c.plannedOn || '9') || a.c.id - b.c.id);
  }

  /* ---------- Práce montéra ---------- */

  /** Tři hromádky: co zaměřit, co namontovat (přišla faktura dodavatele a naše ještě není), co opravit. */
  const WORK = {
    zamereni: ['Zaměření', (c) => c.section === 'poptavka' && c.state === 'zamerit'],
    montaz: ['Montáž', toMount],
    servis: ['Servis, opravy', (c) => c.section === 'servis' && isOpen(c)],
  };
  /** Nejdřív s termínem podle data, pak bez termínu od nejstaršího. Hotové čekající na fakturu až dole. */
  function work(s, kind, user = 0) {
    return s.cases.filter((c) => !c.deleted && WORK[kind][1](c) && (!user || !c.users.length || c.users.includes(user)))
      .sort((a, b) => a.mounted - b.mounted || (a.plannedOn || '9').localeCompare(b.plannedOn || '9') || (a.plannedTime || '99').localeCompare(b.plannedTime || '99') || a.receivedOn.localeCompare(b.receivedOn) || a.id - b.id);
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

  /* ---------- Seznamy ---------- */

  const inquiry = (c) => !isOrder(c);
  const at2 = (k) => (c) => isOrder(c) && isOpen(c) && stage(c) === k;
  /** Stavy nad seznamem. Jména jsou stejná jako kroky. */
  const LISTS = {
    poptavky: { vse: ['Vše', (c) => inquiry(c) && isOpen(c)], ...Object.fromEntries(['zamerit', 'zamereno', 'nabidka'].map((k) => [k, [STEPS.poptavka[k], (c) => c.section === 'poptavka' && c.state === k]])), servis: ['Servis', (c) => c.section === 'servis' && isOpen(c)] },
    objednavky: { vse: ['Vše', (c) => isOrder(c) && isOpen(c)], nova: ['Objednat', at2('nova')], objednano: ['Objednáno', at2('objednano')], montaz: ['K montáži', at2('fap')], hotovo: ['Hotovo, chybí faktura', at2('hotovo')] },
    vyrizene: { vse: ['Vše', (c) => !isOpen(c)], objednavky: ['Objednávky', (c) => !isOpen(c) && isOrder(c) && !c.hormann], hormann: ['Hörmann', (c) => !isOpen(c) && c.hormann], poptavky: ['Poptávky', (c) => !isOpen(c) && c.section === 'poptavka'], servis: ['Servis', (c) => !isOpen(c) && c.section === 'servis'], reklamace: ['S reklamací', (c) => !isOpen(c) && Boolean(c.claim)] },
    hledani: { vse: ['Vše', () => true] },
  };
  const base = LISTS.objednavky;
  for (const [k, hormann] of [['objednavky', false], ['hormann', true]]) LISTS[k] = Object.fromEntries(Object.entries(base).map(([x, [l, test]]) => [x, [l, (c) => c.hormann === hormann && test(c)]]));

  /** Všechen text záznamu po polích: [kde, text]. Z historie jen ručně psané poznámky, ne automatické zápisy. */
  function texts(s, c) {
    const sup = (id) => s.suppliers.find((x) => x.id === id)?.name;
    return [
      ['Číslo', [numberOf(c), isOrder(c) && c.inqNo ? `P${c.inqNo}` : ''].filter(Boolean).join(' ')],
      ['Zákazník', c.customer], ['Kontaktní osoba', c.contact], ['Telefon', c.phone], ['E-mail', c.email], ['Adresa', c.address],
      ['Požadavek', c.description], ['Druh', SECTIONS[c.section].one], ['Stav', status(c)[0]], ['Faktura vydaná', c.fav], ['Důvod', c.closeReason], ['Termín', c.plannedOn && d(c.plannedOn)], ['Založeno', madeOn(c) && d(madeOn(c))],
      ['Reklamace', c.claim && `Reklamace: ${c.claim}`], ['Záloha', c.deposit && `Záloha ${depositText(c.deposit)}`],
      ...c.users.map((id) => ['Montér', s.users.find((x) => x.id === id)?.name]), ...c.suppliers.map((id) => ['Dodavatel', sup(id)]),
      ...Object.entries(c.fap).map(([, no]) => ['Faktura přijatá', no]),
      ...c.items.flatMap((i) => [['Produkt', i.name], ['Typ', CATEGORIES[i.category]], ['Rozměry', i.note], ['Konfigurace', i.note2]]),
      ...c.events.filter((e) => e.kind === 'poznamka').map((e) => ['Poznámka', e.text]), ...c.legacy.map(([k, t]) => [`${k} (starší verze)`, t]),
    ].filter(([, t]) => t);
  }
  const haystack = (s, c) => fold([...texts(s, c).map(([, t]) => t), c.phone.replace(/\s/g, '')].join(' '));
  const DEPOSITS = { ceka: ['Čeká se na zálohu', (c) => c.deposit && !c.deposit.paid], ano: ['Záloha zaplacená', (c) => c.deposit?.paid] };

  /** f: stav, q, kat, kdo, dod, zal, rek. Shoda s celým číslem je první. */
  function search(s, list, f = {}) {
    const words = wordsOf(f.q);
    const defs = LISTS[list];
    const test = (defs[f.stav] ?? defs.vse)[1];
    const exact = (c) => (words.length === 1 && fold(numberOf(c)) === words[0] ? 1 : 0);
    return s.cases.filter((c) => {
      if (c.deleted || !test(c)) return false;
      if (f.kat && !c.items.some((i) => i.category === f.kat)) return false;
      if (f.kdo && !c.users.includes(Number(f.kdo))) return false;
      if (f.dod && !c.suppliers.includes(Number(f.dod))) return false;
      if (DEPOSITS[f.zal] && !DEPOSITS[f.zal][1](c)) return false;
      if (f.rek && !c.claim) return false;
      if (!words.length) return true;
      const hay = haystack(s, c);
      return words.every((w) => hay.includes(w));
    }).sort((a, b) => exact(b) - exact(a) || (list === 'vyrizene' ? b.closedOn.localeCompare(a.closedOn) || b.id - a.id : list === 'hledani' ? b.receivedOn.localeCompare(a.receivedOn) || b.id - a.id : isOrder(a) ? b.year - a.year || b.no - a.no : b.inqNo - a.inqNo));
  }

  /* Vymyšlené záznamy na vyzkoušení. Telefony 601 000 xxx a firmy „Vzor“ či „Ukázka“ nejsou skutečné. */
  const SAMPLE_NAMES = ['Jana Ukázková', 'Karel Příklad', 'Eva Zkušební', 'Petr Zkouška', 'Vzorová stavební s.r.o.', 'Ukázka a.s.', 'Lenka Testová', 'Milan Vzorek', 'Hana Příkladová', 'Autoservis Ukázka', 'Tomáš Modelový', 'Alena Cvičná',
    'Základní škola Vzorov', 'Josef Pokusný', 'Ivana Názorná', 'Penzion Příklad', 'Radek Vzorný', 'Marie Zkušená', 'David Ukázka', 'Truhlárna Vzorek', 'Monika Příkladná', 'Bytové družstvo Ukázka', 'Pavel Testovací', 'Zdeňka Vzorová'];
  const SAMPLE_TOWNS = ['Tábor', 'Písek', 'Milevsko', 'Bechyně', 'Soběslav', 'Sezimovo Ústí', 'Planá nad Lužnicí', 'Mladá Vožice', 'Chýnov', 'Benešov'];
  const SAMPLE_STREETS = ['Vzorová', 'Ukázková', 'Příkladná', 'Testovací', 'Zkušební'];
  // [typ, název, poznámka, další poznámka, dodavatel, co zákazník chce]
  const SAMPLE_GOODS = [
    ['vnitrni', 'Plisé', '4 ks, 900 × 1400 mm, obývací pokoj', 'látka krémová, ovládání madlem', 'Climax', 'Plisé do oken v obýváku.'],
    ['vnitrni', 'Horizontální žaluzie', '3 ks, 1200 × 1350 mm', 'bílé, řetízek vpravo', 'Climax', 'Žaluzie do plastových oken.'],
    ['venkovni', 'Venkovní žaluzie', 'Z90, 2 ks, 1800 × 2200 mm', 'antracit, motor s ovladačem', 'Climax', 'Venkovní žaluzie na motor.'],
    ['vnitrni', 'Roleta den a noc', '800 × 1300 mm, ložnice', 'vzorník ukázat u zákazníka', 'Suys', 'Rolety den a noc do ložnice.'],
    ['venkovni', 'Screenová roleta', '2400 × 2300 mm, jižní strana', 'šedá látka', 'Alfa', 'Screen na terasu.'],
    ['ostatni', 'Síť proti hmyzu', '5 oken a jedny balkonové dveře', '', 'Climax', 'Sítě do celého domu.'],
    ['vrata', 'Garážová vrata', '2500 × 2125 mm, s pohonem', 'stará demontovat a odvézt', 'Trido', 'Nová garážová vrata.'],
    ['venkovni', 'Předokenní roleta', '2 ks, 1100 × 1500 mm', 'ovládání na pásek vlevo', 'Alupra', 'Předokenní rolety do dvou oken.'],
    ['vrata', 'Garážová vrata', 'RenoMatic, 2500 × 2125 mm', 'dva ovladače', 'Hörmann', 'Vrata s pohonem do garáže.'],
    ['ostatni', 'Vchodové dveře', '1100 × 2100 mm', 'zaměřit znovu po vybourání', 'Hörmann', 'Nové vchodové dveře.'],
  ];
  const SAMPLE_SERVICE = [
    ['vrata', 'Garážová vrata', 'vyjíždějí z kolejnice', '', 'Hörmann', 'Vrata nejdou zavřít.'],
    ['vrata', 'Ovladač k vratům', '2 ks', 'naprogramovat na místě', 'Hörmann', 'Dva nové ovladače.'],
    ['vnitrni', 'Horizontální žaluzie', 'prasklý řetízek u dvou oken', '', 'Climax', 'Oprava žaluzií.'],
    ['venkovni', 'Venkovní žaluzie', 'motor nereaguje', 'vzít náhradní ovladač', 'Climax', 'Nefunguje motor.'],
    ['venkovni', 'Markýza', 'zasekává se v půlce', '', 'Alfa', 'Markýza nejde vytáhnout.'],
  ];
  /** Přidá ukázku a vrátí kreslené obrázky, které k ní patří: [id, typ, podoba]. */
  function addSamples(s) {
    // Výchozí „Montér A“ dostane v ukázce vymyšlené příjmení, skutečná jména zůstanou.
    for (const [mark, name] of Object.entries({ A: 'Adam Vzorek', B: 'Bedřich Zkouška', G: 'Gustav Příklad', M: 'Martin Ukázka', V: 'Vít Pokusný' })) {
      const u = s.users.find((x) => x.name === `Montér ${mark}`);
      if (u) u.name = name;
    }
    const me = s.me;
    const crew = s.users.filter((u) => u.installer && u.active).map((u) => u.id);
    const supplier = (name) => s.suppliers.find((x) => x.name === name)?.id ?? s.suppliers[0]?.id;
    const first = s.cases.length;
    const pictures = [];
    let n = 0;
    const office = s.users.find((u) => !u.installer)?.id ?? me;
    /** stage: poptávka zamerit|zamereno|nabidka|vyrizeno, objednávka nova|objednano|fap|hotovo|fav, servis nevyrizeno|vyrizeno. */
    const add = (kind, age, goal, x, more = {}) => {
      const [category, name, note, note2, from, want] = x;
      const order = kind === 'zakazka';
      const c = saveCase(s, 0, order ? 'poptavka' : kind, {
        customer: more.customer ?? SAMPLE_NAMES[n % SAMPLE_NAMES.length], phone: `601 000 ${pad(101 + n, 3)}`, email: n % 3 ? '' : `zakaznik${n + 1}@example.com`,
        address: `${SAMPLE_STREETS[n % 5]} ${3 + n * 7 % 90}, ${SAMPLE_TOWNS[n * 3 % 10]}, 39${n * 3 % 10} 01`, description: more.text ?? want, receivedOn: today(-age), users: crew.length && n % 4 ? [crew[n % crew.length]] : [],
        suppliers: kind === 'servis' ? [] : [supplier(from)].filter(Boolean),
      });
      c.items.push({ id: newId(s), category, name, note, note2 });
      if (more.also) c.items.push({ id: newId(s), category: more.also[0], name: more.also[1], note: more.also[2], note2: more.also[3] });
      n++;
      if (n % 3 === 0) { const id = `ukazka-${s.lastId}-${n}`; c.photos.push({ id, item: c.items[0].id, at: today(-age), kind: '' }); pictures.push([id, category, n % 3 ? 1 : n / 3 % 3]); }
      if (order) {
        toOrder(s, c);
        if (more.also) c.suppliers = [...new Set([...c.suppliers, supplier(more.also[4])])];
        const at3 = ['nova', 'objednano', 'fap', 'hotovo', 'fav'].indexOf(goal);
        if (at3 > 1) setFap(s, c, Object.fromEntries(fapKeys(c).map((k, i) => [k, `26${pad(1180 + n * 7 + i, 5)}`])));
        if (at3 > 2) setMounted(s, c, true);
        if (at3 > 3) setFav(s, c, `2026${pad(n + 40, 4)}`);
      } else if (goal !== c.state) setState(s, c, goal, more.reason ?? '');
      if (more.deposit) c.deposit = more.deposit;
      if (more.solved) { setClaim(s, c, more.solved); setClaim(s, c, ''); }
      if (more.claim) setClaim(s, c, more.claim);
      if (more.on) plan(s, c, { date: more.on, time: more.time ?? '', hours: more.hours ?? 0, users: more.users ?? (c.users.length ? c.users : crew.slice(0, 1)), days: more.days ?? 1 });
      if (more.note) log(s, c, more.note, 'poznamka');
      if (!isOpen(c)) c.closedOn = today(-Math.max(0, age - 9));
      c.events.forEach((e, i) => { e.user = /^Montáž hotová|zaměřeno/i.test(e.text) && c.users.length ? c.users[0] : office; e.at = `${today(-Math.max(0, i === c.events.length - 1 ? age : Math.min(age, (c.events.length - 1 - i) ? age - 2 * (c.events.length - 1 - i) : age)))} ${pad(8 + (i + n) % 8)}:${pad(n * 7 % 60)}`; });
      return c;
    };
    const G = SAMPLE_GOODS;
    const V = SAMPLE_SERVICE;
    const next = (k) => { let x = today(-1); for (let i = 0; i < k; i++) x = workday(x); return x; };
    // Hotové nahoru podle času, ať čísla jdou od 1.
    [78, 71, 66, 60, 55, 49, 44, 38, 35, 31].forEach((age, i) => add('zakazka', age, 'fav', G[i % 10], i % 4 === 1 ? { deposit: { size: kc(8000), paid: true } } : {}));
    [52, 40, 29].forEach((age, i) => add('servis', age, 'vyrizeno', V[i]));
    [46, 33].forEach((age, i) => add('poptavka', age, 'vyrizeno', G[i + 3], { reason: ['Cena', 'Vybral jinou firmu'][i] }));
    [27, 25, 24].forEach((age, i) => add('zakazka', age, 'hotovo', G[i + 2], { on: today(-3 - i), time: '08:00', hours: 3 }));
    [23, 22, 21, 20, 19, 18].forEach((age, i) => add('zakazka', age, 'fap', G[(i + 4) % 10], i < 4 ? { on: next(1 + (i >> 1)), time: ['08:00', '11:00'][i % 2], hours: 2, users: crew.slice(i % 2, i % 2 + 1) } : {}));
    [17, 16, 15, 14, 13].forEach((age, i) => add('zakazka', age, 'objednano', G[(i * 3) % 10], i === 1 ? { deposit: { size: kc(15000), paid: true } } : {}));
    [12, 11, 10].forEach((age, i) => add('zakazka', age, 'objednano', G[i + 6], i === 0 ? { deposit: { size: '50 %', paid: false } } : {}));
    [12, 9, 8].forEach((age, i) => add('poptavka', age, 'nabidka', G[i + 1]));
    [7, 6, 5].forEach((age, i) => add('poptavka', age, 'zamereno', G[i + 5]));
    [6, 4, 3, 2, 1, 1, 0].forEach((age, i) => add('poptavka', age, 'zamerit', G[(i * 7) % 10], i < 3 ? { on: next(1 + i), time: ['13:00', '09:00', ''][i], users: crew.slice(i, i + 1) } : {}));
    [6, 4, 2, 0].forEach((age, i) => add('servis', age, 'nevyrizeno', V[i + 1], i < 2 ? { on: next(1 + i), time: '15:00', users: crew.slice(0, 1) } : {}));
    // Záznamy „K vyzkoušení“ říkají v požadavku, co se na nich dá zkusit.
    const show = (kind, goal, x, customer, text, more) => add(kind, 1, goal, x, { customer, text: `K vyzkoušení: ${text}`, ...more });
    show('poptavka', 'nabidka', G[6], 'Klára Názorná', 'Klikněte na Vyřízeno a vytvořte objednávku. Dostane další číslo v řadě.', { deposit: { size: kc(20000), paid: false } });
    show('poptavka', 'zamerit', G[2], 'Rodinný dům Ukázka', 'Přepněte se vlevo dole na montéra. Poptávka je v jeho práci pod Zaměření.');
    show('zakazka', 'objednano', G[4], 'Hotel Příklad', 'V seznamu dopište číslo faktury přijaté a objednávka se objeví montérovi v Montáži.');
    show('zakazka', 'objednano', G[1], 'Stavby Vzorek s.r.o.', 'Dva dodavatelé, každý má svou fakturu. K montáži půjde, až budou obě.', { also: ['venkovni', 'Předokenní roleta', '1100 × 1500 mm', '', 'Alupra'] });
    show('zakazka', 'hotovo', G[8], 'Kancelář Vzorov', 'Montér už má hotovo. Ze seznamu zmizí, až doplníte číslo faktury vydané.');
    show('zakazka', 'objednano', G[9], 'Dana Zálohová', 'Čeká se na zálohu. Kliknutím na štítek Záloha ji označíte jako zaplacenou.', { deposit: { size: kc(25000), paid: false } });
    show('zakazka', 'fav', G[7], 'Filip Reklamující', 'Vyřízená objednávka s reklamací. Najdete ji ve Vyřízených pod S reklamací a na Přehledu, dokud reklamaci nevyřešíte.', { claim: 'Spodní lišta je zkřivená, dodavatel pošle novou.', solved: 'Chyběl ovladač, dodavatel ho doposlal.' });
    show('servis', 'nevyrizeno', V[0], 'Robert Cvičný', 'Servis má jen Nevyřízeno a Vyřízeno.', { note: 'Volat až po 15. hodině.' });
    if (crew.length > 4) s.absences.push({ id: newId(s), user: crew[4], kind: 'dovolena', from: today(5), to: today(9) });
    return pictures;
  }

  const api = {
    SECTIONS, CATEGORIES, STEPS, NAMES, AWAY, LOST, KINDS, WORK, LISTS, DEPOSITS, UserError,
    today, addDays, addMonths, monday, workday, d, kc, fold, emptyState, upgrade, newId, numberOf, nextInquiry, nextOrder, renumber, setSeries, isOrder, fromHormann, depositSize, depositText, fapKeys, fapCount, hasFap, hasFav, stepDone, isOpen, isActive, toMount, stage, status,
    setState, setStep, setFap, setFav, setMounted, setSuppliers, setDeposit, setClaim, setCancelled, find, log, saveCase, toOrder, madeOn, solvedClaims, UNDONE, productName, goods, logShared, audit, history, wordsOf,
    kindOf, planDone, visits, allVisits, plan, openJobsOf, isAdmin, SEES, installerSees, sees, canSee, needAdmin, removeUser, restoreUser, awayOn, awayCrew, clashes, needsPlan, town, place, nearby, work, customers, texts, search, addSamples,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.CRM = api;
})(globalThis);

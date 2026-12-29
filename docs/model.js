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
    zamereno: 'Zaměřeno', objednano: 'Objednáno', fap: 'Faktura od dodavatele', dorazilo: 'Zboží dorazilo', termin: 'Termín montáže', montaz: 'Namontováno',
    fav: 'Faktura vystavena', zaplaceno: 'Zaplaceno od zákazníka',
  };
  const STEPS = {
    poptavka: { kontakt: 'Zákazník kontaktován', zamereno: 'Zaměřeno', nabidka: 'Nabídka odeslána' },
    zakazka: JOB_STEPS,
    horrman: JOB_STEPS,
    servis: { objednano: 'Díl objednán', dorazilo: 'Díl dorazil', montaz: 'Vyřešeno' },
  };

  /** Stavy servisu. Díl se ukazuje, jen když je potřeba. */
  const SERVICE = { novy: 'Nový', plan: 'Naplánováno', znovu: 'Přijet znovu', dil: 'Čeká na díl', vyreseno: 'Vyřešeno' };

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
  const WATCH = { ozvat: 3, beznabidky: 7, nabidka: 14, objednat: 3, dodani: 21, termin: 3, fakturovat: 3, splatnost: 14, reklamace: 7, lhuta: 7 };
  /** Jak dodavatel uznanou reklamaci vyřeší: [název, co se potom odškrtne]. */
  const REMEDY = { kus: ['Nový kus', 'Nový kus dorazil'], oprava: ['Oprava', 'Opravený kus dorazil'], dobropis: ['Dobropis', 'Dobropis přišel'] };
  const PAYS = { hotove: 'Hotově', prevodem: 'Převodem' };
  const AWAY = { dovolena: 'Dovolená', nemoc: 'Nemoc', jine: 'Volno' };
  const LOST = ['Cena', 'Termín', 'Vybral jinou firmu', 'Rozmyslel si to', 'Neozval se'];

  /* Texty pro zákazníka. Řádek, ve kterém chybí údaj ke značce, se vynechá. */
  const MAILS = {
    prijeti: ['Poptávka přijata', 'Přijali jsme vaši poptávku', 'Dobrý den,\n\nděkujeme za vaši poptávku: {produkty}.\nBrzy se vám ozveme a domluvíme další postup.\n\n{podpis}'],
    zamereni: ['Termín zaměření', 'Termín zaměření {den}', 'Dobrý den,\n\npotvrzujeme termín zaměření: {termin}.\nAdresa: {adresa}\nPřijede: {monteri}\n\nPokud vám termín nevyhovuje, dejte nám prosím vědět.\n\n{podpis}'],
    nabidka: ['Nabídka odeslána', 'Cenová nabídka', 'Dobrý den,\n\nposíláme vám nabídku na: {produkty}.\nCena: {cena}\n\nMáte-li dotaz nebo chcete něco změnit, stačí odpovědět na tento e-mail.\n\n{podpis}'],
    zaloha: ['Zálohová faktura', 'Zálohová faktura k zakázce {cislo}', 'Dobrý den,\n\nposíláme zálohovou fakturu k zakázce {cislo}: {produkty}.\nČíslo faktury: {zaloha_cislo}\nZáloha: {zaloha}\nSplatnost: {zaloha_splatnost}\n\nZboží objednáme, jakmile zálohu přijmeme.\n\n{podpis}'],
    objednano: ['Objednáno', 'Vaše zakázka {cislo} je objednaná', 'Dobrý den,\n\nobjednali jsme pro vás: {produkty}.\nJakmile zboží dorazí, domluvíme s vámi termín montáže.\n\n{podpis}'],
    termin: ['Termín montáže', 'Termín montáže {den}', 'Dobrý den,\n\npotvrzujeme termín montáže: {termin}.\nAdresa: {adresa}\nMontujeme: {produkty}\nPřijede: {monteri}\n\nPokud vám termín nevyhovuje, dejte nám prosím vědět.\n\n{podpis}'],
    servis: ['Termín servisu', 'Termín servisu {den}', 'Dobrý den,\n\npotvrzujeme termín servisu: {termin}.\nAdresa: {adresa}\nPřijede: {monteri}\n\nPokud vám termín nevyhovuje, dejte nám prosím vědět.\n\n{podpis}'],
    montaz: ['Namontováno', 'Zakázka {cislo} je namontovaná', 'Dobrý den,\n\nmontáž je hotová: {produkty}.\nKdyby cokoli nefungovalo, jak má, ozvěte se nám.\n\nDěkujeme za důvěru.\n\n{podpis}'],
    fav: ['Faktura vystavena', 'Faktura {faktura}', 'Dobrý den,\n\nvystavili jsme vám fakturu za: {produkty}.\nČíslo faktury: {faktura}\nSplatnost: {splatnost}\n\n{podpis}'],
    upominka: ['Upomínka platby', 'Připomínka platby, faktura {faktura}', 'Dobrý den,\n\ndovolujeme si připomenout neuhrazenou fakturu.\nČíslo faktury: {faktura}\nSplatnost byla: {splatnost}\n\nPokud jste už platili, berte tento e-mail jako bezpředmětný.\n\n{podpis}'],
    zaplaceno: ['Zaplaceno', 'Potvrzení platby', 'Dobrý den,\n\npotvrzujeme přijetí platby za zakázku {cislo}. Děkujeme.\n\nPřijatá částka: {platba}\nZbývá doplatit: {zbyva}\n\n{podpis}'],
    dokonceno: ['Servis proveden', 'Servis {cislo} je hotový', 'Dobrý den,\n\nservis je hotový: {produkty}.\nKdyby cokoli nefungovalo, jak má, ozvěte se nám.\n\n{podpis}'],
    pravidelny: ['Nabídka pravidelného servisu', 'Blíží se pravidelný servis', 'Dobrý den,\n\nblíží se termín pravidelného servisu: {produkty}.\nMáme naplánovat návštěvu? Stačí odpovědět na tento e-mail a domluvíme den.\n\n{podpis}'],
    objednavka: ['Objednávka dodavateli', 'Objednávka, zakázka {cislo}', 'Dobrý den,\n\nobjednáváme u vás:\n\n{polozky}\n\nProsíme o potvrzení objednávky a termín dodání.\nNaše číslo zakázky: {cislo}\n\n{podpis}'],
    storno: ['Zrušení objednávky u dodavatele', 'Zrušení objednávky, zakázka {cislo}', 'Dobrý den,\n\nprosíme o zrušení naší objednávky k zakázce {cislo}:\n\n{polozky}\n\nProsíme o potvrzení, že je objednávka zrušená.\n\n{podpis}'],
    reklamace: ['Reklamace u dodavatele', 'Reklamace zboží, zakázka {cislo}', 'Dobrý den,\n\nreklamujeme u vás toto zboží:\n\n{polozky}\n\nZávada: {vada}\nČíslo vaší faktury: {faktura_dodavatele}\nNaše číslo zakázky: {cislo}\n\nProsíme o vyjádření, jak budete reklamaci řešit a kdy.\n\n{podpis}'],
    volny: ['Vlastní text', '', 'Dobrý den,\n\n\n\n{podpis}'],
  };
  const MAIL_FIELDS = { produkty: 'produkty', cislo: 'číslo zakázky', zakaznik: 'jméno zákazníka', termin: 'den i čas', den: 'jen den', cas: 'jen čas', adresa: 'adresa', monteri: 'montéři',
    cena: 'cena', platba: 'poslední platba', zbyva: 'kolik zbývá doplatit', zaloha: 'výše zálohy', zaloha_cislo: 'číslo zálohové faktury', zaloha_splatnost: 'splatnost zálohy', faktura: 'číslo faktury', splatnost: 'splatnost', podpis: 'váš podpis', polozky: 'produkty s rozměry po řádcích', dodavatel: 'název dodavatele', vada: 'popis závady', faktura_dodavatele: 'číslo faktury od dodavatele' };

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
  /* Platby: { id, on, amount, pay, note }. Zaplaceno se odškrtne samo, jakmile platby pokryjí cenu (paidAuto), nebo ručně bez částek. */
  const paid = (c) => c.payments.reduce((sum, p) => sum + p.amount, 0);
  /** Kolik zbývá doplatit. Bez ceny se to neví (null), po ručním Zaplaceno už nic. */
  const rest = (c) => (c.free || c.steps.zaplaceno ? 0 : c.price === null ? null : Math.max(0, c.price - paid(c)));
  const covered = (c) => Boolean(c.payments.length) && c.price !== null && paid(c) >= c.price;
  const partPaid = (c) => !c.free && !c.steps.zaplaceno && c.payments.length > 0 && !covered(c);
  /* Záloha: { amount, percent, no, issuedOn, dueOn }. Dokud není vystavená, může mít jen procento z ceny nebo výši ještě neurčenou.
     Faktura se vystavuje v iDokladu. Zaplacená je, jakmile platby pokryjí její částku, bez částky první platbou. Na poptávce je to jen poznámka předem. */
  const depositAmount = (c) => c.deposit?.amount ?? (c.deposit?.percent && c.price ? Math.round((c.price * c.deposit.percent) / 100) : null);
  const depositLabel = (x, sum = x.amount) => [x.percent ? `${x.percent} %` : '', sum ? (x.percent ? `(${kc(sum)})` : kc(sum)) : ''].filter(Boolean).join(' ');
  /** „50 % (5 000 Kč)“, „5 000 Kč“, nebo prázdné, když výše ještě není známá. */
  const depositText = (c) => (c.deposit ? depositLabel(c.deposit, depositAmount(c)) : '');
  const depositPaid = (c, sum) => sum > 0 && sum >= (depositAmount(c) ?? 0);
  /** '' = bez zálohy, nova = ještě nevystavená, vystavena, zaplacena. */
  const depositState = (c) => (!c.deposit || c.section === 'poptavka' || c.section === 'servis' ? '' : c.steps.zaplaceno || depositPaid(c, paid(c)) ? 'zaplacena' : c.free ? '' : c.deposit.issuedOn ? 'vystavena' : 'nova');
  /** Je co vystavit: výše je známá, nebo už je zaměřeno a měla by být. */
  const depositDue = (c) => depositState(c) === 'nova' && (depositAmount(c) !== null || Boolean(c.steps.zamereno));
  const waitsDeposit = (c) => !c.cancelled && ['nova', 'vystavena'].includes(depositState(c));
  function depositPaidOn(c) {
    let sum = 0;
    return c.payments.find((p) => { sum += p.amount; return depositPaid(c, sum); })?.on ?? c.steps.zaplaceno ?? '';
  }
  /** Zapíše zálohu, prázdná data ji zruší. Už zapsané platby zůstanou. */
  function setDeposit(s, c, data) {
    if (!data) {
      log(s, c, `Zrušena záloha ${depositText(c)}`.trim());
      c.deposit = null;
      return;
    }
    const byPrice = data.percent && c.price ? Math.round((c.price * data.percent) / 100) : null;
    const sum = data.amount ?? byPrice;
    if (data.percent > 100) throw new UserError('Procento zálohy může být nejvýš 100.');
    if (sum === 0 || (sum === null && data.percent === 0)) throw new UserError('Záloha nemůže být nula.');
    if (data.issuedOn && sum === null) throw new UserError('U vystavené zálohy napište částku. Když ještě vystavená není, smažte datum vystavení.');
    if (c.price !== null && sum > c.price) throw new UserError('Záloha je vyšší než cena zakázky.');
    const old = c.deposit;
    // Procento platí, dokud se nevystaví faktura, a mění se s cenou. Ručně přepsaná částka má přednost.
    const percent = data.percent && !data.issuedOn && (data.amount == null || data.amount === byPrice) ? data.percent : null;
    c.deposit = { amount: percent ? null : sum, percent, no: data.no ?? '', issuedOn: data.issuedOn ?? '', dueOn: data.dueOn ?? '' };
    log(s, c, `${old ? 'Upravena záloha' : c.section === 'poptavka' ? 'Potřeba záloha' : 'Záloha'} ${depositText(c) || '(výše zatím neurčená)'}${data.no ? `, faktura ${data.no}` : ''}${data.issuedOn ? `, vystavená ${d(data.issuedOn)}` : c.section === 'poptavka' ? '' : ', zatím nevystavená'}${data.dueOn ? `, splatná ${d(data.dueOn)}` : ''}`);
  }
  function syncPaid(c) {
    if (c.section === 'poptavka') return;
    if (covered(c)) {
      if (c.section !== 'servis') c.steps.zaplaceno = c.paidAuto || !c.steps.zaplaceno ? c.payments.map((p) => p.on).sort().at(-1) : c.steps.zaplaceno;
      c.paidAuto = true;
    } else if (c.paidAuto) {
      delete c.steps.zaplaceno;
      c.paidAuto = false;
    }
    syncDone(c);
  }
  /** Zapíše novou platbu, nebo upraví zapsanou (id). */
  function setPayment(s, c, { id = 0, on, amount, pay, note = '' }) {
    if (!(amount > 0)) throw new UserError('Napište, kolik zákazník zaplatil.');
    if (!PAYS[pay]) throw new UserError('Vyberte, jestli hotově, nebo převodem.');
    const old = c.payments.find((p) => p.id === id);
    if (id && !old) throw new UserError('Platba už neexistuje.');
    const p = old ?? { id: newId(s) };
    Object.assign(p, { on: on || today(), amount, pay, note });
    if (!old) c.payments.push(p);
    c.payments.sort((a, b) => a.on.localeCompare(b.on) || a.id - b.id);
    log(s, c, `${old ? 'Upravena platba' : 'Platba'} ${kc(amount)} ${PAYS[pay].toLowerCase()}, ${d(p.on)}${note ? `, ${note}` : ''}`);
    syncPaid(c);
    return p;
  }
  function dropPayment(s, c, id) {
    const p = c.payments.find((x) => x.id === id);
    if (!p) throw new UserError('Platba už neexistuje.');
    c.payments = c.payments.filter((x) => x !== p);
    log(s, c, `Smazána platba ${kc(p.amount)} ${PAYS[p.pay].toLowerCase()}, ${d(p.on)}`);
    syncPaid(c);
  }

  function syncDone(c) {
    // Servis se uzavře hned vyřešením, na placení nečeká.
    if (c.section === 'servis') {
      if (c.steps.montaz) c.steps.dokonceno = c.steps.montaz; else delete c.steps.dokonceno;
      return;
    }
    if (c.steps.montaz && (c.steps.zaplaceno || c.free)) c.steps.dokonceno = [c.steps.montaz, c.free ? '' : c.steps.zaplaceno].sort().at(-1);
    else delete c.steps.dokonceno;
  }

  /** Co zakázce chybí, aby se sama uzavřela jako vyřízená. */
  const lacks = (c) => (c.steps.dokonceno ? '' : !c.steps.montaz ? 'montáž' : 'platba');

  /** plannedKind = co se v termínu dělá, extra = další a minulé návštěvy, again = nedokončeno a čeká na nový termín. */
  const NEW_FIELDS = { plannedKind: '', extra: [], again: null, pay: '', cancelReason: '', cancelledOn: '', origin: 0, claim: false, part: null, complaints: [], payments: [], paidAuto: false, deposit: null };
  /** Servis nemá zaměření, fakturaci ani placení jako kroky. Co bylo rozdělané, se přenese do nových stavů. */
  function simplifyService(c) {
    const { zamereno, fap, fav, zaplaceno, montaz } = c.steps;
    if (!montaz && zamereno && c.purchases.some((p) => !p.orderedOn)) c.part ??= { on: zamereno, note: '' };
    if (!montaz && fap && !c.purchases.length) c.steps.dorazilo ??= fap;
    if (montaz && !fav && !zaplaceno && !c.free && !c.cancelled) c.pay ||= 'prevodem'; // ať připomínka fakturace nezmizí
    for (const k of ['kontakt', 'zamereno', 'nabidka', 'fap', 'termin', 'zaplaceno']) delete c.steps[k];
    c.plannedKind = '';
    c.extra.forEach((e) => { e.kind = 'servis'; });
    syncDone(c);
  }
  /** Starší záznamy: termín dostane druh práce, montáž svůj krok a proběhlá obhlídka se uvolní. */
  function linkVisits(s, c) {
    if (c.steps.montaz) c.purchases.forEach((p) => { p.arrivedOn ||= c.steps.montaz; });
    if (c.section !== 'poptavka' && c.purchases.length && c.purchases.every((p) => p.arrivedOn)) c.steps.dorazilo ??= c.purchases.map((p) => p.arrivedOn).sort().at(-1);
    if (!c.plannedOn) return;
    if (c.section === 'servis') {
      if (c.steps.zamereno && !c.steps.montaz && c.plannedOn <= c.steps.zamereno) archive(s, c, c.steps.zamereno, { step: 'zamereno' });
      return;
    }
    c.plannedKind = c.steps.termin ? 'montaz' : nextKind(c);
    if (c.plannedKind === 'montaz' && c.section !== 'poptavka') c.steps.termin ??= c.plannedOn;
  }

  /** Dřív byla reklamace od zákazníka jen servis a reklamace u dodavatele zvláštní záznam. Teď má každá jeden zápis s jednou osou:
      u zákazníkovy reklamace leží v jejím servisu, vada zjištěná u nás v zakázce. Nic se přitom nemaže. */
  function linkClaims(s) {
    const live = (id) => s.cases.find((c) => c.id === id && !c.deleted);
    const linked = (n) => s.cases.flatMap((c) => c.complaints).filter((x) => x.exchange === n.id);
    const fromCustomer = (n, x) => Object.assign(x, { source: 'zakaznik', receivedOn: n.receivedOn, deadline: firm(n) ? '' : addDays(n.receivedOn, LEGAL_DAYS) });
    for (const n of s.cases) {
      if (!n.claim || n.deleted) continue;
      n.complaints.filter((x) => x.source === undefined).forEach((x) => fromCustomer(n, x));
      const by = linked(n);
      if (!/: výměna: /.test(n.description)) by.filter((x) => x.source === undefined).forEach((x) => fromCustomer(n, x));
      if (n.complaints.length || by.length) continue;
      const o = live(n.origin);
      const said = n.description.replace(/^Reklamace k [^:]*(: )?/, '');
      // Tatáž závada zapsaná dvakrát: jediná otevřená u dodavatele a jediná otevřená od zákazníka.
      const waits = o?.steps.montaz && !s.claimsLinked && !n.steps.montaz && !n.cancelled ? o.complaints.filter((x) => !x.solvedOn && !x.exchange && x.createdOn >= o.steps.montaz) : [];
      const alone = s.cases.filter((c) => c.claim && c.origin === n.origin && !c.deleted && !c.cancelled && !c.steps.montaz && !c.complaints.length).length === 1;
      if (waits.length === 1 && alone) {
        const [x] = waits;
        o.complaints = o.complaints.filter((y) => y !== x);
        const item = n.items.find((i) => i.from === x.item)?.id ?? 0;
        n.photos.push(...o.photos.filter((p) => p.complaint === x.id).map((p) => ({ ...p, item })));
        o.photos = o.photos.filter((p) => p.complaint !== x.id);
        n.complaints.push(fromCustomer(n, Object.assign(x, { item, talks: said && said !== x.text ? [{ id: newId(s), on: n.receivedOn, user: 0, with: 'zákazník', text: said }] : [] })));
      } else {
        const it = n.items.length === 1 ? n.items[0] : null;
        n.complaints.push(fromCustomer(n, { ...blankComplaint(s), item: it?.id ?? 0, name: it?.name || goods(n) || CATEGORIES[n.category], text: said || 'Závada není popsaná', own: true, createdOn: n.receivedOn }));
      }
    }
    for (const c of s.cases) for (const x of c.complaints) for (const [k, v] of Object.entries({ title: '', visit: '', source: '', receivedOn: '', deadline: '', vendorNo: '', own: false, talks: [] })) x[k] ??= structuredClone(v);
    s.claimsLinked = true;
  }
  /** Lhůta na vyřízení reklamace spotřebitele i s opravou a vyrozuměním: § 19 zákona o ochraně spotřebitele, 634/1992 Sb. Delší jde dohodnout. */
  const LEGAL_DAYS = 30;
  /** Firma podle názvu. Zákonná lhůta platí jen pro spotřebitele. */
  const firm = (c) => /\b(s\.? ?r\.? ?o|a\.? ?s|v\.? ?o\.? ?s|k\.? ?s|z\.? ?s|o\.? ?p\.? ?s)\.?$|spol\.|družstvo|základní škola|mateřská škola|^(obec|město|městys) /i.test(c.customer.trim());
  const blankComplaint = (s) => ({ id: newId(s), item: 0, name: '', title: '', visit: '', supplier: 0, invoice: '', text: '', createdOn: today(), sentOn: '', verdict: '', decidedOn: '', how: '', dueOn: '', solvedOn: '', exchange: 0, source: '', receivedOn: '', deadline: '', vendorNo: '', own: false, talks: [] });

  /** Doplní údaje, které starší uložená data ještě nemají. */
  /** Starší ukázka vyplňovala zaměření vymyšlenými hodnotami. Pozná se podle toho, že všechny povinné údaje mají hodnotu z ukázky a nic navíc. */
  const MADE_UP = ['250', 'bílá', '220', '150', '180', '5200', 'šedá', 'antracit', 'stříbrná'];
  function madeUp(s, i) {
    const form = s.settings.forms.find((x) => x.id === i.form);
    const must = form ? parseFields(form.fields).filter((x) => x.required) : [];
    return must.length > 0 && Object.keys(i.params).length === must.length
      && must.every((x) => (x.options.length ? i.params[x.label] === x.options[0] : MADE_UP.includes(i.params[x.label])));
  }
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
        if (!s.samplesClean && c.phone.startsWith('601 000 ') && madeUp(s, i)) i.params = {};
      }
      // Dřív šel krok odškrtnout i bez zapsaných faktur. Co je hotové, zůstane hotové.
      if (!s.invoicesLinked && c.steps.fap) c.purchases.forEach((p) => { p.invoiceOn ||= c.steps.fap; });
      if (!s.ordersLinked) c.purchases.forEach((p) => { p.orderedOn ||= c.steps.objednano || p.invoiceOn || p.arrivedOn || ''; });
      c.free ??= false;
      for (const [k, v] of Object.entries(NEW_FIELDS)) c[k] ??= structuredClone(v);
      // Dřív se Dokončeno odškrtávalo zvlášť, hotová práce se z něj převezme.
      if (c.steps.dokonceno) c.steps.montaz ??= c.steps.dokonceno;
      if (!s.visitsLinked) linkVisits(s, c);
      if (!s.serviceSimple && c.section === 'servis') simplifyService(c);
      if (c.section !== 'poptavka') syncDone(c);
      c.plannedHours ??= 0;
      c.serviceEvery ??= 0;
      c.serviceOn ??= '';
      c.serviceNext ??= 0;
      c.invoiceDue ??= '';
      c.snooze ??= {};
    }
    linkClaims(s);
    s.absences ??= [];
    s.events ??= [];
    s.eventNo ??= 0; // pořadí zápisů ve stejné minutě
    s.invoicesLinked = s.ordersLinked = s.visitsLinked = s.serviceSimple = s.samplesClean = s.claimsLinked = true;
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
    c.events.unshift({ user: s.me, kind, text, at: `${iso(n)} ${pad(n.getHours())}:${pad(n.getMinutes())}`, n: ++s.eventNo });
  }

  /* ---------- Historie změn ---------- */

  const NO = '–';
  const cut = (t) => { const x = String(t).replace(/[ \n\r\t]+/g, ' ').trim(); return x.length > 90 ? `${x.slice(0, 90)}…` : x; };
  /** Rozdíly dvou podob jednoho záznamu jako [co, dřív, teď]. */
  function differences(s, a, b) {
    const out = [];
    const put = (label, x, y) => { const [p, q] = [cut(x ?? ''), cut(y ?? '')]; if (p !== q) out.push([label, p || NO, q || NO]); };
    const names = (list) => list.map((id) => s.users.find((u) => u.id === id)?.name).filter(Boolean).join(', ');
    const supplier = (id) => s.suppliers.find((x) => x.id === id)?.name ?? '';
    const kind = (x) => CATEGORIES[x.category] + (x.subtype ? `, ${SUBTYPES[x.subtype].toLowerCase()}` : '');
    const when = (x) => (x.plannedOn ? `${d(x.plannedOn)}${x.plannedTime ? ` ${x.plannedTime}` : ''}` : '');
    if (a.section === b.section) put('Číslo', numberOf(a), numberOf(b));
    for (const [k, label] of [['customer', 'Zákazník'], ['contact', 'Kontaktní osoba'], ['phone', 'Telefon'], ['email', 'E-mail'], ['address', 'Adresa'], ['description', 'Popis'], ['invoiceNo', 'Naše faktura']]) put(label, a[k], b[k]);
    put('Kategorie', kind(a), kind(b));
    for (const [k, label] of [['receivedOn', 'Přijato'], ['invoiceDue', 'Splatnost']]) put(label, d(a[k]), d(b[k]));
    put('Termín', when(a), when(b));
    put('Délka', a.plannedHours ? `${a.plannedHours} h` : '', b.plannedHours ? `${b.plannedHours} h` : '');
    put('Montéři', names(a.users), names(b.users));
    put('Cena', a.price === null ? '' : kc(a.price), b.price === null ? '' : kc(b.price));
    put('Platba', a.free ? 'Bez placení' : PAYS[a.pay], b.free ? 'Bez placení' : PAYS[b.pay]);
    const labels = { ...STEPS.poptavka, ...JOB_STEPS, ...STEPS[b.section] };
    for (const [k, label] of Object.entries(labels)) if (k !== 'termin' && a.steps[k]) put(label, d(a.steps[k]), b.steps[k] ? d(b.steps[k]) : 'zrušeno');
    for (const i of b.items) {
      const was = a.items.find((x) => x.id === i.id);
      if (!was) continue;
      const name = i.name || CATEGORIES[i.category];
      put(`${name}, název`, was.name, i.name);
      for (const [k, label] of [['place', 'pozice'], ['width', 'šířka'], ['height', 'výška'], ['qty', 'kusů'], ['note', 'poznámka']]) put(`${name}, ${label}`, was[k], i[k]);
      for (const k of new Set([...Object.keys(was.params ?? {}), ...Object.keys(i.params ?? {})])) put(`${name}, ${k.toLowerCase()}`, was.params?.[k], i.params?.[k]);
      put(`${name}, dodavatel`, supplier(was.supplier), supplier(i.supplier));
    }
    if (a.deposit && b.deposit) for (const [label, show] of [['výše', (x) => depositLabel(x) || 'neurčená'], ['číslo faktury', (x) => x.no], ['vystavená', (x) => d(x.issuedOn)], ['splatnost', (x) => d(x.dueOn)]]) put(`Záloha, ${label}`, show(a.deposit), show(b.deposit));
    for (const p of b.payments) {
      const was = a.payments.find((x) => x.id === p.id);
      if (was) for (const [label, show] of [['částka', (x) => kc(x.amount)], ['datum', (x) => d(x.on)], ['způsob', (x) => PAYS[x.pay]], ['poznámka', (x) => x.note]]) put(`Platba, ${label}`, show(was), show(p));
    }
    for (const p of b.purchases) {
      const was = a.purchases.find((x) => x.id === p.id);
      if (!was) continue;
      for (const [k, label] of [['orderedOn', 'objednáno'], ['dueOn', 'slíbeno'], ['arrivedOn', 'dorazilo'], ['invoiceOn', 'datum faktury']]) put(`${supplier(p.supplier)}, ${label}`, d(was[k]), d(p[k]));
      put(`${supplier(p.supplier)}, číslo faktury`, was.invoiceNo, p.invoiceNo);
      put(`${supplier(p.supplier)}, poznámka`, was.note, p.note);
    }
    for (const x of b.complaints) {
      const was = a.complaints.find((y) => y.id === x.id);
      if (!was) continue;
      for (const [k, label] of [['title', 'název'], ['text', 'závada'], ['vendorNo', 'číslo reklamace u dodavatele']]) put(`Reklamace ${x.name}, ${label}`, was[k], x[k]);
      for (const [k, label] of [['receivedOn', 'uplatněno'], ['deadline', 'vyřídit do'], ['dueOn', 'slíbeno']]) put(`Reklamace ${x.name}, ${label}`, d(was[k]), d(x[k]));
      const need = { ano: 'potřeba', ne: 'není potřeba' };
      put(`Reklamace ${x.name}, montáž u zákazníka`, need[was.visit], need[x.visit]);
      put(`Reklamace ${x.name}, dodavatel`, supplier(was.supplier), supplier(x.supplier));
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
        const later = Object.keys(c.snooze).find((k) => c.snooze[k] !== a.snooze[k]);
        if (!diff.length && !later) {
          const [x, y] = [a, c].map(({ snooze, ...rest }) => rest);
          if (same(x, y)) continue;
        }
        log(s, c, later && !diff.length ? `Připomínka odložená do ${d(c.snooze[later])}` : 'Upraveny údaje');
        fresh = [c.events[0]];
      }
      // Co už je v textu zápisu, se neopakuje.
      const said = fold(fresh.map((e) => e.text).join(' '));
      const detail = diff.filter(([, x, y]) => x !== NO || !said.includes(fold(y)));
      if (detail.length) (fresh.find((e) => e.kind !== 'poznamka') ?? fresh[0]).detail = detail;
    }
    const lists = [['users', 'člověk', (u) => u.name], ['suppliers', 'dodavatel', (x) => x.name],
      ['absences', 'volno', (a) => `${s.users.find((u) => u.id === a.user)?.name}, ${AWAY[a.kind].toLowerCase()} ${d(a.from)}${a.to === a.from ? '' : ` až ${d(a.to)}`}`]];
    const WORDS = { name: 'Jméno', phone: 'Telefon', email: 'E-mail', note: 'Poznámka', mark: 'Písmeno', color: 'Barva', installer: 'Montér', active: 'Aktivní' };
    const show = (v) => (v === true ? 'ano' : v === false ? 'ne' : v || NO);
    for (const [key, word, name] of lists) {
      for (const x of s[key]) {
        const a = old[key].find((y) => y.id === x.id);
        if (!a) logShared(s, `Přidáno: ${word} ${name(x)}`);
        else if (!same(a, x)) logShared(s, `Upraveno: ${word} ${name(x)}`, Object.keys(WORDS).filter((k) => a[k] !== x[k]).map((k) => [WORDS[k], show(a[k]), show(x[k])]));
      }
      for (const a of old[key]) if (!s[key].some((x) => x.id === a.id)) logShared(s, `Zrušeno: ${word} ${name(a)}`);
    }
    const [m, n] = [old.settings, s.settings];
    const DAYS = { ozvat: 'Poptávka bez odezvy', beznabidky: 'Chybí nabídka', nabidka: 'Nabídka bez odpovědi', objednat: 'Neobjednáno', dodani: 'Zboží nedorazilo', termin: 'Chybí termín', fakturovat: 'Nevyfakturováno', splatnost: 'Splatnost faktury', reklamace: 'Reklamace bez odpovědi' };
    const days = Object.keys(DAYS).filter((k) => m.watch[k] !== n.watch[k]).map((k) => [DAYS[k], `${m.watch[k]} dnů`, `${n.watch[k]} dnů`]);
    if (m.hours !== n.hours) days.push(['Obvyklá délka zakázky', `${m.hours} h`, `${n.hours} h`]);
    if (days.length) logShared(s, 'Nastavení: hlídání a kalendář', days);
    if (m.signature !== n.signature) logShared(s, 'Nastavení: podpis e-mailů', [['Podpis', cut(m.signature) || NO, cut(n.signature) || NO]]);
    for (const k of Object.keys(MAILS)) if (!same(m.mails[k], n.mails[k])) logShared(s, `Nastavení: text e-mailu ${MAILS[k][0]}${n.mails[k] ? '' : ', vrácen původní'}`);
    for (const x of n.forms) {
      const a = m.forms.find((y) => y.id === x.id);
      if (!a || !same(a, x)) logShared(s, `Nastavení: ${a ? 'upraveno' : 'přidáno'}, co se zaměřuje u ${x.name}`);
    }
    for (const a of m.forms) if (!n.forms.some((x) => x.id === a.id)) logShared(s, `Nastavení: smazáno, co se zaměřuje u ${a.name}`);
    if (!same([m.last, m.yearly], [n.last, n.yearly])) logShared(s, 'Nastavení: číslování');
    if (old.me !== s.me) logShared(s, `S CRM teď pracuje ${s.users.find((u) => u.id === s.me)?.name}`);
  }
  /** Celá historie od nejnovějšího: { e, c }, u nastavení je c prázdné. f: kdo, od, do, sekce, q. */
  function history(s, f = {}) {
    const words = wordsOf(f.q);
    const all = [...s.cases.flatMap((c) => c.events.map((e) => ({ e, c }))), ...s.events.map((e) => ({ e, c: null }))];
    return all.filter(({ e, c }) => (!f.kdo || e.user === Number(f.kdo)) && (!f.od || e.at.slice(0, 10) >= f.od) && (!f.do || e.at.slice(0, 10) <= f.do)
      && (!f.sekce || (c ? c.section === f.sekce : f.sekce === 'nastaveni'))
      && (!words.length || ((t) => words.every((w) => t.includes(w)))(fold([e.text, ...(e.detail ?? []).flat(), c ? `${numberOf(c)} ${c.customer}` : ''].join(' ')))))
      .sort((a, b) => b.e.at.localeCompare(a.e.at) || (b.e.n ?? 0) - (a.e.n ?? 0));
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
      const had = old.plannedOn;
      Object.assign(old, data, num);
      if (old.plannedOn) {
        if (!had) Object.assign(old, { plannedKind: nextKind(old), again: null });
        // Montáž zadaná nebo přeplánovaná v údajích: krok drží stejné datum jako termín.
        if (old.steps.termin || (kindOf(old) === 'montaz' && !old.steps.montaz)) old.steps.termin = old.plannedOn;
      } else {
        delete old.steps.termin;
        old.plannedKind = '';
      }
      settle(old);
      syncPaid(old);
      log(s, old, 'Upraveny údaje');
      return old;
    }
    const c = {
      id: newId(s), section, category: 'ostatni', subtype: '', customer: '', contact: '', phone: '', email: '', address: '', description: '',
      plannedOn: '', plannedTime: '', plannedHours: 0, price: null, invoiceNo: '', invoiceDue: '', free: false, serviceEvery: 0, serviceOn: '', serviceNext: 0, snooze: {}, cancelled: false, deleted: false,
      users: [], steps: {}, items: [], purchases: [], photos: [], events: [], ...structuredClone(NEW_FIELDS), ...data, ...num,
    };
    if (c.plannedOn) c.plannedKind = nextKind(c);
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
    Object.assign(c, { section: target, year, seq, cancelled: false, part: null });
    if (target === 'servis') simplifyService(c);
    syncPaid(c);
    log(s, c, `${from} → ${SECTIONS[target].one} ${numberOf(c)}`);
    syncPurchases(s, c);
    return c;
  }

  function setStep(s, c, step, date) {
    const label = STEPS[c.section][step] ?? (step === 'fav' && c.section === 'servis' ? JOB_STEPS.fav : '');
    if (!label) throw new UserError('Neznámý krok.');
    if (!date) {
      delete c.steps[step];
      syncDone(c);
      if (step === 'termin') { Object.assign(c, { plannedOn: '', plannedTime: '', plannedKind: '' }); settle(c); }
      if (step === 'zamereno') {
        // Vrátí se i termín, který splněné zaměření uvolnilo.
        const e = c.extra.find((x) => x.step === 'zamereno');
        if (e) c.extra = c.extra.filter((x) => x !== e);
        if (e && !c.plannedOn) Object.assign(c, { plannedOn: e.was, plannedTime: e.time, plannedHours: e.hours, plannedKind: e.kind });
      }
      if (step === 'objednano') c.purchases.forEach((p) => { p.orderedOn = ''; });
      if (step === 'dorazilo') {
        c.purchases.forEach((p) => { p.arrivedOn = ''; });
        if (c.section === 'servis') c.part ??= { on: today(), note: '' };
      }
      log(s, c, `Zrušen krok: ${label}`);
      return;
    }
    const again = Boolean(c.steps[step]);
    const kind = kindOf(c);
    c.steps[step] = date;
    syncDone(c);
    if (step === 'termin') Object.assign(c, { plannedOn: date, plannedKind: 'montaz', again: null });
    // Splněné zaměření uvolní svůj termín, aby se nezměnil v montáž.
    if (step === 'zamereno' && !again) {
      c.extra = c.extra.filter((e) => e.done || e.kind !== 'zamereni');
      if (c.plannedOn && kind === 'zamereni') archive(s, c, date, { step: 'zamereno' });
      settle(c);
    }
    if (step === 'objednano') c.purchases.forEach((p) => { p.orderedOn ||= date; });
    if (step === 'fap') c.purchases.forEach((p) => { p.invoiceOn ||= date; p.orderedOn ||= date; });
    if (step === 'dorazilo') c.purchases.forEach((p) => { p.arrivedOn ||= date; p.orderedOn ||= date; });
    if (step === 'dorazilo') c.part = null;
    log(s, c, `${label} ${d(date)}`);
  }

  /** Faktura přišla. Číslo se může doplnit později. */
  const invoiced = (p) => Boolean(p.invoiceNo || p.invoiceOn);
  /** Kolik dodavatelů má krok hotový: [hotovo, celkem]. */
  function progress(c, step) {
    const done = { objednano: (p) => !pending(p), fap: invoiced, dorazilo: (p) => Boolean(p.arrivedOn) }[step];
    return done && c.section !== 'poptavka' ? [c.purchases.filter(done).length, c.purchases.length] : [0, 0];
  }
  /** Rozpracovaný krok jako „1 ze 2“, jinak prázdné. */
  function partial(c, step) {
    if (step === 'zaplaceno') return partPaid(c) ? kc(paid(c)) : '';
    const [n, all] = progress(c, step);
    return n && n < all ? `${n} ${all < 5 ? 'ze' : 'z'} ${all}` : '';
  }
  /** Krok přestane být hotový, když se ukáže, že u některého dodavatele chybí. */
  function reopen(c) {
    for (const step of ['objednano', 'fap', 'dorazilo']) {
      const [n, all] = progress(c, step);
      if (n < all) delete c.steps[step];
    }
  }

  /** Objednávka a faktura dodavatele jsou hotové, až když je mají všechny nákupy. */
  function syncPurchases(s, c) {
    if (c.section === 'poptavka' || !c.purchases.length) return;
    const latest = (k) => c.purchases.map((p) => p[k]).sort().at(-1);
    if (!c.steps.objednano && c.purchases.every((p) => p.orderedOn)) setStep(s, c, 'objednano', latest('orderedOn'));
    if (c.section !== 'servis' && c.purchases.every(invoiced)) {
      const date = latest('invoiceOn') || today();
      if (c.steps.fap) c.steps.fap = date;
      else setStep(s, c, 'fap', date);
    }
    if (c.purchases.every((p) => p.arrivedOn)) {
      if (c.steps.dorazilo) c.steps.dorazilo = latest('arrivedOn');
      else setStep(s, c, 'dorazilo', latest('arrivedOn'));
    }
    reopen(c);
  }

  /* ---------- Dodavatelé u produktů ---------- */

  /** Každý dodavatel, od kterého se na zakázce něco bere, má svou objednávku. */
  function ensurePurchase(s, c, supplier) {
    if (supplier && !c.purchases.some((p) => p.supplier === supplier)) {
      const first = c.purchases.length ? {} : c.steps; // krok odškrtnutý ještě bez dodavatele platí pro prvního
      c.purchases.push({ id: newId(s), supplier, orderedOn: first.objednano ?? '', dueOn: '', arrivedOn: first.dorazilo ?? '', invoiceNo: '', invoiceOn: first.fap ?? '', note: '' });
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
  /** Produkty jedné objednávky. Dodatečně objednaný díl patří jen k té své (order), ostatní k první od téhož dodavatele. */
  const itemsOf = (c, p) => {
    const own = c.purchases.filter((x) => x.supplier === p.supplier);
    return c.items.filter((i) => i.supplier === p.supplier && (own.find((x) => x.id === i.order) ?? own[0] ?? p) === p);
  };
  const pending = (p) => !p.orderedOn;
  /** Zaměřená zakázka, na které ještě zbývá něco objednat. */
  const toOrder = (c) => (c.section === 'servis' ? Boolean(c.part) && !c.steps.montaz && (c.purchases.some(pending) || (c.purchases.length ? !c.purchases.some((p) => !p.arrivedOn) : !c.steps.objednano))
    : Boolean(c.steps.zamereno) && !c.steps.fap && !c.steps.dorazilo && !c.steps.montaz && !c.steps.dokonceno && (!c.steps.objednano || c.purchases.some(pending) || c.items.some((i) => !i.supplier && c.purchases.length)));

  /** Objednáno u jednoho dodavatele. Prázdné datum objednání zruší. */
  function setOrdered(s, c, id, date) {
    const p = c.purchases.find((x) => x.id === id);
    if (!p) throw new UserError('Dodavatel už v zakázce není.');
    p.orderedOn = date;
    log(s, c, `${date ? 'Objednáno' : 'Zrušeno objednání'}: ${s.suppliers.find((x) => x.id === p.supplier).name}`);
    syncPurchases(s, c);
  }

  /** Zboží od jednoho dodavatele dorazilo. Prázdné datum to vrátí. */
  function setArrived(s, c, id, date) {
    const p = c.purchases.find((x) => x.id === id);
    if (!p) throw new UserError('Dodavatel už v zakázce není.');
    p.arrivedOn = date;
    if (date) p.orderedOn ||= date;
    log(s, c, `${date ? 'Zboží dorazilo' : 'Zboží zatím nedorazilo'}: ${s.suppliers.find((x) => x.id === p.supplier).name}`);
    syncPurchases(s, c);
  }
  /** Objednané zboží, které ještě není na skladě: jména dodavatelů, bez dodavatele obecně. */
  const waitsPart = (c) => !c.steps.montaz && Boolean(c.part || c.complaints.some(blocks) || c.purchases.some((p) => p.orderedOn && !p.arrivedOn) || (!c.purchases.length && c.steps.objednano && !c.steps.dorazilo));
  const onWay = (s, c) => (c.section === 'servis' ? (waitsPart(c) ? ['náhradní díl'] : []) : c.steps.montaz ? [] : [...goodsOnWay(s, c), ...c.complaints.filter(blocks).map((x) => `${x.name} (reklamace)`)]);
  const goodsOnWay = (s, c) => (c.purchases.length ? c.purchases.filter((p) => !p.arrivedOn).map((p) => s.suppliers.find((x) => x.id === p.supplier).name)
    : c.steps.objednano && !c.steps.dorazilo && !c.steps.fap ? ['objednané zboží'] : []);
  /** Servis potřebuje díl. Dnešní nebo zmeškaná návštěva zůstane v historii, budoucí termín platí dál. */
  function needPart(s, c, note, supplier) {
    if (c.plannedOn && c.plannedOn <= today()) archive(s, c, today(), { unfinished: true });
    settle(c);
    delete c.steps.dorazilo;
    delete c.steps.objednano;
    Object.assign(c, { part: { on: today(), note }, again: null });
    let p = supplier && c.purchases.find((x) => x.supplier === supplier && pending(x));
    if (supplier && !p) c.purchases.push(p = { id: newId(s), supplier, orderedOn: '', dueOn: '', arrivedOn: '', invoiceNo: '', invoiceOn: '', note: '' });
    if (note || supplier) c.items.push({ id: newId(s), category: c.category, subtype: '', name: note || 'Náhradní díl', place: '', width: null, height: null, qty: 1, note: '', supplier, form: 0, params: {}, order: p ? p.id : 0, part: true });
    log(s, c, `Čeká na díl${note ? `: ${note}` : ''}`, 'poznamka');
  }
  /** Díl nakonec není potřeba. Zmizí to, co ještě nebylo objednané. */
  function dropPart(s, c) {
    const gone = c.purchases.filter(pending).map((p) => p.id);
    c.items = c.items.filter((i) => !(i.part && (gone.includes(i.order) || (!i.supplier && i.name === c.part?.note))));
    c.purchases = c.purchases.filter((p) => !pending(p) || itemsOf(c, p).length);
    c.part = null;
    log(s, c, 'Díl není potřeba');
  }
  /** Práce se nedokončila a nový termín ještě není. U servisu i potom, co dorazí díl, kvůli kterému se odjelo. */
  const comesBack = (c) => !c.steps.montaz && !c.plannedOn && Boolean(c.again || (c.section === 'servis' && !waitsPart(c) && c.extra.some((x) => x.unfinished)));
  const serviceState = (c) => (c.steps.montaz ? 'vyreseno' : c.plannedOn ? 'plan' : comesBack(c) ? 'znovu' : waitsPart(c) ? 'dil' : 'novy');
  const goodsReady = (c) => !c.complaints.some(blocks) && (c.purchases.length ? c.purchases.every((p) => p.arrivedOn) : Boolean(c.steps.dorazilo || c.steps.fap));

  /* ---------- Reklamace ---------- */

  /** Stav: neodeslano, odeslano, uznano, zamitnuto, vyreseno. */
  const complaintState = (x) => (x.solvedOn ? 'vyreseno' : x.verdict || (x.sentOn ? 'odeslano' : 'neodeslano'));
  const COMPLAINT = { neodeslano: ['Neodesláno', 'part'], odeslano: ['Odesláno', 'run'], uznano: ['Uznáno', 'plan'], zamitnuto: ['Zamítnuto', 'warn'], vyreseno: ['Vyřešeno', 'done'] };
  /** Reklamovaný kus na montáži chybí, dokud ho dodavatel nevymění, neopraví, nebo reklamaci neodmítne. */
  function blocks(x) { return !x.own && !x.solvedOn && x.verdict !== 'zamitnuto' && x.how !== 'dobropis'; }
  /** Od koho produkt je a na které faktuře. Reklamace od zákazníka to zná jen z původní zakázky. */
  function sourceOf(s, c, item) {
    const from = (owner, i) => {
      const p = i?.supplier && owner.purchases.find((x) => x.supplier === i.supplier && itemsOf(owner, x).includes(i));
      return p ? { supplier: i.supplier, invoice: p.invoiceNo } : null;
    };
    const origin = c.origin && s.cases.find((x) => x.id === c.origin && !x.deleted);
    const same = origin && (origin.items.find((i) => i.id === item?.from) ?? origin.items.find((i) => i.name === item?.name && i.place === item?.place && i.width === item?.width));
    return from(c, item) ?? (same ? from(origin, same) : null) ?? { supplier: item?.supplier || 0, invoice: '' };
  }
  /** Zapíše závadu. own = opravíme sami, dodavatel se neřeší. */
  function complain(s, c, { item, supplier = 0, name, text, own = false }) {
    const it = c.items.find((i) => i.id === item);
    if (!supplier && !own) throw new UserError('Vyberte dodavatele.');
    if (!text) throw new UserError('Napište, co je s výrobkem špatně.');
    const src = sourceOf(s, c, it);
    const invoice = src.supplier === supplier ? src.invoice : c.purchases.find((p) => p.supplier === supplier)?.invoiceNo ?? '';
    const x = { ...blankComplaint(s), item: it?.id ?? 0, name: it ? it.name || CATEGORIES[it.category] : name || 'Zboží', supplier, invoice, text, own };
    c.complaints.push(x);
    closeVisit(s, c);
    log(s, c, own ? `Reklamace, opravíme sami: ${x.name}, ${text}` : `Reklamace u dodavatele ${s.suppliers.find((y) => y.id === supplier).name}: ${x.name}, ${text}`);
    return x;
  }
  /** Zákazník reklamuje hotovou zakázku: jeden servis pro návštěvu a v něm každá závada jako jedna reklamace. */
  function receiveClaim(s, id, { faults, free = true, receivedOn = today(), consumer = true, own = false }) {
    const c = find(s, id);
    if (!faults.length || faults.some((x) => !x.text)) throw new UserError('Napište, co je s výrobkem špatně.');
    const n = createClaim(s, id, faults.map((x) => x.text).join('; '), free);
    n.receivedOn = receivedOn;
    const made = faults.map(({ item, name, text, supplier }) => {
      const it = n.items.find((i) => i.from === item);
      const x = complain(s, n, { item: it?.id ?? 0, name, text, own, supplier: own ? 0 : sourceOf(s, n, it).supplier || supplier });
      return Object.assign(x, { source: 'zakaznik', receivedOn, deadline: consumer ? addDays(receivedOn, LEGAL_DAYS) : '' });
    });
    delete c.snooze.reklamace;
    return { n, made };
  }
  /** Závada se nakonec řeší u dodavatele, nebo ji naopak opravíme sami. Jen dokud se nic neodeslalo. */
  function routeComplaint(s, c, x, supplier) {
    if (x.sentOn) throw new UserError('Reklamace už je odeslaná dodavateli. Nejdřív ji vraťte zpět.');
    x.own = !supplier;
    if (supplier) {
      x.supplier = supplier;
      const src = sourceOf(s, c, c.items.find((i) => i.id === x.item));
      x.invoice = src.supplier === supplier ? src.invoice : '';
    }
    log(s, c, x.own ? `Reklamace ${x.name}: opravíme sami` : `Reklamace ${x.name}: řeší se u dodavatele ${s.suppliers.find((y) => y.id === supplier).name}`);
  }
  /** Co a s kým je domluvené. */
  function addTalk(s, c, x, { text, person = '', on = today() }) {
    if (!text) throw new UserError('Napište, na čem jste domluveni.');
    x.talks.unshift({ id: newId(s), on, user: s.me, with: person, text });
    x.talks.sort((a, b) => b.on.localeCompare(a.on));
    log(s, c, `Reklamace ${x.name}, domluveno${person ? ` (${person})` : ''}: ${text}`);
  }
  /** Tahle reklamace a další neodeslané u stejného dodavatele, pošlou se jedním e-mailem. */
  const unsentWith = (c, x) => c.complaints.filter((y) => y === x || (!y.own && y.supplier === x.supplier && complaintState(y) === 'neodeslano'));
  const findComplaint = (c, id) => { const x = c.complaints.find((y) => y.id === id); if (!x) throw new UserError('Reklamace už neexistuje.'); return x; };
  /** Posune reklamaci: odeslano, uznano (how, dueOn), zamitnuto, vyreseno. */
  function setComplaint(s, c, id, to, { how = '', dueOn = '', visit = '' } = {}) {
    const x = findComplaint(c, id);
    if (x.own) { // u vlastní opravy není co odesílat ani uznávat
      x.solvedOn = today();
      log(s, c, `Reklamace ${x.name}: opraveno`);
      closeVisit(s, c);
      return;
    }
    if (to !== 'odeslano') x.sentOn ||= today();
    if (to === 'odeslano') x.sentOn = today();
    else if (to === 'vyreseno') {
      if (!x.verdict) Object.assign(x, { verdict: 'uznano', decidedOn: today(), how: 'kus' }); // kus přišel bez vyjádření
      x.solvedOn = today();
      x.installed = Boolean(c.steps.montaz); // kus přišel až po montáži, čeká ho výměna u zákazníka
    }
    else Object.assign(x, { verdict: to, decidedOn: today(), how: to === 'uznano' ? how || 'kus' : '', dueOn: to === 'uznano' ? dueOn : '' });
    if (visit) x.visit = visit;
    delete c.snooze.reklamace;
    log(s, c, `Reklamace ${x.name}: ${x.verdict === 'uznano' && to === 'vyreseno' ? REMEDY[x.how][1].toLowerCase() : COMPLAINT[to][0].toLowerCase()}${to === 'uznano' ? `, ${REMEDY[x.how][0].toLowerCase()}` : ''}`);
    closeVisit(s, c);
  }
  /** Servis založený jen kvůli reklamaci, která už v něm není, jde do koše. */
  function dropVisit(s, n) {
    if (!n || n.deleted || n.complaints.length || s.cases.some((c) => !c.deleted && c.complaints.some((x) => x.exchange === n.id))) return;
    n.deleted = true;
    log(s, n, 'Přesunuto do koše, reklamace je zrušená');
  }
  /** Servis kvůli reklamaci, u které se nikam nepojede, se uzavře sám, a když se to vrátí, zase se otevře. */
  function closeVisit(s, c) {
    if (!c.claim || c.cancelled) return;
    const nowhere = c.complaints.length > 0 && c.complaints.every((x) => x.solvedOn && x.visit === 'ne');
    if (nowhere && !c.steps.montaz) {
      setStep(s, c, 'montaz', today());
      c.noVisit = true;
    } else if (!nowhere && c.noVisit) {
      delete c.noVisit;
      if (c.steps.montaz) setStep(s, c, 'montaz', null);
    }
  }
  /** Jestli je kvůli reklamaci potřeba zákazníka navštívit: 'ano', 'ne'. Rozhoduje o tom člověk a jde to kdykoliv změnit. */
  function setVisit(s, c, x, visit) {
    const v = x.exchange > 0 && visitOf(s, c, x);
    if (visit === 'ne' && v) {
      if (v.steps.montaz) throw new UserError('Návštěva u zákazníka už proběhla. Nejdřív ji vraťte zpět.');
      x.exchange = 0;
      dropVisit(s, v);
    }
    if (visit === 'ano' && x.exchange === -1) x.exchange = 0;
    x.visit = visit;
    closeVisit(s, c);
  }
  /** Předvybraná odpověď: k zákazníkovi se jede, když má vadný kus namontovaný. */
  const guessVisit = (c, x) => x?.visit || (c.steps.montaz || c.claim ? 'ano' : 'ne');
  /** Kus právě dorazil a ještě nikdo neřekl, jestli se s ním pojede k zákazníkovi. */
  const asksVisit = (c, x) => x.verdict !== 'zamitnuto' && x.how !== 'dobropis' && !x.own && !x.visit && !(x.exchange > 0) && !(c.claim && c.plannedOn);
  function undoComplaint(s, c, id) {
    const x = findComplaint(c, id);
    const was = complaintState(x);
    if (x.solvedOn) {
      const n = x.exchange > 0 && s.cases.find((y) => y.id === x.exchange);
      Object.assign(x, { solvedOn: '', exchange: 0 });
      dropVisit(s, n);
      closeVisit(s, c);
    } else if (x.verdict) Object.assign(x, { verdict: '', decidedOn: '', how: '', dueOn: '' });
    else if (x.sentOn) x.sentOn = '';
    else {
      c.complaints = c.complaints.filter((y) => y !== x);
      log(s, c, `Zrušena reklamace${x.own ? '' : ' u dodavatele'}: ${x.name}`);
      if (c.claim) dropVisit(s, c);
      return;
    }
    log(s, c, `Reklamace ${x.name}: vráceno zpět (${COMPLAINT[was][0].toLowerCase()})`);
  }
  /** Kus je zpátky a zákazník má namontovaný ten vadný: zbývá výměna. */
  const needsExchange = (c, x) => Boolean(x.solvedOn && x.verdict === 'uznano' && x.how !== 'dobropis' && !x.exchange && !c.cancelled && (x.visit ? x.visit === 'ano' : c.steps.montaz && (x.installed ?? x.solvedOn > c.steps.montaz)));
  /** Výměna u zákazníka jako záruční servis. Otevřená reklamace od zákazníka se použije znovu. */
  function createExchange(s, id, complaint) {
    const c = find(s, id);
    const x = findComplaint(c, complaint);
    const next = s.cases.find((y) => y.claim && y.origin === c.id && !y.deleted && !y.cancelled && !y.steps.montaz) ?? createClaim(s, id, `výměna: ${x.name}`, true);
    x.exchange = next.id;
    return next;
  }
  /** Návštěva u zákazníka, při které se reklamace vyřeší. Reklamace od zákazníka leží přímo v ní. */
  const visitOf = (s, c, x) => (x.exchange > 0 ? s.cases.find((y) => y.id === x.exchange && !y.deleted && !y.cancelled) : c.claim && x.visit !== 'ne' ? c : null) ?? null;
  /** Kde reklamace je. steps: [název, datum, stav (on, now, bad nebo ''), klíč], wait = co se má stát, who = na kom to je,
      act = co ji posune dál, left = kolik dní zbývá do lhůty (null = nehlídá se nebo je po starosti). */
  function complaintPath(s, c, x) {
    const state = complaintState(x);
    const days = s.settings.watch;
    const v = visitOf(s, c, x);
    const customer = x.source === 'zakaznik';
    const refused = x.verdict === 'zamitnuto';
    const dropped = Boolean(c.claim && c.cancelled);
    const visitDone = Boolean(v && (v.steps.montaz || v.cancelled));
    // K zákazníkovi se jede, když to někdo řekl. Než se rozhodne, předpokládá se návštěva tam, kde má vadný kus namontovaný.
    const possible = !v && !refused && x.how !== 'dobropis' && !c.cancelled && x.visit !== 'ne' && x.exchange !== -1;
    const wanted = x.visit === 'ano' || Boolean(c.steps.montaz);
    const toCustomer = x.exchange !== -1 && Boolean(v || (possible && (x.own ? wanted && !x.solvedOn : x.solvedOn ? needsExchange(c, x) : wanted)));
    const maybe = possible && !toCustomer && !x.own; // ještě se neví, nebo je uzavřená bez zápisu o výměně
    const mounted = maybe && x.solvedOn && x.solvedOn <= c.steps.montaz ? c.steps.montaz : '';
    const offer = Boolean(maybe && x.solvedOn && !mounted);
    const unsure = !x.visit && !x.solvedOn && !x.own && !v?.plannedOn;
    const vendorDone = Boolean(x.solvedOn || (x.own && toCustomer)); // co opravíme sami ještě před montáží, se potvrdí zvlášť
    const over = dropped || (vendorDone && !(toCustomer && !visitDone));
    const job = x.own || x.how === 'oprava' ? 'Oprava' : refused || x.how === 'dobropis' ? 'Vyřízení' : 'Výměna';
    const steps = [];
    if (customer) steps.push(['Přijato', x.receivedOn, '', 'prijato']);
    if (!x.own) {
      steps.push(['Odesláno', x.sentOn, '', 'odeslano'], [refused ? 'Zamítnuto' : x.verdict ? 'Uznáno' : 'Vyjádření', x.decidedOn, refused ? 'bad' : '', 'vyjadreni']);
      if (!refused) steps.push([{ oprava: 'Oprava dorazila', dobropis: 'Dobropis přišel' }[x.how] ?? 'Nový kus dorazil', x.solvedOn, '', 'kus']);
    }
    if (x.own && !toCustomer) steps.push(['Opraveno', x.solvedOn, '', 'oprava']);
    if (v && !visitDone && x.own && waitsPart(v)) steps.push(['Díl dorazil', '', '', 'dil']);
    if (toCustomer) steps.push([`${job} u zákazníka`, visitDone ? v.steps.montaz : '', '', 'zakaznik']);
    if (maybe) steps.push([`${job} u zákazníka`, mounted, '', 'zakaznik']);
    const end = over ? [v?.steps.montaz, mounted, x.solvedOn, dropped && c.cancelledOn].filter(Boolean).sort().at(-1) ?? '' : '';
    steps.push([dropped ? 'Zrušeno' : 'Vyřešeno', end, '', 'vyreseno']);
    const is = (who, act, wait, since, limit) => ({ who, act, wait, since, limit });
    const now = over ? is('', '', dropped ? 'Zrušeno' : 'Vyřešeno', end || x.createdOn, '')
      : x.own && !vendorDone ? is('my', 'oprava', 'Opravit', x.createdOn, addDays(x.createdOn, days.reklamace))
      : state === 'neodeslano' && !x.own ? is('my', 'odeslat', 'Odeslat dodavateli', x.createdOn, x.createdOn)
        : state === 'odeslano' ? is('dodavatel', 'vyjadreni', 'Čeká na vyjádření', x.sentOn, addDays(x.sentOn, days.reklamace))
          : state === 'uznano' ? is('dodavatel', 'kus', { kus: 'Čeká na nový kus', oprava: 'Čeká na opravu', dobropis: 'Čeká na dobropis' }[x.how], x.decidedOn, x.dueOn ? addDays(x.dueOn, 1) : addDays(x.decidedOn, days.dodani + 1))
            : state === 'zamitnuto' ? is('my', 'uzavrit', 'Zamítnuto, rozhodnout', x.decidedOn, addDays(x.decidedOn, days.reklamace))
              : visitStep(v, x, job, days, is);
    const next = over ? -1 : steps.findIndex((y) => !y[1]);
    const left = customer && x.deadline && !over && !visitDone ? Math.round((Date.parse(x.deadline) - Date.parse(today())) / 864e5) : null;
    return { steps: steps.map(([label, on, tone, key], i) => [label, on, on ? tone || 'on' : i === next ? 'next' : '', key]), ...now, late: (Boolean(now.limit) && now.limit <= today()) || (left !== null && left < 0), over, left, v, offer, unsure };
  }
  /** Část reklamace u zákazníka: díl, termín a potvrzení, že je hotovo. */
  function visitStep(v, x, job, days, is) {
    const what = job.toLowerCase().replace('výměna', 'výměnu').replace('oprava', 'opravu');
    if (!v) return is('my', 'vymena', `Naplánovat ${what}`, x.solvedOn || x.createdOn, x.solvedOn || addDays(x.createdOn, days.reklamace));
    const since = v.again?.on ?? (x.solvedOn || x.receivedOn || v.receivedOn);
    if (toOrder(v)) return is('my', 'objednat', 'Objednat díl', since, addDays(since, days.objednat));
    if (waitsPart(v)) return is('dodavatel', 'dil', 'Čeká na díl', v.part?.on ?? since, addDays(v.part?.on ?? since, days.dodani));
    if (v.plannedOn) return v.plannedOn < today() ? is('my', 'hotovo', `Potvrdit ${what}`, v.plannedOn, v.plannedOn) : is('plan', 'hotovo', `${job} ${d(v.plannedOn)}`, since, '');
    return is('my', 'termin', comesBack(v) ? 'Domluvit nový termín' : `Naplánovat ${what}`, since, x.solvedOn ? x.solvedOn : addDays(since, days.reklamace));
  }
  /** Všechny reklamace, každá jednou: c = záznam, ve kterém leží, o = zakázka, které se týká, path = kde je. */
  const allComplaints = (s) => s.cases.filter((c) => !c.deleted).flatMap((c) => c.complaints.map((x) => {
    const path = complaintPath(s, c, x);
    return { c, x, path, o: (c.claim && s.cases.find((y) => y.id === c.origin && !y.deleted)) || c };
  }));
  /** Co by vzalo zpět tlačítko Vrátit zpět, prázdné u reklamace, kterou už jde jen smazat. */
  function lastClaimStep(s, c, x) {
    const v = visitOf(s, c, x);
    if (v?.steps.montaz) return 'hotovo u zákazníka';
    if (x.exchange === -1) return 'uzavření bez výměny';
    if (v?.plannedOn && (x.own || x.solvedOn)) return `termín ${d(v.plannedOn)}`;
    if (x.exchange > 0 && v) return 'založení výměny';
    if (x.own) return x.solvedOn ? 'opraveno' : '';
    return x.solvedOn ? (x.verdict === 'zamitnuto' ? 'uzavření u dodavatele' : REMEDY[x.how || 'kus'][1].toLowerCase()) : x.verdict ? 'vyjádření dodavatele' : x.sentOn ? 'odeslání' : '';
  }
  /** Vrátí poslední krok reklamace, ať byl u dodavatele, nebo u zákazníka. */
  function undoClaimStep(s, c, x) {
    const v = visitOf(s, c, x);
    if (v?.steps.montaz) setStep(s, v, 'montaz', null);
    else if (x.exchange === -1) { x.exchange = 0; log(s, c, `Reklamace ${x.name}: znovu otevřená`); }
    else if (v?.plannedOn && (x.own || x.solvedOn)) plan(s, v, { date: '' });
    else if (x.exchange > 0 && v) {
      x.exchange = 0;
      dropVisit(s, v);
      log(s, c, `Reklamace ${x.name}: výměna zrušená`);
    } else undoComplaint(s, c, x.id);
  }

  /** Záznamy, kde se řeší reklamace: zakázka, které se týká, i servis, ve kterém se vyřeší. */
  function claimed(s) {
    const out = new Set();
    for (const { c, o, path } of allComplaints(s)) if (!path.over) for (const y of [c, o, path.v]) if (y) out.add(y.id);
    return out;
  }
  /** U zrušené zakázky: komu je potřeba zrušit i objednávku. */
  const toStorno = (c) => (c.cancelled ? c.purchases.filter((p) => p.orderedOn && !p.arrivedOn && !p.stornoOn) : []);
  function setStorno(s, c, id, date) {
    const p = c.purchases.find((x) => x.id === id);
    p.stornoOn = date;
    log(s, c, `${date ? 'Zrušená objednávka' : 'Objednávka zase platí'}: ${s.suppliers.find((x) => x.id === p.supplier).name}`);
  }
  function setCancelled(s, c, cancelled, reason = '') {
    Object.assign(c, { cancelled, cancelReason: cancelled ? reason : '', cancelledOn: cancelled ? today() : '' });
    // Co je u dodavatele zrušené, musí se po obnovení objednat znovu.
    if (!cancelled) {
      c.purchases.filter((p) => p.stornoOn).forEach((p) => Object.assign(p, { orderedOn: '', dueOn: '', stornoOn: '' }));
      if (c.section !== 'poptavka') reopen(c);
    }
    log(s, c, cancelled ? `Zrušeno${reason ? `: ${reason}` : ''}` : 'Obnoveno');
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
  /** Vyřešený servis placený převodem, ke kterému ještě chybí faktura. */
  const toInvoice = (c) => c.section === 'servis' && Boolean(c.steps.montaz) && c.pay === 'prevodem' && !c.free && !c.steps.fav;
  function stage(c) {
    if (c.section === 'servis') return serviceState(c);
    const keys = Object.keys(STEPS[c.section]);
    if (c.steps.dokonceno) return 'zaplaceno';
    return keys.filter((k) => c.steps[k] && !(PAY.includes(k) && c.steps.zaplaceno)).at(-1) ?? '';
  }
  function nextStep(c) {
    if (c.cancelled || c.steps.dokonceno) return '';
    if (c.section === 'servis') return 'montaz';
    const keys = Object.keys(STEPS[c.section]).filter((k) => !(PAY.includes(k) && (c.free || c.steps.zaplaceno)));
    return keys[keys.findLastIndex((k) => c.steps[k]) + 1] ?? (c.section !== 'poptavka' && !c.steps.montaz ? 'montaz' : '');
  }
  /* Na koho se u záznamu právě čeká. */
  const TURNS = { my: 'Na nás', dodavatel: 'Na dodavatele', zakaznik: 'Na zákazníka', plan: 'Naplánováno' };
  /** { who, what, step }: na kom to teď je, co má udělat a kterého kroku na ose se to týká. Uzavřený záznam má who prázdné. */
  function turn(c) {
    const is = (who, what, step = '') => ({ who, what, step });
    if (c.cancelled || c.steps.dokonceno) return is('', '');
    const late = c.plannedOn && c.plannedOn < today();
    const visit = `${KINDS[kindOf(c)]} ${d(c.plannedOn)}${c.plannedTime ? ` ${c.plannedTime}` : ''}`;
    if (c.section === 'servis') {
      if (c.steps.montaz) return toInvoice(c) ? is('my', 'Vystavit fakturu') : is('', '');
      if (toOrder(c)) return is('my', 'Objednat díl', 'dil');
      if (c.complaints.some((x) => !x.own && complaintState(x) === 'neodeslano')) return is('my', 'Odeslat reklamaci', 'dil');
      if (waitsPart(c)) return is('dodavatel', 'Dodat díl', 'dil');
      if (comesBack(c)) return is('my', 'Domluvit nový termín', 'plan');
      return !c.plannedOn ? is('my', 'Domluvit termín') : late ? is('my', 'Potvrdit opravu', 'plan') : is('plan', visit, 'plan');
    }
    if (c.section === 'poptavka') {
      if (c.steps.nabidka) return is('zakaznik', 'Rozhodnout o nabídce', 'nabidka');
      if (c.steps.zamereno) return is('my', 'Poslat nabídku', 'nabidka');
      if (c.plannedOn) return late ? is('my', 'Potvrdit zaměření', 'zamereno') : is('plan', visit, 'zamereno');
      return c.steps.kontakt ? is('my', 'Domluvit zaměření', 'zamereno') : is('my', 'Ozvat se zákazníkovi', 'kontakt');
    }
    const next = nextStep(c);
    if (!c.steps.montaz) {
      if (comesBack(c)) return is('my', 'Domluvit nový termín', 'termin');
      if (depositDue(c) && !c.steps.objednano) return is('my', 'Vystavit zálohu', 'zaloha');
      if (depositState(c) === 'vystavena' && c.steps.zamereno && !c.steps.objednano) return is('zakaznik', 'Zaplatit zálohu', 'zaloha');
      if (toOrder(c)) return is('my', c.steps.objednano ? 'Objednat zbývající' : 'Objednat u dodavatele', 'objednano');
      if (late && kindOf(c) === 'montaz') return is('my', 'Potvrdit montáž', 'montaz');
      if (goodsComing(c)) return is('dodavatel', c.complaints.some(blocks) ? 'Dodat reklamovaný kus' : 'Dodat zboží', next === 'fap' ? 'fap' : 'dorazilo');
      if (c.plannedOn) return late ? is('my', kindOf(c) === 'montaz' ? 'Potvrdit montáž' : 'Potvrdit zaměření', DONE_STEP[kindOf(c)]) : is('plan', visit, DONE_STEP[kindOf(c)]);
      return next === 'zamereno' ? is('my', 'Domluvit zaměření', next) : is('my', 'Naplánovat montáž', 'termin');
    }
    return next === 'fav' ? is('my', 'Vystavit fakturu', next) : next === 'zaplaceno' ? is('zakaznik', partPaid(c) ? 'Doplatit' : 'Zaplatit', next) : is('', '');
  }
  /** Objednané zboží nebo reklamovaný kus je ještě u dodavatele. */
  const goodsComing = (c) => !c.steps.montaz && (c.complaints.some(blocks) || (c.purchases.length ? c.purchases.some((p) => p.orderedOn && !p.arrivedOn && !p.stornoOn) : Boolean(c.steps.objednano && !c.steps.dorazilo && !c.steps.fap)));
  function setFree(s, c, free) {
    c.free = free;
    syncDone(c);
    log(s, c, free ? 'Bez placení' : 'Zakázka se bude platit');
  }

  function status(c) {
    if (c.cancelled) return ['Zrušeno', 'off'];
    if (c.section === 'servis' && c.steps.montaz) return ['Vyřešeno', 'done'];
    if (c.steps.dokonceno) return ['Vyřízeno', 'done'];
    if (c.again && !c.plannedOn && !c.steps.montaz) return ['Přijet znovu', 'part'];
    if (c.section === 'servis') {
      const now = serviceState(c);
      return now === 'plan' ? [`Naplánováno ${d(c.plannedOn)}`, 'plan'] : now === 'dil' ? [toOrder(c) ? 'Čeká na díl, objednat' : 'Čeká na díl', 'part'] : c.steps.dorazilo ? ['Díl dorazil', 'new'] : now === 'znovu' ? ['Přijet znovu', 'part'] : ['Nový', 'new'];
    }
    const last = stage(c);
    const early = c.steps.zaplaceno ? ', zaplaceno' : '';
    const keys = Object.keys(STEPS[c.section]);
    for (const [k, label] of [['objednano', 'Objednáno'], ['fap', 'Faktury'], ['dorazilo', 'Zboží']]) {
      if (partial(c, k) && keys.indexOf(last) <= keys.indexOf(k)) return [`${label} ${partial(c, k)}${early}`, 'part'];
    }
    if (waitsDeposit(c) && (depositState(c) !== 'nova' || depositDue(c)) && !c.steps.objednano && keys.indexOf(last) <= keys.indexOf('zamereno')) return [depositState(c) === 'nova' ? 'Vystavit zálohu' : 'Čeká na zálohu', 'part'];
    if (!last) return early ? ['Zaplaceno předem', 'run'] : ['Nové', 'new'];
    if (c.steps.montaz && partPaid(c)) return ['Částečně zaplaceno', 'part'];
    if (last === 'termin') return [`Montáž ${d(c.steps.termin)}${early}`, 'plan'];
    return [STEPS[c.section][last] + early, 'run'];
  }

  /* ---------- Plánování ---------- */

  /** Co je teď na řadě: dokud není zaměřeno ani objednáno, jede se zaměřit. */
  function nextKind(c) {
    if (c.section === 'servis') return 'servis';
    if (c.section === 'poptavka') return 'zamereni';
    return ['zamereno', 'objednano', 'fap', 'dorazilo', 'termin', 'montaz'].some((k) => c.steps[k]) || c.purchases.some((p) => p.orderedOn) ? 'montaz' : 'zamereni';
  }
  /** Co se v naplánovaný den bude dělat. Druh se určí při plánování a další kroky ho nezmění. */
  function kindOf(c) {
    if (c.section === 'servis') return 'servis';
    if (c.visitKind) return c.visitKind;
    if (c.steps.montaz || c.steps.termin) return 'montaz';
    return (c.plannedOn && c.plannedKind) || nextKind(c);
  }
  const KINDS = { zamereni: 'Zaměření', montaz: 'Montáž', servis: 'Servis' };
  const DONE_STEP = { zamereni: 'zamereno', montaz: 'montaz', servis: 'montaz' };
  const planDone = (c) => Boolean(c.visitDone || c.steps.montaz || c.steps.dokonceno);

  /** Všechny návštěvy jako samostatné termíny. Pohled má svůj den, čas a montéry, ostatní čte ze zakázky. */
  function visits(c) {
    const end = c.steps.montaz;
    const view = (o) => Object.assign(Object.create(c), o);
    return [
      ...(c.plannedOn ? [view({ visit: 0, plannedOn: end && c.plannedOn > end ? end : c.plannedOn })] : []),
      ...c.extra.filter((e) => e.done || !end || e.on <= end).map((e) => view({
        visit: e.id, plannedOn: e.on, plannedTime: e.time, plannedHours: e.hours, users: e.users, visitKind: e.kind, visitDone: e.done, unfinished: Boolean(e.unfinished),
      })),
    ].sort((a, b) => a.plannedOn.localeCompare(b.plannedOn) || a.plannedTime.localeCompare(b.plannedTime));
  }
  const allVisits = (s) => s.cases.filter((c) => !c.deleted && !c.cancelled && (c.plannedOn || c.extra.length)).flatMap(visits);
  /** Termín minul, práce není hotová a žádná další návštěva už není naplánovaná. */
  const overdue = (v) => !planDone(v) && v.plannedOn < today() && !visits(v).some((x) => !x.visitDone && x.plannedOn >= today());
  /** Uvolní hlavní termín a nechá po něm záznam v kalendáři. */
  function archive(s, c, date, more) {
    c.extra.push({ id: newId(s), on: c.plannedOn > date ? date : c.plannedOn, was: c.plannedOn, time: c.plannedTime, hours: c.plannedHours, users: [...c.users], kind: kindOf(c), done: true, ...more });
    Object.assign(c, { plannedOn: '', plannedTime: '', plannedHours: 0, plannedKind: '' });
    delete c.steps.termin;
  }
  /** Hlavní termín je vždy nejbližší nehotová návštěva. */
  function settle(c) {
    if (c.steps.montaz) return;
    const e = c.extra.filter((x) => !x.done).sort((a, b) => `${a.on}${a.time}`.localeCompare(`${b.on}${b.time}`))[0];
    if (!e || (c.plannedOn && `${c.plannedOn}${c.plannedTime}` <= `${e.on}${e.time}`)) return;
    const rest = c.plannedOn ? [{ id: e.id, on: c.plannedOn, time: c.plannedTime, hours: c.plannedHours, users: c.users, kind: kindOf(c), done: false }] : [];
    c.extra = [...c.extra.filter((x) => x !== e), ...rest];
    Object.assign(c, { plannedOn: e.on, plannedTime: e.time, plannedHours: e.hours, users: e.users, plannedKind: e.kind });
    if (e.kind === 'montaz' && c.section !== 'servis' && c.section !== 'poptavka') c.steps.termin = e.on;
  }
  const workday = (date) => { let x = addDays(date, 1); while ([0, 6].includes(at(x).getDay())) x = addDays(x, 1); return x; };

  function plan(s, c, { date, time = c.plannedTime, hours = c.plannedHours, users = c.users, days = 1 }, install = kindOf(c) === 'montaz') {
    if (install && c.section !== 'poptavka' && c.section !== 'servis') {
      if (date || c.steps.termin) setStep(s, c, 'termin', date || null);
    } else {
      log(s, c, date ? `Termín: ${KINDS[kindOf(c)].toLowerCase()} ${d(date)}${time ? ` ${time}` : ''}` : 'Zrušen termín');
      if (!c.plannedOn && date) c.plannedKind = nextKind(c);
    }
    if (!date && c.plannedOn && c.steps.termin) return; // na místo zrušeného dne nastoupil další
    Object.assign(c, { plannedOn: date, plannedTime: date ? time : '', plannedHours: date ? hours : 0, users });
    if (date) c.again = null; else c.plannedKind = '';
    for (let i = 1, x = date; date && i < days; i++) {
      x = workday(x);
      c.extra.push({ id: newId(s), on: x, time, hours, users: [...users], kind: kindOf(c), done: false });
    }
    if (days > 1) log(s, c, `Práce na ${days} dny, do ${d(c.extra.at(-1).on)}`);
    settle(c);
  }
  /** Další den nebo úprava jiné než hlavní návštěvy. visit: číslo, nebo 'novy'. Bez data se návštěva zruší. */
  function planVisit(s, c, visit, { date, time = '', hours = 0, users = c.users }) {
    if (!visit || (visit === 'novy' && !c.plannedOn)) { plan(s, c, { date, time, hours, users }); return; }
    const kind = kindOf(c);
    if (visit === 'novy') c.extra.push({ id: newId(s), on: date, time, hours, users: [...users], kind, done: false });
    else {
      const e = c.extra.find((x) => x.id === visit);
      if (!e) throw new UserError('Tahle návštěva už v zakázce není.');
      if (date) Object.assign(e, { on: date, time, hours, users: [...users] });
      else c.extra = c.extra.filter((x) => x !== e);
    }
    log(s, c, date ? `${visit === 'novy' ? 'Další návštěva' : 'Změna návštěvy'}: ${d(date)}${time ? ` ${time}` : ''}` : 'Zrušena další návštěva');
    settle(c);
  }
  /** Montér neskončil. Návštěva zůstane v historii a zakázka se vrátí k naplánování, pokud už další den nemá. */
  function unfinished(s, c, visit, note) {
    let e = c.extra.find((x) => x.id === visit);
    if (e) Object.assign(e, { done: true, unfinished: true, was: e.on, on: e.on > today() ? today() : e.on });
    else {
      if (visit || !c.plannedOn) throw new UserError('Tahle návštěva už v zakázce není.');
      archive(s, c, today(), { unfinished: true });
      e = c.extra.at(-1);
    }
    settle(c);
    c.again = c.plannedOn ? null : { on: today(), note };
    log(s, c, `${c.plannedOn ? `Pokračuje se ${d(c.plannedOn)}` : 'Nedokončeno, přijet znovu'}${note ? `: ${note}` : ''}`, 'poznamka');
    return e.id;
  }
  function undoUnfinished(s, c, visit) {
    const e = c.extra.find((x) => x.id === visit);
    if (!e) throw new UserError('Tahle návštěva už v zakázce není.');
    Object.assign(e, { done: false, unfinished: false, on: e.was });
    c.again = null;
    settle(c);
    log(s, c, `Návštěva ${d(e.was)} zase platí`);
  }

  /** Přesun v kalendáři: jiný den, případně jiný montér místo původního. Vrací, kdo pojede. */
  function move(s, c, date, from, to, visit = 0) {
    const v = visit ? visits(c).find((x) => x.visit === visit) : c;
    let { users } = v;
    if (from !== to && !(to && users.includes(to))) users = [...users.filter((u) => u !== from), ...(to ? [to] : [])];
    if (visit) planVisit(s, c, visit, { date, time: v.plannedTime, hours: v.plannedHours, users });
    else if (date !== c.plannedOn) plan(s, c, { date, users });
    else if (users !== c.users) {
      c.users = users;
      log(s, c, `Montéři: ${users.map((id) => s.users.find((u) => u.id === id)?.name).join(', ') || 'nikdo'}`);
    }
    return users;
  }

  /* ---------- Dovolená a nemoc ---------- */

  const awayOn = (s, user, date) => s.absences.find((a) => a.user === user && a.from <= date && date <= a.to);
  /** Montéři, kteří v den termínu nejsou v práci: [[montér, důvod]] */
  const awayCrew = (s, v) => (v.plannedOn && !planDone(v) ? v.users.map((id) => [s.users.find((u) => u.id === id), awayOn(s, id, v.plannedOn)]).filter(([, a]) => a) : []);

  /** Kolize je překryv časů. Víc zakázek za den nevadí, bez zadané délky se počítá obvyklá z Nastavení. */
  const span = (s, c) => { const [hh, mi] = c.plannedTime.split(':').map(Number); const from = hh * 60 + mi; return [from, from + (c.plannedHours || s.settings.hours) * 60]; };
  /** Záznamy, které stejnému montérovi ve stejnou dobu překážejí. Bez zadaného času se kolize nepozná. */
  function clashes(s, c) {
    if (!c.plannedOn || !c.plannedTime || c.cancelled || planDone(c)) return [];
    const [a, b] = span(s, c);
    return s.cases.filter((x) => x.id !== c.id && !x.deleted && !x.cancelled && (x.plannedOn === c.plannedOn || x.extra.some((e) => e.on === c.plannedOn))).flatMap(visits).filter((x) => {
      if (x.plannedOn !== c.plannedOn || !x.plannedTime || planDone(x) || !x.users.some((u) => c.users.includes(u))) return false;
      const [from, to] = span(s, x);
      return from < b && a < to;
    });
  }

  /** Záznamy, které čekají na termín. */
  function needsPlan(c) {
    if (c.deleted || c.cancelled || c.plannedOn || planDone(c)) return false;
    if (c.again) return true;
    if (c.section === 'poptavka') return !c.steps.zamereno;
    if (c.section === 'servis') return !waitsPart(c);
    return nextKind(c) === 'zamereni' || goodsReady(c);
  }

  /** Obec z adresy „Ulice 1, Obec, PSČ“ */
  const town = (c) => c.address.split(',').map((x) => x.replace(/\d{3} ?\d{2}(?!\d)/, '').trim()).filter(Boolean).at(-1) ?? '';
  const place = (c) => fold(town(c)).replace(/ - .*|\d+.*/g, '').trim();
  const zip = (c) => c.address.match(/(?:^|[^\d])(\d{3}) ?\d{2}(?!\d)/)?.[1] ?? '';
  /** Kam by se dalo zajet při jedné cestě: stejná obec, nebo okolí podle začátku PSČ. */
  function nearby(s, c) {
    if (!c.address.includes(',') && !zip(c)) return [];
    return s.cases.filter((x) => x.id !== c.id && !x.deleted && !x.cancelled && !planDone(x) && (x.plannedOn >= today() || needsPlan(x)))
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
      description: `Pravidelný servis, navazuje na ${numberOf(c)}.`, receivedOn: today(), serviceEvery: c.serviceEvery, origin: c.id,
    });
    next.items = c.items.map((i) => ({ ...i, id: newId(s), supplier: 0 }));
    c.serviceNext = next.id;
    log(s, c, `Založen pravidelný servis ${numberOf(next)}`);
    return next;
  }

  /** Reklamace z hotové zakázky: servis se stejnými produkty a odkazem na původní montáž. */
  function createClaim(s, id, text, free) {
    const c = find(s, id);
    const next = saveCase(s, 0, 'servis', {
      category: c.category, subtype: c.category === 'vrata' ? 'servis' : '', customer: c.customer, contact: c.contact, phone: c.phone, email: c.email, address: c.address,
      description: `Reklamace k ${numberOf(c)}${text ? `: ${text}` : ''}`, receivedOn: today(), free, claim: true, origin: c.id,
    });
    next.items = c.items.map((i) => ({ ...i, id: newId(s), supplier: 0, from: i.id }));
    log(s, c, `Založena reklamace ${numberOf(next)}`);
    return next;
  }

  /** Jak dopadly poptávky přijaté za poslední rok. */
  function offerStats(s) {
    const list = s.cases.filter((c) => !c.deleted && c.inqSeq && c.receivedOn >= addDays(today(), -365));
    const won = (c) => c.section !== 'poptavka';
    const lost = list.filter((c) => !won(c) && c.cancelled);
    const offers = list.filter((c) => c.steps.nabidka && (won(c) || c.cancelled)); // čekající nabídky se nepočítají
    const reasons = new Map();
    for (const c of lost) { const r = c.cancelReason.split(':')[0] || 'Bez důvodu'; reasons.set(r, (reasons.get(r) ?? 0) + 1); }
    return { all: list.length, won: list.filter(won).length, lost: lost.length, offers: offers.length, offersWon: offers.filter(won).length, reasons: [...reasons].sort((a, b) => b[1] - a[1]) };
  }

  /* ---------- Hlídání zapomenutého ---------- */

  const invoiceDue = (s, c) => c.invoiceDue || (c.steps.fav ? addDays(c.steps.fav, s.settings.watch.splatnost) : '');
  /** Co nejdéle čeká, je první: [{ kind, c, since, text }] */
  function watch(s) {
    const now = today();
    const days = s.settings.watch;
    const passed = (since, n) => since && addDays(since, n) <= now;
    const out = [];
    for (const c of s.cases) {
      if (c.deleted) continue;
      let claim = 0; // připomínka reklamace otevře rovnou ji
      const add = (kind, since, text) => { if (!(c.snooze[kind] > now)) out.push({ kind, c, since, text, ...(claim && { claim }) }); };
      for (const x of c.complaints) {
        claim = x.id;
        const state = complaintState(x);
        const who = s.suppliers.find((y) => y.id === x.supplier)?.name;
        const { left } = complaintPath(s, c, x);
        if (left !== null && left <= days.lhuta) add('lhuta', x.receivedOn, left < 0 ? `Reklamace po lhůtě, vyřídit se měla do ${d(x.deadline)}` : `Reklamaci vyřídit do ${d(x.deadline)}, ${left ? `zbývá ${left} ${left === 1 ? 'den' : left < 5 ? 'dny' : 'dní'}` : 'to je dnes'}`);
        if (x.own) continue;
        if (state === 'neodeslano') add('reklamace', x.createdOn, `Reklamace u ${who} není odeslaná`);
        else if (state === 'odeslano' && passed(x.sentOn, days.reklamace)) add('reklamace', x.sentOn, `${who} neodpověděl na reklamaci`);
        else if (state === 'zamitnuto' && passed(x.decidedOn, days.reklamace)) add('reklamace', x.decidedOn, `${who} zamítl reklamaci, uzavřít nebo řešit dál`);
        else if (state === 'uznano' && (x.dueOn || addDays(x.decidedOn, days.dodani)) < now) add('reklamace', x.decidedOn, `Uznaná reklamace, ${who} zatím nedodal`);
        else if (needsExchange(c, x)) add('reklamace', x.solvedOn, 'Kus z reklamace dorazil, naplánovat výměnu');
      }
      claim = 0;
      if (c.cancelled) {
        if (toStorno(c).length) add('storno', c.cancelledOn || now, 'Zrušená zakázka, objednávka u dodavatele ještě platí');
        continue;
      }
      if (c.again && !c.plannedOn && !planDone(c)) add('termin', c.again.on, 'Nedokončeno, chybí nový termín');
      if (c.section === 'poptavka') {
        const last = [c.steps.kontakt, c.steps.zamereno].filter(Boolean).sort().at(-1);
        if (!Object.keys(c.steps).length && !c.plannedOn && passed(c.receivedOn, days.ozvat)) add('ozvat', c.receivedOn, 'Poptávka bez odezvy');
        else if (c.steps.nabidka) { if (passed(c.steps.nabidka, days.nabidka)) add('nabidka', c.steps.nabidka, 'Nabídka bez odpovědi'); }
        else if (last && !(c.plannedOn >= now) && passed(last, days.beznabidky)) add('beznabidky', last, c.steps.zamereno ? 'Zaměřeno, chybí nabídka' : 'Kontaktováno, chybí další krok');
        continue;
      }
      if (!planDone(c)) {
        const advance = depositState(c);
        if (depositDue(c)) add('zaloha', c.receivedOn, 'Záloha ještě není vystavená');
        else if (advance === 'vystavena' && c.deposit.dueOn && c.deposit.dueOn < now) add('zaloha', c.deposit.dueOn, `Záloha po splatnosti ${d(c.deposit.dueOn)}`);
        if (!advance.startsWith('v') && !c.again && toOrder(c) && passed(c.part?.on ?? c.steps.zamereno, days.objednat)) add('objednat', c.part?.on ?? c.steps.zamereno, c.part ? 'Díl ještě není objednaný' : partial(c, 'objednano') ? 'Zbývá objednat u dalšího dodavatele' : 'Zaměřeno, ale neobjednáno');
        if (!c.steps.dorazilo) {
          const rows = c.purchases.length ? c.purchases : [{ orderedOn: c.steps.fap ? '' : c.steps.objednano }];
          const waits = rows.filter((p) => p.orderedOn && !p.arrivedOn).map((p) => [p.dueOn || addDays(p.orderedOn, days.dodani), p]).filter(([due]) => due < now).sort()[0];
          if (waits) add('dodani', waits[0], `Zboží nedorazilo, objednáno ${d(waits[1].orderedOn)}`);
        }
        if (kindOf(c) !== 'zamereni' && c.plannedOn >= now && c.plannedOn <= addDays(now, 3) && onWay(s, c).length) add('bezzbozi', '', c.section === 'servis' ? `Servis ${d(c.plannedOn)}, ale díl nedorazil` : `Montáž ${d(c.plannedOn)}, ale zboží nedorazilo`);
        if (!c.again && needsPlan(c)) {
          const ready = [c.receivedOn, c.steps.zamereno, c.steps.fap, c.steps.dorazilo].filter(Boolean).sort().at(-1);
          if (passed(ready, days.termin)) add('termin', ready, { zamereni: 'Chybí termín zaměření', montaz: 'Vše připravené, chybí termín montáže', servis: 'Chybí termín servisu' }[kindOf(c)]);
        }
      } else if (c.section === 'servis') {
        if (toInvoice(c)) add('fakturovat', c.steps.montaz, 'Platí převodem, vystavit fakturu');
      } else if (c.steps.montaz && !c.steps.fav && !c.steps.zaplaceno && !c.free && passed(c.steps.montaz, days.fakturovat)) add('fakturovat', c.steps.montaz, 'Hotovo, chybí faktura');
      if (c.section !== 'servis' && c.steps.fav && !c.steps.zaplaceno && !c.free && invoiceDue(s, c) < now) add('splatnost', invoiceDue(s, c), `Faktura po splatnosti ${d(invoiceDue(s, c))}${partPaid(c) && rest(c) ? `, zbývá ${kc(rest(c))}` : ''}`);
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
  const claimLines = (c, claims, invoices) => claims.map((x, n) => [
    (itemLines(c.items.filter((i) => i.id === x.item)) || `1. ${x.name}`).replace(/^1\./, `${n + 1}.`),
    claims.length > 1 && `   Závada: ${x.text.replace(/\s*\n\s*/g, ' ')}`, invoices && x.invoice && `   Číslo vaší faktury: ${x.invoice}`,
  ].filter(Boolean).join('\n')).join('\n');
  const mailText = (s, key) => { const own = s.settings.mails[key]; return { subject: own?.subject ?? MAILS[key][1], body: own?.body ?? MAILS[key][2] }; };
  function mail(s, c, key, purchase = null, claims = []) {
    const day = c.plannedOn && `${at(c.plannedOn).toLocaleDateString('cs-CZ', { weekday: 'long' })} ${d(c.plannedOn)}`;
    const invoices = [...new Set(claims.map((x) => x.invoice).filter(Boolean))];
    const v = {
      produkty: goods(c) || CATEGORIES[c.category].toLowerCase(), cislo: numberOf(c), zakaznik: c.customer, den: d(c.plannedOn), cas: c.plannedTime,
      termin: day && day + (c.plannedTime ? ` v ${c.plannedTime}` : ''), adresa: c.address, monteri: c.users.map((id) => s.users.find((u) => u.id === id)?.name).filter(Boolean).join(', '),
      zaloha: depositAmount(c) ? kc(depositAmount(c)) : '', zaloha_cislo: c.deposit?.no ?? '', zaloha_splatnost: c.deposit?.dueOn ? d(c.deposit.dueOn) : '',
      cena: c.price === null ? '' : kc(c.price), zbyva: partPaid(c) && rest(c) ? kc(rest(c)) : '', platba: c.payments.length ? kc(c.payments.at(-1).amount) : '', faktura: c.invoiceNo, splatnost: d(invoiceDue(s, c)), podpis: s.settings.signature,
      // Víc reklamovaných kusů: závada je přímo u každého z nich a řádek s {vada} se vynechá.
      vada: claims.length === 1 ? claims[0].text : '', faktura_dodavatele: invoices.length === 1 ? invoices[0] : '',
      polozky: claims.length ? claimLines(c, claims, invoices.length > 1) : itemLines(purchase ? itemsOf(c, purchase) : c.items), dodavatel: purchase ? s.suppliers.find((x) => x.id === purchase.supplier)?.name ?? '' : '',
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
    hotove: ['Hotové', (c) => job(c) && c.steps.dokonceno && !c.cancelled],
    zrusene: ['Zrušené', (c) => c.cancelled],
  };
  const closedOn = (c) => (open(c) ? '' : !c.cancelled ? c.steps.dokonceno : c.cancelledOn || (c.events.map((e) => e.at.slice(0, 10)).sort().at(-1) ?? c.receivedOn));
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
    if (section === 'servis') {
      const inState = (state) => (c) => c.section === 'servis' && open(c) && serviceState(c) === state;
      return {
        aktivni: ['Rozpracované', open], novy: ['Nové, bez termínu', inState('novy')], naplanovano: ['Naplánované', inState('plan')], znovu: ['Přijet znovu', inState('znovu')], dil: ['Čeká na díl', inState('dil')],
        fakturovat: ['Vystavit fakturu', (c) => !c.cancelled && toInvoice(c)],
      };
    }
    const larger = (c) => job(c) && c.section !== 'servis';
    const all = {
      aktivni: ['Rozpracované', open],
      zamerit: ['K zaměření', (c) => larger(c) && open(c) && !c.steps.zamereno && !c.steps.objednano && !c.steps.fap && !c.steps.montaz],
      objednat: ['Čeká na objednání', (c) => job(c) && open(c) && toOrder(c)],
      fap: ['Čeká na fakturu dodavatele', (c) => job(c) && open(c) && (c.section === 'servis' ? c.purchases.some((p) => p.orderedOn && !invoiced(p)) : c.steps.objednano && !c.steps.fap)],
      zbozi: ['Čeká na zboží', (c) => job(c) && open(c) && !c.steps.montaz && (c.complaints.some(blocks) || (c.purchases.length ? c.purchases.some((p) => p.orderedOn && !p.arrivedOn) : c.steps.objednano && !goodsReady(c)))],
      planovat: ['Domluvit termín', (c) => job(c) && open(c) && needsPlan(c) && (c.again || nextKind(c) !== 'zamereni')],
      montaz: ['Montáž naplánovaná', (c) => install(c) && c.steps.termin],
      fakturovat: ['K fakturaci', (c) => !c.cancelled && (toInvoice(c) || (larger(c) && !c.free && c.steps.montaz && !c.steps.fav && !c.steps.zaplaceno))],
      nezaplaceno: ['Nezaplaceno', (c) => larger(c) && !c.free && (c.steps.fav || c.steps.montaz) && !c.steps.zaplaceno],
      zaloha: ['Čeká na zálohu', (c) => job(c) && waitsDeposit(c)],
      castecne: ['Částečně zaplaceno', (c) => job(c) && !c.cancelled && partPaid(c)],
      ...(section ? {} : { ...CLOSED, vse: ['Vše', () => true] }),
    };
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
      ['Vydaná faktura', c.invoiceNo], ['Platba', PAYS[c.pay]], ['Důvod zrušení', c.cancelReason], ['Termín', c.plannedOn && d(c.plannedOn)], ['Cena', c.price ? String(c.price) : ''], ...c.payments.map((p) => ['Platba', `${p.amount} ${p.note}`.trim()]), ['Zálohová faktura', c.deposit?.no ?? ''],
      ...c.users.map((id) => ['Montér', user(id)]),
      ...c.items.flatMap((i) => [['Produkt', [i.name, i.place].filter(Boolean).join(', ')], ['Kategorie', kind(i)],
        ['Rozměr', i.width || i.height ? `${i.width ?? '?'} × ${i.height ?? '?'}` : ''], ['Poznámka k produktu', i.note], ['Zaměření', Object.entries(i.params ?? {}).map((x) => x.join(': ')).join(', ')]]),
      ...c.complaints.map((x) => ['Reklamace', [x.title, sup(x.supplier), x.name, x.text, x.vendorNo, ...x.talks.map((t) => `${t.with} ${t.text}`)].filter(Boolean).join(', ')]),
      ...c.purchases.flatMap((p) => [['Dodavatel', sup(p.supplier)], ['Faktura dodavatele', p.invoiceNo], ['Poznámka k objednávce', p.note]]),
      ...c.events.filter((e) => e.kind === 'poznamka').map((e) => ['Poznámka', e.text]),
    ].filter(([, t]) => t);
  }
  const wordsOf = (q) => fold(q).split(/\s+/).filter(Boolean);
  const haystack = (s, c) => fold([...texts(s, c).map(([, t]) => t), c.phone.replace(/\s/g, '')].join(' '));

  /** Hledání bez zvoleného stavu prochází všechno, i dokončené. */
  function search(s, section, f = {}) {
    const words = wordsOf(f.q);
    const withClaim = f.rek && claimed(s);
    const exact = (c) => (words.length === 1 && fold(numberOf(c)) === words[0] ? 1 : 0);
    const defs = { ...filters(section), ...CLOSED };
    const test = defs[f.stav]?.[1] ?? (words.length && !section ? () => true : defs.aktivni[1]);
    const inCategory = (x) => x.category === f.kat && (f.kat !== 'vrata' || !f.typ || x.subtype === f.typ);
    return s.cases.filter((c) => {
      if (c.deleted || !test(c)) return false;
      if (section && c.section !== section && !(section === 'poptavka' && f.stav === 'prevedene')) return false;
      if (f.kat && !inCategory(c) && !c.items.some(inCategory)) return false;
      if (f.kdo && !c.users.includes(Number(f.kdo)) && !c.extra.some((e) => !e.done && e.users.includes(Number(f.kdo)))) return false;
      if (withClaim && !withClaim.has(c.id)) return false;
      if (f.platba && c.pay !== f.platba) return false;
      if (TURNS[f.na] && turn(c).who !== f.na) return false;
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

  /** Záznamy „K vyzkoušení“: každý předvádí jednu situaci a v požadavku má napsané, co na něm je. */
  function addShowcase(s, crew, addPhoto) {
    const CUSTOMERS = ['Klára Názorná', 'Stavby Vzorek s.r.o.', 'Rodinný dům Ukázka', 'Filip Splátka', 'Dana Zálohová', 'Hotel Příklad', 'Robert Cvičný', 'Kancelář Vzorov'];
    const supplier = (name) => s.suppliers.find((x) => x.name === name)?.id ?? s.suppliers[0].id;
    const make = (section, who, age, text, price, goods, fn = () => {}) => {
      const c = saveCase(s, 0, section, {
        category: goods[0][0], subtype: goods[0][0] === 'vrata' ? 'montaz' : '', customer: CUSTOMERS[who], phone: `601 000 ${101 + who}`, email: `ukazka${who + 1}@example.com`,
        address: `${SAMPLE_STREETS[who % 5]} ${who * 4 + 12}, ${SAMPLE_TOWNS[(who * 3) % 10]}`, description: `K vyzkoušení: ${text}`, receivedOn: today(-age),
        pay: section === 'poptavka' ? '' : 'prevodem', price, users: crew.length ? [crew[who % crew.length]] : [],
      });
      for (const [category, name, place, width, height, qty, sup, note = ''] of goods) {
        const it = { id: newId(s), category, subtype: category === 'vrata' ? 'montaz' : '', name, place, width, height, qty, note, supplier: 0, form: 0, params: {} };
        c.items.push(it);
        setSupplier(s, c, it, supplier(sup));
      }
      fn(c);
      // Historie ať jde po dnech, ne všechno dnes.
      const n = c.events.length;
      c.events.forEach((e, i) => { e.at = `${today(-Math.floor((age * i) / Math.max(1, n - 1)))} ${pad(9 + (who % 6))}:${pad((n - i) * 7 % 60)}`; });
      return c;
    };
    const order = (c, days, which = c.purchases) => which.forEach((p) => setOrdered(s, c, p.id, today(-days)));
    const invoice = (c, days, no, which = c.purchases) => setInvoices(s, c, Object.fromEntries(which.map((p, i) => [p.id, { invoiceNo: String(no + i), invoiceOn: today(-days) }])));
    const arrive = (c, days, which = c.purchases) => which.forEach((p) => setArrived(s, c, p.id, today(-days)));
    const mounted = (c, age) => {
      setStep(s, c, 'zamereno', today(-age + 2));
      order(c, age - 4); invoice(c, age - 12, 2100 + c.id); arrive(c, age - 12);
      setStep(s, c, 'termin', today(-age + 16)); setStep(s, c, 'montaz', today(-age + 16)); setStep(s, c, 'fav', today(-age + 17));
      c.invoiceNo = `FAV${today().slice(0, 4)}${pad(c.id, 4)}`;
    };
    const pay = (c, days, amount, how, note = '') => setPayment(s, c, { on: today(-days), amount, pay: how, note });
    const fault = (c, k, text, path, days, dueOn = '') => {
      const it = c.items[k];
      const x = complain(s, c, { item: it.id, supplier: sourceOf(s, c, it).supplier, text });
      for (const [to, data] of path) setComplaint(s, c, x.id, to, data);
      return Object.assign(x, { createdOn: today(-days), sentOn: x.sentOn && today(-days), decidedOn: x.decidedOn && today(3 - days), solvedOn: x.solvedOn && today(-1), dueOn: dueOn || x.dueOn });
    };

    make('zakazka', 0, 4, 'produkty s fotkami, dlouhou poznámkou a jeden bez rozměrů. Čeká na zaměření.', 38900, [
      ['venkovni', 'Venkovní žaluzie Z90', 'obývací pokoj', 2400, 2300, 2, 'Climax', 'Motor vpravo, kabel vede pod fasádou. Pozor na parapet, je vysunutý o 3 cm. Zákaznice chce stejný odstín jako u sousedů, vzorek má doma.'],
      ['vnitrni', 'Plisé', 'ložnice', 900, 1400, 3, 'Climax', 'Vrtat do rámu.'],
      ['ostatni', 'Síť do balkonových dveří', 'ložnice', null, null, 1, 'Climax', 'Rozměry doplnit na místě.'],
    ], (c) => { addPhoto(c, c.items[0], 'venkovni'); addPhoto(c, c.items[0], 'venkovni', 1); addPhoto(c, c.items[0], 'venkovni', 2); addPhoto(c, c.items[1], 'vnitrni'); });
    make('zakazka', 1, 12, 'tři dodavatelé, objednáno je jen u jednoho.', 96500, [
      ['vrata', 'Sekční garážová vrata', 'garáž', 2500, 2125, 1, 'Trido'], ['venkovni', 'Screenová roleta', 'terasa', 3000, 2300, 2, 'Alfa'], ['vnitrni', 'Látková roleta den a noc', 'kancelář', 800, 1300, 4, 'Suys'],
    ], (c) => { setStep(s, c, 'zamereno', today(-8)); order(c, 5, c.purchases.slice(0, 1)); addPhoto(c, c.items[0], 'vrata'); });
    make('zakazka', 2, 20, 'objednáno u dvou dodavatelů, zboží i faktura dorazily jen od jednoho (1 ze 2).', 64200, [
      ['vrata', 'Sekční garážová vrata', 'garáž', 2750, 2125, 1, 'Trido', 'Pohon vlevo.'], ['venkovni', 'Předokenní roleta', 'kuchyň', 1100, 1500, 3, 'Alupra'],
    ], (c) => { setStep(s, c, 'zamereno', today(-16)); order(c, 14); invoice(c, 3, 2051, c.purchases.slice(0, 1)); arrive(c, 3, c.purchases.slice(0, 1)); c.purchases[1].dueOn = today(4); });
    make('zakazka', 3, 34, 'zaplacená jen část a zbytek je po splatnosti.', 47800, [['venkovni', 'Venkovní žaluzie Z90', 'obývací pokoj', 2100, 2300, 3, 'Climax']], (c) => {
      mounted(c, 34); c.invoiceDue = today(-6); pay(c, 15, 20000, 'prevodem', 'první splátka'); pay(c, 7, 7800, 'hotove'); addPhoto(c, null, 'venkovni', 0, 'pred'); addPhoto(c, null, 'venkovni', 1, 'po');
    });
    make('zakazka', 4, 9, 'záloha je zaplacená, teď se může objednat u dodavatele.', 58000, [['vrata', 'Sekční garážová vrata', 'garáž', 2500, 2250, 1, 'Trido']], (c) => {
      setStep(s, c, 'zamereno', today(-7)); setDeposit(s, c, { amount: 29000, no: 'ZAL20260020', issuedOn: today(-6), dueOn: today(8) }); pay(c, 2, 29000, 'prevodem', 'záloha');
    });
    // Zákazník s více záznamy: vyřízená zakázka s reklamací, rozdělaná zakázka s reklamací a nová poptávka.
    const done = make('zakazka', 5, 60, 'vyřízená a zaplacená zakázka, na které se řeší reklamace od zákazníka.', 52400, [['vnitrni', 'Látková roleta den a noc', 'pokoj 12', 1100, 1500, 6, 'Suys'], ['venkovni', 'Screenová roleta', 'terasa', 3200, 2400, 1, 'Alfa']], (c) => {
      mounted(c, 60); pay(c, 50, 26200, 'prevodem', 'předem'); pay(c, 38, 26200, 'prevodem'); addPhoto(c, null, 'vnitrni', 0, 'pred'); addPhoto(c, null, 'vnitrni', 1, 'po');
      Object.assign(fault(c, 0, 'Jedna roleta měla jiný odstín.', [['odeslano'], ['uznano', { how: 'kus' }], ['vyreseno']], 30), { solvedOn: c.steps.montaz, installed: false }); // nový kus přišel ještě před montáží
    });
    // Jedna reklamace od začátku do konce: zákazník, dodavatel, výměna. Lhůta se blíží.
    const { n: claim, made: [stuck] } = receiveClaim(s, done.id, { faults: [{ item: done.items[0].id, text: 'Roleta v pokoji 12 se zasekává v půlce okna.' }], receivedOn: today(-25) });
    setComplaint(s, claim, stuck.id, 'odeslano');
    setComplaint(s, claim, stuck.id, 'uznano', { how: 'kus', dueOn: today(2) });
    Object.assign(stuck, { title: 'Zasekávání v pokoji 12', visit: 'ano', createdOn: today(-25), sentOn: today(-24), decidedOn: today(-20), vendorNo: 'RK-2417' });
    addTalk(s, claim, stuck, { text: 'Uznáno, nový kus pošlou nejpozději do konce týdne.', person: 'dodavatel, pan Vzorek', on: today(-20) });
    addTalk(s, claim, stuck, { text: 'Zákazník ví o termínu, výměna mu vyhovuje dopoledne.', person: 'recepce hotelu', on: today(-6) });
    addPhoto(claim, claim.items.find((i) => i.id === stuck.item), 'vnitrni', 1).complaint = stuck.id;
    make('zakazka', 5, 24, 'dvě reklamace u dodavatelů. Jedna čeká na vyjádření, u druhé měl nový kus už dorazit.', 71300, [['venkovni', 'Screenová roleta', 'jídelna', 2800, 2300, 2, 'Alfa'], ['vnitrni', 'Horizontální žaluzie', 'recepce', 1200, 1350, 5, 'Climax', 'Bílá, ovládání vlevo.']], (c) => {
      setStep(s, c, 'zamereno', today(-21)); order(c, 19); invoice(c, 8, 2071); arrive(c, 8);
      addPhoto(c, c.items[0], 'venkovni', 1);
      addPhoto(c, null, 'venkovni', 2).complaint = fault(c, 0, 'Látka je u spodní lišty natržená.', [['odeslano']], 7).id;
      fault(c, 1, 'Dvě žaluzie mají zkřivené lamely.', [['odeslano'], ['uznano', { how: 'kus' }]], 7, today(-1));
    });
    make('poptavka', 5, 1, 'nová poptávka zákazníka, který už u vás něco má.', null, [['ostatni', 'Markýza', 'zahrádka', 4000, 2500, 1, 'Alfa']]);
    make('zakazka', 6, 18, 'zboží je na skladě, zbývá domluvit termín montáže.', 27600, [['vnitrni', 'Plisé', 'pracovna', 850, 1400, 4, 'Climax'], ['ostatni', 'Síť proti hmyzu', 'kuchyň', 700, 1200, 2, 'Climax']], (c) => {
      setStep(s, c, 'zamereno', today(-15)); order(c, 13); invoice(c, 1, 2081); arrive(c, 1); addPhoto(c, c.items[0], 'vnitrni');
    });
    make('zakazka', 7, 28, 'všechno hotové, reklamace vyřešená a celé zaplacené. Najdete ji ve Vyřízených.', 33500, [['vnitrni', 'Horizontální žaluzie', 'zasedačka', 1500, 1350, 8, 'Climax']], (c) => {
      mounted(c, 28); pay(c, 2, 33500, 'prevodem');
      Object.assign(fault(c, 0, 'Chyběl jeden ovládací řetízek.', [['odeslano'], ['uznano', { how: 'dobropis' }], ['vyreseno']], 11), { installed: false });
    });
  }

  /** Vrátí seznam ukázkových fotek [id, kategorie, varianta], obrázky k nim kreslí aplikace. */
  function addSamples(s) {
    const pictures = [];
    const addPhoto = (c, it, category, look = 0, kind = '') => {
      const p = { id: `ukazka-${newId(s)}`, item: it?.id ?? 0, at: today(), kind };
      c.photos.push(p);
      pictures.push([p.id, category, look]);
      return p;
    };
    const schedule = plan;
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
        plannedOn: plan === null || done ? '' : today(plan), plannedTime: plan === null || done ? '' : ['08:00', '10:30', '13:00', '15:30'][i % 4],
        pay: section === 'poptavka' ? '' : ['hotove', 'prevodem', 'prevodem', ''][i % 4],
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
      if (i % 4 === 1) { log(s, c, ['Volat předem.', 'Doma až po 15. hodině.', 'Klíče u sousedů.'][i % 3], 'poznamka'); stamp(age); }
      if (viaInquiry && section !== 'servis' && i % 3) { setStep(s, c, 'nabidka', today(-Math.max(0, age - 1))); stamp(Math.max(0, age - 1)); }
      if (viaInquiry) { convert(s, c.id, section); stamp(Math.max(0, age - 1)); }
      if (section !== 'poptavka' && i % 5) c.price = price * count;

      if (section === 'servis') {
        // done: 1 = čeká na díl, 2 = díl dorazil, 3 a víc = vyřešeno
        const ago = Math.max(0, Math.round(age / 2));
        if (done === 1) { needPart(s, c, 'Náhradní motor', supplier(sup) ?? 0); stamp(ago); if (i % 2) for (const p of c.purchases) setOrdered(s, c, p.id, today(-ago)); }
        if (done === 2) { setStep(s, c, 'dorazilo', today(-ago)); stamp(ago); }
        if (done > 2) { setStep(s, c, 'montaz', today(-ago)); stamp(ago); }
        if (done && done < 3 && plan !== null) schedule(s, c, { date: today(plan), time: '10:30' });
        return c;
      }
      Object.keys(STEPS[section]).filter((k) => k !== 'termin' && k !== 'dorazilo').slice(0, done).forEach((step, k) => {
        if (!c.purchases.length && (step === 'objednano' || step === 'fap')) return;
        const ago = Math.max(0, Math.round(age - ((k + 1) * age) / (done + 1)));
        const date = today(-ago);
        if (step === 'fap') c.purchases.forEach((p) => Object.assign(p, { invoiceNo: String(fap + Math.floor(i / 4)), invoiceOn: date }));
        if (step === 'fav') c.invoiceNo = `FAV${date.slice(0, 4)}${pad(i + 1, 4)}`;
        if (step === 'montaz' && STEPS[section].termin) { setStep(s, c, 'termin', date); stamp(ago); }
        setStep(s, c, step, date);
        stamp(ago);
        if (step === 'fap' && (done > 3 || i % 5 !== 2)) { setStep(s, c, 'dorazilo', date); stamp(ago); }
      });
      if (plan !== null && STEPS[section].termin && done === 3) { schedule(s, c, { date: today(plan), time: ['08:00', '10:30', '13:00', '15:30'][i % 4] }, true); stamp(0); }
      return c;
    };
    // Žaluzie a vrata na jedné zakázce, každé od jiného dodavatele.
    const mixed = (age, waiting) => {
      const c = add('zakazka', SAMPLE_GOODS[6], age, 1);
      const it = { id: newId(s), category: 'vnitrni', subtype: '', name: 'Horizontální žaluzie', place: 'kuchyň', width: 1200, height: 1350, qty: 2, note: '', supplier: 0, form: 0, params: {} };
      c.items.push(it);
      if (supplier('Climax')) setSupplier(s, c, it, supplier('Climax'));
      if (!waiting || c.purchases.length < 2) return;
      // Objednáno u obou, faktura zatím přišla jen od jednoho.
      setStep(s, c, 'objednano', today(1 - age));
      setInvoices(s, c, { [c.purchases[0].id]: { invoiceNo: '1040', invoiceOn: today(-1) } });
    };
    const G = SAMPLE_GOODS, H = SAMPLE_HORRMAN, V = SAMPLE_SERVICE;
    /** Plné dny dvou montérů, dnešek a nejbližší pracovní dny: pět zakázek, něco hotové, jedna přes druhou, jedna bez času. */
    const fullDays = () => {
      const [a, b, helper] = crew;
      const next = workday(today());
      const DAYS = [
        [a, today(), [['07:30', 1, 'zamereni', true], ['09:00', 2, 'montaz', true], ['11:30', 1, 'servis'], ['13:00', 2, 'montaz'], ['14:30', 1.5, 'zamereni']]],
        [b, today(), [['08:00', 3, 'montaz', true], ['11:30', 1, 'zamereni'], ['13:00', 1.5, 'servis'], ['15:00', 1, 'zamereni'], ['', 0, 'servis']]],
        [a, next, [['07:30', 2, 'montaz'], ['10:00', 1, 'servis'], ['11:30', 1, 'zamereni'], ['13:00', 2, 'montaz'], ['', 0, 'zamereni']]],
        [b, next, [['08:00', 1, 'servis'], ['09:30', 1, 'zamereni'], ['11:00', 2, 'montaz'], ['12:30', 1, 'servis'], ['15:00', 1, 'zamereni']]],
        [a, workday(next), [['08:00', 1, 'zamereni'], ['09:30', 1.5, 'servis'], ['11:30', 1, 'zamereni'], ['13:00', 2, 'montaz'], ['15:30', 1, 'servis']]],
      ];
      // Co už na ty dny měli, převezme kolega, ať má každý přesně pět zakázek.
      const TIMES = ['12:30', '14:00', '15:30', '17:00'];
      const taken = {};
      for (const c of s.cases.slice(first)) {
        if (planDone(c)) continue;
        for (const v of [{ on: c.plannedOn, set: (x) => Object.assign(c, { users: x.users, plannedTime: x.time }), users: c.users }, ...c.extra.filter((e) => !e.done).map((e) => ({ on: e.on, set: (x) => Object.assign(e, x), users: e.users }))]) {
          if (!DAYS.some(([u, day]) => day === v.on && v.users.includes(u))) continue;
          const k = taken[v.on] = (taken[v.on] ?? 0) + 1;
          v.set({ users: [helper], time: TIMES[k - 1] ?? '' });
        }
      }
      DAYS.forEach(([user, date, list], row) => list.forEach(([time, hours, kind, done], k) => {
        const at = row * 5 + k;
        const c = kind === 'montaz' ? add('zakazka', G[at % 8], 14, 3) : kind === 'servis' ? add('servis', V[at % 6], 3, 0) : add('poptavka', G[(at + 3) % 8], 2, 1);
        if (kind === 'montaz' && !c.steps.dorazilo) setStep(s, c, 'dorazilo', today(-1));
        schedule(s, c, { date, time, hours, users: [user] }, kind === 'montaz');
        if (done) setStep(s, c, DONE_STEP[kind], today());
      }));
    };

    // Nejdřív starší hotové, ať čísla jdou podle času.
    [[82, 7], [76, 7], [71, 7], [64, 7], [58, 7], [51, 7], [47, 7], [41, 5], [36, 4], [31, 5], [27, 3], [24, 3], [21, 3], [18, 2], [15, 2], [12, 2], [9, 1], [7, 1], [4, 0], [2, 0]]
      .forEach(([age, done], i) => add('zakazka', G[i % 8], age, done, done >= 4 ? null : [0, 1, 1, 2, 3, 5, 6, 8, null, null][i === 11 ? 9 : i % 10], i % 3 !== 0));
    [[70, 7], [62, 7], [49, 7], [38, 5], [29, 3], [22, 2], [16, 2], [10, 1], [5, 0], [3, 0]]
      .forEach(([age, done], i) => add('horrman', H[i % 4], age, done, done >= 5 ? null : [0, 2, 4, 7, 9, null][i % 6], i % 2 === 0));
    [[55, 3], [44, 3], [33, 3], [25, 3], [9, 3], [14, 2], [11, 1], [8, 1], [6, 0], [4, 0], [2, 0], [1, 0]]
      .forEach(([age, done], i) => add('servis', V[i % 6], age, done, done || i === 11 ? null : [-1, 0, 1, 3][i % 4], i % 2 === 1));
    [[20, 3], [17, 3], [13, 2], [11, 2], [9, 2], [7, 1], [6, 1], [5, 0], [3, 1], [2, 0], [1, 0], [1, 0], [0, 0], [0, 0]]
      .forEach(([age, done], i) => add('poptavka', i % 5 === 4 ? H[0] : i % 5 === 3 ? V[i % 6] : G[(i * 3) % 8], age, done, done >= 2 || age === 5 ? null : [1, 2, 4, 5][i % 4]));
    mixed(3);
    mixed(6, true);
    const fresh = s.cases.slice(first);
    // Jedna větší zakázka na dva dny a montér na dovolené.
    const big = fresh.find((c) => c.steps.termin && !c.steps.montaz && c.plannedOn > today());
    if (big) planVisit(s, big, 'novy', { date: workday(big.plannedOn), time: '08:00', hours: 4 });
    if (crew.length > 4) s.absences.push({ id: newId(s), user: crew[4], kind: 'dovolena', from: today(5), to: today(9) });
    if (crew.length > 4) s.absences.push({ id: newId(s), user: crew[3], kind: 'nemoc', from: today(), to: today(2) });
    // Od každého hlídání jeden příklad do přehledu.
    const late = fresh.find((c) => c.steps.objednano && !c.steps.fap && c.purchases.length);
    if (late) late.purchases[0].dueOn = today(-2);
    const unpaid = fresh.find((c) => c.steps.fav && !c.steps.zaplaceno);
    if (unpaid) unpaid.invoiceDue = today(-3);
    // Platby: zaplacené zakázky mají částky, jedna ve dvou splátkách, někdo zaplatil jen část nebo dal peníze předem.
    const pays = (c, parts) => { for (const [on, amount, pay, note] of parts) if (amount > 0) c.payments.push({ id: newId(s), on, amount, pay, note: note ?? '' }); syncPaid(c); };
    fresh.filter((c) => c.price && c.steps.zaplaceno).forEach((c, i) => {
      const [on, half] = [c.steps.zaplaceno, Math.round(c.price / 200) * 100];
      pays(c, i % 3 === 1 ? [[c.steps.zamereno || on, half, 'prevodem', 'předem'], [on, c.price - half, 'hotove']] : [[on, c.price, c.pay || 'prevodem']]);
    });
    const part = (c, note) => c && pays(c, [[today(-2), Math.round(c.price / 200) * 100, c.pay || 'hotove', note]]);
    const jobs = fresh.filter((c) => c.price && ['zakazka', 'horrman'].includes(c.section) && !c.steps.zaplaceno && !c.free);
    part(jobs.find((c) => c !== unpaid && c.steps.montaz));
    // Zálohy: zaplacená, čekající na zaplacení a po splatnosti.
    const advance = (c, issued, due, no) => c && setDeposit(s, c, { amount: Math.round(c.price / 200) * 100, no, issuedOn: today(issued), dueOn: today(due) });
    const before = jobs.find((c) => c.steps.objednano && !c.steps.montaz);
    advance(before, -9, 5, 'ZAL20260011');
    part(before, 'záloha');
    const waiting = jobs.filter((c) => c.steps.zamereno && !c.steps.objednano && !c.steps.montaz);
    advance(waiting[0], -3, 11, 'ZAL20260012');
    advance(waiting[1], -18, -4, 'ZAL20260010');
    // Potřeba zálohy zapsaná už u poptávky, a zakázka, kde se má teprve vystavit.
    fresh.filter((c) => c.section === 'poptavka' && !c.cancelled).slice(0, 2).forEach((c, i) => setDeposit(s, c, { percent: i ? null : 50 }));
    if (waiting[2]) setDeposit(s, waiting[2], { percent: 50 });
    // Starší hotová vrata mají roční servis, dvěma se blíží.
    fresh.filter((c) => c.category === 'vrata' && c.steps.dokonceno).forEach((c, i) => Object.assign(c, { serviceEvery: 12, serviceOn: [today(-4), today(12)][i] ?? '' }));
    for (const [section, goods, age, why] of [['poptavka', G[4], 12, 'Vybral jinou firmu'], ['poptavka', G[2], 20, 'Cena: dostal levnější nabídku'], ['poptavka', G[6], 26, 'Cena'], ['poptavka', G[0], 9, 'Termín: chtěl to do týdne'], ['zakazka', G[1], 5, 'Rozmyslel si to'], ['zakazka', G[4], 8, 'Rozmyslel si to']]) {
      const c = add(section, goods, age, section === 'poptavka' ? 3 : age === 8 ? 2 : 1);
      setCancelled(s, c, true, why);
    }
    // Reklamace: od zákazníka i u dodavatele, každá v jiném stavu.
    const ago = (c, days) => { c.events[0].at = `${today(-days)} 09:10`; };
    const finished = fresh.filter((c) => c.section !== 'servis' && c.steps.montaz && !c.cancelled && c.purchases.length && c.items.length);
    const against = (c, days, text, path = [], it = c.items[0]) => {
      const x = complain(s, c, { item: it.id, supplier: sourceOf(s, c, it).supplier || s.suppliers[0].id, text });
      ago(c, days);
      for (const [to, data] of path) { setComplaint(s, c, x.id, to, data); ago(c, Math.max(0, days - 3)); }
      return Object.assign(x, { createdOn: today(-days), sentOn: path.length ? today(-days) : '', decidedOn: x.verdict ? today(3 - days) : '', solvedOn: x.solvedOn ? today(-1) : '' });
    };
    const received = (c, days, text, more = {}) => {
      if (!c) return null;
      const { n, made: [x] } = receiveClaim(s, c.id, { faults: [{ item: c.items[0].id, text, supplier: s.suppliers[0].id }], receivedOn: today(-days), consumer: !firm(c), ...more });
      x.createdOn = today(-days);
      ago(n, days);
      return [n, x];
    };
    const one = received(finished[0], 9, 'Spodní lišta je zkřivená.');
    if (one) { setComplaint(s, one[0], one[1].id, 'odeslano'); one[1].sentOn = today(-8); }
    const two = received(finished[1], 4, 'Lamely se nesklápějí rovnoměrně.');
    if (two) { setComplaint(s, two[0], two[1].id, 'uznano', { how: 'kus', dueOn: today(6) }); Object.assign(two[1], { sentOn: today(-4), decidedOn: today(-1), visit: 'ano', vendorNo: '2026/0318' }); }
    received(finished[5], 33, 'Krycí lišta se uvolnila.', { own: true, consumer: true }); // po lhůtě
    const visit = received(finished[7], 6, 'Při zvedání drhne o vodicí lištu.', { own: true });
    if (visit) plan(s, visit[0], { date: workday(today(1)), time: '16:00', users: crew.slice(2, 3) });
    const fixed = received(finished[6], 14, 'Ovládání šlo ztuha.', { own: true });
    if (fixed) { setStep(s, fixed[0], 'montaz', today(-3)); ago(fixed[0], 3); }
    const [, , exchanged, credit, refused] = finished;
    if (refused) {
      against(exchanged, 12, 'Prasklá krajní lamela.', [['odeslano'], ['uznano', { how: 'kus' }], ['vyreseno']]);
      against(credit, 20, 'Jiný odstín, než byl objednaný.', [['odeslano'], ['uznano', { how: 'dobropis' }], ['vyreseno']]);
      against(refused, 6, 'Odřený lak na boku.', [['odeslano'], ['zamitnuto']]);
    }
    // Poškozené ještě před montáží, reklamace čeká na odeslání.
    const intact = fresh.filter((c) => c.section !== 'servis' && c.steps.dorazilo && !c.steps.montaz && !c.plannedOn && c.items.length);
    const broken = intact.find((c) => c.items.length > 1) ?? intact[0];
    if (broken) {
      against(broken, 0, 'Přišlo s promáčklým obalem a ohnutým profilem.');
      if (broken.items[1]) against(broken, 0, 'Chybí ovládací řetízek.', [], broken.items[1]);
    }
    // Nedokončená montáž čeká na další termín a servis má víc dní.
    const half = add('zakazka', G[2], 16, 3);
    setStep(s, half, 'dorazilo', today(-3));
    schedule(s, half, { date: today(-1), time: '08:00', hours: 4 }, true);
    unfinished(s, half, 0, 'chybí jedna krycí lišta');
    const repair = fresh.find((c) => c.section === 'servis' && !c.steps.montaz && c.plannedOn > today());
    if (repair) planVisit(s, repair, 'novy', { date: workday(repair.plannedOn), time: '13:00' });
    if (crew.length > 2) fullDays();
    addShowcase(s, crew, addPhoto);
    fresh.filter((c) => c.section !== 'servis' && c.items.length).forEach((c, i) => { if (i % 4 === 0) addPhoto(c, c.items[0], c.category, i % 3); });
    // V historii ať je vidět víc lidí: práci na místě dělá montér, zbytek kancelář.
    const office = s.users.find((u) => !u.installer)?.id ?? s.me;
    for (const c of s.cases.slice(first)) for (const e of c.events) e.user = c.users.length && /^(Zaměřeno|Namontováno|Vyřešeno|Čeká na díl|Nedokončeno)/.test(e.text) ? c.users[0] : office;
    return pictures;
  }

  const api = {
    FORMS, TURNS, turn, lacks, goodsComing, comesBack, parseFields, missing, ensurePurchase, setSupplier, itemsOf, unsentWith, complaintPath, visitOf, setVisit, guessVisit, asksVisit, receiveClaim, routeComplaint, addTalk, lastClaimStep, undoClaimStep, firm, LEGAL_DAYS, paid, rest, partPaid, syncPaid, depositState, depositAmount, depositText, depositDue, waitsDeposit, depositPaidOn, setDeposit, setPayment, dropPayment, pending, toOrder, invoiceMany, setInvoices, setOrdered, invoiced, partial, needsPlan, onWay, goodsReady, setArrived, SERVICE, serviceState, waitsPart, needPart, dropPart, toInvoice, REMEDY, COMPLAINT, complaintState, blocks, sourceOf, complain, setComplaint, undoComplaint, needsExchange, createExchange, allComplaints, claimed, audit, history, logShared, toStorno, setStorno, setCancelled, visits, allVisits, overdue, planVisit, workday, unfinished, undoUnfinished, awayOn, awayCrew, createClaim, offerStats, PAYS, AWAY, LOST, town, place, nearby,
    WATCH, MAILS, MAIL_FIELDS, KINDS, DONE_STEP, upgrade, addDays, addMonths, monday, kindOf, planDone, plan, move, clashes, serviceDue, createService,
    invoiceDue, watch, customers, goods, mailText, mail, SECTIONS, CATEGORIES, SUBTYPES, STEPS, UserError, today, d, kc, fold, emptyState, newId, formatNumber, numberOf, nextSeq,
    find, log, saveCase, convert, setStep, setFree, stage, nextStep, syncPurchases, status, CLOSED, closedOn, filters, search, texts, wordsOf, addSamples,
  };
  if (typeof module !== 'undefined') module.exports = api;
  else root.CRM = api;
})(globalThis);

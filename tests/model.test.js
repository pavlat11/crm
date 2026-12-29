// node --test
'use strict';
const test = require('node:test');
const eq = require('node:assert/strict').deepEqual;
const { throws } = require('node:assert/strict');
const M = require('../docs/model.js');

const year = new Date().getFullYear();
const yy = String(year % 100);
const make = (s, section, data = {}, number = '') => M.saveCase(s, 0, section, { customer: 'Testovací Žofie', category: 'vrata', subtype: 'servis', receivedOn: M.today(), ...data }, number);
const buy = (s, supplier, orderedOn = '', invoiceNo = '', invoiceOn = '') => ({ id: M.newId(s), supplier, orderedOn, invoiceNo, invoiceOn, note: '' });
const ids = (s, section, f) => M.search(s, section, f).map((c) => c.id);

test('čísla navazují na papír', () => {
  const s = M.emptyState();
  s.settings.last = { zakazka: 508, horrman: 130, servis: 0 };
  eq(M.numberOf(make(s, 'zakazka')), '509');
  eq(M.numberOf(make(s, 'horrman')), `H${yy}-131`);
  eq(M.numberOf(make(s, 'servis')), `S${yy}-001`);
  eq(M.numberOf(make(s, 'zakazka', { receivedOn: `${year - 1}-05-05` }, '77')), `77/${(year - 1) % 100}`);
  eq(M.numberOf(make(s, 'horrman', {}, `H${yy}-200`)), `H${yy}-200`);
  throws(() => make(s, 'zakazka', {}, '509'), M.UserError);
  throws(() => make(s, 'horrman', {}, 'X1'), M.UserError);
  eq(M.nextSeq(s, 'zakazka', year + 1), 1);
  s.settings.yearly = false;
  eq(M.nextSeq(s, 'zakazka', year + 1), 510);
});

test('převod poptávky zachová údaje', () => {
  const s = M.emptyState();
  const c = make(s, 'poptavka', { users: [2, 3] });
  c.items.push({ category: 'vnitrni', name: 'Plisé', place: '', note: '' });
  c.purchases.push(buy(s, s.suppliers[0].id, '2026-01-05'));
  M.setStep(s, c, 'zamereno', '2026-01-02');
  M.convert(s, c.id, 'servis');
  eq(M.numberOf(c), `S${yy}-001`);
  eq([c.users, c.items.length], [[2, 3], 1]);
  eq(c.steps, { objednano: '2026-01-05' }); // servis zaměření jako krok nemá
  eq(ids(s, 'poptavka', { stav: 'prevedene' }), [c.id]);
  eq(ids(s, 'poptavka', {}), []);
  throws(() => M.convert(s, c.id, 'poptavka'), M.UserError);
});

test('faktura dodavatele se odškrtne, až přijdou všechny', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  c.purchases.push(buy(s, s.suppliers[0].id, '2026-02-01', '8009', '2026-02-10'), buy(s, s.suppliers[1].id, '2026-02-02'));
  M.syncPurchases(s, c);
  eq(M.status(c)[0], 'Faktury 1 ze 2');
  eq(ids(s, 'zakazka', { stav: 'fap' }), [c.id]);
  Object.assign(c.purchases[1], { invoiceNo: '990', invoiceOn: '2026-02-20' });
  M.syncPurchases(s, c);
  eq(c.steps.fap, '2026-02-20');
});

test('nezaplacené a hledání', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  c.items.push({ category: 'vnitrni', name: 'Plisé', place: '', note: '' });
  c.purchases.push(buy(s, s.suppliers[0].id, '', '8009'));
  M.setStep(s, c, 'montaz', M.today());
  eq(M.status(c)[0], 'Namontováno');
  eq(ids(s, '', { stav: 'nezaplaceno' }), [c.id]);
  M.setStep(s, c, 'zaplaceno', M.today());
  eq(ids(s, '', { stav: 'nezaplaceno' }), []);
  eq(ids(s, '', { q: '8009' }), [c.id]);
  eq(ids(s, '', { q: 'zofie PLISE' }), [c.id]);
  eq(ids(s, '', { kat: 'vnitrni', stav: 'vse' }), [c.id]);
  eq(ids(s, '', { kat: 'vrata', typ: 'montaz', stav: 'vse' }), []);
});

test('termín montáže', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  M.setStep(s, c, 'fap', M.today());
  eq(ids(s, 'zakazka', { stav: 'planovat' }), [c.id]);
  M.setStep(s, c, 'termin', M.today(5));
  eq([c.plannedOn, M.status(c)[0]], [M.today(5), `Montáž ${M.d(M.today(5))}`]);
  eq([ids(s, 'zakazka', { stav: 'planovat' }), ids(s, 'zakazka', { stav: 'montaz' })], [[], [c.id]]);
  M.saveCase(s, c.id, 'zakazka', { plannedOn: M.today(9) });
  eq(c.steps.termin, M.today(9));
  M.setStep(s, c, 'montaz', M.today());
  eq(M.status(c)[0], 'Namontováno');
  M.setStep(s, c, 'termin', null);
  eq(c.plannedOn, '');
});

test('hledání prochází všechen text', () => {
  const s = M.emptyState();
  const c = make(s, 'horrman', { phone: '601 000 001', users: [s.users[2].id] });
  make(s, 'zakazka');
  c.items.push({ category: 'vnitrni', subtype: '', name: 'Roleta', place: 'ložnice', width: 900, height: 1400, qty: 1, note: 'vrtat do překladu' });
  M.log(s, c, 'Klíče u souseda', 'poznamka');
  for (const q of ['prekladu', 'LOZNICE', 'klice soused', 'monter b', '601000001', '601 000 001', '900 1400', 'hormann']) eq(ids(s, '', { q }), [c.id]);
  eq(ids(s, '', { q: 'nesmysl' }), []);
  eq(M.search(s, '', { q: '1' })[0].section, 'zakazka'); // přesné číslo první
});

test('ukázková data jdou založit', () => {
  const s = M.emptyState();
  M.addSamples(s);
  const count = s.cases.length;
  eq(count > 60, true);
  for (const k of ['poptavka', 'zakazka', 'horrman', 'servis']) eq(M.search(s, k, {}).length > 5, true);
  for (const stav of ['zamerit', 'objednat', 'fap', 'planovat', 'montaz', 'fakturovat', 'nezaplaceno', 'hotove', 'zrusene']) eq(M.search(s, '', { stav }).length > 0, true);
  eq(['dodani', 'ozvat', 'servis', 'splatnost'].every((k) => M.watch(s).some((w) => w.kind === k)), true);
  for (const kat of Object.keys(M.CATEGORIES)) eq(M.search(s, '', { kat }).length > 3, true);
  for (const c of s.cases) for (const x of [c.receivedOn, ...Object.entries(c.steps).filter(([k]) => k !== 'termin').map(([, v]) => v)]) eq(x <= M.today(), true);
  M.addSamples(s); // podruhé nesmí narazit na obsazená čísla
  eq([s.cases.length, new Set(s.cases.map(M.numberOf)).size], [2 * count, 2 * count]);
  // Ukázka má příklad od každé novinky.
  for (const x of Object.keys(M.COMPLAINT)) eq(M.allComplaints(s).some((y) => M.complaintState(y.x) === x), true, x);
  for (const x of ['novy', 'plan', 'dil', 'vyreseno']) eq(s.cases.some((c) => c.section === 'servis' && M.serviceState(c) === x), true, x);
  eq([s.cases.some((c) => c.claim), s.cases.some((c) => c.again), s.cases.some((c) => c.extra.some((e) => !e.done)), s.cases.some((c) => M.toStorno(c).length), M.offerStats(s).offersWon > 0, s.absences.length], [true, true, true, true, true, 4]);
});

test('ukázka „K vyzkoušení“ předvádí všechny situace', () => {
  const s = M.emptyState();
  const pictures = M.addSamples(s);
  const show = M.search(s, '', { q: 'vyzkoušení' });
  eq([show.length, new Set(pictures.map(([id]) => id)).size === pictures.length, pictures.length > 15], [10, true, true]);
  const jobs = s.cases.filter((c) => c.section === 'zakazka' && !c.cancelled);
  const open = (c) => c.purchases.filter((p) => p.orderedOn).length;
  eq([jobs.some((c) => open(c) && open(c) < c.purchases.length), jobs.some((c) => c.purchases.some((p) => p.arrivedOn) && c.purchases.some((p) => p.orderedOn && !p.arrivedOn))], [true, true]);
  eq(jobs.some((c) => M.partPaid(c) && c.invoiceDue && c.invoiceDue < M.today()), true);
  eq(M.CLOSED && show.some((c) => M.closedOn(c) && M.claimed(s).has(c.id)), true);
  for (const na of Object.keys(M.TURNS)) eq(M.search(s, 'zakazka', { na }).length > 1, true, na);
  eq(s.cases.every((c) => c.phone.startsWith('601 000 ')), true);
});

test('kalendář: přesun a kolize', () => {
  const s = M.emptyState();
  const [, a, b] = s.users.map((u) => u.id);
  const x = make(s, 'zakazka', { users: [a], plannedOn: M.today(1), plannedTime: '08:00' });
  const y = make(s, 'servis', { users: [b], plannedOn: M.today(1), plannedTime: '09:30' });
  x.plannedHours = 2;
  eq(M.clashes(s, x), []);
  M.move(s, y, M.today(1), b, a);
  eq([y.users, M.clashes(s, x).map((c) => c.id)], [[a], [y.id]]);
  M.plan(s, x, { date: M.today(1), hours: 1.5 });
  eq(M.clashes(s, y), []); // končí v 9:30, navazuje
  eq([x.steps, M.kindOf(x)], [{}, 'zamereni']);
  M.setStep(s, x, 'zamereno', M.today(1));
  eq([x.plannedOn, M.kindOf(x)], ['', 'montaz']);
  M.move(s, x, M.today(4), 0, b);
  eq([x.steps.termin, x.plannedOn, x.users], [M.today(4), M.today(4), [a, b]]);
  M.move(s, x, M.today(5), a, b); // b už na zakázce je, nikdo nesmí zmizet
  eq([x.users, x.steps.termin], [[a, b], M.today(5)]);
  M.plan(s, x, { date: '' });
  eq([x.plannedOn, x.steps.termin], ['', undefined]);
});

test('pravidelný servis', () => {
  eq([M.addMonths('2026-08-31', 6), M.addMonths('2026-12-15', 12), M.monday('2026-12-27')], ['2027-02-28', '2027-12-15', '2026-12-21']);
  const s = M.emptyState();
  const c = make(s, 'zakazka', { phone: '601000001' });
  c.items.push({ id: 900, category: 'vrata', subtype: 'montaz', name: 'Vrata', place: '', width: 1, height: 1, qty: 1, note: '' });
  c.serviceEvery = 12;
  eq(M.serviceDue(s, c), '');
  M.setStep(s, c, 'montaz', M.addMonths(M.today(), -12));
  M.setFree(s, c, true);
  eq(M.watch(s).map((w) => w.kind), ['servis']);
  const n = M.createService(s, c.id);
  eq([n.section, n.customer, n.items[0].name, n.serviceEvery], ['servis', c.customer, 'Vrata', 12]);
  eq([M.serviceDue(s, c), M.watch(s)], ['', []]);
  throws(() => M.createService(s, c.id), M.UserError);
  M.setStep(s, n, 'montaz', M.today());
  eq(M.serviceDue(s, n), M.addMonths(M.today(), 12));
  n.cancelled = true; // zrušený servis se připomene znovu
  eq(M.watch(s).map((w) => w.c.id), [c.id]);
});

test('hlídání zapomenutého', () => {
  const s = M.emptyState();
  const kinds = () => M.watch(s).map((w) => w.kind);
  const p = make(s, 'poptavka', { receivedOn: M.today(-2) });
  eq(kinds(), []);
  p.receivedOn = M.today(-3);
  eq(kinds(), ['ozvat']);
  p.snooze.ozvat = M.today(7);
  eq(kinds(), []);
  M.setStep(s, p, 'nabidka', M.today(-14));
  eq(kinds(), ['nabidka']);
  M.convert(s, p.id, 'zakazka');
  p.purchases.push(buy(s, s.suppliers[0].id, M.today(-10)));
  eq(kinds(), []);
  p.purchases[0].dueOn = M.today(-1);
  eq(kinds(), ['dodani']);
  M.setArrived(s, p, p.purchases[0].id, M.today());
  eq(kinds(), []);
  M.setStep(s, p, 'fav', M.today(-15));
  eq(kinds(), ['splatnost']);
  p.invoiceDue = M.today();
  eq(kinds(), []);
});

test('zákazníci a e-mail', () => {
  const s = M.emptyState();
  const a = make(s, 'zakazka', { phone: '601 000 001', address: 'Vzorová 1, Tábor', receivedOn: M.today(-5) });
  make(s, 'servis', { phone: '+420601000001', email: 'a@example.com' });
  make(s, 'poptavka');
  make(s, 'poptavka', { customer: 'Jiný' });
  const list = M.customers(s);
  eq(list.map((x) => x.cases.length), [3, 1]);
  eq([list[0].email, list[0].address], ['a@example.com', 'Vzorová 1, Tábor']);
  M.setStep(s, a, 'zamereno', M.today(-1));
  M.plan(s, a, { date: M.today(2), time: '09:00' });
  const m = M.mail(s, a, 'termin');
  eq([m.subject, m.body.includes(' v 09:00.'), m.body.includes('Přijede'), /[{}]/.test(m.body)], [`Termín montáže ${M.d(M.today(2))}`, true, false, false]);
  s.settings.mails.termin = { subject: 'Přijedeme {cas}', body: 'Text' };
  eq(M.mail(s, a, 'termin'), { subject: 'Přijedeme 09:00', body: 'Text' });
  eq(M.mail(s, a, 'fav').subject, 'Faktura');
});

test('starší uložená data se doplní', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  for (const k of ['plannedHours', 'serviceEvery', 'serviceOn', 'serviceNext', 'snooze', 'invoiceDue']) delete c[k];
  s.settings = { last: s.settings.last, lastYear: year, yearly: true };
  M.upgrade(s);
  eq([M.watch(s), M.serviceDue(s, c), M.clashes(s, c)], [[], '', []]);
});

const item = (s, data) => ({ id: M.newId(s), category: 'vrata', subtype: '', name: 'Vrata', place: '', width: 2500, height: 2125, qty: 1, note: '', supplier: 0, form: 0, params: {}, ...data });

test('dva dodavatelé na jedné zakázce', () => {
  const s = M.emptyState();
  const [x, y] = s.suppliers.map((v) => v.id);
  const c = make(s, 'zakazka');
  c.items.push(item(s), item(s, { name: 'Plisé', width: 900, height: 1400, qty: 2, place: 'kuchyň', params: { Barva: 'bílá' } }));
  M.setSupplier(s, c, c.items[0], x);
  M.setSupplier(s, c, c.items[1], y);
  eq(c.purchases.map((p) => p.supplier), [x, y]);
  const m = M.mail(s, c, 'objednavka', c.purchases[1]);
  eq([m.body.includes('1. Plisé, 900 × 1400 mm (š × v), 2 ks\n   Barva: bílá\n   Umístění: kuchyň'), m.body.includes('Vrata'), m.body.includes(c.customer)], [true, false, false]);
  eq([ids(s, '', { stav: 'zamerit' }), ids(s, '', { stav: 'objednat' })], [[c.id], []]);
  M.setStep(s, c, 'zamereno', M.today());
  c.purchases[0].orderedOn = M.today();
  M.syncPurchases(s, c);
  eq([c.steps.objednano, ids(s, '', { stav: 'objednat' })], [undefined, [c.id]]);
  M.setSupplier(s, c, c.items[1], x); // prázdná objednávka u y zmizí
  eq(c.purchases.map((p) => p.supplier), [x]);
  M.setSupplier(s, c, c.items[0], y);
  M.setSupplier(s, c, c.items[1], y); // objednaná u x zůstává
  eq(c.purchases.map((p) => p.supplier), [x, y]);
});

test('jedna faktura k více zakázkám', () => {
  const s = M.emptyState();
  const [x, y] = s.suppliers.map((v) => v.id);
  const [a, b] = [make(s, 'zakazka'), make(s, 'servis')];
  a.purchases.push(buy(s, x, M.today(-9)), buy(s, y, M.today(-9)));
  b.purchases.push(buy(s, x, M.today(-9)));
  eq(M.invoiceMany(s, x, '8009', M.today(), [a.purchases[0].id, a.purchases[1].id, b.purchases[0].id], true), 2);
  eq([a.purchases.map((p) => p.invoiceNo), a.steps.fap, b.purchases[0].invoiceNo, b.purchases[0].arrivedOn], [['8009', ''], undefined, '8009', M.today()]);
  throws(() => M.invoiceMany(s, x, '', M.today(), [b.purchases[0].id]), M.UserError);
  throws(() => M.invoiceMany(s, x, '1', M.today(), []), M.UserError);
});

test('zakázky poblíž a povinné údaje zaměření', () => {
  const s = M.emptyState();
  const c = make(s, 'servis', { address: 'Vzorová 1, Tábor, 390 01' });
  const same = make(s, 'servis', { address: 'Jiná 2, 390 02 TÁBOR' });
  const around = make(s, 'servis', { address: 'Hlavní 3, Vzorov, 39001' });
  make(s, 'servis', { address: 'Vzorová 1, Písek, 397 01' });
  make(s, 'servis', { address: '' });
  make(s, 'servis', { address: 'Vzorová 1, Tábor', plannedOn: M.today(-3) });
  eq(M.nearby(s, c).map((x) => [x.c.id, x.same]), [[same.id, true], [around.id, false]]);
  eq(M.parseFields('Barva *\nOvládání *: vlevo | vpravo\n\nHloubka (mm)').map((x) => [x.label, x.required, x.number, x.options.length]), [['Barva', true, false, 0], ['Ovládání', true, false, 2], ['Hloubka (mm)', false, true, 0]]);
  const it = item(s, { form: 1, height: null, params: { 'Barva lamel': 'bílá', Ovládání: 'vlevo' } });
  eq(M.missing(s, it), ['výška', 'uchycení']);
  eq(M.missing(s, item(s)), ['typ výrobku']);
});

test('pět zakázek za den není kolize', () => {
  const s = M.emptyState();
  const day = ['08:00', '09:00', '10:30', '12:30', '14:00'].map((plannedTime) => make(s, 'zakazka', { users: [2], plannedOn: M.today(1), plannedTime }));
  eq(day.flatMap((c) => M.clashes(s, c)), []);
  day[0].plannedHours = 1.5;
  eq(M.clashes(s, day[0]).map((c) => c.id), [day[1].id]);
});

test('zakázka se uzavře po montáži a zaplacení', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  M.setStep(s, c, 'zaplaceno', M.today(-5)); // platba předem ji neuzavře
  eq([M.status(c)[0], M.nextStep(c), M.stage(c)], ['Zaplaceno předem', 'zamereno', '']);
  M.setStep(s, c, 'objednano', M.today(-4));
  eq([M.status(c)[0], M.nextStep(c)], ['Objednáno, zaplaceno', 'fap']);
  M.setStep(s, c, 'montaz', M.today(-1));
  eq([M.status(c)[0], M.nextStep(c), c.steps.dokonceno], ['Vyřízeno', '', M.today(-1)]);
  M.setStep(s, c, 'zaplaceno', null);
  eq([M.status(c)[0], M.nextStep(c), ids(s, '', { stav: 'hotove' })], ['Namontováno', 'fav', []]);
  const w = make(s, 'servis');
  M.setFree(s, w, true);
  M.setStep(s, w, 'montaz', M.today());
  eq([M.status(w)[0], ids(s, 'servis', { stav: 'aktivni' })], ['Vyřešeno', []]);
  M.setFree(s, w, false);
  eq([M.status(w)[0], M.nextStep(w), Boolean(w.steps.dokonceno)], ['Vyřešeno', '', true]);
});

test('starší záznamy s krokem Dokončeno', () => {
  const s = M.emptyState();
  const [a, b] = [make(s, 'servis'), make(s, 'zakazka')];
  delete a.free;
  delete s.serviceSimple;
  a.steps = { dokonceno: '2026-05-01', zaplaceno: '2026-05-03' };
  b.steps = { dokonceno: '2026-05-01' };
  M.upgrade(M.upgrade(s));
  eq([a.steps, b.steps], [{ dokonceno: '2026-05-01', montaz: '2026-05-01' }, { montaz: '2026-05-01' }]);
});

test('každý dodavatel v zakázce má svoji fakturu', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  const [a, b] = s.suppliers;
  c.purchases = [];
  M.ensurePurchase(s, c, a.id);
  M.ensurePurchase(s, c, b.id);
  const [pa, pb] = c.purchases;
  M.setStep(s, c, 'objednano', '2026-04-20');
  M.setInvoices(s, c, { [pa.id]: { invoiceNo: '11', invoiceOn: '2026-05-01' }, [pb.id]: null });
  eq([pa.invoiceNo, c.steps.fap, M.partial(c, 'fap'), M.status(c)], ['11', undefined, '1 ze 2', ['Faktury 1 ze 2', 'part']]);
  eq([M.nextStep(c), ids(s, '', { stav: 'fap' })], ['fap', [c.id]]);
  M.setInvoices(s, c, { [pb.id]: { invoiceNo: '', invoiceOn: '2026-05-04' } }); // číslo se může doplnit později
  eq([c.steps.fap, M.partial(c, 'fap'), M.status(c)[1]], ['2026-05-04', '', 'run']);
  M.setInvoices(s, c, { [pa.id]: null });
  eq([pa.invoiceOn, c.steps.fap, M.partial(c, 'fap')], ['', undefined, '1 ze 2']);
});

test('částečně objednaná zakázka', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  c.purchases = [];
  M.ensurePurchase(s, c, s.suppliers[0].id);
  M.setStep(s, c, 'objednano', '2026-04-20');
  M.ensurePurchase(s, c, s.suppliers[1].id);
  eq([c.steps.objednano, M.nextStep(c), M.status(c)], [undefined, 'zamereno', ['Objednáno 1 ze 2', 'part']]);
  M.setStep(s, c, 'objednano', '2026-04-22');
  eq([M.partial(c, 'objednano'), c.purchases.map((p) => p.orderedOn)], ['', ['2026-04-20', '2026-04-22']]);
});

test('dřív odškrtnuté faktury bez čísla zůstanou hotové', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  c.purchases = [];
  M.ensurePurchase(s, c, s.suppliers[0].id);
  c.steps = { objednano: '2026-05-01', fap: '2026-05-02' };
  delete s.invoicesLinked;
  M.upgrade(s);
  M.syncPurchases(s, c);
  eq([c.steps.fap, c.purchases[0].invoiceOn], ['2026-05-02', '2026-05-02']);
});

test('objednání u dodavatele jde zrušit', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  c.purchases = [];
  M.ensurePurchase(s, c, s.suppliers[0].id);
  M.ensurePurchase(s, c, s.suppliers[1].id);
  const [a, b] = c.purchases;
  M.setOrdered(s, c, a.id, '2026-05-01');
  eq([c.steps.objednano, M.partial(c, 'objednano')], [undefined, '1 ze 2']);
  M.setOrdered(s, c, b.id, '2026-05-02');
  eq(c.steps.objednano, '2026-05-02');
  M.setInvoices(s, c, { [a.id]: { invoiceNo: '7', invoiceOn: '2026-05-03' } });
  M.setOrdered(s, c, a.id, ''); // jde i u toho, komu už přišla faktura
  eq([c.steps.objednano, M.pending(a), a.invoiceNo], [undefined, true, '7']);
  M.setOrdered(s, c, b.id, '');
  eq([c.steps.objednano, M.partial(c, 'objednano')], [undefined, '']);
});

test('vyřízené jsou bokem', () => {
  const s = M.emptyState();
  const [a, b, c] = [make(s, 'zakazka'), make(s, 'zakazka'), make(s, 'zakazka')];
  M.setStep(s, a, 'montaz', '2026-05-01');
  M.setStep(s, a, 'zaplaceno', '2026-05-03');
  b.cancelled = true;
  eq(ids(s, 'zakazka', {}), [c.id]);
  eq(ids(s, 'zakazka', { q: a.customer.split(' ')[0] }), [c.id]); // ani při hledání v seznamu
  eq(ids(s, '', { q: a.customer.split(' ')[0] }).length, 3); // hledání ve všem je najde
  eq(ids(s, '', { stav: 'vyrizene' }).sort(), [a.id, b.id].sort());
  eq([M.closedOn(a), M.closedOn(c), Object.keys(M.filters('zakazka')).includes('hotove')], ['2026-05-03', '', false]);
  M.setStep(s, a, 'zaplaceno', null);
  eq(ids(s, 'zakazka', {}).sort(), [a.id, c.id].sort());
});

test('termíny: druh práce drží, dokud se nesplní', () => {
  const s = M.emptyState();
  // Kontaktovaná poptávka převedená na zakázku se pořád jede zaměřit.
  const p = make(s, 'poptavka');
  M.setStep(s, p, 'kontakt', M.today(-3));
  M.convert(s, p.id, 'zakazka');
  eq([M.kindOf(p), M.needsPlan(p)], ['zamereni', true]);
  M.plan(s, p, { date: M.today(3), time: '09:00' });
  eq([M.kindOf(p), p.steps.termin], ['zamereni', undefined]);
  // Zaměřeno dřív: termín se uvolní a po vrácení kroku je zpátky.
  M.setStep(s, p, 'zamereno', M.today());
  eq([p.plannedOn, M.kindOf(p), M.visits(p).map((v) => [v.plannedOn, M.planDone(v)])], ['', 'montaz', [[M.today(), true]]]);
  M.setStep(s, p, 'zamereno', null);
  eq([p.plannedOn, p.plannedTime, M.kindOf(p), M.visits(p).length], [M.today(3), '09:00', 'zamereni', 1]);
  // Montáž zadaná v údajích odškrtne termín montáže.
  M.setStep(s, p, 'zamereno', M.today());
  M.saveCase(s, p.id, 'zakazka', { ...p, plannedOn: M.today(6) });
  eq([p.steps.termin, M.kindOf(p)], [M.today(6), 'montaz']);
});

test('zboží po dodavatelích a zrušení objednávek', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  c.purchases.push(buy(s, s.suppliers[0].id, M.today(-2)), buy(s, s.suppliers[1].id, M.today(-2)));
  M.setStep(s, c, 'zamereno', M.today(-3));
  M.syncPurchases(s, c);
  M.setInvoices(s, c, Object.fromEntries(c.purchases.map((p) => [p.id, { invoiceNo: '', invoiceOn: M.today() }])));
  eq([M.needsPlan(c), M.onWay(s, c).length], [false, 2]); // faktura přišla, zboží ne
  M.setArrived(s, c, c.purchases[0].id, M.today());
  eq([Boolean(M.partial(c, 'dorazilo')), M.needsPlan(c)], [true, false]);
  M.setArrived(s, c, c.purchases[1].id, M.today());
  eq([c.steps.dorazilo, M.needsPlan(c)], [M.today(), true]);
  M.setArrived(s, c, c.purchases[1].id, '');
  eq(M.needsPlan(c), false);
  M.plan(s, c, { date: M.today(2) }, true);
  eq(M.watch(s).map((w) => w.kind), ['bezzbozi']);
  M.setCancelled(s, c, true, 'Cena: moc drahé');
  eq([M.toStorno(c).length, M.watch(s).map((w) => w.kind)], [1, ['storno']]);
  M.setStorno(s, c, c.purchases[1].id, M.today());
  eq(M.watch(s), []);
  M.setCancelled(s, c, false);
  eq([c.purchases[1].orderedOn, c.cancelReason, c.steps.objednano], ['', '', undefined]);
});

test('víc návštěv a nedokončená práce', () => {
  const s = M.emptyState();
  const [, a, b] = s.users.map((u) => u.id);
  const c = make(s, 'zakazka');
  M.setStep(s, c, 'zamereno', M.today(-9));
  M.plan(s, c, { date: M.today(), time: '08:00', users: [a], days: 3 }, true);
  eq([c.steps.termin, M.visits(c).length, M.visits(c).some((v) => [0, 6].includes(new Date(`${v.plannedOn}T12:00`).getDay()) && v.visit)], [M.today(), 3, false]);
  const second = M.visits(c)[1];
  const id = M.unfinished(s, c, 0, 'chybí lišta');
  eq([c.plannedOn, c.steps.termin, c.again, M.visits(c).length], [second.plannedOn, second.plannedOn, null, 3]);
  M.undoUnfinished(s, c, id);
  eq([c.plannedOn, M.visits(c).length, M.visits(c).filter((v) => v.unfinished).length], [M.today(), 3, 0]);
  M.planVisit(s, c, c.extra[0].id, { date: '' });
  M.planVisit(s, c, c.extra[0].id, { date: '' });
  eq(M.visits(c).length, 1);
  M.unfinished(s, c, 0, '');
  eq([c.plannedOn, M.needsPlan(c), M.status(c)[0], M.watch(s).map((w) => w.kind)], ['', true, 'Přijet znovu', ['termin']]);
  M.plan(s, c, { date: M.today(4), time: '10:00', users: [a] }, true);
  eq([c.again, M.needsPlan(c)], [null, false]);
  // Kolize se hlídá i s dalšími dny a stejná zakázka nekoliduje sama se sebou.
  const x = make(s, 'servis', { users: [b], plannedOn: M.today(1), plannedTime: '08:00' });
  M.planVisit(s, x, 'novy', { date: M.today(4), time: '10:30', users: [a] });
  eq(M.clashes(s, c).map((y) => y.id), [x.id]);
  M.move(s, x, M.today(5), a, b, x.extra[0].id);
  eq([M.clashes(s, c), x.extra[0].on, x.extra[0].users], [[], M.today(5), [b]]);
  M.setStep(s, c, 'montaz', M.today(4));
  eq(M.visits(c).every(M.planDone), true);
});

test('volno, reklamace a výsledky poptávek', () => {
  const s = M.emptyState();
  const a = s.users[1].id;
  s.absences.push({ id: 900, user: a, kind: 'nemoc', from: M.today(1), to: M.today(2) });
  const c = make(s, 'zakazka', { users: [a], plannedOn: M.today(2), pay: 'hotove' });
  eq(M.awayCrew(s, c).map(([u]) => u.id), [a]);
  M.plan(s, c, { date: M.today(3) });
  eq(M.awayCrew(s, c), []);
  eq([M.search(s, '', { platba: 'hotove' }).length, M.search(s, '', { platba: 'prevodem' }).length], [1, 0]);
  c.items.push({ id: 901, category: 'vrata', subtype: 'montaz', name: 'Vrata', place: '', width: 1, height: 1, qty: 1, note: '', supplier: 0 });
  M.setStep(s, c, 'montaz', M.today());
  const r = M.createClaim(s, c.id, 'Nejde zavřít', true);
  eq([r.section, r.origin, r.claim, r.free, r.items[0].name, r.items[0].id !== 901, r.description.includes('Nejde zavřít')], ['servis', c.id, true, true, 'Vrata', true, true]);
  M.setStep(s, r, 'montaz', M.today());
  eq(Boolean(r.steps.dokonceno), true); // záruční oprava se neplatí, uzavře se sama
  const p = make(s, 'poptavka');
  M.setStep(s, p, 'nabidka', M.today());
  eq(M.offerStats(s).offers, 0);
  M.setCancelled(s, p, true, 'Cena: o 5 000 víc');
  const stats = M.offerStats(s);
  eq([stats.offers, stats.offersWon, stats.lost, stats.reasons], [1, 0, 1, [['Cena', 1]]]);
});

test('starší data: termíny a zboží', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  M.setStep(s, c, 'zamereno', M.today(-5));
  Object.assign(c, { plannedOn: M.today(3) });
  const done = make(s, 'zakazka');
  done.purchases.push(buy(s, s.suppliers[0].id, M.today(-9)));
  Object.assign(done.steps, { objednano: M.today(-9), montaz: M.today(-1) });
  for (const x of [c, done]) for (const k of ['plannedKind', 'extra', 'again', 'pay', 'cancelReason', 'cancelledOn', 'origin', 'claim']) delete x[k];
  delete s.visitsLinked;
  delete s.absences;
  M.upgrade(s);
  eq([c.steps.termin, M.kindOf(c), done.purchases[0].arrivedOn, done.steps.dorazilo, s.absences], [M.today(3), 'montaz', M.today(-1), M.today(-1), []]);
});

test('servis: nový, naplánováno, čeká na díl, vyřešeno', () => {
  const s = M.emptyState();
  const c = make(s, 'servis');
  const now = () => [M.serviceState(c), M.needsPlan(c)];
  eq([now(), M.status(c)[0], M.nextStep(c)], [['novy', true], 'Nový', 'montaz']);
  M.plan(s, c, { date: M.today(), time: '08:00' });
  eq([now(), M.status(c)[1]], [['plan', false], 'plan']);
  M.needPart(s, c, 'Motor', s.suppliers[0].id);
  eq([now(), M.toOrder(c), M.visits(c).map((v) => v.unfinished), c.items[0].name], [['dil', false], true, [true], 'Motor']);
  M.setOrdered(s, c, c.purchases[0].id, M.today());
  eq([now(), M.toOrder(c), ids(s, 'servis', { stav: 'dil' })], [['dil', false], false, [c.id]]);
  M.setArrived(s, c, c.purchases[0].id, M.today());
  eq([now(), M.status(c)[0]], [['znovu', true], 'Díl dorazil']);
  M.setArrived(s, c, c.purchases[0].id, '');
  eq(now()[0], 'dil');
  M.setArrived(s, c, c.purchases[0].id, M.today());
  M.needPart(s, c, 'Pružina', s.suppliers[0].id); // druhý díl od stejného dodavatele
  eq([now()[0], c.purchases.length, M.toOrder(c), c.purchases.map((p) => M.itemsOf(c, p).map((i) => i.name))], ['dil', 2, true, [['Motor'], ['Pružina']]]);
  M.dropPart(s, c);
  eq([now()[0], c.purchases.length, c.items.map((i) => i.name)], ['znovu', 1, ['Motor']]);
  M.setStep(s, c, 'montaz', M.today());
  eq([now()[0], ids(s, 'servis', {}), ids(s, '', { stav: 'hotove' }), M.watch(s)], ['vyreseno', [], [c.id], []]);
  c.pay = 'prevodem';
  eq([M.watch(s).map((w) => w.kind), ids(s, '', { stav: 'fakturovat' })], [['fakturovat'], [c.id]]);
  M.setStep(s, c, 'fav', M.today(-60));
  eq(M.watch(s), []); // placení se u servisu nehlídá
  M.setStep(s, c, 'montaz', null);
  eq([now()[0], c.steps.dokonceno], ['znovu', undefined]);
});

test('starší servisy přejdou na nové stavy', () => {
  const s = M.emptyState();
  const [a, b, c, e] = [1, 2, 3, 4].map(() => make(s, 'servis'));
  a.steps = { zamereno: M.today(-5) };
  b.steps = { zamereno: M.today(-5) };
  b.purchases.push({ ...buy(s, s.suppliers[0].id, ''), orderedOn: '' });
  c.steps = { zamereno: M.today(-9), montaz: M.today(-4) };
  e.steps = { zamereno: M.today(-9), montaz: M.today(-4), fav: M.today(-3), zaplaceno: M.today(-2), dokonceno: M.today(-2) };
  delete s.serviceSimple;
  M.upgrade(M.upgrade(s));
  eq([a, b, c, e].map(M.serviceState), ['novy', 'dil', 'vyreseno', 'vyreseno']);
  eq([a.steps, c.steps.dokonceno, M.toInvoice(c), M.toInvoice(e)], [{}, M.today(-4), true, false]);
});

test('reklamace u dodavatele', () => {
  const s = M.emptyState();
  const sup = s.suppliers[0].id;
  const c = make(s, 'zakazka');
  M.setStep(s, c, 'zamereno', M.today(-9));
  c.items.push({ id: 900, category: 'vnitrni', subtype: '', name: 'Plisé', place: 'kuchyň', width: 900, height: 1400, qty: 1, note: '', supplier: sup, form: 0, params: {} });
  c.purchases.push({ ...buy(s, sup, M.today(-8)), arrivedOn: M.today(-1), invoiceNo: '8009', invoiceOn: M.today(-1) });
  M.syncPurchases(s, c);
  eq(M.needsPlan(c), true);
  // Poškozené před montáží: na výměnu se čeká.
  throws(() => M.complain(s, c, { item: 900, supplier: sup, text: '' }), M.UserError);
  const x = M.complain(s, c, { item: 900, supplier: sup, text: 'Zlomená lišta' });
  eq([x.name, x.invoice, M.complaintState(x), M.needsPlan(c), M.onWay(s, c), ids(s, '', { stav: 'zbozi' })], ['Plisé', '8009', 'neodeslano', false, ['Plisé (reklamace)'], [c.id]]);
  const m = M.mail(s, c, 'reklamace', null, [x]);
  eq([m.body.includes('Zlomená lišta'), m.body.includes('8009'), m.body.includes('900'), /[{}]/.test(m.body)], [true, true, true, false]);
  // Víc kusů od jednoho dodavatele jde jedním e-mailem, závada je u každého zvlášť.
  c.items.push({ ...c.items[0], id: 901, place: 'ložnice' });
  const z = M.complain(s, c, { item: 901, supplier: sup, text: 'Chybí řetízek' });
  eq(M.unsentWith(c, x), [x, z]);
  const both = M.mail(s, c, 'reklamace', null, M.unsentWith(c, x)).body;
  eq([both.includes('   Závada: Zlomená lišta\n2. Plisé'), both.includes('   Závada: Chybí řetízek'), both.includes('\nZávada:'), both.split('8009').length], [true, true, false, 2]);
  M.setComplaint(s, c, z.id, 'zamitnuto');
  eq([M.complaintState(x), M.unsentWith(c, x)], ['neodeslano', [x]]);
  c.complaints.pop();
  c.items.pop();
  eq(M.watch(s).map((w) => w.kind), ['reklamace']);
  M.setComplaint(s, c, x.id, 'odeslano');
  eq(M.watch(s), []);
  x.sentOn = M.today(-7);
  eq(M.watch(s).map((w) => w.kind), ['reklamace']);
  M.setComplaint(s, c, x.id, 'zamitnuto');
  eq([M.complaintState(x), M.needsPlan(c)], ['zamitnuto', true]);
  M.undoComplaint(s, c, x.id);
  M.setComplaint(s, c, x.id, 'uznano', { how: 'kus', dueOn: M.today(3) });
  eq([M.complaintState(x), x.how, M.needsPlan(c)], ['uznano', 'kus', false]);
  M.setComplaint(s, c, x.id, 'vyreseno');
  eq([M.complaintState(x), M.needsPlan(c), M.needsExchange(c, x)], ['vyreseno', true, false]);
  // O výměně rozhoduje člověk. Bez odpovědi se u nenamontované zakázky nic neplánuje, jen nabídne.
  const at = () => { const p = M.complaintPath(s, c, x); return [p.act, p.over, p.offer, p.steps.some((y) => y[3] === 'zakaznik')]; };
  eq([at(), M.guessVisit(c), M.asksVisit(c, x)], [['', true, true, true], 'ne', true]);
  M.setVisit(s, c, x, 'ano');
  eq([at(), M.guessVisit(c, x), M.asksVisit(c, x)], [['vymena', false, false, true], 'ano', false]);
  const extra = M.createExchange(s, c.id, x.id);
  eq([at()[0], extra.deleted], ['termin', false]);
  M.setVisit(s, c, x, 'ne');
  eq([at(), extra.deleted, x.exchange], [['', true, false, false], true, 0]);
  s.cases.pop();
  // Kus přišel ještě před montáží, výměna u zákazníka potom není potřeba.
  M.setStep(s, c, 'montaz', M.today());
  eq([M.needsExchange(c, x), M.complaintPath(s, c, x).over], [false, true]);
  x.visit = '';
  // Když dorazí až po montáži, plánuje se výměna a reklamace je do ní otevřená.
  M.undoComplaint(s, c, x.id);
  const names = () => M.complaintPath(s, c, x).steps.map((y) => `${y[0]}:${y[2]}`).join(' ');
  eq([names(), M.complaintPath(s, c, x).wait], ['Odesláno:on Uznáno:on Nový kus dorazil:next Výměna u zákazníka: Vyřešeno:', 'Čeká na nový kus']);
  M.setComplaint(s, c, x.id, 'vyreseno');
  eq([names(), M.needsExchange(c, x)], ['Odesláno:on Uznáno:on Nový kus dorazil:on Výměna u zákazníka:next Vyřešeno:', true]);
  const n = M.createExchange(s, c.id, x.id);
  eq([n.section, n.claim, n.origin, M.needsExchange(c, x), M.complaintPath(s, c, x).over], ['servis', true, c.id, false, false]);
  n.steps.montaz = M.today();
  eq(M.complaintPath(s, c, x).over, true);
  delete n.steps.montaz;
  // Reklamace od zákazníka zná dodavatele a fakturu z původní zakázky a čeká na kus.
  eq(M.sourceOf(s, n, n.items[0]), { supplier: sup, invoice: '8009' });
  const y = M.complain(s, n, { item: n.items[0].id, supplier: sup, text: 'Znovu' });
  eq([y.invoice, M.serviceState(n)], ['8009', 'dil']);
  M.setComplaint(s, n, y.id, 'uznano', { how: 'dobropis' });
  eq(M.serviceState(n), 'novy');
  for (let i = 0; i < 3; i++) M.undoComplaint(s, n, y.id);
  eq(n.complaints, []);
});

test('jedna reklamace od zákazníka přes dodavatele až po výměnu', () => {
  const s = M.emptyState();
  const [sup, other] = s.suppliers.map((x) => x.id);
  const c = make(s, 'zakazka', { customer: 'Jana Nováková' });
  c.items.push({ id: 900, category: 'vnitrni', subtype: '', name: 'Plisé', place: '', width: 900, height: 1400, qty: 1, note: '', supplier: sup, form: 0, params: {} });
  c.purchases.push({ ...buy(s, sup, M.today(-40)), arrivedOn: M.today(-30), invoiceNo: '8009', invoiceOn: M.today(-30) });
  M.setStep(s, c, 'montaz', M.today(-28));
  const { n, made: [x] } = M.receiveClaim(s, c.id, { faults: [{ item: 900, text: 'Trhá se' }], receivedOn: M.today(-10) });
  const at = () => { const p = M.complaintPath(s, n, x); return [p.who, p.act, p.over]; };
  const names = () => M.complaintPath(s, n, x).steps.map((y) => y[0]);
  eq([x.supplier, x.invoice, x.deadline, M.allComplaints(s).length, M.allComplaints(s)[0].o === c], [sup, '8009', M.today(20), 1, true]);
  eq(names(), ['Přijato', 'Odesláno', 'Vyjádření', 'Nový kus dorazil', 'Výměna u zákazníka', 'Vyřešeno']);
  eq([at(), M.complaintPath(s, n, x).left, M.turn(n).who, [...M.claimed(s)].sort()], [['my', 'odeslat', false], 20, 'my', [c.id, n.id].sort()]);
  M.setComplaint(s, n, x.id, 'odeslano');
  eq(at(), ['dodavatel', 'vyjadreni', false]);
  M.setComplaint(s, n, x.id, 'uznano', { how: 'kus' });
  M.setComplaint(s, n, x.id, 'vyreseno');
  eq(at(), ['my', 'termin', false]);
  M.plan(s, n, { date: M.today(1) });
  eq([at(), M.lastClaimStep(s, n, x)], [['plan', 'hotovo', false], `termín ${M.d(M.today(1))}`]);
  M.setStep(s, n, 'montaz', M.today());
  eq([at(), M.complaintPath(s, n, x).left, M.claimed(s).size], [['', '', true], null, 0]);
  // Každý krok jde vrátit, až zbude jen smazání. S poslední závadou jde do koše i její servis.
  const back = [];
  while (M.lastClaimStep(s, n, x)) { M.undoClaimStep(s, n, x); back.push(at()[1]); }
  eq(back, ['hotovo', 'termin', 'kus', 'vyjadreni', 'odeslat']);
  // Závada, kterou opravíme sami, nemá kroky u dodavatele.
  M.routeComplaint(s, n, x, 0);
  eq([names(), at(), M.watch(s).filter((w) => w.kind === 'reklamace')], [['Přijato', 'Oprava u zákazníka', 'Vyřešeno'], ['my', 'termin', false], []]);
  M.routeComplaint(s, n, x, other);
  eq([x.supplier, x.invoice, at()[1]], [other, '', 'odeslat']);
  // Lhůta: včas upozorní a po ní je pozdě.
  x.deadline = M.today(5);
  eq([M.watch(s).some((w) => w.kind === 'lhuta' && w.claim === x.id), M.complaintPath(s, n, x).left], [true, 5]);
  x.deadline = M.today(-1);
  eq(M.complaintPath(s, n, x).late, true);
  M.addTalk(s, n, x, { text: 'Pošlou nový', person: 'pan Vzorek' });
  x.vendorNo = 'RK-77';
  x.title = 'Reklamace balkon';
  eq([M.mail(s, n, 'reklamace', null, [x]).body.includes('Reklamace balkon'), M.mail(s, n, 'reklamace', null, [x]).subject.includes('balkon')], [false, false]);
  eq([M.search(s, '', { q: 'RK-77' }).length, x.talks[0].user, n.events[0].text.includes('Pošlou nový')], [1, s.me, true]);
  M.undoClaimStep(s, n, x);
  eq([n.deleted, M.allComplaints(s)], [true, []]);
  eq(['Vzor s.r.o.', 'Ukázka a.s.', 'Bytové družstvo X', 'Jan Aska', 'Eva Zasová'].map((customer) => M.firm({ customer })), [true, true, true, false, false]);
});

test('starší reklamace se spojí a nic se neztratí', () => {
  const s = M.emptyState();
  const sup = s.suppliers[0].id;
  const job = (name) => {
    const c = make(s, 'zakazka', { customer: name });
    c.items.push({ id: M.newId(s), category: 'vnitrni', subtype: '', name: 'Plisé', place: '', width: 900, height: 1400, qty: 1, note: '', supplier: sup, form: 0, params: {} });
    M.setStep(s, c, 'montaz', M.today(-20));
    return c;
  };
  const [a, b, e] = [job('Jana'), job('Petr'), job('Eva')];
  const old = (c, text) => { const x = M.complain(s, c, { item: c.items[0].id, supplier: sup, text }); for (const k of ['source', 'receivedOn', 'deadline', 'vendorNo', 'own', 'talks']) delete x[k]; return x; };
  // a: stejná závada zapsaná u dodavatele i jako servis, b: jen servis, e: jen u dodavatele a servis s výměnou.
  const x = old(a, 'Praskla lišta');
  a.photos.push({ id: 'f1', item: a.items[0].id, at: M.today(), kind: '', complaint: x.id }, { id: 'f2', item: 0, at: M.today(), kind: 'po' });
  const na = M.createClaim(s, a.id, 'zákazník: lišta', true);
  const nb = M.createClaim(s, b.id, 'vrže', false);
  M.plan(s, nb, { date: M.today(2) });
  const y = old(e, 'Jiný odstín');
  M.setComplaint(s, e, y.id, 'vyreseno');
  y.installed = true;
  const ne = M.createExchange(s, e.id, y.id);
  delete s.claimsLinked;
  const events = s.cases.reduce((n, c) => n + c.events.length, 0);
  M.upgrade(s);
  const all = M.allComplaints(s);
  eq(all.map(({ c, x: z }) => [c.id, z.id === x.id || z.id === y.id, z.text, z.source]), [[e.id, true, 'Jiný odstín', ''], [na.id, true, 'Praskla lišta', 'zakaznik'], [nb.id, false, 'vrže', 'zakaznik']]);
  eq([x.talks[0].text, na.photos.map((p) => p.id), a.photos.map((p) => p.id), na.photos[0].item === na.items[0].id], ['zákazník: lišta', ['f1'], ['f2'], true]);
  eq([M.complaintPath(s, e, y).v.id, all[2].path.act, s.cases.reduce((n, c) => n + c.events.length, 0)], [ne.id, 'hotovo', events]);
  const again = structuredClone(s);
  M.upgrade(s);
  eq(JSON.stringify(s), JSON.stringify(again));
});

test('historie: kdo, co a dřív → teď', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka', { phone: '601000001' });
  c.items.push({ id: 900, category: 'vrata', subtype: '', name: 'Vrata', place: '', width: 2500, height: 2000, qty: 1, note: '', supplier: 0, form: 0, params: {} });
  const step = (fn) => { const old = structuredClone(s); fn(); M.audit(old, s); };
  s.me = s.users[1].id;
  step(() => M.saveCase(s, c.id, 'zakazka', { phone: '601000002', price: 5000 }));
  eq([c.events[0].user, c.events[0].text, c.events[0].detail], [s.users[1].id, 'Upraveny údaje', [['Telefon', '601000001', '601000002'], ['Cena', '–', M.kc(5000)]]]);
  // Změna, kterou akce sama nezapíše.
  step(() => { c.items[0].width = 2600; });
  eq(c.events[0].detail, [['Vrata, šířka', '2500', '2600']]);
  const n = c.events.length;
  step(() => {});
  eq(c.events.length, n);
  step(() => M.plan(s, c, { date: M.today(2), time: '08:00' }));
  eq(c.events[0].detail, undefined); // první termín je už v textu
  step(() => M.plan(s, c, { date: M.today(3), time: '08:00' }));
  eq(c.events[0].detail, [['Termín', `${M.d(M.today(2))} 08:00`, `${M.d(M.today(3))} 08:00`]]);
  step(() => M.setStep(s, c, 'objednano', M.today()));
  step(() => M.setStep(s, c, 'objednano', null));
  eq([c.events[0].text, c.events[0].detail], ['Zrušen krok: Objednáno', [['Objednáno', M.d(M.today()), 'zrušeno']]]);
  step(() => { c.snooze.termin = M.today(7); });
  eq(c.events[0].text, `Připomínka odložená do ${M.d(M.today(7))}`);
  step(() => { s.suppliers[0].email = 'a@example.com'; s.settings.watch.ozvat = 5; s.absences.push({ id: 901, user: s.users[2].id, kind: 'nemoc', from: M.today(), to: M.today() }); });
  eq(s.events.length, 3);
  step(() => { s.absences = []; });
  eq(s.events[0].text.startsWith('Zrušeno: volno'), true);
  step(() => { c.deleted = true; M.log(s, c, 'Přesunuto do koše'); });
  eq(M.history(s, { sekce: 'zakazka' })[0].e.text, 'Přesunuto do koše');
  eq([M.history(s, { kdo: s.users[0].id }).length, M.history(s, { sekce: 'nastaveni' }).length, M.history(s, { q: 'sirka 2600' }).length, M.history(s, { do: M.today(-1) }).length], [1, 4, 1, 0]);
});

test('platby', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka', { price: 10000 });
  throws(() => M.setPayment(s, c, { amount: null, pay: 'hotove' }), M.UserError);
  const a = M.setPayment(s, c, { on: M.today(-3), amount: 4000, pay: 'prevodem', note: 'předem' });
  eq([M.paid(c), M.rest(c), M.partial(c, 'zaplaceno').replace(/\s/g, ''), c.steps.zaplaceno, ids(s, '', { stav: 'castecne' })], [4000, 6000, '4000Kč', undefined, [c.id]]);
  M.setStep(s, c, 'montaz', M.today(-1));
  eq(M.status(c), ['Částečně zaplaceno', 'part']);
  // Doplacením se krok odškrtne sám a zakázka se uzavře.
  const b = M.setPayment(s, c, { on: M.today(), amount: 6000, pay: 'hotove' });
  eq([M.rest(c), c.steps.zaplaceno, c.steps.dokonceno, M.partial(c, 'zaplaceno')], [0, M.today(), M.today(), '']);
  // Úprava, smazání i vyšší cena ho zase vrátí.
  M.setPayment(s, c, { ...b, amount: 5000 });
  eq([M.rest(c), c.steps.zaplaceno, c.steps.dokonceno], [1000, undefined, undefined]);
  M.saveCase(s, c.id, 'zakazka', { price: 9000 });
  eq([c.steps.zaplaceno, c.steps.dokonceno], [M.today(), M.today()]);
  M.dropPayment(s, c, a.id);
  eq([M.paid(c), c.steps.zaplaceno], [5000, undefined]);
  const mail = M.mail(s, c, 'zaplaceno').body;
  eq([/Přijatá částka: 5 000/.test(mail), /Zbývá doplatit: 4 000/.test(mail)], [true, true]);
  // Ruční Zaplaceno funguje i bez částek a další platba ho nezruší.
  const n = make(s, 'zakazka', { price: 8000 });
  M.setStep(s, n, 'zaplaceno', M.today(-2));
  M.setPayment(s, n, { amount: 1000, pay: 'hotove' });
  eq([n.steps.zaplaceno, M.rest(n)], [M.today(-2), 0]);
  // Bez ceny se neví, kolik zbývá. U servisu se platby jen zapisují.
  const r = make(s, 'servis', { price: null });
  M.setPayment(s, r, { amount: 500, pay: 'hotove' });
  eq([M.rest(r), r.steps.zaplaceno], [null, undefined]);
});

test('záloha', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka', { price: 10000, receivedOn: M.today(-9) });
  const kinds = () => M.watch(s).map((w) => w.kind);
  M.setStep(s, c, 'zamereno', M.today(-8));
  c.items.push({ id: 900, category: 'vnitrni', subtype: '', name: 'Plisé', place: '', width: 900, height: 1400, qty: 1, note: '', supplier: s.suppliers[0].id, form: 0, params: {} });
  M.syncPurchases(s, c);
  eq([M.depositState(c), M.waitsDeposit(c), kinds()], ['', false, ['objednat']]);
  throws(() => M.setDeposit(s, c, { amount: null, issuedOn: M.today() }), M.UserError);
  throws(() => M.setDeposit(s, c, { amount: 20000 }), M.UserError);
  M.setDeposit(s, c, { amount: 5000 });
  eq([M.depositState(c), M.status(c)[0], kinds().includes('zaloha')], ['nova', 'Vystavit zálohu', true]);
  // Dokud běží splatnost, nepřipomíná se ani záloha, ani objednání.
  M.setDeposit(s, c, { amount: 5000, no: 'ZAL1', issuedOn: M.today(-2), dueOn: M.today(5) });
  eq([M.depositState(c), M.status(c), kinds(), ids(s, '', { stav: 'zaloha' }), ids(s, '', { q: 'ZAL1' })], ['vystavena', ['Čeká na zálohu', 'part'], [], [c.id], [c.id]]);
  c.deposit.dueOn = M.today(-1);
  eq(kinds(), ['zaloha']);
  const mail = M.mail(s, c, 'zaloha').body;
  eq([mail.includes('ZAL1'), /5 000/.test(mail), /[{}]/.test(mail)], [true, true, false]);
  // Zaplacená záloha je obyčejná platba a odečte se z doplatku, smazáním se vrátí.
  const p = M.setPayment(s, c, { on: M.today(), amount: 5000, pay: 'prevodem', note: 'záloha' });
  eq([M.depositState(c), M.depositPaidOn(c), M.rest(c), kinds()], ['zaplacena', M.today(), 5000, ['objednat']]);
  M.dropPayment(s, c, p.id);
  eq(M.depositState(c), 'vystavena');
  M.setDeposit(s, c, null);
  eq([M.depositState(c), c.deposit], ['', null]);
});

test('potřeba zálohy z poptávky', () => {
  const s = M.emptyState();
  const c = make(s, 'poptavka', { price: null, receivedOn: M.today(-3) });
  M.setDeposit(s, c, { percent: 50 });
  eq([M.depositState(c), M.depositText(c), M.watch(s).some((w) => w.kind === 'zaloha')], ['', '50 %', false]);
  M.convert(s, c.id, 'zakazka');
  // Bez částky a před zaměřením není co vystavovat, potom už ano.
  eq([M.depositState(c), M.depositDue(c), M.status(c)[0]], ['nova', false, 'Nové']);
  M.setStep(s, c, 'zamereno', M.today());
  eq([M.depositDue(c), M.status(c)[0]], [true, 'Vystavit zálohu']);
  c.price = 9000;
  eq([M.depositAmount(c), M.depositText(c).replace(/\s/g, ' ')], [4500, '50 % (4 500 Kč)']);
  // Vystavením se částka zafixuje, pozdější změna ceny ji nemění.
  M.setDeposit(s, c, { amount: 4500, percent: 50, issuedOn: M.today(), dueOn: M.today(14) });
  c.price = 12000;
  eq([M.depositAmount(c), M.depositState(c)], [4500, 'vystavena']);
  // Bez známé výše stačí jakákoli platba, bez platby zaplacená není.
  M.setDeposit(s, c, {});
  eq([M.depositText(c), M.depositState(c)], ['', 'nova']);
  M.setPayment(s, c, { on: M.today(), amount: 2000, pay: 'hotove', note: '' });
  eq([M.depositState(c), M.depositPaidOn(c)], ['zaplacena', M.today()]);
});

test('nedokončeno: servis i zakázka čekají na nový termín', () => {
  const s = M.emptyState();
  const c = make(s, 'servis');
  M.plan(s, c, { date: M.today(), time: '08:00' });
  M.unfinished(s, c, 0, 'chybí šroub');
  eq([M.serviceState(c), M.comesBack(c), M.status(c)[0], ids(s, 'servis', { stav: 'znovu' }), ids(s, 'servis', { stav: 'novy' })], ['znovu', true, 'Přijet znovu', [c.id], []]);
  M.plan(s, c, { date: M.today(2) });
  eq([M.serviceState(c), M.comesBack(c)], ['plan', false]);
  const z = make(s, 'zakazka');
  M.plan(s, z, { date: M.today(), time: '08:00' }, true);
  M.unfinished(s, z, 0, '');
  eq([M.comesBack(z), z.steps.termin, M.status(z)[0]], [true, undefined, 'Přijet znovu']);
  M.plan(s, z, { date: M.today(3) }, true);
  eq([M.comesBack(z), z.steps.termin], [false, M.today(3)]);
});

test('na koho se čeká', () => {
  const s = M.emptyState();
  const who = (c) => { const t = M.turn(c); return [t.who, t.what]; };
  const p = make(s, 'poptavka');
  eq(who(p), ['my', 'Ozvat se zákazníkovi']);
  M.setStep(s, p, 'kontakt', M.today());
  eq(who(p), ['my', 'Domluvit zaměření']);
  M.setStep(s, p, 'zamereno', M.today());
  eq(who(p), ['my', 'Poslat nabídku']);
  M.setStep(s, p, 'nabidka', M.today());
  eq(who(p), ['zakaznik', 'Rozhodnout o nabídce']);

  const c = make(s, 'zakazka', { price: 10000 });
  c.items.push({ id: 900, category: 'vnitrni', subtype: '', name: 'Plisé', place: '', width: 900, height: 1400, qty: 1, note: '', supplier: s.suppliers[0].id, form: 0, params: {} });
  eq(who(c), ['my', 'Domluvit zaměření']);
  M.setStep(s, c, 'zamereno', M.today());
  c.purchases.push(buy(s, s.suppliers[0].id));
  eq(who(c), ['my', 'Objednat u dodavatele']);
  // Vystavená záloha je na zákazníkovi, po zaplacení je zase řada na nás.
  M.setDeposit(s, c, { amount: 5000 });
  eq(who(c), ['my', 'Vystavit zálohu']);
  M.setDeposit(s, c, { amount: 5000, issuedOn: M.today(), dueOn: M.today(5) });
  eq(who(c), ['zakaznik', 'Zaplatit zálohu']);
  M.setPayment(s, c, { on: M.today(), amount: 5000, pay: 'prevodem', note: '' });
  eq(who(c), ['my', 'Objednat u dodavatele']);
  M.setOrdered(s, c, c.purchases[0].id, M.today());
  eq(who(c), ['dodavatel', 'Dodat zboží']);
  eq([ids(s, 'zakazka', { na: 'dodavatel' }), ids(s, 'zakazka', { na: 'my' })], [[c.id], []]);
  // Domluvená montáž nic nemění na tom, že zboží chybí. Po termínu je ale potřeba montáž potvrdit.
  c.plannedOn = M.today(2);
  eq(who(c)[0], 'dodavatel');
  c.plannedOn = M.today(-1);
  eq(who(c), ['my', 'Potvrdit montáž']);
  c.plannedOn = '';
  M.setArrived(s, c, c.purchases[0].id, M.today());
  eq(who(c), ['my', 'Naplánovat montáž']);
  c.plannedOn = M.today(2);
  eq(who(c)[0], 'plan');
  M.setStep(s, c, 'montaz', M.today());
  eq(M.turn(c).who !== 'plan', true);
  M.setCancelled(s, c, true, '');
  eq(who(c), ['', '']);

  const r = make(s, 'servis');
  eq(who(r), ['my', 'Domluvit termín']);
  M.setStep(s, r, 'montaz', M.today());
  eq(who(r), ['', '']);
});

test('vymyšlené zaměření ze starší ukázky zmizí, vlastní údaje zůstanou', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  c.phone = '601 000 001';
  const old = { 'Barva lamel': 'bílá', Ovládání: 'vlevo', Uchycení: 'do křídla' };
  c.items.push(item(s, { form: 1, params: { ...old } }), item(s, { form: 1, params: { ...old, 'Barva lamel': 'krémová' } }), item(s, { form: 1, params: { ...old, Okno: 'plastové' } }));
  delete s.samplesClean;
  M.upgrade(s);
  eq(c.items.map((i) => Object.keys(i.params).length), [0, 3, 4]);
  const own = make(s, 'zakazka');
  own.phone = '777 123 456';
  own.items.push(item(s, { form: 1, params: { ...old } }));
  delete s.samplesClean;
  M.upgrade(s);
  eq(Object.keys(own.items[0].params).length, 3);
});

test('servis kvůli reklamaci bez návštěvy se uzavře sám a jde vrátit', () => {
  const s = M.emptyState();
  M.addSamples(s);
  const r = M.allComplaints(s).find((y) => y.path.act === 'kus' && y.c.claim);
  M.setComplaint(s, r.c, r.x.id, 'vyreseno', { visit: 'ne' });
  const p = () => M.complaintPath(s, r.c, r.x);
  eq([p().over, Boolean(r.c.steps.montaz), M.lastClaimStep(s, r.c, r.x)], [true, true, 'nový kus dorazil']);
  M.setVisit(s, r.c, r.x, 'ano');
  eq([p().act, Boolean(r.c.steps.montaz)], ['termin', false]);
  M.setVisit(s, r.c, r.x, 'ne');
  M.undoClaimStep(s, r.c, r.x);
  eq([p().act, Boolean(r.c.steps.montaz)], ['kus', false]);
});

// node --test
'use strict';
const test = require('node:test');
const eq = require('node:assert/strict').deepEqual;
const { ok, throws } = require('node:assert/strict');
const M = require('../docs/model.js');

const yy = String(new Date().getFullYear() % 100);
const make = (s, section = 'poptavka', data = {}) => M.saveCase(s, 0, section, { customer: 'Testovací Žofie', ...data });
const order = (s, data = {}, hormann) => M.toOrder(s, make(s, 'poptavka', data), hormann);
const supplier = (s, name) => s.suppliers.find((x) => x.name === name).id;
const list = (s, name, f) => M.search(s, name, f).map((c) => c.id).sort((a, b) => a - b);
const item = (s, category, name, note = '', note2 = '') => ({ id: M.newId(s), category, name, note, note2 });

test('objednávky jdou od 1, Hörmann má svou řadu po letech', () => {
  const s = M.emptyState();
  eq([order(s), order(s)].map(M.numberOf), ['1', '2']);
  const h = order(s, { suppliers: [supplier(s, 'Hörmann')] });
  eq(M.numberOf(h), `H${yy}-001`);
  eq(M.numberOf(order(s)), '3');
  eq(M.nextOrder(s, true, 2000), 1);
  eq([make(s), make(s, 'servis')].map(M.numberOf), ['P5', 'P6']);
  M.setSeries(s, h, false);
  eq(M.numberOf(h), '4');
  M.setSeries(s, h, true);
  eq(M.numberOf(h), `H${yy}-001`);
});

test('objednávka vzniká jen z poptávky a nic neztratí', () => {
  const s = M.emptyState();
  throws(() => make(s, 'zakazka'), M.UserError);
  throws(() => M.toOrder(s, make(s, 'servis')), M.UserError);
  const c = make(s, 'poptavka', { items: [item(s, 'vrata', 'Sekční vrata', '2500 × 2100')], deposit: { size: '50 %', paid: false }, plannedOn: M.today(), plannedTime: '09:00', users: [2] });
  M.toOrder(s, c);
  eq([c.section, c.items[0].note, c.deposit.size, c.inqNo, c.plannedOn], ['zakazka', '2500 × 2100', '50 %', 2, '']);
  eq(M.visits(c).map((v) => [v.plannedOn, M.kindOf(v), v.visitDone]), [[M.today(), 'zamereni', true]]);
  eq(M.toOrder(s, c).no, 1);
});

test('obnovený záznam nedostane obsazené číslo', () => {
  const s = M.emptyState();
  const a = order(s);
  a.deleted = true;
  const b = order(s);
  eq(M.numberOf(b), '1');
  a.deleted = false;
  M.renumber(s, a);
  eq(M.numberOf(a), '2');
});

test('stavy poptávky a servisu', () => {
  const s = M.emptyState();
  const c = make(s, 'poptavka', { plannedOn: M.today(), users: [2] });
  eq(Object.values(M.STEPS.poptavka), ['Zaměřit', 'Zaměřeno', 'Nabídka', 'Vyřízeno']);
  eq(Object.values(M.STEPS.servis), ['Nevyřízeno', 'Vyřízeno']);
  M.setState(s, c, 'zamereno');
  eq([c.plannedOn, c.past.length], ['', 1]);
  M.setState(s, c, 'zamerit');
  eq([c.plannedOn, c.past.length], [M.today(), 0]);
  M.setState(s, c, 'vyrizeno', 'Cena');
  eq([M.isOpen(c), c.closedOn, c.closeReason], [false, M.today(), 'Cena']);
  M.setState(s, c, 'nabidka');
  eq([M.isOpen(c), c.closedOn, c.closeReason], [true, '', '']);
  throws(() => M.setState(s, c, 'nesmysl'), M.UserError);
  eq(M.status(make(s, 'servis'))[0], 'Nevyřízeno');
});

test('do montáže až po fakturách od všech dodavatelů, pryč až s vydanou', () => {
  const s = M.emptyState();
  const [a, b] = [supplier(s, 'Climax'), supplier(s, 'Trido')];
  const c = order(s, { suppliers: [a, b] });
  const inWork = () => M.work(s, 'montaz').includes(c);
  eq([M.stage(c), inWork()], ['objednano', false]); // z poptávky vzniká rovnou objednaná
  M.setStep(s, c, 'objednano', false);
  eq(M.stage(c), 'nova');
  M.setFap(s, c, { [a]: ' F1 ;F2' });
  eq([c.fap[a], M.status(c)[0], inWork()], ['F1, F2', 'Faktura 1 ze 2', false]);
  M.setFap(s, c, { [b]: 'F3' });
  eq([M.stage(c), inWork()], ['fap', true]);
  M.setMounted(s, c, true);
  eq([M.stage(c), inWork(), M.isOpen(c)], ['hotovo', true, true]);
  M.setFav(s, c, 'V1, V2');
  eq([M.stage(c), inWork(), M.isOpen(c), c.closedOn], ['fav', false, false, M.today()]);
  M.setStep(s, c, 'fav', false);
  eq([c.fav, M.stage(c), c.closedOn], ['', 'hotovo', '']);
  M.setFap(s, c, { [b]: '' });
  eq(inWork(), false);
});

test('krok jde odškrtnout i bez čísla a vrátit', () => {
  const s = M.emptyState();
  const c = order(s, { suppliers: [supplier(s, 'Climax'), supplier(s, 'Trido')] });
  M.setStep(s, c, 'fap', true);
  eq([M.stage(c), c.steps.objednano], ['fap', true]);
  M.setStep(s, c, 'fap', false);
  eq(M.stage(c), 'objednano');
  M.setStep(s, c, 'fav', true);
  eq(M.isOpen(c), false);
});

test('výměna dodavatele neztratí číslo faktury', () => {
  const s = M.emptyState();
  const c = order(s);
  M.setFap(s, c, { 0: '77' });
  M.saveCase(s, c.id, 'zakazka', { suppliers: [supplier(s, 'Alfa')] });
  eq(c.fap, { [supplier(s, 'Alfa')]: '77' });
});

test('záloha má výši a zaplacení', () => {
  const s = M.emptyState();
  eq([M.depositSize('5000'), M.depositSize('50%'), M.depositSize('půlka')].map((x) => x.replace(/\s/g, ' ')), ['5 000 Kč', '50 %', 'půlka']);
  const c = order(s);
  M.setDeposit(s, c, { size: '50 %', paid: false });
  eq(list(s, 'objednavky', { zal: 'ceka' }), [c.id]);
  M.setDeposit(s, c, { size: '50 %', paid: true });
  eq(c.events[0].text, 'Záloha zaplacená');
});

test('reklamace je štítek, hotový záznam zůstává mezi vyřízenými', () => {
  const s = M.emptyState();
  const c = order(s);
  M.setFav(s, c, '1');
  eq([list(s, 'objednavky'), list(s, 'vyrizene')], [[], [c.id]]);
  M.setClaim(s, c, ' Skřípe ');
  eq([c.claim, list(s, 'objednavky'), list(s, 'vyrizene', { stav: 'reklamace' }), M.isActive(c)], ['Skřípe', [], [c.id], true]);
  M.setClaim(s, c, '');
  eq([list(s, 'vyrizene', { stav: 'reklamace' }), list(s, 'vyrizene')], [[], [c.id]]);
});

test('montér vidí svou práci a práci bez montéra', () => {
  const s = M.emptyState();
  const [a, b] = s.users.filter((u) => u.installer).map((u) => u.id);
  const mine = make(s, 'poptavka', { users: [a] });
  const other = make(s, 'poptavka', { users: [b] });
  const free = make(s);
  const service = make(s, 'servis', { users: [a] });
  eq(M.work(s, 'zamereni', a).map((c) => c.id), [mine.id, free.id]);
  eq(M.work(s, 'zamereni').length, 3);
  eq(M.work(s, 'servis', a), [service]);
  M.setState(s, other, 'zamereno');
  eq(M.work(s, 'zamereni', b), [free]);
});

test('seznamy a hledání', () => {
  const s = M.emptyState();
  const a = make(s, 'poptavka', { phone: '601 000 001', items: [item(s, 'vnitrni', 'Plisé', 'bílá látka')] });
  const b = make(s, 'servis', { customer: 'Jiný' });
  const c = order(s, { customer: 'Třetí' });
  const h = order(s, { customer: 'Čtvrtý' }, true);
  M.setFap(s, c, { 0: 'FAP-2601' });
  eq([list(s, 'poptavky'), list(s, 'objednavky'), list(s, 'hormann')], [[a.id, b.id], [c.id], [h.id]]);
  eq(list(s, 'hledani', { q: 'zofie 601000001' }), [a.id]);
  eq(list(s, 'hledani', { q: 'bila plise' }), [a.id]);
  eq(list(s, 'hledani', { q: '2601' }), [c.id]);
  eq(list(s, 'poptavky', { kat: 'vnitrni' }), [a.id]);
  M.setCancelled(s, c, true, 'Cena');
  eq(list(s, 'vyrizene'), [c.id]);
});

test('kolize, volno a práce na víc dní', () => {
  const s = M.emptyState();
  const u = s.users[1].id;
  const day = M.addDays(M.monday(M.today()), 7);
  const a = make(s, 'servis');
  const b = make(s, 'servis');
  M.plan(s, a, { date: day, time: '08:00', hours: 2, users: [u], days: 2 });
  M.plan(s, b, { date: day, time: '10:00', users: [u] });
  eq(M.clashes(s, b).length, 0);
  M.plan(s, b, { date: M.addDays(day, 1), time: '09:30' });
  eq(M.clashes(s, b).map((x) => x.id), [a.id]);
  M.plan(s, a, { date: M.addDays(day, 4), days: 2 });
  eq(M.visits(a).map((v) => v.plannedOn), [M.addDays(day, 4), M.addDays(day, 7)]);
  s.absences.push({ id: 99, user: u, from: day, to: M.addDays(day, 1), kind: 'dovolena' });
  eq(M.awayCrew(s, b).length, 1);
  M.plan(s, b, { date: '' });
  eq([b.plannedTime, b.days], ['', 1]);
});

test('smazaný montér zmizí z nedokončené práce a dá se vrátit', () => {
  const s = M.emptyState();
  const [a, b] = s.users.filter((u) => u.installer).map((u) => u.id);
  const open = make(s, 'servis', { users: [a, b] });
  const done = order(s, { users: [a] });
  M.setMounted(s, done, true);
  s.absences.push({ id: 99, user: a, from: M.today(), to: M.today(), kind: 'nemoc' });
  const undo = M.removeUser(s, a);
  eq([open.users, done.users, s.absences, s.users.find((u) => u.id === a).active], [[b], [a], [], false]);
  throws(() => M.removeUser(s, a), M.UserError);
  throws(() => M.removeUser(s, s.me), M.UserError);
  M.restoreUser(s, undo);
  eq([open.users, s.absences.length, s.users.find((u) => u.id === a).active], [[b, a], 1, true]);
});

test('zákazníci se spojí podle kontaktu', () => {
  const s = M.emptyState();
  make(s, 'poptavka', { phone: '601 000 001' });
  make(s, 'servis', { phone: '601000001' });
  make(s, 'servis', { customer: 'Někdo Jiný', phone: '601 000 002' });
  eq(M.customers(s).map((x) => x.cases.length).sort(), [1, 2]);
});

test('historie zapíše, co se změnilo', () => {
  const s = M.emptyState();
  const c = order(s);
  const old = structuredClone(s);
  M.setFap(s, c, { 0: '55' });
  c.phone = '601';
  M.audit(old, s);
  const e = c.events[0];
  eq(e.text, 'Faktura přijatá: 55');
  ok(e.detail.some(([label, was, now]) => label === 'Telefon' && now === '601'));
  eq(M.history(s, { q: 'faktura 55' }).length, 1);
});

/* Uložená data ze starší verze */
function oldState() {
  const base = (id, section, year, seq, data) => ({ id, section, year, seq, inqYear: section === 'poptavka' ? year : 0, inqSeq: section === 'poptavka' ? seq : 0, customer: `Zákazník ${id}`, contact: '', phone: '', email: '', address: '', description: '', category: 'vrata', subtype: '', receivedOn: `2026-0${id % 9 || 9}-01`, steps: {}, items: [], photos: [], users: [], events: [], purchases: [], payments: [], complaints: [], extra: [], price: null, cancelled: false, deleted: false, plannedOn: '', plannedTime: '', plannedHours: 0, invoiceNo: '', ...data });
  const s = M.emptyState();
  const [x, y] = [supplier(s, 'Climax'), supplier(s, 'Trido')];
  const buy = (sup, orderedOn, invoiceNo = '') => ({ id: 1, supplier: sup, orderedOn, invoiceNo, invoiceOn: '', note: '' });
  return [{ ...s, version: 1, lastId: 100, settings: { hours: 1, mails: {}, signature: 'X', last: {}, deposit: 50 }, cases: [
    base(51, 'zakazka', 2026, 509, { steps: { zamereno: '2026-06-02', objednano: '2026-06-03' }, purchases: [buy(x, '2026-06-03', 'A1'), buy(y, '2026-06-03')], deposit: { amount: null, percent: 50 }, price: 10000, items: [{ id: 60, category: 'vrata', name: 'Vrata', qty: 2, width: '2500', height: '2100', place: 'garáž', note: 'pohon vlevo', supplier: x }] }),
    base(52, 'zakazka', 2026, 510, { steps: { zamereno: '2026-07-02', objednano: '2026-07-03', fap: '2026-07-04', montaz: '2026-07-20', fav: '2026-07-21', zaplaceno: '2026-07-22' }, purchases: [buy(x, '2026-07-03', 'A2')], invoiceNo: 'V9', complaints: [{ id: 1, name: 'Vrata', text: 'skřípe', supplier: x }] }),
    base(53, 'zakazka', 2026, 511),
    base(54, 'horrman', 2026, 131, { steps: { objednano: '2026-05-05' } }),
    base(55, 'servis', 2026, 4, { steps: { montaz: '2026-05-05' } }),
    base(56, 'poptavka', 2026, 12, { steps: { nabidka: '2026-05-05' } }),
    base(57, 'poptavka', 2026, 13, { cancelled: true, cancelReason: 'Cena' }),
  ] }, x, y];
}

test('data ze starší verze se převedou a nic se neztratí', () => {
  const [s, x, y] = oldState();
  M.upgrade(s);
  const [a, b, c, h, service, offer, lost] = s.cases;
  eq([s.version, s.cases.length], [2, 7]);
  eq([M.numberOf(a), M.numberOf(b), M.numberOf(h)], ['1', '2', 'H26-131']);
  eq([a.suppliers, a.fap, M.stage(a)], [[x, y], { [x]: 'A1' }, 'objednano']);
  eq([a.items[0].note, a.items[0].note2], ['2 ks, 2500 × 2100 mm, garáž', 'pohon vlevo']);
  eq([a.deposit.size.replace(/\s/g, ' '), a.deposit.paid], ['50 % (5 000 Kč)', false]);
  eq(s.settings, { hours: 1, deposit: '50 %' });
  eq([M.stage(b), b.fav, b.claim, M.isActive(b)], ['fav', 'V9', 'Vrata: skřípe', true]);
  eq([c.section, c.state], ['poptavka', 'zamerit']);
  eq([h.section, h.hormann], ['zakazka', true]);
  eq([service.state, offer.state, lost.state, lost.closeReason], ['vyrizeno', 'nabidka', 'vyrizeno', 'Cena']);
  eq(list(s, 'hledani', { q: '510' }), [b.id]);
  const numbers = s.cases.map(M.numberOf);
  eq(new Set(numbers).size, numbers.length);
  const same = JSON.stringify(s);
  eq(JSON.stringify(M.upgrade(s)), same);
  eq(M.numberOf(order(s)), '3');
});

test('ukázková data mají platné záznamy a všechny stavy', () => {
  const s = M.emptyState();
  M.addSamples(s);
  const numbers = s.cases.map(M.numberOf);
  eq(new Set(numbers).size, numbers.length);
  for (const k of Object.keys(M.WORK)) ok(M.work(s, k).length, k);
  for (const k of ['poptavky', 'objednavky', 'hormann', 'vyrizene']) ok(M.search(s, k).length, k);
  eq([...new Set(s.cases.filter((c) => M.isOrder(c)).map(M.stage))].sort(), ['fap', 'fav', 'hotovo', 'objednano']); // neobjednaná z poptávky nevznikne
  ok(s.cases.filter((c) => c.description.startsWith('K vyzkoušení:')).length >= 8);
});

test('role: montér vidí jen zapnuté, aspoň jeden správce zůstane', () => {
  const s = M.emptyState();
  const [boss, a, b] = s.users;
  eq([M.isAdmin(boss), M.isAdmin(a)], [true, false]); // i data bez role
  const mine = make(s, 'poptavka', { users: [a.id] });
  const other = make(s, 'poptavka', { users: [b.id] });
  const free = make(s, 'poptavka');
  s.me = a.id;
  eq([M.sees(s, 'kalendar'), M.sees(s, 'penize'), M.sees(s, 'zakaznici')], [true, true, false]);
  ok(M.canSee(s, other));
  s.settings.see = { vsechny: false };
  eq([mine, other, free].map((c) => M.canSee(s, c)), [true, false, true]);
  s.me = boss.id;
  ok(M.canSee(s, other) && M.sees(s, 'zakaznici'));
  s.me = a.id;
  throws(() => M.removeUser(s, boss.id), M.UserError);
});

test('den založení objednávky z historie, neznámý zůstane prázdný', () => {
  const s = M.emptyState();
  const c = order(s);
  M.log(s, c, 'Nová zakázka od souseda', 'poznamka');
  eq(M.madeOn(c), M.today());
  eq(M.madeOn(make(s, 'poptavka', { receivedOn: '2026-12-30' })), '2026-12-30');
  c.events = [{ kind: 'zmena', text: 'P26-004 → Zakázka 508', at: '2026-05-04 10:00' }, { kind: 'zmena', text: 'Nová poptávka', at: '2026-05-01 10:00' }];
  eq(M.madeOn(c), '2026-05-04');
  c.events = [];
  eq(M.madeOn(c), '');
});

test('vyřešené reklamace zůstanou dohledatelné', () => {
  const s = M.emptyState();
  const c = order(s);
  M.setClaim(s, c, 'Zkřivená lišta');
  eq(M.solvedClaims(c), []);
  M.setClaim(s, c, '');
  M.log(s, c, M.UNDONE);
  eq(M.solvedClaims(c), []);
  c.events.shift();
  c.legacy.push(['Vyřešená reklamace', 'Jiný odstín, vyřešeno 1. 5.']);
  eq(M.solvedClaims(c), [{ text: 'Zkřivená lišta', on: M.today() }, { text: 'Jiný odstín, vyřešeno 1. 5.', on: '' }]);
});

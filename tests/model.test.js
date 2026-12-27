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
  eq(c.steps, { zamereno: '2026-01-02', objednano: '2026-01-05' });
  eq(ids(s, 'poptavka', { stav: 'prevedene' }), [c.id]);
  eq(ids(s, 'poptavka', {}), []);
  throws(() => M.convert(s, c.id, 'poptavka'), M.UserError);
});

test('faktura dodavatele se odškrtne, až přijdou všechny', () => {
  const s = M.emptyState();
  const c = make(s, 'zakazka');
  c.purchases.push(buy(s, s.suppliers[0].id, '2026-02-01', '8009', '2026-02-10'), buy(s, s.suppliers[1].id, '2026-02-02'));
  M.syncPurchases(s, c);
  eq(M.status(c)[0], 'Objednáno');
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
  M.setStep(s, c, 'dokonceno', M.today());
  eq(M.status(c)[0], 'Dokončeno, nezaplaceno');
  eq(ids(s, '', { stav: 'nezaplaceno' }), [c.id]);
  M.setStep(s, c, 'zaplaceno', M.today());
  eq(ids(s, '', { stav: 'nezaplaceno' }), []);
  eq(ids(s, '', { q: '8009' }), [c.id]);
  eq(ids(s, '', { q: 'zofie PLISE' }), [c.id]);
  eq(ids(s, 'zakazka', { kat: 'vnitrni', stav: 'vse' }), [c.id]);
  eq(ids(s, 'zakazka', { kat: 'vrata', typ: 'montaz', stav: 'vse' }), []);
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
  c.payments.push({ id: 99, date: M.today(), amount: 5000, method: 'hotove', note: 'záloha' });
  M.log(s, c, 'Klíče u souseda', 'poznamka');
  for (const q of ['prekladu', 'LOZNICE', 'klice soused', 'zaloha', 'monter b', '601000001', '601 000 001', '900 1400', 'hormann']) eq(ids(s, '', { q }), [c.id]);
  eq(ids(s, '', { q: 'nesmysl' }), []);
  eq(M.search(s, '', { q: '1' })[0].section, 'zakazka'); // přesné číslo první
});

test('ukázková data jdou založit', () => {
  const s = M.emptyState();
  M.addSamples(s);
  eq(s.cases.length, 58);
  for (const k of ['poptavka', 'zakazka', 'horrman', 'servis']) eq(M.search(s, k, {}).length > 5, true);
  for (const stav of ['objednat', 'fap', 'planovat', 'montaz', 'fakturovat', 'nezaplaceno', 'hotove', 'zrusene']) eq(M.search(s, '', { stav }).length > 0, true);
  for (const kat of Object.keys(M.CATEGORIES)) eq(M.search(s, '', { kat }).length > 3, true);
  for (const c of s.cases) for (const x of [c.receivedOn, ...Object.entries(c.steps).filter(([k]) => k !== 'termin').map(([, v]) => v)]) eq(x <= M.today(), true);
  M.addSamples(s); // podruhé nesmí narazit na obsazená čísla
  eq(new Set(s.cases.map(M.numberOf)).size, 116);
});

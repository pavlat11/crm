'use strict';
/* Stránky a formuláře. Data i fotky jsou jen v tomto prohlížeči (IndexedDB). */
const { SECTIONS, CATEGORIES, STEPS, UserError, KINDS, d, today, goods, addDays, town } = CRM;
const app = document.getElementById('app');
let S = null; // stav načtený z úložiště

/* ---------- Úložiště ---------- */

const dbReady = new Promise((ok, fail) => {
  const r = indexedDB.open('janajanu-crm', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('state'); r.result.createObjectStore('photos'); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
const wait = (r) => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
const store = async (name, mode = 'readonly') => (await dbReady).transaction(name, mode).objectStore(name);
const otherTabs = 'BroadcastChannel' in window ? new BroadcastChannel('janajanu-crm') : null;

const OLD_COPY = 'crm-pred-zjednodusenim';
let hasOld = false; // je uložená kopie dat z doby před zjednodušením
/** Data ze starší verze se převedou jen jednou a jejich původní podoba zůstane uložená vedle. */
async function load() {
  const tx = (await dbReady).transaction('state', 'readwrite');
  const box = tx.objectStore('state');
  const saved = await wait(box.get('crm'));
  hasOld = Boolean(await wait(box.getKey(OLD_COPY)));
  if (saved && !(saved.version >= 2)) {
    if (!hasOld) box.put(saved, OLD_COPY);
    hasOld = true;
    S = CRM.upgrade(structuredClone(saved));
    box.put(S, 'crm');
    await new Promise((ok, fail) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => fail(tx.error); });
  } else S = saved ?? CRM.emptyState();
}

/** Změna nad čerstvě načteným stavem v jedné transakci, takže se dvě otevřená okna nepřepíšou. */
async function change(fn, photos = []) {
  const tx = (await dbReady).transaction(['state', 'photos'], 'readwrite');
  const done = new Promise((ok, fail) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => fail(tx.error ?? new Error('Uložení se nepovedlo')); });
  done.catch(() => {});
  const fresh = CRM.upgrade(await wait(tx.objectStore('state').get('crm')) ?? CRM.emptyState());
  const before = structuredClone(fresh);
  let result;
  try {
    result = fn(fresh, tx.objectStore('photos'));
    CRM.audit(before, fresh);
  } catch (e) {
    tx.abort();
    throw e;
  }
  for (const [id, blob] of photos) tx.objectStore('photos').put(blob, id);
  tx.objectStore('state').put(fresh, 'crm');
  await done;
  S = fresh;
  otherTabs?.postMessage(1);
  navigator.storage?.persist?.();
  return result;
}

const urls = new Map();
async function photoUrl(id) {
  if (!urls.has(id)) {
    const blob = await wait((await store('photos')).get(id));
    if (!blob) return '';
    urls.set(id, URL.createObjectURL(blob));
  }
  return urls.get(id);
}

const loadPhotos = (box) => box.querySelectorAll('[data-src]').forEach(async (img) => { img.src = await photoUrl(img.dataset.src); });

/** Zmenší fotku z mobilu, aby se jich do prohlížeče vešlo co nejvíc. */
async function shrink(file) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new UserError(`Soubor „${file.name}“ se nepodařilo otevřít jako fotku. Zkuste JPG nebo PNG.`);
  }
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k);
  cv.height = Math.round(bmp.height * k);
  const g = cv.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, cv.width, cv.height);
  g.drawImage(bmp, 0, 0, cv.width, cv.height);
  bmp.close();
  return new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.84));
}
async function readPhotos(form) {
  const files = [...(form.querySelector('[type=file]')?.files ?? [])];
  const out = [];
  for (const f of files) out.push([crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, await shrink(f)]);
  return out;
}

/** Kreslené obrázky místo fotek k ukázkovým datům: okno, žaluzie, vrata. Skutečné fotky v ukázce nejsou. */
function sketches() {
  const out = {};
  for (const category of ['vnitrni', 'venkovni', 'vrata', 'ostatni']) for (const look of [0, 1, 2]) {
    const el = Object.assign(document.createElement('canvas'), { width: 800, height: 600 });
    const g = el.getContext('2d');
    const box = (color, x, y, w, t) => { g.fillStyle = color; g.fillRect(x, y, w, t); };
    const inside = category === 'vnitrni';
    box([['#e9e2d6', '#dfe5ea', '#e6dfe6'], ['#d9cdb8', '#c9d0d4', '#d8c3b1']][inside ? 0 : 1][look], 0, 0, 800, 600);
    box(inside ? '#b08d66' : '#8d9298', 0, 520, 800, 80);
    if (category === 'vrata') {
      box('#6d747b', 130, 110, 540, 412);
      for (let y = 0; y < 5; y++) box(['#4b545d', '#7a4a2b', '#e8eaec'][look], 145, 125 + y * 79, 510, 74);
    } else {
      box('#ffffff', 190, 70, 420, 400);
      for (const x of [210, 410]) box('#a9cfe8', x, 90, 180, 360);
      box('#7fa66b', 210, 380, 180, 70); box('#7fa66b', 410, 380, 180, 70);
      const [color, gap] = { vnitrni: ['#f4efe4', 22], venkovni: ['#3c444c', 26], ostatni: ['#55606a', 12] }[category];
      for (let y = 90; y < [450, 300, 230][look]; y += gap) box(color, 205, y, 390, category === 'ostatni' ? 2 : gap - 5);
      if (category === 'ostatni') for (let x = 210; x < 590; x += 12) box(color, x, 90, 2, [360, 210, 140][look]);
      box('#c9ccd0', 175, 470, 450, 16);
    }
    // Ne toBlob: ten prohlížeč odkládá, až nemá co dělat, a nahrání pak občas čeká.
    const bytes = atob(el.toDataURL('image/jpeg', 0.8).split(',')[1]);
    out[category + look] = new Blob([Uint8Array.from(bytes, (x) => x.charCodeAt(0))], { type: 'image/jpeg' });
  }
  return out;
}
const putSketches = (ph, draw, list) => list.forEach(([id, category, look]) => ph.put(draw[category + look], id));
/* ---------- Skládání HTML ---------- */

class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Html(s);
const esc = (v) => (v instanceof Html ? v.s : Array.isArray(v) ? v.map(esc).join('') : v === null || v === undefined || v === false ? ''
  : String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`));
/** Šablona, která všechny vložené hodnoty ošetří. */
const h = (parts, ...vals) => raw(parts.reduce((out, p, i) => out + esc(vals[i - 1]) + p));
const map = (obj, fn) => Object.entries(obj).map(([k, v]) => fn(k, v));

const PATHS = {
  tisk: '<path d="M7 8V3h10v5M7 17H4V9h16v8h-3M7 14h10v7H7z"/>',
  prehled: '<path d="M4 5h16v15H4zM4 10h16M8 3v4M16 3v4"/>',
  poptavka: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A15 15 0 0 1 4 5a1 1 0 0 1 1-1z"/>',
  zakazka: '<path d="M6 4h12v17H6zM9 9h6M9 13h6M9 17h3"/>',
  horrman: '<path d="M3 21V9l9-5 9 5v12M7 21v-9h10v9M7 15h10M7 18h10"/>',
  servis: '<path d="M14.5 6.5a4 4 0 0 1 5-1.5l-2.6 2.6 1.5 1.5L21 6.5a4 4 0 0 1-5.5 5L8 19a2.1 2.1 0 0 1-3-3l7.5-7.500a4 4 0 0 1 2-2z"/>',
  vnitrni: '<path d="M4 4h16M5 8h14M5 12h14M5 16h14M12 16v4"/>',
  venkovni: '<path d="M4 4h16v16H4zM4 8h16M4 11h16M4 14h16"/>',
  vrata: '<path d="M3 21V8l9-5 9 5v13M7 21V11h10v10M7 14h10M7 17h10"/>',
  ostatni: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM14 14h6v6h-6z"/><circle cx="7" cy="17" r="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  hledat: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  mapa: '<path d="M12 21s7-6.2 7-11.500a7 7 0 0 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  mail: '<path d="M3 6h18v13H3zM3 7l9 7 9-7"/>',
  zpet: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  pozor: '<path d="M12 4 2.5 20h19zM12 10v4M12 17v.01"/>',
  foto: '<path d="M4 8h4l1.5-3h5L16 8h4v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  check: '<path d="m5 12.5 4.5 4.500L19 7.5"/>',
  nastenka: '<path d="M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z"/>',
  vic: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  upravit: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
  sipka: '<path d="M5 12h14M13 6l6 6-6 6"/>',
};
PATHS.telefon = PATHS.poptavka;
PATHS.kalendar = '<path d="M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M8 14h3M13 14h3M8 17h3"/>';
PATHS.prehled = '<path d="M4 4h7v8H4zM13 4h7v5h-7zM13 12h7v8h-7zM4 15h7v5H4z"/>';
PATHS.zakaznici = '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 5a3.500 3.500 0 0 1 0 6.500M18 14.500c2.300.8 3.500 2.700 3.500 5.500"/>';
PATHS.vyrizene = '<path d="M3 4h18v5H3zM5 9v11h14V9M9 14.500l2 2 4-4"/>';
PATHS.faktura = '<path d="M6 3h9l4 4v14H6zM9 11h7M9 15h7M9 7h3"/>';
PATHS.reklamace = '<path d="M4 9h12a4 4 0 0 1 0 8h-5M8 5 4 9l4 4"/>';
PATHS.historie = '<circle cx="12" cy="12" r="8.500"/><path d="M12 7v5l3.500 2"/>';
PATHS.menu = '<path d="M4 5h16v14H4zM9 5v14M16 9.500 13.500 12l2.500 2.500"/>';
PATHS.filtr = '<path d="M4 7h16M7 12h10M10 17h4"/>';
PATHS.metr = '<path d="M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v4"/>';
PATHS.vozik = '<path d="M3 4h2l2.500 11h10L20 7H6"/><circle cx="9" cy="19" r="1.500"/><circle cx="16" cy="19" r="1.500"/>';
PATHS.balik = '<path d="m12 3 8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9"/>';
PATHS.odeslat = '<path d="M6 3h9l4 4v14H6zM12 18v-7M9 13.500l3-3 3 3"/>';
PATHS.penezenka = '<path d="M3 7h15v12H3zM3 7l11-3v3M14 13h4"/>';
PATHS.vlajka = '<path d="M5 21V4h13l-3 4.500 3 4.500H5"/>';
PATHS.zprava = '<path d="M4 5h16v11H11l-4 4v-4H4zM8 9h8M8 12h5"/>';
PATHS.zakaz = '<circle cx="12" cy="12" r="8.500"/><path d="m6 6 12 12"/>';
PATHS.kos = '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>';
PATHS.penize = '<path d="M3 6h18v12H3zM7 12h.01M17 12h.01"/><circle cx="12" cy="12" r="2.500"/>';
PATHS.navigace = '<path d="m4 11 16-7-7 16-2-7z"/>';
PATHS.zvonek = '<path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/>';
PATHS.montaz = '<path d="M4 4h11l5 4v2H4zM8 10h4v11H8z"/>';
const icon = (n) => raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${PATHS[n]}</svg>`);
const DOTS = raw('<svg viewBox="0 0 18 18" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="3" cy="9" r="1.8"/><circle cx="9" cy="9" r="1.8"/><circle cx="15" cy="9" r="1.8"/></svg>');
/** Příjmení. Celé jméno, když je jednoslovné, končí jen písmenem („Montér A“) nebo má stejné příjmení víc montérů. */
const surname = (u) => {
  const last = (x) => x.name.trim().split(/\s+/).pop();
  const own = last(u);
  return own.replace('.', '').length < 2 || S.users.some((x) => x !== u && x.active && x.installer && last(x) === own) ? u.name : own;
};
const badge = (u) => h`<span class="mark" style="--c:${u.color}" title="${u.name}">${u.mark || u.name[0]}</span>`;
const options = (list, sel) => list.map(([v, l]) => h`<option value="${v}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${l}</option>`);
const field = (label, name, value = '', attrs = '') => h`<label class="f"><span>${label}</span><input name="${name}" value="${value ?? ''}" ${raw(attrs)}></label>`;
const closeBtn = h`<button type="button" class="btn" data-close>Zavřít</button>`;
const href = (path, query = {}) => {
  const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v !== undefined && v !== null)).toString();
  return `#/${path}${q ? `?${q}` : ''}`;
};
/* Stránkování: číslo stránky je v adrese, takže návrat z detailu skončí na stejném místě. Počet na stránku si pamatuje prohlížeč. */
const PAGE_SIZES = [10, 25, 50, 100];
const pageSizeKey = 'crm-na-stranku';
const pageSize = () => (PAGE_SIZES.includes(Number(localStorage.getItem(pageSizeKey))) ? Number(localStorage.getItem(pageSizeKey)) : PAGE_SIZES[0]);
/** Vrátí záznamy zvolené stránky a lištu pod seznam. Bez čísla v adrese je to první stránka. */
function paged(list, path, q, key = 'str') {
  const size = pageSize();
  const last = Math.max(1, Math.ceil(list.length / size));
  const now = Math.min(last, Math.max(1, Math.floor(Number(q[key])) || 1));
  const from = (now - 1) * size;
  const shown = list.slice(from, from + size);
  if (list.length <= PAGE_SIZES[0]) return [shown, ''];
  const to = (n) => href(path, { ...q, [key]: n > 1 ? n : '' });
  const near = [...new Set([1, now - 1, now, now + 1, last])].filter((n) => n >= 1 && n <= last);
  const arrow = (n, text, label) => (n < 1 || n > last ? h`<span class="pgoff" aria-hidden="true">${text}</span>` : h`<a class="pgstep" href="${to(n)}" aria-label="${label}">${text}</a>`);
  return [shown, h`<div class="pager"><span>${from + 1} až ${from + shown.length} z ${list.length}</span>
    ${last > 1 ? h`<nav aria-label="Stránky">${arrow(now - 1, h`‹<em>Předchozí</em>`, 'Předchozí stránka')}${near.map((n, i) => h`${i && n - near[i - 1] > 1 ? h`<span>…</span>` : ''}<a href="${to(n)}" ${n === now ? raw('aria-current="page"') : ''} aria-label="Stránka ${n}">${n}</a>`)}${arrow(now + 1, h`<em>Další</em>›`, 'Další stránka')}</nav>` : ''}
    <form data-do="nastranku" data-auto><label>Na stránku <select name="size">${options(PAGE_SIZES.map((n) => [n, n]), size)}</select></label></form></div>`];
}
/** Odkaz zpět na seznam tak, jak byl naposledy zobrazený, i s filtrem a stránkou. */
const lastLists = new Map();
const listHref = (path) => lastLists.get(path) ?? href(path);
/** Datum vždy i s rokem, třeba 2. 1. 2027. */
const fullDate = (day) => `${Number(day.slice(8, 10))}. ${Number(day.slice(5, 7))}. ${day.slice(0, 4)}`;
/** Každý dodavatel jako vlastní štítek. */
const supplierTags = (c, words = []) => c.suppliers.map((id) => h`<b class="suptag">${mark(supplierName(id), words)}</b>`);
const people = (c) => S.users.filter((u) => c.users.includes(u.id));
const supplierName = (id) => S.suppliers.find((x) => x.id === id)?.name ?? '';
const byName = (a, b) => a.name.localeCompare(b.name, 'cs');

function dayName(date) {
  if (date === today()) return `Dnes ${d(date)}`;
  if (date === today(1)) return `Zítra ${d(date)}`;
  const n = new Date(`${date}T12:00`).toLocaleDateString('cs-CZ', { weekday: 'long' });
  return `${n[0].toUpperCase()}${n.slice(1)} ${d(date)}`;
}

const phoneLink = (c) => `tel:${c.phone.split(/[,;/]/)[0].replace(/[^\d+]/g, '')}`;
const mapLink = (c) => `https://mapy.cz/zakladni?q=${encodeURIComponent(c.address)}`;
const routeLink = (c) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(c.address)}`;
const customerOf = (c) => CRM.customers(S).find((x) => x.cases.includes(c));
const customerHref = (key) => `#/zakaznik/${encodeURIComponent(key)}`;
const pageSearch = (q, what = 'na stránce') => h`<input type="search" name="q" value="${q}" placeholder="Hledat ${what}" aria-label="Hledat ${what}">`;
const hoursField = (v) => h`<label class="f"><span>Jak dlouho</span><select name="hours"><option value="0">obvykle (${String(S.settings.hours).replace('.', ',')} h)</option>${options([1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((n) => [n, `${String(n).replace('.', ',')} h`]), v)}</select></label>`;

const hrs = (n) => `${String(Math.round(n * 10) / 10).replace('.', ',')} h`;
/** Co na naplánovaném termínu nesedí: chybějící faktura od dodavatele a montér, který má volno. */
const troubles = (v, user = 0) => (CRM.planDone(v) || !v.plannedOn ? [] : [
  ...(CRM.kindOf(v) === 'montaz' && !CRM.hasFap(v) ? ['Ještě není faktura od dodavatele'] : []),
  ...CRM.awayCrew(S, v).filter(([u]) => !user || u.id === user).map(([u, a]) => `${u.name} má volno: ${CRM.AWAY[a.kind].toLowerCase()} do ${d(a.to)}`)]);
/** Volno montérů v daném dni. */
const awayTag = (user, day, name = '') => { const a = CRM.awayOn(S, user, day); return a ? h`<span class="away">${name}${CRM.AWAY[a.kind]}</span>` : ''; };
/** Upozornění na kolize termínu, když nějaké jsou. */
function clashNote(c) {
  const list = CRM.clashes(S, c);
  return h`${list.length ? h`<span class="clashnote">Kolize s: ${list.map((x, i) => h`${i ? ', ' : ''}<a href="#/z/${x.id}">${x.customer} v ${x.plannedTime}</a>`)}</span>` : ''}${troubles(c).map((t) => h`<span class="clashnote">${t}</span>`)}`;
}

function crewField(chosen) {
  const crew = S.users.filter((u) => u.installer && (u.active || chosen.includes(u.id)));
  return h`<fieldset class="pick"><legend>Montéři</legend><div class="people">${crew.map((u) => h`<label><input type="checkbox" name="users" value="${u.id}" ${chosen.includes(u.id) ? 'checked' : ''}><span>${badge(u)}${u.name}</span></label>`)}</div></fieldset>`;
}
/* ---------- Stránky ---------- */

const isInstaller = () => !CRM.isAdmin(S.users.find((u) => u.id === S.me));
const sees = (k) => CRM.sees(S, k);
/** Smí člověk na tuhle stránku? */
const mayOpen = (path) => !isInstaller() || ['', 'prace', 'vse'].includes(path) || (path === 'hormann' ? sees('objednavky') : Object.hasOwn(CRM.SEES, path) && sees(path));
/** Vykreslí jen se záznamy, které člověk smí vidět. Funkce nesmí data měnit. */
function scoped(draw) {
  if (sees('vsechny')) return draw();
  const all = S;
  S = { ...all, cases: all.cases.filter((c) => CRM.canSee(all, c)) };
  try { return draw(); } finally { S = all; }
}
const MONEY = /faktur|záloh|\bFA[PV]\b|cena|plat|hotovost/i;
/** Seznamy v menu: cesta → název. Vyřízené a hledání nad všemi jsou zvlášť. */
const PAGES = { poptavky: ['Poptávky', 'poptavka'], objednavky: ['Objednávky', 'zakazka'], hormann: ['Objednávky Hörmann', 'horrman'], vyrizene: ['Vyřízené', 'vyrizene'], vse: ['Hledání', 'hledat'] };
const listName = (path) => (path === 'vse' ? 'hledani' : path);
/** Ve kterém seznamu záznam právě je. */
const pathOf = (c) => (!CRM.isOpen(c) ? 'vyrizene' : !CRM.isOrder(c) ? 'poptavky' : c.hormann ? 'hormann' : 'objednavky');

/* Levé menu jde na počítači zúžit na ikony, prohlížeč si to pamatuje. */
const menuKey = 'crm-uzke-menu';
const menuBtn = h`<button class="fold-menu" data-do="menu">${icon('menu')}<span>Skrýt menu</span></button>`;
function applyMenu() {
  const small = localStorage.getItem(menuKey) === '1';
  document.body.classList.toggle('slim', small);
  // Bez popisků napoví název po najetí myší.
  app.querySelectorAll('.side a, .fold-menu').forEach((x) => {
    const label = [...x.childNodes].filter((n) => !n.matches?.('.count, .short, svg')).map((n) => n.textContent).join('').trim();
    if (x.matches('.fold-menu')) { x.title = small ? 'Zobrazit menu' : 'Skrýt menu'; x.setAttribute('aria-expanded', !small); x.querySelector('span').textContent = x.title; } else if (small && label) x.title = label;
    else if (!x.matches('.gear')) x.removeAttribute('title');
  });
}
const searchBar = (q, hint) => h`<form class="search" data-do="hledat" role="search">${icon('hledat')}<input type="search" name="q" value="${q}" placeholder="${hint}" aria-label="Hledat ve všech záznamech"></form>`;
const whoDialog = () => {
  const active = S.users.filter((u) => u.active);
  const pick = (u) => h`<button data-do="jsem" data-user="${u.id}" ${u.id === S.me ? raw('aria-current="true"') : ''}>${badge(u)}${u.name}</button>`;
  return h`<dialog id="kdo"><h2>Kdo teď s CRM pracuje?</h2><div class="choices">${active.filter(CRM.isAdmin).map(pick)}${active.filter((u) => !CRM.isAdmin(u)).map(pick)}</div>
    <p class="hint">Správce vidí celé CRM, montér svou práci a to, co mu správce zapne v Nastavení.</p>${closeBtn}</dialog>`;
};
const whoBtn = () => h`<a class="gear" href="#" data-open="kdo" title="Změnit, kdo s CRM pracuje">${icon('zakaznici')}<span>${S.users.find((u) => u.id === S.me).name}</span></a>`;

/** Montér má v menu svou práci a to, co mu správce zapnul. Dole se přepíná, kdo u zařízení je. */
function installerLayout(nav, content, q) {
  const more = [['poptavky', 'poptavka', 'Poptávky'], ['objednavky', 'zakazka', 'Objednávky'], ['hormann', 'horrman', 'Hörmann'], ['zakaznici', 'zakaznici', 'Zákazníci'], ['vyrizene', 'vyrizene', 'Vyřízené']].filter(([k]) => mayOpen(k));
  const cur = (k) => (nav === k ? raw('aria-current="page"') : '');
  const link = ([k, i, l], cls = '') => h`<a class="${cls}" href="#/${k}" ${cur(k)}>${icon(i)}${l}</a>`;
  return h`<header class="side">
    <a class="brand" href="#/"><img src="logo.png" width="176" height="40" alt="Firma Janů, přehled CRM"></a>
    <nav><a href="#/" ${nav === 'prace' ? raw('aria-current="page"') : ''}>${icon('servis')}Moje práce</a>${sees('kalendar') ? link(['kalendar', 'kalendar', 'Kalendář']) : ''}${more.map((x) => link(x, more.length > 1 ? 'desk' : ''))}${more.length > 1 ? h`<a class="mob" href="#" data-open="vice" ${more.some(([k]) => k === nav) ? raw('aria-current="page"') : ''}>${icon('vic')}Více</a>` : ''}</nav>
    ${whoBtn()}${menuBtn}</header>
  <div class="top">${searchBar(q, 'Hledat zákazníka, adresu, číslo…')}</div>${more.length > 1 ? h`<dialog id="vice"><h2>Více</h2><div class="choices">${more.map((x) => link(x))}</div>${closeBtn}</dialog>` : ''}${whoDialog()}
  <main><p class="flash" role="status" hidden></p>${content}</main>`;
}

function layout(nav, content, q = '') {
  if (isInstaller()) return installerLayout(nav, content, q);
  const cur = (k) => (nav === k ? raw('aria-current="page"') : '');
  const item = (k, short, cls = '') => h`<a class="${cls}" href="${href(k)}" ${cur(k)}>${icon(PAGES[k][1])}<span class="long">${k === 'hormann' ? 'Hörmann' : PAGES[k][0]}</span><span class="short">${short}</span><span class="count" title="Rozpracované">${CRM.search(S, k).length || ''}</span></a>`;
  const MORE = [['prace', 'servis', 'Práce montérů'], ['zakaznici', 'zakaznici', 'Zákazníci'], ['vyrizene', 'vyrizene', 'Vyřízené'], ['historie', 'historie', 'Historie'], ['nastaveni', 'vic', 'Nastavení']];
  return h`<header class="side">
    <a class="brand" href="#/"><img src="logo.png" width="176" height="40" alt="Firma Janů, přehled CRM"></a>
    <nav><a href="#/" ${cur('prehled')}>${icon('prehled')}Přehled</a>${item('poptavky', 'Poptávky')}${item('objednavky', 'Objednávky')}${item('hormann', 'Hörmann', 'desk')}<a href="#/kalendar" ${cur('kalendar')}>${icon('kalendar')}Kalendář</a>
      <a class="mob" href="#" data-open="vice" ${['hormann', ...MORE.map(([k]) => k)].includes(nav) ? raw('aria-current="page"') : ''}>${icon('vic')}Více</a></nav>
    <div class="lesser desk">${MORE.map(([k, i, l]) => h`<a href="#/${k}" ${cur(k)}>${icon(i)}${l}</a>`)}</div>${menuBtn}</header>
  <div class="top">${searchBar(q, 'Hledat ve všem: jméno, číslo, poznámka, faktura…')}
    <button class="btn primary" data-open="novy" aria-label="Nový záznam">${icon('plus')}<span>Nový záznam</span></button></div>
  <dialog id="novy"><h2>Co chcete založit?</h2><div class="choices"><a href="#/nova/poptavka">${icon('poptavka')}Poptávka</a><a href="#/nova/servis">${icon('servis')}Servis</a></div><p class="hint">Objednávku vytvoříte z hotové poptávky.</p>${closeBtn}</dialog>
  <dialog id="vice"><h2>Více</h2><div class="choices"><a href="#/hormann">${icon('horrman')}Objednávky Hörmann</a>${MORE.map(([k, i, l]) => h`<a href="#/${k}">${icon(i)}${l}</a>`)}</div>${closeBtn}</dialog>
  ${whoDialog()}<main><p class="flash" role="status" hidden></p>${content}</main>`;
}

/** Zvýrazní hledaná slova. Funguje i bez háčků, protože úprava textu nemění jeho délku. */
function mark(value, words) {
  const t = String(value ?? '');
  const low = CRM.fold(t);
  if (!words.length || low.length !== t.length) return t;
  const hit = new Array(t.length).fill(false);
  for (const w of words) for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + 1)) hit.fill(true, i, i + w.length);
  const out = [];
  for (let i = 0, k; i < t.length; i = k) {
    for (k = i; k < t.length && hit[k] === hit[i]; k++);
    out.push(hit[i] ? h`<mark>${t.slice(i, k)}</mark>` : t.slice(i, k));
  }
  return out;
}
/** Místa, kde se slovo našlo a která v řádku seznamu nejsou vidět. */
/** Místa, kde se slovo našlo a která v řádku seznamu nejsou vidět. */
function foundIn(c, words) {
  const shown = new Set(['Číslo', 'Založeno', 'Zákazník', 'Typ', 'Stav', 'Druh', 'Termín', 'Produkt']);
  const list = CRM.texts(S, c).filter(([where, t]) => !shown.has(where) && (sees('penize') || !MONEY.test(where)) && words.some((w) => CRM.fold(t).includes(w)));
  return [...new Map(list.map((x) => [x.join(), x])).values()].slice(0, 3).map(([where, t]) => {
    const at = Math.max(0, Math.min(...words.map((w) => CRM.fold(t).indexOf(w)).filter((i) => i >= 0)) - 40);
    return h`<span><b>${where}:</b> ${at ? '…' : ''}${mark(t.slice(at, at + 120), words)}${t.length > at + 120 ? '…' : ''}</span>`;
  });
}

const pill = (c) => { const [label, tone] = CRM.status(c); return h`<span class="pill ${tone}">${label}</span>`; };
const firstIcon = (c) => icon(c.items[0]?.category ?? 'ostatni');
/** Štítek zálohy: kolik má být a jestli je zaplacená. Kliknutím se to změní. */
const depositTag = (c) => (c.deposit && sees('penize') ? h`<button type="button" class="tagbtn dep ${c.deposit.paid ? 'paid' : ''}" data-deposit="${c.id}" title="${c.deposit.paid ? 'Zaplacená' : 'Zatím nezaplacená'}, kliknutím změníte">${c.deposit.paid ? icon('check') : icon('penize')}<span>${c.deposit.paid ? 'Záloha' : 'Čeká záloha'}${c.deposit.size ? ` ${c.deposit.size}` : ''}</span></button>` : '');
const claimTag = (c) => (c.claim ? h`<button type="button" class="rek" data-claim="${c.id}" title="${c.claim}">${icon('reklamace')}Reklamace</button>` : '');
/** Políčka na čísla faktur, stejná v seznamu i v detailu. U víc dodavatelů má každý své. */
const billInput = (c, kind, key, value, label) => h`<label class="bill ${value ? 'has' : ''}"><span>${label}</span><input data-bill="${kind}" data-row="${c.id}" data-key="${key}" value="${value}" maxlength="200" autocomplete="off" placeholder="${/^(FAP|FAV|Číslo)$/.test(label) ? 'číslo' : `${label}: číslo`}" title="${label}" aria-label="${label}, ${c.customer}"></label>`;
function fapInputs(c, long = false) {
  const keys = CRM.fapKeys(c);
  return keys.map((k) => billInput(c, 'fap', k, c.fap[k] ?? '', k && (long || keys.length > 1) ? supplierName(k) : long ? 'Číslo' : 'FAP'));
}
const favInput = (c, long = false) => billInput(c, 'fav', '', c.fav, long ? 'Číslo' : 'FAV');
const ticked = (on, label) => (on ? h`<span class="noid">${icon('check')}${label}</span>` : '');

/** Další krok jako tlačítko v řádku. Před uložením se zeptá, ať nevadí překliknutí. */
const NEXT = {
  poptavka: { zamerit: ['zamereno', 'Zaměřeno'], zamereno: ['nabidka', 'Nabídka hotová'], nabidka: ['vyrizeno', 'Vyřízeno'] },
  servis: { nevyrizeno: ['vyrizeno', 'Vyřízeno'] },
  zakazka: { nova: ['objednano', 'Objednáno'], objednano: ['fap', 'Faktura přijatá'], fap: ['hotovo', 'Montáž hotová'], hotovo: ['fav', 'Faktura vydaná'] },
};
function nextOf(c) {
  const next = CRM.isOpen(c) ? NEXT[c.section][CRM.stage(c)] : null;
  return next && ['fap', 'fav'].includes(next[0]) && !sees('penize') ? null : next;
}
function nextBtn(c) {
  const next = nextOf(c);
  if (!next) return '';
  return h`<button class="btn small" data-next="${c.id}" data-ask="1">${next[1]}</button>`;
}

const SORTS = {
  cislo: (c) => (CRM.isOrder(c) ? c.year * 1e6 + c.no : c.inqNo), zakaznik: (c) => CRM.fold(c.customer), termin: (c) => (c.plannedOn ? c.plannedOn + (c.plannedTime || '99') : ''),
  stav: (c) => (CRM.isOrder(c) ? ['nova', 'objednano', 'fap', 'hotovo', 'fav'].indexOf(CRM.stage(c)) : Object.keys(STEPS[c.section]).indexOf(c.state) + (c.section === 'servis' ? 5 : 0)), vyrizeno: (c) => c.closedOn,
};
function sorted(list, by) {
  const key = SORTS[by?.replace('-', '')];
  if (!key) return list;
  const dir = by[0] === '-' ? -1 : 1;
  // Prázdné hodnoty patří vždy na konec.
  return [...list].sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return (x === '') - (y === '') || (x < y ? -dir : x > y ? dir : 0);
  });
}
/** Seznam záznamů. orders = objednávky s čísly faktur, jinak poptávky a servis. */
function rows(cases, { orders = false, closed = false, head = null, words = [], selected = 0 } = {}) {
  const th = (k, label, cls) => h`<span class="${cls}">${(k && head?.(k, label)) || label}</span>`;
  return h`<div class="rows ${orders ? 'orders' : 'inquiries'} ${closed ? 'closed' : ''}">${head ? h`<div class="row rh" data-list>${th('cislo', 'Číslo, založeno', 'r-no')}${th('zakaznik', 'Zákazník', 'r-who')}${th('', orders ? 'Produkty, dodavatel' : 'Produkty', 'r-what')}
      ${orders ? h`${th('', 'Přijatá (FAP)', 'r-fap')}${th('', 'Vydaná (FAV)', 'r-fav')}` : ''}${th(closed ? 'vyrizeno' : 'termin', closed ? 'Vyřízeno' : 'Termín', 'r-when')}${th('stav', 'Stav', 'r-state')}${closed ? '' : th('', 'Další krok', 'r-go')}</div>` : ''}
    ${cases.map((c) => h`<div class="row ${c.cancelled ? 'off' : ''} ${c.id === selected ? 'sel' : ''}">
      <span class="r-no"><b>${mark(CRM.numberOf(c), words)}</b>${CRM.madeOn(c) ? h`<small title="Založeno ${fullDate(CRM.madeOn(c))}"><i>založeno </i>${fullDate(CRM.madeOn(c))}</small>` : ''}</span>
      <span class="r-who"><a class="open" href="#/z/${c.id}" ${c.id === selected ? raw('aria-current="true"') : ''}>${mark(c.customer, words)}</a>${town(c) ? h`<small>${mark(town(c), words)}</small>` : ''}${c.section === 'servis' ? h`<span class="kindtag">${icon('servis')}Servis</span>` : ''}${depositTag(c)}${claimTag(c)}</span>
      <span class="r-what">${firstIcon(c)}<span>${mark(goods(c) || c.description, words)}</span>${c.users.length ? h`<span class="r-crew">${people(c).map(badge)}</span>` : ''}${CRM.isOrder(c) && c.suppliers.length ? h`<span class="r-sup" title="Objednáno od dodavatele">${supplierTags(c, words)}</span>` : ''}</span>
      ${orders ? h`<span class="r-fap">${CRM.isOrder(c) && !c.cancelled ? h`${fapInputs(c)}${ticked(c.steps.fap && !CRM.fapCount(c), 'bez čísla')}` : ''}</span><span class="r-fav">${CRM.isOrder(c) && !c.cancelled ? h`${favInput(c)}${ticked(c.steps.fav && !c.fav, 'bez čísla')}` : ''}</span>` : ''}
      <span class="r-when">${closed ? d(c.closedOn) : c.plannedOn ? h`${d(c.plannedOn)} <small>${c.plannedTime}</small>` : ''}</span>
      <span class="r-state"><span class="st ${CRM.status(c)[1]}">${CRM.status(c)[0]}</span>${c.closeReason ? h`<small>${c.closeReason}</small>` : ''}</span>${closed ? '' : h`<span class="r-go">${nextBtn(c)}</span>`}
      ${words.length ? h`<span class="found">${foundIn(c, words)}</span>` : ''}</div>`)}</div>`;
}

/* ---------- Přehled ---------- */

function pageOverview() {
  if (!S.cases.length) return ['prehled', h`<div class="head"><h1>Přehled</h1></div><section class="card"><h2>Zkušební verze</h2><p>Vše, co zadáte, se ukládá jen v tomto prohlížeči. Nikdo jiný to nevidí a na jiném zařízení to nebude.</p>
      <div class="actions"><button class="btn primary" data-do="ukazka">Vložit ukázková data</button><a class="btn" href="#/nova/poptavka">Založit první poptávku</a></div></section>`];
  const box = (path) => h`<section class="card sumbox"><h2><a href="${href(path)}">${PAGES[path][0]}</a> <small>${CRM.search(S, path).length}</small></h2>${map(CRM.LISTS[path], (k, [label]) => {
    if (k === 'vse') return '';
    const n = CRM.search(S, path, { stav: k }).length;
    if (k === 'nova' && !n) return ''; // objednávka vzniká rovnou objednaná
    return h`<a class="${n ? '' : 'zero'}" href="${href(path, { stav: k })}"><span>${label}</span><b>${n}</b></a>`;
  })}</section>`;
  const live = S.cases.filter((c) => !c.deleted && CRM.isActive(c));
  const dated = CRM.allVisits(S).filter((c) => !CRM.planDone(c)).sort((a, b) => a.plannedOn.localeCompare(b.plannedOn) || byTime(a, b));
  const late = dated.filter((c) => c.plannedOn < today() && !CRM.visits(c).some((v) => v.plannedOn >= today() && !v.visitDone));
  const line = (c) => h`<a class="mini" href="#/z/${c.id}"><span class="mt">${c.plannedTime || '–'}</span><span class="mk k-${CRM.kindOf(c)}">${KINDS[CRM.kindOf(c)]}</span><b>${c.customer}</b><small>${[town(c), goods(c)].filter(Boolean).join(', ')}</small><span>${people(c).map(badge)}</span></a>`;
  const days = [...new Set(dated.map((c) => c.plannedOn).filter((x) => x >= today()))].slice(0, 4);
  const side = (title, list, text) => (list.length ? h`<section class="card sumlist"><h2>${title} <small>${list.length}</small></h2>${list.slice(0, 8).map((c) => h`<a href="#/z/${c.id}"><b>${c.customer}</b><small>${CRM.numberOf(c)}, ${text(c)}</small></a>`)}${list.length > 8 ? h`<p class="hint">a další ${list.length - 8}</p>` : ''}</section>` : '');
  return ['prehled', h`<div class="head"><h1>Přehled</h1></div>
    <div class="sums3">${box('poptavky')}${box('objednavky')}${box('hormann')}</div>
    <div class="over2"><div>${late.length ? h`<section class="card terms"><h2 class="bad">Po termínu</h2>${late.map((c) => h`<div class="lateday"><small>${d(c.plannedOn)}</small>${line(c)}</div>`)}</section>` : ''}
      <section class="card terms"><h2>Nejbližší termíny</h2>${days.length ? days.map((day) => h`<h3>${dayName(day)}</h3>${dated.filter((c) => c.plannedOn === day).map(line)}`) : h`<p class="empty">Nic není naplánováno. Datum je nepovinné, zadáte ho v detailu pod Realizace.</p>`}</section></div>
    <div>${side('Čeká se na zálohu', live.filter((c) => c.deposit && !c.deposit.paid), (c) => c.deposit.size || 'výše není zadaná')}${side('Reklamace', live.filter((c) => c.claim), (c) => c.claim)}</div></div>`];
}

/* ---------- Práce montéra ---------- */

/** Rozbalená je první nehotová práce a ty, které si montér otevřel sám. */
const openJobs = new Map();
/** Karty, nebo úsporný seznam. Volba se pamatuje v tomto zařízení. */
const workViewKey = 'crm-prace-pohled';
const workAsList = () => localStorage.getItem(workViewKey) === 'seznam';
function pageWork(q) {
  const own = isInstaller();
  const user = own ? (q.kdo === 'vsichni' && sees('vsechny') ? 0 : S.me) : Number(q.kdo) || 0;
  const kind = CRM.WORK[q.druh] ? q.druh : Object.keys(CRM.WORK).find((k) => CRM.work(S, k, user).length) ?? 'zamereni';
  const words = CRM.wordsOf(q.q);
  const list = CRM.work(S, kind, user);
  const path = own ? '' : 'prace';
  const todo = list.filter((c) => !c.mounted);
  const wait = list.filter((c) => c.mounted);
  const split3 = (cases) => [cases.filter((c) => c.plannedOn && c.plannedOn <= today()), cases.filter((c) => c.plannedOn > today()), cases.filter((c) => !c.plannedOn)];
  const whole = split3(todo);
  // Stránka jde přes všechny tři části v pořadí, jak jsou pod sebou. Číslo u nadpisu je vždy celkový počet.
  const [onPage, pager] = paged(whole.flat(), path, q);
  const [now, soon, free] = split3(onPage);
  const [waiting, waitPager] = paged(wait, path, q, 'hotove');
  const asList = workAsList();
  const part = (title, cases, total, first) => (cases.length ? h`<h2 class="wh2">${title} <small>${total.length}</small></h2>${asList ? jobRows(cases) : h`<div class="agenda">${cases.map((c, i) => jobCard(c, first && i === 0))}</div>`}` : '');
  return ['prace', h`<div class="head workhead"><h1>${own ? 'Moje práce' : 'Práce montérů'}</h1>
      <div class="seg viewseg" role="group" aria-label="Zobrazení">${[['', 'Karty'], ['seznam', 'Seznam']].map(([v, l]) => h`<button type="button" data-do="pracepohled" data-view="${v}" ${(v === 'seznam') === asList ? raw('aria-current="true"') : ''}>${l}</button>`)}</div>
      ${own && !sees('vsechny') ? '' : own ? h`<div class="seg"><a href="${href('', { druh: kind })}" ${user ? raw('aria-current="true"') : ''}>Moje</a><a href="${href('', { druh: kind, kdo: 'vsichni' })}" ${user ? '' : raw('aria-current="true"')}>Všechny</a></div>`
    : h`<form class="filters" data-do="filtr" data-path="prace" data-auto><input type="hidden" name="druh" value="${kind}"><select name="kdo" aria-label="Montér"><option value="">Všichni montéři</option>${options(S.users.filter((u) => u.installer && u.active).map((u) => [u.id, u.name]), q.kdo)}</select></form>`}</div>
    <nav class="worktabs" aria-label="Druh práce">${map(CRM.WORK, (k, [label]) => h`<a class="k-${k}" href="${href(path, { druh: k, kdo: q.kdo })}" ${k === kind ? raw('aria-current="true"') : ''}><b>${CRM.work(S, k, user).filter((c) => !c.mounted).length}</b>${label}</a>`)}</nav>
    ${user ? h`<p class="hint">Jsou tu i práce, které zatím nemají žádného montéra.</p>` : ''}
    ${whole[0].length > 1 ? h`<p class="dayacts">${dayRoute(whole[0])}</p>` : ''}
    ${part('Dnes a po termínu', now, whole[0], true)}${part('Domluvený termín', soon, whole[1], !now.length)}${part('Bez termínu', free, whole[2], !now.length && !soon.length)}${pager}
    ${list.length ? '' : h`<p class="empty">${{ zamereni: 'Nic tu není. Objeví se tu poptávky ve stavu Zaměřit.', montaz: 'Nic tu není. Objednávka sem přijde, jakmile je zapsaná přijatá faktura od dodavatele.', servis: 'Nic tu není. Objeví se tu nevyřízené servisy a opravy.' }[kind]}</p>`}
    ${wait.length ? h`<details class="donejobs" data-fold="hotove" ${folds.get('hotove') ? 'open' : ''}><summary>Hotovo, čeká na vydanou fakturu <small>${wait.length}</small></summary>${asList ? jobRows(waiting) : h`<div class="agenda">${waiting.map((c) => jobCard(c, false))}</div>`}${waitPager}</details>` : ''}`];
}
/** Dnešní práce jako jedna trasa v mapách. */
function dayRoute(list) {
  const stops = [...new Set(list.map((c) => c.address).filter(Boolean))];
  if (stops.length < 2) return '';
  const last = stops.pop();
  return h`<a class="btn small" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(last)}&waypoints=${encodeURIComponent(stops.slice(0, 9).join('|'))}">${icon('navigace')}Trasa dne</a>`;
}
const DONE_WORD = { zamereni: 'Zaměřeno', montaz: 'Hotovo', servis: 'Vyřízeno' };
/** Seznam pro montéra: kdy, kdo a kde, telefon, co a jak. Zbytek je v detailu. */
const jobRows = (cases) => h`<div class="jrows">${cases.map((c) => {
  const note = notesOf(c)[0];
  return h`<article class="jr" data-case="${c.id}">
    <span class="jr-when">${c.plannedOn ? h`<b>${d(c.plannedOn)}</b> ${c.plannedTime}` : h`<small>bez termínu</small>`}</span>
    <span class="jr-who"><a class="jr-name" href="#/z/${c.id}">${c.customer}</a>${people(c).map(badge)}${c.address ? h`<a class="jr-adr" target="_blank" rel="noopener noreferrer" href="${routeLink(c)}" title="Navigovat">${c.address}</a>` : h`<small>bez adresy</small>`}</span>
    <span class="jr-tel">${c.phone ? h`<a href="${phoneLink(c)}">${icon('telefon')}${c.phone}</a>` : ''}</span>
    <div class="jr-what">${c.items.map((it) => h`<p><b>${CRM.productName(it)}</b>${[it.note, it.note2].filter(Boolean).map((x) => h` <span class="text">${x}</span>`)}</p>`)}${!c.items.length && c.description ? h`<p class="text">${c.description}</p>` : ''}
      ${c.claim ? h`<p class="text jr-claim">Reklamace: ${c.claim}</p>` : ''}${note ? h`<p class="text jr-note">${note.text}</p>` : ''}</div>
    <span class="jr-do">${c.mounted ? h`<span class="pill done">Hotovo</span>` : h`<button class="btn" data-next="${c.id}" data-ask="1">${icon('check')}${DONE_WORD[CRM.kindOf(c)]}</button>`}</span></article>`;
})}</div>`;
const notesOf = (c) => c.events.filter((e) => e.kind === 'poznamka');
/** Všechny poznámky od nejnovější. Když je jich moc, starší se rozbalí kliknutím. */
function noteList(c) {
  const line = (n) => h`<p class="text">${n.text} <small>${S.users.find((u) => u.id === n.user)?.name}, ${d(n.at)}</small></p>`;
  const all = notesOf(c);
  const top = all.length > 6 ? all.slice(0, 5) : all;
  return h`${top.map(line)}${all.length > top.length ? h`<details><summary>Zobrazit starší poznámky (${all.length - top.length})</summary>${all.slice(top.length).map(line)}</details>` : ''}`;
}
function jobCard(c, first) {
  const kind = CRM.kindOf(c);
  const shots = (k, label) => h`<div class="shots"><form class="addphoto" data-do="fotky" data-row="${c.id}" data-item="0" data-kind="${k}" data-auto><label>${icon('foto')}${label}<input type="file" accept="image/*" multiple aria-label="Přidat foto ${label.toLowerCase()}"></label></form>
    ${c.photos.filter((p) => p.kind === k).map((p) => photoThumb(p))}</div>`;
  return h`<details class="job k-${kind} ${c.mounted ? 'done' : ''}" data-case="${c.id}" ${openJobs.get(c.id) ?? first ? 'open' : ''}>
    <summary><span class="jtime">${c.plannedOn ? h`<b>${d(c.plannedOn)}</b>` : ''}<small>${c.plannedOn ? c.plannedTime || 'bez času' : 'bez termínu'}</small></span>
      <span class="jwho"><strong>${c.customer}</strong><small>${c.address || 'bez adresy'}</small><small class="jkind">${goods(c)}</small></span><span class="jcrew">${people(c).map(badge)}</span>
      ${c.mounted ? h`<span class="pill done">Hotovo</span>` : ''}</summary>
    <div class="jobbody"><div class="jinfo">${clashNote(c)}${c.contact ? h`<p>Kontakt: ${c.contact}</p>` : ''}
      ${c.claim ? h`<p class="text claimsay"><b>Reklamace:</b> ${c.claim}</p>` : ''}${c.description ? h`<p class="text say">${c.description}</p>` : ''}
      ${c.items.length ? h`<ul class="parts">${c.items.map((it) => h`<li><span><b>${CRM.productName(it)}</b>${it.note ? h`<small class="text">${it.note}</small>` : ''}${it.note2 ? h`<small class="text">${it.note2}</small>` : ''}</span>${photosPlain(c, it.id)}</li>`)}</ul>` : ''}
      ${notesOf(c).length ? h`<div class="say">${noteList(c)}</div>` : ''}
      <form class="notebox" data-do="poznamka" data-row="${c.id}"><input name="text" required maxlength="3000" aria-label="Nová poznámka" placeholder="Poznámka z místa"><button class="btn">Přidat</button></form></div>
    <div class="jacts"><div class="big2">${c.phone ? h`<a class="btn" href="${phoneLink(c)}">${icon('telefon')}Zavolat</a>` : ''}${c.address ? h`<a class="btn" target="_blank" rel="noopener noreferrer" href="${routeLink(c)}">${icon('navigace')}Navigovat</a>` : ''}</div>
      <div class="pair">${shots('pred', 'Foto před')}${shots('po', 'Foto po')}</div>
      ${c.mounted ? h`<p class="hint">Z montáží zmizí, jakmile kancelář doplní číslo vydané faktury.</p>` : h`<button class="btn primary jdone" data-next="${c.id}">${icon('check')}${DONE_WORD[kind]}</button>`}
      <div class="jmore">${c.mounted ? h`<button class="link" data-do="montovano" data-row="${c.id}" data-on="">Ještě není hotovo</button>` : h`<button class="link" data-plan="${c.id}">${c.plannedOn ? 'Změnit termín' : 'Zadat termín'}</button>`}
        <a class="link" href="#/z/${c.id}">Celý záznam ${CRM.numberOf(c)}</a></div></div></div></details>`;
}

/* ---------- Kalendář ---------- */

const byTime = (a, b) => (a.plannedTime || '99').localeCompare(b.plannedTime || '99');


/** Proč se záznam nedá v kalendáři přesunout. Prázdné, když to jde. */
const lockedWhy = (c) => (CRM.planDone(c) ? `${c.customer}: práce je hotová, termín už se nemění. Kdyby hotová nebyla, vraťte krok zpět v detailu.` : c.day ? `${c.customer}: práce na víc dní. Přesuňte její první den, ostatní se posunou s ním.` : '');
const dragBits = (c, from) => h`data-from="${from}" data-place="${CRM.place(c)}" draggable="true" ${lockedWhy(c) ? h`data-locked="${lockedWhy(c)}"` : ''}`;
function calEvent(c, from) {
  const kind = CRM.kindOf(c);
  const done = CRM.planDone(c);
  const bad = troubles(c, from); // v řádku montéra jen jeho volno
  return h`<a class="ev k-${kind} ${done ? 'done' : ''} ${CRM.clashes(S, c).length ? 'clash' : ''} ${bad.length ? 'trouble' : ''}" href="#/z/${c.id}" data-plan="${c.id}" ${dragBits(c, from)} title="${KINDS[kind]}: ${c.customer}, ${goods(c) || c.description}${bad.map((t) => `. ${t}`).join('')}">
    <span><b>${c.plannedTime || KINDS[kind]}</b>${c.plannedTime ? h`<small>${KINDS[kind]}</small>` : ''}</span><strong>${c.customer}</strong><span class="evcrew">${people(c).map(badge)}</span><small class="where">${[town(c), goods(c)].filter(Boolean).join(', ')}</small>${bad.length ? h`<small class="evbad">${CRM.awayCrew(S, c).some(([u]) => !from || u.id === from) ? 'Má volno' : 'Chybí faktura'}</small>` : ''}</a>`;
}
const CAL_VIEWS = { den: 'Den', tyden: 'Týden', dva: '14 dní', mesic: 'Měsíc' };
const calKey = 'crm-kalendar';
/* Filtr kalendáře platí, dokud ho člověk nezruší. Prázdný výběr znamená všechno, montér 0 je „bez montéra“. */
const CAL_STATES = { otevrene: ['Nehotové', (c) => !CRM.planDone(c)], hotove: ['Hotové', CRM.planDone], kolize: ['Jen s kolizí', (c) => CRM.clashes(S, c).length > 0], potize: ['Chybí faktura nebo montér', (c) => troubles(c).length > 0], bezcasu: ['Bez času', (c) => !c.plannedTime] };
const axisKey = 'crm-kalendar-osa'; // „dny“ = dny v řádcích, montéři ve sloupcích
const DAY_HOURS = 8;
const hoursOf = (list) => list.reduce((sum, c) => sum + (c.plannedHours || S.settings.hours), 0);
/** Vytížení za den: počet zakázek, hodiny a pruh, který je plný při osmi hodinách. */
function loadBar(list) {
  const n = hoursOf(list);
  return h`<span class="loadbar ${n > DAY_HOURS ? 'over8' : n > DAY_HOURS * 0.75 ? 'full' : ''}" title="${list.length}× práce, ${hrs(n)} z ${DAY_HOURS} h"><b>${list.length}×</b> ${hrs(n)}<i style="--w:${Math.min(100, Math.round((n / DAY_HOURS) * 100))}%"></i></span>`;
}
const dayMonth = (day) => `${Number(day.slice(8))}. ${Number(day.slice(5, 7))}.`; // do hlaviček sloupců bez roku
const calPanelKey = 'crm-kalendar-panel';
/** Panel s filtry: dokud si člověk nevybere, je na počítači otevřený a na mobilu skrytý. */
const calPanel = () => (localStorage.getItem(calPanelKey) ?? (matchMedia('(min-width:1021px)').matches ? 'ano' : 'ne')) === 'ano';
const calFilterKey = 'crm-kalendar-filtr';
function calFilter() {
  let f = {};
  try { f = JSON.parse(localStorage.getItem(calFilterKey)) ?? {}; } catch { /* poškozený zápis se bere jako prázdný */ }
  return { kdo: (f.kdo ?? []).filter((id) => id === '0' || S.users.some((u) => String(u.id) === id)), kat: f.kat ?? [], druh: f.druh ?? [], stav: f.stav ?? '' };
}
const HOUR = 60; // výška jedné hodiny na ose v pixelech
const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** Den po hodinách. columns: [montér nebo null, jeho termíny]. Záznam jde přetáhnout na jinou hodinu i k jinému montérovi. */
function timeline(day, columns) {
  const spans = columns.map(([u, list]) => [u, list.filter((c) => c.plannedTime).map((c) => {
    const from = minutes(c.plannedTime);
    return { c, from, to: Math.min(1440, from + Math.round((c.plannedHours || S.settings.hours) * 60)) };
  }).sort((a, b) => a.from - b.from), list.filter((c) => !c.plannedTime)]);
  const all = spans.flatMap(([, list]) => list);
  const [low, high] = [420, 1020]; // aspoň od 7 do 17
  const start = Math.floor(Math.min(low, ...all.map((x) => x.from)) / 60) * 60;
  const end = Math.ceil(Math.max(high, ...all.map((x) => x.to)) / 60) * 60;
  const y = (m) => `${(m - start) / 60 * HOUR}px`;
  const wide = columns.length === 1;
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  const event = (u) => ({ c, from, to, lane, lanes }) => {
    const bad = troubles(c);
    return h`<a class="ev te k-${CRM.kindOf(c)} ${CRM.planDone(c) ? 'done' : ''} ${CRM.clashes(S, c).length ? 'clash' : ''} ${to - from < 45 ? 'low' : ''}" style="top:${y(from)};height:${(to - from) / 60 * HOUR - 2}px;left:${lane / lanes * 100}%;width:${100 / lanes}%" href="#/z/${c.id}" data-plan="${c.id}" ${dragBits(c, u?.id ?? 0)}
      title="${clock(from)} až ${clock(to)}, ${KINDS[CRM.kindOf(c)]}: ${c.customer}, ${c.address}${bad.map((t) => `. ${t}`).join('')}"><span><b>${clock(from)}–${clock(to % 1440)}</b><small>${KINDS[CRM.kindOf(c)]}</small></span><strong>${c.customer}</strong><small class="where">${wide ? c.address : town(c)}</small>${bad.length ? h`<small class="evbad">${bad[0]}</small>` : ''}</a>`;
  };
  const column = ([u, list]) => {
    // Souběžné práce vedle sebe, mezi nimi je vidět volno.
    const ends = [];
    const gaps = [];
    let group = [];
    let last = 0;
    const close = () => group.forEach((x) => { x.lanes = ends.length; });
    for (const x of list) {
      if (x.from >= last) {
        if (last && x.from - last >= 30) gaps.push([last, x.from]);
        close();
        group = [];
        ends.length = 0;
      }
      const free = ends.findIndex((e) => e <= x.from);
      x.lane = free < 0 ? ends.length : free;
      ends[x.lane] = x.to;
      group.push(x);
      last = Math.max(last, x.to);
    }
    close();
    return h`<div class="tcol ${u || list.length ? '' : 'idle'}" data-day="${day}" data-user="${u?.id ?? 0}" data-start="${start}" data-end="${end}" style="height:${y(end)}">${gaps.map(([a, b]) => h`<span class="tgap" style="top:${y(a)};height:${y(start + b - a)}">volno ${hrs((b - a) / 60)}</span>`)}${list.map(event(u))}</div>`;
  };
  const hours = Array.from({ length: (end - start) / 60 + 1 }, (_, i) => start + i * 60);
  const idle = (i) => (spans[i][1].length || spans[i][2].length || wide ? '' : 'idle');
  const untimed = spans.some(([, , list]) => list.length);
  return h`<div class="tline ${wide ? 'one' : ''}" style="--n:${columns.length};--busy:${Math.max(1, spans.filter((x, i) => !idle(i)).length)};--h:${HOUR}px">
    <div class="trow thead"><span></span>${columns.map(([u, list], i) => h`<div class="dropday ${idle(i)}" data-day="${day}" data-user="${u?.id ?? 0}">${u ? h`<a href="${href('prace', { kdo: u.id })}" title="Otevřít práci montéra">${badge(u)}<b>${u.name}</b></a>` : h`<b>Bez montéra</b>`}${u ? awayTag(u.id, day) : ''}${list.length ? loadBar(list) : h`<small>nic</small>`}</div>`)}</div>
    ${untimed ? h`<div class="trow tfree"><span>Bez času</span>${spans.map(([u, , list], i) => h`<div class="dropday ${idle(i)}" data-day="${day}" data-user="${u?.id ?? 0}">${list.map((c) => h`<a class="ev k-${CRM.kindOf(c)} ${CRM.planDone(c) ? 'done' : ''}" href="#/z/${c.id}" data-plan="${c.id}" ${dragBits(c, u?.id ?? 0)}><strong>${c.customer}</strong><small class="where">${wide ? c.address : town(c)}</small></a>`)}</div>`)}</div>` : ''}
    <div class="trow tbody"><div class="thours" style="height:${y(end)}">${hours.slice(0, -1).map((m) => h`<span style="top:${y(m)}">${m / 60}:00</span>`)}</div>${spans.map((x, i) => h`<div class="twrap ${idle(i)}">${column(x)}</div>`)}
      ${day === today() ? h`<i class="tnow" data-start="${start}" data-end="${end}" style="top:${y(now)}" ${now < start || now > end ? 'hidden' : ''}></i>` : ''}</div></div>`;
}
/* Čára aktuálního času se posouvá i bez překreslení. */
setInterval(() => {
  const line = document.querySelector('.tnow');
  if (!line) return;
  const now = new Date().getHours() * 60 + new Date().getMinutes();
  line.style.top = `${(now - line.dataset.start) / 60 * HOUR}px`;
  line.hidden = now < line.dataset.start || now > line.dataset.end;
}, 60000);

function trayCard(c) {
  return h`<a class="ev pcard k-${CRM.kindOf(c)}" href="#/z/${c.id}" data-plan="${c.id}" ${dragBits(c, 0)} title="${c.customer}, ${c.address}, ${goods(c) || c.description}"><strong>${c.customer}</strong>
    <small class="where">${[town(c), goods(c) || c.description].filter(Boolean).join(', ')}</small></a>`;
}
/** Panel vedle kalendáře: co ještě nemá datum, podle druhu práce. */
function planTray(wait, held) {
  const groups = [['zamereni', 'Zaměřit'], ['montaz', 'Montáž'], ['servis', 'Servis, opravy']];
  const open = folds.get('tray') ?? !matchMedia('(max-width:760px)').matches;
  return h`<details class="tray" data-fold="tray" ${open ? 'open' : ''}><summary>Bez data <small>${wait.length}</small></summary><div>
    ${wait.length ? '' : h`<p class="empty">Všechno už má datum.</p>`}
    ${groups.map(([k, label]) => {
      const list = wait.filter((c) => CRM.kindOf(c) === k);
      return list.length ? h`<section><h3>${label} <small>${list.length}</small></h3>${list.map(trayCard)}</section>` : '';
    })}
    ${held.length ? h`<details data-fold="tray-held" ${folds.get('tray-held') ? 'open' : ''}><summary>Čeká na fakturu dodavatele <small>${held.length}</small></summary>${held.map(trayCard)}</details>` : ''}</div></details>`;
}

function pageCalendar(q) {
  const view = CAL_VIEWS[localStorage.getItem(calKey)] ? localStorage.getItem(calKey) : 'tyden';
  const byDay = localStorage.getItem(axisKey) === 'dny';
  const day0 = /^\d{4}-\d\d-\d\d$/.test(q.den) ? q.den : today();
  const first = `${day0.slice(0, 7)}-01`; // první den měsíce
  const start = view === 'den' ? day0 : CRM.monday(view === 'mesic' ? first : day0);
  const end = view === 'mesic' ? addDays(CRM.monday(addDays(CRM.addMonths(first, 1), -1)), 6) : addDays(start, { den: 0, dva: 13 }[view] ?? 6);
  const days = [];
  for (let x = start; x <= end; x = addDays(x, 1)) days.push(x);
  const weeks = days.filter((x, i) => i % 7 === 0).map((x, i) => days.slice(i * 7, i * 7 + 7));
  const step = (n) => (view === 'mesic' ? CRM.addMonths(first, n) : addDays(start, n * days.length));
  const title = view === 'mesic' ? new Date(`${first}T12:00`).toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' }) : view === 'den' ? dayName(start) : `${d(start)} – ${d(end)}`;
  const f = calFilter();
  const words = CRM.wordsOf(q.q);
  const hits = new Set(words.length ? CRM.search(S, 'hledani', { q: q.q }).map((c) => c.id) : []);
  const what = (c) => (!words.length || hits.has(c.id)) && (!f.kat.length || c.items.some((i) => f.kat.includes(i.category))) && (!f.druh.length || f.druh.includes(CRM.kindOf(c)));
  const who = (c) => !f.kdo.length || (c.users.length ? c.users.some((id) => f.kdo.includes(String(id))) : f.kdo.includes('0'));
  const inRange = CRM.allVisits(S).filter((c) => c.plannedOn >= start && c.plannedOn <= end).sort(byTime);
  const cases = inRange.filter((c) => what(c) && who(c) && (!f.stav || CAL_STATES[f.stav][1](c)));
  const active = words.length || f.kdo.length || f.kat.length || f.druh.length || f.stav;
  // Nalezené mimo zobrazené dny, ať hledání nekončí prázdným kalendářem.
  const elsewhere = words.length ? CRM.allVisits(S).filter((c) => hits.has(c.id) && (c.plannedOn < start || c.plannedOn > end)).sort((a, b) => (a.plannedOn < today()) - (b.plannedOn < today()) || a.plannedOn.localeCompare(b.plannedOn)).slice(0, 8) : [];
  const crew = S.users.filter((u) => (u.installer && u.active) || inRange.some((c) => c.users.includes(u.id)));
  const rows = [...crew.map((u) => [u.id, (c) => c.users.includes(u.id), u]), [0, (c) => !c.users.length, null]].filter(([id]) => !f.kdo.length || f.kdo.includes(String(id)));
  const wait = S.cases.filter((c) => CRM.needsPlan(c) && what(c));
  const offDuty = (day) => crew.filter((u) => !f.kdo.length || f.kdo.includes(String(u.id))).map((u) => awayTag(u.id, day, `${u.name}: `));
  const pairs = [...new Map(cases.flatMap((c) => CRM.clashes(S, c).map((x) => (x.id > c.id ? [c, x] : [x, c]))).map((x) => [`${x[0].id}-${x[1].id}`, x])).values()];
  const short = (day) => new Date(`${day}T12:00`).toLocaleDateString('cs-CZ', { weekday: 'short' });
  const tray = planTray(wait, S.cases.filter((c) => !c.deleted && !c.plannedOn && CRM.isOrder(c) && CRM.isOpen(c) && !CRM.hasFap(c) && !c.mounted && what(c)));
  // Filtry jsou v panelu vedle kalendáře. Skrytý panel připomíná počet zapnutých filtrů na tlačítku.
  const side = calPanel();
  const used = f.kdo.length + f.kat.length + f.druh.length + [f.stav, words.length].filter(Boolean).length;
  const check = (k, v, label) => h`<button type="button" class="tick" role="checkbox" data-do="kalfiltr" data-key="${k}" data-value="${v}" aria-checked="${f[k].includes(String(v))}">${label}</button>`;
  const axis = (v, label) => h`<button type="button" class="tick one" role="radio" data-do="osa" data-axis="${v}" aria-checked="${byDay === (v === 'dny')}">${label}</button>`;
  const panel = side ? h`<aside class="calside" id="kalfiltry" aria-label="Filtry kalendáře"><header><b>Filtry</b>${active ? h`<small>${cases.length} z ${inRange.length}</small><button type="button" class="link" data-do="kalzrusit">Zrušit</button>` : ''}</header>
      <form class="filters" data-do="filtr" data-path="kalendar" data-auto><input type="hidden" name="den" value="${q.den}">${pageSearch(q.q, 'v kalendáři')}</form>
      <div role="group" aria-label="Montéři"><h3>Montéři</h3>${crew.map((u) => check('kdo', u.id, h`${badge(u)}${u.name}`))}${check('kdo', 0, 'Bez montéra')}</div>
      <div role="group" aria-label="Typ výrobku"><h3>Typ výrobku</h3>${map(CATEGORIES, (k, l) => check('kat', k, h`${icon(k)}${l}`))}</div>
      <div role="group" aria-label="Druh práce"><h3>Druh práce</h3>${['montaz', 'servis', 'zamereni'].map((k) => check('druh', k, h`<i class="k-${k}"></i>${KINDS[k]}`))}</div>
      <form data-do="kalvyber" data-auto><h3>Stav</h3><select name="stav" aria-label="Stav" class="${f.stav ? 'set' : ''}"><option value="">Jakýkoli stav</option>${options(map(CAL_STATES, (k, [l]) => [k, l]), f.stav)}</select></form><button type="button" class="btn primary mob" data-do="kalpanel">Zobrazit kalendář</button></aside>` : '';
  return ['kalendar', h`<div class="calhead"><div class="seg"><a href="${href('kalendar', { den: step(-1), q: q.q })}" aria-label="Předchozí období">‹</a><a href="${href('kalendar', { q: q.q })}">Dnes</a><a href="${href('kalendar', { den: step(1), q: q.q })}" aria-label="Další období">›</a></div>
      <h1>Kalendář <small>${title}</small></h1>
      <button type="button" class="btn small calpanel" data-do="kalpanel" aria-expanded="${side}" aria-controls="kalfiltry">${side ? 'Skrýt filtry' : h`Filtry${used ? h`<span class="num" title="Zapnuté filtry">${used}</span>` : ''}`}</button>
      <div class="seg">${map(CAL_VIEWS, (k, l) => h`<button data-do="kalendar" data-view="${k}" ${k === view ? raw('aria-pressed="true"') : ''}>${l}</button>`)}</div>
      <details class="dots"><summary aria-label="Další možnosti" title="Další možnosti">${DOTS}</summary><div>
        <button type="button" data-print="${days.includes(today()) ? today() : start}" data-kind="${view === 'den' ? 'den' : 'tyden'}" data-who="${f.kdo.length === 1 && f.kdo[0] !== '0' ? f.kdo[0] : ''}">Vytisknout</button><button type="button" data-away>Volno montérů</button>
        ${view === 'den' ? '' : h`<div class="calaxis" role="radiogroup" aria-label="Zobrazení"><h3>Zobrazení</h3>${axis('', view === 'mesic' ? 'Mřížka' : 'Montéři v řádcích')}${axis('dny', 'Dny v řádcích')}</div>`}</div></details></div>
    ${elsewhere.length ? h`<p class="elsewhere">V jiných dnech: ${elsewhere.map((c, i) => h`${i ? ', ' : ''}<a href="${href('kalendar', { den: c.plannedOn, q: q.q })}">${c.customer} ${d(c.plannedOn)}</a>`)}</p>` : ''}
    ${pairs.length ? h`<details class="clashes" ${pairs.length < 4 && view !== 'den' ? 'open' : ''}><summary>Kolize časů: ${pairs.length}</summary>${pairs.sort((a, b) => a[0].plannedOn.localeCompare(b[0].plannedOn)).map(([a, b]) => h`<p>${dayName(a.plannedOn)}, ${people(a).filter((u) => b.users.includes(u.id)).map((u) => u.name).join(', ')}: <a href="#/z/${a.id}" data-plan="${a.id}">${a.customer} ${a.plannedTime}</a> a <a href="#/z/${b.id}" data-plan="${b.id}">${b.customer} ${b.plannedTime}</a></p>`)}</details>` : ''}
    <div class="planner ${side ? 'withside' : ''}">${panel}${tray}<div class="plancal">
    ${view === 'den' ? timeline(start, rows.map(([id, test, u]) => [u, cases.filter(test)]).filter(([u, own]) => u || own.length)) : byDay ? h`<div class="cal days ${rows.length > 8 ? 'wide' : ''}" style="--n:${rows.length}"><div class="dr ch"><span></span>${rows.map(([id, test, u]) => { const own = cases.filter(test); return u
      ? h`<a href="${href('prace', { kdo: id })}" title="Otevřít práci montéra">${badge(u)}<span><b>${u.name}</b><small>${own.length}×, ${hrs(hoursOf(own))}</small></span></a>` : h`<span><b>Bez montéra</b><small>${own.length}×</small></span>`; })}</div>
      ${days.map((day) => h`<div class="dr ${day === today() ? 'today' : ''} ${[0, 6].includes(new Date(`${day}T12:00`).getDay()) ? 'weekend' : ''} ${day !== start && days.indexOf(day) % 7 === 0 ? 'newweek' : ''}"><div class="dayname"><b>${short(day)} ${dayMonth(day)}</b></div>
        ${rows.map(([id, test]) => { const own = cases.filter((c) => c.plannedOn === day && test(c)); return h`<div class="cell" data-day="${day}" data-user="${id}">${id ? awayTag(id, day) : ''}${own.length && id ? loadBar(own) : ''}${own.map((c) => calEvent(c, id))}</div>`; })}</div>`)}</div>`
    : view === 'mesic' ? h`<div class="cal month"><div class="mr ch">${weeks[0].map((day) => h`<span>${short(day)}</span>`)}</div>${weeks.map((week) => h`<div class="mr">${week.map((day) => {
      const list = cases.filter((c) => c.plannedOn === day);
      return h`<div class="cell ${day === today() ? 'now' : ''} ${day.slice(0, 7) === first.slice(0, 7) ? '' : 'other'}" data-day="${day}" data-user="0"><button class="dayno" data-do="kalendar" data-view="tyden" data-day="${day}" title="Otevřít týden">${Number(day.slice(8))}</button>${offDuty(day)}
        ${list.length <= 4 ? list.map((c) => calEvent(c, 0)) : rows.map(([id, test, u]) => {
          const own = list.filter(test);
          return own.length ? h`<a class="load ${own.some((c) => CRM.clashes(S, c).length) ? 'clash' : ''}" href="${id ? href('kalendar', { den: day }) : '#/kalendar'}" title="${own.map((c) => `${c.plannedTime} ${c.customer}`.trim()).join(', ')}">${u ? badge(u) : ''}<span>${u ? '' : 'Bez montéra: '}${own.length}× ${own.find((c) => c.plannedTime)?.plannedTime ? `od ${own.find((c) => c.plannedTime).plannedTime}` : ''}</span></a>` : '';
        })}</div>`;
    })}</div>`)}</div>` : [days].map((week) => h`<div class="cal ${view === 'dva' ? 'two' : cases.some((c) => [0, 6].includes(new Date(`${c.plannedOn}T12:00`).getDay()) && week.includes(c.plannedOn)) ? 'we' : ''}"><div class="cr ch"><span></span>${week.map((day) => h`<span class="${day === today() ? 'now' : ''}"><button class="dayto" data-do="kalendar" data-view="den" data-day="${day}" title="Otevřít den po hodinách">${short(day)} <b>${dayMonth(day)}</b></button></span>`)}</div>
      ${rows.map(([id, test, u]) => h`<div class="cr">${u ? h`<a class="who" href="${href('prace', { kdo: id })}" title="Otevřít práci montéra">${badge(u)}<span>${u.name}</span></a>` : h`<span class="who none">Bez montéra</span>`}
        ${week.map((day) => h`<div class="cell ${day === today() ? 'now' : ''}" data-day="${day}" data-user="${id}">${id ? awayTag(id, day) : ''}${cases.filter((c) => c.plannedOn === day && test(c)).map((c) => calEvent(c, id))}</div>`)}</div>`)}</div>`)}
    <div class="callist">${view === 'den' ? '' : days.map((day) => {
      const list = cases.filter((c) => c.plannedOn === day);
      if (!list.length && view !== 'tyden' && !crew.some((u) => CRM.awayOn(S, u.id, day))) return '';
      return h`<h2 class="${day === today() ? 'now' : ''}"><button class="link" data-do="kalendar" data-view="den" data-day="${day}">${dayName(day)}</button></h2>${offDuty(day)}${list.length ? h`<p class="loads">${crew.map((u) => [u, list.filter((c) => c.users.includes(u.id))]).filter(([u, own]) => own.length && (!f.kdo.length || f.kdo.includes(String(u.id)))).map(([u, own]) => h`<span>${badge(u)}${loadBar(own)}</span>`)}</p>` : ''}${list.length ? list.map((c) => h`<div class="calrow">${calEvent(c, 0)}<span>${people(c).map(badge)}</span></div>`) : h`<p class="empty">Nic naplánovaného</p>`}`;
    })}${cases.length || view === 'tyden' || view === 'den' ? '' : h`<p class="empty">V tomto období není nic naplánováno.</p>`}</div>
    ${view === 'den' ? h`<p class="legend"><small><span class="drag">Přetažením změníte hodinu i montéra. </span>Kliknutím změníte čas, délku a montéry. Kde není zadaná délka, počítá se ${hrs(S.settings.hours)}.</small></p>` : h`<p class="legend"><small class="drag">Termín změníte přetažením, čas vyberete v potvrzení. Při přetahování se šedě ukáže, kdo nemůže, a zvýrazní se práce ve stejné obci.</small></p>`}</div></div>`];
}

/** Okno mimo stránku, které po zavření zmizí. */
function popup(html, id) {
  document.getElementById(id)?.remove();
  document.body.insertAdjacentHTML('beforeend', html.s);
  const box = document.getElementById(id);
  box.addEventListener('close', () => box.remove());
  box.showModal();
}
/* Karta zákazníka jako okno nad záznamem. Má vlastní krok v historii, takže ji zavře i tlačítko Zpět v prohlížeči. */
const cardBox = () => document.getElementById('karta');
const fillCard = () => scoped(drawCard);
function drawCard() {
  const box = cardBox();
  if (!box) return;
  const c = S.cases.find((y) => y.id === caseId() && !y.deleted);
  const x = c && customerOf(c);
  if (!x) return box.close();
  const top = box.scrollTop;
  box.innerHTML = h`<div class="kbar"><button class="btn small" data-close>${icon('zpet')}Zpět na ${{ poptavka: 'poptávku', servis: 'servis', zakazka: 'objednávku' }[c.section]} ${CRM.numberOf(c)}</button><button type="button" class="mx" data-close aria-label="Zavřít" title="Zavřít">×</button></div><div class="kbody">${pageCustomer(x.key)[1]}</div>`.s;
  loadPhotos(box);
  box.scrollTop = top;
}
/** Okno se řídí krokem v historii: Zpět ho zavře, Vpřed zase otevře. */
function syncCard() {
  const want = history.state?.card && /^#\/z\/\d+$/.test(location.hash);
  if (!want) return cardBox()?.close();
  if (cardBox()) return;
  document.body.insertAdjacentHTML('beforeend', '<dialog id="karta" aria-label="Karta zákazníka"></dialog>');
  const box = cardBox();
  box.addEventListener('close', (ev) => {
    if (ev.target !== box) return;
    box.remove();
    if (history.state?.card) history.back();
  });
  box.addEventListener('click', (ev) => { if (ev.target === box) box.close(); });
  fillCard();
  box.showModal();
}
/** Kdo je poblíž, sbalené do jednoho řádku: k naplánované cestě se jde přidat, čekající vzít rovnou s sebou. */
function nearbyBox(c) {
  const found = CRM.nearby(S, c);
  const line = ({ c: x, same }) => h`<b>${x.customer}</b><small>${[KINDS[CRM.kindOf(x)].toLowerCase(), same ? '' : town(x), goods(x)].filter(Boolean).join(', ')}</small>`;
  const set = found.filter(({ c: x }) => x.plannedOn).slice(0, 5);
  const wait = found.filter(({ c: x }) => !x.plannedOn).slice(0, 6);
  const list = [...set, ...wait];
  if (!list.length) return '';
  return h`<details class="near nearby"><summary>${icon('mapa')}${list.some((x) => x.same) ? `Také ${town(c)}` : 'V okolí'}${list.some((x) => x.same) && list.some((x) => !x.same) ? ' a okolí' : ''}<small>${list.length}</small></summary>
    ${set.map((x) => h`<div class="nrow"><span>${line(x)}<small class="on">${dayName(x.c.plannedOn)} ${x.c.plannedTime} ${people(x.c).map(badge)}</small></span><button type="button" class="btn small" data-join="${x.c.id}">Jet ve stejný den</button></div>`)}
    ${wait.map((x) => h`<label class="nrow"><input type="checkbox" name="also" value="${x.c.id}"><span>${line(x)}<small class="on">Čeká na termín, vzít s sebou</small></span></label>`)}</details>`;
}
/** Práce montéra v daný den, bez právě plánované. */
const dayJobs = (user, day, id) => CRM.allVisits(S).filter((x) => x.plannedOn === day && x.users.includes(user) && x.id !== id).sort(byTime);
const spanOf = (x) => [minutes(x.plannedTime), minutes(x.plannedTime) + (x.plannedHours || S.settings.hours) * 60];
/** První čas, kdy mají všichni vybraní montéři volno. Den začíná v 8, dnešek až od teď. */
function firstFree(day, users, hours, id) {
  const busy = users.flatMap((u) => dayJobs(u, day, id)).filter((x) => x.plannedTime).map(spanOf).sort((a, b) => a[0] - b[0]);
  const now = new Date();
  let at = day === today() ? Math.max(480, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 30) * 30) : 480;
  for (const [from, to] of busy) if (from < at + hours * 60 && to > at) at = Math.ceil(to / 15) * 15;
  return at < 1440 ? clock(at) : '';
}
const firstFits = (day, users, time, hours, id) => !users.flatMap((u) => dayJobs(u, day, id)).filter((x) => x.plannedTime).map(spanOf).some(([from, to]) => from < minutes(time) + hours * 60 && to > minutes(time));
/** Přetažení v kalendáři: jedno okno s časem, délkou a montéry, uloží se až po potvrzení. */
function openMove(id, day, from, to, time = '') {
  const c = CRM.find(S, id);
  const users = !to && !from ? c.users : c.users.includes(to) && from !== to ? c.users.filter((u) => u !== from || u === to)
    : !c.plannedOn ? (to ? [to] : []) : from === to ? c.users : [...c.users.filter((u) => u !== from), ...(to ? [to] : [])];
  const hours = c.plannedHours || S.settings.hours;
  // Původní čas zůstane, když se do nového dne vejde.
  const keeps = !time && c.plannedTime && firstFits(day, users, c.plannedTime, hours, id);
  const start = time || (keeps ? c.plannedTime : firstFree(day, users, hours, id));
  const crew = S.users.filter((u) => (u.installer && u.active) || users.includes(u.id));
  const load = (u) => {
    const off = CRM.awayOn(S, u.id, day);
    const jobs = dayJobs(u.id, day, id);
    return off ? CRM.AWAY[off.kind] : jobs.length ? `${jobs.length}×, ${hrs(hoursOf(jobs))}` : 'volný';
  };
  popup(h`<dialog id="okno" class="moving"><form data-do="plan" data-row="${id}" ${time || keeps ? '' : 'data-autotime'}><input type="hidden" name="date" value="${day}">
    <h2>${c.plannedOn ? 'Přesunout termín?' : 'Naplánovat?'}</h2><p><b>${c.customer}</b>${goods(c) ? `, ${goods(c)}` : ''}<br><small>${KINDS[CRM.kindOf(c)]}${c.address ? `, ${c.address}` : ''}</small></p>
    <div class="movedto">${c.plannedOn ? h`<span>${dayName(c.plannedOn)}${c.plannedTime ? ` v ${c.plannedTime}` : ''}, ${people(c).map((u) => u.name).join(', ') || 'bez montéra'}</span>${icon('sipka')}` : icon('kalendar')}<b>${dayName(day)}</b></div>
    <div class="grid2">${field('Začátek', 'time', start, 'type="time"')}${hoursField(c.plannedHours)}</div>
    <fieldset class="pick"><legend>Montéři</legend><div class="people">${crew.map((u) => h`<label class="${CRM.awayOn(S, u.id, day) ? 'offduty' : ''}"><input type="checkbox" name="users" value="${u.id}" ${users.includes(u.id) ? 'checked' : ''}><span>${badge(u)}<span>${u.name}<small>${load(u)}</small></span></span></label>`)}</div></fieldset>
    <div class="planwarn"></div>
    <div class="actions"><button class="btn primary">${c.plannedOn ? 'Přesunout' : 'Naplánovat'}</button><button type="button" class="btn" data-close>Nechat, jak je</button></div></form></dialog>`, 'okno');
  planWarn(document.querySelector('#okno form'));
}
/** Přímo ve formuláři termínu: co brání, co montéři ten den mají a kdy je nejbližší volno. */
function planWarn(form, changed = '') {
  const f = new FormData(form);
  const c = CRM.find(S, Number(form.dataset.row));
  const day = text(f, 'date');
  const users = f.getAll('users').map(Number);
  const hours = Number(f.get('hours')) || S.settings.hours;
  if (changed === 'time') delete form.dataset.autotime;
  if ('autotime' in form.dataset && day) form.elements.time.value = firstFree(day, users, hours, c.id);
  const time = form.elements.time.value;
  const v = Object.assign(Object.create(c), { plannedOn: day, plannedTime: time, plannedHours: Number(f.get('hours')) || 0, users });
  const hit = CRM.clashes(S, v);
  const free = day ? firstFree(day, users, hours, c.id) : '';
  const total = Math.max(0, ...users.map((u) => hoursOf(dayJobs(u, day, c.id)) + hours));
  const chosen = S.users.filter((u) => users.includes(u.id));
  form.querySelector('.planwarn').innerHTML = !day ? '' : esc([
    hit.length ? h`<p class="error">V tu dobu už má práci: ${hit.map((x) => `${x.customer} v ${x.plannedTime}`).join(', ')}.${free && free !== time ? h` <button type="button" class="link" data-settime="${free}">Dát na ${free}</button>` : ''}</p>` : '',
    ...troubles(v).map((t) => h`<p class="warnbox">${t}</p>`),
    day < today() ? h`<p class="warnbox">Tento den už byl.</p>` : '',
    total > DAY_HOURS ? h`<p class="warnbox">S touhle prací by to bylo ${hrs(total)} za den.</p>` : '',
    chosen.length ? h`<div class="dayplan"><b>${dayName(day)}</b>${chosen.map((u) => {
      const jobs = dayJobs(u.id, day, c.id);
      return h`<div>${badge(u)}<span>${jobs.length ? jobs.map((x) => h`<span><b>${x.plannedTime ? `${x.plannedTime}–${clock(spanOf(x)[1] % 1440)}` : 'bez času'}</b> ${x.customer}${town(x) ? `, ${town(x)}` : ''}</span>`) : 'jinak nic nemá'}</span></div>`;
    })}</div>` : h`<p class="hint">Zatím bez montéra.</p>`,
  ]);
}
function openPlan(id) {
  const c = CRM.find(S, id);
  const kind = CRM.kindOf(c);
  if (CRM.planDone(c)) { toast(lockedWhy(c), document.querySelector('dialog[open]') ?? undefined); return; }
  popup(h`<dialog id="okno"><form data-do="plan" data-row="${id}"><h2>${KINDS[kind]}: ${c.customer}</h2>
    <p class="hint">${[goods(c) || c.description, c.address].filter(Boolean).join(', ')}</p>
    <div class="grid2">${field('Den', 'date', c.plannedOn, 'type="date" required')}${field('Čas (nepovinný)', 'time', c.plannedTime, 'type="time"')}</div>
    <div class="grid2">${hoursField(c.plannedHours)}${kind === 'zamereni' ? '' : h`<label class="f"><span>Na kolik dní</span><select name="days">${options([[1, 'jeden den'], [2, '2 dny'], [3, '3 dny'], [4, '4 dny'], [5, '5 dní']], c.days)}</select></label>`}</div>${crewField(c.users)}<div class="planwarn"></div>
    ${nearbyBox(c)}
    <div class="actions"><button class="btn primary">Uložit termín</button></div>
    <div class="actions"><a class="btn" href="#/z/${id}">Otevřít záznam</a>${c.plannedOn ? h`<button type="button" class="btn danger" data-do="planpryc" data-row="${id}">Zrušit termín</button>` : ''}${closeBtn}</div></form></dialog>`, 'okno');
  planWarn(document.querySelector('#okno form'));
}
/** Dovolená, nemoc a jiné volno montérů. */
function openAway(note = '') {
  const crew = S.users.filter((u) => u.installer && u.active);
  const list = S.absences.filter((a) => a.to >= today()).sort((a, b) => a.from.localeCompare(b.from));
  popup(h`<dialog id="okno" class="wide"><div class="stack"><h2>Volno montérů</h2>${note ? h`<p class="warnbox" role="status">${note}</p>` : ''}
    ${list.length ? h`<div class="near">${list.map((a) => { const u = S.users.find((x) => x.id === a.user); return h`<div class="nrow"><span><b>${u.name}</b><small>${CRM.AWAY[a.kind]}, ${a.from === a.to ? d(a.from) : `${d(a.from)} až ${d(a.to)}`}</small></span><button class="btn small danger" data-do="volnopryc" data-row="${a.id}">Zrušit</button></div>`; })}</div>` : h`<p class="empty">Nikdo teď nemá zapsané volno.</p>`}
    <form data-do="volno"><h3>Přidat volno</h3><div class="grid2"><label class="f"><span>Montér</span><select name="user" required><option value="">Vyberte</option>${options(crew.map((u) => [u.id, u.name]))}</select></label>
      <label class="f"><span>Důvod</span><select name="kind">${options(Object.entries(CRM.AWAY))}</select></label>${field('Od', 'from', today(), 'type="date" required')}${field('Do (včetně)', 'to', '', 'type="date"')}</div>
      <div class="actions"><button class="btn primary">Přidat</button>${closeBtn}</div></form></div></dialog>`, 'okno');
}
/* ---------- Historie ---------- */

const changes = (e, words = []) => (e.detail?.length ? h`<ul class="diff">${e.detail.map(([what, was, now]) => h`<li><span>${mark(what, words)}:</span> <del>${mark(was, words)}</del> → <b>${mark(now, words)}</b></li>`)}</ul>` : '');
/** Kdo, kdy a co změnil, napříč všemi záznamy. */
function pageHistory(q) {
  const list = CRM.history(S, q);
  const [shown, pager] = paged(list, 'historie', q);
  const words = CRM.wordsOf(q.q);
  const days = [...new Set(shown.map(({ e }) => e.at.slice(0, 10)))];
  const who = (id) => S.users.find((u) => u.id === id);
  return ['historie', h`<div class="head"><h1>Historie <small>${list.length}</small></h1></div>
    <form class="filters" data-do="filtr" data-path="historie" data-auto>
      <select name="kdo" aria-label="Kdo" class="${q.kdo ? 'set' : ''}"><option value="">Všichni lidé</option>${options(S.users.map((u) => [u.id, u.name]), q.kdo)}</select>
      <select name="sekce" aria-label="Sekce" class="${q.sekce ? 'set' : ''}"><option value="">Všechny sekce</option>${options([...map(SECTIONS, (k, x) => [k, x.label]), ['nastaveni', 'Nastavení, lidé a volno']], q.sekce)}</select>
      <label class="range">od <input type="date" name="od" value="${q.od}"></label><label class="range">do <input type="date" name="do" value="${q.do}"></label>
      <input type="search" name="q" value="${q.q}" placeholder="Hledat v historii" aria-label="Hledat v historii">
      ${q.kdo || q.sekce || q.od || q.do || q.q ? h`<a class="link" href="#/historie">Zrušit filtry</a>` : ''}</form>
    ${shown.length ? days.map((day) => h`<h2>${dayName(day)}</h2><section class="card hist">${shown.filter(({ e }) => e.at.startsWith(day)).map(({ e, c }) => h`<div class="hrow"><time>${e.at.slice(11)}</time><span class="hwho">${who(e.user) ? h`${badge(who(e.user))}<span>${who(e.user).name}</span>` : ''}</span>
      <span class="hcase">${!c ? h`<span class="none">Nastavení</span>` : c.deleted ? h`<span class="none">${CRM.numberOf(c)} ${mark(c.customer, words)}, v koši</span>` : h`<a href="#/z/${c.id}">${mark(CRM.numberOf(c), words)} ${mark(c.customer, words)}</a>`}</span>
      <div><p class="text">${e.kind === 'poznamka' ? h`<b>Poznámka:</b> ` : ''}${mark(e.text, words)}</p>${changes(e, words)}</div></div>`)}</section>`) : h`<p class="empty">Tomuto výběru nic neodpovídá.</p>`}
    ${pager}
    <p class="legend"><small>Zatím se nikdo nepřihlašuje. Jako autor se zapisuje ten, kdo je vybraný v <a href="#/nastaveni">Nastavení</a>.</small></p>`];
}

/* ---------- Nový záznam a úprava údajů ---------- */

const supplierPick = (chosen) => h`<fieldset class="pick"><legend>Dodavatel</legend><div class="people sups">${S.suppliers.filter((x) => x.active || chosen.includes(x.id)).sort(byName).map((x) => h`<label><input type="checkbox" name="suppliers" value="${x.id}" ${chosen.includes(x.id) ? 'checked' : ''}><span>${x.name}</span></label>`)}</div>
  <input name="supplierNew" maxlength="80" placeholder="Jiný dodavatel, napište název" aria-label="Jiný dodavatel"></fieldset>`;
const depositFields = (x) => h`<div class="needdep"><label class="tickbox"><input type="checkbox" name="deposit" value="1" ${x ? 'checked' : ''}> Potřeba záloha</label>
  <div class="depsum"><input name="size" value="${x ? x.size : S.settings.deposit}" maxlength="40" placeholder="výše, třeba 20 000 nebo 50 %" aria-label="Výše zálohy"><label class="tickbox"><input type="checkbox" name="paid" value="1" ${x?.paid ? 'checked' : ''}> Zaplacená</label></div></div>`;
const depositFrom = (f) => (f.has('deposit') ? { size: CRM.depositSize(f.get('size')), paid: f.has('paid') } : null);

function pageForm(section, c, prefill = {}) {
  const v = c ?? { receivedOn: today(), users: [], suppliers: [], ...Object.fromEntries(['customer', 'contact', 'phone', 'email', 'address'].map((k) => [k, prefill[k]])) };
  const order = section === 'zakazka';
  const kind = (k) => h`<label><input type="radio" name="section" value="${k}" ${k === section ? 'checked' : ''}><span>${icon(k)}${SECTIONS[k].one}</span></label>`;
  return [c ? pathOf(c) : 'poptavky', h`<div class="head"><h1>${c ? `Upravit ${CRM.numberOf(c)}` : 'Nový záznam'}</h1></div>
    <form class="card big" data-do="ulozit" data-id="${c?.id ?? ''}">
      ${order ? h`<input type="hidden" name="section" value="zakazka">` : h`<fieldset class="pick"><legend>Co to je</legend><div class="cats two2">${kind('poptavka')}${kind('servis')}</div></fieldset>`}
      <h2>Zákazník</h2>
      <div class="grid2"><label class="f suggest"><span>Jméno nebo firma</span><input name="customer" required maxlength="300" autocomplete="off" data-customer value="${v.customer}"></label>
        ${field('Telefon', 'phone', v.phone, 'type="tel" maxlength="60" autocomplete="off"')}
        ${field('Adresa', 'address', v.address, 'maxlength="300" autocomplete="off" placeholder="Ulice, město, PSČ"')}
        ${field('E-mail', 'email', v.email, 'type="email" maxlength="200" autocomplete="off"')}</div>
      <label class="f"><span>Co zákazník chce</span><textarea name="description" rows="3">${raw('\n')}${v.description}</textarea></label>
      ${c ? '' : h`<div data-drafts>${draftGoods([])}</div>`}
      ${supplierPick(v.suppliers)}${sees('penize') ? depositFields(v.deposit) : h`<div hidden>${depositFields(v.deposit)}</div>`}
      <h2>Realizace</h2>
      <div class="grid2">${field('Datum (nepovinné)', 'plannedOn', v.plannedOn, 'type="date"')}${field('Čas (nepovinné)', 'plannedTime', v.plannedTime, 'type="time"')}</div>
      ${crewField(v.users)}
      <details ${c?.contact ? 'open' : ''}><summary>Další údaje</summary><div class="grid2">${field('Kontaktní osoba', 'contact', v.contact, 'maxlength="300"')}${field(order ? 'Poptávka založena' : 'Datum založení', 'receivedOn', v.receivedOn, 'type="date" required')}</div></details>
      <div class="actions"><button class="btn primary">${c ? 'Uložit' : 'Založit'}</button><a class="btn" href="${c ? `#/z/${c.id}` : '#/poptavky'}">Zrušit</a></div>
    </form>`];
}

/* Produkty nového záznamu: stejné okno i řádky jako v detailu. Do založení je drží formulář, prvek po prvku { data, photos }. */
const drafts = new WeakMap();
const draftForm = () => app.querySelector('form[data-do=ulozit]');
const draftsOf = () => drafts.get(draftForm()) ?? [];
function setDrafts(list) {
  drafts.set(draftForm(), list);
  draftForm().querySelector('[data-drafts]').innerHTML = draftGoods(list).s;
}
/** Řádek produktu: typ, název, rozměry a konfigurace. */
const productText = (it) => h`<div class="name"><b>${CRM.productName(it)}</b>${it.name && CRM.fold(it.name) !== CRM.fold(CATEGORIES[it.category]) ? h`<small>${CATEGORIES[it.category]}</small>` : ''}${it.note ? h`<p class="text">${it.note}</p>` : ''}${it.note2 ? h`<p class="text second">${it.note2}</p>` : ''}</div>`;
const draftRow = ({ data, photos }, n) => h`<article class="item plain"><div class="ph">${photos.length ? h`<img src="${photos[0][2] ??= URL.createObjectURL(photos[0][1])}" alt="Fotka produktu">${photos.length > 1 ? h`<em aria-hidden="true">${photos.length}</em>` : ''}` : h`<span class="noph">${icon(data.category)}</span>`}</div>
    ${productText(data)}
    <details class="dots"><summary aria-label="Možnosti produktu ${n + 1}" title="Upravit, odebrat">${DOTS}</summary><div><button type="button" data-draft="${n}">${icon('upravit')}Upravit</button><button type="button" data-do="navrhpryc" data-at="${n}">${icon('kos')}Odebrat</button></div></details></article>`;
const draftGoods = (list) => h`<section class="goods drafts"><div class="dhead"><h2>Produkty <small>${list.length || 'zatím žádné'}</small></h2><button type="button" class="btn small" data-draft="novy" aria-label="Přidat produkt">${icon('plus')}Přidat</button></div>
  ${list.length ? list.map(draftRow) : h`<p class="empty">Vyberte typ, napište název, rozměry a konfiguraci.</p>`}</section>`;
function openDraft(at) {
  const x = draftsOf()[at];
  popup(itemWindow({ id: 'produkt-navrh', attrs: h`data-do="navrh" data-at="${x ? at : ''}"`, it: x?.data, cat: x?.data.category ?? draftsOf().at(-1)?.data.category, remove: x && h`data-do="navrhpryc" data-at="${at}"` }), 'produkt-navrh');
}

const photoThumb = (p) => h`<a href="#" data-photo="${p.id}"><img data-src="${p.id}" alt="Fotka ze dne ${d(p.at)}, otevřít"></a>`;
const photoAdd = (item, kind = '') => h`<form class="addphoto" data-do="fotky" data-item="${item}" data-kind="${kind}" data-auto><label title="Přidat foto">${icon('foto')}<input type="file" accept="image/*" multiple aria-label="Přidat foto"></label></form>`;
const photosHtml = (c, item, kind = '') => h`<div class="photos">${c.photos.filter((p) => p.item === item && (p.kind ?? '') === kind).map(photoThumb)}${photoAdd(item, kind)}</div>`;
const photosPlain = (c, item) => { const list = c.photos.filter((p) => p.item === item); return list.length ? h`<div class="photos" data-case="${c.id}">${list.map(photoThumb)}</div>` : ''; };

const itemRow = (c, it, n) => h`<article class="item plain"><div class="ph">${c.photos.some((p) => p.item === it.id) ? h`${photoThumb(c.photos.find((p) => p.item === it.id))}` : photoAdd(it.id)}</div>
    ${productText(it)}
    <details class="dots"><summary aria-label="Možnosti produktu ${n + 1}" title="Upravit, smazat">${DOTS}</summary><div><button data-open="produkt-${it.id}">${icon('upravit')}Upravit</button><button data-do="produktpryc" data-item="${it.id}" data-confirm="Smazat produkt i s jeho fotkami?">${icon('kos')}Smazat</button></div></details>
    ${c.photos.filter((p) => p.item === it.id).length > 1 ? h`<div class="spec">${photosHtml(c, it.id)}</div>` : ''}</article>`;
const goodsCard = (c) => h`${openCard(c, 'produkty', 'Produkty', String(c.items.length || 'zatím žádné'), c.items.length ? c.items.map((it, n) => itemRow(c, it, n)) : h`<p class="empty">Zatím žádné produkty. Vyberte typ, napište název, rozměry a konfiguraci.</p>`,
  { cls: 'goods', always: true, acts: h`<button class="btn small" data-open="produkt-novy" aria-label="Přidat produkt">${icon('plus')}Přidat</button>` })}${c.items.map((it) => itemForm(c, it))}${itemForm(c)}`;

/** Jediné okno na produkt: typ, název, rozměry a konfigurace, k tomu fotky. */
const itemWindow = ({ id, attrs, it, cat, remove }) => h`<dialog id="${id}" class="wide"><form ${attrs}>
  <h2>${it ? 'Upravit produkt' : 'Přidat produkt'}</h2>
  <fieldset class="pick"><legend>Typ</legend><div class="cats">${map(CATEGORIES, (k, l) => h`<label><input type="radio" name="category" value="${k}" required data-type ${k === cat ? 'checked' : ''}><span>${icon(k)}${l}</span></label>`)}</div></fieldset>
  <label class="f"><span>Název</span><input name="name" value="${it?.name}" maxlength="300" autocomplete="off" placeholder="vyberte, nebo napište vlastní" list="${id}-nazvy"><datalist id="${id}-nazvy">${nameOptions(cat)}</datalist></label>
  <label class="f"><span>Rozměry</span><textarea name="note" rows="3" maxlength="3000" placeholder="třeba 1200 × 1500 mm, 2 ks">${raw('\n')}${it?.note}</textarea></label>
  <label class="f"><span>Konfigurace</span><textarea name="note2" rows="3" maxlength="3000">${raw('\n')}${it?.note2}</textarea></label>
  <label class="f"><span>Fotky</span><input type="file" accept="image/*" multiple></label>
  <div class="actions"><button class="btn primary">${it ? 'Uložit' : 'Přidat'}</button>${it ? '' : h`<button class="btn" name="more" value="1">Přidat a další</button>`}${remove ? h`<button type="button" class="btn danger" ${remove}>Smazat</button>` : ''}${closeBtn}</div></form></dialog>`;
/** Nabídka názvů k typu: obvyklé a ty, které už firma použila. */
function nameOptions(cat) {
  const used = S.cases.flatMap((c) => c.items.filter((i) => i.name && i.category === cat).map((i) => i.name));
  return [...new Set([...(CRM.NAMES[cat] ?? []), ...used])].slice(0, 40).map((x) => h`<option value="${x}"></option>`);
}
const itemForm = (c, it) => itemWindow({ id: `produkt-${it?.id ?? 'novy'}`, attrs: h`data-do="produkt" data-item="${it?.id ?? ''}"`, it, cat: it?.category ?? c.items.at(-1)?.category, remove: it && h`data-do="produktpryc" data-item="${it.id}" data-confirm="Smazat produkt i s jeho fotkami?"` });
function itemData(f) {
  if (!CATEGORIES[f.get('category')]) throw new UserError('Vyberte typ výrobku.');
  return { category: f.get('category'), name: text(f, 'name'), note: text(f, 'note'), note2: text(f, 'note2') };
}

/* ---------- Detail ---------- */

const STEP_ICON = { zamerit: 'metr', zamereno: 'check', nabidka: 'faktura', vyrizeno: 'vlajka', nevyrizeno: 'servis', objednano: 'vozik', fap: 'balik', fav: 'faktura' };
/** tone: on = hotovo, now = právě na řadě, part = zčásti hotovo, '' = teprve bude. */
const axisStep = (key, tone, label, small, attrs) => h`<li class="${tone}" ${tone.includes('now') ? raw('aria-current="step"') : ''}><button ${attrs} title="${label}"><i>${icon(STEP_ICON[key])}</i><b>${label}</b><small>${small}</small></button></li>`;
function axis(c) {
  // Zaměřit je jen výchozí stav poptávky, na ose je až to, co se odškrtává.
  const steps = Object.entries(STEPS[c.section]).filter(([k]) => k !== 'zamerit');
  if (CRM.isOrder(c)) {
    const now = steps.find(([k]) => !CRM.stepDone(c, k))?.[0];
    const nos = Object.values(c.fap).join(', ');
    return steps.map(([k, label]) => {
      const on = CRM.stepDone(c, k);
      const some = k === 'fap' && !on && CRM.fapCount(c);
      return axisStep(k, on ? 'on' : [some && 'part', k === now && 'now'].filter(Boolean).join(' '), label, k === 'fap' ? (some ? `${CRM.fapCount(c)} z ${CRM.fapKeys(c).length}` : nos) : k === 'fav' ? c.fav : '', h`data-step="${k}" data-row="${c.id}" ${c.cancelled ? 'disabled' : ''}`);
    });
  }
  const at = steps.findIndex(([k]) => k === c.state);
  const todo = c.section === 'servis' && at === 0; // Nevyřízeno je úkol, další stavy říkají, co je hotové
  return steps.map(([k, label], i) => axisStep(k, (todo ? i < at : i <= at) ? 'on' : i === (todo ? at : at + 1) ? 'now' : '', label, '', h`data-step="${k}" data-row="${c.id}"`));
}

/** Které části detailu jsou rozbalené, ať to po uložení zůstane stejné. */
const folds = new Map();
/** Ikona v hlavičce karty. */
const headIcon = (name) => h`<i class="hi">${icon(name)}</i>`;
const CARD_ICON = { zakaznik: 'zakaznici', realizace: 'kalendar', reklamace: 'reklamace', produkty: 'balik', faktury: 'faktura', fotky: 'foto', historie: 'historie', starsi: 'vyrizene' };
const headed = (name, title) => h`<h2 class="hh">${headIcon(name)}<span>${title}</span></h2>`;
function fold(c, key, title, sum, body, open = false) {
  const k = `${c.id}-${key}`;
  return h`<details class="card fold" data-fold="${k}" ${folds.get(k) ?? open ? 'open' : ''}><summary>${headIcon(CARD_ICON[key])}<b>${title}</b><span>${sum}</span></summary><div>${body}</div></details>`;
}
/** Karta, která je běžně otevřená: v hlavičce může mít tlačítka, sbalená ukáže stručný souhrn. */
function openCard(c, key, title, sum, body, { cls = '', acts = '', always = false } = {}) {
  const k = `${c.id}-${key}`;
  return h`<details class="card kcard ${cls}" data-fold="${k}" ${folds.get(k) ?? true ? 'open' : ''}><summary>${headIcon(CARD_ICON[key])}<h2>${title}</h2>${sum ? h`<small class="${always ? '' : 'shutonly'}">${sum}</small>` : ''}${acts}</summary>${cls === 'goods' ? body : h`<div class="kb">${body}</div>`}</details>`;
}

const NOW = {
  zamerit: ['Zaměřit u zákazníka', 'Montér to vidí ve své práci pod Zaměření.'], zamereno: ['Zaměřeno, připravte nabídku', ''], nabidka: ['Nabídka je u zákazníka', 'Když souhlasí, vytvořte z poptávky objednávku.'],
  nevyrizeno: ['Servis čeká na vyřízení', 'Montér to vidí ve své práci pod Servis, opravy.'],
  nova: ['Objednat zboží', 'Objednáte ve svém systému, tady krok jen odškrtněte.'], objednano: ['Čeká se na fakturu od dodavatele', 'Po jejím zapsání se objednávka objeví montérům v Montáži.'],
  fap: ['Připraveno k montáži', 'Montér to vidí ve své práci pod Montáž.'], hotovo: ['Montáž je hotová', 'Zapište vydanou fakturu, tím se objednávka uzavře.'],
};
function pageDetail(c) {
  const order = CRM.isOrder(c);
  const money = sees('penize');
  const client = customerOf(c);
  const others = client.cases.length - 1;
  const userName = (id) => S.users.find((u) => u.id === id)?.name ?? '';
  const notes = notesOf(c);
  const loose = c.photos.filter((p) => !p.item).length;
  const info = (label, value, empty = '–') => h`<div><dt>${label}</dt><dd>${value || h`<span class="none">${empty}</span>`}</dd></div>`;
  const path = pathOf(c);
  const next = nextOf(c);
  const what = { poptavka: 'poptávku', servis: 'servis', zakazka: 'objednávku' }[c.section];
  const [now, why] = NOW[CRM.stage(c)] ?? [];
  const makeOrder = h`<button class="btn" data-order="${c.id}">${icon('sipka')}Vytvořit objednávku</button>`;
  const main = next && (c.section === 'poptavka' && c.state === 'nabidka' ? h`<button class="btn primary" data-order="${c.id}">${icon('sipka')}Vytvořit objednávku</button><button class="btn" data-finish="${c.id}">Vyřízeno bez objednávky</button>`
    : h`<button class="btn primary" data-next="${c.id}">${icon('check')}${next[1]}</button>${CRM.stage(c) === 'fap' && money ? h`<button class="btn" data-step="fav" data-row="${c.id}">Faktura vydaná</button>` : c.section === 'poptavka' ? makeOrder : ''}`);
  const planned = h`<dl class="info">${info('Datum', c.plannedOn && `${dayName(c.plannedOn)}${c.plannedTime ? ` v ${c.plannedTime}` : ''}${c.plannedHours ? `, ${hrs(c.plannedHours)}` : ''}${c.days > 1 ? `, ${c.days} ${c.days > 4 ? 'dní' : 'dny'}` : ''}`, 'nepovinné')}
      ${info('Montéři', c.users.length && h`<span class="crew">${people(c).map((u) => h`<span>${badge(u)}${u.name}</span>`)}</span>`, 'nikdo')}
      ${info('Založeno', CRM.madeOn(c) && fullDate(CRM.madeOn(c)), 'neznámé')}${info(order ? 'Objednáno od' : 'Dodavatel', c.suppliers.length && h`<span class="r-sup">${supplierTags(c)}</span>`, 'nezadaný')}${order ? info('Montáž', c.mounted ? h`<span class="ck">${icon('check')}hotová</span>` : '', 'zatím ne') : ''}</dl>${clashNote(c)}
      <div class="cardacts">${CRM.planDone(c) ? '' : h`<button class="btn small" data-plan="${c.id}">${icon('kalendar')}${c.plannedOn ? 'Změnit datum' : 'Přidat datum'}</button>`}${order && !c.cancelled && (c.mounted || CRM.stage(c) !== 'fap') ? h`<button class="btn small" data-do="montovano" data-row="${c.id}" data-on="${c.mounted ? '' : 1}">${c.mounted ? 'Ještě není hotová' : 'Montáž hotová'}</button>` : ''}</div>`;
  return [path, h`<header class="casehead"><div class="ch-top"><div>
      <p class="crumb">${mayOpen(path) ? h`<a href="${listHref(path)}">${PAGES[path][0]}</a>` : h`<a href="#/">Moje práce</a>`} / <b>${SECTIONS[c.section].one} ${CRM.numberOf(c)}</b>${order && c.inqNo ? ` z poptávky P${c.inqNo}` : ''}</p>
      <h1>${c.customer}</h1><p class="meta">${pill(c)}${goods(c) ? h`<span>${firstIcon(c)}${goods(c)}</span>` : ''}${depositTag(c)}${claimTag(c)}</p></div>
    <div class="actions"><button class="btn" data-open="dalsi">Možnosti</button></div></div>
    ${order && !money ? '' : h`<ol class="flow few">${axis(c)}</ol>`}
    ${next ? h`<section class="nowbox" aria-label="Aktuální krok"><div><b>${now}</b>${why ? h`<small>${why}</small>` : ''}</div><div class="actions">${main}</div></section>` : ''}</header>
  <div class="detail"><aside>
    ${openCard(c, 'zakaznik', 'Zákazník', c.phone || c.address, h`<dl class="info">${info('Telefon', c.phone && h`<a href="${phoneLink(c)}">${c.phone}</a>`)}${info('Adresa', c.address && h`<a target="_blank" rel="noopener noreferrer" href="${mapLink(c)}">${c.address}</a>`)}
      ${c.email ? info('E-mail', c.email) : ''}${c.contact ? info('Kontakt', c.contact) : ''}${order ? info('Poptávka', fullDate(c.receivedOn)) : ''}</dl>
      <div class="cardacts"><a class="btn small" data-card href="${customerHref(client.key)}" title="${others ? `Další záznamy zákazníka: ${others}` : 'Karta zákazníka'}">Karta zákazníka${others ? h`<small class="cnt">${others}</small>` : ''}</a></div>`)}
    ${openCard(c, 'realizace', 'Realizace', c.plannedOn ? d(c.plannedOn) : 'bez data', planned)}
  </aside><div>
    ${c.closeReason ? h`<section class="card brief"><p class="text"><b>${c.cancelled ? 'Zrušeno' : 'Důvod'}</b>${c.closeReason}</p></section>` : ''}
    ${c.claim ? openCard(c, 'reklamace', 'Reklamace', c.claim, h`<p class="text">${c.claim}</p><div class="cardacts"><button class="btn small" data-do="reklamacehotova" data-row="${c.id}">${icon('check')}Vyřešeno</button><button class="btn small" data-claim="${c.id}">${icon('upravit')}Upravit</button></div>`, { cls: 'hot' }) : ''}
    ${c.description || notes.length ? h`<section class="card brief">${c.description ? h`<p class="text"><b>Požadavek</b>${c.description}</p>` : ''}${notes.length ? h`<div class="notes"><b>${notes.length > 1 ? 'Poznámky' : 'Poznámka'}</b><div>${noteList(c)}</div></div>` : ''}</section>` : ''}
    ${order && money ? openCard(c, 'faktury', 'Faktury', [Object.values(c.fap).join(', '), c.fav].filter(Boolean).join(' / '), h`<div class="bills2"><div><h3>Přijaté (FAP)</h3>${fapInputs(c, true)}${ticked(c.steps.fap && !CRM.hasFap({ ...c, steps: {} }), 'odškrtnuto bez čísla')}</div><div><h3>Vydané (FAV)</h3>${favInput(c, true)}${ticked(c.steps.fav && !c.fav, 'odškrtnuto bez čísla')}</div></div><p class="hint">Víc faktur oddělte čárkou.</p>`) : ''}
    ${goodsCard(c)}
    ${fold(c, 'fotky', 'Fotky', loose || 'zatím žádné', [['pred', 'Před'], ['po', 'Po'], ['', 'Ostatní']].map(([k, l]) => h`<div class="phase"><b>${l}</b>${photosHtml(c, 0, k)}</div>`))}
    ${fold(c, 'historie', 'Poznámky a historie', notes.length ? `poznámky: ${notes.length}` : '', h`<form class="notebox" data-do="poznamka"><textarea name="text" rows="2" required maxlength="3000" aria-label="Nová poznámka" placeholder="Napište poznámku pro ostatní"></textarea><button class="btn">Přidat</button></form>
      <ul class="events">${c.events.filter((ev) => money || ev.kind === 'poznamka' || !MONEY.test([ev.text, ...(ev.detail ?? []).flat()].join(' '))).map((ev) => h`<li class="${ev.kind}"><p class="text">${ev.text}</p>${changes(ev)}<small>${userName(ev.user)}, ${d(ev.at)} ${ev.at.slice(11)}</small></li>`)}</ul>`)}
    ${c.legacy.length && money ? fold(c, 'starsi', 'Údaje ze starší verze', '', h`<dl class="info old">${c.legacy.map(([k, t]) => info(k, t))}</dl>`) : ''}
  </div></div>
  <dialog id="dalsi" class="menu"><header><h2>Možnosti</h2><button type="button" class="mx" data-close aria-label="Zavřít" title="Zavřít">×</button></header>
    <div><a class="btn" href="#/z/${c.id}/upravit">${icon('upravit')}Upravit údaje</a>${c.section === 'poptavka' ? makeOrder : ''}${money ? h`<button class="btn" data-deposit="${c.id}">${icon('penize')}Záloha</button>` : ''}<button class="btn" data-claim="${c.id}">${icon('reklamace')}Reklamace</button>
      ${order ? h`<button class="btn" data-do="rada" data-row="${c.id}">${icon(c.hormann ? 'zakazka' : 'horrman')}<span>${c.hormann ? 'Přesunout do Objednávek' : 'Přesunout do Hörmann'}<small>Dostane číslo z druhé řady</small></span></button>` : ''}</div>
    <div>${order ? c.cancelled ? h`<button class="btn" data-do="zrusit" data-row="${c.id}">${icon('check')}Obnovit objednávku</button>` : h`<button class="btn" data-finish="${c.id}">${icon('zakaz')}Zrušit objednávku</button>` : ''}
      <button class="btn danger" data-do="smazat" data-confirm="Přesunout záznam do koše?">${icon('kos')}Smazat ${what}</button></div></dialog>`];
}

/* ---------- Okna s kroky ---------- */

const nameLine = (c) => h`<p><b>${c.customer}</b>, ${[`${SECTIONS[c.section].one.toLowerCase()} ${CRM.numberOf(c)}`, goods(c)].filter(Boolean).join(', ')}</p>`;
/** Další krok. Ze seznamu se nejdřív zeptá, z detailu se provede rovnou a jde vrátit. */
function openNext(id, ask) {
  const c = CRM.find(S, id);
  const [step, label] = nextOf(c) ?? [];
  if (!step) return;
  if (c.section === 'poptavka' && step === 'vyrizeno') { openFinish(id); return; }
  if (step === 'fap' || step === 'fav') { openBills(id, step); return; }
  if (!ask) { run(() => doStep(id, step)); return; }
  popup(h`<dialog id="okno"><h2>${label}?</h2>${nameLine(c)}<div class="actions"><button class="btn primary" data-do="dalsikrok" data-row="${id}" data-step="${step}">Ano, ${label.toLowerCase()}</button>${closeBtn}</div></dialog>`, 'okno');
}
/** Čísla faktur v okně: pro každého dodavatele jedno políčko, víc čísel čárkou. */
function openBills(id, kind) {
  const c = CRM.find(S, id);
  const on = CRM.stepDone(c, kind);
  const inputs = kind === 'fav' ? field('Číslo vydané faktury (FAV)', 'fav', c.fav, 'maxlength="200" autocomplete="off"')
    : CRM.fapKeys(c).map((k) => field(k ? `Číslo faktury, ${supplierName(k)}` : 'Číslo přijaté faktury (FAP)', `fap-${k}`, c.fap[k], 'maxlength="200" autocomplete="off"'));
  popup(h`<dialog id="okno"><form data-do="faktury" data-row="${id}" data-kind="${kind}"><h2>${STEPS.zakazka[kind]}</h2>${nameLine(c)}${inputs}
    <p class="hint">Víc faktur oddělte čárkou. ${kind === 'fav' ? 'Vydanou fakturou se objednávka uzavře a zmizí montérům z Montáže.' : CRM.fapKeys(c).length > 1 ? 'K montáži bude, až přijdou faktury od všech dodavatelů.' : 'Objednávka se pak objeví montérům v Montáži.'}</p>
    <div class="actions"><button class="btn primary">Uložit</button>${on ? h`<button class="btn danger" name="off" value="1">Vrátit krok zpět</button>` : h`<button class="btn" name="tick" value="1">Hotovo i bez čísla</button>`}${closeBtn}</div></form></dialog>`, 'okno');
}
/** Uzavření poptávky: objednávka, nebo konec s nepovinným důvodem. U objednávky její zrušení. */
function openFinish(id) {
  const c = CRM.find(S, id);
  const order = CRM.isOrder(c);
  popup(h`<dialog id="okno"><h2>${order ? `Zrušit objednávku ${CRM.numberOf(c)}?` : 'Poptávka vyřízená'}</h2>${nameLine(c)}
    ${order ? '' : h`<button class="btn primary widebtn" data-order="${id}">${icon('sipka')}Vytvořit objednávku</button><p class="orline">nebo bez objednávky</p>`}
    <form data-do="${order ? 'zrusit' : 'uzavrit'}" data-row="${id}"><fieldset class="pick"><legend>Důvod (nepovinné)</legend><div class="cats">${['', ...CRM.LOST].map((x) => h`<label><input type="radio" name="why" value="${x}" ${x ? '' : 'checked'}><span>${x || 'Bez důvodu'}</span></label>`)}</div></fieldset>
    <div class="actions"><button class="btn ${order ? 'primary' : ''}">${order ? 'Zrušit objednávku' : 'Jen vyřízeno'}</button><button type="button" class="btn" data-close>Zavřít</button></div></form></dialog>`, 'okno');
}
function openOrder(id) {
  const c = CRM.find(S, id);
  const own = CRM.fromHormann(S, c);
  const pick = (hormann) => h`<button data-do="objednavka" data-row="${id}" data-hormann="${hormann ? 1 : ''}">${icon(hormann ? 'horrman' : 'zakazka')}<span>${hormann ? 'Objednávka Hörmann' : 'Objednávka'}<small>dostane číslo ${CRM.numberOf({ section: 'zakazka', hormann, year: new Date().getFullYear(), no: CRM.nextOrder(S, hormann) })}</small></span></button>`;
  popup(h`<dialog id="okno"><h2>Vytvořit objednávku</h2>${nameLine(c)}<div class="choices">${own ? h`${pick(true)}${pick(false)}` : h`${pick(false)}${pick(true)}`}</div><p class="hint">Všechny údaje, produkty i fotky zůstanou.</p>${closeBtn}</dialog>`, 'okno');
}
function openDeposit(id) {
  const c = CRM.find(S, id);
  const x = c.deposit;
  const radio = (v, label) => h`<label><input type="radio" name="paid" value="${v}" ${Boolean(v) === Boolean(x?.paid) ? 'checked' : ''}><span>${label}</span></label>`;
  popup(h`<dialog id="okno"><form data-do="zalohau" data-row="${id}"><h2>Záloha</h2>${nameLine(c)}${field('Jak velká má být', 'size', x ? x.size : S.settings.deposit, 'maxlength="40" autocomplete="off" placeholder="třeba 20 000 nebo 50 %"')}
    <fieldset class="pick"><legend>Stav</legend><div class="cats two2">${radio('', 'Nezaplacená')}${radio('1', 'Zaplacená')}</div></fieldset>
    <div class="actions"><button class="btn primary">Uložit</button>${x ? h`<button class="btn danger" name="off" value="1">Zálohu zrušit</button>` : ''}${closeBtn}</div></form></dialog>`, 'okno');
}
function openClaim(id) {
  const c = CRM.find(S, id);
  popup(h`<dialog id="okno"><form data-do="reklamace" data-row="${id}"><h2>Reklamace</h2>${nameLine(c)}<label class="f"><span>Poznámka</span><textarea name="text" rows="4" required maxlength="2000" placeholder="Co se reklamuje a na čem jste domluvení">${raw('\n')}${c.claim}</textarea></label>
    <p class="hint">Záznam dostane v seznamech štítek Reklamace, dokud ho neoznačíte za vyřešený.</p>
    <div class="actions"><button class="btn primary">Uložit</button>${c.claim ? h`<button type="button" class="btn" data-do="reklamacehotova" data-row="${id}">Vyřešeno</button>` : ''}${closeBtn}</div></form></dialog>`, 'okno');
}

/* ---------- Tisk kalendáře ---------- */

function openPrint(day, kind, who) {
  const me = S.users.find((u) => u.id === S.me);
  const crew = S.users.filter((u) => u.active && (u.installer || String(u.id) === who));
  popup(h`<dialog id="okno"><form data-do="tisk"><h2>Vytisknout kalendář</h2>
    <fieldset class="pick"><legend>Co</legend><div class="cats">${[['den', 'Den'], ['tyden', 'Týden']].map(([k, l]) => h`<label><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''}><span>${l}</span></label>`)}</div></fieldset>
    ${field('Den, u týdne kterýkoli z něj', 'day', day, 'type="date" required')}
    <label class="f"><span>Pro koho</span><select name="who">${options([['vsichni', 'Všichni montéři, každý zvlášť'], ['firma', 'Celá firma na jednom listu'], ...crew.map((u) => [u.id, u.name])], who || (me?.installer ? me.id : 'vsichni'))}</select></label>
    <p class="hint">Den vypíše u každé práce adresu, telefon, výrobky a poznámky. Týden je přehled na jedné stránce na šířku.</p>
    <div class="actions"><button class="btn primary">${icon('tisk')}Vytisknout</button>${closeBtn}</div></form></dialog>`, 'okno');
}
/** Na papíře vždy den v týdnu, ne „zítra“. */
const paperDay = (day) => { const t = `${new Date(`${day}T12:00`).toLocaleDateString('cs-CZ', { weekday: 'long' })} ${d(day)}`; return t[0].toUpperCase() + t.slice(1); };
const span = (c) => `${c.plannedTime || 'Bez času'}${c.plannedHours ? `, ${hrs(c.plannedHours)}` : ''}`;
const sheetHead = (title, when, list) => h`<header><h1>${title}</h1><b>${when}</b><span>Firma Janů${list.length ? `, prací ${list.length}, ${hrs(hoursOf(list))}` : ''}</span></header>`;
/** Jedna zakázka na denním listu montéra. */
function printJob(c, user) {
  const others = people(c).filter((u) => u.id !== user);
  const warn = troubles(c, user);
  return h`<article><div class="pt"><b>${c.plannedTime || 'Bez času'}</b>${c.plannedHours ? hrs(c.plannedHours) : ''}<small>${KINDS[CRM.kindOf(c)]}${c.claim ? ', reklamace' : ''}</small><small>č. ${CRM.numberOf(c)}</small></div><div>
    <h2>${c.customer}${c.phone ? h` <span>tel. ${c.phone}</span>` : ''}</h2><p>${[c.address, c.contact && `kontakt ${c.contact}`, others.length && `s kým: ${others.map((u) => u.name).join(', ')}`].filter(Boolean).join(' | ')}</p>
    ${c.description ? h`<p>${c.description}</p>` : ''}${notesOf(c).map((n) => h`<p><b>Poznámka:</b> ${n.text}</p>`)}
    ${c.items.length ? h`<table><tbody>${c.items.map((i) => h`<tr><td><b>${CRM.productName(i)}</b></td><td>${[i.note, i.note2].filter(Boolean).join(', ')}</td></tr>`)}</tbody></table>` : ''}
    ${warn.length ? h`<p><b>Pozor:</b> ${warn.join(', ')}</p>` : ''}<p class="pend"><b>${c.claim ? `Reklamace: ${c.claim}` : ''}</b><span>${CRM.planDone(c) ? 'Už hotovo' : h`<i></i>Hotovo`}</span></p></div></article>`;
}
/** Zakázka v políčku týdenního přehledu. */
const printCell = (c, short) => h`<div class="pc"><b>${span(c)}</b><strong>${c.customer}</strong>${KINDS[CRM.kindOf(c)]}: ${goods(c) || c.description}<br>${short ? town(c) : c.address}${!short && c.phone ? h`<br>${c.phone}` : ''}</div>`;
/** Listy k tisku. who: id montéra, vsichni = každý na svém listu, firma = všichni v jedné tabulce. */
function printSheets(day, kind, who) {
  const start = kind === 'tyden' ? CRM.monday(day) : day;
  const days = kind === 'tyden' ? [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(start, n)) : [day];
  const all = CRM.allVisits(S).filter((c) => days.includes(c.plannedOn)).sort((a, b) => a.plannedOn.localeCompare(b.plannedOn) || byTime(a, b));
  if (!all.length) throw new UserError(kind === 'tyden' ? 'Na tento týden není nic naplánované.' : 'Na tento den není nic naplánované.');
  const crew = S.users.filter((u) => all.some((c) => c.users.includes(u.id)) || (u.active && u.installer && days.some((x) => CRM.awayOn(S, u.id, x)))).map((u) => [u, all.filter((c) => c.users.includes(u.id))]);
  const loose = all.filter((c) => !c.users.length);
  if (loose.length) crew.push([null, loose]);
  const name = (u) => u?.name ?? 'Bez montéra';
  const when = kind === 'tyden' ? `${d(start)} – ${d(days[6])}` : paperDay(day);
  // Víkend se tiskne, jen když se na něm pracuje.
  const shown = days.filter((x, i) => days.length === 1 || i < 5 || all.some((c) => c.plannedOn >= x));
  const heads = h`<tr>${who === 'firma' ? h`<th class="pn"></th>` : ''}${shown.map((x) => h`<th>${paperDay(x)}</th>`)}</tr>`;
  const cells = (u, list, short) => shown.map((x) => h`<td>${u ? awayTag(u.id, x) : ''}${list.filter((c) => c.plannedOn === x).map((c) => printCell(c, short))}</td>`);
  if (who === 'firma') return h`<section class="wide">${sheetHead('Plán montérů', when, all)}<table class="grid"><thead>${heads}</thead><tbody>${crew.map(([u, list]) => h`<tr><th>${name(u)}</th>${cells(u, list, true)}</tr>`)}</tbody></table></section>`;
  const picked = who === 'vsichni' ? crew.filter(([, list]) => list.length) : crew.filter(([u, list]) => String(u?.id) === who && list.length);
  if (!picked.length) throw new UserError(`${name(S.users.find((u) => String(u.id) === who))} nemá ${kind === 'tyden' ? 'na tento týden' : 'na tento den'} nic naplánované.`);
  return h`${picked.map(([u, list]) => (kind === 'tyden'
    ? h`<section class="wide">${sheetHead(name(u), when, list)}<table class="grid"><thead>${heads}</thead><tbody><tr>${cells(u, list, false)}</tr></tbody></table></section>`
    : h`<section>${sheetHead(name(u), when, list)}${u && CRM.awayOn(S, u.id, day) ? h`<p>Má zapsané volno: ${CRM.AWAY[CRM.awayOn(S, u.id, day).kind].toLowerCase()}</p>` : ''}${list.map((c) => printJob(c, u?.id))}</section>`))}`;
}
/** Připraví listy mimo obrazovku, u širokých zvolí písmo, aby se vešly na jednu stránku, a otevře tisk. */
function printOut(html, wide) {
  document.getElementById('tisk')?.remove();
  const box = document.createElement('div');
  box.id = 'tisk';
  box.innerHTML = `<style>@page{size:A4 ${wide ? 'landscape' : 'portrait'};margin:10mm}</style>${html.s}`;
  document.body.append(box);
  const page = 185 * 96 / 25.4; // výška stránky na šířku bez okrajů, s malou rezervou
  for (const sheet of box.querySelectorAll('.wide')) for (let size = 14; size >= 6; size -= 0.5) {
    sheet.style.fontSize = `${size}px`; // co největší písmo, které se vejde
    if (sheet.scrollHeight <= page) break;
  }
  window.print();
  // Některé mobily tisknou až po návratu, listy se proto uklidí při dalším použití stránky.
  const clean = () => { box.remove(); for (const e of ['pointerdown', 'keydown', 'hashchange']) removeEventListener(e, clean, true); };
  for (const e of ['pointerdown', 'keydown', 'hashchange']) addEventListener(e, clean, true);
}
/* ---------- Zákazníci ---------- */

function pageCustomers(q) {
  const words = CRM.wordsOf(q.q);
  const list = CRM.customers(S).filter((x) => { const t = CRM.fold(`${x.customer} ${x.contact} ${x.phone} ${x.phone.replace(/\s/g, '')} ${x.email} ${x.address}`); return words.every((w) => t.includes(w)); })
    .sort((a, b) => a.customer.localeCompare(b.customer, 'cs'));
  const [shown, pager] = paged(list, 'zakaznici', q);
  return ['zakaznici', h`<div class="head"><h1>Zákazníci <small>${list.length}</small></h1></div>
    <form class="filters" data-do="filtr" data-path="zakaznici" data-auto><input type="search" name="q" value="${q.q}" placeholder="Jméno, telefon, adresa" aria-label="Hledat zákazníka"></form>
    ${shown.length ? h`<div class="table people-t"><div class="tr th"><span>Zákazník</span><span>Telefon</span><span>Adresa</span><span>Záznamů</span><span>Naposledy</span></div>
      ${shown.map((x) => h`<a class="tr" href="${customerHref(x.key)}"><span><b>${mark(x.customer, words)}</b></span><span>${mark(x.phone, words)}</span><span>${mark(x.address, words)}</span><span>${x.cases.length}</span><span>${d(x.cases[0].receivedOn)}</span></a>`)}</div>`
    : h`<p class="empty">${words.length ? 'Tomuto hledání nikdo neodpovídá.' : 'Zákazníci se tu objeví sami, jakmile založíte první poptávku.'}</p>`}
    ${pager}`];
}
function pageCustomer(key) {
  const x = CRM.customers(S).find((y) => y.key === key);
  if (!x) return pageMissing();
  const installed = x.cases.filter((c) => CRM.isOrder(c) && !c.cancelled && (c.mounted || CRM.hasFav(c))).flatMap((c) => c.items.map((it) => [it, c]));
  const notes = x.cases.flatMap((c) => notesOf(c).map((e) => [e, c])).sort((a, b) => b[0].at.localeCompare(a[0].at));
  const claims = x.cases.filter((c) => c.claim);
  const solved = x.cases.flatMap((c) => CRM.solvedClaims(c).map((y) => ({ ...y, c }))).sort((a, b) => b.on.localeCompare(a.on));
  const info = (label, value) => (value ? h`<div><dt>${label}</dt><dd>${value}</dd></div>` : '');
  return ['zakaznici', h`<header class="casehead"><div class="ch-top"><div><p class="crumb"><a href="${listHref('zakaznici')}">Zákazníci</a></p><h1>${x.customer}</h1></div>
      <div class="actions"><button class="btn primary" data-open="proneho">${icon('plus')}Nový záznam</button><button class="btn" data-open="kontakt">Upravit kontakt</button></div></div></header>
    <dialog id="proneho"><h2>Co chcete založit?</h2><div class="choices"><a href="${href('nova/poptavka', { z: key })}">${icon('poptavka')}Poptávka</a><a href="${href('nova/servis', { z: key })}">${icon('servis')}Servis</a></div>${closeBtn}</dialog>
    <dialog id="kontakt"><form data-do="kontakt" data-key="${key}"><h2>Upravit kontakt</h2><p class="hint">Změní se ve všech záznamech zákazníka. Adresu upravíte u konkrétního záznamu.</p>${field('Jméno nebo firma', 'customer', x.customer, 'required maxlength="300"')}<div class="grid2">${field('Telefon', 'phone', x.phone, 'type="tel" maxlength="60"')}${field('E-mail', 'email', x.email, 'type="email" maxlength="200"')}</div>
      <div class="actions"><button class="btn primary">Uložit</button>${closeBtn}</div></form></dialog>
    <div class="detail"><aside><section class="card hc">${headed('zakaznici', 'Kontakt')}<dl class="info">${info('Telefon', x.phone && h`<a href="${phoneLink(x)}">${x.phone}</a>`)}${info('E-mail', x.email && x.email)}${info('Kontakt', x.contact)}
        ${[...new Set(x.cases.map((c) => c.address).filter(Boolean))].map((a) => info('Adresa', h`<a target="_blank" rel="noopener noreferrer" href="${mapLink({ address: a })}">${a}</a>`))}</dl></section></aside>
    <div>${claims.length ? h`<section class="card hc hot">${headed('reklamace', 'Reklamace')}${claims.map((c) => h`<p class="text"><a href="#/z/${c.id}">${CRM.numberOf(c)}</a> ${c.claim}</p>`)}</section>` : ''}
      ${solved.length ? h`<section class="card hc solved">${headed('reklamace', 'Vyřešené reklamace')}${solved.map((y) => h`<p class="text"><a href="#/z/${y.c.id}">${CRM.numberOf(y.c)}</a> ${y.text}${y.on ? h` <small>vyřešeno ${fullDate(y.on)}</small>` : ''}</p>`)}</section>` : ''}
      <section class="history">${rows(x.cases)}</section>
      ${installed.length ? h`<section class="card hc">${headed('balik', 'Co má namontováno')}<ul class="parts">${installed.map(([it, c]) => h`<li><span><b>${CRM.productName(it)}</b><small class="text">${[it.note, it.note2].filter(Boolean).join('\n')}</small></span><a href="#/z/${c.id}">${CRM.numberOf(c)}</a></li>`)}</ul></section>` : ''}
      ${notes.length ? h`<section class="card hc">${headed('historie', 'Poznámky')}<ul class="events">${notes.map(([e, c]) => h`<li><p class="text">${e.text}</p><small>${d(e.at)}, <a href="#/z/${c.id}">${CRM.numberOf(c)}</a></small></li>`)}</ul></section>` : ''}</div></div>`];
}

/* ---------- Seznamy ---------- */

/** Ikony záložek nad seznamem. */
const TAB_ICON = { vse: 'vic', zamerit: 'metr', zamereno: 'check', nabidka: 'zprava', servis: 'servis', nova: 'vozik', objednano: 'vozik', montaz: 'montaz', hotovo: 'faktura', objednavky: 'zakazka', hormann: 'horrman', poptavky: 'poptavka', reklamace: 'reklamace' };
let moreFilters = false; // rozbalené Další filtry, platí do zavření aplikace
const isListPath = (path) => Object.hasOwn(PAGES, path);
/** Seznam a vše kolem něj. Stejný se ukazuje na celé stránce i vedle otevřeného záznamu. */
function listParts(path, f, selected = 0) {
  const name = listName(path);
  const defs = CRM.LISTS[name];
  const state = Object.hasOwn(defs, f.stav ?? '') ? f.stav : 'vse';
  const closed = path === 'vyrizene';
  const orders = sees('penize') && (path === 'objednavky' || path === 'hormann' || (closed && ['objednavky', 'hormann'].includes(state)));
  const by = f.raz;
  const found = sorted(CRM.search(S, name, f), by);
  const count = (extra) => CRM.search(S, name, { ...f, ...extra }).length;
  const head = (k, l) => {
    const now = by === k ? '↑' : by === `-${k}` ? '↓' : '';
    return h`<a href="${href(path, { ...f, raz: now === '↑' ? `-${k}` : k, str: '' })}" title="Seřadit">${l} ${now}</a>`;
  };
  const noFilter = href(path, { ...f, kat: '', kdo: '', dod: '', zal: '', rek: '', str: '' });
  const active = ['kat', 'kdo', 'dod', 'zal', 'rek'].filter((k) => f[k]);
  const [shown, pager] = paged(found, path, f);
  // Možnosti jsou rovnou vypsané: jedno kliknutí filtr zapne, druhé vypne.
  const group = (key, label, list, hideEmpty = false) => {
    const items = list.map(([v, l, pre = '', title = l]) => [String(v), l, pre, count({ [key]: String(v) }), title]).filter(([v, , , n]) => n || !hideEmpty || f[key] === v);
    return items.length ? h`<div class="fgroup f-${key}" role="group" aria-label="${label}"><b>${label}</b><div>${items.map(([v, l, pre, n, title]) => h`<a class="${n ? '' : 'zero'}" title="${title}" href="${href(path, { ...f, [key]: f[key] === v ? '' : v, str: '' })}" ${f[key] === v ? raw('aria-current="true"') : ''}>${pre}<span>${l}</span><small>${n}</small></a>`)}</div></div>` : '';
  };
  const hidden = active.filter((k) => k !== 'kat' && k !== 'kdo').length;
  const more = moreFilters || hidden > 0;
  // Hledané může být i mezi vyřízenými.
  const aside = f.q && !closed && path !== 'vse' ? CRM.search(S, 'vyrizene', { q: f.q }).length : 0;
  return {
    path, found, shown, pager, head, aside, orders, closed,
    top: h`<div class="lhead"><h1>${path === 'vse' ? 'Hledání' : PAGES[path][0]} <small>${found.length}</small></h1>
      <form class="filters lfil" data-do="filtr" data-path="${path}" data-auto><input type="hidden" name="raz" value="${f.raz}"><input type="hidden" name="stav" value="${f.stav}">
        ${path === 'vse' ? h`<input type="hidden" name="q" value="${f.q}">` : h`<input type="search" name="q" value="${f.q}" placeholder="Hledat v seznamu" aria-label="Hledat v seznamu">`}
        ${['kat', 'kdo', 'dod', 'zal', 'rek'].map((k) => (f[k] ? h`<input type="hidden" name="${k}" value="${f[k]}">` : ''))}
        ${hidden ? '' : h`<button type="button" class="btn small fmore" data-do="dalsifiltry" aria-expanded="${more}">${icon('filtr')}${more ? 'Méně filtrů' : 'Další filtry'}</button>`}
        ${active.length ? h`<a class="fclear" href="${noFilter}"><span aria-hidden="true">×</span>Zrušit<em> filtry</em></a>` : ''}</form></div>
    ${path === 'vse' ? '' : h`<nav class="whotabs" aria-label="Stav">${map(defs, (k, [label]) => (k === 'nova' && k !== state && !count({ stav: k }) ? '' : h`<a href="${href(path, { ...f, stav: k === 'vse' ? '' : k, str: '' })}" ${k === state ? raw('aria-current="true"') : ''}>${icon(TAB_ICON[k])}${label} <small>${count({ stav: k })}</small></a>`))}</nav>`}
    <div class="fgroups">${sees('vsechny') ? group('kdo', 'Montér', S.users.filter((u) => u.installer && u.active).map((u) => [u.id, surname(u), badge(u), u.name])) : ''}${group('kat', 'Typ výrobku', map(CATEGORIES, (k, l) => [k, l, icon(k)]))}
      ${more ? h`${group('dod', 'Dodavatel', S.suppliers.filter((x) => x.active).sort(byName).map((x) => [x.id, x.name]), true)}${sees('penize') ? group('zal', 'Záloha', map(CRM.DEPOSITS, (k, [l]) => [k, l, icon(k === 'ano' ? 'check' : 'penize')])) : ''}${group('rek', 'Reklamace', [['1', 'S reklamací', icon('reklamace')]])}` : ''}</div>`,
    empty: h`<p class="empty">${active.length || f.q || state !== 'vse' ? 'Tomuto výběru nic neodpovídá.' : path === 'objednavky' || path === 'hormann' ? 'Zatím tu nic není. Objednávku vytvoříte z poptávky.' : 'Zatím tu nic není.'}</p>`,
  };
}
function pageList(path, f) {
  const x = listParts(path, f);
  return [path, h`<div data-list>${x.top}</div>
    ${x.shown.length ? rows(x.shown, { orders: x.orders, closed: x.closed, head: x.head, words: CRM.wordsOf(f.q) }) : x.empty}
    ${x.aside ? h`<p class="other">Hledání odpovídá i něco vyřízeného: <a href="${href('vyrizene', { q: f.q })}">zobrazit ve Vyřízených (${x.aside})</a></p>` : ''}${x.pager}`, path === 'vse' ? f.q : ''];
}

/* Záznam vedle seznamu. Adresa patří záznamu, seznam si pamatuje beside i s filtrem a stránkou. */
const LISTS = /^#\/(poptavky|objednavky|hormann|vse|vyrizene)(\?|$)/;
let fullWidth = false; // záznam přes celou šířku, platí jen do návratu na seznam
let beside = '';
let besideAt = 0; // pořadí naposledy otevřeného záznamu, kdyby po vyřízení z výběru zmizel
let besidePage = false; // stránku seznamu si člověk vybral sám
/** Vejde se vedle menu seznam i záznam? Se skrytým menu stačí menší okno. */
const fits = () => innerWidth > 820 && innerWidth - (localStorage.getItem(menuKey) === '1' ? 64 : 212) >= 860;
const split = () => fits() && !fullWidth;
/** Přejde na seznam. Když je vedle otevřený záznam, změní se jen seznam. */
function goList(hash) {
  if (!app.querySelector('.panes')) return go(hash);
  beside = hash;
  besidePage = /[?&]str=/.test(hash);
  lastLists.set(hash.slice(2).split('?')[0], hash);
  return render();
}
/** Lišta nad otevřeným záznamem: předchozí, další, celá šířka a zavřít. */
function paneTools(list, at) {
  const step = (n, sign, label) => (list[n] ? h`<a class="rb" href="#/z/${list[n].id}" title="${label}" aria-label="${label}">${sign}</a>` : h`<span class="rb none" aria-hidden="true">${sign}</span>`);
  const both = split();
  return h`<div class="ptool">${both ? '' : h`<a class="back" href="${beside}"><span class="rb" aria-hidden="true">‹</span>Zpět na seznam</a>`}
    <span class="steps">${step((at >= 0 ? at : besideAt) - 1, '↑', 'Předchozí záznam')}${step(at >= 0 ? at + 1 : besideAt, '↓', 'Další záznam')}<span class="at">${at >= 0 ? `${at + 1} z ${list.length}` : ''}</span></span>
    ${fits() ? h`<button class="btn small wideonly" data-do="celasirka">${both ? 'Přes celou šířku' : 'Zobrazit seznam vedle'}</button>` : ''}${both ? h`<a class="rb" href="${beside}" title="Zavřít záznam" aria-label="Zavřít záznam">×</a>` : ''}</div>`;
}
/** Montér má seznam vedle záznamu, jen když z něj přišel a smí na něj. */
const besideOk = (nav) => Boolean(beside) && !beside.startsWith('#/vse') && [nav, beside.slice(2).split('?')[0]].every(mayOpen);
function withList(c, [nav, content]) {
  if (isInstaller() && !besideOk(nav)) return ['prace', content];
  const parse = () => { const [path, query = ''] = beside.replace(/^#\//, '').split('?'); return [path, Object.fromEntries(new URLSearchParams(query))]; };
  // Seznam, ze kterého se přišlo, zůstane. Jen nový druh záznamu (poptávka → objednávka) otevře svůj seznam.
  if (!beside || (['poptavky', 'objednavky', 'hormann'].includes(parse()[0]) && nav !== 'vyrizene' && parse()[0] !== nav)) beside = href(nav);
  const [path, f] = parse();
  const list = sorted(CRM.search(S, listName(path), f), f.raz);
  const at = list.indexOf(c);
  if (at >= 0) {
    besideAt = at;
    if (!besidePage) f.str = Math.floor(at / pageSize()) + 1;
  }
  const tools = paneTools(list, at);
  if (!split()) return [nav, h`${tools}${content}`];
  const x = listParts(path, f, c.id);
  return [path === 'vse' ? nav : path, h`<div data-list>${x.top}</div><div class="panes"><div class="pl" data-list>${x.shown.length ? rows(x.shown, { closed: x.closed, words: CRM.wordsOf(f.q), selected: c.id }) : x.empty}${x.pager}</div><div class="pr">${tools}${content}</div></div>`, path === 'vse' ? f.q : ''];
}

/* ---------- Nastavení ---------- */

function pageSettings() {
  const userDlg = (u) => h`<dialog id="clovek-${u?.id ?? 'novy'}"><form data-do="clovek" data-row="${u?.id ?? ''}"><h2>${u?.name ?? 'Přidat člověka'}</h2>${field('Jméno', 'name', u?.name, 'required maxlength="80"')}
    <div class="grid2">${field('Písmeno', 'mark', u?.mark, 'maxlength="2" placeholder="např. B"')}${field('Barva', 'color', u?.color ?? '#3d5a80', 'type="color"')}</div>
    <fieldset class="pick"><legend>Role</legend><div class="cats two2">${[['monter', 'servis', 'Montér'], ['spravce', 'zakaznici', 'Správce']].map(([k, i, l]) => h`<label><input type="radio" name="role" value="${k}" ${(k === 'spravce') === (u ? CRM.isAdmin(u) : false) ? 'checked' : ''}><span>${icon(i)}${l}</span></label>`)}</div></fieldset>
    <label class="tickbox alsojobs"><input type="checkbox" name="installer" ${u?.installer ? 'checked' : ''}> Jezdí i na montáže, jde přiřadit k práci</label>
    ${u ? h`<label class="tickbox"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Aktivní</label>` : ''}<div class="actions"><button class="btn primary">Uložit</button>${closeBtn}</div></form></dialog>`;
  const supDlg = (s) => h`<dialog id="dodavatel-${s?.id ?? 'novy'}"><form data-do="dodavatel" data-row="${s?.id ?? ''}"><h2>${s?.name ?? 'Přidat dodavatele'}</h2>${field('Název', 'name', s?.name, 'required maxlength="80"')}
    <div class="grid2">${field('Telefon', 'phone', s?.phone, 'type="tel"')}${field('E-mail', 'email', s?.email, 'type="email"')}</div>${field('Poznámka', 'note', s?.note)}
    ${s ? h`<label class="tickbox"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Nabízet při výběru</label>` : ''}<div class="actions"><button class="btn primary">Uložit</button>${closeBtn}</div></form></dialog>`;
  const removeAsk = (u) => {
    const n = CRM.openJobsOf(S, u.id).filter((c) => !c.deleted).length;
    return `Smazat ${u.name}?${n ? ` Nedokončených prací: ${n}. Zůstanou v CRM, jen už u nich nebude.` : ''} U hotových prací a v historii jméno zůstane.`;
  };
  const trash = S.cases.filter((c) => c.deleted);
  return ['nastaveni', h`<div class="head"><h1>Nastavení</h1></div><div class="cols even"><div>
    <section class="card"><h2>Kdo teď s CRM pracuje</h2><p>Podle toho se podepisuje historie a montér vidí svou práci. Ve zkušební verzi se nikdo nepřihlašuje.</p>
      <form data-do="ja" data-auto><select name="me" aria-label="Kdo pracuje">${options(S.users.filter((u) => u.active).map((u) => [u.id, u.name]), S.me)}</select></form></section>
    <section class="card"><div class="cardhead"><h2>Lidé a montéři</h2><button class="btn" data-open="clovek-novy">${icon('plus')}Přidat</button></div>
      ${S.users.filter((u) => !u.gone).map((u) => h`<div class="line ${u.active ? '' : 'off'}">${badge(u)}<div><b>${u.name}</b><small>${[CRM.isAdmin(u) ? 'správce' : 'montér', CRM.isAdmin(u) && u.installer && 'jezdí i na montáže', !u.active && 'neaktivní'].filter(Boolean).join(', ')}</small></div><span class="lineacts"><button class="link" data-open="clovek-${u.id}">Upravit</button><button class="link danger" data-do="clovekpryc" data-row="${u.id}" data-confirm="${removeAsk(u)}">Smazat</button></span></div>${userDlg(u)}`)}${userDlg()}</section>
    <section class="card"><h2>Co vidí montér</h2><p>Správce vidí vždycky všechno. Montér má svou práci a k tomu, co je tu zapnuté.</p>
      <form data-do="vidi" data-auto class="sees">${map(CRM.SEES, (k, [label, , note]) => h`<label class="tickbox"><input type="checkbox" name="${k}" ${CRM.installerSees(S, k) ? 'checked' : ''}><span>${label}${note ? h`<small>${note}</small>` : ''}</span></label>`)}</form>
      <p class="hint">Jen to zpřehlední obrazovku, není to ochrana. Dokud se nikdo nepřihlašuje, může se každý přepnout na správce.</p></section>
    <section class="card"><div class="cardhead"><h2>Dodavatelé</h2><button class="btn" data-open="dodavatel-novy">${icon('plus')}Přidat</button></div>
      ${S.suppliers.filter((s) => !s.gone).sort(byName).map((s) => h`<div class="line ${s.active ? '' : 'off'}"><div><b>${s.name}</b><small>${[s.phone, s.email, s.note, !s.active && 'skrytý'].filter(Boolean).join(', ')}</small></div><span class="lineacts"><button class="link" data-open="dodavatel-${s.id}">Upravit</button><button class="link danger" data-do="dodavatelpryc" data-row="${s.id}" data-confirm="Smazat dodavatele ${s.name}? U záznamů, kde už je vybraný, zůstane.">Smazat</button></span></div>${supDlg(s)}`)}${supDlg()}</section>
  </div><div>
    <section class="card"><h2>Kalendář</h2><form data-do="delka" data-auto><label class="f"><span>Obvyklá délka jedné práce, podle ní se hlídají kolize</span><select name="hours">${options([0.5, 1, 1.5, 2, 3, 4].map((n) => [n, `${String(n).replace('.', ',')} h`]), S.settings.hours)}</select></label></form></section>
    <section class="card"><h2>Záloha</h2><form data-do="obvyklazaloha" class="depform">${field('Obvyklá výše zálohy, předvyplní se u každé nové', 'size', S.settings.deposit, 'maxlength="40" autocomplete="off" placeholder="třeba 50 % nebo 20 000"')}<button class="btn">Uložit</button></form></section>
    <section class="card"><h2>Data v tomto prohlížeči</h2><p>Smazáním dat prohlížeče o záznamy přijdete. Do souboru si je můžete uložit nebo přenést na jiné zařízení.</p>
      <div class="actions"><button class="btn" data-do="zaloha">Uložit do souboru</button><button class="btn" data-do="vybrat">Načíst ze souboru</button><button class="btn danger" data-do="vymazat" data-confirm="Opravdu smazat všechny záznamy, fotky i nastavení? Nejde to vrátit.">Smazat vše</button></div>
      <input type="file" id="soubor" accept=".json,application/json" hidden>
      ${hasOld ? h`<p class="hint oldcopy">Před zjednodušením CRM se uložila kopie původních dat. <button class="link" data-do="zaloha" data-old="1">Stáhnout původní data</button></p>` : ''}</section>
    <section class="card" id="ukazkovadata"><h2>Ukázková data</h2><p>Smaže všechny záznamy i fotky, které teď v CRM jsou, a nahraje asi 60 nových vymyšlených. Lidé, dodavatelé a nastavení zůstanou. Záznamy připravené na zkoušení najdete hledáním slova „vyzkoušení“.</p>
      <div class="actions"><button class="btn primary" data-do="ukazkaznovu" data-confirm="Nahrát nová ukázková data? Všechny současné záznamy i fotky se smažou, i ty, které jste zapsali sami. Lidé, dodavatelé a nastavení zůstanou. Nejde to vrátit.">Nahrát nová ukázková data</button></div>
      <p class="hint">Chcete si svoje záznamy nechat? <button class="link" data-do="ukazka">Jen přidat ukázku k současným</button></p></section>
    <section class="card"><h2>Koš</h2>${trash.length ? '' : h`<p class="empty">Koš je prázdný.</p>`}
      ${trash.map((c) => h`<div class="line"><div><b>${CRM.numberOf(c)} ${c.customer}</b></div><button class="link" data-do="obnovit" data-row="${c.id}">Obnovit</button></div>`)}</section>
  </div></div>`];
}

const pageNoAccess = () => ['', h`<div class="notice"><h1>Tohle montér nevidí</h1><p>Zapnout to může správce v Nastavení, v části Co vidí montér.</p><a class="btn primary" href="#/">Moje práce</a></div>`];
const pageMissing = () => ['', h`<div class="notice"><h1>Tady nic není</h1><p>Záznam neexistuje nebo byl smazán.</p><a class="btn primary" href="#/">Na přehled</a></div>`];

/* ---------- Vykreslení ---------- */

/** Adresy ze starší verze, ať fungují uložené odkazy. */
const MOVED = { zakazky: 'objednavky', servis: 'poptavky?stav=servis', reklamace: 'objednavky?rek=1', faktury: 'objednavky', den: 'kalendar' };
function route() {
  const old = MOVED[location.hash.slice(2).split('?')[0]];
  if (old) { history.replaceState(null, '', `#/${old}`); shownHash = location.hash; }
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const q = Object.fromEntries(new URLSearchParams(query));
  if (isInstaller() && !mayOpen(path) && !/^(z|zakaznik|nova)\//.test(path)) return pageNoAccess();
  if (!path) return isInstaller() ? pageWork(q) : pageOverview();
  if (path === 'prace') return pageWork(q);
  if (path === 'kalendar') return pageCalendar(q);
  if (path === 'historie') return pageHistory(q);
  if (path === 'zakaznici') return pageCustomers(q);
  if (path.startsWith('zakaznik/')) return pageCustomer(decodeURIComponent(path.slice(9)));
  if (path === 'nastaveni') return pageSettings();
  if (isListPath(path)) return pageList(path, q);
  const add = path.match(/^nova\/(poptavka|servis)$/);
  if (add) return pageForm(add[1], null, q.z ? CRM.customers(S).find((x) => x.key === q.z) : undefined);
  const m = path.match(/^z\/(\d+)(\/upravit)?$/);
  const c = m && S.cases.find((x) => x.id === Number(m[1]) && !x.deleted);
  if (!c) return pageMissing();
  return m[2] ? pageForm(c.section, c) : withList(c, pageDetail(c));
}

let shownHash = null;
function render() {
  const keep = shownHash === location.hash ? scrollY : 0;
  const SIDEWAYS = '.cal';
  const side = shownHash === location.hash ? [...app.querySelectorAll(SIDEWAYS)].map((x) => x.scrollLeft) : [];
  const sideTop = app.querySelector('.calside')?.scrollTop;
  const same = shownHash === location.hash;
  const scrolls = ['.pl', '.pr'].map((x) => app.querySelector(x)?.scrollTop);
  if (LISTS.test(location.hash)) beside = location.hash;
  else if (!/^#\/z\//.test(location.hash)) beside = '';
  if (!same) besidePage = false;
  if (!/^#\/z\//.test(location.hash)) fullWidth = false;
  const on = document.activeElement?.closest?.('#app [data-bill]');
  const typed = on && { at: `[data-bill="${on.dataset.bill}"][data-row="${on.dataset.row}"][data-key="${on.dataset.key}"]`, value: on.value };
  shownHash = location.hash;
  lastLists.set(location.hash.slice(2).split('?')[0], location.hash);
  app.innerHTML = scoped(() => layout(...route()));
  applyMenu();
  holdBar();
  document.title = `${app.querySelector('h1')?.textContent.trim() ?? 'Přehled'} · Firma Janů CRM`;
  loadPhotos(app);
  app.querySelectorAll(SIDEWAYS).forEach((x, i) => { if (side[i]) x.scrollLeft = side[i]; });
  if (sideTop && app.querySelector('.calside')) app.querySelector('.calside').scrollTop = sideTop;
  const [left, right] = ['.pl', '.pr'].map((x) => app.querySelector(x));
  if (left) {
    left.scrollTop = scrolls[0] ?? 0;
    if (same) right.scrollTop = scrolls[1] ?? 0;
    const row = !besidePage && left.querySelector('.sel');
    if (row) {
      const [a, b] = [row.getBoundingClientRect(), left.getBoundingClientRect()];
      if (a.top < b.top || a.bottom > b.bottom) left.scrollTop += a.top - b.top - (b.height - a.height) / 2;
    }
  }
  // Po zápisu čísla faktury se dá tabulátorem psát dál.
  if (typed) { const box = app.querySelector(typed.at); if (box) { box.focus({ preventScroll: true }); if (typed.value !== box.value) box.value = typed.value; box.select(); } }
  scrollTo(0, keep);
  fillCard();
}
/** Spodní lišta na mobilu drží u okraje toho, co je opravdu vidět, i po přiblížení. Při psaní ustoupí klávesnici. */
function holdBar() {
  const view = window.visualViewport;
  const bar = app.querySelector('.side');
  if (!view || !bar || innerWidth > 820) return;
  const field = document.activeElement?.matches('input:not([type=checkbox], [type=radio], [type=file]), textarea');
  document.body.classList.toggle('typing', Boolean(field) && view.height * view.scale < document.documentElement.clientHeight - 120);
  const now = parseFloat(bar.style.getPropertyValue('--nudge')) || 0;
  const move = Math.round(view.offsetTop + view.height - (bar.getBoundingClientRect().bottom - now));
  bar.style.setProperty('--nudge', `${Math.abs(move) > 1 ? move : 0}px`);
}
for (const kind of ['resize', 'scroll']) window.visualViewport?.addEventListener(kind, holdBar);
// iPhone po zavření klávesnice hlásí nové rozměry se zpožděním.
document.addEventListener('focusout', () => { for (const wait of [100, 400]) setTimeout(holdBar, wait); });

/** Po změně šířky okna nebo menu přidá či schová seznam vedle záznamu. Rozdělané okno nechá být. */
function refit() {
  if (S && (!isInstaller() || app.querySelector('.ptool')) && /^#\/z\/\d+$/.test(location.hash) && split() !== Boolean(app.querySelector('.panes')) && !document.querySelector('dialog[open]')) render();
}
addEventListener('resize', refit);
function go(hash) {
  if (location.hash === hash) onNavigate();
  else if (cardBox()) location.replace(hash); // Zpět pak vede rovnou na původní záznam
  else location.hash = hash; // překreslí hashchange
}
let pendingFlash = null;
let flashTimer;
/** Zpráva dole. Potvrzení po chvíli zmizí, chyba a varování počkají na zavření. */
function flash(text, bad = false) {
  clearTimeout(flashTimer);
  const p = app.querySelector('.flash');
  if (!p) return;
  p.className = bad ? 'error' : 'flash';
  p.classList.add('flash');
  if (text instanceof Html) p.innerHTML = text.s;
  else p.textContent = text;
  p.insertAdjacentHTML('beforeend', '<button class="shut" data-shut aria-label="Zavřít zprávu">×</button>');
  p.hidden = false;
  const leave = () => { if (p.matches(':hover, :focus-within')) flashTimer = setTimeout(leave, 3000); else p.hidden = true; };
  if (!bad && !p.querySelector('.bad')) flashTimer = setTimeout(leave, 12000);
}
function onNavigate() {
  render();
  if (pendingFlash) flash(pendingFlash);
  pendingFlash = null;
}

/* ---------- Akce ---------- */

const text = (f, k) => String(f.get(k) ?? '').replace(/\r/g, '').trim();
const caseId = () => Number(location.hash.match(/^#\/z\/(\d+)/)?.[1]);
const onCase = (fn, photos, id = caseId()) => change((s, ph) => fn(s, CRM.find(s, id), ph), photos);
const rowId = (el) => Number(el.dataset.row) || caseId();
let after = null; // co se má otevřít po překreslení
/** Poslední krok jde vrátit jedním kliknutím: záznam se vrátí do podoby před ním, historie zůstane. */
let lastStep = null;
async function step(id, fn, message) {
  let before;
  const c = await change((s) => { const x = CRM.find(s, id); before = structuredClone(x); fn(s, x); return x; });
  const made = JSON.stringify({ ...before, events: 0 }) !== JSON.stringify({ ...c, events: 0 });
  if (!made) return 'Nic se nezměnilo.';
  lastStep = { id, before };
  openJobs.delete(id);
  const closed = CRM.isOpen(before) && !CRM.isOpen(c);
  return h`${c.customer}: ${typeof message === 'function' ? message(c) : message}.${closed ? h` Je ve <a href="#/vyrizene">Vyřízených</a>.` : ''} <button class="link" data-do="vratit">Vrátit zpět</button>`;
}
const STEP_SAID = { zamereno: 'zaměřeno', nabidka: 'nabídka je hotová', vyrizeno: 'vyřízeno', zamerit: 'zpátky k zaměření', nevyrizeno: 'zase nevyřízeno', objednano: 'objednáno', hotovo: 'montáž hotová, zbývá vydaná faktura' };
const doStep = (id, to) => step(id, (s, c) => (to === 'hotovo' ? CRM.setMounted(s, c, true) : CRM.isOrder(c) ? CRM.setStep(s, c, to, true) : CRM.setState(s, c, to)), STEP_SAID[to]);
const shutWindow = (el) => el.closest('dialog')?.close();
/** Zápis čísla faktury z políčka v seznamu nebo v detailu. */
const saveBill = (el) => run(() => step(Number(el.dataset.row), (s, c) => (el.dataset.bill === 'fav' ? CRM.setFav(s, c, el.value) : CRM.setFap(s, c, { [el.dataset.key]: el.value })), (c) => billSaid(c, el.dataset.bill)));
function billSaid(c, kind) {
  if (kind === 'fav') return c.fav ? `faktura vydaná ${c.fav}, objednávka je vyřízená` : CRM.hasFav(c) ? 'faktura vydaná, objednávka je vyřízená' : 'vydaná faktura zrušená';
  if (CRM.hasFap(c)) return 'faktura přijatá, připraveno k montáži';
  return CRM.fapCount(c) ? `uloženo, chybí faktura: ${CRM.fapKeys(c).filter((k) => !c.fap[k]).map(supplierName).join(', ')}` : 'přijatá faktura zrušená';
}
/** Potvrzení nového termínu: upozorní na kolizi. */
function planMessage(c) {
  const hit = CRM.clashes(S, c);
  const what = `${c.customer}: ${c.plannedOn ? `${dayName(c.plannedOn).toLowerCase()}${c.plannedTime ? ` v ${c.plannedTime}` : ''}` : 'bez termínu'}${c.users.length ? `, ${people(c).map((u) => u.name).join(', ')}` : ''}`;
  return h`${what.replace(/\.$/, '')}.
    ${hit.length ? h`<b class="bad">Kolize: ${hit.map((x) => `${x.customer} v ${x.plannedTime}`).join(', ')}.</b>` : ''}
    ${troubles(c).map((t) => h`<b class="bad">${t.replace(/\.$/, '')}.</b> `)}<button class="link" data-do="vratit">Vrátit zpět</button>`;
}
function attach(c, item, photos, kind = '') {
  for (const [id] of photos) c.photos.push({ id, item, at: today(), kind });
}
function dropPhotos(c, ph, test) {
  c.photos.filter(test).forEach((p) => ph.delete(p.id));
  c.photos = c.photos.filter((p) => !test(p));
}
/** Zaškrtnutí dodavatelé a případně nově napsaný. */
function suppliersFrom(s, f) {
  const ids = f.getAll('suppliers').map(Number);
  const name = text(f, 'supplierNew');
  if (!name) return ids;
  let x = s.suppliers.find((y) => CRM.fold(y.name) === CRM.fold(name));
  if (!x) s.suppliers.push(x = { id: CRM.newId(s), name, phone: '', email: '', note: '', active: true });
  else if (x.gone) { delete x.gone; x.active = true; } // znovu napsaný smazaný dodavatel se vrátí
  return [...new Set([...ids, x.id])];
}

/** Každá akce dostane prvek a data formuláře. Vrácený text se ukáže jako potvrzení. */
const ACTIONS = {
  kalendar(el) {
    localStorage.setItem(calKey, el.dataset.view);
    if (!el.dataset.day) return undefined;
    go(href('kalendar', { den: el.dataset.day, q: new URLSearchParams(location.hash.split('?')[1]).get('q') ?? '' }));
    return null;
  },
  osa(el) { localStorage.setItem(axisKey, el.dataset.axis); },
  kalfiltr(el) {
    const f = calFilter();
    const { key, value } = el.dataset;
    f[key] = f[key].includes(value) ? f[key].filter((x) => x !== value) : [...f[key], value];
    localStorage.setItem(calFilterKey, JSON.stringify(f));
    after = () => app.querySelector(`.calside [data-key="${key}"][data-value="${value}"]`)?.focus({ preventScroll: true });
  },
  pracepohled(el) { localStorage.setItem(workViewKey, el.dataset.view); },
  dalsifiltry() { moreFilters = !moreFilters; },
  kalpanel() { localStorage.setItem(calPanelKey, calPanel() ? 'ne' : 'ano'); after = () => app.querySelector('.calpanel')?.focus({ preventScroll: true }); },
  kalvyber(el, f) { localStorage.setItem(calFilterKey, JSON.stringify({ ...calFilter(), stav: text(f, 'stav') })); },
  kalzrusit() {
    localStorage.removeItem(calFilterKey);
    if (/[?&]q=/.test(location.hash)) go(href('kalendar', { den: new URLSearchParams(location.hash.split('?')[1]).get('den') ?? '' }));
  },
  menu() {
    localStorage.setItem(menuKey, document.body.classList.contains('slim') ? '' : '1');
    applyMenu();
    refit();
    return null; // stránka se nepřekresluje, rozepsaný formulář zůstane
  },
  celasirka() { fullWidth = split(); },
  nastranku(el, f) {
    localStorage.setItem(pageSizeKey, f.get('size'));
    besidePage = false;
    const [path, query] = (app.querySelector('.panes') ? beside : location.hash).split('?');
    const q = new URLSearchParams(query);
    if (!q.has('str') && !q.has('hotove')) return undefined;
    q.delete('hotove');
    q.delete('str'); // jiný počet na stránku začíná zase od první
    goList(`${path}${q.size ? `?${q}` : ''}`);
    return null;
  },
  hledat: (el, f) => { clearTimeout(typing); go(href('vse', { q: text(f, 'q') })); return null; },
  filtr: (el, f) => { clearTimeout(typing); goList(href(el.dataset.path, Object.fromEntries(f))); return null; },
  async ukazka() {
    const draw = sketches();
    await change((s, ph) => { putSketches(ph, draw, CRM.addSamples(s)); CRM.logShared(s, 'Vložena ukázková data'); });
    pendingFlash = 'Ukázková data jsou vložená. Smažete je v Nastavení tlačítkem „Smazat vše“.';
    go('#/');
    return null;
  },
  async ukazkaznovu() {
    const draw = sketches();
    await change((s, ph) => { ph.clear(); s.cases = []; s.absences = []; s.events = []; putSketches(ph, draw, CRM.addSamples(s)); CRM.logShared(s, 'Všechny záznamy nahrazené novou ukázkou'); });
    pendingFlash = 'Nová ukázková data jsou nahraná.';
    go('#/');
    return null;
  },

  /* Nový záznam a údaje */
  async navrh(el, f) {
    const data = itemData(f);
    const list = [...draftsOf()];
    const at = el.dataset.at === '' ? list.length : Number(el.dataset.at);
    list[at] = { data, photos: [...(list[at]?.photos ?? []), ...await readPhotos(el)] };
    setDrafts(list);
    shutWindow(el);
    if (f.get('more')) openDraft('novy');
    return null;
  },
  navrhpryc(el) {
    setDrafts(draftsOf().filter((x, i) => i !== Number(el.dataset.at)));
    shutWindow(el);
    return null;
  },
  async ulozit(el, f) {
    const id = Number(el.dataset.id);
    const data = { users: f.getAll('users').map(Number) };
    for (const k of ['customer', 'contact', 'phone', 'email', 'address', 'description', 'receivedOn', 'plannedOn', 'plannedTime']) data[k] = text(f, k);
    if (!data.customer) throw new UserError('Vyplňte jméno zákazníka nebo firmy.');
    const products = id ? [] : draftsOf();
    const c = await change((s) => {
      const saved = CRM.saveCase(s, id, f.get('section'), { ...data, suppliers: suppliersFrom(s, f) });
      CRM.setDeposit(s, saved, depositFrom(f));
      for (const x of products) {
        const item = { id: CRM.newId(s), ...x.data };
        saved.items.push(item);
        attach(saved, item.id, x.photos);
      }
      return saved;
    }, products.flatMap((x) => x.photos.map(([key, blob]) => [key, blob])));
    pendingFlash = id ? 'Uloženo.' : `${SECTIONS[c.section].one} ${CRM.numberOf(c)} je ${c.section === 'servis' ? 'založený' : 'založená'}.`;
    go(`#/z/${c.id}`);
    return null;
  },
  async produkt(el, f) {
    const id = Number(el.dataset.item);
    const data = itemData(f);
    const photos = await readPhotos(el);
    await onCase((s, c) => {
      let it = c.items.find((x) => x.id === id);
      if (id && !it) throw new UserError('Produkt už neexistuje.');
      if (it) Object.assign(it, data);
      else c.items.push(it = { id: CRM.newId(s), ...data });
      attach(c, it.id, photos);
      CRM.log(s, c, `${id ? 'Upraven' : 'Přidán'} produkt: ${CRM.productName(data)}`);
    }, photos);
    if (f.get('more')) after = () => document.getElementById('produkt-novy')?.showModal();
  },
  produktpryc: (el) => onCase((s, c, ph) => {
    const id = Number(el.dataset.item);
    const it = c.items.find((x) => x.id === id);
    if (!it) return;
    dropPhotos(c, ph, (p) => p.item === id);
    c.items = c.items.filter((x) => x !== it);
    CRM.log(s, c, `Smazán produkt: ${[CRM.productName(it), it.note, it.note2].filter(Boolean).join(', ')}`);
  }),
  poznamka: (el, f) => onCase((s, c) => { if (text(f, 'text')) CRM.log(s, c, text(f, 'text'), 'poznamka'); }, [], rowId(el)),
  async fotky(el) {
    const photos = await readPhotos(el);
    const kind = el.dataset.kind ?? '';
    if (photos.length) await onCase((s, c) => { attach(c, Number(el.dataset.item), photos, kind); CRM.log(s, c, `Přidané fotky${{ pred: ' před', po: ' po' }[kind] ?? ''}: ${photos.length}`); }, photos, rowId(el));
  },
  fotkapryc: (el) => onCase((s, c, ph) => { dropPhotos(c, ph, (p) => p.id === el.dataset.photoId); CRM.log(s, c, 'Smazána fotka'); }, [], rowId(el)),

  /* Kroky */
  async dalsikrok(el) { const said = await doStep(rowId(el), el.dataset.step); shutWindow(el); return said; },
  async vratit() {
    const undo = lastStep;
    if (!undo) throw new UserError('Tohle už jedním kliknutím vrátit nejde, změňte to v detailu.');
    if (undo.back) {
      await change(undo.back);
      lastStep = null;
      return 'Je to zase jako předtím.';
    }
    const c = await change((s) => {
      const x = CRM.find(s, undo.id);
      const { events, photos } = x;
      Object.assign(x, structuredClone(undo.before), { events, photos });
      CRM.log(s, x, CRM.UNDONE);
      CRM.renumber(s, x);
      return x;
    });
    lastStep = null;
    return `${c.customer}: je to zase jako předtím.`;
  },
  async faktury(el, f) {
    const id = rowId(el);
    const { kind } = el.dataset;
    const bills = Object.fromEntries([...f].filter(([k]) => k.startsWith('fap-')).map(([k, v]) => [k.slice(4), v]));
    if (!f.get('off') && !f.get('tick') && ![...f].some(([k, v]) => /^fa[pv]/.test(k) && v.trim()) && !CRM.stepDone(CRM.find(S, id), kind)) throw new UserError('Napište číslo faktury, nebo zvolte Hotovo i bez čísla.');
    const said = await step(id, (s, c) => {
      if (f.get('off')) { CRM.setStep(s, c, kind, false); return; }
      if (kind === 'fav') CRM.setFav(s, c, f.get('fav')); else CRM.setFap(s, c, bills);
      if (f.get('tick')) CRM.setStep(s, c, kind, true);
    }, (c) => billSaid(c, kind));
    shutWindow(el);
    return said;
  },
  async montovano(el) {
    return step(rowId(el), (s, c) => CRM.setMounted(s, c, Boolean(el.dataset.on)), el.dataset.on ? STEP_SAID.hotovo : 'montáž ještě není hotová');
  },
  async uzavrit(el, f) {
    const said = await step(rowId(el), (s, c) => CRM.setState(s, c, 'vyrizeno', text(f, 'why')), 'vyřízeno bez objednávky');
    shutWindow(el);
    return said;
  },
  async objednavka(el) {
    const id = rowId(el);
    const said = await step(id, (s, c) => CRM.toOrder(s, c, Boolean(el.dataset.hormann)), (c) => `vytvořená objednávka ${CRM.numberOf(c)}`);
    shutWindow(el);
    if (caseId() === id) return said;
    pendingFlash = said;
    go(`#/z/${id}`);
    return null;
  },
  async zrusit(el, f) {
    const said = await step(rowId(el), (s, c) => CRM.setCancelled(s, c, !c.cancelled, f ? text(f, 'why') : ''), (c) => (c.cancelled ? 'objednávka zrušená' : 'objednávka obnovená'));
    shutWindow(el);
    return said;
  },
  async rada(el) { const said = await step(rowId(el), (s, c) => CRM.setSeries(s, c, !c.hormann), (c) => `nové číslo ${CRM.numberOf(c)}`); shutWindow(el); return said; },
  async zalohau(el, f) {
    const said = await step(rowId(el), (s, c) => CRM.setDeposit(s, c, f.get('off') ? null : { size: CRM.depositSize(f.get('size')), paid: Boolean(f.get('paid')) }), (c) => (!c.deposit ? 'záloha zrušená' : `záloha${c.deposit.size ? ` ${c.deposit.size}` : ''} ${c.deposit.paid ? 'zaplacená' : 'zatím nezaplacená'}`));
    shutWindow(el);
    return said;
  },
  async reklamace(el, f) { const said = await step(rowId(el), (s, c) => CRM.setClaim(s, c, text(f, 'text')), 'reklamace zapsaná'); shutWindow(el); return said; },
  async reklamacehotova(el) { const said = await step(rowId(el), (s, c) => CRM.setClaim(s, c, ''), 'reklamace vyřešená'); shutWindow(el); return said; },
  async smazat() {
    const was = pathOf(CRM.find(S, caseId()));
    await onCase((s, x) => { x.deleted = true; CRM.log(s, x, 'Přesunuto do koše'); });
    pendingFlash = 'Záznam je v koši. Obnovit ho můžete v Nastavení.';
    go(href(was));
    return null;
  },
  async obnovit(el) {
    const c = await change((s) => { const x = s.cases.find((y) => y.id === Number(el.dataset.row)); x.deleted = false; CRM.renumber(s, x); CRM.log(s, x, 'Obnoveno z koše'); return x; });
    return `Záznam ${CRM.numberOf(c)} je obnovený.`;
  },

  /* Termíny */
  async plan(el, f) {
    const id = rowId(el);
    const also = f.getAll('also').map(Number);
    const users = f.getAll('users').map(Number);
    await step(id, (s, c) => {
      CRM.plan(s, c, { date: text(f, 'date'), time: text(f, 'time'), hours: Number(f.get('hours')) || 0, users, days: Number(f.get('days')) || c.days });
      for (const x of also) CRM.plan(s, CRM.find(s, x), { date: text(f, 'date'), users });
    }, '');
    shutWindow(el);
    const c = CRM.find(S, id);
    return also.length ? h`${planMessage(c)} Na stejný den i: ${also.map((x) => CRM.find(S, x).customer).join(', ')}.` : planMessage(c);
  },
  async planpryc(el) { const said = await step(rowId(el), (s, c) => CRM.plan(s, c, { date: '' }), 'termín je zrušený'); shutWindow(el); return said; },
  async volno(el, f) {
    const a = { user: Number(f.get('user')), kind: text(f, 'kind'), from: text(f, 'from'), to: text(f, 'to') || text(f, 'from') };
    if (a.to < a.from) throw new UserError('Konec volna je dřív než začátek.');
    await change((s) => { s.absences.push({ id: CRM.newId(s), ...a }); });
    const hit = CRM.allVisits(S).filter((v) => !CRM.planDone(v) && v.users.includes(a.user) && v.plannedOn >= a.from && v.plannedOn <= a.to);
    after = () => openAway(hit.length ? `V té době už má naplánováno (v kalendáři je to označené): ${hit.map((v) => `${v.customer} ${d(v.plannedOn)}`).join(', ')}` : '');
  },
  async volnopryc(el) {
    await change((s) => { s.absences = s.absences.filter((a) => a.id !== Number(el.dataset.row)); });
    after = () => openAway();
  },
  tisk(el, f) {
    const html = printSheets(text(f, 'day') || today(), text(f, 'kind'), text(f, 'who'));
    shutWindow(el);
    printOut(html, text(f, 'kind') === 'tyden' || text(f, 'who') === 'firma');
    return null;
  },

  async kontakt(el, f) {
    const data = Object.fromEntries(['customer', 'phone', 'email'].map((k) => [k, text(f, k)]));
    if (!data.customer) throw new UserError('Vyplňte jméno zákazníka nebo firmy.');
    const first = await change((s) => {
      const x = CRM.customers(s).find((y) => y.key === el.dataset.key);
      x.cases.forEach((c) => { Object.assign(c, data); });
      return x.cases[0].id;
    });
    if (cardBox()) return undefined;
    pendingFlash = 'Uloženo.';
    go(customerHref(customerOf(CRM.find(S, first)).key));
    return null;
  },
  async obvyklazaloha(el, f) {
    await change((s) => { s.settings.deposit = CRM.depositSize(f.get('size')); });
    return S.settings.deposit ? `Uloženo. Nové zálohy budou mít předvyplněno ${S.settings.deposit}.` : 'Uloženo. Výše zálohy se předvyplňovat nebude.';
  },
  async delka(el, f) { await change((s) => { s.settings.hours = Number(f.get('hours')) || 1; }); return 'Uloženo.'; },



  async jsem(el) {
    await change((s) => { s.me = Number(el.dataset.user); });
    pendingFlash = `S CRM teď pracuje ${S.users.find((u) => u.id === S.me).name}.`;
    go('#/');
    return null;
  },
  async ja(el, f) { await change((s) => { s.me = Number(f.get('me')); }); return 'Uloženo.'; },
  async vidi(el, f) {
    await change((s) => { s.settings.see = Object.fromEntries(Object.keys(CRM.SEES).map((k) => [k, f.has(k)])); });
    return 'Uloženo. Platí pro všechny montéry.';
  },
  async clovek(el, f) {
    const data = { name: text(f, 'name'), mark: text(f, 'mark').toUpperCase(), color: text(f, 'color'), admin: f.get('role') === 'spravce', installer: f.get('role') !== 'spravce' || f.has('installer') };
    if (!data.name) throw new UserError('Vyplňte jméno.');
    await change((s) => {
      const u = s.users.find((x) => x.id === Number(el.dataset.row));
      if (u && u.id === s.me && !f.has('active')) throw new UserError('Nejdřív nahoře vyberte, že pracuje někdo jiný.');
      if (u) Object.assign(u, data, { active: f.has('active') });
      else s.users.push({ id: CRM.newId(s), ...data, active: true });
      CRM.needAdmin(s);
    });
    return 'Uloženo.';
  },
  async clovekpryc(el) {
    const id = Number(el.dataset.row);
    const undo = await change((s) => CRM.removeUser(s, id));
    lastStep = { back: (s) => CRM.restoreUser(s, undo) };
    return h`${S.users.find((u) => u.id === id).name}: smazáno. <button class="link" data-do="vratit">Vrátit zpět</button>`;
  },
  async dodavatelpryc(el) {
    const id = Number(el.dataset.row);
    const was = await change((s) => { const x = s.suppliers.find((y) => y.id === id); const on = x.active; Object.assign(x, { active: false, gone: true }); return on; });
    lastStep = { back: (s) => { const x = s.suppliers.find((y) => y.id === id); x.active = was; delete x.gone; } };
    return h`${supplierName(id)}: smazáno. <button class="link" data-do="vratit">Vrátit zpět</button>`;
  },
  async dodavatel(el, f) {
    const data = Object.fromEntries(['name', 'phone', 'email', 'note'].map((k) => [k, text(f, k)]));
    await change((s) => {
      const id = Number(el.dataset.row);
      if (!data.name) throw new UserError('Vyplňte název dodavatele.');
      if (s.suppliers.some((x) => x.id !== id && !x.gone && CRM.fold(x.name) === CRM.fold(data.name))) throw new UserError(`Dodavatel „${data.name}“ už v seznamu je.`);
      const x = s.suppliers.find((y) => y.id === id);
      if (x) Object.assign(x, data, { active: f.has('active') });
      else s.suppliers.push({ id: CRM.newId(s), ...data, active: true });
    });
    return 'Uloženo.';
  },
  /** Data i s fotkami do souboru. old = kopie z doby před zjednodušením. */
  async zaloha(el) {
    const old = el.dataset.old && await wait((await store('state')).get(OLD_COPY));
    const st = await store('photos');
    const [keys, blobs] = await Promise.all([wait(st.getAllKeys()), wait(st.getAll())]);
    const photos = {};
    for (const [i, k] of keys.entries()) {
      photos[k] = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blobs[i]); });
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'janajanu-crm', state: old || S, photos })], { type: 'application/json' }));
    a.download = old ? 'crm-puvodni-data.json' : `crm-zaloha-${today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return 'Záloha se stahuje.';
  },
  vybrat: () => { document.getElementById('soubor').click(); return null; },
  async vymazat() {
    const tx = (await dbReady).transaction(['state', 'photos'], 'readwrite');
    tx.objectStore('state').clear();
    tx.objectStore('photos').clear();
    await new Promise((ok) => { tx.oncomplete = ok; });
    await load();
    otherTabs?.postMessage(1);
    go('#/');
    return null;
  },
};

async function restore(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch { /* níže */ }
  if (data?.app !== 'janajanu-crm' || ![1, 2].includes(data.state?.version)) throw new UserError('Tohle není záloha z tohoto CRM.');
  if (!confirm('Nahradit všechna data v tomto prohlížeči obsahem souboru?')) return null;
  const photos = [];
  for (const [id, url] of Object.entries(data.photos)) {
    const bytes = Uint8Array.from(atob(url.split(',')[1]), (ch) => ch.charCodeAt(0));
    photos.push([id, new Blob([bytes], { type: 'image/jpeg' })]);
  }
  await change((s, ph) => {
    ph.clear();
    for (const k of Object.keys(s)) delete s[k];
    Object.assign(s, CRM.upgrade(data.state));
  }, photos);
  return 'Data jsou načtená.';
}

async function run(job, form) {
  try {
    const msg = await job();
    if (msg === null) return;
    render();
    if (typeof msg === 'string' || msg instanceof Html) flash(msg);
    after?.();
    after = null;
  } catch (e) {
    const known = e instanceof UserError;
    if (!known) console.error(e);
    const msg = known ? e.message : e?.name === 'QuotaExceededError' ? 'V prohlížeči došlo místo. Smažte nějaké fotky.' : 'Uložení se nepovedlo. Zkuste to prosím znovu.';
    // Chyba patří k formuláři, aby zůstalo vyplněné, co už člověk napsal.
    if (form && !form.matches('.addphoto,.search,.filters')) {
      form.querySelector(':scope > .error')?.remove();
      form.insertAdjacentHTML('afterbegin', h`<p class="error" role="alert">${msg}</p>`.s);
      form.firstElementChild.scrollIntoView({ block: 'nearest' });
    } else flash(msg, true);
  }
}

/* ---------- Události ---------- */

const perform = (el, form, by) => run(() => {
  if (el.dataset.confirm && !confirm(el.dataset.confirm)) return null;
  const f = form && new FormData(form);
  if (by?.name) f.set(by.name, by.value);
  return ACTIONS[el.dataset.do](el, f);
}, form);

document.addEventListener('click', (ev) => {
  const t = ev.target;
  // Nabídka pod třemi tečkami se zavře výběrem i kliknutím vedle.
  if (t.closest('[data-shut]')) { t.closest('.flash').hidden = true; return; }
  // Výběr nad seznamem nezavře záznam otevřený vedle něj.
  const pick = t.closest('.panes a, [data-list] a');
  if (pick && !pick.matches('.open') && pick.closest('[data-list]') && app.querySelector('.panes') && LISTS.test(pick.getAttribute('href')) && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) {
    ev.preventDefault();
    goList(pick.getAttribute('href'));
    return;
  }
  document.querySelectorAll('.dots[open]').forEach((x) => { if (!t.closest('.dots summary')) x.open = false; });
  if (t.closest('.menu > div:first-of-type > :not([data-do])')) t.closest('dialog').close();
  const slot = t.closest('[data-settime]');
  if (slot) {
    const form = slot.closest('form');
    form.elements.time.value = slot.dataset.settime;
    planWarn(form, 'time');
    return;
  }
  const opener = t.closest('[data-open]');
  const planner = t.closest('[data-plan]');
  const join = t.closest('[data-join]');
  if (join) {
    // Převezme den a montéry od zakázky poblíž a naváže hned po ní.
    const x = CRM.find(S, Number(join.dataset.join));
    const form = join.closest('form');
    form.elements.date.value = x.plannedOn;
    if (x.plannedTime) {
      const [hh, mi] = x.plannedTime.split(':').map(Number);
      const end = hh * 60 + mi + (x.plannedHours || S.settings.hours) * 60;
      if (end < 24 * 60) form.elements.time.value = `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
    }
    form.querySelectorAll('[name=users]').forEach((box) => { box.checked = x.users.includes(Number(box.value)); });
    planWarn(form);
    form.scrollIntoView({ block: 'start' });
    return;
  }
  const printer = t.closest('[data-print]');
  if (printer) {
    openPrint(printer.dataset.print, printer.dataset.kind, printer.dataset.who);
    return;
  }
  for (const [key, open] of [['next', (id, el) => openNext(id, Boolean(el.dataset.ask))], ['order', openOrder], ['finish', openFinish], ['deposit', openDeposit], ['claim', openClaim], ['away', () => openAway()]]) {
    const el = t.closest(`[data-${key}]`);
    if (el) {
      if (key !== 'next') el.closest('dialog:not(#karta)')?.close();
      open(Number(el.dataset[key]), el);
      return;
    }
  }
  const axisBtn = t.closest('button[data-step]:not([data-do])');
  if (axisBtn) {
    clickStep(Number(axisBtn.dataset.row), axisBtn.dataset.step);
    return;
  }
  const draft = t.closest('[data-draft]');
  if (draft) {
    openDraft(draft.dataset.draft);
    return;
  }
  if (planner) {
    ev.preventDefault();
    openPlan(Number(planner.dataset.plan));
    return;
  }
  if (opener) {
    ev.preventDefault();
    opener.closest('dialog:not(#karta)')?.close();
    document.getElementById(opener.dataset.open).showModal();
    return;
  }
  if (t.closest('[data-close], dialog .choices a, #okno a')) t.closest('dialog').close();
  const jump = t.closest('[data-jump]');
  if (jump) {
    const to = document.getElementById(jump.dataset.jump);
    if (to.matches('details')) to.open = true;
    to.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }
  const plain = !ev.ctrlKey && !ev.metaKey && !ev.shiftKey;
  if (plain && t.closest('[data-card]')) {
    ev.preventDefault();
    history.pushState({ card: 1 }, '');
    syncCard();
    return;
  }
  const inCard = plain && t.closest('#karta a[href^="#/"]');
  if (inCard) {
    ev.preventDefault();
    if (inCard.getAttribute('href') === location.hash) cardBox().close();
    else go(inCard.getAttribute('href'));
    return;
  }
  const button = t.closest('button[data-do]');
  if (button) perform(button).then(() => document.getElementById('prohlizec')?.close());
  const photo = t.closest('[data-photo]');
  if (photo) {
    ev.preventDefault();
    const box = document.createElement('dialog');
    box.id = 'prohlizec';
    const img = new Image();
    img.src = photo.firstElementChild.src;
    img.alt = 'Fotka, kliknutím zavřete';
    box.append(img);
    box.insertAdjacentHTML('beforeend', h`<div class="actions"><button class="btn danger" data-do="fotkapryc" data-photo-id="${photo.dataset.photo}" data-row="${photo.closest('[data-case]')?.dataset.case}" data-confirm="Smazat tuto fotku?">Smazat fotku</button>${closeBtn}</div>`.s);
    img.addEventListener('click', () => box.close());
    box.addEventListener('close', () => box.remove());
    document.body.append(box);
    box.showModal();
  }
});

/** Kliknutí na krok na ose. Vrátit zpět jde vždy jedním tlačítkem. */
function clickStep(id, k) {
  const c = CRM.find(S, id);
  if (CRM.isOrder(c)) {
    if (k !== 'objednano') { openBills(id, k); return; }
    run(() => step(id, (s, x) => CRM.setStep(s, x, k, !x.steps[k]), c.steps[k] ? 'zase neobjednáno' : 'objednáno'));
    return;
  }
  if (k === c.state) {
    // Znovu na hotový krok: vrátí se o jeden zpátky.
    const keys = Object.keys(STEPS[c.section]);
    if (keys.indexOf(k) > 0) run(() => doStep(id, keys[keys.indexOf(k) - 1]));
    return;
  }
  if (c.section === 'poptavka' && k === 'vyrizeno') { openFinish(id); return; }
  run(() => doStep(id, k));
}

document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const form = ev.target;
  if (!form.dataset.do || form.dataset.busy) return;
  form.dataset.busy = '1';
  form.classList.add('busy');
  await perform(form, form, ev.submitter);
  delete form.dataset.busy;
  form.classList.remove('busy');
});

document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.id === 'soubor' && el.files.length) {
    run(() => restore(el.files[0]));
    return;
  }
  if (el.matches('[data-bill]')) { saveBill(el); return; }
  if (el.matches('[data-type]')) { el.form.querySelector('datalist').innerHTML = esc(nameOptions(el.value)); return; }
  if (el.closest('form[data-do=plan]') && ['date', 'users', 'time', 'hours'].includes(el.name)) planWarn(el.form, el.name);
  const form = el.closest('[data-auto]');
  if (form && (el.type !== 'file' || el.files.length)) form.requestSubmit();
});

/* Přetahování v kalendáři */
let dragged = 0;
let draggedFrom = 0;
let draggedGrab = 0; // kde byl záznam uchopený, v minutách od začátku
let dropped = false;
const TARGETS = '.cell, .dropday, .tcol';
/** Krátká zpráva dole, vidět i při odrolované stránce. */
function toast(message, host = document.body) {
  document.getElementById('hlaska')?.remove();
  host.insertAdjacentHTML('beforeend', h`<p id="hlaska" role="status">${message}</p>`.s);
  const box = document.getElementById('hlaska');
  setTimeout(() => box.remove(), 7000);
}
const draggedView = () => CRM.find(S, dragged);
/** Při přetahování ukáže, kdo má čas a kdo ne a proč. */
function markTargets() {
  if (!dragged) return;
  const hours = draggedView().plannedHours || S.settings.hours;
  for (const x of app.querySelectorAll('.cal .cell[data-user], .tcol, .dropday')) {
    const { day } = x.dataset;
    const user = Number(x.dataset.user);
    const off = user && CRM.awayOn(S, user, day);
    const total = user ? hoursOf(dayJobs(user, day, dragged)) + hours : 0;
    const why = day < today() ? 'Už bylo' : off ? CRM.AWAY[off.kind] : total > DAY_HOURS ? `Plno, bylo by ${hrs(total)}` : '';
    x.classList.add(why ? 'cannot' : user ? 'cando' : 'neutral');
    if (why) x.dataset.why = why;
  }
}
function clearDrag() {
  dragged = 0;
  document.querySelector('.dropghost')?.remove();
  app.querySelectorAll('.samecity, .over, .cando, .cannot, .neutral').forEach((x) => { x.classList.remove('samecity', 'over', 'cando', 'cannot', 'neutral'); delete x.dataset.why; });
}
/** Začátek podle místa ve sloupci, po čtvrthodinách. */
function hourAt(col, y) {
  const { start, end } = col.dataset;
  const at = Number(start) + Math.round(((y - col.getBoundingClientRect().top) / HOUR * 60 - draggedGrab) / 15) * 15;
  return Math.max(Number(start), Math.min(Number(end) - 15, at));
}
document.addEventListener('dragstart', (ev) => {
  const card = ev.target.closest?.('.ev[draggable=true]');
  if (!card) return;
  if (card.dataset.locked) {
    ev.preventDefault();
    toast(card.dataset.locked);
    return;
  }
  dropped = false;
  dragged = Number(card.dataset.plan);
  draggedFrom = Number(card.dataset.from);
  draggedGrab = card.matches('.te') ? (ev.clientY - card.getBoundingClientRect().top) / HOUR * 60 : 0;
  document.getElementById('hlaska')?.remove();
  if (card.matches('.ev')) setTimeout(markTargets); // až po začátku tažení, jinak ho Chrome zruší
  if (card.dataset.place) app.querySelectorAll('.cal .ev, .tline .ev').forEach((x) => x.classList.toggle('samecity', x !== card && x.dataset.place === card.dataset.place));
  ev.dataTransfer.effectAllowed = 'move';
  ev.dataTransfer.setData('text/plain', String(dragged));
});
document.addEventListener('dragend', (ev) => {
  if (dragged && !dropped && ev.target.matches?.('.ev')) {
    toast(ev.target.matches('.pcard') ? 'Nic se nenaplánovalo. Záznam pusťte na den a řádek montéra v kalendáři, nebo na něj klikněte a termín vyplňte.'
      : 'Termín zůstal, jak byl: tady není žádný den ani montér. Zrušíte ho kliknutím na záznam.');
  }
  clearDrag();
});
document.addEventListener('dragover', (ev) => {
  const lane = dragged && ev.target.closest(TARGETS);
  app.querySelectorAll('.over').forEach((l) => l !== lane && l.classList.remove('over'));
  const ghost = document.querySelector('.dropghost');
  if (ghost && ghost.parentElement !== lane) ghost.remove();
  if (!lane) return;
  ev.preventDefault();
  lane.classList.add('over');
  if (!lane.matches('.tcol')) return;
  const at = hourAt(lane, ev.clientY);
  const long = (draggedView().plannedHours || S.settings.hours) * 60;
  if (!lane.querySelector('.dropghost')) lane.insertAdjacentHTML('beforeend', '<span class="dropghost"></span>');
  const box = lane.querySelector('.dropghost');
  box.style.cssText = `top:${(at - lane.dataset.start) / 60 * HOUR}px;height:${long / 60 * HOUR - 2}px`;
  box.textContent = `${clock(at)}–${clock((at + long) % 1440)}`;
});
document.addEventListener('drop', (ev) => {
  const lane = dragged && ev.target.closest(TARGETS);
  if (!lane) return;
  ev.preventDefault();
  dropped = true;
  const id = dragged;
  const [day, from, to] = [lane.dataset.day, draggedFrom, Number(lane.dataset.user)];
  const time = lane.matches('.tcol') ? clock(hourAt(lane, ev.clientY)) : '';
  const v = draggedView();
  if (v.plannedOn === day && from === to && (!time || time === v.plannedTime)) {
    toast(`${v.customer} už na tomhle místě je. Čas změníte kliknutím na záznam.`);
    return;
  }
  openMove(id, day, from, to, time);
});

/* Hledání už při psaní. Pole se po překreslení vrátí i s kurzorem. */
let typing;
document.addEventListener('input', (ev) => {
  const input = ev.target;
  const form = input.closest('.search, .filters');
  if (!form || input.type !== 'search') return;
  clearTimeout(typing);
  typing = setTimeout(() => {
    const top = form.matches('.search');
    const f = Object.fromEntries(new FormData(form));
    const at = input.selectionStart;
    const hash = top ? href('vse', { q: input.value }) : href(form.dataset.path, f);
    const searching = /^#\/vse\?/.test(location.hash) || !top;
    if (!top && app.querySelector('.panes') && form.matches('.lfil')) goList(hash);
    else {
      history[searching ? 'replaceState' : 'pushState'](null, '', hash);
      render();
    }
    const again = app.querySelector(top ? '.search input' : '.filters [type=search]');
    again.focus();
    again.setSelectionRange(at, at);
  }, 180);
});

/** Nabídka u produktu dole na obrazovce by jinak zůstala schovaná. */
document.addEventListener('toggle', (ev) => { if (ev.target.open && ev.target.matches?.('.item .dots')) ev.target.lastElementChild.scrollIntoView({ block: 'nearest' }); }, true);
document.addEventListener('toggle', (ev) => { if (ev.target.dataset?.fold && ev.target.isConnected) { folds.set(ev.target.dataset.fold, ev.target.open); } }, true);
document.addEventListener('toggle', (ev) => { if (ev.target.matches?.('.job') && ev.target.isConnected) openJobs.set(Number(ev.target.dataset.case), ev.target.open); }, true);

document.addEventListener('keydown', (ev) => {
  const menu = ev.key === 'Escape' && document.querySelector('.dots[open]');
  if (menu) { menu.open = false; menu.querySelector('summary').focus(); }
  else if (ev.key === 'Escape' && app.querySelector('.panes') && !document.querySelector('dialog[open]') && !ev.target.matches('input, textarea, select')) go(beside);
});

/* Enter v políčku faktury číslo uloží. */
document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.matches('[data-bill]')) { ev.preventDefault(); ev.target.blur(); } });

/* Našeptávání zákazníků, kteří už v CRM jsou */
document.addEventListener('input', (ev) => {
  const input = ev.target;
  if (!input.matches('[data-customer]')) return;
  const label = input.closest('.f');
  label.querySelector('.suggestions')?.remove();
  const q = CRM.fold(input.value.trim());
  if (q.length < 2) return;
  const seen = new Map();
  for (const c of [...S.cases].reverse()) {
    const key = CRM.fold(c.customer) + c.phone.replace(/\s/g, '');
    if (!c.deleted && !seen.has(key) && (CRM.fold(c.customer).includes(q) || c.phone.replace(/\s/g, '').includes(q.replace(/\s/g, '')))) seen.set(key, c);
  }
  const list = [...seen.values()].slice(0, 6);
  if (!list.length) return;
  label.insertAdjacentHTML('beforeend', h`<div class="suggestions">${list.map((c) => h`<button type="button">${c.customer}<small>${[c.phone, c.address].filter(Boolean).join(', ')}</small></button>`)}</div>`.s);
  label.querySelectorAll('.suggestions button').forEach((b, i) => b.addEventListener('click', () => {
    for (const k of ['customer', 'contact', 'phone', 'email', 'address']) input.form.elements[k].value = list[i][k];
    label.querySelector('.suggestions').remove();
  }));
});
document.addEventListener('focusout', (ev) => {
  const label = ev.target.closest?.('.suggest');
  if (label && !label.contains(ev.relatedTarget)) setTimeout(() => label.querySelector('.suggestions')?.remove(), 200);
});

addEventListener('hashchange', () => { if (S) { cardBox()?.remove(); onNavigate(); syncCard(); } });
addEventListener('popstate', () => { if (S) syncCard(); });
otherTabs?.addEventListener('message', async () => {
  await load();
  // Rozepsaný formulář nepřekreslovat, uloží se stejně nad čerstvými daty.
  if (!document.querySelector('dialog[open], form.big')) render();
});

load().then(render).then(syncCard).catch((e) => {
  console.error(e);
  app.innerHTML = '<main><div class="notice"><h1>Data se nepodařilo otevřít</h1><p>Prohlížeč nepovolil ukládání. Zkuste to mimo anonymní okno.</p></div></main>';
});


'use strict';
/* Stránky a formuláře. Data i fotky jsou jen v tomto prohlížeči (IndexedDB). */
const { SECTIONS, CATEGORIES, SUBTYPES, STEPS, UserError, KINDS, d, kc, today, goods, addDays, town, PAYS } = CRM;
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

async function load() {
  S = CRM.upgrade(await wait((await store('state')).get('crm')) ?? CRM.emptyState());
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
  ostatni: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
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
const icon = (n) => raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${PATHS[n]}</svg>`);
const DOTS = raw('<svg viewBox="0 0 18 18" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="3" cy="9" r="1.8"/><circle cx="9" cy="9" r="1.8"/><circle cx="15" cy="9" r="1.8"/></svg>');
const badge = (u) => h`<span class="mark" style="--c:${u.color}" title="${u.name}">${u.mark || u.name[0]}</span>`;
const catLabel = (x) => CATEGORIES[x.category] + (x.subtype ? `, ${SUBTYPES[x.subtype].toLowerCase()}` : '');
const options = (list, sel) => list.map(([v, l]) => h`<option value="${v}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${l}</option>`);
const field = (label, name, value = '', attrs = '') => h`<label class="f"><span>${label}</span><input name="${name}" value="${value ?? ''}" ${raw(attrs)}></label>`;
const closeBtn = h`<button type="button" class="btn" data-close>Zavřít</button>`;
const href = (path, query = {}) => {
  const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v !== undefined && v !== null)).toString();
  return `#/${path}${q ? `?${q}` : ''}`;
};
/* Stránkování: číslo stránky je v adrese, takže návrat z detailu skončí na stejném místě. Počet na stránku si pamatuje prohlížeč. */
const PAGE_SIZES = [25, 50, 100];
const pageSizeKey = 'crm-na-stranku';
const pageSize = () => (PAGE_SIZES.includes(Number(localStorage.getItem(pageSizeKey))) ? Number(localStorage.getItem(pageSizeKey)) : PAGE_SIZES[0]);
/** Vrátí záznamy zvolené stránky a lištu pod seznam. Bez čísla v adrese je to první stránka. */
function paged(list, path, q) {
  const size = pageSize();
  const last = Math.max(1, Math.ceil(list.length / size));
  const now = Math.min(last, Math.max(1, Math.floor(Number(q.str)) || 1));
  const from = (now - 1) * size;
  const shown = list.slice(from, from + size);
  if (list.length <= PAGE_SIZES[0]) return [shown, ''];
  const to = (n) => href(path, { ...q, str: n > 1 ? n : '' });
  const near = [...new Set([1, now - 1, now, now + 1, last])].filter((n) => n >= 1 && n <= last);
  const arrow = (n, sign, label) => (n < 1 || n > last ? h`<span class="pgoff" aria-hidden="true">${sign}</span>` : h`<a href="${to(n)}" aria-label="${label}">${sign}</a>`);
  return [shown, h`<div class="pager"><span>${from + 1} až ${from + shown.length} z ${list.length}</span>
    ${last > 1 ? h`<nav aria-label="Stránky">${arrow(now - 1, '‹', 'Předchozí stránka')}${near.map((n, i) => h`${i && n - near[i - 1] > 1 ? h`<span>…</span>` : ''}<a href="${to(n)}" ${n === now ? raw('aria-current="page"') : ''} aria-label="Stránka ${n}">${n}</a>`)}${arrow(now + 1, '›', 'Další stránka')}</nav>` : ''}
    <form data-do="nastranku" data-auto><label>Na stránku <select name="size">${options(PAGE_SIZES.map((n) => [n, n]), size)}</select></label></form></div>`];
}
/** Odkaz zpět na seznam tak, jak byl naposledy zobrazený, i s filtrem a stránkou. */
const lastLists = new Map();
const listHref = (path) => lastLists.get(path) ?? href(path);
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
const hoursField = (v) => h`<label class="f"><span>Jak dlouho</span><select name="hours"><option value="0">obvykle (${String(S.settings.hours).replace('.', ',')} h)</option>${options([1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((n) => [n, `${String(n).replace('.', ',')} h`]), v)}</select></label>`;
const mailButton = (c, label) => h`<button class="btn" name="mail" value="1">${label} a napsat e-mail</button>`;
/** Co na naplánovaném termínu nesedí: chybějící zboží a montér, který má volno. */
const troubles = (v, user = 0) => (CRM.planDone(v) || !v.plannedOn ? [] : [
  ...(CRM.kindOf(v) === 'montaz' && CRM.onWay(S, v).length ? [`Zboží ještě nedorazilo: ${CRM.onWay(S, v).join(', ')}`] : []),
  ...CRM.awayCrew(S, v).filter(([u]) => !user || u.id === user).map(([u, a]) => `${u.name} má volno: ${CRM.AWAY[a.kind].toLowerCase()} do ${d(a.to)}`)]);
/** Volno montérů v daném dni. */
const awayTag = (user, day, name = '') => { const a = CRM.awayOn(S, user, day); return a ? h`<span class="away">${name}${CRM.AWAY[a.kind]}</span>` : ''; };
const payField = (v) => h`<label class="f"><span>Jak zaplatí</span><select name="pay"><option value="">Zatím nevíme</option>${options(Object.entries(PAYS), v)}</select></label>`;
/** Upozornění na kolize termínu, když nějaké jsou. */
function clashNote(c) {
  const list = CRM.clashes(S, c);
  return h`${list.length ? h`<span class="clashnote">Kolize s: ${list.map((x, i) => h`${i ? ', ' : ''}<a href="#/z/${x.id}">${x.customer} v ${x.plannedTime}</a>`)}</span>` : ''}${troubles(c).map((t) => h`<span class="clashnote">${t}</span>`)}`;
}

function categoryFields(cat, sub) {
  return h`<fieldset class="pick"><legend>Kategorie</legend>
    <div class="cats">${map(CATEGORIES, (k, l) => h`<label><input type="radio" name="category" value="${k}" required ${k === cat ? 'checked' : ''}><span>${icon(k)}${l}</span></label>`)}</div>
    <div class="subs">${map(SUBTYPES, (k, l) => h`<label><input type="radio" name="subtype" value="${k}" ${k === sub ? 'checked' : ''}><span>${l}</span></label>`)}</div></fieldset>`;
}
function crewField(chosen) {
  const crew = S.users.filter((u) => u.installer && (u.active || chosen.includes(u.id)));
  return h`<fieldset class="pick"><legend>Montéři</legend><div class="people">${crew.map((u) => h`<label><input type="checkbox" name="users" value="${u.id}" ${chosen.includes(u.id) ? 'checked' : ''}><span>${badge(u)}${u.name}</span></label>`)}</div></fieldset>`;
}
/** Výběr dodavatele, jde v něm rovnou založit nového. */
function supplierField(sel, { required = false, empty = 'Zatím nevím', name = 'supplier' } = {}) {
  const list = S.suppliers.filter((x) => x.active || x.id === sel).sort(byName).map((x) => [x.id, x.name]);
  return h`<div class="supwrap"><label class="f"><span>Dodavatel</span><select name="${name}" data-supplier ${required ? 'required' : ''}><option value="">${required ? 'Vyberte' : empty}</option>${options(list, sel)}<option value="new">+ Přidat nového</option></select></label>
    <label class="f" data-supplier-new hidden><span>Název nového dodavatele</span><input name="${name}New" maxlength="80"></label></div>`;
}

/* ---------- Stránky ---------- */

const isInstaller = () => Boolean(S.users.find((u) => u.id === S.me)?.installer);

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

/** Montér má v menu jen svůj den a kalendář. Dole se přepíná, kdo u zařízení je. */
function installerLayout(nav, content, q) {
  const cur = (k) => (nav === k ? raw('aria-current="page"') : '');
  const active = S.users.filter((u) => u.active);
  const office = active.filter((u) => !u.installer);
  const pick = (u) => h`<button data-do="jsem" data-user="${u.id}" ${u.id === S.me ? raw('aria-current="true"') : ''}>${badge(u)}${u.name}</button>`;
  return h`<header class="side">
    <a class="brand" href="#/"><img src="logo.png" width="176" height="40" alt="Firma Janů, přehled CRM"></a>
    <nav><a href="#/" ${cur('prehled')}>${icon('prehled')}Můj den</a><a href="#/kalendar" ${cur('kalendar')}>${icon('kalendar')}Kalendář</a></nav>
    <a class="gear" href="#" data-open="kdo" title="Změnit, kdo s CRM pracuje">${icon('zakaznici')}<span>${S.users.find((u) => u.id === S.me).name}</span></a>${menuBtn}</header>
  <div class="top"><form class="search" data-do="hledat" role="search">${icon('hledat')}<input type="search" name="q" value="${q}" placeholder="Hledat zakázku, jméno, adresu…" aria-label="Hledat ve všech záznamech"></form></div>
  <dialog id="kdo"><h2>Kdo teď s CRM pracuje?</h2><div class="choices">${[...office, ...active.filter((u) => u.installer)].map(pick)}</div>
    <p class="hint">Montér vidí jen svůj den a kalendář, ostatní celé CRM.${office.length ? '' : h` Nikdo z kanceláře tu zatím není, přidáte ho v <a href="#/nastaveni" data-close>Nastavení</a>.`}</p>${closeBtn}</dialog>
  <main><p class="flash" role="status" hidden></p>${content}</main>`;
}

function layout(nav, content, q = '') {
  if (isInstaller()) return installerLayout(nav, content, q);
  const direct = SECTIONS[nav] && (LISTS.test(location.hash) || (split() && /^#\/z\/\d+$/.test(location.hash)));
  const cur = (k) => (nav === k ? raw('aria-current="page"') : '');
  return h`<header class="side">
    <a class="brand" href="#/"><img src="logo.png" width="176" height="40" alt="Firma Janů, přehled CRM"></a>
    <nav><a href="#/" ${cur('prehled')}>${icon('prehled')}Přehled</a><a href="#/kalendar" ${cur('kalendar')}>${icon('kalendar')}Kalendář</a>
      ${map(SECTIONS, (k, s) => h`<a class="${k === 'horrman' ? 'desk' : ''}" href="${href(s.path)}" ${cur(k)}>${icon(k)}<span class="long">${s.label}</span><span class="short">${s.short}</span><span class="count" title="Rozpracované">${CRM.search(S, k).length || ''}</span></a>`)}
      <a class="mob" href="#" data-open="vice" ${['horrman', 'vyrizene', 'faktury', 'reklamace', 'zakaznici', 'historie', 'nastaveni'].includes(nav) ? raw('aria-current="page"') : ''}>${icon('vic')}Více</a></nav>
    <div class="lesser desk"><a href="#/reklamace" ${cur('reklamace')}>${icon('reklamace')}Reklamace<span class="count" title="Otevřené">${CRM.allComplaints(S).filter((r) => !r.path.over).length || ''}</span></a>
      <a href="#/faktury" ${cur('faktury')}>${icon('faktura')}Faktury dodavatelů</a>
      <a href="#/zakaznici" ${cur('zakaznici')}>${icon('zakaznici')}Zákazníci</a>
      <a href="#/vyrizene" ${cur('vyrizene')}>${icon('vyrizene')}Vyřízené</a>
      <a href="#/historie" ${cur('historie')}>${icon('historie')}Historie</a>
      <a href="#/nastaveni" ${cur('nastaveni')}>${icon('vic')}Nastavení</a></div>${menuBtn}</header>
  <div class="top"><form class="search" data-do="hledat" role="search">${icon('hledat')}<input type="search" name="q" value="${q}" placeholder="Hledat ve všem: jméno, poznámka, produkt, faktura…" aria-label="Hledat ve všech záznamech"></form>
    ${direct ? h`<a class="btn primary" href="#/nova/${nav}" aria-label="${SECTIONS[nav].add}">${icon('plus')}<span>${SECTIONS[nav].add}</span></a>`
    : h`<button class="btn primary" data-open="novy" aria-label="Nový záznam">${icon('plus')}<span>Nový záznam</span></button>`}</div>
  <dialog id="novy"><h2>Co chcete založit?</h2><div class="choices">${map(SECTIONS, (k, s) => h`<a href="#/nova/${k}">${icon(k)}${s.one}</a>`)}</div>${closeBtn}</dialog>
  <dialog id="vice"><h2>Více</h2><div class="choices"><a href="#/hormann">${icon('horrman')}Zakázky Hörmann</a><a href="#/vyrizene">${icon('vyrizene')}Vyřízené</a><a href="#/faktury">${icon('faktura')}Faktury dodavatelů</a><a href="#/reklamace">${icon('reklamace')}Reklamace</a><a href="#/zakaznici">${icon('zakaznici')}Zákazníci</a><a href="#/historie">${icon('historie')}Historie</a><a href="#/nastaveni">${icon('upravit')}Nastavení</a></div>${closeBtn}</dialog>
  <main><p class="flash" role="status" hidden></p>${content}</main>`;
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
function foundIn(c, words) {
  const shown = new Set(['Číslo', 'Zákazník', 'Kategorie', 'Stav', 'Sekce', 'Termín']);
  const list = CRM.texts(S, c).filter(([where, t]) => !shown.has(where) && words.some((w) => CRM.fold(t).includes(w)));
  return [...new Map(list.map((x) => [x.join(), x])).values()].slice(0, 3).map(([where, t]) => {
    const at = Math.max(0, Math.min(...words.map((w) => CRM.fold(t).indexOf(w)).filter((i) => i >= 0)) - 40);
    return h`<span class="${where === 'Dodavatel' ? 'narrow' : ''}"><b>${where}:</b> ${at ? '…' : ''}${mark(t.slice(at, at + 120), words)}${t.length > at + 120 ? '…' : ''}</span>`;
  });
}

const pill = (c) => { const [label, tone] = CRM.status(c); return h`<span class="pill ${tone}">${label}</span>`; };
/** Štítek, na koho se čeká. */
const turnTag = (who) => (who ? h`<span class="wh ${who}">${CRM.TURNS[who]}</span>` : '');
const SORTS = {
  ceka: (c) => { const { who } = CRM.turn(c); return `${who ? Object.keys(CRM.TURNS).indexOf(who) : 9}${c.plannedOn || '9'}${c.plannedTime || '99'}`; },
  cislo: (c) => (c.year ?? c.inqYear) * 1e6 + (c.seq ?? c.inqSeq), zakaznik: (c) => CRM.fold(c.customer), obec: (c) => CRM.fold(town(c)),
  termin: (c) => (c.plannedOn ? c.plannedOn + (c.plannedTime || '99') : ''), stav: (c) => (c.cancelled ? 99 : Object.keys(statesOf(c.section)).indexOf(CRM.stage(c)) + (c.steps.dokonceno ? 1 : 0)), vyrizeno: CRM.closedOn,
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

/** Tabulka: jeden záznam na jednom řádku. head(sloupec, nadpis) vrací záhlaví, null ho vynechá. */
function table(cases, head, words = [], closed = false) {
  const col = head ?? (() => '');
  return h`<div class="table ${closed ? '' : 'turns'}">${head === null ? '' : h`<div class="tr th">${[['cislo', 'Číslo'], ['zakaznik', 'Zákazník'], ['obec', 'Obec'], ['', 'Co'], ['', 'Dodavatel'], ['', 'Montér'], closed ? ['vyrizeno', 'Vyřízeno'] : ['ceka', 'Na koho se čeká'], ['stav', 'Stav']]
    .map(([k, l], i) => h`<span class="c${i}">${(k && col(k, l)) || l}</span>`)}</div>`}
    ${cases.map((c) => h`<a class="tr ${c.cancelled ? 'off' : ''}" href="#/z/${c.id}">
      <span class="c0">${mark(CRM.numberOf(c), words)}</span><span class="c1">${mark(c.customer, words)}</span><span class="c2">${mark(town(c), words)}</span>
      <span class="c3" title="${catLabel(c)}">${icon(c.category)}<span>${mark(goods(c) || c.description || catLabel(c), words)}</span></span>
      <span class="c4">${mark([...new Set(c.purchases.map((p) => supplierName(p.supplier)))].join(', '), words)}</span>
      <span class="c5">${people(c).map(badge)}</span><span class="c6">${closed ? d(CRM.closedOn(c)) : h`${turnTag(CRM.turn(c).who)}<small>${CRM.turn(c).what}</small>`}</span><span class="c7">${pill(c)}${c.section === 'poptavka' && c.deposit && !c.cancelled ? h`<small class="dep">Záloha ${CRM.depositText(c)}</small>` : ''}</span>
      ${words.length ? h`<span class="found">${foundIn(c, words)}</span>` : ''}</a>`)}</div>`;
}

/** Další krok jako tlačítko v řádku seznamu. U domluveného termínu až v ten den. */
function nextBtn(c) {
  const t = CRM.turn(c);
  const btn = (attrs, label) => h`<button class="btn small" ${attrs}>${label}</button>`;
  const plan = (label, install = '') => btn(h`data-plan="${c.id}" data-install="${install}"`, label);
  const dialog = (key, label) => btn(h`data-step-row="${c.id}" data-step-key="${key}"`, label);
  const now = (step) => btn(h`data-sure="${c.id}" data-step="${step}"`, `Potvrdit ${step === 'montaz' ? 'montáž' : 'zaměření'}`);
  const todo = {
    'Ozvat se zákazníkovi': () => btn(h`data-call="${c.id}"`, 'Zavolat'),
    'Domluvit zaměření': () => plan('Naplánovat'),
    'Domluvit termín': () => plan('Naplánovat'),
    'Domluvit nový termín': () => plan('Nový termín', c.section === 'servis' ? '' : 1),
    'Naplánovat montáž': () => plan('Naplánovat', 1),
    'Poslat nabídku': () => dialog('nabidka', 'Poslat nabídku'),
    'Rozhodnout o nabídce': () => btn(h`data-convert="${c.id}"`, 'Převést na zakázku'),
    'Objednat u dodavatele': () => btn(h`data-orders="${c.id}"`, 'Objednat'),
    'Objednat zbývající': () => btn(h`data-orders="${c.id}"`, 'Objednat zbytek'),
    'Objednat díl': () => btn(h`data-orders="${c.id}"`, 'Objednat díl'),
    'Odeslat reklamaci': () => btn(h`data-claimmail="${c.complaints.find((x) => !x.own && CRM.complaintState(x) === 'neodeslano').id}" data-row="${c.id}"`, 'Napsat dodavateli'),
    'Dodat zboží': () => btn(h`data-delivery="${c.id}"`, 'Potvrdit dodání'),
    'Dodat reklamovaný kus': () => btn(h`data-delivery="${c.id}"`, 'Potvrdit dodání'),
    'Dodat díl': () => btn(h`data-delivery="${c.id}"`, 'Potvrdit dodání'),
    'Vystavit zálohu': () => btn(h`data-issue="${c.id}"`, 'Vystavit zálohu'),
    'Zaplatit zálohu': () => btn(h`data-advance="${c.id}"`, 'Potvrdit zálohu'),
    'Vystavit fakturu': () => dialog('fav', 'Potvrdit fakturu'),
    Zaplatit: () => btn(h`data-payments="${c.id}"`, 'Zapsat platbu'),
    Doplatit: () => btn(h`data-payments="${c.id}"`, 'Zapsat platbu'),
  }[t.what];
  if (todo) return todo();
  if (!t.who || !c.plannedOn || c.plannedOn > today()) return '';
  return c.section === 'servis' ? btn(h`data-solve="${c.id}"`, 'Potvrdit opravu') : now(CRM.kindOf(c) === 'montaz' ? 'montaz' : 'zamereno');
}
/** Seznam záznamů s tlačítkem v řádku. V úzkém sloupci a na mobilu jsou z řádků kartičky. */
const claimTag = () => h`<span class="rek">${icon('reklamace')}Reklamace</span>`;
function jobList(cases, head, words, closed, selected = 0) {
  const claimed = CRM.claimed(S);
  const row = (c) => {
    const { who, what } = CRM.turn(c);
    const late = who === 'my' && what.startsWith('Potvrdit'); // termín už byl a nikdo ho nepotvrdil
    const go = closed ? '' : nextBtn(c);
    const deposit = c.section === 'poptavka' && c.deposit && !c.cancelled ? h`<small class="dep">Záloha ${CRM.depositText(c)}</small>` : '';
    return h`<div class="tr ${c.cancelled ? 'off' : ''} ${c.id === selected ? 'sel' : ''}">
      <span class="c0">${mark(CRM.numberOf(c), words)}</span><span class="c1"><a class="open" href="#/z/${c.id}" ${c.id === selected ? raw('aria-current="true"') : ''}>${mark(c.customer, words)}</a>${claimed.has(c.id) ? claimTag() : ''}</span><span class="c2">${mark(town(c), words)}</span>
      <span class="c3" title="${catLabel(c)}">${icon(c.category)}<span>${mark(goods(c) || c.description || catLabel(c), words)}</span></span>
      <span class="c4">${mark([...new Set(c.purchases.map((p) => supplierName(p.supplier)))].join(', '), words)}</span><span class="c5">${people(c).map(badge)}</span>
      <span class="c6">${who ? h`<span class="wh ${who} ${late ? 'late' : ''}" title="${late ? 'Po termínu, potvrďte' : who === 'plan' ? 'Naplánováno' : `Čeká se ${CRM.TURNS[who].toLowerCase()}`}">${who === 'plan' ? 'Naplánováno' : CRM.status(c)[0]}</span>${who === 'plan' || !go ? h`<small>${what}</small>` : ''}` : pill(c)}${closed ? h`<small>${d(CRM.closedOn(c))}</small>` : ''}${deposit}</span><span class="c8">${go}</span>
      ${words.length ? h`<span class="found">${foundIn(c, words)}</span>` : ''}</div>`;
  };
  const cols = [['cislo', 'Číslo'], ['zakaznik', 'Zákazník'], ['obec', 'Obec'], ['', 'Co'], ['', 'Dodavatel'], ['', 'Montér'], closed ? ['vyrizeno', 'Vyřízeno'] : ['ceka', 'Stav']];
  return h`<div class="table jobs">${head ? h`<div class="tr th" data-list>${cols.map(([k, l], i) => h`<span class="c${i}">${(k && head(k, l)) || l}</span>`)}<span class="c8">${closed ? '' : 'Vyřídit'}</span></div>` : ''}${cases.map(row)}</div>`;
}

/** Nástěnka: sloupec je poslední hotový krok, přetažením karty se krok odškrtne. */
function board(section, cases) {
  const claimed = CRM.claimed(S);
  return h`<div class="board">${Object.entries(statesOf(section)).map(([k, label]) => {
    const list = cases.filter((c) => CRM.stage(c) === k);
    if (k === 'znovu' && !list.length) return ''; // jen když se někam musí znovu
    return h`<section class="lane" data-lane="${k}"><h2>${label} <small>${list.length || ''}</small></h2><div>${k === 'zaplaceno' || k === 'vyreseno' ? h`<p class="hint">Přetažením sem ${k === 'zaplaceno' ? 'zakázku označíte jako zaplacenou' : 'servis uzavřete'}. Hotové najdete ve <a href="${href('vyrizene', { sekce: section })}">Vyřízených</a>.</p>` : ''}${list.slice(0, 40).map((c) => h`<a class="ticket" href="#/z/${c.id}" draggable="true" data-id="${c.id}">
      <span class="t1"><b>${c.customer}</b><small>${CRM.numberOf(c)}</small></span><span class="t2">${icon(c.category)}<span>${goods(c) || c.description || catLabel(c)}</span></span>
      <span class="t3"><small>${[town(c), c.plannedOn && d(c.plannedOn)].filter(Boolean).join(' · ')}</small><span>${people(c).map(badge)}</span></span>${CRM.status(c)[1] === 'part' ? pill(c) : ''}${claimed.has(c.id) ? claimTag() : ''}</a>`)}</div></section>`;
  })}</div>`;
}

function pageOverview(q) {
  const me = S.users.find((u) => u.id === S.me);
  const mine = (q.kdo ?? (me?.installer ? 'ja' : '')) === 'ja';
  const who = mine ? S.me : '';
  const seg = h`<div class="seg">
      ${me?.installer ? h`<a href="#/">Můj den</a>` : ''}<a href="#/?kdo=ja" ${mine ? raw('aria-current="true"') : ''}>Moje</a><a href="#/?kdo=vsichni" ${mine ? '' : raw('aria-current="true"')}>Celá firma</a></div>`;
  const welcome = S.cases.length ? '' : h`<section class="card"><h2>Zkušební verze</h2><p>Vše, co zadáte, se ukládá jen v tomto prohlížeči. Nikdo jiný to nevidí a na jiném zařízení to nebude.</p>
      <div class="actions"><button class="btn primary" data-do="ukazka">Vložit ukázková data</button><a class="btn" href="#/nova/poptavka">Založit první poptávku</a></div></section>`;
  const tiles = [['poptavka', 'aktivni', 'Otevřené poptávky', 'poptavky', 'ink'], ['', 'zamerit', 'K zaměření', 'vse', 'ink'], ['', 'objednat', 'Čeká na objednání', 'vse', 'info'], ['', 'fap', 'Čeká na fakturu dodavatele', 'vse', 'info'],
    ['', 'zbozi', 'Čeká na zboží', 'vse', 'info'],
    ['', 'planovat', 'Domluvit termín', 'vse', 'plan'], ['', 'fakturovat', 'K fakturaci', 'vse', 'warn'], ['', 'nezaplaceno', 'Nezaplaceno zákazníkem', 'vse', 'bad']];
  const plan = CRM.allVisits(S).filter((c) => !CRM.planDone(c) && (!mine || c.users.includes(S.me)))
    .sort((a, b) => a.plannedOn.localeCompare(b.plannedOn) || (a.plannedTime || '99').localeCompare(b.plannedTime || '99'));
  const late = plan.filter(CRM.overdue).reverse().filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i);
  const days = [...new Set(plan.map((c) => c.plannedOn).filter((x) => x >= today()))];
  return ['prehled', h`<div class="head"><h1>Přehled</h1>${seg}</div>
    ${welcome}
    <ul class="queue">${tiles.map(([s, stav, l, path, tone]) => {
      const n = CRM.search(S, s, { stav, kdo: who }).length;
      return h`<li style="--c:var(--${tone})"><a href="${href(path, { stav, kdo: who })}" class="${n ? '' : 'zero'}"><b>${n}</b><span>${l}</span></a></li>`;
    })}</ul>
    ${watchList(mine ? S.me : 0, q.vse)}
    ${late.length ? h`<h2>Po termínu</h2>${table(late, null)}` : ''}
    ${days.map((day) => h`<h2>${dayName(day)}</h2>${table(plan.filter((c) => c.plannedOn === day), null)}`)}
    ${days.length ? '' : h`<h2>Nejbližší termíny</h2><p class="empty">Nic není naplánováno. Termín zaměření nebo montáže zadáte u poptávky či zakázky a objeví se tady.</p>`}`];
}

const WATCH_MAILS = { servis: 'pravidelny', zaloha: 'zaloha', splatnost: 'upominka', nabidka: 'nabidka', ozvat: 'prijeti' };
const deliveryBtn = (c) => h`<button class="btn small" data-delivery="${c.id}">Zboží dorazilo</button>`;
const WATCH_ACTS = {
  beznabidky: (c) => h`<button class="btn small" data-step-row="${c.id}" data-step-key="nabidka">Nabídka odeslaná</button>`,
  objednat: (c) => h`<button class="btn small" data-orders="${c.id}">Objednat</button>`,
  zaloha: (c) => (CRM.depositState(c) === 'nova' ? h`<button class="btn small" data-issue="${c.id}">Vystavit zálohu</button>` : h`<button class="btn small" data-advance="${c.id}">Záloha zaplacena</button>`),
  dodani: deliveryBtn, bezzbozi: deliveryBtn,
  termin: (c) => h`<button class="btn small" data-plan="${c.id}" data-install="${CRM.kindOf(c) === 'montaz' ? 1 : ''}">Naplánovat</button>`,
  fakturovat: (c) => h`<button class="btn small" data-step-row="${c.id}" data-step-key="fav">Vyfakturováno</button>`,
  reklamace: (c, claim) => h`<a class="btn small" href="#/r/${c.id}-${claim}">Otevřít</a>`,
  lhuta: (c, claim) => h`<a class="btn small" href="#/r/${c.id}-${claim}">Otevřít</a>`,
  storno: (c) => h`<button class="btn small" data-storno="${c.id}">Zrušit objednávku</button>`,
};
/** Co čeká moc dlouho. Každý řádek má rovnou akci, která ho posune dál. */
function watchList(who, all) {
  const list = CRM.watch(S).filter(({ c }) => !who || c.users.includes(who));
  if (!list.length) return '';
  const shown = all ? list : list.slice(0, 6);
  return h`<section class="watch"><h2>${icon('zvonek')}Nezapomeňte <small>${list.length}</small></h2>${shown.map(({ kind, c, text, claim }) => h`<div class="wrow w-${kind}">
      <a href="#/z/${c.id}"><b>${c.customer}</b><small>${CRM.numberOf(c)}, ${goods(c) || c.description || catLabel(c)}</small></a><span class="why">${text}</span>
      <span class="wacts">${kind === 'servis' ? h`<button class="btn small" data-do="novyservis" data-row="${c.id}">Založit servis</button>` : ''}
        ${WATCH_ACTS[kind]?.(c, claim) ?? ''}
        ${WATCH_MAILS[kind] ? h`<button class="edit" data-mail="${WATCH_MAILS[kind]}" data-row="${c.id}" title="Napsat e-mail" aria-label="Napsat e-mail">${icon('mail')}</button>` : ''}
        ${c.phone && (WATCH_MAILS[kind] || ['beznabidky', 'termin'].includes(kind)) ? h`<a class="edit" href="${phoneLink(c)}" title="Zavolat ${c.phone}" aria-label="Zavolat">${icon('telefon')}</a>` : ''}
        <button class="link" data-do="odlozit" data-row="${c.id}" data-kind="${kind}" title="Připomene se znovu za týden">Odložit o týden</button></span></div>`)}
    ${list.length > shown.length ? h`<p class="more"><a href="${href('', { kdo: who ? 'ja' : 'vsichni', vse: 1 })}">Zobrazit všech ${list.length}</a></p>` : ''}</section>`;
}

/* ---------- Kalendář ---------- */

const byTime = (a, b) => (a.plannedTime || '99').localeCompare(b.plannedTime || '99');
/** Název kroku. Servis má krok faktury jen na pozadí, kvůli připomínce u převodu. */
const stepName = (c, k) => STEPS[c.section][k] ?? 'Faktura vystavena';
const statesOf = (section) => (section === 'servis' ? CRM.SERVICE : { '': 'Nové', ...STEPS[section] });
const KIND_MAIL = { zamereni: 'zamereni', montaz: 'termin', servis: 'servis' };

/** Proč se záznam nedá v kalendáři přesunout. Prázdné, když to jde. */
const lockedWhy = (c) => (!CRM.planDone(c) ? '' : c.unfinished ? 'Tahle návštěva už proběhla, zůstává v kalendáři jako záznam.' : `${c.customer}: práce je hotová, termín už se nemění. Kdyby hotová nebyla, vraťte krok zpět v detailu.`);
const dragBits = (c, from) => h`data-from="${from}" data-place="${CRM.place(c)}" draggable="true" ${lockedWhy(c) ? h`data-locked="${lockedWhy(c)}"` : ''}`;
function calEvent(c, from) {
  const kind = CRM.kindOf(c);
  const done = CRM.planDone(c);
  const bad = troubles(c, from); // v řádku montéra jen jeho volno
  return h`<a class="ev k-${kind} ${done ? 'done' : ''} ${CRM.clashes(S, c).length ? 'clash' : ''} ${bad.length ? 'trouble' : ''}" href="#/z/${c.id}" data-plan="${c.id}" data-visit="${c.visit || ''}" ${dragBits(c, from)} title="${KINDS[kind]}: ${c.customer}, ${goods(c) || c.description}${c.unfinished ? ', nedokončeno' : ''}${bad.map((t) => `. ${t}`).join('')}">
    <span><b>${c.plannedTime || KINDS[kind]}</b>${c.plannedTime ? h`<small>${KINDS[kind]}</small>` : ''}</span><strong>${c.customer}</strong><span class="evcrew">${people(c).map(badge)}</span><small class="where">${[town(c), goods(c)].filter(Boolean).join(', ')}</small>${c.unfinished ? h`<small class="evbad">Nedokončeno</small>` : bad.length ? h`<small class="evbad">${CRM.awayCrew(S, c).some(([u]) => !from || u.id === from) ? 'Má volno' : 'Chybí zboží'}</small>` : ''}</a>`;
}
const CAL_VIEWS = { den: 'Den', tyden: 'Týden', dva: '14 dní', mesic: 'Měsíc' };
const calKey = 'crm-kalendar';
/* Filtr kalendáře platí, dokud ho člověk nezruší. Prázdný výběr znamená všechno, montér 0 je „bez montéra“. */
const CAL_STATES = { otevrene: ['Nehotové', (c) => !CRM.planDone(c)], hotove: ['Hotové', CRM.planDone], kolize: ['Jen s kolizí', (c) => CRM.clashes(S, c).length > 0], potize: ['Chybí zboží nebo montér', (c) => troubles(c).length > 0], bezcasu: ['Bez času', (c) => !c.plannedTime] };
const axisKey = 'crm-kalendar-osa'; // „dny“ = dny v řádcích, montéři ve sloupcích
const DAY_HOURS = 8;
const hoursOf = (list) => list.reduce((sum, c) => sum + (c.plannedHours || S.settings.hours), 0);
const hrs = (n) => `${String(Math.round(n * 10) / 10).replace('.', ',')} h`;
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
  return { kdo: (f.kdo ?? []).filter((id) => id === '0' || S.users.some((u) => String(u.id) === id)), kat: f.kat ?? [], druh: f.druh ?? [], sekce: f.sekce ?? '', stav: f.stav ?? '' };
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
    return h`<a class="ev te k-${CRM.kindOf(c)} ${CRM.planDone(c) ? 'done' : ''} ${CRM.clashes(S, c).length ? 'clash' : ''} ${to - from < 45 ? 'low' : ''}" style="top:${y(from)};height:${(to - from) / 60 * HOUR - 2}px;left:${lane / lanes * 100}%;width:${100 / lanes}%" href="#/z/${c.id}" data-plan="${c.id}" data-visit="${c.visit || ''}" ${dragBits(c, u?.id ?? 0)}
      title="${clock(from)} až ${clock(to)}, ${KINDS[CRM.kindOf(c)]}: ${c.customer}, ${c.address}${bad.map((t) => `. ${t}`).join('')}"><span><b>${clock(from)}–${clock(to % 1440)}</b><small>${KINDS[CRM.kindOf(c)]}</small></span><strong>${c.customer}</strong><small class="where">${wide ? c.address : town(c)}</small>${c.unfinished ? h`<small class="evbad">Nedokončeno</small>` : bad.length ? h`<small class="evbad">${bad[0]}</small>` : ''}</a>`;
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
    <div class="trow thead"><span></span>${columns.map(([u, list], i) => h`<div class="dropday ${idle(i)}" data-day="${day}" data-user="${u?.id ?? 0}">${u ? h`<a href="${href('den', { kdo: u.id, den: day === today() ? '' : day })}" title="Otevřít den montéra">${badge(u)}<b>${u.name}</b></a>` : h`<b>Bez montéra</b>`}${u ? awayTag(u.id, day) : ''}${list.length ? loadBar(list) : h`<small>nic</small>`}</div>`)}</div>
    ${untimed ? h`<div class="trow tfree"><span>Bez času</span>${spans.map(([u, , list], i) => h`<div class="dropday ${idle(i)}" data-day="${day}" data-user="${u?.id ?? 0}">${list.map((c) => h`<a class="ev k-${CRM.kindOf(c)} ${CRM.planDone(c) ? 'done' : ''}" href="#/z/${c.id}" data-plan="${c.id}" data-visit="${c.visit || ''}" ${dragBits(c, u?.id ?? 0)}><strong>${c.customer}</strong><small class="where">${wide ? c.address : town(c)}</small></a>`)}</div>`)}</div>` : ''}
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

/** Proč zakázka zatím nečeká na termín: chybí zboží nebo objednávka. Prázdné, když sem nepatří. */
function heldWhy(c) {
  if (c.deleted || c.cancelled || c.plannedOn || c.section === 'poptavka' || CRM.planDone(c) || CRM.needsPlan(c)) return '';
  const way = CRM.onWay(S, c);
  return CRM.toOrder(c) || !way.length ? 'Ještě neobjednáno' : `Čeká na zboží: ${way.join(', ')}`;
}
/** Od kdy se na termín čeká. */
const waitsSince = (c) => c.again?.on ?? [c.receivedOn, c.steps.zamereno, c.steps.fap, c.steps.dorazilo].filter(Boolean).sort().at(-1);
function trayCard(c, why = '') {
  const since = waitsSince(c);
  const late = !why && since < today(-S.settings.watch.termin);
  return h`<a class="ev pcard k-${CRM.kindOf(c)}" href="#/z/${c.id}" data-plan="${c.id}" ${dragBits(c, 0)} title="${c.customer}, ${c.address}, ${goods(c) || c.description}"><strong>${c.customer}</strong>
    <small class="where">${[town(c), goods(c) || c.description].filter(Boolean).join(', ')}</small>
    ${why ? h`<small class="evbad">${why}</small>` : h`<small class="pmeta">${c.plannedHours ? hrs(c.plannedHours) : `obvykle ${hrs(S.settings.hours)}`} <span class="${late ? 'bad' : ''}">${since === today() ? 'od dneška' : `čeká ${daysSince(since)}`}</span></small>`}
    ${c.again ? h`<small class="evbad">Přijet znovu${c.again.note ? `: ${c.again.note}` : ''}</small>` : ''}</a>`;
}
/** Panel vedle kalendáře: co čeká na termín, podle druhu práce, nejdéle čekající nahoře. */
function planTray(wait, held) {
  const groups = [['zamereni', 'Zaměřit'], ['montaz', 'Montáž, zboží je tady'], ['servis', 'Servis']];
  const open = folds.get('tray') ?? !matchMedia('(max-width:760px)').matches;
  return h`<details class="tray" data-fold="tray" ${open ? 'open' : ''}><summary>K naplánování <small>${wait.length}</small></summary><div>
    ${wait.length ? '' : h`<p class="empty">Na termín nic nečeká.</p>`}
    ${groups.map(([k, label]) => {
      const list = wait.filter((c) => CRM.kindOf(c) === k).sort((a, b) => waitsSince(a).localeCompare(waitsSince(b)));
      return list.length ? h`<section><h3>${label} <small>${list.length}</small></h3>${list.map((c) => trayCard(c))}</section>` : '';
    })}
    ${held.length ? h`<details data-fold="tray-held" ${folds.get('tray-held') ? 'open' : ''}><summary>Zatím chybí zboží <small>${held.length}</small></summary><p class="hint">Naplánovat je můžete, CRM vás jen upozorní.</p>${held.map((c) => trayCard(c, heldWhy(c)))}</details>` : ''}</div></details>`;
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
  const hits = new Set(words.length ? CRM.search(S, '', { q: q.q }).map((c) => c.id) : []);
  const what = (c) => (!words.length || hits.has(c.id)) && (!f.kat.length || f.kat.includes(c.category) || c.items.some((i) => f.kat.includes(i.category))) && (!f.druh.length || f.druh.includes(CRM.kindOf(c))) && (!f.sekce || c.section === f.sekce);
  const who = (c) => !f.kdo.length || (c.users.length ? c.users.some((id) => f.kdo.includes(String(id))) : f.kdo.includes('0'));
  const inRange = CRM.allVisits(S).filter((c) => c.plannedOn >= start && c.plannedOn <= end).sort(byTime);
  const cases = inRange.filter((c) => what(c) && who(c) && (!f.stav || CAL_STATES[f.stav][1](c)));
  const active = words.length || f.kdo.length || f.kat.length || f.druh.length || f.sekce || f.stav;
  // Nalezené mimo zobrazené dny, ať hledání nekončí prázdným kalendářem.
  const elsewhere = words.length ? CRM.allVisits(S).filter((c) => hits.has(c.id) && (c.plannedOn < start || c.plannedOn > end)).sort((a, b) => (a.plannedOn < today()) - (b.plannedOn < today()) || a.plannedOn.localeCompare(b.plannedOn)).slice(0, 8) : [];
  const crew = S.users.filter((u) => (u.installer && u.active) || inRange.some((c) => c.users.includes(u.id)));
  const rows = [...crew.map((u) => [u.id, (c) => c.users.includes(u.id), u]), [0, (c) => !c.users.length, null]].filter(([id]) => !f.kdo.length || f.kdo.includes(String(id)));
  const wait = S.cases.filter((c) => CRM.needsPlan(c) && what(c));
  const offDuty = (day) => crew.filter((u) => !f.kdo.length || f.kdo.includes(String(u.id))).map((u) => awayTag(u.id, day, `${u.name}: `));
  const pairs = [...new Map(cases.flatMap((c) => CRM.clashes(S, c).map((x) => (x.id > c.id ? [c, x] : [x, c]))).map((x) => [`${x[0].id}-${x[1].id}`, x])).values()];
  const short = (day) => new Date(`${day}T12:00`).toLocaleDateString('cs-CZ', { weekday: 'short' });
  const tray = planTray(wait, S.cases.filter((c) => heldWhy(c) && what(c)));
  // Filtry jsou v panelu vedle kalendáře. Skrytý panel připomíná počet zapnutých filtrů na tlačítku.
  const side = calPanel();
  const used = f.kdo.length + f.kat.length + f.druh.length + [f.sekce, f.stav, words.length].filter(Boolean).length;
  const check = (k, v, label) => h`<button type="button" class="tick" role="checkbox" data-do="kalfiltr" data-key="${k}" data-value="${v}" aria-checked="${f[k].includes(String(v))}">${label}</button>`;
  const axis = (v, label) => h`<button type="button" class="tick one" role="radio" data-do="osa" data-axis="${v}" aria-checked="${byDay === (v === 'dny')}">${label}</button>`;
  const panel = side ? h`<aside class="calside" id="kalfiltry" aria-label="Filtry kalendáře"><header><b>Filtry</b>${active ? h`<small>${cases.length} z ${inRange.length}</small><button type="button" class="link" data-do="kalzrusit">Zrušit</button>` : ''}</header>
      <form class="filters" data-do="filtr" data-path="kalendar" data-auto><input type="hidden" name="den" value="${q.den}">${pageSearch(q.q, 'v kalendáři')}</form>
      <div role="group" aria-label="Montéři"><h3>Montéři</h3>${crew.map((u) => check('kdo', u.id, h`${badge(u)}${u.name}`))}${check('kdo', 0, 'Bez montéra')}</div>
      <div role="group" aria-label="Kategorie"><h3>Kategorie</h3>${map(CATEGORIES, (k, l) => check('kat', k, h`${icon(k)}${l}`))}</div>
      <div role="group" aria-label="Druh práce"><h3>Druh práce</h3>${['montaz', 'servis', 'zamereni'].map((k) => check('druh', k, h`<i class="k-${k}"></i>${KINDS[k]}`))}</div>
      <form data-do="kalvyber" data-auto><h3>Sekce a stav</h3><select name="sekce" aria-label="Sekce" class="${f.sekce ? 'set' : ''}"><option value="">Všechny sekce</option>${options(map(SECTIONS, (k, x) => [k, x.label]), f.sekce)}</select><select name="stav" aria-label="Stav" class="${f.stav ? 'set' : ''}"><option value="">Jakýkoli stav</option>${options(map(CAL_STATES, (k, [l]) => [k, l]), f.stav)}</select></form><button type="button" class="btn primary mob" data-do="kalpanel">Zobrazit kalendář</button></aside>` : '';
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
      ? h`<a href="${href('den', { kdo: id, den: days.includes(today()) ? '' : start })}" title="Otevřít den montéra">${badge(u)}<span><b>${u.name}</b><small>${own.length}×, ${hrs(hoursOf(own))}</small></span></a>` : h`<span><b>Bez montéra</b><small>${own.length}×</small></span>`; })}</div>
      ${days.map((day) => h`<div class="dr ${day === today() ? 'today' : ''} ${[0, 6].includes(new Date(`${day}T12:00`).getDay()) ? 'weekend' : ''} ${day !== start && days.indexOf(day) % 7 === 0 ? 'newweek' : ''}"><div class="dayname"><b>${short(day)} ${dayMonth(day)}</b></div>
        ${rows.map(([id, test]) => { const own = cases.filter((c) => c.plannedOn === day && test(c)); return h`<div class="cell" data-day="${day}" data-user="${id}">${id ? awayTag(id, day) : ''}${own.length && id ? loadBar(own) : ''}${own.map((c) => calEvent(c, id))}</div>`; })}</div>`)}</div>`
    : view === 'mesic' ? h`<div class="cal month"><div class="mr ch">${weeks[0].map((day) => h`<span>${short(day)}</span>`)}</div>${weeks.map((week) => h`<div class="mr">${week.map((day) => {
      const list = cases.filter((c) => c.plannedOn === day);
      return h`<div class="cell ${day === today() ? 'now' : ''} ${day.slice(0, 7) === first.slice(0, 7) ? '' : 'other'}" data-day="${day}" data-user="0"><button class="dayno" data-do="kalendar" data-view="tyden" data-day="${day}" title="Otevřít týden">${Number(day.slice(8))}</button>${offDuty(day)}
        ${list.length <= 4 ? list.map((c) => calEvent(c, 0)) : rows.map(([id, test, u]) => {
          const own = list.filter(test);
          return own.length ? h`<a class="load ${own.some((c) => CRM.clashes(S, c).length) ? 'clash' : ''}" href="${id ? href('den', { kdo: id, den: day }) : '#/kalendar'}" title="${own.map((c) => `${c.plannedTime} ${c.customer}`.trim()).join(', ')}">${u ? badge(u) : ''}<span>${u ? '' : 'Bez montéra: '}${own.length}× ${own.find((c) => c.plannedTime)?.plannedTime ? `od ${own.find((c) => c.plannedTime).plannedTime}` : ''}</span></a>` : '';
        })}</div>`;
    })}</div>`)}</div>` : [days].map((week) => h`<div class="cal ${view === 'dva' ? 'two' : ''}"><div class="cr ch"><span></span>${week.map((day) => h`<span class="${day === today() ? 'now' : ''}"><button class="dayto" data-do="kalendar" data-view="den" data-day="${day}" title="Otevřít den po hodinách">${short(day)} <b>${dayMonth(day)}</b></button></span>`)}</div>
      ${rows.map(([id, test, u]) => h`<div class="cr">${u ? h`<a class="who" href="${href('den', { kdo: id, den: week.includes(today()) ? '' : week[0] })}" title="Otevřít den montéra">${badge(u)}<span>${u.name}</span></a>` : h`<span class="who none">Bez montéra</span>`}
        ${week.map((day) => h`<div class="cell ${day === today() ? 'now' : ''}" data-day="${day}" data-user="${id}">${id ? awayTag(id, day) : ''}${cases.filter((c) => c.plannedOn === day && test(c)).map((c) => calEvent(c, id))}</div>`)}</div>`)}</div>`)}
    <div class="callist">${view === 'den' ? '' : days.map((day) => {
      const list = cases.filter((c) => c.plannedOn === day);
      if (!list.length && view !== 'tyden' && !crew.some((u) => CRM.awayOn(S, u.id, day))) return '';
      return h`<h2 class="${day === today() ? 'now' : ''}"><button class="link" data-do="kalendar" data-view="den" data-day="${day}">${dayName(day)}</button></h2>${offDuty(day)}${list.length ? h`<p class="loads">${crew.map((u) => [u, list.filter((c) => c.users.includes(u.id))]).filter(([u, own]) => own.length && (!f.kdo.length || f.kdo.includes(String(u.id)))).map(([u, own]) => h`<span>${badge(u)}${loadBar(own)}</span>`)}</p>` : ''}${list.length ? list.map((c) => h`<div class="calrow">${calEvent(c, 0)}<span>${people(c).map(badge)}</span></div>`) : h`<p class="empty">Nic naplánovaného</p>`}`;
    })}${cases.length || view === 'tyden' || view === 'den' ? '' : h`<p class="empty">V tomto období není nic naplánováno.</p>`}</div>
    ${view === 'den' ? h`<p class="legend"><small><span class="drag">Přetažením změníte hodinu i montéra. </span>Kliknutím změníte čas, délku a montéry. Kde není zadaná délka, počítá se ${hrs(S.settings.hours)}.</small></p>` : h`<p class="legend"><small class="drag">Termín změníte přetažením, čas vyberete v potvrzení. Při přetahování se šedě ukáže, kdo nemůže, a zvýrazní se zakázky ve stejné obci.</small></p>`}</div></div>`];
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
function fillCard() {
  const box = cardBox();
  if (!box) return;
  const claim = Number(location.hash.match(/^#\/r\/(\d+)/)?.[1]);
  const c = S.cases.find((y) => y.id === (claim || caseId()) && !y.deleted);
  const x = c && customerOf(c);
  if (!x) return box.close();
  const back = claim ? 'reklamaci' : c.section === 'poptavka' ? 'poptávku' : c.section === 'servis' ? 'servis' : 'zakázku';
  const top = box.scrollTop;
  box.innerHTML = h`<div class="kbar"><button class="btn small" data-close>${icon('zpet')}Zpět na ${back} ${claim ? '' : CRM.numberOf(c)}</button><button type="button" class="mx" data-close aria-label="Zavřít" title="Zavřít">×</button></div><div class="kbody">${pageCustomer(x.key)[1]}</div>`.s;
  loadPhotos(box);
  box.scrollTop = top;
}
/** Okno se řídí krokem v historii: Zpět ho zavře, Vpřed zase otevře. */
function syncCard() {
  const want = history.state?.card && /^#\/(z\/\d+|r\/\d+-\d+)$/.test(location.hash);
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
/** Práce montéra v daný den, bez právě plánované návštěvy. */
const dayJobs = (user, day, id, visit = 0) => CRM.allVisits(S).filter((x) => x.plannedOn === day && x.users.includes(user) && !(x.id === id && (x.visit || 0) === visit)).sort(byTime);
const spanOf = (x) => [minutes(x.plannedTime), minutes(x.plannedTime) + (x.plannedHours || S.settings.hours) * 60];
/** První čas, kdy mají všichni vybraní montéři volno. Den začíná v 8, dnešek až od teď. */
function firstFree(day, users, hours, id, visit) {
  const busy = users.flatMap((u) => dayJobs(u, day, id, visit)).filter((x) => x.plannedTime).map(spanOf).sort((a, b) => a[0] - b[0]);
  const now = new Date();
  let at = day === today() ? Math.max(480, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 30) * 30) : 480;
  for (const [from, to] of busy) if (from < at + hours * 60 && to > at) at = Math.ceil(to / 15) * 15;
  return at < 1440 ? clock(at) : '';
}
/** Přetažení v kalendáři: jedno okno s časem, délkou a montéry, uloží se až po potvrzení. */
function openMove(id, day, from, to, visit = 0, time = '') {
  const c = CRM.find(S, id);
  const v = visit ? CRM.visits(c).find((x) => x.visit === visit) : c;
  const users = !to && !from ? v.users : v.users.includes(to) && from !== to ? v.users.filter((u) => u !== from || u === to)
    : !c.plannedOn ? (to ? [to] : []) : from === to ? v.users : [...v.users.filter((u) => u !== from), ...(to ? [to] : [])];
  const hours = v.plannedHours || S.settings.hours;
  // Původní čas zůstane, když se do nového dne vejde.
  const keeps = !time && v.plannedTime && firstFits(day, users, v.plannedTime, hours, id, visit);
  const start = time || (keeps ? v.plannedTime : firstFree(day, users, hours, id, visit));
  const crew = S.users.filter((u) => (u.installer && u.active) || users.includes(u.id));
  const load = (u) => {
    const off = CRM.awayOn(S, u.id, day);
    const jobs = dayJobs(u.id, day, id, visit);
    return off ? CRM.AWAY[off.kind] : jobs.length ? `${jobs.length}×, ${hrs(hoursOf(jobs))}` : 'volný';
  };
  popup(h`<dialog id="okno" class="moving"><form data-do="presun" data-row="${id}" data-visit="${visit || ''}" ${time || keeps ? '' : 'data-autotime'}><input type="hidden" name="date" value="${day}">
    <h2>${v.plannedOn ? 'Přesunout termín?' : 'Naplánovat?'}</h2><p><b>${c.customer}</b>${goods(c) ? `, ${goods(c)}` : ''}<br><small>${KINDS[CRM.kindOf(v)]}${c.address ? `, ${c.address}` : ''}</small></p>
    <div class="movedto">${v.plannedOn ? h`<span>${dayName(v.plannedOn)}${v.plannedTime ? ` v ${v.plannedTime}` : ''}, ${people(v).map((u) => u.name).join(', ') || 'bez montéra'}</span>${icon('sipka')}` : icon('kalendar')}<b>${dayName(day)}</b></div>
    <div class="grid2">${field('Začátek', 'time', start, 'type="time"')}${hoursField(v.plannedHours)}</div>
    <fieldset class="pick"><legend>Montéři</legend><div class="people">${crew.map((u) => h`<label class="${CRM.awayOn(S, u.id, day) ? 'offduty' : ''}"><input type="checkbox" name="users" value="${u.id}" ${users.includes(u.id) ? 'checked' : ''}><span>${badge(u)}<span>${u.name}<small>${load(u)}</small></span></span></label>`)}</div></fieldset>
    <div class="planwarn"></div>
    <div class="actions"><button class="btn primary">${v.plannedOn ? 'Přesunout' : 'Naplánovat'}</button>${visit ? '' : mailButton(c, v.plannedOn ? 'Přesunout' : 'Naplánovat')}<button type="button" class="btn" data-close>Nechat jak je</button></div></form></dialog>`, 'okno');
  planWarn(document.querySelector('#okno form'));
}
function firstFits(day, users, time, hours, id, visit) {
  const from = minutes(time);
  return !users.flatMap((u) => dayJobs(u, day, id, visit)).some((x) => x.plannedTime && spanOf(x)[0] < from + hours * 60 && spanOf(x)[1] > from);
}
/** Přímo ve formuláři termínu: co brání, co montéři ten den mají a kdy je nejbližší volno. */
function planWarn(form, changed = '') {
  const f = new FormData(form);
  const c = CRM.find(S, Number(form.dataset.row));
  const visit = Number(form.dataset.visit) || 0;
  const day = text(f, 'date');
  const users = f.getAll('users').map(Number);
  const hours = Number(f.get('hours')) || S.settings.hours;
  if (changed === 'time') delete form.dataset.autotime;
  if ('autotime' in form.dataset && day) form.elements.time.value = firstFree(day, users, hours, c.id, visit);
  const time = form.elements.time.value;
  const main = visit ? CRM.visits(c).find((x) => x.visit === visit) ?? c : c;
  const v = Object.assign(Object.create(c), { plannedOn: day, plannedTime: time, plannedHours: Number(f.get('hours')) || 0, users, visitDone: false, visitKind: form.dataset.install ? 'montaz' : CRM.kindOf(main) });
  const hit = CRM.clashes(S, v);
  const free = day ? firstFree(day, users, hours, c.id, visit) : '';
  const total = Math.max(0, ...users.map((u) => hoursOf(dayJobs(u, day, c.id, visit)) + hours));
  const chosen = S.users.filter((u) => users.includes(u.id));
  form.querySelector('.planwarn').innerHTML = !day ? '' : esc([
    hit.length ? h`<p class="error">V tu dobu už má práci: ${hit.map((x) => `${x.customer} v ${x.plannedTime}`).join(', ')}.${free && free !== time ? h` <button type="button" class="link" data-settime="${free}">Dát na ${free}</button>` : ''}</p>` : '',
    ...troubles(v).map((t) => h`<p class="warnbox">${t}</p>`),
    day < today() ? h`<p class="warnbox">Tento den už byl.</p>` : '',
    total > DAY_HOURS ? h`<p class="warnbox">S touhle prací by to bylo ${hrs(total)} za den.</p>` : '',
    chosen.length ? h`<div class="dayplan"><b>${dayName(day)}</b>${chosen.map((u) => {
      const jobs = dayJobs(u.id, day, c.id, visit);
      return h`<div>${badge(u)}<span>${jobs.length ? jobs.map((x) => h`<span><b>${x.plannedTime ? `${x.plannedTime}–${clock(spanOf(x)[1] % 1440)}` : 'bez času'}</b> ${x.customer}${town(x) ? `, ${town(x)}` : ''}</span>`) : 'jinak nic nemá'}</span></div>`;
    })}</div>` : h`<p class="hint">Zatím bez montéra.</p>`,
  ]);
}
/** Stav termínu před přetažením, ať jde vrátit jedním kliknutím. */
let beforeMove = null;
const PLAN_KEYS = ['plannedOn', 'plannedTime', 'plannedHours', 'plannedKind', 'users', 'extra', 'again'];
/** visit: číslo návštěvy, nebo „novy“ pro další den stejné práce. */
function openPlan(id, install = false, visit = 0) {
  const c = CRM.find(S, id);
  const v = visit && visit !== 'novy' ? CRM.visits(c).find((x) => x.visit === visit) : c;
  if (!v) return;
  const more = visit === 'novy';
  const kind = install ? 'montaz' : CRM.kindOf(v);
  const last = CRM.visits(c).at(-1);
  popup(h`<dialog id="okno"><form data-do="plan" data-row="${id}" data-visit="${visit || ''}" data-install="${kind === 'montaz' ? 1 : ''}"><h2>${more ? 'Další den' : KINDS[kind]}: ${c.customer}</h2>
    <p class="hint">${[goods(c) || c.description, c.address].filter(Boolean).join(', ')}</p>
    <div class="grid2">${field('Den', 'date', more ? CRM.workday(last.plannedOn > today() ? last.plannedOn : today()) : v.plannedOn, 'type="date" required')}
      ${!visit && kind !== 'zamereni' && !c.extra.some((e) => !e.done) ? h`<label class="f"><span>Na kolik dní</span><select name="days">${options([[1, 'jeden den'], [2, '2 dny'], [3, '3 dny'], [4, '4 dny'], [5, '5 dní']], 1)}</select></label>` : ''}</div>
    <div class="grid2">${field('Čas', 'time', v.plannedTime, 'type="time"')}${hoursField(v.plannedHours)}</div>${crewField(v.users)}<div class="planwarn"></div>
    ${visit ? '' : nearbyBox(c)}
    <div class="actions"><button class="btn primary">Uložit termín</button>${visit ? '' : mailButton(c, 'Uložit')}</div>
    <div class="actions"><a class="btn" href="#/z/${id}">Otevřít záznam</a>${!more && (v.plannedOn || (install && c.steps.termin)) ? h`<button type="button" class="btn danger" data-do="planpryc" data-row="${id}" data-visit="${visit || ''}">${c.extra.some((e) => !e.done) ? 'Zrušit tento den' : 'Zrušit termín'}</button>` : ''}${closeBtn}</div></form></dialog>`, 'okno');
  planWarn(document.querySelector('#okno form'));
}
/** Montér nemůže skončit: návštěva se uzavře a zakázka čeká na další den. */
function openUnfinished(id, visit) {
  const c = CRM.find(S, id);
  const next = CRM.visits(c).find((v) => !v.visitDone && v.visit !== visit && v.plannedOn >= today());
  popup(h`<dialog id="okno"><form data-do="nedokonceno" data-row="${id}" data-visit="${visit || ''}"><h2>${next ? `Pokračujeme ${d(next.plannedOn)}` : 'Nedokončeno, přijedeme znovu'}</h2>
    <p>${next ? 'Dnešní den se uzavře a zakázka zůstane otevřená.' : 'Zakázka se vrátí mezi ty, které čekají na termín.'}</p>
    <label class="f"><span>Co zbývá dodělat (nepovinné)</span><textarea name="note" rows="3" maxlength="1000"></textarea></label>
    <div class="actions"><button class="btn primary">Uložit</button>${next ? '' : h`<button class="btn" name="again" value="1">Uložit a vybrat další den</button>`}${closeBtn}</div></form></dialog>`, 'okno');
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

/* ---------- E-mail zákazníkovi ---------- */

/** Odeslat zatím jen ukazuje, jak to bude vypadat se serverem. Skutečně se posílá z vlastní pošty. */
/** Tlačítka v okně s e-mailem. skip = popisek kroku bez e-mailu, kde e-mail posouvá zakázku nebo reklamaci dál. */
const sendButtons = (skip = '') => h`<button class="btn primary" name="send" value="1">${icon('mail')}Odeslat</button>${skip ? h`<button class="btn" name="skip" value="1" formnovalidate>${skip}</button>` : ''}${closeBtn}
  <p class="mailmore"><button class="link">Otevřít v poště</button><button class="link" name="copy" value="1" formnovalidate>Zkopírovat text</button></p>`;
const ids = (list) => (list || '').split(',').filter(Boolean).map(Number);
const NOT_SENT = 'Zkušební verze: e-mail se neodeslal.';
const mailKeys = (c) => Object.keys(CRM.MAILS).filter((k) => !['objednavka', 'storno', 'reklamace'].includes(k) && (k !== 'zaloha' || CRM.depositState(c)) && (c.section === 'poptavka' ? ['prijeti', 'zamereni', 'nabidka', 'volny'].includes(k) : !['prijeti', 'nabidka'].includes(k) && (c.section === 'servis' ? !['termin', 'montaz'].includes(k) : !['servis', 'dokonceno'].includes(k))));
function openMail(id, key) {
  const c = CRM.find(S, id);
  if (c.section === 'servis' && key === 'montaz') key = 'dokonceno';
  const m = CRM.mail(S, c, key);
  const keys = mailKeys(c);
  if (!keys.includes(key)) keys.unshift(key);
  popup(h`<dialog id="posta" class="wide"><form data-do="posta" data-row="${id}"><h2>E-mail zákazníkovi</h2>
    <div class="grid2">${field('Komu', 'to', c.email, `type="email" required maxlength="200" placeholder="e-mail zákazníka"`)}
      <label class="f"><span>Šablona</span><select data-template>${options(keys.map((k) => [k, CRM.MAILS[k][0]]), key)}</select></label></div>
    ${field('Předmět', 'subject', m.subject, 'required maxlength="200"')}
    <label class="f"><span>Text, můžete ho upravit</span><textarea name="body" rows="12">${raw('\n')}${m.body}</textarea></label>
    <p class="warnbox">Odeslat je zatím jen na zkoušku, e-mail neodejde. Opravdu ho pošlete přes Otevřít v poště, nebo text zkopírujte.</p>
    <div class="actions">${sendButtons()}</div></form></dialog>`, 'posta');
}

/* ---------- Objednávka dodavateli ---------- */

/** Objednání: u každého dodavatele e-mail, nebo jen označit. Objednané jde hned zrušit. */
function openOrders(id, note = '', warn = false) {
  const c = CRM.find(S, id);
  const free = c.items.filter((i) => !i.supplier);
  const on = c.steps.objednano;
  const row = (name, what, date, mail, attrs) => h`<div class="nrow order"><span><b>${name}</b><small>${what}</small></span>${date
    ? h`<span class="pill done">Objednáno ${d(date)}</span><button type="button" class="btn small danger" ${attrs} data-date="">Zrušit</button>`
    : h`${mail}<button type="button" class="btn small" ${attrs} data-date="${today()}">Objednáno bez e-mailu</button>`}</div>`;
  popup(h`<dialog id="okno" class="wide"><div class="stack"><h2>Objednat u dodavatele</h2>
    ${note ? h`<p class="${warn ? 'warnbox' : 'okbox'}" role="status">${note}</p>` : ''}
    ${CRM.waitsDeposit(c) && CRM.toOrder(c) ? h`<p class="warnbox">Záloha ${CRM.depositText(c)} ještě ${CRM.depositState(c) === 'nova' ? 'není vystavená' : 'není zaplacená'}. Objednat můžete i tak. <button type="button" class="link" data-advance="${id}">Záloha zaplacena</button></p>` : ''}
    ${c.items.length || c.purchases.length ? '' : h`<p class="warnbox">Zakázka zatím nemá žádný produkt, není co objednat. <a href="#/zamerit/${id}">Přidat výrobky a rozměry</a></p>`}
    ${free.length ? h`<form class="near" data-do="priradit" data-row="${id}"><b>Nejdřív vyberte dodavatele</b>${free.map((i) => h`<div class="nrow assign"><span><b>${i.name || CATEGORIES[i.category]}</b><small>${[i.width || i.height ? `${num(i.width)} × ${num(i.height)}` : 'bez rozměrů', `${i.qty} ks`, i.place].filter(Boolean).join(', ')}</small></span>${supplierField(c.purchases.length === 1 ? c.purchases[0].supplier : 0, { name: `sup${i.id}`, empty: 'Vyberte' })}</div>`)}
      <button class="btn primary">Uložit a pokračovat</button></form>` : ''}
    <div class="near">${c.purchases.length ? c.purchases.map((p) => row(supplierName(p.supplier), goods({ items: CRM.itemsOf(c, p) }) || 'bez přiřazených produktů', p.orderedOn,
      h`<button type="button" class="btn small ${free.length ? '' : 'primary'}" data-order="${p.id}" data-row="${id}">${icon('mail')}E-mail</button>`, h`data-do="objednat" data-row="${id}" data-purchase="${p.id}"`))
    : row('Bez dodavatele', 'dodavatele můžete doplnit později', on, '', h`data-do="objednat" data-row="${id}"`)}</div>
    ${c.part ? h`<p class="other"><button class="link" data-delivery="${id}">Díl už je tady</button> <button class="link" data-do="dilneni" data-row="${id}">Díl není potřeba</button></p>` : ''}
    ${on ? h`<p class="other">Všechno je objednané. <button type="button" class="link" data-mail="objednano" data-row="${id}">Napsat zákazníkovi</button></p>` : ''}
    <div class="actions">${closeBtn}</div></div></dialog>`, 'okno');
}
/** Zboží dorazilo: u každého dodavatele zvlášť, dá se hned vrátit. */
function openDelivery(id) {
  const c = CRM.find(S, id);
  const row = (name, what, date, attrs) => h`<div class="nrow order"><span><b>${name}</b><small>${what}</small></span>${date
    ? h`<span class="pill done">Dorazilo ${d(date)}</span><button class="btn small danger" ${attrs} data-date="">Zrušit</button>` : h`<button class="btn small primary" ${attrs} data-date="${today()}">Dorazilo</button>`}</div>`;
  popup(h`<dialog id="okno" class="wide"><div class="stack"><h2>${STEPS[c.section].dorazilo}</h2>
    <div class="near" ${c.section === 'servis' && !c.purchases.length && !c.part && c.complaints.some(CRM.blocks) ? 'hidden' : ''}>${c.purchases.length ? c.purchases.map((p) => row(supplierName(p.supplier), [goods({ items: CRM.itemsOf(c, p) }) || 'bez přiřazených produktů', p.orderedOn ? `objednáno ${d(p.orderedOn)}` : 'zatím neobjednáno', !p.arrivedOn && p.dueOn ? `slíbeno ${d(p.dueOn)}` : ''].filter(Boolean).join(', '), p.arrivedOn, h`data-do="dorazilo" data-row="${id}" data-purchase="${p.id}"`)) : ''}${!c.purchases.length || (c.part && c.purchases.every((p) => p.arrivedOn)) ? row('Bez dodavatele', c.part?.note || 'dodavatele můžete doplnit později', c.steps.dorazilo, h`data-do="dorazilo" data-row="${id}"`) : ''}</div>
    ${c.part ? h`<p class="other"><button class="link" data-do="dilneni" data-row="${id}">Díl není potřeba</button></p>` : ''}
    ${c.complaints.some(CRM.blocks) ? h`<div class="near"><b>Kusy z reklamace</b>${c.complaints.filter(CRM.blocks).map((x) => h`<div class="nrow order"><span><b>${x.name}</b><small>${supplierName(x.supplier)}, ${x.text}</small></span><button class="btn small primary" data-do="stavreklamace" data-row="${id}" data-id="${x.id}" data-to="vyreseno">Dorazilo</button></div>`)}</div>` : ''}
    ${CRM.needsPlan(c) ? h`<p class="okbox">Teď můžete domluvit termín. <button class="link" data-plan="${id}" data-install="${c.section === 'servis' ? '' : 1}">Naplánovat</button></p>` : ''}
    <div class="actions">${closeBtn}</div></div></dialog>`, 'okno');
}
/** Servis potřebuje díl: co to je a od koho. Obojí jde doplnit později. */
function openPart(id) {
  const c = CRM.find(S, id);
  popup(h`<dialog id="okno"><form data-do="dil" data-row="${id}"><h2>Čeká na díl</h2>
    <p>${c.plannedOn && c.plannedOn <= today() ? 'Dnešní návštěva se uzavře. ' : ''}Jakmile díl dorazí, servis se vrátí mezi ty, které čekají na termín.</p>
    ${field('Jaký díl (nepovinné)', 'note', '', 'maxlength="300" placeholder="např. motor, lamela, pružina"')}${supplierField(c.purchases.length === 1 ? c.purchases[0].supplier : 0)}
    <div class="actions"><button class="btn primary">Uložit</button><button class="btn" name="order" value="1">Uložit a objednat</button>${closeBtn}</div></form></dialog>`, 'okno');
}
/** Jedno tlačítko, kterým se servis uzavře. Způsob platby je nepovinný. */
function openSolve(id) {
  const c = CRM.find(S, id);
  const on = c.steps.montaz;
  const now = c.free ? 'zdarma' : c.pay;
  popup(h`<dialog id="okno"><form data-do="vyreseno" data-row="${id}"><h2>${on ? 'Servis je vyřešený' : `Vyřešeno: ${c.customer}`}</h2>${field('Datum', 'date', on || today(), 'type="date" required')}
    <fieldset class="pick"><legend>Platba (nepovinné)</legend><div class="cats">${[...Object.entries(PAYS), ['zdarma', 'Bez placení']].map(([k, l]) => h`<label><input type="radio" name="pay" value="${k}" ${k === now ? 'checked' : ''}><span>${l}</span></label>`)}</div></fieldset>
    <p class="hint">U převodu se v přehledu připomene, že chybí faktura.</p>
    <div class="actions"><button class="btn primary">${on ? 'Uložit' : 'Vyřešeno'}</button>${mailButton(c, on ? 'Uložit' : 'Vyřešit')}${on ? h`<button type="button" class="btn danger" data-do="krokpryc" data-step="montaz" data-row="${id}">Vrátit mezi rozpracované</button>` : ''}${closeBtn}</div></form></dialog>`, 'okno');
}
/** Zrušená zakázka: u dodavatele je potřeba zrušit i objednávku. */
function openStorno(id, note = '') {
  const c = CRM.find(S, id);
  const list = c.purchases.filter((p) => p.orderedOn);
  popup(h`<dialog id="okno" class="wide"><div class="stack"><h2>Zrušit objednávku u dodavatele</h2><p>Zakázka ${c.customer} je zrušená, ale zboží už bylo objednané.</p>${note ? h`<p class="warnbox" role="status">${note}</p>` : ''}
    <div class="near">${list.map((p) => h`<div class="nrow order"><span><b>${supplierName(p.supplier)}</b><small>${goods({ items: CRM.itemsOf(c, p) }) || 'bez přiřazených produktů'}, objednáno ${d(p.orderedOn)}</small></span>
      ${p.stornoOn ? h`<span class="pill done">Zrušeno ${d(p.stornoOn)}</span><button class="btn small danger" data-do="storno" data-row="${id}" data-purchase="${p.id}" data-date="">Vrátit zpět</button>`
    : p.arrivedOn ? h`<span class="pill part">Už dorazilo ${d(p.arrivedOn)}</span>`
      : h`<button class="btn small primary" data-order="${p.id}" data-row="${id}" data-key="storno">${icon('mail')}E-mail</button><button class="btn small" data-do="storno" data-row="${id}" data-purchase="${p.id}" data-date="${today()}">Zrušeno bez e-mailu</button>`}</div>`)}</div>
    <div class="actions">${closeBtn}</div></div></dialog>`, 'okno');
}
function openOrder(id, purchase, key = 'objednavka') {
  const c = CRM.find(S, id);
  const p = c.purchases.find((x) => x.id === purchase);
  const m = CRM.mail(S, c, key, p);
  const items = CRM.itemsOf(c, p);
  const gaps = items.map((i) => [i, CRM.missing(S, i).filter((x) => x !== 'typ výrobku')]).filter(([, list]) => list.length);
  popup(h`<dialog id="posta" class="wide"><form data-do="posta" data-row="${id}" data-purchase="${purchase}" data-key="${key}"><h2>${key === 'storno' ? 'Zrušení objednávky' : 'Objednávka'}: ${supplierName(p.supplier)}</h2>
    ${items.length ? '' : h`<p class="error">K dodavateli není přiřazený žádný produkt.</p>`}
    ${gaps.length && key !== 'storno' ? h`<p class="warnbox">Chybí: ${gaps.map(([i, list], n) => `${n ? '; ' : ''}${i.name || CATEGORIES[i.category]} (${list.join(', ')})`)}</p>` : ''}
    ${field('Komu', 'to', S.suppliers.find((x) => x.id === p.supplier)?.email, 'type="email" required maxlength="200" placeholder="e-mail dodavatele, uloží se pro příště"')}${field('Předmět', 'subject', m.subject, 'required maxlength="200"')}
    <label class="f"><span>Text, můžete ho upravit</span><textarea name="body" rows="14">${raw('\n')}${m.body}</textarea></label>
    <p class="warnbox">Odeslat je zatím jen na zkoušku, e-mail neodejde. Opravdu ho pošlete přes Otevřít v poště.</p>
    <p class="hint">${key === 'storno' ? 'Objednávka se potom označí jako zrušená, dá se to vrátit.' : CRM.pending(p) ? 'Dodavatel se potom označí jako objednaný, dá se to zrušit.' : ''}${key !== 'storno' && items.some((i) => c.photos.some((x) => x.item === i.id)) ? ' Fotky k e-mailu přiložte ručně.' : ''}</p>
    <div class="actions">${sendButtons(key === 'storno' ? 'Zrušeno bez e-mailu' : CRM.pending(p) ? 'Objednáno bez e-mailu' : '')}</div></form></dialog>`, 'posta');
}

/* ---------- Faktury dodavatelů ---------- */

const allPurchases = () => S.cases.filter((c) => !c.deleted).flatMap((c) => c.purchases.map((p) => ({ c, p })));
const awaitsInvoice = ({ c, p }) => !CRM.invoiced(p) && (c.cancelled ? p.orderedOn && !p.stornoOn : c.section !== 'poptavka');
const invoiceRow = ({ c, p }, picked = 0) => h`<label class="nrow"><input type="checkbox" name="rows" value="${p.id}" ${p.id === picked ? 'checked' : ''}><span><b>${CRM.numberOf(c)} ${c.customer}</b><small>${[goods({ items: CRM.itemsOf(c, p) }) || goods(c), p.orderedOn ? `objednáno ${d(p.orderedOn)}` : 'zatím neobjednáno', c.cancelled ? 'zakázka je zrušená' : ''].filter(Boolean).join(', ')}</small></span></label>`;
/** Faktura přímo ze zakázky. Když je společná, zaškrtnou se tu i ostatní zakázky. */
function openInvoice(id, purchase) {
  const c = CRM.find(S, id);
  const p = c.purchases.find((x) => x.id === purchase);
  const others = allPurchases().filter((x) => x.p !== p && x.p.supplier === p.supplier && x.p.orderedOn && awaitsInvoice(x));
  popup(h`<dialog id="okno"><form data-do="faktura" data-supplier-id="${p.supplier}"><h2>Faktura od: ${supplierName(p.supplier)}</h2><input type="hidden" name="rows" value="${p.id}">
    <div class="grid2">${field('Číslo faktury', 'invoiceNo', '', 'required maxlength="60" autocomplete="off"')}${field('Datum faktury', 'invoiceOn', today(), 'type="date" required')}</div>
    <label class="tickbox"><input type="checkbox" name="arrived"> Zboží už dorazilo</label>
    ${others.length ? h`<details><summary>Faktura je i za jiné zakázky (${others.length})</summary><fieldset class="near"><div class="sift">${others.map((x) => invoiceRow(x))}</div></fieldset></details>` : ''}
    <div class="actions"><button class="btn primary">Uložit fakturu</button>${closeBtn}</div></form></dialog>`, 'okno');
}
/** Krok Faktura od dodavatele: u každého dodavatele zvlášť přišla, nebo zrušit. */
function openArrivals(id, typed = {}) {
  const c = CRM.find(S, id);
  popup(h`<dialog id="okno" class="wide"><div class="stack"><h2>Faktura od dodavatele</h2>
    <div class="near">${c.purchases.map((p) => { const on = CRM.invoiced(p); return h`<form class="nrow order" data-do="dosla" data-row="${id}" data-purchase="${p.id}"><span><b>${supplierName(p.supplier)}</b><small>${goods({ items: CRM.itemsOf(c, p) }) || 'bez přiřazených produktů'}</small></span>
      ${on ? h`<span class="pill done">Přišla ${d(p.invoiceOn)}</span><button type="button" class="btn small danger" data-do="nedosla" data-row="${id}" data-purchase="${p.id}">Zrušit</button>` : ''}
      ${on && p.invoiceNo ? h`<p class="fields">Číslo faktury: <b>${p.invoiceNo}</b></p>` : h`<div class="fields">${field('Číslo faktury, nemusí být', 'invoiceNo', typed[p.id], 'maxlength="60" autocomplete="off"')}${field('Datum', 'invoiceOn', p.invoiceOn || today(), 'type="date" required')}<button class="btn small ${on ? '' : 'primary'}">${on ? 'Doplnit číslo' : 'Faktura přišla'}</button></div>`}</form>`; })}</div>
    <div class="actions">${closeBtn}</div></div></dialog>`, 'okno');
}
/** Zadané faktury: jedna faktura může být za víc zakázek. Bez čísla je každá zvlášť. */
function enteredInvoices() {
  const all = new Map();
  for (const x of allPurchases().filter(({ p }) => CRM.invoiced(p))) {
    const key = `${x.p.supplier}|${x.p.invoiceNo || `#${x.p.id}`}`;
    if (!all.has(key)) all.set(key, []);
    all.get(key).push(x);
  }
  return [...all.values()].sort((a, b) => b[0].p.invoiceOn.localeCompare(a[0].p.invoiceOn));
}
/** Faktura od dodavatele za víc zakázek najednou. */
function openSupplierInvoice(sup = 0, typed = {}) {
  const open = allPurchases().filter(awaitsInvoice);
  const count = (id) => open.filter(({ p }) => p.supplier === id).length;
  const due = (id) => open.filter(({ p }) => p.supplier === id && p.orderedOn).length;
  const list = S.suppliers.filter((x) => count(x.id)).sort(byName);
  const mine = open.filter(({ p }) => p.supplier === sup).sort((a, b) => (b.p.id === typed.pick) - (a.p.id === typed.pick) || (a.p.orderedOn || '9').localeCompare(b.p.orderedOn || '9')); // zakázka, u které člověk klikl, je první
  popup(h`<dialog id="okno" class="wide"><form data-do="faktura" data-supplier-id="${sup || ''}"><h2>Zadat fakturu dodavatele</h2>
    ${list.length ? h`<label class="f"><span>Dodavatel</span><select data-invoicefrom required><option value="">Vyberte dodavatele</option>${options(list.map((x) => [x.id, `${x.name}${due(x.id) ? ` (čeká ${due(x.id)})` : ''}`]), sup)}</select></label>` : h`<p class="empty">Na žádnou fakturu se teď nečeká.</p>`}
    ${mine.length ? h`<div class="grid2">${field('Číslo faktury', 'invoiceNo', typed.no, 'required maxlength="60" autocomplete="off"')}${field('Datum faktury', 'invoiceOn', typed.on || today(), 'type="date" required')}</div>
      <fieldset class="near"><legend>Kterých zakázek se týká</legend>${mine.length > 6 ? h`<input type="search" data-sift placeholder="Najít zakázku" aria-label="Najít zakázku">` : ''}<div class="sift">${mine.map((x) => invoiceRow(x, typed.pick))}</div></fieldset>
      <label class="tickbox"><input type="checkbox" name="arrived"> Zboží už dorazilo</label>` : ''}
    <div class="actions">${mine.length ? h`<button class="btn primary">Uložit fakturu</button>` : ''}${closeBtn}</div></form></dialog>`, 'okno');
}
/** Oprava nebo zrušení zadané faktury, platí pro všechny její zakázky. */
function openInvoiceEdit(ids) {
  const rows = allPurchases().filter(({ p }) => ids.includes(p.id));
  const { p } = rows[0];
  popup(h`<dialog id="okno"><form data-do="fakturauprav" data-rows="${ids.join()}"><h2>Faktura: ${supplierName(p.supplier)}</h2>
    <div class="grid2">${field('Číslo faktury', 'invoiceNo', p.invoiceNo, 'maxlength="60" autocomplete="off"')}${field('Datum faktury', 'invoiceOn', p.invoiceOn, 'type="date" required')}</div>
    <p class="hint">${rows.length > 1 ? 'Změní se u všech zakázek' : 'Zakázka'}: ${rows.map(({ c }) => `${CRM.numberOf(c)} ${c.customer}`).join(', ')}</p>
    <div class="actions"><button class="btn primary">Uložit</button><button type="button" class="btn danger" data-do="fakturazrus" data-rows="${ids.join()}">Zrušit fakturu</button>${closeBtn}</div></form></dialog>`, 'okno');
}
/** Pole pro hledání na stránce, všude na stejném místě a se stejným chováním. */
const pageSearch = (q, what = 'na stránce') => h`<input type="search" name="q" value="${q}" placeholder="Hledat ${what}" aria-label="Hledat ${what}">`;
const MONTHS = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
/** Období ve filtru: celý rok nebo měsíc, jen ta, ve kterých něco je. Hodnota je začátek data, třeba 2026 nebo 2026-12. */
function periodOptions(dates, sel) {
  const months = [...new Set(dates.map((x) => x.slice(0, 7)))].sort().reverse();
  return [...new Set(months.map((m) => m.slice(0, 4)))].map((y) => h`<optgroup label="${y}">${options([[y, `celý rok ${y}`], ...months.filter((m) => m.startsWith(y)).map((m) => [m, `${MONTHS[Number(m.slice(5)) - 1]} ${y}`])], sel)}</optgroup>`);
}
function pageInvoices(q) {
  const sup = Number(q.dod) || 0;
  const words = CRM.wordsOf(q.q);
  const fits = ({ c, p }) => {
    const hay = CRM.fold([supplierName(p.supplier), p.invoiceNo, CRM.numberOf(c), c.customer, goods({ items: CRM.itemsOf(c, p) }), p.note].join(' '));
    return words.every((w) => hay.includes(w));
  };
  const allOpen = allPurchases().filter((x) => awaitsInvoice(x) && x.p.orderedOn);
  const allPast = enteredInvoices();
  const inTime = (on) => !q.obdobi || on.startsWith(q.obdobi);
  // Nejdřív bez dodavatele, ať je v jeho nabídce vidět, kolik u koho je.
  const openAny = allOpen.filter((x) => inTime(x.p.orderedOn) && fits(x)).sort((a, b) => a.p.orderedOn.localeCompare(b.p.orderedOn));
  const pastAny = allPast.filter((rs) => inTime(rs[0].p.invoiceOn) && (!q.fa || rs[0].p.invoiceNo === q.fa) && rs.some(fits));
  const open = openAny.filter(({ p }) => !sup || p.supplier === sup);
  const past = pastAny.filter((rs) => !sup || rs[0].p.supplier === sup);
  // Bez vybraného stavu se ukáže, na co se čeká. Když hledání odpovídají jen zadané, rovnou ty.
  const state = q.fa ? 'zadane' : ['ceka', 'zadane'].includes(q.stav) ? q.stav : words.length && !open.length && past.length ? 'zadane' : 'ceka';
  const waits = state === 'ceka';
  const [shown, pager] = paged(waits ? open : past, 'faktury', q);
  const tab = (k, label, n) => h`<a href="${href('faktury', { ...q, stav: k, fa: '', str: '' })}" ${state === k ? raw('aria-current="true"') : ''}>${label} <small>${n}</small></a>`;
  const bySup = (id) => (waits ? openAny.filter(({ p }) => p.supplier === id) : pastAny.filter((rs) => rs[0].p.supplier === id)).length;
  const known = new Set([...allOpen.map(({ p }) => p.supplier), ...allPast.map((rs) => rs[0].p.supplier), sup]);
  const jobs = (rs) => h`${rs.slice(0, 4).map(({ c }) => h`<a href="#/z/${c.id}">${mark(`${CRM.numberOf(c)} ${c.customer}`, words)}</a>`)}${rs.length > 4 ? h`<details><summary>a další ${rs.length - 4}</summary>${rs.slice(4).map(({ c }) => h`<a href="#/z/${c.id}">${mark(`${CRM.numberOf(c)} ${c.customer}`, words)}</a>`)}</details>` : ''}`;
  const filtered = sup || q.q || q.fa || q.obdobi;
  const empty = h`<p class="empty">${filtered ? 'Tomuto výběru nic neodpovídá.' : waits ? 'Všechny faktury za objednané zboží už přišly.' : 'Zatím není zadaná žádná faktura.'}</p>`;
  return ['faktury', h`<div class="head"><h1>Faktury dodavatelů</h1><button class="btn primary" data-supplierinvoice="${sup || ''}">${icon('plus')}Zadat fakturu</button></div>
    <nav class="tabs" aria-label="Stav faktur">${tab('ceka', 'Čeká se na fakturu', open.length)}${tab('zadane', 'Zadané', past.length)}</nav>
    <form class="filters" data-do="filtr" data-path="faktury" data-auto><input type="hidden" name="stav" value="${q.stav}">${pageSearch(q.q, 've fakturách')}
      <select name="dod" aria-label="Dodavatel" class="${sup ? 'set' : ''}"><option value="">Všichni dodavatelé</option>${options(S.suppliers.filter((x) => known.has(x.id)).sort(byName).map((x) => [x.id, `${x.name} (${bySup(x.id)})`]), sup)}</select>
      <select name="obdobi" aria-label="Období" title="${waits ? 'Podle data objednání' : 'Podle data faktury'}" class="${q.obdobi ? 'set' : ''}"><option value="">Celé období</option>${periodOptions([...allOpen.map(({ p }) => p.orderedOn), ...allPast.map((rs) => rs[0].p.invoiceOn)].filter(Boolean), q.obdobi)}</select>
      ${filtered ? h`<a class="link" href="${href('faktury', { stav: q.stav })}">Zrušit filtry</a>` : ''}</form>
    ${!shown.length ? empty : waits ? h`<div class="table bills waiting"><div class="tr th"><span>Dodavatel</span><span>Zakázka</span><span>Objednáno</span><span></span></div>
      ${shown.map(({ c, p }) => h`<div class="tr"><span class="b1"><b>${mark(supplierName(p.supplier), words)}</b></span><div class="b2"><a href="#/z/${c.id}">${mark(`${CRM.numberOf(c)} ${c.customer}`, words)}</a><small>${mark(goods({ items: CRM.itemsOf(c, p) }), words)}</small></div><span class="b3">${d(p.orderedOn)} <small>${daysSince(p.orderedOn)}</small></span><span class="b4"><button class="btn small" data-supplierinvoice="${p.supplier}" data-pick="${p.id}">Zadat fakturu</button></span></div>`)}</div>`
    : h`<div class="table bills"><div class="tr th"><span>Číslo faktury</span><span>Zakázky</span><span>Dodavatel</span><span>Datum</span><span></span></div>
      ${shown.map((rs) => h`<div class="tr"><span class="b1">${rs[0].p.invoiceNo ? h`<b>${mark(rs[0].p.invoiceNo, words)}</b>` : h`<span class="none">bez čísla</span>`}</span><div class="b2">${jobs(rs)}</div><span class="b3">${mark(supplierName(rs[0].p.supplier), words)}</span><span class="b5">${d(rs[0].p.invoiceOn)}</span><span class="b4"><button class="edit" data-invoiceedit="${rs.map(({ p }) => p.id).join()}" aria-label="Upravit fakturu" title="Upravit nebo zrušit">${icon('upravit')}</button></span></div>`)}</div>`}
    ${pager}`];
}

/* ---------- Reklamace ---------- */

/** Reklamovat jde u každé zakázky, i když někdo zapomněl odškrtnout, že zboží dorazilo. */
const canComplain = (c) => c.section !== 'poptavka' && !c.cancelled;
/** Objednávka, u které zboží podle CRM ještě nedorazilo. */
const notHere = (c, p) => !p.arrivedOn && !p.stornoOn && !c.steps.montaz;
const daysSince = (on) => { const n = Math.max(0, Math.round((Date.parse(today()) - Date.parse(on)) / 864e5)); return n === 0 ? 'od dneška' : n === 1 ? '1 den' : `${n} ${n < 5 ? 'dny' : 'dní'}`; };
/** Vlastní název reklamace, bez něj výrobek. */
const claimTitle = (x) => x.title || x.name;
const claimHref = (r) => `#/r/${r.c.id}-${r.x.id}`;
const daysWord = (n) => `${n} ${n === 1 ? 'den' : n > 1 && n < 5 ? 'dny' : 'dní'}`;
/** Kolik zbývá do lhůty na vyřízení. Prázdné, když se nehlídá nebo je reklamace vyřešená. */
function leftTag({ path: { left } }) {
  if (left === null) return '';
  return h`<span class="left ${left < 0 ? 'bad' : left <= S.settings.watch.lhuta ? 'soon' : ''}">${left < 0 ? `${daysWord(-left)} po lhůtě` : left === 0 ? 'lhůta končí dnes' : `zbývá ${daysWord(left)}`}</span>`;
}
/** Co reklamaci posune dál: první je hlavní tlačítko. Stejné v seznamu, v zakázce i v detailu. */
function claimActs({ c, x, path }) {
  const row = h`data-row="${c.id}" data-id="${x.id}"`;
  const btn = (attrs, label, pic = '') => h`<button class="btn" ${attrs}>${pic ? icon(pic) : ''}${label}</button>`;
  const to = (state, label, pic) => btn(h`data-do="stavreklamace" ${row} data-to="${state}"`, label, pic);
  const v = path.v;
  const visit = path.steps.find((s) => s[3] === 'zakaznik')?.[0].split(' ')[0].toLowerCase() ?? '';
  return {
    odeslat: () => [btn(h`data-claimmail="${x.id}" data-row="${c.id}"`, 'Napsat dodavateli', 'mail'), to('odeslano', 'Odesláno bez e-mailu'), btn(c.claim ? h`data-do="cestareklamace" ${row}` : h`data-visit-ask="sami" ${row}`, 'Opravíme sami')],
    vyjadreni: () => [btn(h`data-verdict="${x.id}" data-row="${c.id}"`, 'Uznáno', 'check'), to('zamitnuto', 'Zamítnuto')],
    kus: () => [to('vyreseno', CRM.REMEDY[x.how][1], 'check')],
    uzavrit: () => [to('vyreseno', path.steps.some((s) => s[3] === 'zakaznik') ? 'Vyřešíme se zákazníkem sami' : 'Uzavřít reklamaci', 'check')],
    oprava: () => [to('vyreseno', 'Opraveno', 'check'), btn(h`data-route="${x.id}" data-row="${c.id}"`, 'Reklamovat u dodavatele')],
    vymena: () => [btn(h`data-do="vymena" ${row}`, `Naplánovat ${visit === 'oprava' ? 'opravu' : 'výměnu'}`, 'kalendar'), btn(h`data-do="bezvymeny" ${row}`, 'Není potřeba'), ...(x.own ? [btn(h`data-route="${x.id}" data-row="${c.id}"`, 'Reklamovat u dodavatele')] : [])],
    termin: () => [btn(h`data-plan="${v.id}"`, 'Naplánovat termín', 'kalendar'), btn(h`data-solve="${v.id}"`, 'Už je hotovo'), ...(x.own ? [btn(h`data-part="${v.id}"`, 'Čeká na díl'), btn(h`data-route="${x.id}" data-row="${c.id}"`, 'Reklamovat u dodavatele')] : [])],
    objednat: () => [btn(h`data-orders="${v.id}"`, 'Objednat díl', 'mail')],
    dil: () => [btn(h`data-delivery="${v.id}"`, 'Díl dorazil', 'check')],
    hotovo: () => [btn(h`data-solve="${v.id}"`, 'Hotovo u zákazníka', 'check'), btn(h`data-plan="${v.id}"`, 'Změnit termín')],
  }[path.offer ? 'vymena' : path.act]?.().slice(0, path.offer ? 1 : undefined) ?? [];
}
const asMain = (b) => raw(b.s.replace('class="btn"', 'class="btn primary"'));
const asSmall = (b) => raw(b.s.replace('class="btn', 'class="btn small').replace(/<svg.*?<\/svg>/, ''));
/** Co stojí pod krokem Výměna, dokud není hotový. */
const mountNote = ({ path }, k) => (k !== 'zakaznik' ? '' : path.offer ? 'nezapsáno' : path.v?.plannedOn ? d(path.v.plannedOn) : path.unsure ? 'podle potřeby' : '');
/** Osa reklamace, všude stejná jako osa zakázky. Klepnutí na aktuální krok udělá totéž co hlavní tlačítko, u ostatních řekne, proč to teď nejde. */
function claimAxis(r) {
  const { c, x, path } = r;
  const [first] = claimActs(r);
  return h`<ol class="flow claimflow">${path.steps.map(([label, on, tone, k]) => {
    const now = tone === 'next';
    const attrs = (now || (path.offer && k === 'zakaznik')) && first ? raw(first.s.match(/^<button class="btn" (.*?)>/s)[1]) : h`data-do="krokreklamace" data-row="${c.id}" data-id="${x.id}" data-label="${label}" data-on="${on ? d(on) : ''}" data-wait="${path.over ? '' : path.wait}"`;
    return axisStep(k, now ? 'now' : tone === 'bad' ? 'on refused' : tone, label.replace(/ u zákazníka| dorazila?| přišel/, ''), on ? d(on) : now && path.who !== 'plan' ? 'Teď' : mountNote(r, k), attrs, label);
  })}</ol>`;
}
/** Reklamace v kartě zakázky a zákazníka: co, osa s daty a nejbližší krok. Zbytek je v jejím detailu. */
function claimLine(r, linked = false) {
  const { c, x, o, path } = r;
  const shots = c.photos.filter((p) => p.complaint === x.id);
  const acts = claimActs(r);
  return h`<div class="complaint"><div class="cp-main"><b><a href="${claimHref(r)}">${claimTitle(x)}</a></b>${x.title ? h`<small>${x.name}</small>` : ''}${linked ? h` <a class="cp-job" href="#/z/${o.id}">Zakázka ${CRM.numberOf(o)}</a>` : ''}<p class="text">${x.text}</p>
      <small>${[x.source === 'zakaznik' ? 'Reklamuje zákazník' : '', x.own ? 'opravíme sami' : supplierName(x.supplier), x.vendorNo && `č. ${x.vendorNo}`, x.dueOn && !x.solvedOn && `slíbeno ${d(x.dueOn)}`].filter(Boolean).join(', ')}</small>
      ${shots.length ? h`<div class="photos" data-case="${c.id}">${shots.map(photoThumb)}</div>` : ''}</div>
    <div class="cp-path">${path.over ? '' : h`<p class="cp-wait ${path.late ? 'late' : ''}"><b>${path.wait}</b> ${path.since ? daysSince(path.since) : ''} ${leftTag(r)}</p>`}
      ${claimAxis(r)}</div>
    <div class="cp-acts">${acts.map((a, i) => asSmall(i || path.offer ? a : asMain(a)))}<a class="link" href="${claimHref(r)}">Otevřít</a></div></div>`;
}
/** Vadný výrobek. purchase předvybere dodavatele, u kterého člověk klikl. Po montáži se ptá i na to, kdo reklamuje. */
function openComplaint(id, purchase = 0, pick = 0) {
  const c = CRM.find(S, id);
  const p = c.purchases.find((x) => x.id === purchase);
  const items = p ? CRM.itemsOf(c, p) : c.items;
  // Dodavatele známe z objednávky. Ptáme se jen u zboží, které žádného nemá.
  const groups = new Map();
  for (const i of items) { const sup = CRM.sourceOf(S, c, i).supplier; groups.set(sup, [...(groups.get(sup) ?? []), i]); }
  const only = items.length === 1;
  const late = (p ? [p] : c.purchases).filter((x) => notHere(c, x) && (p || CRM.itemsOf(c, x).length)); // v CRM ještě nedorazilo
  const mounted = Boolean(c.steps.montaz) && c.section !== 'servis';
  const row = (i) => {
    const on = only || i.id === pick;
    const open = CRM.allComplaints(S).some((r) => !r.path.over && ((r.c === c && r.x.item === i.id) || (r.o === c && r.c.items.find((y) => y.id === r.x.item)?.from === i.id)));
    return h`<div class="claim" data-item="${i.id}"><label class="check"><input type="checkbox" name="item" value="${i.id}" data-claim ${on ? 'checked' : ''}><span>${[i.name || CATEGORIES[i.category], i.place, i.width || i.height ? `${num(i.width)} × ${num(i.height)}` : ''].filter(Boolean).join(', ')}${open ? h` <small>už se reklamuje</small>` : ''}</span></label>
      <div class="claimbody">${field('Název reklamace (nepovinný)', `title${i.id}`, '', 'maxlength="120"')}<label class="f"><span>Popis závady</span><textarea name="text${i.id}" rows="2" required maxlength="2000" ${on ? '' : 'disabled'}></textarea></label>
      <label class="f"><span>Fotky závady (nepovinné)</span><input type="file" accept="image/*" multiple></label></div></div>`;
  };
  const choice = (name, legend, list) => h`<fieldset class="pick"><legend>${legend}</legend><div class="cats">${list.map(([k, l], i) => h`<label><input type="radio" name="${name}" value="${k}" ${i ? '' : 'checked'}><span>${l}</span></label>`)}</div></fieldset>`;
  popup(h`<dialog id="okno"><form class="newclaim" data-do="reklamovat" data-row="${id}" data-supplier-id="${p?.supplier ?? ''}"><h2>Nová reklamace</h2>
    ${mounted ? choice('source', 'Kdo reklamuje', [['zakaznik', 'Zákazník'], ['my', 'Zjistili jsme to sami']]) : ''}
    ${items.length ? h`${only ? '' : h`<p class="hint">Zaškrtněte, co je vadné. Můžete vybrat víc položek.</p>`}${[...groups].map(([sup, list]) => h`<fieldset class="claims">${groups.size > 1 ? h`<legend>${sup ? supplierName(sup) : 'Bez dodavatele'}</legend>` : ''}${list.map(row)}${sup ? '' : h`<div class="byvendor">${supplierField(0)}</div>`}</fieldset>`)}`
    : h`<div class="claim">${field('Co je vadné', 'name', '', 'required maxlength="200"')}${p ? '' : h`<div class="byvendor">${supplierField(0)}</div>`}
      ${field('Název reklamace (nepovinný)', 'title0', '', 'maxlength="120"')}<label class="f"><span>Popis závady</span><textarea name="text0" rows="3" required maxlength="2000"></textarea></label><label class="f"><span>Fotky závady (nepovinné)</span><input type="file" accept="image/*" multiple></label></div>`}
    ${choice('route', 'Kdo závadu vyřeší', [['dodavatel', 'Dodavatel'], ['sami', 'Opravíme sami']])}
    <div class="byus askown">${visitField(c)}</div>
    ${mounted ? h`<div class="bycustomer">${field('Zákazník reklamoval', 'receivedOn', today(), `type="date" required max="${today()}"`)}
      <label class="tickbox"><input type="checkbox" name="consumer" ${CRM.firm(c) ? '' : 'checked'}> Hlídat 30 dnů na vyřízení (platí ze zákona, když je zákazník spotřebitel)</label>
      <label class="tickbox"><input type="checkbox" name="free" checked> Zákazník nic neplatí</label></div>` : ''}
    ${late.map((x) => h`<label class="tickbox" data-late="${CRM.itemsOf(c, x).map((i) => i.id).join()}" ${p || only || !items.length ? '' : 'hidden'}><input type="checkbox" name="arrived" value="${x.id}" checked> Označit, že zboží od ${supplierName(x.supplier)} dorazilo</label>`)}
    <div class="actions"><button class="btn primary byvendor">Uložit a napsat dodavateli</button><button class="btn byvendor" name="sent" value="1">Uložit, dodavatel už to ví</button><button class="btn primary byus">Uložit</button>${closeBtn}</div></form></dialog>`, 'okno');
}
/** Nabídku „zboží dorazilo“ ukáže jen u dodavatelů, jejichž výrobky jsou zaškrtnuté. */
function lateGoods(form) {
  const picked = new FormData(form).getAll('item');
  form.querySelectorAll('[data-late]').forEach((l) => { l.hidden = !l.dataset.late.split(',').some((id) => picked.includes(id)); });
}
/** Jeden e-mail za všechno, co se u dodavatele ještě neodeslalo. next = reklamace u dalších dodavatelů, které přijdou na řadu potom. */
function openClaimMail(id, complaint, next = []) {
  const c = CRM.find(S, id);
  const x = c.complaints.find((y) => y.id === complaint);
  const all = CRM.unsentWith(c, x);
  const m = CRM.mail(S, c, 'reklamace', null, all);
  const later = [...new Set(next.map((n) => supplierName(c.complaints.find((y) => y.id === n).supplier)))].join(', ');
  popup(h`<dialog id="posta" class="wide"><form data-do="posta" data-row="${id}" data-complaint="${all.map((y) => y.id).join()}" data-next="${next.join()}"><h2>Reklamace: ${supplierName(x.supplier)}${all.length > 1 ? `, položek: ${all.length}` : ''}</h2>
    ${field('Komu', 'to', S.suppliers.find((y) => y.id === x.supplier)?.email, 'type="email" required maxlength="200" placeholder="e-mail dodavatele, uloží se pro příště"')}${field('Předmět', 'subject', m.subject, 'required maxlength="200"')}
    <label class="f"><span>Text, můžete ho upravit</span><textarea name="body" rows="14">${raw('\n')}${m.body}</textarea></label>
    <p class="warnbox">Odeslat je zatím jen na zkoušku, e-mail neodejde. Opravdu ho pošlete přes Otevřít v poště.</p>
    <p class="hint">Reklamace se potom označí jako odeslaná, dá se to vrátit.${c.photos.some((y) => all.some((z) => z.id === y.complaint)) ? ' Fotky k e-mailu přiložte ručně.' : ''}${later ? ` Potom se otevře další e-mail: ${later}.` : ''}</p>
    <div class="actions">${sendButtons('Reklamováno bez e-mailu')}</div></form></dialog>`, 'posta');
}
function openVerdict(id, complaint) {
  const c = CRM.find(S, id);
  const x = c.complaints.find((y) => y.id === complaint);
  popup(h`<dialog id="okno"><form class="verdict" data-do="stavreklamace" data-row="${id}" data-id="${complaint}" data-to="uznano"><h2>Reklamace uznána</h2><p>${supplierName(x.supplier)}: ${x.name}</p>
    <fieldset class="pick"><legend>Jak to dodavatel vyřeší</legend><div class="cats">${map(CRM.REMEDY, (k, [l]) => h`<label><input type="radio" name="how" value="${k}" ${k === 'kus' ? 'checked' : ''}><span>${l}</span></label>`)}</div></fieldset>
    ${visitField(c, x)}
    <div class="grid2">${field('Slíbeno do (nepovinné)', 'dueOn', '', 'type="date"')}${field('Číslo reklamace u dodavatele', 'vendorNo', x.vendorNo, 'maxlength="100" placeholder="nepovinné"')}</div><div class="actions"><button class="btn primary">Uložit</button>${closeBtn}</div></form></dialog>`, 'okno');
}
/** Otázka, na kterou CRM odpověď nezná: jestli se kvůli reklamaci pojede k zákazníkovi. */
const visitField = (c, x = null) => h`<fieldset class="pick askvisit"><legend>Bude potřeba montáž u zákazníka?</legend><div class="cats">${[['ano', 'Ano'], ['ne', 'Ne']].map(([k, l]) => h`<label><input type="radio" name="visit" value="${k}" ${CRM.guessVisit(c, x) === k ? 'checked' : ''}><span>${l}</span></label>`)}</div>
  <p class="hint">${c.steps.montaz || c.claim ? 'Když ano, naplánuje se výměna nebo oprava jako termín v kalendáři.' : 'Zakázka ještě není namontovaná, kus se může namontovat rovnou s ní. Když ano, naplánuje se zvláštní termín.'}</p></fieldset>`;
/** Samostatná otázka: po dodání kusu, nebo když závadu opravíte sami. */
function openVisit(id, complaint, then) {
  const c = CRM.find(S, id);
  const x = c.complaints.find((y) => y.id === complaint);
  popup(h`<dialog id="okno"><form data-do="${then === 'sami' ? 'cestareklamace' : 'stavreklamace'}" data-row="${id}" data-id="${complaint}" ${then === 'sami' ? raw('data-own="1"') : raw('data-to="vyreseno"')}><h2>${then === 'sami' ? 'Opravíme sami' : CRM.REMEDY[x.how || 'kus'][1]}</h2><p>${claimTitle(x)}: ${x.text}</p>
    ${visitField(c, x)}<div class="actions"><button class="btn primary">Uložit</button>${closeBtn}</div></form></dialog>`, 'okno');
}
/** Úprava jedné části reklamace: závada, dodavatel, nebo lhůta. */
function openClaimEdit(id, complaint, part) {
  const c = CRM.find(S, id);
  const x = c.complaints.find((y) => y.id === complaint);
  const body = {
    nazev: () => ['Název reklamace', h`${field('Název', 'title', x.title, `maxlength="120" placeholder="${x.name}"`)}<p class="hint">Když název necháte prázdný, ukáže se výrobek. Dodavateli se vlastní název neposílá.</p>`],
    zavada: () => ['Popis závady', h`${field('Co je vadné', 'name', x.name, 'required maxlength="200"')}<label class="f"><span>Popis závady</span><textarea name="text" rows="4" required maxlength="2000">${raw('\n')}${x.text}</textarea></label>`],
    dodavatel: () => ['Dodavatel', h`${x.sentOn ? h`<p>${supplierName(x.supplier)}</p>` : supplierField(x.supplier, { required: true })}
      <div class="grid2">${field('Číslo reklamace u dodavatele', 'vendorNo', x.vendorNo, 'maxlength="100"')}${field('Číslo faktury', 'invoice', x.invoice, 'maxlength="100"')}</div>${x.verdict === 'uznano' && !x.solvedOn ? field('Slíbeno do', 'dueOn', x.dueOn, 'type="date"') : ''}`],
    montaz: () => ['Montáž u zákazníka', visitField(c, x)],
    lhuta: () => ['Lhůta na vyřízení', h`${field('Zákazník reklamoval', 'receivedOn', x.receivedOn, `type="date" required max="${today()}" data-claimday`)}
      <label class="tickbox"><input type="checkbox" name="consumer" data-claimlimit ${x.deadline ? 'checked' : ''}> Hlídat lhůtu, zákazník je spotřebitel</label>
      <div class="limit">${field('Vyřídit do', 'deadline', x.deadline || CRM.addDays(x.receivedOn || today(), CRM.LEGAL_DAYS), 'type="date"')}</div>
      <p class="hint">Reklamace spotřebitele musí být ze zákona vyřízená i s opravou do 30 dnů od uplatnění a zákazník o tom musí vědět. Když se s ním dohodnete na delší lhůtě, zapište sem její datum. U firem tahle lhůta neplatí.</p>`],
  }[part]();
  popup(h`<dialog id="okno"><form data-do="upravitreklamaci" data-row="${id}" data-id="${complaint}" data-piece="${part}"><h2>${body[0]}</h2>${body[1]}<div class="actions"><button class="btn primary">Uložit</button>${closeBtn}</div></form></dialog>`, 'okno');
}
/** Závada, kterou jsme chtěli opravit sami, se nakonec reklamuje u dodavatele. */
function openRoute(id, complaint) {
  const c = CRM.find(S, id);
  const x = c.complaints.find((y) => y.id === complaint);
  popup(h`<dialog id="okno"><form data-do="cestareklamace" data-row="${id}" data-id="${complaint}"><h2>Reklamovat u dodavatele</h2><p>${x.name}: ${x.text}</p>
    ${supplierField(x.supplier || CRM.sourceOf(S, c, c.items.find((i) => i.id === x.item)).supplier, { required: true })}<div class="actions"><button class="btn primary">Uložit</button>${closeBtn}</div></form></dialog>`, 'okno');
}

/* Stavy reklamací ve filtru: [název, test]. */
const CLAIM_STATES = {
  otevrene: ['Otevřené', (r) => !r.path.over], lhuta: ['Blízko lhůty nebo po ní', (r) => r.path.left !== null && r.path.left <= S.settings.watch.lhuta], pozde: ['Čeká moc dlouho', (r) => !r.path.over && r.path.late],
  odeslat: ['Neodeslané dodavateli'], vyjadreni: ['Čeká na vyjádření'], kus: ['Uznané, čeká na kus nebo dobropis'], uzavrit: ['Zamítnuté dodavatelem'], oprava: ['Opravíme sami bez návštěvy'],
  navsteva: ['Naplánovat u zákazníka', (r) => ['termin', 'vymena'].includes(r.path.act)], dil: ['Čeká na díl', (r) => ['dil', 'objednat'].includes(r.path.act)], hotovo: ['Domluvený termín'],
  vyresene: ['Vyřešené', (r) => r.path.over],
};
const CLAIM_SOURCES = { zakaznik: 'Od zákazníka', my: 'Zjištěné u nás' };
const inClaimState = (r, k) => (CLAIM_STATES[k][1] ? CLAIM_STATES[k][1](r) : r.path.act === k);
/** Kterých záznamů se reklamace týká: zakázky, servisu, ve kterém leží, a návštěvy s výměnou. */
const claimsOf = (c) => CRM.allComplaints(S).filter((r) => r.o === c || r.c === c || r.path.v === c);
/** Nejdřív, co je pozdě, potom podle lhůty a podle toho, jak dlouho se čeká. Vyřešené: poslední nahoře. */
const byUrgency = (a, b) => a.path.over - b.path.over || (a.path.over ? (b.path.since || '').localeCompare(a.path.since || '') : b.path.late - a.path.late || (a.path.left ?? 99) - (b.path.left ?? 99) || (a.path.since || '').localeCompare(b.path.since || ''));
/** Reklamace zákazníka v jeho kartě: řádek se stavem, po rozbalení osa a tlačítka. */
function customerClaims(claims) {
  return h`<section class="card hc myclaims ${claims.some((r) => !r.path.over) ? 'hot' : ''}" id="reklamacezakaznika">${headed('reklamace', 'Reklamace')}${claims.map((r) => {
    const key = `karta-${r.c.id}-${r.x.id}`;
    return h`<details data-fold="${key}" ${folds.get(key) ? 'open' : ''}><summary><span class="mc-what"><b>${claimTitle(r.x)}</b><small>${r.x.title ? `${r.x.name}, ` : ''}${r.x.own ? 'Opravíme sami' : supplierName(r.x.supplier)}, zakázka ${CRM.numberOf(r.o)}${r.path.since ? `, ${d(r.path.since)}` : ''}</small></span>
      <span class="pill ${r.path.over ? 'done' : r.path.late ? 'warn' : 'part'}">${r.path.wait}</span></summary>${claimLine(r, true)}</details>`;
  })}</section>`;
}
/** Seznam reklamací a vše kolem něj. Stejný je na celé stránce i vedle otevřené reklamace. */
function claimParts(q) {
  const words = CRM.wordsOf(q.q);
  const state = CLAIM_STATES[q.stav] ? q.stav : 'otevrene';
  const every = CRM.allComplaints(S);
  const suppliers = ({ c, x }) => (x.own ? [] : [x.supplier]);
  const says = ({ c, x, o }) => {
    const hay = CRM.fold([CRM.numberOf(o), CRM.numberOf(c), c.customer, c.phone, c.phone.replace(/\s/g, ''), c.address, x.title, x.name, x.text, x.own ? '' : supplierName(x.supplier), x.invoice, x.vendorNo, ...x.talks.map((t) => `${t.with} ${t.text}`)].join(' '));
    return words.every((w) => hay.includes(w));
  };
  const fit = (r, f) => (!CRM.TURNS[f.na] || r.path.who === f.na) && inClaimState(r, f.stav) && (!f.dod || suppliers(r).includes(Number(f.dod))) && (!CLAIM_SOURCES[f.typ] || (r.x.source === 'zakaznik') === (f.typ === 'zakaznik')) && says(r);
  const now = { ...q, stav: state };
  const count = (extra) => every.filter((r) => fit(r, { ...now, ...extra })).length;
  const found = every.filter((r) => fit(r, now)).sort(byUrgency);
  const [shown, pager] = paged(found, 'reklamace', q);
  const tab = (na, label) => h`<a href="${href('reklamace', { ...q, na, str: '' })}" ${(CRM.TURNS[q.na] ? q.na : '') === na ? raw('aria-current="true"') : ''}>${na ? h`<i class="${na}"></i>` : ''}${label} <small>${count({ na })}</small></a>`;
  const pick = (name, label, all, list, value, set = value) => h`<label class="f"><span>${label}</span><select name="${name}" class="${set ? 'set' : ''}">${all ? h`<option value="">${all}</option>` : ''}${options(list, value)}</select></label>`;
  const used = new Set(every.flatMap(suppliers));
  const active = [state !== 'otevrene' && [CLAIM_STATES[state][0], 'stav'], CLAIM_SOURCES[q.typ] && [CLAIM_SOURCES[q.typ], 'typ'], q.dod && [supplierName(Number(q.dod)), 'dod']].filter(Boolean);
  const solved = state === 'vyresene' || !words.length ? 0 : count({ stav: 'vyresene', na: '' });
  return {
    found, shown, pager, words, solved,
    top: h`<div class="lhead"><h1>Reklamace <small>${found.length}</small></h1>
      <form class="filters lfil" data-do="filtr" data-path="reklamace" data-auto><input type="hidden" name="na" value="${q.na}"><input type="search" name="q" value="${q.q}" placeholder="Hledat v reklamacích" aria-label="Hledat v reklamacích">
        <details class="fpanel"><summary class="btn small">${icon('filtr')}Filtry${active.length ? h` <b>${active.length}</b>` : ''}</summary><div>
          ${pick('stav', 'Stav', '', map(CLAIM_STATES, (k, v) => [k, `${v[0]} (${count({ stav: k })})`]), state, state !== 'otevrene')}
          ${pick('typ', 'Kdo reklamuje', 'Všechny', Object.entries(CLAIM_SOURCES), q.typ)}
          ${pick('dod', 'Dodavatel', 'Všichni dodavatelé', S.suppliers.filter((x) => used.has(x.id)).sort(byName).map((x) => [x.id, x.name]), q.dod)}</div></details></form></div>
    ${state === 'vyresene' ? '' : h`<nav class="whotabs" aria-label="Na koho se čeká">${tab('', 'Všechny')}${map(CRM.TURNS, (k, l) => (k === 'zakaznik' ? '' : tab(k, l)))}</nav>`}
    ${active.length ? h`<div class="onfil">${active.map(([label, key]) => h`<a href="${href('reklamace', { ...q, [key]: '', str: '' })}" title="Zrušit filtr">${label}<span aria-hidden="true">×</span></a>`)}<a class="link" href="#/reklamace">Zrušit vše</a></div>` : ''}`,
    empty: h`<p class="empty">${active.length || q.na || words.length ? 'Tomuto výběru nic neodpovídá.' : 'Žádná otevřená reklamace. Založíte ji v zakázce tlačítkem Reklamovat.'}</p>`,
    aside: solved ? h`<p class="other">Hledání odpovídá i něco vyřešeného: <a href="${href('reklamace', { ...q, na: '', stav: 'vyresene', str: '' })}">zobrazit vyřešené (${solved})</a></p>` : '',
  };
}
const SHORT_ACT = { oprava: 'Opraveno', odeslat: 'Napsat dodavateli', vyjadreni: 'Zapsat vyjádření', kus: 'Potvrdit dodání', uzavrit: 'Rozhodnout', vymena: 'Naplánovat', termin: 'Naplánovat', objednat: 'Objednat díl', dil: 'Potvrdit dodání' };
function claimList(rows, words, head, selected = 0) {
  const row = (r) => {
    const { c, x, o, path } = r;
    const [first] = path.act === 'hotovo' && path.who === 'plan' ? [] : claimActs(r);
    // Uznání a odmítnutí má víc možností, na ty je místo až v detailu.
    const go = !first || path.offer ? '' : path.act === 'uzavrit' || path.act === 'vyjadreni' ? h`<a class="btn small" href="${claimHref(r)}">${SHORT_ACT[path.act]}</a>` : raw(asSmall(first).s.replace(/>[^<]*<\/button>$/, `>${SHORT_ACT[path.act] ?? (path.steps.some((s) => /^Oprava/.test(s[0])) ? 'Potvrdit opravu' : 'Potvrdit výměnu')}</button>`));
    return h`<div class="tr ${x.id === selected ? 'sel' : ''}"><span class="c0">${mark(CRM.numberOf(o), words)}</span><span class="c1"><a class="open" href="${claimHref(r)}" ${x.id === selected ? raw('aria-current="true"') : ''}>${mark(c.customer, words)}</a>${leftTag(r)}</span><span class="c2">${mark(town(c), words)}</span>
      <span class="c3" title="${claimTitle(x)}: ${x.title ? `${x.name}, ` : ''}${x.text}">${icon(c.items.find((i) => i.id === x.item)?.category ?? c.category)}<span>${x.title ? h`<b>${mark(x.title, words)}</b><small>, ${mark(x.name, words)}</small>` : mark(x.name, words)}<small>, ${mark(x.text, words)}</small></span></span><span class="c4">${x.own ? 'opravíme sami' : mark(supplierName(x.supplier), words)}</span>
      <span class="c6">${path.over ? h`<span class="pill done">${path.wait}</span><small>${d(path.since)}</small>` : h`<span class="wh ${path.who} ${path.late ? 'late' : ''}">${path.wait}</span>${path.since && path.who !== 'plan' ? h`<small>${daysSince(path.since)}</small>` : ''}`}</span><span class="c8">${go}</span></div>`;
  };
  return h`<div class="table jobs claims">${head ? h`<div class="tr th">${['Zakázka', 'Zákazník', 'Obec', 'Závada', 'Dodavatel'].map((l, i) => h`<span class="c${i}">${l}</span>`)}<span class="c6">Stav</span><span class="c8">Vyřídit</span></div>` : ''}${rows.map(row)}</div>`;
}
function pageComplaints(q) {
  const x = claimParts(q);
  return ['reklamace', h`<div data-list>${x.top}</div>${x.shown.length ? claimList(x.shown, x.words, true) : x.empty}${x.aside}${x.pager}`];
}

/** Aktuální krok reklamace jednou větou. */
function claimText({ c, x, path }) {
  const box = (title, ...parts) => h`<b>${title}</b><p>${parts.filter(Boolean).join(' ').replace(/\.\.+/g, '.')}</p>`;
  const v = path.v;
  const who = supplierName(x.supplier);
  return ({
    odeslat: () => box(path.wait, `${who} o reklamaci zatím neví.`, path.steps.some((s) => s[3] === 'zakaznik') ? 'Když ji zvládnete bez dodavatele, zvolte Opravíme sami.' : ''),
    vyjadreni: () => box(path.wait, `${who}: odesláno ${d(x.sentOn)}, čeká se ${daysSince(x.sentOn)}.`, path.late ? 'Vyplatí se připomenout.' : ''),
    kus: () => box(path.wait, `${who}: uznáno ${d(x.decidedOn)}${x.dueOn ? `, slíbeno ${d(x.dueOn)}` : ''}.`),
    uzavrit: () => box(path.wait, `${who} reklamaci zamítl ${d(x.decidedOn)}.`),
    vymena: () => box(path.wait, x.own ? 'Závadu opravíte sami u zákazníka, bez dodavatele.' : `Od dodavatele dorazilo ${d(x.solvedOn)}, teď zbývá návštěva u zákazníka.`),
    termin: () => box(path.wait, x.solvedOn ? `U dodavatele vyřízeno ${d(x.solvedOn)}.` : '', c.phone && `Telefon ${c.phone}.`),
    oprava: () => box(path.wait, 'Závadu opravíte sami, bez dodavatele a bez cesty k zákazníkovi.'),
    objednat: () => box(path.wait, v.part?.note ? `Potřebujete: ${v.part.note}.` : ''),
    dil: () => box(path.wait, v.part?.note ? `Čeká se na: ${v.part.note}.` : ''),
    hotovo: () => box(path.wait, `${dayName(v.plannedOn)}${v.plannedTime ? ` v ${v.plannedTime}` : ''}.`, v.users.length ? `Jede ${people(v).map((u) => u.name).join(', ')}.` : 'Zatím bez montéra.', path.who === 'my' ? 'Termín už byl, potvrďte, jak dopadl.' : ''),
  })[path.act]?.() ?? '';
}
function pageClaim(r) {
  const { c, x, o, path } = r;
  const acts = claimActs(r);
  const back = CRM.lastClaimStep(S, c, x);
  const row = h`data-row="${c.id}" data-id="${x.id}"`;
  const edit = (part, label) => h`<button class="btn small" data-claimedit="${part}" ${row}>${icon('upravit')}${label}</button>`;
  const info = (label, value, empty = '–') => h`<div><dt>${label}</dt><dd>${value || h`<span class="none">${empty}</span>`}</dd></div>`;
  const it = c.items.find((i) => i.id === x.item);
  const shots = c.photos.filter((p) => p.complaint === x.id);
  const v = path.v;
  const key = { id: `r${x.id}` };
  const client = customerOf(c);
  // Než se začne řešit nový kus nebo oprava, u dobropisu a po hotové návštěvě není o čem rozhodovat.
  const decides = x.how !== 'dobropis' && x.verdict !== 'zamitnuto' && !(v?.steps.montaz && !c.noVisit) && !c.cancelled;
  const author = (t) => S.users.find((u) => u.id === t.user)?.name ?? '';
  return ['reklamace', h`<header class="casehead"><div class="ch-top"><div><p class="crumb"><a href="${listHref('reklamace')}">Reklamace</a> / zakázka <a href="#/z/${o.id}"><b>${CRM.numberOf(o)}</b></a></p>
      <h1>${c.customer}</h1><p class="meta">${path.over ? h`<span class="pill done">${path.wait}</span>` : turnTag(path.who)}<span class="cname">${icon(it?.category ?? c.category)}${x.title ? h`<b>${x.title}</b>` : x.name}<button class="edit" data-claimedit="nazev" ${row} aria-label="Pojmenovat reklamaci" title="Pojmenovat reklamaci">${icon('upravit')}</button>${x.title ? h`<small>${x.name}</small>` : ''}</span></p></div>
      ${x.source === 'zakaznik' ? h`<button class="sums ${path.left !== null && path.left < 0 ? 'late' : ''}" data-claimedit="lhuta" ${row} title="Změnit lhůtu"><span><small>Uplatněno</small><b>${d(x.receivedOn)}</b></span><span><small>Vyřídit do</small><b>${x.deadline ? d(x.deadline) : 'nehlídá se'}</b></span>${path.left !== null ? h`<span><small>${path.left < 0 ? 'Po lhůtě' : 'Zbývá'}</small><b class="${path.left < 0 ? 'bad' : path.left <= S.settings.watch.lhuta ? 'soon' : ''}">${daysWord(Math.abs(path.left))}</b></span>` : ''}</button>` : ''}
      <div class="actions">${back ? h`<button class="btn" data-do="zpetreklamace" ${row} title="Vrátit: ${back}">${icon('zpet')}Vrátit zpět</button>` : h`<button class="btn" data-do="zpetreklamace" ${row} data-confirm="Smazat tuto reklamaci?">${icon('kos')}Smazat</button>`}</div></div>
    ${claimAxis(r)}
    ${path.offer ? h`<section class="nowbox" aria-label="Výměna"><div><b>Výměna u zákazníka není zapsaná</b><p>Reklamace je uzavřená. Když výměna ještě neproběhla, můžete ji naplánovat.</p></div><div class="actions">${acts}</div></section>` : path.over ? '' : h`<section class="nowbox" aria-label="Aktuální krok"><div>${claimText(r)}</div><div class="actions">${acts.map((a, i) => (i ? a : asMain(a)))}</div></section>`}</header>
  <div class="detail"><aside>
    ${openCard(key, 'zakaznik', 'Zákazník', c.phone || c.address, h`<dl class="info">${info('Telefon', c.phone && h`<a href="${phoneLink(c)}">${c.phone}</a>`)}${info('Adresa', c.address && h`<a target="_blank" rel="noopener noreferrer" href="${mapLink(c)}">${c.address}</a>`)}${info('Zakázka', h`<a href="#/z/${o.id}">${CRM.numberOf(o)}</a>${o.steps.montaz ? `, montáž ${d(o.steps.montaz)}` : ''}`)}${v ? h`${info('Termín', v.plannedOn && `${dayName(v.plannedOn)}${v.plannedTime ? ` v ${v.plannedTime}` : ''}`, 'zatím není')}${v.users.length ? info('Montéři', people(v).map((u) => u.name).join(', ')) : ''}${info('Servis', h`<a href="#/z/${v.id}">${CRM.numberOf(v)}</a>`)}` : ''}${decides ? info('Montáž', h`${x.exchange === -1 || x.visit === 'ne' ? 'není potřeba' : x.visit || x.exchange > 0 ? 'je potřeba' : 'zatím nerozhodnuto'} <button class="link" data-claimedit="montaz" ${row}>Změnit</button>`) : ''}</dl>
      <div class="cardacts"><button class="btn small" data-mail="volny" data-row="${c.id}">${icon('mail')}E-mail</button><a class="btn small" data-card href="${customerHref(client.key)}">Karta zákazníka</a></div>`)}
    ${x.own ? '' : openCard(key, 'dodavatel', 'Dodavatel', supplierName(x.supplier), h`<dl class="info">${info('Dodavatel', supplierName(x.supplier))}${info('Číslo', x.vendorNo, 'zatím není')}${info('Faktura', x.invoice)}${x.how ? info('Řešení', CRM.REMEDY[x.how][0]) : ''}${x.dueOn && !x.solvedOn ? info('Slíbeno', d(x.dueOn)) : ''}</dl><div class="cardacts">${edit('dodavatel', 'Upravit')}</div>`)}
  </aside><div>
    ${openCard(key, 'zavada', 'Závada', x.text, h`<p class="fault"><b>${x.name}</b>${it && (it.width || it.height) ? h` <small>${num(it.width)} × ${num(it.height)} mm${it.place ? `, ${it.place}` : ''}</small>` : ''}</p><p class="text">${x.text}</p>
      <div class="photos" data-case="${c.id}">${shots.map(photoThumb)}<form class="addphoto" data-do="fotky" data-row="${c.id}" data-item="${x.item}" data-complaint="${x.id}" data-auto><label title="Přidat foto">${icon('foto')}<input type="file" accept="image/*" multiple aria-label="Přidat foto závady"></label></form></div>`, { acts: edit('zavada', 'Upravit') })}
    ${openCard(key, 'domluveno', 'Domluveno', x.talks.length ? `zápisů: ${x.talks.length}` : 'zatím nic', h`<form class="talk" data-do="domluveno" ${row}><input name="text" required maxlength="2000" aria-label="Na čem jste domluveni" placeholder="Na čem jste domluveni"><input name="person" maxlength="200" aria-label="S kým" placeholder="S kým"><button class="btn">Přidat</button></form>
      ${x.talks.length ? h`<ul class="events">${x.talks.map((t) => h`<li><p class="text">${t.with ? h`<b>${t.with}:</b> ` : ''}${t.text}</p><small>${[author(t), d(t.on)].filter(Boolean).join(', ')} <button class="link" data-do="domluvenopryc" ${row} data-talk="${t.id}" data-confirm="Smazat tento zápis?">Smazat</button></small></li>`)}</ul>` : h`<p class="empty">Zapište sem telefonáty a dohody s dodavatelem i se zákazníkem.</p>`}`)}
  </div></div>`];
}
/** Vedle reklamace je na širší obrazovce jejich seznam, stejně jako u zakázek. */
function withClaims(r, [nav, content]) {
  if (isInstaller()) return [nav, content];
  if (!beside.startsWith('#/reklamace')) beside = lastLists.get('reklamace') ?? '#/reklamace';
  const f = Object.fromEntries(new URLSearchParams(beside.split('?')[1] ?? ''));
  const same = (y) => y.x.id === r.x.id;
  const all = claimParts(f).found;
  const at = all.findIndex(same);
  if (at >= 0) {
    besideAt = at;
    if (!besidePage) f.str = Math.floor(at / pageSize()) + 1;
  }
  const tools = paneTools(all, at, claimHref);
  if (!split()) return [nav, h`${tools}${content}`];
  const x = claimParts(f);
  return [nav, h`<div data-list>${x.top}</div><div class="panes"><div class="pl" data-list>${x.shown.length ? claimList(x.shown, x.words, false, r.x.id) : x.empty}${x.aside}${x.pager}</div><div class="pr">${tools}${content}</div></div>`];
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

/* ---------- Zaměření ---------- */

const measured = (c) => c.items.filter((i) => !CRM.missing(S, i).length).length;
/** Údaje podle typu výrobku. Už vyplněné hodnoty zůstanou, i když se typ změní. */
function measureFields(formId, params) {
  const form = S.settings.forms.find((x) => x.id === Number(formId));
  if (!form) return h`<p class="empty">Vyberte typ výrobku a ukážou se údaje, které je potřeba zaměřit.</p>`;
  return CRM.parseFields(form.fields).map((x, i) => {
    const label = h`${x.label}${x.required ? h` <i class="req">*</i>` : ''}`;
    const v = params[x.label] ?? '';
    const hidden = h`<input type="hidden" name="label" value="${x.label}">`;
    if (!x.options.length) return h`<label class="f"><span>${label}</span>${hidden}<input name="v${i}" value="${v}" ${x.required ? 'required' : ''} maxlength="200" ${x.number ? raw('inputmode="numeric" pattern="[0-9 ]*" title="Zadejte celé číslo v milimetrech"') : ''}></label>`;
    return h`<fieldset class="pick opts"><legend>${label}</legend>${hidden}<div class="cats">${[...new Set([...x.options, ...(v ? [v] : [])])].map((o) => h`<label><input type="radio" name="v${i}" value="${o}" ${o === v ? 'checked' : ''} ${x.required ? 'required' : ''}><span>${o}</span></label>`)}</div></fieldset>`;
  });
}
function pageMeasure(c, itemId) {
  const it = c.items.find((x) => String(x.id) === itemId);
  const crumb = h`<p class="crumb"><a href="#/z/${c.id}">${CRM.numberOf(c)} ${c.customer}</a> / ${itemId ? h`<a href="#/zamerit/${c.id}">Zaměření</a>` : 'Zaměření'}</p>`;
  if (itemId) {
    if (itemId !== 'novy' && !it) return pageMissing();
    const forms = S.settings.forms;
    const guess = it && (it.form || forms.find((x) => CRM.fold(it.name).includes(CRM.fold(x.name).split(' ').at(-1)) && x.category === it.category)?.id);
    return [c.section, h`${crumb}<div class="head"><h1>${it ? it.name || CATEGORIES[it.category] : 'Nový výrobek'}</h1></div>
      <form class="card big measure" data-do="zamerit" data-row="${c.id}" data-item="${it?.id ?? ''}">
        <label class="f"><span>Typ výrobku <i class="req">*</i></span><select name="form" data-form required><option value="">Vyberte</option>${options(forms.map((x) => [x.id, x.name]), guess)}</select></label>
        <div class="grid3">${field('Šířka (mm) *', 'width', it?.width, 'inputmode="numeric" pattern="[0-9 ]*" title="Zadejte celé číslo v milimetrech" required')}${field('Výška (mm) *', 'height', it?.height, 'inputmode="numeric" pattern="[0-9 ]*" title="Zadejte celé číslo v milimetrech" required')}${field('Kusů', 'qty', it?.qty ?? 1, 'inputmode="numeric"')}</div>
        ${field('Umístění', 'place', it?.place, 'maxlength="300" placeholder="např. kuchyň, levé okno"')}
        <div class="mfields">${measureFields(guess, it?.params ?? {})}</div>
        <label class="f"><span>Poznámka</span><textarea name="note" rows="2" maxlength="2000">${it?.note}</textarea></label>
        <label class="f"><span>Fotky</span><input type="file" accept="image/*" multiple></label>${it ? photosPlain(c, it.id) : ''}
        <div class="actions sticky"><button class="btn primary">Uložit zaměření</button><button class="btn" name="part" value="1" formnovalidate>Uložit rozpracované</button></div></form>`];
  }
  const ok = measured(c);
  const kindStep = !c.steps.zamereno && c.section !== 'servis';
  return [c.section, h`${crumb}<div class="head"><h1>Zaměření <small>${ok} z ${c.items.length} hotovo</small></h1></div>
    <div class="measures">${c.items.map((x) => { const gaps = CRM.missing(S, x); return h`<a class="mrow ${gaps.length ? '' : 'ok'}" href="#/zamerit/${c.id}/${x.id}"><span class="dot">${gaps.length ? '' : icon('check')}</span><span><b>${x.qty > 1 ? `${x.qty}× ` : ''}${x.name || CATEGORIES[x.category]}</b><small>${x.place}</small><small class="${gaps.length ? 'gap' : ''}">${gaps.length ? `Chybí: ${gaps.join(', ')}` : `${num(x.width)} × ${num(x.height)} mm`}</small></span>${icon('sipka')}</a>`; })}
      <a class="btn" href="#/zamerit/${c.id}/novy">${icon('plus')}Přidat výrobek</a>
      ${kindStep && c.items.length ? h`<button class="btn primary" data-do="hotovo" data-row="${c.id}" data-step="zamereno" ${ok < c.items.length ? raw('data-confirm="U některých výrobků chybí povinné údaje. Opravdu označit jako zaměřeno?"') : ''}>${icon('check')}Zaměření je hotové</button>` : ''}</div>`];
}
const photosPlain = (c, item) => { const list = c.photos.filter((p) => p.item === item); return list.length ? h`<div class="photos" data-case="${c.id}">${list.map(photoThumb)}</div>` : ''; };

/* ---------- Tisk kalendáře ---------- */

function openPrint(day, kind, who) {
  const me = S.users.find((u) => u.id === S.me);
  const crew = S.users.filter((u) => u.active && (u.installer || String(u.id) === who));
  popup(h`<dialog id="okno"><form data-do="tisk"><h2>Vytisknout kalendář</h2>
    <fieldset class="pick"><legend>Co</legend><div class="cats">${[['den', 'Den'], ['tyden', 'Týden']].map(([k, l]) => h`<label><input type="radio" name="kind" value="${k}" ${k === kind ? 'checked' : ''}><span>${l}</span></label>`)}</div></fieldset>
    ${field('Den, u týdne kterýkoli z něj', 'day', day, 'type="date" required')}
    <label class="f"><span>Pro koho</span><select name="who">${options([['vsichni', 'Všichni montéři, každý zvlášť'], ['firma', 'Celá firma na jednom listu'], ...crew.map((u) => [u.id, u.name])], who || (me?.installer ? me.id : 'vsichni'))}</select></label>
    <p class="hint">Den vypíše u každé zakázky adresu, telefon, výrobky a poznámky. Týden je přehled na jedné stránce na šířku.</p>
    <div class="actions"><button class="btn primary">${icon('tisk')}Vytisknout</button>${closeBtn}</div></form></dialog>`, 'okno');
}
/** Na papíře vždy den v týdnu, ne „zítra“. */
const paperDay = (day) => { const t = `${new Date(`${day}T12:00`).toLocaleDateString('cs-CZ', { weekday: 'long' })} ${d(day)}`; return t[0].toUpperCase() + t.slice(1); };
const span = (c) => `${c.plannedTime || 'Bez času'}${c.plannedHours ? `, ${hrs(c.plannedHours)}` : ''}`;
const sheetHead = (title, when, list) => h`<header><h1>${title}</h1><b>${when}</b><span>Firma Janů${list.length ? `, zakázek ${list.length}, ${hrs(hoursOf(list))}` : ''}</span></header>`;
const cashNote = (c) => (CRM.kindOf(c) === 'zamereni' ? '' : c.free ? 'Neplatí se' : c.steps.zaplaceno || CRM.rest(c) === 0 ? 'Zaplaceno' : c.pay === 'hotove' ? `Vybrat hotově${CRM.rest(c) ? `: ${kc(CRM.rest(c))}` : ''}` : c.pay === 'prevodem' ? 'Zaplatí převodem' : CRM.rest(c) ? `Zbývá zaplatit ${kc(CRM.rest(c))}` : '');
/** Jedna zakázka na denním listu montéra. */
function printJob(c, user) {
  const others = people(c).filter((u) => u.id !== user);
  const warn = troubles(c, user);
  return h`<article><div class="pt"><b>${c.plannedTime || 'Bez času'}</b>${c.plannedHours ? hrs(c.plannedHours) : ''}<small>${KINDS[CRM.kindOf(c)]}${c.claim ? ', reklamace' : ''}</small><small>č. ${CRM.numberOf(c)}</small></div><div>
    <h2>${c.customer}${c.phone ? h` <span>tel. ${c.phone}</span>` : ''}</h2><p>${[c.address, c.contact && `kontakt ${c.contact}`, others.length && `s kým: ${others.map((u) => u.name).join(', ')}`].filter(Boolean).join(' | ')}</p>
    ${c.description ? h`<p>${c.description}</p>` : ''}${notesOf(c).map((n) => h`<p><b>Poznámka:</b> ${n.text}</p>`)}
    ${c.items.length ? h`<table><tbody>${c.items.map((i) => h`<tr><td>${i.qty}×</td><td><b>${i.name || CATEGORIES[i.category]}</b>${i.place ? `, ${i.place}` : ''}${paramsText(i) || i.note ? h`<small>${[paramsText(i), i.note].filter(Boolean).join('. ')}</small>` : ''}</td><td>${i.width || i.height ? `${num(i.width)} × ${num(i.height)} mm` : ''}</td></tr>`)}</tbody></table>` : ''}
    ${warn.length ? h`<p><b>Pozor:</b> ${warn.join(', ')}</p>` : ''}<p class="pend"><b>${cashNote(c)}</b><span>${CRM.planDone(c) ? 'Už hotovo' : h`<i></i>Hotovo`}</span></p></div></article>`;
}
/** Zakázka v políčku týdenního přehledu. */
const printCell = (c, short) => h`<div class="pc"><b>${span(c)}</b><strong>${c.customer}</strong>${KINDS[CRM.kindOf(c)]}: ${goods(c) || c.description || catLabel(c)}<br>${short ? town(c) : c.address}${!short && c.phone ? h`<br>${c.phone}` : ''}${!short && c.pay === 'hotove' && cashNote(c) ? h`<br><b>${cashNote(c)}</b>` : ''}</div>`;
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

/* ---------- Můj den: režim montéra ---------- */

function pageDay(q) {
  const u = S.users.find((x) => x.id === Number(q.kdo)) ?? S.users.find((x) => x.id === S.me);
  const day = /^\d{4}-\d\d-\d\d$/.test(q.den) ? q.den : today();
  const own = u.id === S.me;
  const mine = CRM.allVisits(S).filter((c) => c.users.includes(u.id));
  const list = mine.filter((c) => c.plannedOn === day).sort(byTime);
  // Nahoře jen to, co zbývá. Hotové je sbalené dole.
  const todo = list.filter((c) => !CRM.planDone(c));
  const ready = list.filter(CRM.planDone);
  const timed = (todo.length ? todo : list).filter((c) => c.plannedTime);
  const off = CRM.awayOn(S, u.id, day);
  const old = day === today() ? mine.filter(CRM.overdue).sort((a, b) => a.plannedOn.localeCompare(b.plannedOn)) : [];
  const next = mine.filter((c) => c.plannedOn > day && !CRM.planDone(c)).sort((a, b) => a.plannedOn.localeCompare(b.plannedOn))[0];
  const to = (den) => href('den', { kdo: own ? '' : u.id, den: den === today() ? '' : den });
  return [own && u.installer ? 'prehled' : 'kalendar', h`<div class="head"><h1>${own ? 'Můj den' : u.name}</h1>
      ${own && u.installer ? '' : h`<a class="btn small" href="${href('kalendar', { den: day })}">Zpět do kalendáře</a>`}</div>
    <div class="dayhead"><div class="daynav"><a class="btn" href="${to(addDays(day, -1))}" aria-label="Předchozí den">‹</a><b>${dayName(day)}</b><a class="btn" href="${to(addDays(day, 1))}" aria-label="Další den">›</a></div>
      ${day === today() ? '' : h`<a class="btn small" href="${to(today())}">Dnes</a>`}<span class="dayacts">${dayRoute(list)}<button class="btn small" data-print="${day}" data-kind="den" data-who="${u.id}" title="Vytisknout den nebo týden">${icon('tisk')}Tisk</button></span></div>
    ${off ? h`<p class="warnbox">${own ? 'Máte' : 'Má'} zapsané volno: ${CRM.AWAY[off.kind].toLowerCase()} do ${d(off.to)}</p>` : ''}
    ${old.length ? h`<details class="olddays" open><summary>Nedokončené z minulých dnů <small>${old.length}</small></summary><div class="agenda">${old.map((c) => jobCard(c, 1))}</div></details>` : ''}
    ${list.length ? h`<p class="daysum"><b>${todo.length ? `Zbývá ${todo.length} z ${list.length}` : 'Vše hotovo'}</b>${timed.length ? `${timed[0].plannedTime} až ${clock(Math.max(...timed.map((c) => spanOf(c)[1])) % 1440)}` : ''}</p>
      <div class="agenda">${todo.map((c, i) => h`${gapBefore(todo, i)}${jobCard(c, i)}`)}</div>
      ${ready.length ? h`<details class="donejobs" data-fold="hotove" ${folds.get('hotove') ? 'open' : ''}><summary>Hotové <small>${ready.length}</small></summary><div class="agenda">${ready.map((c) => jobCard(c, 1))}</div></details>` : ''}`
    : h`<p class="empty">Na tento den nic není.${next ? h` Nejbližší termín je <a href="${to(next.plannedOn)}">${dayName(next.plannedOn).toLowerCase()}</a>.` : ''}</p>`}`];
}
/** Volno mezi dvěma zakázkami, aspoň půl hodiny, nebo jejich překryv. */
function gapBefore(list, i) {
  if (!i || !list[i].plannedTime) return '';
  const free = minutes(list[i].plannedTime) - Math.max(...list.slice(0, i).map((c) => (c.plannedTime ? spanOf(c)[1] : 0)));
  if (free < 0 && !CRM.planDone(list[i])) return h`<p class="agap bad">Překrývá se s předchozí o ${hrs(-free / 60)}</p>`;
  return free >= 30 ? h`<p class="agap">${hrs(free / 60)} volno</p>` : '';
}
/** Celý den jako jedna trasa v mapách. */
function dayRoute(list) {
  const stops = [...new Set(list.filter((c) => !CRM.planDone(c)).map((c) => c.address).filter(Boolean))];
  if (stops.length < 2) return '';
  const last = stops.pop();
  return h`<a class="btn small" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(last)}&waypoints=${encodeURIComponent(stops.slice(0, 9).join('|'))}">${icon('navigace')}Trasa dne</a>`;
}
/** Rozbalená je první nehotová zakázka a ty, které si montér otevřel sám. */
const openJobs = new Map();
const notesOf = (c) => c.events.filter((e) => e.kind === 'poznamka');
/** Všechny poznámky od nejnovější. Když je jich moc, starší se rozbalí kliknutím. */
function noteList(c) {
  const line = (n) => h`<p class="text">${n.text} <small>${S.users.find((u) => u.id === n.user)?.name}, ${d(n.at)} ${n.at.slice(11)}</small></p>`;
  const all = notesOf(c);
  const top = all.length > 6 ? all.slice(0, 5) : all;
  return h`${top.map(line)}${all.length > top.length ? h`<details><summary>Zobrazit starší poznámky (${all.length - top.length})</summary>${all.slice(top.length).map(line)}</details>` : ''}`;
}
function jobCard(c, i) {
  const kind = CRM.kindOf(c);
  const done = CRM.planDone(c);
  const shots = (k, label) => h`<div class="shots"><form class="addphoto" data-do="fotky" data-row="${c.id}" data-item="0" data-kind="${k}" data-auto><label>${icon('foto')}${label}<input type="file" accept="image/*" multiple aria-label="Přidat foto ${label.toLowerCase()}"></label></form>
    ${c.photos.filter((p) => p.kind === k).map((p) => photoThumb(p))}</div>`;
  const until = c.plannedTime && clock(spanOf(c)[1] % 1440);
  const money = kind !== 'zamereni' && !c.visitDone && !c.free && CRM.rest(c) !== 0;
  return h`<details class="job k-${kind} ${done ? 'done' : ''}" data-case="${c.id}" ${openJobs.get(c.id) ?? (i === 0 && !done) ? 'open' : ''}>
    <summary><span class="jtime"><b>${c.plannedTime || '–'}</b><small>${until ? `do ${until}` : 'bez času'}</small></span>
      <span class="jwho"><strong>${c.customer}</strong><small>${c.address || 'bez adresy'}</small><small class="jkind">${KINDS[kind]}${c.claim ? ', reklamace' : ''}${c.plannedOn < today() ? `, ${d(c.plannedOn)}` : ''}</small></span>
      ${done ? h`<span class="pill ${c.unfinished ? 'part' : 'done'}">${c.unfinished ? 'Nedokončeno' : 'Hotovo'}</span>` : ''}</summary>
    <div class="jobbody"><div class="jinfo">${clashNote(c)}${c.contact ? h`<p>Kontakt: ${c.contact}</p>` : ''}
      ${c.description ? h`<p class="text say">${c.description}</p>` : ''}
      ${c.items.length ? h`<ul class="parts">${c.items.map((it) => h`<li><span><b>${it.qty > 1 ? `${it.qty}× ` : ''}${it.name || CATEGORIES[it.category]}</b>${it.place ? h` <small>${it.place}</small>` : ''}${it.note ? h`<small class="note">${it.note}</small>` : ''}</span><span class="size">${it.width || it.height ? `${num(it.width)} × ${num(it.height)}` : ''}</span></li>`)}</ul>` : ''}
      ${notesOf(c).length ? h`<div class="say">${noteList(c)}</div>` : ''}
      <form class="notebox" data-do="poznamka" data-row="${c.id}"><input name="text" required maxlength="3000" aria-label="Nová poznámka" placeholder="Poznámka z místa"><button class="btn">Přidat</button></form></div>
    <div class="jacts"><div class="big2">${c.phone ? h`<a class="btn" href="${phoneLink(c)}">${icon('telefon')}Zavolat</a>` : ''}${c.address ? h`<a class="btn" target="_blank" rel="noopener noreferrer" href="${routeLink(c)}">${icon('navigace')}Navigovat</a>` : ''}</div>
      <div class="pair">${shots('pred', 'Foto před')}${shots('po', 'Foto po')}</div>
      ${kind === 'zamereni' && !done ? h`<a class="btn measurebtn" href="#/zamerit/${c.id}">${icon('metr')}Vyplnit zaměření${c.items.length ? ` (${measured(c)} z ${c.items.length})` : ''}</a>` : ''}
      ${money ? h`<div class="jpay">${c.pay ? h`<p class="payline ${c.pay}">${c.pay === 'hotove' ? `Vybrat hotově${CRM.rest(c) ? `: ${kc(CRM.rest(c))}` : ''}` : 'Zaplatí převodem'}</p>` : ''}${c.pay === 'prevodem' ? '' : h`<button class="btn" data-payments="${c.id}">Zapsat platbu</button>`}</div>` : ''}
      ${done ? '' : kind === 'servis' ? h`<button class="btn primary jdone" data-solve="${c.id}">${icon('check')}Vyřešeno</button>` : h`<button class="btn primary jdone" data-do="hotovo" data-row="${c.id}" data-step="${CRM.DONE_STEP[kind]}" ${kind === 'zamereni' && measured(c) < c.items.length ? raw('data-confirm="U některých výrobků chybí povinné údaje. Opravdu označit jako zaměřeno?"') : ''}>${icon('check')}${{ zamereni: 'Zaměřeno', montaz: 'Namontováno' }[kind]}</button>`}
      <div class="jmore">${!done && kind === 'servis' ? h`<button class="link" data-part="${c.id}">Čeká na díl</button>` : ''}
        ${!done && kind !== 'zamereni' && c.plannedOn <= today() ? h`<button class="link" data-unfinished="${c.id}" data-visit="${c.visit || ''}">${CRM.visits(c).some((v) => !v.visitDone && v.visit !== c.visit && v.plannedOn >= today()) ? 'Dnes končíme, pokračujeme jindy' : 'Nedokončeno, přijedeme znovu'}</button>` : ''}
        <a class="link" href="#/z/${c.id}">Celá zakázka ${CRM.numberOf(c)}</a></div></div></div></details>`;
}

/* ---------- Zákazníci ---------- */

function pageCustomers(q) {
  const words = CRM.wordsOf(q.q);
  const list = CRM.customers(S).filter((x) => { const t = CRM.fold(`${x.customer} ${x.contact} ${x.phone} ${x.phone.replace(/\s/g, '')} ${x.email} ${x.address}`); return words.every((w) => t.includes(w)); })
    .sort((a, b) => a.customer.localeCompare(b.customer, 'cs'));
  const [shown, pager] = paged(list, 'zakaznici', q);
  return ['zakaznici', h`<div class="head"><h1>Zákazníci <small>${list.length}</small></h1></div>
    <form class="filters" data-do="filtr" data-path="zakaznici" data-auto><input type="search" name="q" value="${q.q}" placeholder="Jméno, telefon, adresa" aria-label="Hledat zákazníka"></form>
    ${shown.length ? h`<div class="table people-t"><div class="tr th"><span>Zákazník</span><span>Telefon</span><span>Adresa</span><span>Záznamů</span><span>Naposledy</span><span>Příští servis</span></div>
      ${shown.map((x) => { const due = x.cases.map((c) => CRM.serviceDue(S, c)).filter(Boolean).sort()[0]; return h`<a class="tr" href="${customerHref(x.key)}"><span><b>${mark(x.customer, words)}</b></span><span>${mark(x.phone, words)}</span><span>${mark(x.address, words)}</span><span>${x.cases.length}</span><span>${d(x.cases[0].receivedOn)}</span><span>${due ? d(due) : ''}</span></a>`; })}</div>`
    : h`<p class="empty">${words.length ? 'Tomuto hledání nikdo neodpovídá.' : 'Zákazníci se tu objeví sami, jakmile založíte první poptávku nebo zakázku.'}</p>`}
    ${pager}`];
}
function pageCustomer(key) {
  const x = CRM.customers(S).find((y) => y.key === key);
  if (!x) return pageMissing();
  const jobs = x.cases.filter((c) => c.section !== 'poptavka' && !c.cancelled);
  const services = x.cases.map((c) => [CRM.serviceDue(S, c), c]).filter(([due]) => due).sort((a, b) => a[0].localeCompare(b[0]));
  const installed = jobs.filter((c) => c.section !== 'servis' && planEnd(c)).flatMap((c) => c.items.map((it) => [it, c]));
  const notes = x.cases.flatMap((c) => c.events.filter((e) => e.kind === 'poznamka').map((e) => [e, c])).sort((a, b) => b[0].at.localeCompare(a[0].at));
  const ids = new Set(x.cases.map((c) => c.id));
  // Otevřené nahoře od nejstarší, vyřešené pod nimi od poslední.
  const claims = CRM.allComplaints(S).filter((r) => ids.has(r.c.id)).sort(byUrgency);
  const waiting = claims.filter((r) => !r.path.over).length;
  // Reklamace vedená jako servis je v části Reklamace, v seznamu by byla podruhé.
  const records = x.cases.filter((c) => !c.claim);
  const claimBox = claims.length ? customerClaims(claims) : '';
  const info = (label, value) => (value ? h`<div><dt>${label}</dt><dd>${value}</dd></div>` : '');
  return ['zakaznici', h`<header class="casehead"><div class="ch-top"><div><p class="crumb"><a href="${listHref('zakaznici')}">Zákazníci</a></p><h1>${x.customer}</h1>${waiting ? h`<button class="rek openclaims" data-jump="reklamacezakaznika">${icon('reklamace')}${countOf(waiting, 'otevřená reklamace', 'otevřené reklamace', 'otevřených reklamací')}</button>` : ''}</div>
      <dl class="money"><div><dt>Zakázky a servisy</dt><dd>${jobs.length}</dd></div></dl>
      <div class="actions"><button class="btn primary" data-open="proneho">${icon('plus')}Nový záznam</button><button class="btn" data-open="kontakt">Upravit kontakt</button></div></div></header>
    <dialog id="proneho"><h2>Co chcete založit?</h2><div class="choices">${map(SECTIONS, (k, s) => h`<a href="${href(`nova/${k}`, { z: key })}">${icon(k)}${s.one}</a>`)}</div>${closeBtn}</dialog>
    <dialog id="kontakt"><form data-do="kontakt" data-key="${key}"><h2>Upravit kontakt</h2><p class="hint">Změní se ve všech záznamech zákazníka. Adresu upravíte u konkrétní zakázky.</p>${field('Jméno nebo firma', 'customer', x.customer, 'required maxlength="300"')}<div class="grid2">${field('Telefon', 'phone', x.phone, 'type="tel" maxlength="60"')}${field('E-mail', 'email', x.email, 'type="email" maxlength="200"')}</div>
      <div class="actions"><button class="btn primary">Uložit</button>${closeBtn}</div></form></dialog>
    <div class="detail"><aside><section class="card hc">${headed('zakaznici', 'Kontakt')}<dl class="info">${info('Telefon', x.phone && h`<a href="${phoneLink(x)}">${x.phone}</a>`)}${info('E-mail', x.email && h`<a href="#" data-mail="volny" data-row="${x.cases[0].id}">${x.email}</a>`)}${info('Kontakt', x.contact)}
        ${[...new Set(x.cases.map((c) => c.address).filter(Boolean))].map((a) => info('Adresa', h`<a target="_blank" rel="noopener noreferrer" href="${mapLink({ address: a })}">${a}</a>`))}</dl></section>
      <section class="card hc">${headed('servis', 'Pravidelný servis')}${services.length ? services.map(([due, c]) => h`<div class="line"><div><b>${dayName(due)}</b><small>${goods(c) || catLabel(c)}, ${CRM.numberOf(c)}</small></div><button class="btn small" data-do="novyservis" data-row="${c.id}">Založit</button></div>`) : h`<p class="empty">Nic se nehlídá. Interval nastavíte v detailu zakázky.</p>`}</section></aside>
    <div>${waiting ? claimBox : ''}${records.length ? h`<section class="history"><h2 class="over hh">${headIcon('zakazka')}<span>Zakázky, poptávky a servisy</span></h2>${jobList(records, null, [])}</section>` : ''}${waiting ? '' : claimBox}
      ${installed.length ? h`<section class="card hc">${headed('balik', 'Co má namontováno')}<ul class="parts">${installed.map(([it, c]) => h`<li><span><b>${it.qty > 1 ? `${it.qty}× ` : ''}${it.name || CATEGORIES[it.category]}</b> <small>${[it.place, d(planEnd(c))].filter(Boolean).join(', ')}</small></span><span class="size">${it.width || it.height ? `${num(it.width)} × ${num(it.height)}` : ''}</span></li>`)}</ul></section>` : ''}
      ${notes.length ? h`<section class="card hc">${headed('historie', 'Poznámky')}<ul class="events">${notes.map(([e, c]) => h`<li><p class="text">${e.text}</p><small>${d(e.at)}, <a href="#/z/${c.id}">${CRM.numberOf(c)}</a></small></li>`)}</ul></section>` : ''}</div></div>`];
}
const planEnd = (c) => c.steps.montaz || c.steps.dokonceno || '';

const viewKey = 'crm-zobrazeni';
/** Dokončené a zrušené záznamy všech sekcí, naposledy vyřízené nahoře. */
const closedQuery = (q) => ({ ...q, stav: CRM.CLOSED[q.stav] ? q.stav : 'vyrizene', raz: q.raz || '-vyrizeno' });
const pageClosed = (q) => pageList(SECTIONS[q.sekce] ? q.sekce : '', closedQuery(q), true);
/** Seznam a vše kolem něj. Stejný se ukazuje na celé stránce i vedle otevřeného záznamu. */
function listParts(section, f, closed, selected = 0) {
  const path = closed ? 'vyrizene' : section ? SECTIONS[section].path : 'vse';
  const defs = closed ? CRM.CLOSED : CRM.filters(section);
  const state = defs[f.stav] ? f.stav : f.q && !section ? '' : 'aktivni';
  const asBoard = !selected && section && !closed && localStorage.getItem(viewKey) === 'nastenka';
  // Nahoře je to, co je na nás. Při hledání rozhoduje shoda.
  const by = f.raz || (closed || f.q ? '' : 'ceka');
  const found = asBoard ? CRM.search(S, section, { ...f, stav: 'aktivni' }) : sorted(CRM.search(S, section, f), by);
  const aside = section && !closed && f.q ? CRM.search(S, section, { q: f.q, stav: 'vyrizene' }).length : 0;
  const count = (extra) => CRM.search(S, section, { ...f, ...extra }).length;
  const head = (k, l) => {
    const now = by === k ? '↑' : by === `-${k}` ? '↓' : '';
    return h`<a href="${href(path, { ...f, raz: now === '↑' ? `-${k}` : k, str: '' })}" title="Seřadit">${l} ${now}</a>`;
  };
  const whoTab = (na, label) => h`<a href="${href(path, { ...f, na, str: '' })}" ${(CRM.TURNS[f.na] ? f.na : '') === na ? raw('aria-current="true"') : ''}>${na ? h`<i class="${na}"></i>` : ''}${label} <small>${count({ ...(asBoard ? { stav: 'aktivni' } : {}), na })}</small></a>`;
  const installers = S.users.filter((u) => u.installer && u.active).map((u) => [u.id, u.name]);
  const pick = (name, label, all, list, now, set = now) => h`<label class="f"><span>${label}</span><select name="${name}" class="${set ? 'set' : ''}">${all ? h`<option value="">${all}</option>` : ''}${options(list, now)}</select></label>`;
  const own = state && !['aktivni', 'vyrizene'].includes(state);
  // Co je ve Filtrech zvolené, je vidět i se zavřeným panelem a jde to zrušit jedním klepnutím.
  const active = [closed && section && [SECTIONS[section].label, 'sekce'], own && !asBoard && [defs[state][0], 'stav'], CATEGORIES[f.kat] && [CATEGORIES[f.kat], 'kat'], f.kat === 'vrata' && f.typ && [SUBTYPES[f.typ], 'typ'],
    f.kdo && [S.users.find((u) => u.id === Number(f.kdo))?.name, 'kdo'], f.dod && [supplierName(Number(f.dod)), 'dod'], f.rek && ['S reklamací', 'rek'], f.platba && [PAYS[f.platba], 'platba']].filter(Boolean);
  const [shown, pager] = paged(found, path, f);
  const filtered = active.length || f.na || f.q;
  return {
    path, found, shown, pager, asBoard, head, aside, filtered,
    top: h`<div class="lhead"><h1>${closed ? 'Vyřízené' : section ? SECTIONS[section].label : f.q ? 'Hledání' : defs[state][0]} <small>${asBoard ? '' : found.length}</small></h1>
      <form class="filters lfil" data-do="filtr" data-path="${path}" data-auto><input type="hidden" name="raz" value="${f.raz}"><input type="hidden" name="na" value="${f.na}">
        ${section || closed ? h`<input type="search" name="q" value="${f.q}" placeholder="Hledat v seznamu" aria-label="Hledat v seznamu">` : h`<input type="hidden" name="q" value="${f.q}">`}
        <details class="fpanel"><summary class="btn small">${icon('filtr')}Filtry${active.length ? h` <b>${active.length}</b>` : ''}</summary><div>
          ${closed ? pick('sekce', 'Sekce', 'Všechny sekce', map(SECTIONS, (k, x) => [k, x.label]), section) : ''}
          ${asBoard ? '' : pick('stav', 'Stav', state ? '' : 'Jakýkoli stav', map(defs, (k, v) => [k, `${v[0]} (${count({ stav: k })})`]), state, own)}
          ${pick('kat', 'Kategorie', `Všechny (${count({ kat: '', typ: '' })})`, map(CATEGORIES, (k, l) => [k, `${l} (${count({ kat: k, typ: '' })})`]), f.kat)}
          ${f.kat === 'vrata' ? pick('typ', 'Vrata', 'Montáž i servis', Object.entries(SUBTYPES), f.typ) : ''}
          ${pick('kdo', 'Montér', 'Všichni montéři', installers, f.kdo)}
          ${pick('dod', 'Dodavatel', 'Všichni dodavatelé', S.suppliers.filter((x) => x.active).sort(byName).map((x) => [x.id, x.name]), f.dod)}
          ${pick('rek', 'Reklamace', 'S reklamací i bez', [['1', `S reklamací (${count({ rek: '1' })})`]], f.rek)}
          ${pick('platba', 'Platba', 'Jakákoli', Object.entries(PAYS), f.platba)}</div></details></form>
      ${section && !closed ? h`<div class="seg"><button data-do="zobrazeni" data-view="seznam" ${asBoard ? '' : raw('aria-pressed="true"')}>${icon('vic')}Seznam</button><button data-do="zobrazeni" data-view="nastenka" ${asBoard ? raw('aria-pressed="true"') : ''}>${icon('nastenka')}Nástěnka</button></div>` : ''}</div>
    ${closed ? '' : h`<nav class="whotabs" aria-label="Na koho se čeká">${whoTab('', 'Všechny')}${map(CRM.TURNS, whoTab)}</nav>`}
    ${active.length ? h`<div class="onfil">${active.map(([label, key]) => h`<a href="${href(path, { ...f, [key]: '', str: '' })}" title="Zrušit filtr">${label}<span aria-hidden="true">×</span></a>`)}<a class="link" href="${href(path, { raz: f.raz })}">Zrušit vše</a></div>` : ''}`,
    empty: h`<p class="empty">${filtered ? 'Tomuto výběru nic neodpovídá.' : closed ? 'Zatím není nic vyřízené.' : 'Zatím tu nic není.'}</p>`,
  };
}
function pageList(section, f, closed = false) {
  const x = listParts(section, f, closed);
  return [closed ? 'vyrizene' : section, h`<div data-list>${x.top}</div>
    ${x.asBoard ? board(section, x.found) : x.shown.length ? jobList(x.shown, x.head, CRM.wordsOf(f.q), closed) : x.empty}
    ${x.aside ? h`<p class="other">Hledání odpovídá i něco vyřízeného: <a href="${href('vyrizene', { sekce: section, q: f.q })}">zobrazit ve Vyřízených (${x.aside})</a></p>` : ''}
    ${x.asBoard ? '' : x.pager}${section === 'poptavka' && !closed && !x.asBoard ? offerBox() : ''}`, section || closed ? '' : f.q];
}

/* Záznam vedle seznamu. Adresa patří záznamu, seznam si pamatuje beside i s filtrem a stránkou. */
const LISTS = /^#\/(poptavky|zakazky|hormann|servis|vse|vyrizene|reklamace)(\?|$)/;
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
function paneTools(list, at, link) {
  const step = (n, sign, label) => (list[n] ? h`<a class="rb" href="${link(list[n])}" title="${label}" aria-label="${label}">${sign}</a>` : h`<span class="rb none" aria-hidden="true">${sign}</span>`);
  const both = split();
  return h`<div class="ptool">${both ? '' : h`<a class="back" href="${beside}"><span class="rb" aria-hidden="true">‹</span>Zpět na seznam</a>`}
    <span class="steps">${step((at >= 0 ? at : besideAt) - 1, '↑', 'Předchozí záznam')}${step(at >= 0 ? at + 1 : besideAt, '↓', 'Další záznam')}<span class="at">${at >= 0 ? `${at + 1} z ${list.length}` : ''}</span></span>
    ${fits() ? h`<button class="btn small wideonly" data-do="celasirka">${both ? 'Přes celou šířku' : 'Zobrazit seznam vedle'}</button>` : ''}${both ? h`<a class="rb" href="${beside}" title="Zavřít záznam" aria-label="Zavřít záznam">×</a>` : ''}</div>`;
}
function withList(c, [nav, content]) {
  if (isInstaller()) return [nav, content];
  const parse = () => {
    const [path, query = ''] = beside.replace(/^#\//, '').split('?');
    const f = Object.fromEntries(new URLSearchParams(query));
    const closed = path === 'vyrizene';
    const section = closed ? (SECTIONS[f.sekce] ? f.sekce : '') : Object.keys(SECTIONS).find((k) => SECTIONS[k].path === path) ?? '';
    return { path, closed, section, f: closed ? closedQuery(f) : f };
  };
  if (!beside || beside.startsWith('#/reklamace') || (parse().section && parse().section !== c.section)) beside = href(nav === 'vyrizene' ? 'vyrizene' : SECTIONS[c.section].path);
  const { path, closed, section, f } = parse();
  const list = sorted(CRM.search(S, section, f), f.raz || (closed || f.q ? '' : 'ceka'));
  const at = list.indexOf(c);
  if (at >= 0) {
    besideAt = at;
    if (!besidePage) f.str = Math.floor(at / pageSize()) + 1;
  }
  const both = split();
  const tools = paneTools(list, at, (y) => `#/z/${y.id}`);
  if (!both) return [nav, h`${tools}${content}`];
  const x = listParts(section, f, closed, c.id);
  return [closed ? 'vyrizene' : path === 'vse' ? nav : section, h`<div data-list>${x.top}</div><div class="panes"><div class="pl" data-list>${x.shown.length ? jobList(x.shown, null, CRM.wordsOf(f.q), closed, c.id) : x.empty}${x.pager}</div><div class="pr">${tools}${content}</div></div>`, section || closed ? '' : f.q];
}

/** Kolik poptávek za rok dopadlo zakázkou a proč ostatní ne. */
function offerBox() {
  const x = CRM.offerStats(S);
  if (!x.won && !x.lost) return '';
  const pct = (a, b) => `${Math.round((a / b) * 100)} %`;
  return h`<section class="card gap stats"><h2>Jak dopadly poptávky za poslední rok</h2><dl class="money">
    <div><dt>Přijato</dt><dd>${x.all}</dd></div><div><dt>Je z nich zakázka</dt><dd>${x.won} <small>${pct(x.won, x.all)}</small></dd></div>${x.offers ? h`<div><dt>Úspěšné nabídky</dt><dd>${x.offersWon} z ${x.offers} <small>${pct(x.offersWon, x.offers)}</small></dd></div>` : ''}<div><dt>Odmítnuto</dt><dd>${x.lost}</dd></div></dl>
    ${x.reasons.length ? h`<p>Důvody odmítnutí: ${x.reasons.map(([r, n]) => `${r} (${n})`).join(', ')}</p>` : ''}</section>`;
}

function pageForm(section, c, prefill = {}) {
  const v = c ?? { receivedOn: today(), users: [], customer: prefill.customer, contact: prefill.contact, phone: prefill.phone, email: prefill.email, address: prefill.address };
  return [section, h`<div class="head"><h1>${c ? `Upravit ${CRM.numberOf(c)}` : SECTIONS[section].add}</h1></div>
    <form class="card big" data-do="ulozit" data-id="${c?.id ?? ''}" data-section="${section}">
      ${categoryFields(v.category, v.subtype)}
      <h2>Zákazník</h2>
      <div class="grid2"><label class="f suggest"><span>Jméno nebo firma</span><input name="customer" required maxlength="300" autocomplete="off" data-customer value="${v.customer}"></label>
        ${field('Telefon', 'phone', v.phone, 'type="tel" maxlength="60" autocomplete="off"')}
        ${field('Adresa', 'address', v.address, 'maxlength="300" autocomplete="off" placeholder="Ulice, město, PSČ"')}
        ${field('E-mail', 'email', v.email, 'type="email" maxlength="200" autocomplete="off"')}</div>
      <label class="f"><span>${section === 'servis' ? 'Závada nebo požadavek' : 'Co zákazník chce'}</span><textarea name="description" rows="3">${v.description}</textarea></label>
      ${c ? '' : h`<div data-drafts>${draftGoods([])}</div>`}
      <h2>Realizace</h2>
      <div class="grid2">${c ? '' : supplierField()}
        <div class="grid2 tight">${field({ zamereni: 'Termín zaměření', montaz: 'Termín montáže', servis: 'Termín servisu' }[c ? CRM.kindOf(c) : section === 'servis' ? 'servis' : 'zamereni'], 'plannedOn', v.plannedOn, 'type="date"')}${field('Čas', 'plannedTime', v.plannedTime, 'type="time"')}</div>${hoursField(v.plannedHours)}${payField(v.pay)}</div>
      ${section === 'servis' ? '' : depositField(c)}
      ${crewField(v.users)}
      <details ${c && (c.contact || c.price !== null) ? 'open' : ''}><summary>Další údaje</summary><div class="grid2">
        ${field('Kontaktní osoba', 'contact', v.contact, 'maxlength="300"')}${field('Cena pro zákazníka (Kč)', 'price', v.price, 'inputmode="numeric"')}
        ${field('Datum přijetí', 'receivedOn', v.receivedOn, 'type="date" required')}${field('Číslo', 'number', c ? CRM.numberOf(c) : '', 'maxlength="20" placeholder="přidělí se samo"')}</div></details>
      <div class="actions"><button class="btn primary">${c ? 'Uložit' : 'Založit'}</button><a class="btn" href="${c ? `#/z/${c.id}` : href(SECTIONS[section].path)}">Zrušit</a></div>
    </form>`];
}

/* Produkty nového záznamu: stejné okno i řádky jako v detailu. Do založení je drží formulář, prvek po prvku { data, same, supplier, supplierNew, photos }. */
const drafts = new WeakMap();
const draftForm = () => app.querySelector('form[data-do=ulozit]');
const draftsOf = () => drafts.get(draftForm()) ?? [];
function setDrafts(list) {
  drafts.set(draftForm(), list);
  draftForm().querySelector('[data-drafts]').innerHTML = draftGoods(list).s;
}
function draftRow({ data, supplier, supplierNew, photos }, n) {
  const sup = supplier === 'new' ? supplierNew : supplierName(Number(supplier));
  const info = [data.place, sup && supplier ? sup : ''].filter(Boolean).join(' · ');
  return h`<article class="item"><div class="ph">${photos.length ? h`<img src="${photos[0][2] ??= URL.createObjectURL(photos[0][1])}" alt="Fotka produktu">${photos.length > 1 ? h`<em aria-hidden="true">${photos.length}</em>` : ''}` : h`<span class="noph">${icon(data.category)}</span>`}</div>
    <div class="name"><b>${data.name || CATEGORIES[data.category]}</b>${info ? h`<small>${info}</small>` : ''}${data.note ? h`<span class="warnnote">${icon('pozor')}<span>${data.note}</span></span>` : ''}</div>
    <span class="size ${data.width || data.height ? '' : 'none'}">${data.width || data.height ? h`${num(data.width)} × ${num(data.height)}<small> mm</small>` : 'bez rozměrů'}</span>
    <span class="qty">${data.qty} ks</span><i class="chev" aria-hidden="true"></i>
    <details class="dots"><summary aria-label="Možnosti produktu ${n + 1}" title="Upravit, odebrat">${DOTS}</summary><div><button type="button" data-draft="${n}">${icon('upravit')}Upravit</button><button type="button" data-do="navrhpryc" data-at="${n}">${icon('kos')}Odebrat</button></div></details></article>`;
}
const draftGoods = (list) => h`<section class="goods drafts"><div class="dhead"><h2>Produkty <small>${list.length ? `${list.reduce((sum, x) => sum + x.data.qty, 0)} ks` : 'zatím žádné'}</small></h2><button type="button" class="btn small" data-draft="novy" aria-label="Přidat produkt">${icon('plus')}Přidat</button></div>
  ${list.length ? list.map(draftRow) : h`<p class="empty">Zatím žádné produkty. Přidejte výrobek s rozměry, poznámkou a fotkou, nebo je doplňte později.</p>`}</section>`;
/** Okno s produktem v ještě nezaloženém záznamu. Kategorii a dodavatele předvyplní podle formuláře. */
function openDraft(at) {
  const x = draftsOf()[at];
  const f = new FormData(draftForm());
  const main = { category: f.get('category'), subtype: f.get('subtype') };
  const it = x ? { ...x.data, ...(x.same && main) } : null;
  const supplier = x ? x.supplier : f.get('supplier') === 'new' ? '' : f.get('supplier');
  popup(itemWindow({ id: 'produkt-navrh', attrs: h`data-do="navrh" data-at="${x ? at : ''}"`, it, cat: it ?? main, supplier: Number(supplier) || 0, remove: x && h`data-do="navrhpryc" data-at="${at}"` }), 'produkt-navrh');
  if (x?.supplier === 'new') {
    const box = document.getElementById('produkt-navrh');
    const select = box.querySelector('[data-supplier]');
    select.value = 'new';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    box.querySelector('[name=supplierNew]').value = x.supplierNew;
  }
}

const photoThumb = (p) => h`<a href="#" data-photo="${p.id}"><img data-src="${p.id}" alt="Fotka ze dne ${d(p.at)}, otevřít"></a>`;
const photoAdd = (item, kind = '') => h`<form class="addphoto" data-do="fotky" data-item="${item}" data-kind="${kind}" data-auto><label title="Přidat foto">${icon('foto')}<input type="file" accept="image/*" multiple aria-label="Přidat foto"></label></form>`;
const photosHtml = (c, item, kind = '') => h`<div class="photos">${c.photos.filter((p) => p.item === item && (p.kind ?? '') === kind).map(photoThumb)}
  ${photoAdd(item, kind)}</div>`;

const num = (n) => (n ? String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0') : '?');
const paramsText = (it) => Object.entries(it.params).map(([k, v]) => `${k}: ${v}`).join(', ');
const countOf = (n, one, few, many) => `${n} ${n === 1 ? one : n < 5 ? few : many}`;
/** Produkt jako řádek: jen to, co se zadává v okně Přidat a Upravit. Další fotky se rozbalí kliknutím, údaje ze zaměření zůstávají v Zaměřit. */
function itemRow(c, it, n) {
  const photos = c.photos.filter((p) => p.item === it.id && !p.kind);
  const more = photos.length ? countOf(photos.length, 'fotka', 'fotky', 'fotek') : '';
  const key = `${c.id}-p${it.id}`;
  const open = folds.get(key);
  const waits = !c.steps.zamereno && !c.steps.montaz && !c.cancelled && c.section !== 'servis';
  const info = [it.place, catLabel(it) !== catLabel(c) && catLabel(it)].filter(Boolean).join(' · ');
  return h`<article class="item ${more ? 'can' : ''} ${open ? 'open' : ''}" data-key="${key}">
    <div class="ph">${photos.length ? h`${photoThumb(photos[0])}${photos.length > 1 ? h`<em aria-hidden="true">${photos.length}</em>` : ''}` : photoAdd(it.id)}</div>
    <div class="name"><b>${it.name || CATEGORIES[it.category]}</b>${info || more ? h`<small>${info}${info && more ? ' · ' : ''}${more ? h`<button class="spread" data-spread aria-expanded="${open ? 'true' : 'false'}">${more}</button>` : ''}</small>` : ''}
      ${it.note ? h`<button class="warnnote" data-spread aria-expanded="${open ? 'true' : 'false'}">${icon('pozor')}<span>${it.note}</span></button>` : ''}${claimsOf(c).some((r) => !r.path.over && (r.x.item === it.id || r.c.items.find((y) => y.id === r.x.item)?.from === it.id)) ? h`<span class="rek">${icon('reklamace')}Reklamuje se</span>` : ''}</div>
    ${it.width || it.height ? h`<span class="size">${num(it.width)} × ${num(it.height)}<small> mm</small></span>` : waits ? h`<a class="size add" href="#/zamerit/${c.id}/${it.id}">Doplnit rozměry</a>` : h`<span class="size none">bez rozměrů</span>`}
    <span class="qty">${it.qty} ks</span><i class="chev" aria-hidden="true"></i>
    <details class="dots"><summary aria-label="Možnosti produktu ${n + 1}" title="Upravit, zaměřit, reklamovat">${DOTS}</summary><div><button data-open="produkt-${it.id}">${icon('upravit')}Upravit</button><a href="#/zamerit/${c.id}/${it.id}">${icon('metr')}Zaměřit</a>${canComplain(c) ? h`<button data-complain="${c.id}" data-pick="${it.id}">${icon('reklamace')}Reklamovat</button>` : ''}</div></details>
    ${more ? h`<div class="spec">${photosHtml(c, it.id)}</div>` : ''}</article>`;
}
/** Po dodavatelích se řádky dělí, až když je jich v zakázce víc. */
function goodsCard(c) {
  const groups = new Map();
  c.items.forEach((it) => groups.set(it.supplier, [...(groups.get(it.supplier) ?? []), it]));
  const pieces = (list) => `${list.reduce((sum, it) => sum + it.qty, 0)} ks`;
  const acts = h`<a class="btn small" href="#/zamerit/${c.id}">${icon('metr')}Zaměřit</a><button class="btn small" data-open="produkt-novy" aria-label="Přidat produkt">${icon('plus')}Přidat</button>`;
  return h`${openCard(c, 'produkty', 'Produkty', c.items.length ? pieces(c.items) : 'zatím žádné', h`${c.items.length ? [...groups].map(([id, list]) => h`${groups.size > 1 ? h`<h3>${id ? supplierName(id) : 'Bez dodavatele'}<small>${pieces(list)}</small></h3>` : ''}${list.map((it) => itemRow(c, it, c.items.indexOf(it)))}`) : h`<p class="empty">Zatím žádné produkty. Přidejte výrobek s rozměry, poznámkou a fotkou.</p>`}`, { cls: 'goods', acts, always: true })}
    ${c.items.map((it) => itemForm(c, it))}${itemForm(c)}`;
}

/** Jediné okno na produkt: v poptávce, zakázce i servisu, při zakládání i v detailu. */
const itemWindow = ({ id, attrs, it, cat, supplier, remove }) => h`<dialog id="${id}" class="wide"><form ${attrs}>
  <h2>${it ? 'Upravit produkt' : 'Přidat produkt'}</h2>${categoryFields(cat.category, cat.subtype)}
  <div class="grid2">${field('Produkt', 'name', it?.name, 'maxlength="300" placeholder="např. horizontální žaluzie"')}${field('Pozice', 'place', it?.place, 'maxlength="300" placeholder="např. kuchyň, levé okno"')}</div>
  <div class="grid3">${field('Šířka (mm)', 'width', it?.width, 'inputmode="numeric"')}${field('Výška (mm)', 'height', it?.height, 'inputmode="numeric"')}${field('Kusů', 'qty', it?.qty ?? 1, 'inputmode="numeric"')}</div>
  ${supplierField(supplier)}
  <label class="f"><span>Poznámka</span><textarea name="note" rows="2">${it?.note}</textarea></label>
  <label class="f"><span>Fotky</span><input type="file" accept="image/*" multiple></label>
  <div class="actions"><button class="btn primary">${it ? 'Uložit' : 'Přidat'}</button>${it ? '' : h`<button class="btn" name="more" value="1">Přidat a další</button>`}${remove ? h`<button type="button" class="btn danger" ${remove}>Smazat</button>` : ''}${closeBtn}</div></form></dialog>`;
const itemForm = (c, it) => itemWindow({ id: `produkt-${it?.id ?? 'novy'}`, attrs: h`data-do="produkt" data-item="${it?.id ?? ''}"`, it, cat: it ?? c,
  supplier: it ? it.supplier : c.purchases.length === 1 ? c.purchases[0].supplier : 0, remove: it && h`data-do="produktpryc" data-item="${it.id}" data-confirm="Smazat produkt i s jeho fotkami?"` });
/** Co je v okně vyplněné, stejně pro nový záznam i pro detail. */
const itemData = (f) => ({ ...category(f), name: text(f, 'name'), place: text(f, 'place'), note: text(f, 'note'),
  width: whole(f, 'width', 'Šířka'), height: whole(f, 'height', 'Výška'), qty: whole(f, 'qty', 'Počet kusů') || 1 });

const purchaseForm = (c, p) => h`<dialog id="nakup-${p?.id ?? 'novy'}"><form data-do="nakup" data-row="${p?.id ?? ''}">
  <h2>${p ? 'Objednávka u dodavatele' : 'Zapsat objednávku'}</h2>${supplierField(p?.supplier, { required: true })}
  <div class="grid3">${field('Objednáno dne', 'orderedOn', p?.orderedOn, 'type="date"')}${field('Slíbené dodání', 'dueOn', p?.dueOn, 'type="date"')}${field('Dorazilo dne', 'arrivedOn', p?.arrivedOn, 'type="date"')}</div>
  <div class="grid2">${field('Číslo faktury (FAP)', 'invoiceNo', p?.invoiceNo, 'maxlength="60"')}${field('Datum faktury', 'invoiceOn', p?.invoiceOn, 'type="date"')}</div>
  ${c.items.length ? h`<fieldset class="near"><legend>Produkty od tohoto dodavatele</legend>${c.items.map((i) => h`<label class="nrow"><input type="checkbox" name="items" value="${i.id}" ${(p ? i.supplier === p.supplier : !i.supplier) ? 'checked' : ''}><span><b>${i.name || CATEGORIES[i.category]}</b><small>${[i.width || i.height ? `${num(i.width)} × ${num(i.height)}` : '', i.place, i.supplier && i.supplier !== p?.supplier ? `teď ${supplierName(i.supplier)}` : ''].filter(Boolean).join(', ')}</small></span></label>`)}</fieldset>` : ''}
  ${field('Poznámka', 'note', p?.note, 'maxlength="500"')}
  ${p && !CRM.pending(p) ? h`<button type="button" class="link left" data-order="${p.id}" data-row="${c.id}">Poslat objednávku e-mailem znovu</button>` : ''}
  <div class="actions"><button class="btn primary">Uložit</button>${p ? h`<button type="button" class="btn danger" data-do="nakuppryc" data-row="${p.id}" data-confirm="Smazat tuto objednávku?">Smazat</button>` : ''}${closeBtn}</div></form></dialog>`;

function stepDialog(c, k, label) {
  const on = c.steps[k];
  return h`<dialog id="krok-${k}"><form data-do="krok" data-step="${k}" data-row="${c.id}"><h2>${label}</h2>${field('Datum', 'date', on || today(), 'type="date" required')}
    ${k === 'fav' ? h`<div class="grid2">${field('Číslo vydané faktury (FAV)', 'invoiceNo', c.invoiceNo, 'maxlength="60"')}${c.section === 'servis' ? '' : field('Splatnost', 'invoiceDue', c.invoiceDue || CRM.invoiceDue(S, c) || today(S.settings.watch.splatnost), 'type="date"')}</div>` : ''}
    ${k === 'fav' && CRM.partPaid(c) ? h`<p class="hint">Už zaplaceno ${kc(CRM.paid(c))}${CRM.rest(c) ? `, zbývá ${kc(CRM.rest(c))}` : ''}.</p>` : ''}
    ${k === 'nabidka' ? field('Cena nabídky v Kč (nepovinné)', 'price', c.price, 'inputmode="numeric"') : ''}${k === 'fav' && !c.free ? payField(c.pay) : ''}
    ${k === 'fav' && !on && c.section !== 'servis' ? h`<p class="hint">${c.free ? 'Tahle zakázka je označená, že se za ni neplatí.' : 'Neplatí se nic, třeba u záruky?'} <button type="button" class="link" data-do="zdarma" data-row="${c.id}">${c.free ? 'Bude se platit' : 'Označit jako bez placení'}</button></p>` : ''}
    <div class="actions"><button class="btn primary">${on ? 'Uložit' : 'Označit jako hotové'}</button>${CRM.MAILS[k] ? mailButton(c, on ? 'Uložit' : 'Označit') : ''}${on ? h`<button type="button" class="btn danger" data-do="krokpryc" data-step="${k}" data-row="${c.id}">Vrátit krok zpět</button>` : ''}${closeBtn}</div></form></dialog>`;
}
const mm = (n) => (n ? `${String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0')} mm` : '–');

const EVERY = { 6: 'Každých 6 měsíců', 12: 'Jednou za rok', 24: 'Jednou za 2 roky', 36: 'Jednou za 3 roky' };
/** Kratší názvy kroků do ukazatele postupu. */
/** Krok na ose: krátký název, ať jsou všechny v jedné řadě, a ikona. */
const SHORT = { kontakt: 'Kontaktován', nabidka: 'Nabídka', fap: 'Faktura dod.', dorazilo: 'Zboží', termin: 'Termín', montaz: 'Montáž', fav: 'Vyfakturovat', zaplaceno: 'Zaplaceno' };
const STEP_ICON = { kontakt: 'telefon', zamereno: 'metr', nabidka: 'mail', zaloha: 'penize', objednano: 'vozik', fap: 'faktura', dorazilo: 'balik', termin: 'kalendar', montaz: 'servis', fav: 'odeslat', zaplaceno: 'penezenka', hotovo: 'vlajka', novy: 'zakazka', plan: 'kalendar', dil: 'balik', prijato: 'telefon', oprava: 'servis', odeslano: 'mail', vyjadreni: 'zprava', kus: 'balik', zakaznik: 'servis', vyreseno: 'vlajka' };
/** tone: on = hotovo, now = právě na řadě, part = zčásti hotovo (i spolu s now), '' = teprve bude. */
const axisStep = (key, tone, label, small, attrs, title = label) => h`<li class="${tone}" ${tone.includes('now') ? raw('aria-current="step"') : ''}><button ${attrs} title="${title}"><i>${icon(STEP_ICON[key])}</i><b>${label}</b><small>${small}</small></button></li>`;
/** Termín montáže má vlastní okno s montéry a zakázkami poblíž. */
const stepOpener = (c, k) => (k === 'termin' ? h`data-plan="${c.id}" data-install="1"` : k === 'objednano' ? h`data-orders="${c.id}"` : k === 'dorazilo' ? h`data-delivery="${c.id}"` : k === 'zaplaceno' ? h`data-payments="${c.id}"` : k === 'fap' && c.purchases.length ? h`data-arrivals="${c.id}"` : h`data-open="krok-${k}"`);
const invoiceDay = (c, p) => h`<button class="link" data-arrivals="${c.id}" title="Změnit nebo zrušit">${d(p.invoiceOn)}</button>`;
/** Které části detailu jsou rozbalené, ať to po uložení zůstane stejné. */
const folds = new Map();
/** Ikona v hlavičce karty. Kde má karta svůj krok na ose, je stejná jako tam. */
const headIcon = (name) => h`<i class="hi">${icon(name)}</i>`;
const CARD_ICON = { zakaznik: 'zakaznici', realizace: 'kalendar', reklamace: 'reklamace', produkty: 'balik', nakup: 'vozik', platby: 'penezenka', fotky: 'foto', servis: 'servis', historie: 'historie', dodavatel: 'vozik', zavada: 'pozor', domluveno: 'zprava' };
/** Nadpis karty, která se nesbaluje. */
const headed = (name, title) => h`<h2 class="hh">${headIcon(name)}<span>${title}</span></h2>`;
function fold(c, key, title, sum, body, open = false, tone = '') {
  const k = `${c.id}-${key}`;
  return h`<details class="card fold" data-fold="${k}" ${folds.get(k) ?? open ? 'open' : ''}><summary>${headIcon(CARD_ICON[key])}<b>${title}</b><span class="${tone}">${sum}</span></summary><div>${body}</div></details>`;
}
/** Karta, která je běžně otevřená: v hlavičce může mít tlačítka, sbalená ukáže stručný souhrn. */
function openCard(c, key, title, sum, body, { cls = '', acts = '', always = false, id = '' } = {}) {
  const k = `${c.id}-${key}`;
  return h`<details class="card kcard ${cls}" ${id ? raw(`id="${id}"`) : ''} data-fold="${k}" ${folds.get(k) ?? true ? 'open' : ''}><summary>${headIcon(CARD_ICON[key])}<h2>${title}</h2>${sum ? h`<small class="${always ? '' : 'shutonly'}">${sum}</small>` : ''}${acts}</summary>${cls === 'goods' ? body : h`<div class="kb">${body}</div>`}</details>`;
}
/** Políčko objednávky: splněné má zelenou fajfku, chybějící oranžový kroužek a slova. */
const tick = (done, text) => h`<span class="ck ${done ? '' : 'no'}">${done ? icon('check') : raw('<i></i>')}<span>${text}</span></span>`;
/** Stav objednávek jednou větou, oranžově když se na něco čeká. */
function ordersSum(c) {
  const rows = c.purchases.filter((p) => !p.stornoOn);
  if (!rows.length) return ['zatím nic', ''];
  if (c.section === 'poptavka') return ['zatím neobjednáno', ''];
  const arrived = rows.filter((p) => p.arrivedOn).length;
  if (CRM.toOrder(c)) return ['Čeká na objednání', 'wait'];
  const bills = rows.filter((p) => !CRM.invoiced(p)).length;
  const goodsLeft = c.steps.montaz ? 0 : rows.length - arrived;
  const many = rows.length > 1;
  const left = [goodsLeft && (many ? `zboží od ${goodsLeft} ${goodsLeft > 1 ? 'dodavatelů' : 'dodavatele'}` : 'zboží'),
    bills && (many ? `${bills} ${bills > 4 ? 'faktur' : bills > 1 ? 'faktury' : 'faktura'}` : 'faktura')].filter(Boolean);
  return left.length ? [`Chybí ${left.join(' a ')}`, 'wait'] : ['Vše vyřízeno', 'full'];
}
function paymentsSum(c) {
  if (c.free) return ['Nic se neplatí', ''];
  if (c.steps.zaplaceno) return ['Zaplaceno', 'full'];
  const [paid, rest] = [CRM.paid(c), CRM.rest(c)];
  if (paid) return [rest === null ? `Zaplaceno ${kc(paid)}` : `Zbývá ${kc(rest)}`, 'wait'];
  if (CRM.depositState(c)) return [CRM.depositState(c) === 'nova' ? 'Záloha není vystavená' : 'Čeká se na zálohu', 'wait'];
  return [c.price === null ? 'zatím nic' : 'zatím nezaplaceno', ''];
}
/** Cena, Zaplaceno, Zbývá v jednom bloku s proužkem. Stejné v hlavičce detailu i v kartě Platby, z hlavičky je nesmí vytlačit žádná úprava vzhledu. */
function sums(c, attrs = '') {
  const [paid, rest] = [CRM.paid(c), CRM.rest(c)];
  const cell = (label, value, tone = '') => h`<span class="${tone}"><small>${label}</small><b>${value}</b></span>`;
  const late = rest !== 0 && [c.invoiceDue, CRM.depositState(c) === 'vystavena' && c.deposit.dueOn].some((day) => day && day < today());
  const cells = [c.price === null ? '' : cell('Cena', kc(c.price))];
  if (c.section !== 'poptavka') {
    if (c.free) cells.push(cell('Platba', 'Bez placení'));
    else if (c.steps.zaplaceno) cells.push(cell('Zaplaceno', h`${icon('check')}${paid ? kc(paid) : 'Celé'}`, 'full'));
    else cells.push(cell('Zaplaceno', kc(paid)), rest === null ? '' : cell(late ? 'Po splatnosti' : 'Zbývá', kc(rest), late ? 'due late' : 'due'));
    if (!c.free && c.price !== null && paid > c.price) cells.push(cell('Přeplaceno', kc(paid - c.price), 'due'));
  }
  const part = c.steps.zaplaceno ? 100 : c.price ? Math.min(100, Math.round((paid / c.price) * 100)) : 0;
  const bar = c.free || c.section === 'poptavka' || (c.price === null && !c.steps.zaplaceno) ? '' : `bar ${c.steps.zaplaceno ? 'done' : late ? 'over' : ''}`;
  const tag = attrs ? 'button' : 'div';
  return raw(`<${tag} class="sums ${bar}" style="--p:${part}%" ${attrs ? attrs.s : ''}>${cells.map((x) => x.s ?? '').join('')}</${tag}>`);
}
function moneyHead(c) {
  if (c.section === 'poptavka') return c.price === null ? '' : sums(c, h`data-cost="${c.id}" title="Změnit cenu"`);
  if (c.price === null && !c.payments.length && !c.steps.zaplaceno && !c.free) return c.section === 'servis' || c.cancelled ? '' : h`<button class="link addcost" data-cost="${c.id}">Doplnit cenu</button>`;
  return c.free || c.cancelled ? sums(c) : sums(c, h`data-payments="${c.id}" title="Zapsat platbu"`);
}

const isDeposit = (p) => /záloh/i.test(p.note);
/** Jedna tabulka: každá platba i čekající záloha je právě jeden řádek. */
function paymentRows(c) {
  const state = CRM.depositState(c);
  const dep = c.deposit;
  const row = (day, what, note, way, stateHtml, amount, act) => h`<div class="pay"><span class="p1">${day}${way ? h`<i>${day ? ', ' : ''}${way.toLowerCase()}</i>` : ''}</span><span class="p2"><b>${what}</b>${note ? h`<small>${note}</small>` : ''}</span><span class="p3">${way}</span><span class="p4">${stateHtml}</span><span class="p5">${amount}</span><span class="p6">${act}</span></div>`;
  const pen = (attrs, label) => h`<button class="edit" ${attrs} title="${label}" aria-label="${label}">${icon('upravit')}</button>`;
  const sorted = [...c.payments].sort((a, b) => a.on.localeCompare(b.on));
  const depositPay = state === 'zaplacena' ? sorted.find(isDeposit) ?? sorted[0] : sorted.find(isDeposit);
  const bill = dep && state ? h`<button class="link" data-deposit="${c.id}" title="Upravit zálohu">${dep.no ? `faktura ${dep.no}` : 'upravit zálohu'}</button>` : '';
  const rows = sorted.map((p, i) => {
    const what = p === depositPay ? 'Záloha' : c.paidAuto && i === sorted.length - 1 && i ? 'Doplatek' : 'Platba';
    const same = CRM.fold(p.note) === CRM.fold(what);
    return row(d(p.on), what, p === depositPay && bill ? h`${same || !p.note ? '' : `${p.note}, `}${bill}` : same ? '' : p.note, PAYS[p.pay], tick(1, 'zaplaceno'), kc(p.amount), pen(h`data-do="platbauprav" data-row="${c.id}" data-payment="${p.id}"`, 'Upravit platbu'));
  });
  if (state === 'nova' || state === 'vystavena') {
    const act = h`${state === 'nova' ? h`<button class="btn small" data-issue="${c.id}">Vystavit</button>` : h`<button class="btn small" data-advance="${c.id}">Zaplacena</button>`}${pen(h`data-deposit="${c.id}"`, 'Upravit zálohu')}`;
    rows.push(row(dep.dueOn ? `do ${d(dep.dueOn)}` : '', depositPay ? 'Zbytek zálohy' : 'Záloha', dep.no ? `faktura ${dep.no}` : '', '', tick(0, state === 'nova' ? 'není vystavená' : 'čeká se'), CRM.depositText(c) || '?', act));
  } else if (state === 'zaplacena' && !sorted.length) rows.push(row('', 'Záloha', dep.no ? `faktura ${dep.no}` : '', '', tick(1, 'zaplaceno'), CRM.depositText(c), pen(h`data-deposit="${c.id}"`, 'Upravit zálohu')));
  if (c.steps.zaplaceno && !c.paidAuto) rows.push(row(d(c.steps.zaplaceno), sorted.length ? 'Zbytek' : 'Celá částka', 'označeno bez zápisu částky', c.pay ? PAYS[c.pay] : '', tick(1, 'zaplaceno'), '', pen(h`data-payments="${c.id}"`, 'Změnit nebo zrušit')));
  return rows;
}
function paymentsCard(c) {
  const rows = paymentRows(c);
  const done = c.free || c.steps.zaplaceno;
  const more = !done && !c.cancelled;
  return h`<section class="card payments"><h2>Platby</h2><div class="paytop">${sums(c)}${more ? h`<button class="btn small" data-payments="${c.id}">${icon('plus')}Zapsat platbu</button>` : ''}</div>
    ${rows.length ? h`<div class="pays"><div class="pay th"><span>Datum</span><span>Za co</span><span>Způsob</span><span>Stav</span><span class="p5">Částka</span><span></span></div>${rows}</div>` : c.free ? '' : h`<p class="none">Zatím žádná platba.</p>`}
    ${c.free || c.cancelled ? '' : h`<p class="payfoot"><span>Jak zaplatí: <button class="link" data-cost="${c.id}">${c.pay ? PAYS[c.pay].toLowerCase() : 'zatím nevíme'}</button></span>${c.price === null ? h`<button class="link" data-cost="${c.id}">Doplnit cenu</button>` : h`<button class="link" data-cost="${c.id}">Změnit cenu</button>`}${c.section === 'servis' || c.deposit || done || c.steps.montaz ? '' : h`<button class="link" data-deposit="${c.id}">Přidat zálohu</button>`}</p>`}</section>`;
}
/** Cena a způsob platby bez otevírání celé úpravy záznamu. */
function openPrice(id) {
  const c = CRM.find(S, id);
  popup(h`<dialog id="okno"><form data-do="cena" data-row="${id}"><h2>Cena a způsob platby</h2><p>${c.customer}, ${SECTIONS[c.section].one.toLowerCase()} ${CRM.numberOf(c)}</p>
    ${field('Cena pro zákazníka (Kč)', 'price', c.price, 'inputmode="numeric" autofocus')}${payField(c.pay)}
    <div class="actions"><button class="btn primary">Uložit</button>${closeBtn}</div></form></dialog>`, 'okno');
}
/** Zápis platby. Bez id platby nová, jinak úprava. Zaplaceno jde označit i bez částek. */
function openPayments(id, pid = 0, advance = false) {
  const c = CRM.find(S, id);
  const p = c.payments.find((x) => x.id === pid);
  const rest = CRM.rest(c);
  const job = c.section !== 'servis';
  popup(h`<dialog id="okno"><form data-do="zapsatplatbu" data-row="${id}" data-payment="${pid || ''}"><h2>${p ? 'Upravit platbu' : advance ? 'Záloha zaplacena' : 'Zapsat platbu'}</h2>
    ${p ? '' : h`<p class="paysum">${c.price === null ? '' : h`Cena <b>${kc(c.price)}</b>`}${c.payments.length ? h` Zaplaceno <b>${kc(CRM.paid(c))}</b>` : ''}${rest && c.payments.length ? h` Zbývá <b>${kc(rest)}</b>` : ''}</p>`}
    ${c.price === null && !p ? field('Cena zakázky v Kč (nepovinné, podle ní se pozná, kolik zbývá)', 'price', '', 'inputmode="numeric"') : ''}
    <div class="grid2">${field('Kolik zaplatil (Kč)', 'amount', p?.amount ?? (CRM.waitsDeposit(c) && CRM.depositAmount(c) ? CRM.depositAmount(c) - CRM.paid(c) : advance ? '' : rest || ''), 'inputmode="numeric" required')}${field('Datum', 'on', p?.on ?? today(), 'type="date" required')}</div>
    <fieldset class="pick"><legend>Jak</legend><div class="cats">${map(PAYS, (k, l) => h`<label><input type="radio" name="pay" value="${k}" required ${k === (p?.pay ?? (advance ? 'prevodem' : c.pay)) ? 'checked' : ''}><span>${l}</span></label>`)}</div></fieldset>
    ${field('Poznámka (nepovinné)', 'note', p?.note ?? (CRM.waitsDeposit(c) ? 'záloha' : ''), 'maxlength="200" placeholder="např. předem, doplatek"')}
    <div class="actions"><button class="btn primary">${p ? 'Uložit' : 'Zapsat platbu'}</button>${p ? h`<button type="button" class="btn danger" data-do="platbapryc" data-row="${id}" data-payment="${pid}">Smazat platbu</button>` : mailButton(c, 'Zapsat')}${closeBtn}</div></form>
    ${p || advance || !job || c.free ? '' : c.steps.zaplaceno ? (c.paidAuto ? '' : h`<p class="hint">Zakázka je ručně označená jako zaplacená. <button class="link" data-do="krokpryc" data-step="zaplaceno" data-row="${id}">Zrušit označení</button></p>`)
    : h`<form class="payalt" data-do="krok" data-step="zaplaceno" data-row="${id}"><p class="hint">Částky zapisovat nechcete? <button class="link">Jen označit jako zaplaceno</button>${c.payments.length ? '' : h` nebo <button type="button" class="link" data-do="zdarma" data-row="${id}">bez placení (záruka)</button>`}</p></form>`}</dialog>`, 'okno');
}

/** Záloha: částka nebo procento z ceny, číslo faktury z iDokladu a splatnost. */
function openDeposit(id, issue = false) {
  const c = CRM.find(S, id);
  const x = c.deposit;
  const percent = x ? x.percent : S.settings.deposit;
  popup(h`<dialog id="okno"><form data-do="ulozitzalohu" data-row="${id}"><h2>${issue ? 'Vystavit zálohu' : x ? 'Upravit zálohu' : 'Přidat zálohu'}</h2>
    ${c.price === null ? field('Cena zakázky v Kč (nepovinné)', 'price', '', 'inputmode="numeric" data-percent') : h`<p class="paysum">Cena <b>${kc(c.price)}</b></p>`}
    <div class="grid2">${field('Procento z ceny', 'percent', percent, `inputmode="numeric" data-percent data-price="${c.price ?? ''}" placeholder="např. 50"`)}${field('Částka zálohy (Kč)', 'amount', CRM.depositAmount({ price: c.price, deposit: x ?? { percent } }), 'inputmode="numeric"')}</div>
    ${field('Číslo faktury z iDokladu (nepovinné)', 'no', x?.no, 'maxlength="60"')}
    <div class="grid2">${field('Vystavená dne', 'issuedOn', x && !issue ? x.issuedOn : today(), 'type="date"')}${field('Splatnost', 'dueOn', x && !issue ? x.dueOn : today(S.settings.watch.splatnost), 'type="date"')}</div>
    <p class="hint">Fakturu vystavíte v iDokladu. Když ještě vystavená není, datum vystavení smažte a CRM ji připomene.</p>
    <div class="actions"><button class="btn primary">Uložit</button>${mailButton(c, 'Uložit')}${x ? h`<button type="button" class="btn danger" data-do="zrusitzalohu" data-row="${id}">Zrušit zálohu</button>` : ''}${closeBtn}</div></form></dialog>`, 'okno');
}
/** Na poptávce je záloha jen štítek, krok z ní bude až po převodu na zakázku. */
const needsDeposit = (c) => (c.section === 'poptavka' && c.deposit && !c.cancelled ? h`<span class="pill part">Potřeba záloha ${CRM.depositText(c)}</span>` : '');
/** Výše zálohy v procentech nebo korunách, nepovinná. Nová se předvyplní obvyklým procentem z Nastavení. */
const depositSum = (x) => h`<div class="depsum"><input name="depositsum" inputmode="numeric" value="${x ? x.percent ?? x.amount : S.settings.deposit}" placeholder="kolik (nepovinné)" aria-label="Výše zálohy, nepovinné"><select name="depositunit" aria-label="Jednotka zálohy">${options([['percent', '% z ceny'], ['amount', 'Kč']], x?.amount ? 'amount' : 'percent')}</select></div>`;
const depositFrom = (f) => ({ amount: null, percent: null, [text(f, 'depositunit')]: whole(f, 'depositsum', 'Výše zálohy') });
/** Potřeba zálohy ve formuláři záznamu. Vystavená nebo zaplacená se upravuje v Platbách. */
function depositField(c) {
  const x = c?.deposit;
  if (x && (x.issuedOn || CRM.depositState(c) === 'zaplacena')) return h`<p class="hint needdep">Záloha ${CRM.depositText(c)} už je ${CRM.depositState(c) === 'zaplacena' ? 'zaplacená' : 'vystavená'}. Upravíte ji v zakázce v části Platby.</p>`;
  return h`<div class="needdep"><input type="hidden" name="depositform" value="1"><label class="tickbox"><input type="checkbox" name="deposit" ${x ? 'checked' : ''}> Potřeba záloha</label>${depositSum(x)}</div>`;
}
/** Převod poptávky, která o záloze nic neříká: zeptá se, ať má zakázka krok Záloha hned od začátku. */
/** Kam poptávku převést, přímo ze seznamu. */
function openConvert(id) {
  popup(h`<dialog id="okno"><h2>Převést na zakázku: ${CRM.find(S, id).customer}</h2><p>Všechny údaje, produkty i fotky se přenesou a přidělí se číslo.</p>
    <div class="choices">${map(SECTIONS, (k, s) => (k === 'poptavka' ? '' : h`<button data-do="prevest" data-row="${id}" data-target="${k}">${icon(k)}${s.one}</button>`))}</div>${closeBtn}</dialog>`, 'okno');
}
const convertedText = (c, what) => h`${what}. Nové číslo je ${CRM.numberOf(c)}.${caseId() === c.id ? '' : h` <a class="link" href="#/z/${c.id}">Otevřít</a>`}`;
/** Krok z řádku se nejdřív zeptá, aby ho nepotvrdil překlik. */
function openSure(id, step) {
  const c = CRM.find(S, id);
  const name = stepName(c, step);
  popup(h`<dialog id="okno"><form data-do="rychle" data-row="${id}" data-step="${step}"><h2>Opravdu ${name.toLowerCase()}?</h2>
    <p><b>${c.customer}</b>, ${[`${SECTIONS[c.section].one.toLowerCase()} ${CRM.numberOf(c)}`, goods(c), c.address].filter(Boolean).join(', ')}</p>
    ${field('Kdy', 'date', c.plannedOn && c.plannedOn <= today() ? c.plannedOn : today(), 'type="date" required')}
    <div class="actions"><button class="btn primary" autofocus>Ano, ${name.toLowerCase()}</button><button type="button" class="btn" data-close>Zrušit</button></div></form></dialog>`, 'okno');
}
/** Zavolat zákazníkovi a rovnou zapsat, jak to dopadlo. */
function openCall(id) {
  const c = CRM.find(S, id);
  popup(h`<dialog id="okno"><div class="stack"><h2>Zavolat: ${c.customer}</h2>${c.description ? h`<p>${c.description}</p>` : ''}
    ${c.phone ? h`<a class="btn callnum" href="${phoneLink(c)}">${icon('telefon')}${c.phone}</a>` : h`<p class="warnbox">U poptávky chybí telefon. <a href="#/z/${id}/upravit">Doplnit</a></p>`}
    <p class="hint">Jak to dopadlo?</p>
    <div class="actions"><button class="btn primary" data-do="osloveno" data-row="${id}" data-next="1">${icon('kalendar')}Domluvit zaměření</button><button class="btn" data-do="osloveno" data-row="${id}">Jen kontaktován</button><button type="button" class="btn" data-close>Nedovolal jsem se</button></div></div></dialog>`, 'okno');
}
function askDeposit(c, target) {
  popup(h`<dialog id="okno"><form data-do="prevestzaloha" data-row="${c.id}" data-target="${target}"><h2>Bude potřeba záloha?</h2><p>${SECTIONS[target].one} pro <b>${c.customer}</b>. Výši můžete nechat prázdnou a doplnit později.</p>
    ${depositSum(null)}
    <div class="actions"><button class="btn primary">Ano, se zálohou</button><button type="button" class="btn" data-do="prevest" data-row="${c.id}" data-target="${target}" data-nodeposit="1">Ne, bez zálohy</button>${closeBtn}</div></form></dialog>`, 'okno');
}
/** Krok zálohy na ose, jen u zakázek, které ji mají. */
function depositStep(c) {
  const state = CRM.depositState(c);
  if (!state) return '';
  const done = state === 'zaplacena';
  const day = c.deposit.dueOn;
  return axisStep('zaloha', done ? 'on' : CRM.turn(c).step === 'zaloha' ? 'now' : '', 'Záloha', done ? d(CRM.depositPaidOn(c)) : state === 'nova' ? 'Vystavit' : day ? `Do ${Number(day.slice(8))}. ${Number(day.slice(5, 7))}.` : 'Čeká',
    h`${done ? h`data-deposit="${c.id}"` : state === 'nova' ? h`data-issue="${c.id}"` : h`data-advance="${c.id}"`} ${c.cancelled ? 'disabled' : ''}`, `Záloha ${CRM.depositText(c)}`);
}

/** Ukazatel servisu. Díl se ukáže, jen když se na něj čeká. */
function serviceFlow(c) {
  const now = CRM.serviceState(c);
  const waits = CRM.waitsPart(c);
  const { step } = CRM.turn(c);
  const cell = (k, tone, small, attrs) => axisStep(k === 'vyreseno' ? 'hotovo' : k, tone !== 'on' && (k === step || tone === 'next') ? 'now' : tone, CRM.SERVICE[k], small, h`${attrs || raw('disabled')} ${c.cancelled ? 'disabled' : ''}`);
  return h`${cell('novy', now === 'novy' ? 'next' : 'on', d(c.receivedOn))}
    ${cell('plan', now === 'plan' ? 'next' : now === 'znovu' ? 'part' : now === 'vyreseno' && (c.plannedOn || c.extra.length) ? 'on' : '', c.plannedOn ? d(c.plannedOn) : now === 'znovu' ? 'Nový termín' : now === 'novy' ? 'Vybrat termín' : '', now === 'vyreseno' ? '' : h`data-plan="${c.id}"`)}
    ${waits ? cell('dil', 'part', CRM.toOrder(c) ? 'Neobjednáno' : c.complaints.some(CRM.blocks) ? 'Reklamace' : 'Objednáno', CRM.toOrder(c) ? h`data-orders="${c.id}"` : h`data-delivery="${c.id}"`) : ''}
    ${cell('vyreseno', now === 'vyreseno' ? 'on' : '', now === 'vyreseno' ? d(c.steps.montaz) : '', h`data-solve="${c.id}"`)}`;
}

/** Aktuální krok jednou větou: co se má stát a co je k tomu potřeba vědět. */
function nowText(c, { who, what, step }) {
  const box = (title, ...parts) => h`<b>${title}</b><p>${parts.filter(Boolean).map((x) => (/[.:]$/.test(x) ? x.replace(/\.+$/, '.') : `${x}.`)).join(' ')}</p>`;
  const crew = people(c).map((u) => u.name).join(', ');
  if (who === 'plan') return box(`${KINDS[CRM.kindOf(c)]}: ${dayName(c.plannedOn)}${c.plannedTime ? ` v ${c.plannedTime}` : ''}`, crew ? `Jede ${crew}.` : 'Zatím bez montéra.', c.address);
  if (who === 'dodavatel') {
    const swaps = c.complaints.filter(CRM.blocks);
    const list = c.purchases.filter((p) => p.orderedOn && !p.arrivedOn && !p.stornoOn);
    const bill = list.some((p) => !CRM.invoiced(p));
    return box(step === 'dil' && (list.length || !swaps.length) ? 'Čeká se na díl' : !list.length && swaps.length ? 'Čeká se na reklamovaný kus' : `Čeká se na zboží${bill ? ' a fakturu' : ''}`,
      ...list.map((p) => { const late = p.dueOn && p.dueOn < today(); return `${supplierName(p.supplier)}: objednáno ${d(p.orderedOn)}${p.dueOn ? `, slíbeno ${d(p.dueOn)}${late ? `, ${daysSince(p.dueOn)} po termínu` : ''}` : ''}.`; }),
      swaps.length ? `Reklamace: ${[...new Set(swaps.map((x) => `${x.name}, ${supplierName(x.supplier)}`))].join('; ')}.` : '', c.plannedOn ? `${KINDS[CRM.kindOf(c)]} je domluvená na ${d(c.plannedOn)}` : '');
  }
  if (who === 'zakaznik') {
    if (step === 'nabidka') return box('Čeká se na odpověď na nabídku', `Odeslaná ${d(c.steps.nabidka)}${c.price === null ? '' : `, cena ${kc(c.price)}`}.`);
    if (step === 'zaloha') return box('Čeká se na zálohu', `${CRM.depositText(c)}${c.deposit.no ? `, faktura ${c.deposit.no}` : ''}${c.deposit.dueOn ? `, splatná ${d(c.deposit.dueOn)}` : ''}.`);
    const due = CRM.invoiceDue(S, c);
    return box(CRM.partPaid(c) ? 'Čeká se na doplacení' : 'Čeká se na zaplacení', c.invoiceNo ? `Faktura ${c.invoiceNo}${due ? `, splatná ${d(due)}` : ''}.` : '', CRM.rest(c) ? `Zbývá ${kc(CRM.rest(c))}.` : '');
  }
  if (step === 'zaloha') return box(what, CRM.depositText(c) ? `Záloha ${CRM.depositText(c)}.` : 'Výše zálohy zatím není určená.');
  if (step === 'objednano' || (step === 'dil' && c.purchases.some(CRM.pending))) return box(what, c.purchases.filter(CRM.pending).map((p) => `${supplierName(p.supplier)}: ${goods({ items: CRM.itemsOf(c, p) }) || 'bez přiřazených produktů'}.`).join(' '), c.items.some((i) => !i.supplier) ? 'U části produktů chybí dodavatel.' : '');
  if (CRM.comesBack(c)) return box(what, c.again?.note ? `Zbývá: ${c.again.note}` : 'Práce se minule nedokončila.');
  if (c.plannedOn && !CRM.planDone(c)) return box(what, `Termín byl ${d(c.plannedOn)}`, crew);
  if (step === 'termin') return box(what, 'Zboží je na skladě.');
  if (what === 'Vystavit fakturu') return box(what, `Hotovo ${d(c.steps.montaz)}`, c.price === null ? '' : `Cena ${kc(c.price)}.`);
  if (step === 'nabidka') return box(what, `Zaměřeno ${d(c.steps.zamereno)}`);
  return box(what, `Přijato ${d(c.receivedOn)}`, c.phone && `Telefon ${c.phone}.`);
}

function pageDetail(c) {
  const idle = c.section === 'poptavka' || c.cancelled; // zatím se neobjednává, nic nechybí
  const job = c.section !== 'poptavka';
  const steps = STEPS[c.section];
  const repair = c.section === 'servis';
  const next = CRM.nextStep(c);
  const client = customerOf(c);
  const others = client.cases.length - 1; // další záznamy zákazníka jsou v jeho kartě, tady jen počet
  const due = CRM.serviceDue(S, c);
  const follow = S.cases.find((x) => x.id === c.serviceNext && !x.deleted && !x.cancelled);
  const userName = (id) => S.users.find((u) => u.id === id)?.name ?? '';
  const notes = notesOf(c);
  const loose = c.photos.filter((p) => !p.item).length;
  const info = (label, value, empty = '–') => h`<div><dt>${label}</dt><dd>${value || h`<span class="none">${empty}</span>`}</dd></div>`;
  const panes = {
    nakup: ['Objednávky', c.purchases.length, h`${c.purchases.length ? h`<div class="orders"><div class="or th"><span>Dodavatel a produkty</span><span>Objednáno</span><span>Dodání</span><span>Faktura (FAP)</span></div>
        ${c.purchases.map((p) => h`<div class="or"><div><b>${supplierName(p.supplier)}</b><small>${goods({ items: CRM.itemsOf(c, p) }) || 'bez přiřazených produktů'}</small>${p.note ? h`<small class="note">${p.note}</small>` : ''}</div><span>${p.orderedOn ? tick(1, h`<button class="link" data-orders="${c.id}" title="Změnit nebo zrušit">${d(p.orderedOn)}</button>`) : idle || c.steps.montaz ? h`<span class="none">${idle ? 'ne' : 'nezapsáno'}</span>` : tick(0, 'zatím ne')}</span><span>${p.stornoOn ? 'objednávka zrušená' : p.arrivedOn ? tick(1, h`<button class="link" data-delivery="${c.id}" title="Změnit nebo zrušit">${d(p.arrivedOn)}</button>`) : (!p.orderedOn && !c.steps.montaz) || c.cancelled ? h`<span class="none">zatím ne</span>` : h`${c.steps.montaz ? h`<span class="none">nezapsáno</span>` : tick(0, p.dueOn ? `slíbeno ${d(p.dueOn)}` : 'čeká se')} <button class="btn small primary" data-delivery="${c.id}">Dorazilo</button>`}</span><span>${CRM.invoiced(p) ? tick(1, p.invoiceNo ? h`<a href="${href('faktury', { dod: p.supplier, fa: p.invoiceNo })}">${p.invoiceNo}</a> z ${invoiceDay(c, p)}` : h`přišla ${invoiceDay(c, p)}`) : (!p.orderedOn && !c.steps.montaz) || idle || p.stornoOn ? h`<span class="none">zatím ne</span>` : tick(0, 'čeká se')}</span>
          <span class="oracts">${c.cancelled ? '' : CRM.pending(p) && !c.steps.montaz ? h`<button class="btn small primary" data-orders="${c.id}">Objednat</button>` : CRM.invoiced(p) ? '' : h`<button class="btn small" data-invoice="${p.id}" data-row="${c.id}">Zadat fakturu</button>`}${canComplain(c) ? h`<button class="quiet" data-complain="${c.id}" data-purchase="${p.id}">Reklamovat</button>` : ''}<button class="edit" data-open="nakup-${p.id}" aria-label="Upravit objednávku" title="Upravit">${icon('upravit')}</button></span></div>${purchaseForm(c, p)}`)}</div>` : c.items.length ? '' : h`<p class="empty">Zakázka zatím nemá žádný produkt. Přidejte ho a vyberte u něj dodavatele, objednávka se tu objeví sama.</p><button class="btn small primary" data-open="produkt-novy">${icon('plus')}Přidat produkt</button>`}
      ${c.items.some((i) => !i.supplier) ? h`<div class="near choose"><p>Bez dodavatele: <b>${goods({ items: c.items.filter((i) => !i.supplier) })}</b></p><button class="btn small primary" data-orders="${c.id}">Vybrat dodavatele</button></div>` : ''}
      <p class="other">Objednáváte něco, co není v produktech? <button class="link" data-open="nakup-novy">Zapsat objednávku bez produktu</button></p>${purchaseForm(c)}`],
    fotky: ['Fotky', loose, h`${[['pred', 'Před'], ['po', 'Po'], ['', 'Ostatní']].map(([k, l]) => h`<div class="phase"><b>${l}</b>${photosHtml(c, 0, k)}</div>`)}`],
    historie: ['Poznámky a historie', notes.length, h`<form class="notebox" data-do="poznamka"><textarea name="text" rows="2" required maxlength="3000" aria-label="Nová poznámka" placeholder="Napište poznámku pro ostatní"></textarea><button class="btn">Přidat</button></form>
      <ul class="events">${c.events.map((ev) => h`<li class="${ev.kind}"><p class="text">${ev.text}</p>${changes(ev)}<small>${userName(ev.user)}, ${d(ev.at)} ${ev.at.slice(11)}</small></li>`)}</ul>`],
  };
  const closed = Boolean(CRM.closedOn(c));
  const visits = CRM.visits(c);
  const origin = S.cases.find((x) => x.id === c.origin && !x.deleted);
  const claims = claimsOf(c).sort(byUrgency);
  const ordered = c.purchases.filter((p) => p.orderedOn && !p.arrivedOn);
  const turn = CRM.turn(c);
  const current = turn.step || next; // políčko, na které míří rozbalený krok
  const stepCell = (k) => {
    const open = h`${stepOpener(c, k)} ${c.cancelled ? 'disabled' : ''}`;
    if (k === 'termin' && CRM.comesBack(c) && !c.cancelled) return axisStep(k, 'now', SHORT[k], 'Nový termín', open, 'Nedokončeno, domluvit nový termín');
    const some = CRM.partial(c, k);
    const on = c.steps[k] && !some;
    const share = some && k === 'zaplaceno' && c.price ? `${Math.floor((CRM.paid(c) / c.price) * 100)} %` : some;
    return axisStep(k, on ? 'on' : [some && 'part', k === current && 'now'].filter(Boolean).join(' '), k === 'fav' && on ? 'Vyfakturováno' : SHORT[k] ?? steps[k], some ? share : on ? d(c.steps[k]) : k === current ? 'Teď' : c.free && ['fav', 'zaplaceno'].includes(k) ? 'Neplatí se' : '', open, some ? `${steps[k]}: zatím ${some}` : steps[k]);
  };
  // Vyřízeno se neodškrtává, potvrdí se samo po montáži a zaplacení.
  const closing = job && !repair ? axisStep('hotovo', c.steps.dokonceno ? 'on' : '', 'Vyřízeno', d(c.steps.dokonceno), h`data-do="vyrizeno" data-row="${c.id}" ${c.cancelled ? 'disabled' : ''}`, c.steps.dokonceno || c.cancelled ? 'Vyřízeno' : `Potvrdí se samo. Chybí ${CRM.lacks(c)}`) : '';
  const regular = h`<section class="card"><h2>Pravidelný servis</h2>${follow ? h`<p>Pokračuje v servisu <a href="#/z/${follow.id}">${CRM.numberOf(follow)}</a>.</p>` : h`<p class="${c.serviceEvery ? '' : 'none'}">${c.serviceEvery ? `${EVERY[c.serviceEvery]}, ${due ? `příště ${d(due)}` : 'počítá se od montáže'}` : 'Nehlídá se'}</p>
      <div class="cardacts"><button class="btn small" data-open="interval">${c.serviceEvery ? 'Změnit' : 'Nastavit'}</button>${due ? h`<button class="btn small" data-do="novyservis" data-row="${c.id}">Založit servis</button>` : ''}</div>`}</section>`;
  // Nahoře je jediné hlavní tlačítko, zbylé jsou v okně Možnosti.
  const complainBtn = canComplain(c) ? h`<button class="btn" data-complain="${c.id}">${icon('reklamace')}Reklamovat</button>` : '';
  const again = h`<button class="btn" data-plan="${c.id}" data-install="${repair ? '' : 1}">${icon('kalendar')}Domluvit nový termín</button>`;
  const actions = [];
  const planBtn = (text) => h`<button class="btn" data-plan="${c.id}">${icon('kalendar')}${text}</button>`;
  if (!c.cancelled && !job) {
    if (turn.who === 'my' && turn.step === 'zamereno' && !c.plannedOn) actions.push(planBtn('Naplánovat zaměření'));
    if (next) actions.push(h`<button class="btn" ${stepOpener(c, next === 'kontakt' && c.plannedOn ? 'zamereno' : next)}>${icon('check')}${steps[next === 'kontakt' && c.plannedOn ? 'zamereno' : next]}</button>`);
  }
  if (!c.cancelled && !job) actions.push(h`<button class="btn" data-open="prevest">${icon('sipka')}Převést na zakázku</button>`);
  else if (!c.cancelled && repair) {
    const solve = h`<button class="btn" data-solve="${c.id}">${icon('check')}Vyřešeno</button>`;
    const unsent = c.complaints.find((x) => !x.own && CRM.complaintState(x) === 'neodeslano');
    if (unsent && !c.steps.montaz) actions.push(h`<button class="btn" data-claimmail="${unsent.id}" data-row="${c.id}">${icon('mail')}Napsat dodavateli</button>`);
    if (c.steps.montaz) { if (CRM.toInvoice(c)) actions.push(h`<button class="btn" data-step-row="${c.id}" data-step-key="fav">${icon('check')}Faktura vystavena</button>`); }
    else if (CRM.toOrder(c)) actions.push(h`<button class="btn" data-orders="${c.id}">${icon('mail')}Objednat díl</button>`, solve);
    else if (CRM.waitsPart(c)) actions.push(h`<button class="btn" data-delivery="${c.id}">Díl dorazil</button>`, solve);
    else actions.push(...(CRM.comesBack(c) ? [again] : c.plannedOn ? [] : [planBtn('Naplánovat')]), solve, h`<button class="btn" data-part="${c.id}">Čeká na díl</button>`);
  } else if (!c.cancelled) {
    if (CRM.comesBack(c)) actions.push(again);
    if (CRM.depositDue(c) && !c.steps.objednano) actions.push(h`<button class="btn" data-issue="${c.id}">Vystavit zálohu</button>`);
    if (next === 'objednano' && CRM.depositState(c) === 'vystavena') actions.push(h`<button class="btn" data-advance="${c.id}">${icon('check')}Záloha zaplacena</button>`);
    if (next !== 'objednano' && CRM.toOrder(c)) actions.push(h`<button class="btn" data-orders="${c.id}">${icon('mail')}Objednat zbývající</button>`);
    if (turn.who === 'dodavatel') actions.push(h`<button class="btn" data-delivery="${c.id}">${icon('check')}Zboží dorazilo</button>`);
    if (next === 'zamereno' && !c.plannedOn) actions.push(planBtn('Naplánovat zaměření'));
    if (next && !(next === 'termin' && CRM.comesBack(c)) && !(next === 'dorazilo' && turn.who === 'dodavatel')) actions.push(h`<button class="btn" ${stepOpener(c, next)}>${next === 'objednano' ? h`${icon('mail')}Objednat u dodavatele` : next === 'zaplaceno' ? 'Zapsat platbu' : next === 'termin' ? h`${icon('kalendar')}Naplánovat montáž` : next === 'fap' ? 'Přišla faktura dodavatele' : h`${icon('check')}${steps[next]}`}</button>`);
  }
  // Aktuální krok je rozbalený pod osou i s tlačítky. Co se tam nevejde, je v okně Možnosti.
  // Štítek v hlavičce vede na kartu reklamace níž.
  const openOnes = claims.filter((r) => !r.path.over).length;
  const claimMark = openOnes ? h`<button class="rek" data-jump="reklamacedod" title="Ukázat reklamaci">${icon('reklamace')}Reklamace</button>` : c.claim ? h`<span class="pill done">Reklamace</span>` : '';
  const inPanel = turn.who ? 3 : 1;
  const more = c.plannedOn && CRM.kindOf(c) !== 'zamereni';
  const what = !job ? 'poptávku' : repair ? 'servis' : 'zakázku';
  const mainBtn = actions.length ? raw(actions[0].s.replace('class="btn"', 'class="btn primary"')) : '';
  return [closed ? 'vyrizene' : c.section, h`<header class="casehead"><div class="ch-top"><div>
      <p class="crumb">${closed ? h`<a href="${listHref('vyrizene')}">Vyřízené</a> / ` : ''}<a href="${listHref(SECTIONS[c.section].path)}">${SECTIONS[c.section].label}</a> / <b>${CRM.numberOf(c)}</b> ${job && c.inqSeq ? `z poptávky ${CRM.formatNumber('poptavka', c.inqYear, c.inqSeq)}` : ''}</p>
      <h1>${c.customer}</h1><p class="meta">${turnTag(turn.who)}${pill(c)}<span>${icon(c.category)}${catLabel(c)}</span>${claimMark}${needsDeposit(c)}</p></div>${moneyHead(c)}
    <div class="actions">${turn.who ? '' : mainBtn}<button class="btn" data-open="dalsi">Možnosti</button></div></div>
    ${repair ? h`<ol class="flow few">${serviceFlow(c)}</ol>`
    : h`<ol class="flow ${job ? 'many' : 'few'}">${Object.keys(steps).map((k) => h`${k === 'objednano' ? depositStep(c) : ''}${stepCell(k)}`)}${closing}</ol>`}${turn.who ? h`<section class="nowbox" aria-label="Aktuální krok"><div>${nowText(c, turn)}</div><div class="actions">${mainBtn}${actions.slice(1, inPanel)}</div></section>` : ''}</header>
  ${repair ? '' : map(steps, (k, l) => (['termin', 'objednano', 'dorazilo', 'zaplaceno'].includes(k) ? '' : stepDialog(c, k, l)))}
  <div class="detail"><aside>
    ${openCard(c, 'zakaznik', 'Zákazník', c.phone || c.address, h`<dl class="info">
      ${info('Telefon', c.phone && h`<a href="${phoneLink(c)}">${c.phone}</a>`)}
      ${info('Adresa', c.address && h`<a target="_blank" rel="noopener noreferrer" href="${mapLink(c)}">${c.address}</a>`)}
      ${c.email ? info('E-mail', c.email) : ''}${c.contact ? info('Kontakt', c.contact) : ''}</dl>
      <div class="cardacts"><button class="btn small" data-mail="${c.plannedOn && !CRM.planDone(c) ? KIND_MAIL[CRM.kindOf(c)] : 'volny'}" data-row="${c.id}" title="Napsat e-mail">${icon('mail')}E-mail</button><a class="btn small" data-card href="${customerHref(client.key)}" title="${others ? `Další záznamy zákazníka: ${others}` : 'Karta zákazníka'}">Karta zákazníka${others ? h`<small class="cnt">${others}</small>` : ''}</a></div>`)}
    ${openCard(c, 'realizace', 'Realizace', c.plannedOn ? `${d(c.plannedOn)}${c.plannedTime ? ` v ${c.plannedTime}` : ''}` : 'bez termínu', h`<dl class="info">
      ${info('Termín', c.plannedOn && `${dayName(c.plannedOn)}${c.plannedTime ? ` v ${c.plannedTime}` : ''}${c.plannedHours ? `, ${String(c.plannedHours).replace('.', ',')} h` : ''}`, 'zatím není')}
      ${info('Montéři', c.users.length && h`<span class="crew">${people(c).map((u) => h`<span>${badge(u)}${u.name}</span>`)}</span>`, 'nikdo')}
      ${info('Dodavatel', [...new Set(c.purchases.map((p) => supplierName(p.supplier)))].join(', '), 'zatím není')}
      ${c.invoiceNo ? info('Naše faktura', c.invoiceNo) : ''}${origin ? info('Zakázka', h`<a href="#/z/${origin.id}">${CRM.numberOf(origin)}</a>`) : ''}${repair && c.steps.fav ? info('Vyfakturováno', h`<button class="link" data-step-row="${c.id}" data-step-key="fav">${d(c.steps.fav)}</button>`) : ''}${info('Přijato', d(c.receivedOn))}</dl>
      ${visits.length > 1 || visits.some((v) => v.visitDone) ? h`<div class="visits"><b>Všechny termíny</b>${visits.map((v) => h`<div><span>${d(v.plannedOn)} ${v.plannedTime} <small>${KINDS[CRM.kindOf(v)].toLowerCase()}</small> ${people(v).map(badge)}</span>${v.unfinished ? h`<span class="pill part">Nedokončeno</span>${c.steps.montaz ? '' : h`<button class="link" data-do="navstevazpet" data-visit="${v.visit}">Vrátit</button>`}` : CRM.planDone(v) ? h`<span class="pill done">Hotovo</span>` : h`<button class="link" data-plan="${c.id}" data-visit="${v.visit || ''}">Změnit</button>`}</div>`)}</div>` : ''}${clashNote(c)}
      ${c.cancelled || CRM.planDone(c) ? '' : h`<div class="cardacts"><button class="btn small" data-plan="${c.id}">${icon('kalendar')}${c.plannedOn ? 'Změnit termín' : 'Naplánovat'}</button>${more ? h`${c.plannedOn <= today() ? h`<button class="btn small" data-unfinished="${c.id}">Nedokončeno</button><details class="dots"><summary aria-label="Další možnosti termínu" title="Další možnosti termínu">${DOTS}</summary><div><button class="narrow" data-unfinished="${c.id}">Nedokončeno</button><button data-plan="${c.id}" data-visit="novy">Přidat další den</button></div></details>` : h`<button class="btn small" data-plan="${c.id}" data-visit="novy">Další den</button>`}` : ''}</div>`}`, { id: 'termin' })}
  </aside><div>
    ${c.cancelled && (c.cancelReason || ordered.length) ? h`<section class="card brief"><p class="text"><b>Zrušeno</b>${c.cancelReason || 'bez důvodu'}</p>${CRM.toStorno(c).length ? h`<p class="warnbox">Objednávka u dodavatele ještě platí: ${CRM.toStorno(c).map((p) => supplierName(p.supplier)).join(', ')}</p>` : ''}${ordered.length ? h`<button class="btn small" data-storno="${c.id}">Objednávky u dodavatelů</button>` : ''}</section>` : ''}
    ${c.description || notes.length ? h`<section class="card brief">${c.description ? h`<p class="text"><b>${c.section === 'servis' ? 'Závada' : 'Požadavek'}</b>${c.description}</p>` : ''}
      ${notes.length ? h`<div class="notes"><b>${notes.length > 1 ? 'Poznámky' : 'Poznámka'}</b><div>${noteList(c)}</div></div>` : ''}</section>` : ''}
    ${claims.length ? openCard(c, 'reklamace', 'Reklamace', openOnes ? `otevřené: ${openOnes}` : 'vyřešeno', claims.map((r) => claimLine(r)), { cls: `complaints ${openOnes ? 'hot' : ''}`, id: 'reklamacedod', acts: canComplain(c) ? h`<button class="btn small" data-complain="${c.id}">${icon('plus')}Další</button>` : '' }) : ''}
    ${goodsCard(c)}
      ${job || c.purchases.length ? fold(c, 'nakup', 'Objednávky', ordersSum(c)[0], panes.nakup[2], false, ordersSum(c)[1]) : ''}
      ${job ? fold(c, 'platby', 'Platby', paymentsSum(c)[0], paymentsCard(c), false, paymentsSum(c)[1]) : ''}
      ${fold(c, 'fotky', 'Fotky', loose || 'zatím žádné', panes.fotky[2])}
      ${job && !c.cancelled ? fold(c, 'servis', 'Pravidelný servis', follow ? CRM.numberOf(follow) : c.serviceEvery ? `${EVERY[c.serviceEvery]}${due ? `, příště ${d(due)}` : ''}` : 'nehlídá se', regular) : ''}
      ${fold(c, 'historie', 'Poznámky a historie', notes.length ? `poznámky: ${notes.length}` : '', panes.historie[2])}
  </div></div>
  <dialog id="interval"><form data-do="interval"><h2>Pravidelný servis</h2><label class="f"><span>Jak často</span><select name="every"><option value="0">Nehlídat</option>${options(Object.entries(EVERY), c.serviceEvery || 12)}</select></label>
    ${field('Příští servis (nepovinné)', 'on', c.serviceOn, 'type="date"')}<p class="hint">Bez data se počítá od montáže nebo posledního servisu. Měsíc předem se servis objeví v přehledu.</p><div class="actions"><button class="btn primary">Uložit</button>${closeBtn}</div></form></dialog>
  <dialog id="prevest"><h2>${job ? 'Přesunout do jiné sekce' : 'Kam poptávku převést?'}</h2><p>${job ? 'Záznam dostane nové číslo. Všechny údaje zůstanou.' : 'Všechny údaje, produkty i fotky se přenesou a přidělí se číslo.'}</p>
    <div class="choices">${map(SECTIONS, (k, s) => (k === 'poptavka' || k === c.section ? '' : h`<button data-do="prevest" data-target="${k}">${icon(k)}${s.one}</button>`))}</div>${closeBtn}</dialog>
  <dialog id="dalsi" class="menu"><header><h2>Možnosti</h2><button type="button" class="mx" data-close aria-label="Zavřít" title="Zavřít">×</button></header>
    <div>${actions.slice(inPanel).map((a) => (a.s.includes('<svg') ? a : raw(a.s.replace('>', `>${icon('check').s}`))))}<a class="btn" href="#/z/${c.id}/upravit">${icon('upravit')}Upravit údaje</a>
      ${job ? h`<button class="btn" data-open="prevest">${icon('sipka')}Přesunout do jiné sekce</button>` : ''}${complainBtn}
      ${job && !repair && !c.steps.zaplaceno ? h`<button class="btn" data-do="zdarma" data-row="${c.id}">${icon('penize')}<span>${c.free ? 'Zakázka se bude platit' : 'Bez placení'}${c.free ? '' : h`<small>Například záruka</small>`}</span></button>` : ''}</div>
    <div>${c.cancelled ? h`<form data-do="zrusit"><button class="btn">${icon('check')}Obnovit ${what}</button></form>` : h`<button class="btn" data-open="zruseni">${icon('zakaz')}<span>Zrušit ${what}${job ? '' : h`<small>Zákazník odmítl nebo už nemá zájem</small>`}</span></button>`}
      <button class="btn danger" data-do="smazat" data-confirm="Přesunout záznam do koše?">${icon('kos')}Smazat záznam</button></div></dialog>
  ${c.cancelled ? '' : h`<dialog id="zruseni"><form data-do="zrusit"><h2>Zrušit ${what} ${CRM.numberOf(c)}?</h2><p><b>${c.customer}</b>. Obnovit to můžete kdykoli v Možnostech.</p>
    ${ordered.length ? h`<p class="warnbox">Zboží už je objednané (${ordered.map((p) => supplierName(p.supplier)).join(', ')}). Po zrušení nabídneme i zrušení objednávky.</p>` : ''}
    <fieldset class="pick"><legend>Důvod (nepovinné)</legend><div class="cats">${['', ...CRM.LOST].map((x) => h`<label><input type="radio" name="why" value="${x}" ${x ? '' : 'checked'}><span>${x || 'Bez důvodu'}</span></label>`)}</div></fieldset>
    ${field('Upřesnění (nepovinné)', 'reason', '', 'maxlength="300"')}
    <div class="actions"><button class="btn primary">Zrušit ${what}</button><button type="button" class="btn" data-close>Nechat jak je</button></div></form></dialog>`}`];
}

function pageSettings() {
  const userDlg = (u) => h`<dialog id="clovek-${u?.id ?? 'novy'}"><form data-do="clovek" data-row="${u?.id ?? ''}"><h2>${u?.name ?? 'Přidat člověka'}</h2>${field('Jméno', 'name', u?.name, 'required maxlength="80"')}
    <div class="grid2">${field('Písmeno', 'mark', u?.mark, 'maxlength="2" placeholder="např. B"')}${field('Barva', 'color', u?.color ?? '#3d5a80', 'type="color"')}</div>
    <label class="tickbox"><input type="checkbox" name="installer" ${u?.installer ?? true ? 'checked' : ''}> Montér, jde přiřadit k zakázce</label>
    ${u ? h`<label class="tickbox"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Aktivní</label>` : ''}<div class="actions"><button class="btn primary">Uložit</button>${closeBtn}</div></form></dialog>`;
  const supDlg = (s) => h`<dialog id="dodavatel-${s?.id ?? 'novy'}"><form data-do="dodavatel" data-row="${s?.id ?? ''}"><h2>${s?.name ?? 'Přidat dodavatele'}</h2>${field('Název', 'name', s?.name, 'required maxlength="80"')}
    <div class="grid2">${field('Telefon', 'phone', s?.phone, 'type="tel"')}${field('E-mail', 'email', s?.email, 'type="email"')}</div>${field('Poznámka', 'note', s?.note)}
    ${s ? h`<label class="tickbox"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Nabízet při výběru</label>` : ''}<div class="actions"><button class="btn primary">Uložit</button>${closeBtn}</div></form></dialog>`;
  const formDlg = (x) => h`<dialog id="formular-${x?.id ?? 'novy'}" class="wide"><form data-do="formular" data-row="${x?.id ?? ''}"><h2>${x?.name ?? 'Přidat typ výrobku'}</h2>
    <div class="grid2">${field('Název', 'name', x?.name, 'required maxlength="80"')}<label class="f"><span>Kategorie</span><select name="category"><option value="">Podle zakázky</option>${options(Object.entries(CATEGORIES), x?.category)}</select></label></div>
    <label class="f"><span>Údaje, každý na vlastním řádku</span><textarea name="fields" rows="9">${raw('\n')}${x?.fields}</textarea></label>
    <p class="hint"><b>*</b> znamená povinný údaj. Za dvojtečku napište možnosti oddělené svislou čárou, třeba „Ovládání *: vlevo | vpravo“. Údaj s „(mm)“ bude číslo.</p>
    <div class="actions"><button class="btn primary">Uložit</button>${x ? h`<button type="button" class="btn danger" data-do="formularpryc" data-row="${x.id}" data-confirm="Smazat tento typ výrobku? Zaměřené údaje u zakázek zůstanou.">Smazat</button>` : ''}${closeBtn}</div></form></dialog>`;
  const trash = S.cases.filter((c) => c.deleted);
  const { last, lastYear, yearly } = S.settings;
  return ['nastaveni', h`<div class="head"><h1>Nastavení</h1></div><div class="cols even"><div>
    <section class="card"><h2>Kdo teď s CRM pracuje</h2><p>Podle toho se podepisuje historie a vybírá „Moje“ v přehledu. Ve zkušební verzi se nikdo nepřihlašuje.</p>
      <form data-do="ja" data-auto><select name="me" aria-label="Kdo pracuje">${options(S.users.filter((u) => u.active).map((u) => [u.id, u.name]), S.me)}</select></form></section>
    <section class="card"><div class="cardhead"><h2>Lidé a montéři</h2><button class="btn" data-open="clovek-novy">${icon('plus')}Přidat</button></div>
      ${S.users.map((u) => h`<div class="line ${u.active ? '' : 'off'}">${badge(u)}<div><b>${u.name}</b><small>${[u.installer && 'montér', !u.active && 'neaktivní'].filter(Boolean).join(', ')}</small></div><button class="link" data-open="clovek-${u.id}">Upravit</button></div>${userDlg(u)}`)}${userDlg()}</section>
    <section class="card"><h2>Číslování</h2><p>Poslední čísla použitá na papíře v roce ${lastYear}. Nové záznamy pokračují dalším volným číslem.</p>
      <form data-do="cisla"><div class="grid3">${field('Zakázky', 'zakazka', last.zakazka, 'inputmode="numeric"')}${field('Hörmann', 'horrman', last.horrman, 'inputmode="numeric"')}${field('Servis', 'servis', last.servis, 'inputmode="numeric"')}</div>
        <label class="tickbox"><input type="checkbox" name="yearly" ${yearly ? 'checked' : ''}> Zakázky číslovat každý rok znovu od 1</label><button class="btn">Uložit</button></form></section>
    <section class="card"><div class="cardhead"><h2>Co se zaměřuje</h2><button class="btn" data-open="formular-novy">${icon('plus')}Přidat</button></div><p class="hint">Údaje, které CRM při zaměření u výrobku vyžaduje. Šířka a výška jsou povinné vždy.</p>
      ${S.settings.forms.map((x) => h`<div class="line"><div><b>${x.name}</b><small>${CRM.parseFields(x.fields).map((y) => y.label).join(', ')}</small></div><button class="link" data-open="formular-${x.id}">Upravit</button></div>${formDlg(x)}`)}${formDlg()}</section>
    <section class="card"><h2>Zálohy</h2><p>Obvyklá výše zálohy se předvyplní, kdykoli zálohu přidáte. U každé zakázky ji můžete změnit.</p>
      <form data-do="obvyklazaloha"><div class="grid2">${field('Obvyklá záloha v % z ceny', 'deposit', S.settings.deposit, 'inputmode="numeric" placeholder="např. 50"')}</div><button class="btn">Uložit</button></form></section>
    <section class="card"><h2>Hlídání a kalendář</h2><p>Po kolika dnech se má záznam objevit v přehledu pod „Nezapomeňte“.</p>
      <form data-do="hlidani"><div class="grid2">${[['ozvat', 'Poptávka bez odezvy'], ['beznabidky', 'Kontaktováno, chybí nabídka'], ['nabidka', 'Nabídka bez odpovědi'], ['objednat', 'Zaměřeno, neobjednáno'], ['dodani', 'Objednané zboží nedorazilo'], ['termin', 'Připraveno, chybí termín'], ['fakturovat', 'Hotovo, nevyfakturováno'], ['reklamace', 'Dodavatel neodpověděl na reklamaci'], ['lhuta', 'Kolik dní před lhůtou reklamace'], ['splatnost', 'Splatnost faktury']].map(([k, l]) => field(l, k, S.settings.watch[k], 'inputmode="numeric" required'))}</div>
        <label class="f"><span>Obvyklá délka jedné zakázky (podle ní se hlídají kolize v kalendáři)</span><select name="hours">${options([0.5, 1, 1.5, 2, 3, 4].map((n) => [n, `${String(n).replace('.', ',')} h`]), S.settings.hours)}</select></label><button class="btn">Uložit</button></form></section>
  </div><div>
    <section class="card"><h2>Texty e-mailů</h2><p>Texty se předvyplní při změně stavu. Před odesláním je pokaždé můžete ještě upravit.</p>
      <form data-do="podpis"><label class="f"><span>Podpis</span><textarea name="signature" rows="3">${raw('\n')}${S.settings.signature}</textarea></label><button class="btn">Uložit podpis</button></form>
      ${map(CRM.MAILS, (k, [label]) => { const t = CRM.mailText(S, k); const own = S.settings.mails[k]; return h`<div class="line"><div><b>${label}</b><small>${t.subject}${own ? ', upraveno' : ''}</small></div><button class="link" data-open="sablona-${k}">Upravit</button></div>
        <dialog id="sablona-${k}" class="wide"><form data-do="sablona" data-key="${k}"><h2>${label}</h2>${field('Předmět', 'subject', t.subject, 'maxlength="200"')}<label class="f"><span>Text</span><textarea name="body" rows="12" required>${raw('\n')}${t.body}</textarea></label>
          <p class="hint">Značky se nahradí údaji ze zakázky: ${map(CRM.MAIL_FIELDS, (m, l) => h`<span class="tag"><b>{${m}}</b> ${l}</span> `)}<br>Řádek, ke kterému údaj chybí, se vynechá.</p>
          <div class="actions"><button class="btn primary">Uložit</button>${own ? h`<button type="button" class="btn" data-do="sablonapuvodni" data-key="${k}">Vrátit původní text</button>` : ''}${closeBtn}</div></form></dialog>`; })}</section>
    <section class="card"><div class="cardhead"><h2>Dodavatelé</h2><button class="btn" data-open="dodavatel-novy">${icon('plus')}Přidat</button></div>
      ${[...S.suppliers].sort(byName).map((s) => h`<div class="line ${s.active ? '' : 'off'}"><div><b>${s.name}</b><small>${[s.phone, s.email, s.note, !s.active && 'skrytý'].filter(Boolean).join(', ')}</small></div><button class="link" data-open="dodavatel-${s.id}">Upravit</button></div>${supDlg(s)}`)}${supDlg()}</section>
    <section class="card"><h2>Data v tomto prohlížeči</h2><p>Smazáním dat prohlížeče o záznamy přijdete. Do souboru si je můžete uložit nebo přenést na jiné zařízení.</p>
      <div class="actions"><button class="btn" data-do="zaloha">Uložit do souboru</button><button class="btn" data-do="vybrat">Načíst ze souboru</button><button class="btn danger" data-do="vymazat" data-confirm="Opravdu smazat všechny záznamy, fotky i nastavení? Nejde to vrátit.">Smazat vše</button></div>
      <input type="file" id="soubor" accept=".json,application/json" hidden></section>
    <section class="card" id="ukazkovadata"><h2>Ukázková data</h2><p>Smaže všechny záznamy i fotky, které teď v CRM jsou, a nahraje asi 100 nových vymyšlených. Lidé, dodavatelé a nastavení zůstanou. Zakázky připravené na zkoušení najdete hledáním slova „vyzkoušení“.</p>
      <div class="actions"><button class="btn primary" data-do="ukazkaznovu" data-confirm="Nahrát nová ukázková data? Všechny současné záznamy i fotky se smažou, i ty, které jste zapsali sami. Lidé, dodavatelé a nastavení zůstanou. Nejde to vrátit.">Nahrát nová ukázková data</button></div>
      <p class="hint">Chcete si svoje záznamy nechat? <button class="link" data-do="ukazka">Jen přidat ukázku k současným</button></p></section>
    <section class="card"><h2>Koš</h2>${trash.length ? '' : h`<p class="empty">Koš je prázdný.</p>`}
      ${trash.map((c) => h`<div class="line"><div><b>${CRM.numberOf(c)} ${c.customer}</b></div><button class="link" data-do="obnovit" data-row="${c.id}">Obnovit</button></div>`)}</section>
  </div></div>`];
}

const pageMissing = () => ['', h`<div class="notice"><h1>Tady nic není</h1><p>Záznam neexistuje nebo byl smazán.</p><a class="btn primary" href="#/">Na přehled</a></div>`];

/* ---------- Vykreslení ---------- */

function route() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  const q = Object.fromEntries(new URLSearchParams(query));
  if (!path) return !q.kdo && S.users.find((u) => u.id === S.me)?.installer ? pageDay(q) : pageOverview(q);
  if (path === 'den') return pageDay(q);
  if (path === 'kalendar') return pageCalendar(q);
  if (path === 'faktury') return pageInvoices(q);
  if (path === 'historie') return pageHistory(q);
  if (path === 'reklamace') return pageComplaints(q);
  const measure = path.match(/^zamerit\/(\d+)(?:\/(\d+|novy))?$/);
  if (measure) {
    const c = S.cases.find((x) => x.id === Number(measure[1]) && !x.deleted);
    return c ? pageMeasure(c, measure[2]) : pageMissing();
  }
  if (path === 'zakaznici') return pageCustomers(q);
  if (path.startsWith('zakaznik/')) return pageCustomer(decodeURIComponent(path.slice(9)));
  if (path === 'vyrizene') return pageClosed(q);
  if (path === 'vse') return pageList('', q);
  if (path === 'nastaveni') return pageSettings();
  const section = Object.keys(SECTIONS).find((k) => SECTIONS[k].path === path);
  if (section) return pageList(section, q);
  const add = path.match(/^nova\/(\w+)$/);
  if (add && Object.hasOwn(SECTIONS, add[1])) return pageForm(add[1], null, q.z ? CRM.customers(S).find((x) => x.key === q.z) : undefined);
  const claim = path.match(/^r\/(\d+)-(\d+)$/);
  if (claim) {
    const r = CRM.allComplaints(S).find((y) => y.x.id === Number(claim[2]));
    return r ? withClaims(r, pageClaim(r)) : pageMissing();
  }
  const m = path.match(/^z\/(\d+)(\/upravit)?$/);
  const c = m && S.cases.find((x) => x.id === Number(m[1]) && !x.deleted);
  if (!c) return pageMissing();
  return m[2] ? pageForm(c.section, c) : withList(c, pageDetail(c));
}

let shownHash = null;
function render() {
  const keep = shownHash === location.hash ? scrollY : 0;
  const SIDEWAYS = '.board, .cal';
  const side = shownHash === location.hash ? [...app.querySelectorAll(SIDEWAYS)].map((x) => x.scrollLeft) : [];
  const sideTop = app.querySelector('.calside')?.scrollTop;
  const same = shownHash === location.hash;
  const scrolls = ['.pl', '.pr'].map((x) => app.querySelector(x)?.scrollTop);
  const filtersOpen = app.querySelector('.fpanel')?.open;
  const listWas = app.querySelector('.lfil')?.dataset.path;
  if (LISTS.test(location.hash)) beside = location.hash;
  else if (!/^#\/[zr]\//.test(location.hash)) beside = '';
  if (!same) besidePage = false;
  if (!/^#\/[zr]\//.test(location.hash)) fullWidth = false;
  shownHash = location.hash;
  lastLists.set(location.hash.slice(2).split('?')[0], location.hash);
  const [nav, content, q] = route();
  app.innerHTML = layout(nav, content, q);
  applyMenu();
  holdBar();
  document.title = `${app.querySelector('h1')?.textContent.trim() ?? 'Přehled'} · Firma Janů CRM`;
  loadPhotos(app);
  app.querySelectorAll(SIDEWAYS).forEach((x, i) => { if (side[i]) x.scrollLeft = side[i]; });
  if (sideTop && app.querySelector('.calside')) app.querySelector('.calside').scrollTop = sideTop;
  if (filtersOpen && app.querySelector('.lfil')?.dataset.path === listWas) app.querySelector('.fpanel').open = true;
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
  fitNotes();
  scrollTo(0, keep);
  fillCard();
}
/** Poznámka u produktu má jeden řádek. Když se nevejde, jde řádek rozbalit. */
function fitNotes() {
  app.querySelectorAll('.item .warnnote').forEach((note) => {
    const item = note.closest('.item');
    const line = note.lastElementChild;
    if (!line.clientHeight) return;
    item.classList.toggle('can', Boolean(item.querySelector('.spec')) || item.classList.contains('open') || line.scrollHeight > line.clientHeight + 2);
  });
}
addEventListener('resize', fitNotes);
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
  if (S && !isInstaller() && /^#\/(z\/\d+|r\/\d+-\d+)$/.test(location.hash) && split() !== Boolean(app.querySelector('.panes')) && !document.querySelector('dialog[open]')) render();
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

const text = (f, k) => String(f.get(k) ?? '').trim();
function whole(f, k, label) {
  const v = text(f, k).replace(/[\s\u00a0]|Kč|,-$/g, '');
  if (!v) return null;
  if (!/^\d{1,8}$/.test(v)) throw new UserError(`${label}: zadejte celé číslo.`);
  return Number(v);
}
function category(f) {
  const cat = text(f, 'category');
  if (!CATEGORIES[cat]) throw new UserError('Vyberte kategorii.');
  return { category: cat, subtype: cat === 'vrata' ? text(f, 'subtype') : '' };
}
function supplierFrom(s, f, field = 'supplier') {
  if (f.get(field) !== 'new') return Number(f.get(field)) || 0;
  const name = text(f, `${field}New`);
  if (!name) return 0;
  const known = s.suppliers.find((x) => CRM.fold(x.name) === CRM.fold(name));
  if (known) return known.id;
  s.suppliers.push({ id: CRM.newId(s), name, phone: '', email: '', note: '', active: true });
  return s.lastId;
}
const caseId = () => Number(location.hash.match(/^#\/z\/(\d+)/)?.[1]);
const onCase = (fn, photos, id = caseId()) => change((s, ph) => fn(s, CRM.find(s, id), ph), photos);
const rowId = (el) => Number(el.dataset.row) || caseId();
const orderLink = (id) => h`<button class="link" data-orders="${id}">Objednat u dodavatele</button>`;
const undoLink = (id, step) => h` <button class="link" data-do="krokpryc" data-step="${step}" data-row="${id}">Vrátit zpět</button>`;
const visitOf = (el) => (el.dataset.visit === 'novy' ? 'novy' : Number(el.dataset.visit) || 0);
let after = null; // co se má otevřít po překreslení
/** Potvrzení nového termínu: upozorní na kolizi a nabídne e-mail. */
function planMessage(c) {
  const hit = CRM.clashes(S, c);
  const what = `${c.customer}: ${c.plannedOn ? `${dayName(c.plannedOn).toLowerCase()}${c.plannedTime ? ` v ${c.plannedTime}` : ''}` : 'bez termínu'}${c.users.length ? `, ${people(c).map((u) => u.name).join(', ')}` : ''}`;
  return h`${what.replace(/\.$/, '')}.
    ${hit.length ? h`<b class="bad">Kolize: ${hit.map((x) => `${x.customer} v ${x.plannedTime}`).join(', ')}.</b>` : ''}
    ${troubles(c).map((t) => h`<b class="bad">${t.replace(/\.$/, '')}.</b> `)}<button class="link" data-plan="${c.id}">Upravit čas</button><button class="link" data-mail="${KIND_MAIL[CRM.kindOf(c)]}" data-row="${c.id}">Napsat e-mail</button>${CRM.nearby(S, c).some((x) => !x.c.plannedOn) ? h`<button class="link" data-plan="${c.id}">Poblíž čekají další</button>` : ''}`;
}
function attach(s, c, item, photos, kind = '') {
  for (const [id] of photos) c.photos.push({ id, item, at: today(), kind });
}
function dropPhotos(c, ph, test) {
  c.photos.filter(test).forEach((p) => ph.delete(p.id));
  c.photos = c.photos.filter((p) => !test(p));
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
  kalpanel() { localStorage.setItem(calPanelKey, calPanel() ? 'ne' : 'ano'); after = () => app.querySelector('.calpanel')?.focus({ preventScroll: true }); },
  kalvyber(el, f) { localStorage.setItem(calFilterKey, JSON.stringify({ ...calFilter(), sekce: text(f, 'sekce'), stav: text(f, 'stav') })); },
  kalzrusit() {
    localStorage.removeItem(calFilterKey);
    if (/[?&]q=/.test(location.hash)) go(href('kalendar', { den: new URLSearchParams(location.hash.split('?')[1]).get('den') ?? '' }));
  },
  zobrazeni(el) {
    localStorage.setItem(viewKey, el.dataset.view);
    if (!app.querySelector('.panes')) return undefined;
    go(beside); // nástěnka potřebuje celou šířku
    return null;
  },
  menu() {
    localStorage.setItem(menuKey, document.body.classList.contains('slim') ? '' : '1');
    applyMenu();
    refit();
    return null; // stránka se nepřekresluje, rozepsaný formulář zůstane
  },
  celasirka() { fullWidth = split(); },
  async rychle(el, f) {
    const id = Number(el.dataset.row);
    const { step } = el.dataset;
    const c = await onCase((s, x) => { CRM.setStep(s, x, step, text(f, 'date') || today()); return x; }, [], id);
    el.closest('dialog').close();
    return h`${c.customer}: ${stepName(c, step).toLowerCase()}.${undoLink(id, step)}`;
  },
  async osloveno(el) {
    const id = Number(el.dataset.row);
    const c = await onCase((s, x) => { CRM.setStep(s, x, 'kontakt', today()); return x; }, [], id);
    document.getElementById('okno')?.close();
    if (el.dataset.next) after = () => openPlan(id);
    return h`${c.customer}: zákazník kontaktován.${undoLink(id, 'kontakt')}`;
  },
  nastranku(el, f) {
    localStorage.setItem(pageSizeKey, f.get('size'));
    besidePage = false;
    const [path, query] = (app.querySelector('.panes') ? beside : location.hash).split('?');
    const q = new URLSearchParams(query);
    if (!q.has('str')) return undefined;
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
    go('#/?kdo=vsichni');
    return null;
  },
  async ukazkaznovu() {
    const draw = sketches();
    await change((s, ph) => { ph.clear(); s.cases = []; s.absences = []; s.events = []; putSketches(ph, draw, CRM.addSamples(s)); CRM.logShared(s, 'Všechny záznamy nahrazené novou ukázkou'); });
    pendingFlash = 'Nová ukázková data jsou nahraná.';
    go('#/?kdo=vsichni');
    return null;
  },
  async navrh(el, f) {
    const main = new FormData(draftForm());
    const data = itemData(f);
    if (f.get('supplier') === 'new' && !text(f, 'supplierNew')) throw new UserError('Napište název nového dodavatele.');
    const list = [...draftsOf()];
    const at = el.dataset.at === '' ? list.length : Number(el.dataset.at);
    const same = data.category === main.get('category') && (data.category !== 'vrata' || data.subtype === (main.get('subtype') ?? ''));
    list[at] = { data, same, supplier: f.get('supplier'), supplierNew: text(f, 'supplierNew'), photos: [...(list[at]?.photos ?? []), ...await readPhotos(el)] };
    setDrafts(list);
    el.closest('dialog').close();
    if (f.get('more')) openDraft('novy');
    return null;
  },
  navrhpryc(el) {
    setDrafts(draftsOf().filter((x, i) => i !== Number(el.dataset.at)));
    el.closest('dialog')?.close();
    return null;
  },
  async ulozit(el, f) {
    const id = Number(el.dataset.id);
    const data = { ...category(f), users: f.getAll('users').map(Number), price: whole(f, 'price', 'Cena'), pay: text(f, 'pay'), plannedHours: Number(f.get('hours')) || 0 };
    for (const k of ['customer', 'contact', 'phone', 'email', 'address', 'description', 'receivedOn', 'plannedOn', 'plannedTime']) data[k] = text(f, k);
    if (!data.customer) throw new UserError('Vyplňte jméno zákazníka nebo firmy.');
    const products = [];
    const photos = [];
    for (const x of id ? [] : draftsOf()) {
      const it = { ...x.data, ...(x.same && { category: data.category, subtype: data.subtype }) };
      products.push([it, x.photos, { get: (k) => x[k] }]);
      photos.push(...x.photos.map(([key, blob]) => [key, blob]));
    }
    const c = await change((s) => {
      const saved = CRM.saveCase(s, id, el.dataset.section, data, text(f, 'number'));
      const sup = id ? 0 : supplierFrom(s, f);
      CRM.ensurePurchase(s, saved, sup);
      if (f.has('depositform')) {
        const old = saved.deposit;
        const want = f.has('deposit') ? depositFrom(f) : null;
        if (want ? !old || (old.amount ?? null) !== want.amount || (old.percent ?? null) !== want.percent : old) CRM.setDeposit(s, saved, want && { ...want, no: old?.no, dueOn: old?.dueOn });
      }
      for (const [it, pics, g] of products) {
        const item = { id: CRM.newId(s), ...it, supplier: 0, form: 0, params: {} };
        saved.items.push(item);
        CRM.setSupplier(s, saved, item, supplierFrom(s, g) || sup);
        attach(s, saved, item.id, pics);
      }
      return saved;
    }, photos);
    const saved = id ? 'Uloženo.' : `${SECTIONS[c.section].one} ${CRM.numberOf(c)} je ${c.section === 'servis' ? 'založený' : 'založená'}.`;
    pendingFlash = c.plannedOn && c.plannedOn >= today() && !CRM.planDone(c) ? h`${saved} ${planMessage(c)}` : saved;
    go(`#/z/${c.id}`);
    return null;
  },
  async prevest(el) {
    const { target, nodeposit } = el.dataset;
    const now = CRM.find(S, rowId(el));
    if (now.section === 'poptavka' && target !== 'servis' && !now.deposit && !nodeposit) {
      el.closest('dialog').close();
      askDeposit(now, target);
      return null;
    }
    const c = await onCase((s, x) => CRM.convert(s, x.id, target), [], rowId(el));
    document.getElementById('okno')?.close();
    return convertedText(c, 'Převedeno');
  },
  async prevestzaloha(el, f) {
    const c = await onCase((s, x) => { CRM.convert(s, x.id, el.dataset.target); CRM.setDeposit(s, x, depositFrom(f)); return x; }, [], rowId(el));
    el.closest('dialog').close();
    return convertedText(c, 'Převedeno se zálohou');
  },
  async krok(el, f) {
    const step = el.dataset.step;
    const id = rowId(el);
    await onCase((s, c) => {
      CRM.setStep(s, c, step, text(f, 'date') || today());
      if (step === 'fav') Object.assign(c, { invoiceNo: text(f, 'invoiceNo'), invoiceDue: text(f, 'invoiceDue') });
      if (step === 'nabidka') { c.price = whole(f, 'price', 'Cena nabídky'); CRM.syncPaid(c); }
      if (f.has('pay')) c.pay = text(f, 'pay');
    }, [], id);
    el.closest('dialog')?.close();
    document.getElementById('okno')?.close();
    if (f.get('mail')) after = () => openMail(id, step);
    const c = CRM.find(S, id);
    const back = undoLink(id, step);
    if (c.steps.dokonceno && (step === 'montaz' || step === 'zaplaceno')) return h`Zakázka je vyřízená, najdete ji ve <a href="#/vyrizene">Vyřízených</a>.${back}`;
    if (step === 'zaplaceno') return h`Zaplaceno. Zakázka se uzavře, jakmile bude práce hotová.${back}`;
    if (step === 'zamereno' && CRM.toOrder(c)) return h`Zaměřeno. Teď můžete objednat. ${orderLink(id)}${back}`;
    return h`${c.customer}: ${stepName(c, step).toLowerCase()}.${back}`;
  },
  async plan(el, f) {
    const id = Number(el.dataset.row);
    const also = f.getAll('also').map(Number);
    const users = f.getAll('users').map(Number);
    const visit = visitOf(el);
    const when = { date: text(f, 'date'), time: text(f, 'time'), hours: Number(f.get('hours')) || 0, users };
    await change((s) => {
      if (visit) CRM.planVisit(s, CRM.find(s, id), visit, when);
      else CRM.plan(s, CRM.find(s, id), { ...when, days: Number(f.get('days')) || 1 }, Boolean(el.dataset.install));
      for (const x of also) CRM.plan(s, CRM.find(s, x), { date: text(f, 'date'), users: [...users] });
    });
    el.closest('dialog').close();
    const c = CRM.find(S, id);
    if (visit) return planMessage(CRM.visits(c).find((v) => v.plannedOn === when.date && !v.visitDone) ?? c);
    if (f.get('mail')) after = () => openMail(id, KIND_MAIL[CRM.kindOf(c)]);
    if (also.length) return h`${planMessage(c)} Na stejný den i: ${also.map((x) => CRM.find(S, x).customer).join(', ')}.`;
    return planMessage(c);
  },
  async presun(el, f) {
    const id = Number(el.dataset.row);
    const visit = visitOf(el);
    const when = { date: text(f, 'date'), time: text(f, 'time'), hours: Number(f.get('hours')) || 0, users: f.getAll('users').map(Number) };
    const old = CRM.find(S, id);
    const undo = { id, termin: old.steps.termin, plan: structuredClone(Object.fromEntries(PLAN_KEYS.map((k) => [k, old[k]]))) };
    await change((s) => {
      if (visit) CRM.planVisit(s, CRM.find(s, id), visit, when);
      else CRM.plan(s, CRM.find(s, id), when);
    });
    beforeMove = undo;
    el.closest('dialog').close();
    const c = CRM.find(S, id);
    if (f.get('mail')) after = () => openMail(id, KIND_MAIL[CRM.kindOf(c)]);
    return h`${planMessage(CRM.visits(c).find((v) => v.plannedOn === when.date && v.plannedTime === when.time && !v.visitDone) ?? c)}<button class="link" data-do="presunzpet">Vrátit zpět</button>`;
  },
  async presunzpet() {
    const b = beforeMove;
    if (!b) throw new UserError('Tenhle přesun už vrátit nejde, změňte termín kliknutím na záznam.');
    await change((s) => {
      const c = CRM.find(s, b.id);
      Object.assign(c, structuredClone(b.plan));
      if (b.termin) c.steps.termin = b.termin; else delete c.steps.termin;
      CRM.log(s, c, b.plan.plannedOn ? `Termín vrácen na ${d(b.plan.plannedOn)}` : 'Naplánování vráceno zpět');
    });
    beforeMove = null;
    return 'Termín je zase jako předtím.';
  },
  async planpryc(el) {
    const id = Number(el.dataset.row);
    await change((s) => { const c = CRM.find(s, id); if (visitOf(el)) CRM.planVisit(s, c, visitOf(el), { date: '' }); else CRM.plan(s, c, { date: '' }, c.steps.termin ? true : undefined); });
    el.closest('dialog').close();
    const c = CRM.find(S, id);
    return c.plannedOn ? `Den je zrušený. Zakázka má ještě termín ${d(c.plannedOn)}` : 'Termín je zrušený.';
  },
  /** Poštu otevřít hned v rámci kliknutí, jinak ji prohlížeč může zablokovat. */
  async posta(el, f) {
    const [to, subject, body] = [text(f, 'to'), text(f, 'subject'), String(f.get('body')).replace(/\r?\n/g, '\r\n')];
    const copy = f.get('copy');
    const send = f.get('send');
    const skip = f.get('skip'); // krok se jen označí, e-mail se neřeší
    const note = (s, c, message) => { if (!skip) CRM.log(s, c, message); };
    const link = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}`;
    const full = `${link}&body=${encodeURIComponent(body)}`;
    const long = !send && !skip && full.length > 1900; // Windows delší odkaz neotevře
    let copied = null;
    if (copy || long) copied = navigator.clipboard.writeText(copy ? `${subject}\n\n${body}` : body).catch(() => { throw new UserError('Prohlížeč nepovolil kopírování. Označte text a zkopírujte ho ručně.'); });
    if (!copy && !send && !skip) location.href = long ? link : full;
    await copied;
    await change((s) => {
      const c = CRM.find(s, Number(el.dataset.row));
      const claims = c.complaints.filter((x) => ids(el.dataset.complaint).includes(x.id));
      if (claims.length) {
        const sup = s.suppliers.find((x) => x.id === claims[0].supplier);
        if (!skip) sup.email ||= to;
        note(s, c, `${send ? 'Zkušební odeslání, e-mail neodešel' : 'Připravena reklamace'}: ${sup.name}, ${to}`);
        claims.forEach((x) => CRM.setComplaint(s, c, x.id, 'odeslano'));
        return;
      }
      const p = c.purchases.find((x) => x.id === Number(el.dataset.purchase));
      if (p) {
        const sup = s.suppliers.find((x) => x.id === p.supplier);
        if (!skip) sup.email ||= to;
        if (el.dataset.key === 'storno') {
          note(s, c, `${send ? 'Zkušební odeslání, e-mail neodešel' : 'Připraveno zrušení objednávky'}: ${sup.name}, ${to}`);
          CRM.setStorno(s, c, p.id, today());
          return;
        }
        note(s, c, `${send ? 'Zkušební odeslání, e-mail neodešel' : 'Připravena objednávka'}: ${sup.name}, ${to}`);
        if (CRM.pending(p)) CRM.setOrdered(s, c, p.id, today());
        return;
      }
      c.email ||= to;
      note(s, c, `${send ? 'Zkušební odeslání, e-mail neodešel' : 'Připraven e-mail pro'} ${to}: ${subject}`);
    });
    el.closest('dialog').close();
    const done = skip ? (el.dataset.complaint ? '' : 'Označeno bez e-mailu.') : send ? NOT_SENT : copy ? 'Předmět i text jsou zkopírované. Vložte je do e-mailu.' : long ? 'Text je delší, proto je zkopírovaný. Do otevřeného e-mailu ho vložte pomocí Ctrl+V.' : 'E-mail se otevírá ve vaší poště. Odešlete ho tam.';
    const [next, ...rest] = ids(el.dataset.next);
    if (next) after = () => openClaimMail(Number(el.dataset.row), next, rest);
    if (el.dataset.complaint) return h`${done}${done ? " " : ""}Reklamace je označená jako odeslaná. <button class="link" data-do="reklamacezpet" data-row="${el.dataset.row}" data-id="${el.dataset.complaint}">Vrátit zpět</button>`;
    if (!el.dataset.purchase) return done;
    if (el.dataset.key === 'storno') {
      after = () => openStorno(Number(el.dataset.row), done);
      return undefined;
    }
    after = () => openOrders(Number(el.dataset.row), skip ? '' : send ? `${done} Dodavatel je jen označený jako objednaný.` : `${done} Když e-mail nakonec neodešlete, objednání zrušte.`, Boolean(send));
    return undefined;
  },
  async objednat(el) {
    const id = Number(el.dataset.row);
    await change((s) => {
      const c = CRM.find(s, id);
      if (el.dataset.purchase) CRM.setOrdered(s, c, Number(el.dataset.purchase), el.dataset.date);
      else CRM.setStep(s, c, 'objednano', el.dataset.date || null);
    });
    after = () => openOrders(id);
  },
  async dorazilo(el) {
    const id = Number(el.dataset.row);
    await change((s) => {
      const c = CRM.find(s, id);
      if (el.dataset.purchase) CRM.setArrived(s, c, Number(el.dataset.purchase), el.dataset.date);
      else CRM.setStep(s, c, 'dorazilo', el.dataset.date || null);
    });
    after = () => openDelivery(id);
  },
  async storno(el) {
    const id = Number(el.dataset.row);
    await change((s) => CRM.setStorno(s, CRM.find(s, id), Number(el.dataset.purchase), el.dataset.date));
    after = () => openStorno(id);
  },
  async nedokonceno(el, f) {
    const id = Number(el.dataset.row);
    const visit = await change((s) => CRM.unfinished(s, CRM.find(s, id), visitOf(el), text(f, 'note')));
    el.closest('dialog').close();
    openJobs.clear();
    const c = CRM.find(S, id);
    if (f.get('again')) after = () => openPlan(id, CRM.kindOf(c) === 'montaz');
    return h`${c.customer}: ${c.plannedOn ? `pokračujeme ${d(c.plannedOn)}` : 'čeká na další termín.'} ${c.plannedOn ? '' : h`<button class="link" data-plan="${id}">Naplánovat</button>`}<button class="link" data-do="navstevazpet" data-row="${id}" data-visit="${visit}">Vrátit zpět</button>`;
  },
  async navstevazpet(el) {
    const c = await onCase((s, x) => { CRM.undoUnfinished(s, x, visitOf(el)); return x; }, [], rowId(el));
    return `${c.customer}: termín zase platí.`;
  },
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
  async zapsatplatbu(el, f) {
    const id = Number(el.dataset.row);
    const pid = Number(el.dataset.payment) || 0;
    const before = CRM.find(S, id).steps.zaplaceno;
    const p = await change((s) => {
      const c = CRM.find(s, id);
      if (f.has('price')) c.price = whole(f, 'price', 'Cena zakázky');
      return CRM.setPayment(s, c, { id: pid, on: text(f, 'on'), amount: whole(f, 'amount', 'Částka'), pay: text(f, 'pay'), note: text(f, 'note') });
    });
    el.closest('dialog').close();
    if (f.get('mail')) after = () => openMail(id, 'zaplaceno');
    const c = CRM.find(S, id);
    const rest = CRM.rest(c);
    const state = c.steps.zaplaceno && !before ? (c.steps.dokonceno ? h` Zaplaceno celé, zakázka je vyřízená a najdete ji ve <a href="#/vyrizene">Vyřízených</a>.` : ' Zaplaceno celé.') : rest ? ` Zbývá ${kc(rest)}.` : '';
    return h`${pid ? 'Platba upravená' : 'Platba zapsaná'}: ${kc(p.amount)}.${state}${pid ? '' : h` <button class="link" data-do="platbapryc" data-row="${id}" data-payment="${p.id}">Vrátit zpět</button>`}`;
  },
  async ulozitzalohu(el, f) {
    const id = Number(el.dataset.row);
    await change((s) => {
      const c = CRM.find(s, id);
      if (f.has('price')) { c.price = whole(f, 'price', 'Cena zakázky'); CRM.syncPaid(c); }
      CRM.setDeposit(s, c, { amount: whole(f, 'amount', 'Částka zálohy'), percent: whole(f, 'percent', 'Procento z ceny'), no: text(f, 'no'), issuedOn: text(f, 'issuedOn'), dueOn: text(f, 'dueOn') });
    });
    el.closest('dialog').close();
    if (f.get('mail')) after = () => openMail(id, 'zaloha');
    return `Záloha ${CRM.depositText(CRM.find(S, id))} je uložená.`.replace('  ', ' ');
  },
  tisk(el, f) {
    const html = printSheets(text(f, 'day') || today(), text(f, 'kind'), text(f, 'who'));
    el.closest('dialog').close();
    printOut(html, text(f, 'kind') === 'tyden' || text(f, 'who') === 'firma');
    return null;
  },
  async zrusitzalohu(el) {
    const id = Number(el.dataset.row);
    await change((s) => CRM.setDeposit(s, CRM.find(s, id), null));
    document.getElementById('okno')?.close();
    return 'Záloha je zrušená. Zapsané platby zůstaly.';
  },
  async platbapryc(el) {
    const id = Number(el.dataset.row);
    await change((s) => CRM.dropPayment(s, CRM.find(s, id), Number(el.dataset.payment)));
    document.getElementById('okno')?.close();
    return 'Platba je smazaná.';
  },
  platbauprav(el) {
    openPayments(Number(el.dataset.row), Number(el.dataset.payment));
    return null;
  },
  async cena(el, f) {
    const c = await onCase((s, x) => { x.price = whole(f, 'price', 'Cena'); x.pay = text(f, 'pay'); CRM.syncPaid(x); return x; }, [], rowId(el));
    document.getElementById('okno')?.close();
    return c.price === null ? 'Uloženo.' : `Cena ${kc(c.price)} je uložená.`;
  },
  async dil(el, f) {
    const id = Number(el.dataset.row);
    await change((s) => CRM.needPart(s, CRM.find(s, id), text(f, 'note'), supplierFrom(s, f)));
    el.closest('dialog').close();
    openJobs.clear();
    if (f.get('order')) after = () => openOrders(id);
    return h`${CRM.find(S, id).customer}: čeká na díl. ${orderLink(id)} <button class="link" data-do="dilneni" data-row="${id}">Díl není potřeba</button>`;
  },
  async dilneni(el) {
    const c = await onCase((s, x) => { CRM.dropPart(s, x); return x; }, [], rowId(el));
    document.getElementById('okno')?.close();
    return h`${c.customer}: díl není potřeba. <button class="link" data-plan="${c.id}">Naplánovat</button>`;
  },
  async vyreseno(el, f) {
    const id = Number(el.dataset.row);
    const pay = text(f, 'pay');
    const c = await change((s) => {
      const x = CRM.find(s, id);
      CRM.setStep(s, x, 'montaz', text(f, 'date') || today());
      Object.assign(x, { free: pay === 'zdarma', pay: pay === 'zdarma' ? '' : pay });
      return x;
    });
    el.closest('dialog').close();
    openJobs.clear();
    if (f.get('mail')) after = () => openMail(id, 'dokonceno');
    return h`${c.customer}: vyřešeno, servis najdete ve <a href="#/vyrizene?sekce=servis">Vyřízených</a>.${CRM.toInvoice(c) ? ' V přehledu se připomene faktura.' : ''}${undoLink(id, 'montaz')}`;
  },
  async reklamovat(el, f) {
    const id = Number(el.dataset.row);
    const sent = Boolean(f.get('sent'));
    const picked = f.getAll('item').map(Number);
    const listed = Boolean(el.querySelector('[data-claim]'));
    if (listed && !picked.length) throw new UserError('Zaškrtněte, co je vadné.');
    const here = [...el.querySelectorAll('[data-late]:not([hidden]) input:checked')].map((x) => Number(x.value));
    const claims = [];
    for (const item of listed ? picked : [0]) claims.push({ item, title: text(f, `title${item}`), text: text(f, `text${item}`), photos: await readPhotos(el.querySelector(listed ? `.claim[data-item="${item}"]` : '.claim')) });
    const own = f.get('route') === 'sami';
    const customer = f.get('source') === 'zakaznik';
    const made = await change((s) => {
      const c = CRM.find(s, id);
      for (const x of here) if (notHere(c, c.purchases.find((y) => y.id === x) ?? {})) CRM.setArrived(s, c, x, today());
      let chosen = Number(el.dataset.supplierId) || 0;
      const from = (item) => (own ? 0 : CRM.sourceOf(s, c, c.items.find((i) => i.id === item)).supplier || (chosen ||= supplierFrom(s, f)));
      const faults = claims.map(({ item, text: fault }) => ({ item, name: text(f, 'name'), text: fault, supplier: from(item) }));
      const { n: host, made: list } = customer ? CRM.receiveClaim(s, id, { faults, free: f.has('free'), receivedOn: text(f, 'receivedOn') || today(), consumer: f.has('consumer'), own })
        : { n: c, made: faults.map((x) => CRM.complain(s, c, { ...x, own })) };
      return list.map((x, i) => {
        x.title = claims[i].title;
        if (own && !customer) CRM.setVisit(s, host, x, f.get('visit'));
        attach(s, host, x.item, claims[i].photos);
        host.photos.forEach((p) => { if (claims[i].photos.some(([key]) => key === p.id)) p.complaint = x.id; });
        if (sent && !own) CRM.setComplaint(s, host, x.id, 'odeslano');
        return { id: x.id, supplier: x.supplier, host: host.id };
      });
    }, claims.flatMap((x) => x.photos));
    el.closest('dialog').close();
    const first = made.filter((x, n) => made.findIndex((y) => y.supplier === x.supplier) === n).map((x) => x.id); // z každého dodavatele jedna
    if (!sent && !own) after = () => openClaimMail(made[0].host, first[0], first.slice(1));
    return h`${made.length > 1 ? `Založené reklamace: ${made.length}.` : 'Reklamace je založená.'} <a class="link" href="#/r/${made[0].host}-${made[0].id}">Otevřít</a>`;
  },
  async stavreklamace(el, f) {
    const id = Number(el.dataset.row);
    const x = Number(el.dataset.id);
    if (!f && el.dataset.to === 'vyreseno') {
      const y = CRM.find(S, id);
      if (CRM.asksVisit(y, y.complaints.find((z) => z.id === x))) {
        openVisit(id, x, 'dorazilo');
        return null;
      }
    }
    const c = await change((s) => { const y = CRM.find(s, id); CRM.setComplaint(s, y, x, el.dataset.to, f ? { how: text(f, 'how'), dueOn: text(f, 'dueOn'), visit: f.get('how') === 'dobropis' ? '' : f.get('visit') } : {}); if (f?.has('vendorNo')) y.complaints.find((z) => z.id === x).vendorNo = text(f, 'vendorNo'); return y; });
    document.getElementById('okno')?.close();
    const item = c.complaints.find((y) => y.id === x);
    const plan = el.dataset.to === 'vyreseno' && item.verdict === 'uznano' && item.how !== 'dobropis' && CRM.needsPlan(c);
    return h`Reklamace ${item.name}: ${item.solvedOn && item.verdict === 'uznano' ? CRM.REMEDY[item.how][1].toLowerCase() : CRM.COMPLAINT[CRM.complaintState(item)][0].toLowerCase()}. ${plan ? h`<button class="link" data-plan="${id}">Naplánovat ${c.section === 'servis' ? 'servis' : 'montáž'}</button>` : CRM.needsExchange(c, item) ? h`<button class="link" data-do="vymena" data-row="${id}" data-id="${x}">Naplánovat výměnu</button>` : ''}<button class="link" data-do="reklamacezpet" data-row="${id}" data-id="${x}">Vrátit zpět</button>`;
  },
  async reklamacezpet(el) { await change((s) => ids(el.dataset.id).forEach((x) => CRM.undoComplaint(s, CRM.find(s, Number(el.dataset.row)), x))); return 'Vráceno zpět.'; },
  async bezvymeny(el) { await change((s) => { CRM.find(s, Number(el.dataset.row)).complaints.find((x) => x.id === Number(el.dataset.id)).exchange = -1; CRM.log(s, CRM.find(s, Number(el.dataset.row)), 'Reklamace uzavřená bez výměny'); }); return 'Reklamace je uzavřená bez výměny.'; },
  async vymena(el) {
    const n = await change((s) => CRM.createExchange(s, Number(el.dataset.row), Number(el.dataset.id)));
    after = () => openPlan(n.id);
    return `Výměna je založená jako záruční servis ${CRM.numberOf(n)}, vyberte termín.`;
  },
  async zpetreklamace(el) {
    const id = Number(el.dataset.id);
    const what = CRM.lastClaimStep(S, CRM.find(S, Number(el.dataset.row)), CRM.find(S, Number(el.dataset.row)).complaints.find((x) => x.id === id));
    await change((s) => { const c = CRM.find(s, Number(el.dataset.row)); CRM.undoClaimStep(s, c, c.complaints.find((x) => x.id === id)); });
    if (what) return `Vráceno zpět: ${what}.`;
    pendingFlash = 'Reklamace je smazaná.';
    go(listHref('reklamace'));
    return null;
  },
  krokreklamace(el) {
    const { label, on, wait } = el.dataset;
    const say = el.closest('#karta') ? (m) => toast(m, el.closest('#karta')) : flash; // v okně zákazníka by zpráva zůstala pod ním
    say(on ? h`${label}: ${on}. Zpět ho vezmete v detailu reklamace tlačítkem Vrátit zpět.` : `${label} zatím nejde. Nejdřív: ${wait.toLowerCase()}.`);
    return null;
  },
  async cestareklamace(el, f) {
    const own = !f || Boolean(el.dataset.own);
    await change((s) => {
      const c = CRM.find(s, Number(el.dataset.row));
      const supplier = own ? 0 : supplierFrom(s, f);
      if (!own && !supplier) throw new UserError('Vyberte dodavatele.');
      const x = c.complaints.find((y) => y.id === Number(el.dataset.id));
      CRM.routeComplaint(s, c, x, supplier);
      if (own && f) CRM.setVisit(s, c, x, f.get('visit'));
    });
    document.getElementById('okno')?.close();
    return !own ? 'Reklamace se řeší u dodavatele. Teď mu ji odešlete.' : 'Reklamaci vyřešíte sami, bez dodavatele.';
  },
  async upravitreklamaci(el, f) {
    await change((s) => {
      const c = CRM.find(s, Number(el.dataset.row));
      const x = c.complaints.find((y) => y.id === Number(el.dataset.id));
      const part = el.dataset.piece;
      if (part === 'montaz') CRM.setVisit(s, c, x, f.get('visit'));
      if (part === 'nazev') x.title = text(f, 'title');
      if (part === 'zavada') Object.assign(x, { name: text(f, 'name'), text: text(f, 'text') });
      if (part === 'lhuta') Object.assign(x, { receivedOn: text(f, 'receivedOn'), deadline: f.has('consumer') ? text(f, 'deadline') || CRM.addDays(text(f, 'receivedOn'), CRM.LEGAL_DAYS) : '' });
      if (part === 'dodavatel') {
        const supplier = f.has('supplier') ? supplierFrom(s, f) : x.supplier;
        if (!supplier) throw new UserError('Vyberte dodavatele.');
        Object.assign(x, { supplier, vendorNo: text(f, 'vendorNo'), invoice: text(f, 'invoice'), ...(f.has('dueOn') && { dueOn: text(f, 'dueOn') }) });
      }
      delete c.snooze.lhuta;
    });
    el.closest('dialog').close();
    return 'Uloženo.';
  },
  async domluveno(el, f) {
    await change((s) => { const c = CRM.find(s, Number(el.dataset.row)); CRM.addTalk(s, c, c.complaints.find((x) => x.id === Number(el.dataset.id)), { text: text(f, 'text'), person: text(f, 'person') }); });
    return 'Zapsáno.';
  },
  async domluvenopryc(el) {
    await change((s) => {
      const c = CRM.find(s, Number(el.dataset.row));
      const x = c.complaints.find((y) => y.id === Number(el.dataset.id));
      const t = x.talks.find((y) => y.id === Number(el.dataset.talk));
      x.talks = x.talks.filter((y) => y !== t);
      CRM.log(s, c, `Reklamace ${x.name}, smazaný zápis: ${t.text}`);
    });
    return 'Zápis je smazaný.';
  },
  async priradit(el, f) {
    const id = Number(el.dataset.row);
    await change((s) => {
      const c = CRM.find(s, id);
      for (const i of c.items.filter((x) => !x.supplier)) { const sup = supplierFrom(s, f, `sup${i.id}`); if (sup) CRM.setSupplier(s, c, i, sup); }
    });
    after = () => openOrders(id);
  },
  async dosla(el, f) {
    const id = Number(el.dataset.row);
    // Co už je napsané u ostatních dodavatelů, po uložení zůstane.
    const typed = Object.fromEntries([...el.closest('dialog').querySelectorAll('form')].map((x) => [x.dataset.purchase, x.elements.invoiceNo?.value]));
    await change((s) => CRM.setInvoices(s, CRM.find(s, id), { [el.dataset.purchase]: { invoiceNo: text(f, 'invoiceNo'), invoiceOn: text(f, 'invoiceOn') } }));
    after = () => openArrivals(id, typed);
  },
  async nedosla(el) {
    const id = Number(el.dataset.row);
    await change((s) => CRM.setInvoices(s, CRM.find(s, id), { [el.dataset.purchase]: null }));
    after = () => openArrivals(id);
  },
  async fakturauprav(el, f) {
    const ids = el.dataset.rows.split(',').map(Number);
    await change((s) => { for (const c of s.cases) for (const p of c.purchases) if (ids.includes(p.id)) CRM.setInvoices(s, c, { [p.id]: { invoiceNo: text(f, 'invoiceNo'), invoiceOn: text(f, 'invoiceOn') || p.invoiceOn } }); });
    el.closest('dialog').close();
    return 'Faktura je upravená.';
  },
  async fakturazrus(el) {
    const ids = el.dataset.rows.split(',').map(Number);
    await change((s) => { for (const c of s.cases) for (const p of c.purchases) if (ids.includes(p.id)) CRM.setInvoices(s, c, { [p.id]: null }); });
    el.closest('dialog').close();
    return 'Faktura je zrušená a zase se na ni čeká.';
  },
  async faktura(el, f) {
    const n = await change((s) => CRM.invoiceMany(s, Number(el.dataset.supplierId), text(f, 'invoiceNo'), text(f, 'invoiceOn') || today(), f.getAll('rows').map(Number), f.has('arrived')));
    el.closest('dialog')?.close();
    return `Faktura ${text(f, 'invoiceNo')} je zapsaná${n > 1 ? `. Počet zakázek: ${n}` : ''}.`;
  },
  async zamerit(el, f) {
    const id = Number(el.dataset.row);
    const photos = await readPhotos(el);
    const params = {};
    f.getAll('label').forEach((label, i) => { const v = text(f, `v${i}`); if (v) params[label] = v; });
    const data = { form: Number(f.get('form')) || 0, width: whole(f, 'width', 'Šířka'), height: whole(f, 'height', 'Výška'), qty: whole(f, 'qty', 'Počet kusů') || 1, place: text(f, 'place'), note: text(f, 'note'), params };
    const gaps = await change((s) => {
      const c = CRM.find(s, id);
      const form = s.settings.forms.find((x) => x.id === data.form);
      let it = c.items.find((x) => x.id === Number(el.dataset.item));
      if (!it) c.items.push(it = { id: CRM.newId(s), category: form?.category || c.category, subtype: '', name: form?.name ?? '', supplier: c.purchases.length === 1 ? c.purchases[0].supplier : 0 });
      Object.assign(it, data);
      it.name ||= form?.name ?? '';
      attach(s, c, it.id, photos);
      CRM.log(s, c, `Zaměřeno: ${it.name || CATEGORIES[it.category]}${it.width ? ` ${it.width} × ${it.height ?? '?'}` : ''}`);
      return CRM.missing(s, it);
    }, photos);
    pendingFlash = gaps.length ? `Uloženo. Ještě chybí: ${gaps.join(', ')}.` : 'Výrobek je zaměřený.';
    go(`#/zamerit/${id}`);
    return null;
  },
  async formular(el, f) {
    const data = { name: text(f, 'name'), category: text(f, 'category'), fields: String(f.get('fields')).replace(/\r/g, '').trim() };
    if (!data.name) throw new UserError('Vyplňte název výrobku.');
    await change((s) => {
      const x = s.settings.forms.find((y) => y.id === Number(el.dataset.row));
      if (x) Object.assign(x, data);
      else s.settings.forms.push({ id: CRM.newId(s) + 1000, ...data });
    });
    return 'Uloženo.';
  },
  async formularpryc(el) { await change((s) => { s.settings.forms = s.settings.forms.filter((x) => x.id !== Number(el.dataset.row)); }); return 'Typ výrobku je smazaný.'; },
  async hotovo(el) {
    const id = Number(el.dataset.row);
    const c = await change((s) => { const x = CRM.find(s, id); CRM.setStep(s, x, el.dataset.step, today()); return x; });
    openJobs.clear();
    if (/^#\/zamerit/.test(location.hash)) {
      pendingFlash = CRM.toOrder(c) ? h`${c.customer}: zaměřeno. Teď můžete objednat. ${orderLink(id)}` : `${c.customer}: zaměřeno.`;
      go(`#/z/${id}`);
      return null;
    }
    const key = el.dataset.step === 'montaz' && 'montaz';
    return h`${c.customer}: ${STEPS[c.section][el.dataset.step].toLowerCase()}. ${key ? h`<button class="link" data-mail="${key}" data-row="${id}">Napsat e-mail</button>` : ''}<a class="link" href="#/z/${id}">Otevřít záznam</a>${undoLink(id, el.dataset.step)}`;
  },
  async odlozit(el) {
    await change((s) => { CRM.find(s, Number(el.dataset.row)).snooze[el.dataset.kind] = today(7); });
    return `Připomene se znovu ${d(today(7))}`;
  },
  async novyservis(el) {
    const c = await change((s) => CRM.createService(s, Number(el.dataset.row)));
    pendingFlash = h`Servis ${CRM.numberOf(c)} je založený. <button class="link" data-plan="${c.id}">Naplánovat</button><button class="link" data-mail="pravidelny" data-row="${c.id}">Napsat e-mail</button>`;
    go(`#/z/${c.id}`);
    return null;
  },
  interval: (el, f) => onCase((s, c) => {
    c.serviceEvery = Number(f.get('every'));
    c.serviceOn = c.serviceEvery ? text(f, 'on') : '';
    delete c.snooze.servis;
    CRM.log(s, c, `Pravidelný servis: ${c.serviceEvery ? EVERY[c.serviceEvery].toLowerCase() : 'nehlídat'}`);
  }),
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
    const percent = whole(f, 'deposit', 'Obvyklá záloha');
    if (percent > 100) throw new UserError('Procento zálohy může být nejvýš 100.');
    await change((s) => { s.settings.deposit = percent || null; });
    return 'Uloženo.';
  },
  async hlidani(el, f) {
    const days = {};
    for (const k of Object.keys(CRM.WATCH)) days[k] = whole(f, k, 'Počet dnů') ?? CRM.WATCH[k];
    await change((s) => { s.settings.watch = days; s.settings.hours = Number(f.get('hours')) || 1; });
    return 'Uloženo.';
  },
  async podpis(el, f) { await change((s) => { s.settings.signature = text(f, 'signature').replace(/\r/g, ''); }); return 'Uloženo.'; },
  async sablona(el, f) {
    await change((s) => { s.settings.mails[el.dataset.key] = { subject: text(f, 'subject'), body: String(f.get('body')).replace(/\r/g, '') }; });
    return 'Uloženo.';
  },
  async sablonapuvodni(el) { await change((s) => { delete s.settings.mails[el.dataset.key]; }); return 'Šablona má zase původní text.'; },
  async zdarma(el) {
    const c = await onCase((s, x) => { CRM.setFree(s, x, !x.free); return x; }, [], rowId(el));
    return !c.free ? 'Zakázka se bude platit.' : c.steps.dokonceno ? 'Bez placení. Zakázka je vyřízená, najdete ji ve Vyřízených.' : 'Bez placení. Uzavře se, jakmile bude práce hotová.';
  },
  vyrizeno(el) {
    const c = CRM.find(S, Number(el.dataset.row));
    if (c.steps.dokonceno) return `Zakázka je vyřízená. Znovu se otevře, když na ose vrátíte ${c.free ? 'krok Namontováno' : 'krok Namontováno nebo Zaplaceno'}.`;
    return `Vyřízeno se potvrdí samo po montáži a zaplacení. Teď chybí ${CRM.lacks(c)}.`;
  },
  async krokpryc(el) {
    const id = rowId(el);
    const step = el.dataset.step;
    const c = await change((s) => { const x = CRM.find(s, id); CRM.setStep(s, x, step, null); return x; });
    document.getElementById('okno')?.close();
    return `${c.customer}: krok ${stepName(c, step)} je vrácený zpět.`;
  },
  async zrusit(el, f) {
    const c = await onCase((s, x) => { CRM.setCancelled(s, x, !x.cancelled, [text(f, 'why'), text(f, 'reason')].filter(Boolean).join(': ')); return x; });
    if (CRM.toStorno(c).length) after = () => openStorno(c.id);
    return c.cancelled ? 'Zrušeno. Obnovit to můžete v Možnostech.' : 'Obnoveno.';
  },
  async smazat() {
    const c = await onCase((s, x) => { x.deleted = true; CRM.log(s, x, 'Přesunuto do koše'); return x; });
    pendingFlash = 'Záznam je v koši. Obnovit ho můžete v Nastavení.';
    go(href(SECTIONS[c.section].path));
    return null;
  },
  poznamka: (el, f) => onCase((s, c) => { if (text(f, 'text')) CRM.log(s, c, text(f, 'text'), 'poznamka'); }, [], rowId(el)),
  async produkt(el, f) {
    const id = Number(el.dataset.item);
    const data = itemData(f);
    const photos = await readPhotos(el);
    await onCase((s, c) => {
      let it = c.items.find((x) => x.id === id);
      if (id && !it) throw new UserError('Produkt už neexistuje.');
      if (it) Object.assign(it, data);
      else c.items.push(it = { id: CRM.newId(s), ...data, supplier: 0, form: 0, params: {} });
      CRM.setSupplier(s, c, it, supplierFrom(s, f));
      attach(s, c, it.id, photos);
      CRM.log(s, c, `${id ? 'Upraven' : 'Přidán'} produkt: ${data.name || CATEGORIES[data.category]}`);
    }, photos);
    if (f.get('more')) after = () => document.getElementById('produkt-novy')?.showModal();
  },
  produktpryc: (el) => onCase((s, c, ph) => {
    const id = Number(el.dataset.item);
    const it = c.items.find((x) => x.id === id);
    if (!it) return;
    dropPhotos(c, ph, (p) => p.item === id);
    c.items = c.items.filter((x) => x !== it);
    CRM.log(s, c, `Smazán produkt: ${it.name || CATEGORIES[it.category]}${it.width || it.height ? ` (${mm(it.width)} × ${mm(it.height)})` : ''}`);
  }),
  async fotky(el) {
    const id = rowId(el);
    const photos = await readPhotos(el);
    const kind = el.dataset.kind ?? '';
    if (photos.length) await onCase((s, c) => { attach(s, c, Number(el.dataset.item), photos, kind); if (el.dataset.complaint) c.photos.slice(-photos.length).forEach((p) => { p.complaint = Number(el.dataset.complaint); }); CRM.log(s, c, `Přidané fotky${{ pred: ' před', po: ' po' }[kind] ?? ''}: ${photos.length}`); }, photos, id);
  },
  fotkapryc: (el) => onCase((s, c, ph) => { dropPhotos(c, ph, (p) => p.id === el.dataset.photoId); CRM.log(s, c, 'Smazána fotka'); }, [], rowId(el)),
  nakup: (el, f) => onCase((s, c) => {
    const id = Number(el.dataset.row);
    const data = { supplier: supplierFrom(s, f), orderedOn: text(f, 'orderedOn'), dueOn: text(f, 'dueOn'), arrivedOn: text(f, 'arrivedOn'), invoiceNo: text(f, 'invoiceNo'), invoiceOn: text(f, 'invoiceOn'), note: text(f, 'note') };
    if (!data.supplier) throw new UserError('Vyberte dodavatele.');
    if (data.invoiceNo) data.invoiceOn ||= today();
    const p = c.purchases.find((x) => x.id === id);
    if ((data.invoiceOn && !p?.invoiceOn) || (data.arrivedOn && !p?.arrivedOn)) data.orderedOn ||= data.invoiceOn || data.arrivedOn;
    if (p) Object.assign(p, data);
    else c.purchases.push({ id: CRM.newId(s), ...data });
    const chosen = f.getAll('items').map(Number);
    for (const i of c.items) {
      if (chosen.includes(i.id)) CRM.setSupplier(s, c, i, data.supplier);
      else if (i.supplier === data.supplier) i.supplier = 0;
    }
    CRM.log(s, c, `${p ? 'Upravena' : 'Přidána'} objednávka: ${s.suppliers.find((x) => x.id === data.supplier).name}${data.invoiceNo ? `, FAP ${data.invoiceNo}` : ''}`);
    CRM.syncPurchases(s, c);
  }),
  nakuppryc: (el) => onCase((s, c) => {
    const p = c.purchases.find((x) => x.id === Number(el.dataset.row));
    c.purchases = c.purchases.filter((x) => x !== p);
    if (p && !c.purchases.some((x) => x.supplier === p.supplier)) c.items.forEach((i) => { if (i.supplier === p.supplier) i.supplier = 0; });
    CRM.log(s, c, 'Smazána objednávka u dodavatele'); }),
  async jsem(el) {
    await change((s) => { s.me = Number(el.dataset.user); });
    go('#/');
    return `S CRM teď pracuje ${S.users.find((u) => u.id === S.me).name}.`;
  },
  async ja(el, f) { await change((s) => { s.me = Number(f.get('me')); }); return 'Uloženo.'; },
  async clovek(el, f) {
    const data = { name: text(f, 'name'), mark: text(f, 'mark').toUpperCase(), color: text(f, 'color'), installer: f.has('installer') };
    if (!data.name) throw new UserError('Vyplňte jméno.');
    await change((s) => {
      const u = s.users.find((x) => x.id === Number(el.dataset.row));
      if (u && u.id === s.me && !f.has('active')) throw new UserError('Nejdřív nahoře vyberte, že pracuje někdo jiný.');
      if (u) Object.assign(u, data, { active: f.has('active') });
      else s.users.push({ id: CRM.newId(s), ...data, active: true });
    });
    return 'Uloženo.';
  },
  async dodavatel(el, f) {
    const data = Object.fromEntries(['name', 'phone', 'email', 'note'].map((k) => [k, text(f, k)]));
    await change((s) => {
      const id = Number(el.dataset.row);
      if (!data.name) throw new UserError('Vyplňte název dodavatele.');
      if (s.suppliers.some((x) => x.id !== id && CRM.fold(x.name) === CRM.fold(data.name))) throw new UserError(`Dodavatel „${data.name}“ už v seznamu je.`);
      const x = s.suppliers.find((y) => y.id === id);
      if (x) Object.assign(x, data, { active: f.has('active') });
      else s.suppliers.push({ id: CRM.newId(s), ...data, active: true });
    });
    return 'Uloženo.';
  },
  async cisla(el, f) {
    const last = {};
    for (const [k, l] of [['zakazka', 'Zakázky'], ['horrman', 'Hörmann'], ['servis', 'Servis']]) last[k] = whole(f, k, l) ?? 0;
    await change((s) => { s.settings = { ...s.settings, last, lastYear: new Date().getFullYear(), yearly: f.has('yearly') }; });
    return 'Uloženo.';
  },
  async obnovit(el) {
    await change((s) => { const c = s.cases.find((x) => x.id === Number(el.dataset.row)); c.deleted = false; CRM.log(s, c, 'Obnoveno z koše'); });
    return 'Záznam je obnovený.';
  },
  async zaloha() {
    const st = await store('photos');
    const [keys, blobs] = await Promise.all([wait(st.getAllKeys()), wait(st.getAll())]);
    const photos = {};
    for (const [i, k] of keys.entries()) {
      photos[k] = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blobs[i]); });
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'janajanu-crm', state: S, photos })], { type: 'application/json' }));
    a.download = `crm-zaloha-${today()}.json`;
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
  if (data?.app !== 'janajanu-crm' || data.state?.version !== 1) throw new UserError('Tohle není záloha z tohoto CRM.');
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
  document.querySelectorAll('.fpanel[open]').forEach((x) => { if (!t.closest('.fpanel')) x.open = false; });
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
  const spread = t.closest('.item.can');
  if (spread && !t.closest('a, summary, label, input, .dots, .spec, button:not([data-spread])')) {
    const open = spread.classList.toggle('open');
    folds.set(spread.dataset.key, open);
    spread.querySelectorAll('[data-spread]').forEach((x) => x.setAttribute('aria-expanded', open));
    fitNotes();
    return;
  }
  const opener = t.closest('[data-open]');
  const planner = t.closest('[data-plan]');
  const mailer = t.closest('[data-mail]');
  const order = t.closest('[data-order]');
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
  const orders = t.closest('[data-orders]');
  if (orders) {
    openOrders(Number(orders.dataset.orders));
    return;
  }
  const printer = t.closest('[data-print]');
  if (printer) {
    openPrint(printer.dataset.print, printer.dataset.kind, printer.dataset.who);
    return;
  }
  const sure = t.closest('[data-sure]');
  if (sure) {
    openSure(Number(sure.dataset.sure), sure.dataset.step);
    return;
  }
  for (const [key, open] of [['delivery', openDelivery], ['storno', openStorno], ['part', openPart], ['solve', openSolve], ['call', openCall], ['convert', openConvert], ['payments', openPayments], ['cost', openPrice], ['advance', (id) => openPayments(id, 0, true)], ['deposit', openDeposit], ['issue', (id) => openDeposit(id, true)], ['away', () => openAway()]]) {
    const el = t.closest(`[data-${key}]`);
    if (el) {
      open(Number(el.dataset[key]));
      return;
    }
  }
  const draft = t.closest('[data-draft]');
  if (draft) {
    openDraft(draft.dataset.draft);
    return;
  }
  const vendor = t.closest('[data-complain], [data-claimmail], [data-verdict], [data-claimedit], [data-route], [data-visit-ask]');
  if (vendor) {
    vendor.closest('dialog:not(#karta)')?.close();
    const { complain, claimmail, verdict, row, purchase, pick, claimedit, route: way, id: which } = vendor.dataset;
    if (vendor.dataset.visitAsk) openVisit(Number(row), Number(which), vendor.dataset.visitAsk);
    else if (complain) openComplaint(Number(complain), Number(purchase) || 0, Number(pick) || 0);
    else if (claimmail) openClaimMail(Number(row), Number(claimmail));
    else if (claimedit) openClaimEdit(Number(row), Number(which), claimedit);
    else if (way) openRoute(Number(row), Number(way));
    else openVerdict(Number(row), Number(verdict));
    return;
  }
  const stuck = t.closest('[data-unfinished]');
  if (stuck) {
    openUnfinished(Number(stuck.dataset.unfinished), visitOf(stuck));
    return;
  }
  const stepper = t.closest('[data-step-row]');
  if (stepper) {
    const c = CRM.find(S, Number(stepper.dataset.stepRow));
    const k = stepper.dataset.stepKey;
    popup(stepDialog(c, k, stepName(c, k)), `krok-${k}`);
    return;
  }
  const arrivals = t.closest('[data-arrivals]');
  if (arrivals) {
    openArrivals(Number(arrivals.dataset.arrivals));
    return;
  }
  const bill = t.closest('[data-supplierinvoice]');
  if (bill) {
    openSupplierInvoice(Number(bill.dataset.supplierinvoice), { pick: Number(bill.dataset.pick) || 0 });
    return;
  }
  const billEdit = t.closest('[data-invoiceedit]');
  if (billEdit) {
    openInvoiceEdit(billEdit.dataset.invoiceedit.split(',').map(Number));
    return;
  }
  const invoice = t.closest('[data-invoice]');
  if (invoice) {
    openInvoice(Number(invoice.dataset.row), Number(invoice.dataset.invoice));
    return;
  }
  if (order) {
    order.closest('dialog:not(#karta)')?.close();
    openOrder(Number(order.dataset.row), Number(order.dataset.order), order.dataset.key);
    return;
  }
  if (planner || mailer) {
    ev.preventDefault();
    if (planner) openPlan(Number(planner.dataset.plan), Boolean(planner.dataset.install), visitOf(planner));
    else openMail(Number(mailer.dataset.row), mailer.dataset.mail);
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

/* Okno otevřené z řádku seznamu vždy řekne, koho se týká. */
document.addEventListener('click', (ev) => {
  const row = ev.target.closest('.c8 .btn')?.closest('.tr');
  const title = row && document.querySelector('dialog[open] h2');
  if (!title) return;
  const c = CRM.find(S, Number(row.querySelector('.open').getAttribute('href').split('/').pop()));
  if (!title.closest('dialog').textContent.includes(c.customer)) title.insertAdjacentHTML('afterend', h`<p><b>${c.customer}</b>, ${[`${SECTIONS[c.section].one.toLowerCase()} ${CRM.numberOf(c)}`, goods(c)].filter(Boolean).join(', ')}</p>`.s);
});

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
  if (el.matches('[data-form]')) {
    const form = el.closest('form');
    const f = new FormData(form);
    const c = CRM.find(S, Number(form.dataset.row));
    const params = { ...c.items.find((x) => x.id === Number(form.dataset.item))?.params };
    f.getAll('label').forEach((label, i) => { params[label] = text(f, `v${i}`); });
    form.querySelector('.mfields').innerHTML = esc(measureFields(el.value, params));
    return;
  }
  if (el.matches('[data-template]')) {
    const form = el.closest('form');
    const m = CRM.mail(S, CRM.find(S, Number(form.dataset.row)), el.value);
    form.elements.subject.value = m.subject;
    form.elements.body.value = m.body;
    return;
  }
  if (el.matches('[data-claimday]')) { // nové datum uplatnění posune i zákonnou lhůtu
    if (el.value) el.form.elements.deadline.value = CRM.addDays(el.value, CRM.LEGAL_DAYS);
    return;
  }
  if (el.matches('[data-claim]')) {
    const fault = el.closest('.claim').querySelector('textarea');
    fault.disabled = !el.checked;
    lateGoods(el.form);
    if (el.checked) fault.focus();
    return;
  }
  if (el.matches('[data-invoicefrom]')) {
    openSupplierInvoice(Number(el.value), { no: el.form.elements.invoiceNo?.value, on: el.form.elements.invoiceOn?.value });
    return;
  }
  if (el.matches('[data-supplier]')) {
    const box = el.closest('.supwrap').querySelector('[data-supplier-new]');
    box.hidden = el.value !== 'new';
    box.querySelector('input').required = !box.hidden;
    if (!box.hidden) box.querySelector('input').focus();
  }
  if (el.closest('form[data-do=plan], form[data-do=presun]') && ['date', 'users', 'time', 'hours'].includes(el.name)) planWarn(el.form, el.name);
  const form = el.closest('[data-auto]');
  if (form && (el.type !== 'file' || el.files.length)) form.requestSubmit();
});

/* Přetahování karet na nástěnce a v kalendáři */
let dragged = 0;
let draggedFrom = 0;
let draggedVisit = 0;
let draggedGrab = 0; // kde byl záznam uchopený, v minutách od začátku
let dropped = false;
const TARGETS = '.lane, .cell, .dropday, .tcol';
/** Krátká zpráva dole, vidět i při odrolované stránce. */
function toast(message, host = document.body) {
  document.getElementById('hlaska')?.remove();
  host.insertAdjacentHTML('beforeend', h`<p id="hlaska" role="status">${message}</p>`.s);
  const box = document.getElementById('hlaska');
  setTimeout(() => box.remove(), 7000);
}
const draggedView = () => { const c = CRM.find(S, dragged); return draggedVisit ? CRM.visits(c).find((v) => v.visit === draggedVisit) : c; };
/** Při přetahování ukáže, kdo má čas a kdo ne a proč. */
function markTargets() {
  if (!dragged) return;
  const hours = draggedView().plannedHours || S.settings.hours;
  for (const x of app.querySelectorAll('.cal .cell[data-user], .tcol, .dropday')) {
    const { day } = x.dataset;
    const user = Number(x.dataset.user);
    const off = user && CRM.awayOn(S, user, day);
    const total = user ? hoursOf(dayJobs(user, day, dragged, draggedVisit)) + hours : 0;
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
  const card = ev.target.closest?.('.ticket, .ev[draggable=true]');
  if (!card) return;
  if (card.dataset.locked) {
    ev.preventDefault();
    toast(card.dataset.locked);
    return;
  }
  dropped = false;
  dragged = Number(card.dataset.id ?? card.dataset.plan);
  draggedFrom = Number(card.dataset.from);
  draggedVisit = Number(card.dataset.visit) || 0;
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
  if (!lane.matches('.lane')) {
    const [day, from, to, visit] = [lane.dataset.day, draggedFrom, Number(lane.dataset.user), draggedVisit];
    const time = lane.matches('.tcol') ? clock(hourAt(lane, ev.clientY)) : '';
    const v = draggedView();
    if (v.plannedOn === day && from === to && (!time || time === v.plannedTime)) {
      toast(`${v.customer} už na tomhle místě je. Čas změníte kliknutím na záznam.`);
      return;
    }
    openMove(id, day, from, to, visit, time);
    return;
  }
  const step = lane.dataset.lane;
  run(async () => {
    const c = CRM.find(S, id);
    if (c.section === 'servis') {
      if (step === CRM.stage(c)) return null;
      if (step === 'novy') throw new UserError('Mezi nové se servis vrátí, když zrušíte jeho termín nebo díl.');
      if (step === 'znovu') throw new UserError('Sem servis patří, když v jeho termínu zvolíte Nedokončeno.');
      ({ plan: openPlan, dil: openPart, vyreseno: openSolve })[step](id);
      return null;
    }
    const keys = Object.keys(STEPS[c.section]);
    const now = keys.indexOf(CRM.stage(c));
    if (keys.indexOf(step) === now || (c.steps[step] && step === 'zaplaceno')) return null;
    if (keys.indexOf(step) < now) throw new UserError('Krok zpět zrušíte v detailu zakázky.');
    if (step === 'termin') {
      // Montáž potřebuje den a montéry, proto se otevře rovnou formulář.
      openPlan(id, true);
      return null;
    }
    if (step === 'objednano') {
      openOrders(id);
      return null;
    }
    if (step === 'dorazilo') {
      openDelivery(id);
      return null;
    }
    if (step === 'fap' && c.purchases.length) {
      openArrivals(id);
      return null;
    }
    await change((s) => CRM.setStep(s, CRM.find(s, id), step, today()));
    if (step === 'zaplaceno' && !CRM.find(S, id).steps.dokonceno) return h`${c.customer}: zaplaceno. Do Vyřízených se přesune, jakmile bude práce hotová.${undoLink(id, step)}`;
    if (CRM.find(S, id).steps.dokonceno) return h`${c.customer}: hotovo, přesunuto do <a href="#/vyrizene">Vyřízených</a>.${undoLink(id, step)}`;
    return h`${c.customer}: ${STEPS[c.section][step].toLowerCase()}. ${step === 'zamereno' && CRM.toOrder(CRM.find(S, id)) ? orderLink(id) : CRM.MAILS[step] ? h`<button class="link" data-mail="${step}" data-row="${id}">Napsat e-mail</button>` : ''}${undoLink(id, step)}`;
  });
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

/* Hledání mezi zaškrtávacími řádky */
document.addEventListener('input', (ev) => {
  if (!ev.target.matches('[data-sift]')) return;
  const words = CRM.wordsOf(ev.target.value);
  ev.target.closest('fieldset').querySelectorAll('.sift label').forEach((l) => { const t = CRM.fold(l.textContent); l.hidden = !words.every((w) => t.includes(w)); });
});

/** Nabídka u produktu dole na obrazovce by jinak zůstala schovaná. */
document.addEventListener('toggle', (ev) => { if (ev.target.open && ev.target.matches?.('.item .dots')) ev.target.lastElementChild.scrollIntoView({ block: 'nearest' }); }, true);
document.addEventListener('toggle', (ev) => { if (ev.target.dataset?.fold && ev.target.isConnected) { folds.set(ev.target.dataset.fold, ev.target.open); fitNotes(); } }, true);
document.addEventListener('toggle', (ev) => { if (ev.target.matches?.('.job') && ev.target.isConnected) openJobs.set(Number(ev.target.dataset.case), ev.target.open); }, true);

document.addEventListener('keydown', (ev) => {
  const menu = ev.key === 'Escape' && document.querySelector('.dots[open], .fpanel[open]');
  if (menu) { menu.open = false; menu.querySelector('summary').focus(); }
  else if (ev.key === 'Escape' && app.querySelector('.panes') && !document.querySelector('dialog[open]') && !ev.target.matches('input, textarea, select')) go(beside);
});

/* Procento z ceny rovnou spočítá zálohu. */
document.addEventListener('input', (ev) => {
  if (!ev.target.matches('[data-percent]')) return;
  const { price, percent, amount } = ev.target.form.elements;
  const number = (v) => Number(String(v).replace(/[^\d,.]/g, '').replace(',', '.')) || 0;
  const sum = number(price ? price.value : percent.dataset.price) * number(percent.value) / 100;
  if (sum) amount.value = Math.round(sum);
});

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
  if (!document.querySelector('dialog[open], form.big, form.invoice')) render();
});

load().then(render).then(syncCard).catch((e) => {
  console.error(e);
  app.innerHTML = '<main><div class="notice"><h1>Data se nepodařilo otevřít</h1><p>Prohlížeč nepovolil ukládání. Zkuste to mimo anonymní okno.</p></div></main>';
});

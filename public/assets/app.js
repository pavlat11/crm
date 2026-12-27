'use strict';
const base = document.body.dataset.base;

document.addEventListener('click', (ev) => {
  const open = ev.target.closest('[data-open]');
  if (open) {
    open.closest('dialog')?.close();
    document.getElementById(open.dataset.open).showModal();
    return;
  }
  if (ev.target.closest('[data-close]')) ev.target.closest('dialog').close();
  if (ev.target.closest('[data-back]')) history.back();

  const photo = ev.target.closest('[data-photo]');
  if (photo && !ev.ctrlKey && !ev.metaKey) {
    ev.preventDefault();
    const box = document.createElement('dialog');
    box.id = 'prohlizec';
    const img = new Image();
    img.src = photo.href;
    img.alt = 'Fotka, kliknutím zavřete';
    box.append(img);
    box.addEventListener('click', () => box.close());
    box.addEventListener('close', () => box.remove());
    document.body.append(box);
    box.showModal();
  }
});

document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.matches('[data-supplier]')) toggleSupplier(el);
  const form = el.closest('[data-autosubmit]');
  if (form && (el.type !== 'file' || el.files.length)) form.requestSubmit();
});

function toggleSupplier(select) {
  const box = select.closest('form').querySelector('[data-supplier-new]');
  const on = select.value === 'new';
  box.hidden = !on;
  box.querySelector('input').required = on;
  if (on) box.querySelector('input').focus();
}

/* Phone photos have several MB. Shrinking them first makes uploads work on a weak signal. */
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.86));
    return new File([blob], 'foto.jpg', { type: 'image/jpeg' });
  } catch {
    return file; // The server decides whether it can read it.
  }
}

document.addEventListener('submit', async (ev) => {
  const form = ev.target;
  if (form.dataset.confirm && !confirm(form.dataset.confirm)) {
    ev.preventDefault();
    return;
  }
  if (form.method !== 'post') return;
  if (form.dataset.sent) {
    ev.preventDefault();
    return;
  }
  form.dataset.sent = '1';
  form.classList.add('busy');
  const input = form.querySelector('[data-photos]');
  if (input?.files.length && !form.dataset.ready) {
    ev.preventDefault();
    const files = new DataTransfer();
    for (const f of input.files) files.items.add(await shrink(f));
    input.files = files.files;
    form.dataset.ready = '1';
    delete form.dataset.sent;
    form.requestSubmit(ev.submitter);
  }
});

// Coming back with the Back button must leave the forms usable.
addEventListener('pageshow', () => {
  document.querySelectorAll('form[data-sent]').forEach((f) => {
    delete f.dataset.sent;
    delete f.dataset.ready;
    f.classList.remove('busy');
  });
  document.querySelectorAll('[data-supplier]').forEach((s) => s.value === 'new' && toggleSupplier(s));
});

/* Known customers under the name field */
const customer = document.querySelector('[data-customer]');
if (customer) {
  const form = customer.form;
  const box = document.createElement('div');
  box.className = 'suggestions';
  box.hidden = true;
  customer.closest('.f').append(box);
  let timer;
  let last = 0;
  customer.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const turn = ++last;
      const res = await fetch(`${base}/zakaznici.json?q=${encodeURIComponent(customer.value)}`).catch(() => null);
      if (!res?.ok || turn !== last) return;
      const list = await res.json();
      box.replaceChildren(...list.map((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = c.customer;
        const s = document.createElement('small');
        s.textContent = [c.phone, c.address].filter(Boolean).join(', ');
        b.append(s);
        b.addEventListener('click', () => {
          for (const k of ['customer', 'contact', 'phone', 'email', 'address']) form.elements[k].value = c[k];
          box.hidden = true;
        });
        return b;
      }));
      box.hidden = !list.length;
    }, 200);
  });
  customer.closest('.f').addEventListener('focusout', (ev) => {
    if (!ev.relatedTarget || !box.contains(ev.relatedTarget)) setTimeout(() => { box.hidden = true; }, 150);
  });
}

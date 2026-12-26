import { h, svg, ask, tell, pick, share } from './ui.js';
import { FIELDS, parse } from './parser.js';
import * as store from './store.js';
import * as backup from './backup.js';
import * as images from './images.js';
import * as capture from './capture.js';
import { read } from './reader.js';

const app = document.getElementById('app');
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
let inBrowser = false;          // chose to carry on in Safari
let leaving = null;             // set by the edit screen: may we leave it?
let here = location.hash;
let turn = 0;                   // guards against a slow screen drawing over a newer one
let urls = [];
let updated = null;

const go = (hash) => { location.hash = hash; };
/** Leaves a screen without keeping it in the back history. */
const swap = (hash) => { history.replaceState(null, '', hash); route(); };
function picture(bytes) {
  const u = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
  urls.push(u);
  return u;
}
function show(...kids) {
  app.replaceChildren(...kids.flat().filter(Boolean));
  scrollTo(0, 0);
}
const failed = () => tell("That didn't work", "This device couldn't save the change. Check that it has free space, and that you aren't in a private window.");

addEventListener('hashchange', async () => {
  if (location.hash === here) return;
  if (leaving && !leaving.clean()) {
    const to = location.hash;
    history.pushState(null, '', here);          // stay put while asking
    if (document.querySelector('dialog')) return;
    if (!(await ask('Leave without saving?', 'Your changes to this card will be lost.', [['Keep editing', false, 'main'], ['Leave', true, 'quiet danger']]))) return;
    swap(to);
    return;
  }
  route();
});

async function route() {
  leaving = null;
  here = location.hash;
  const mine = ++turn, old = urls;
  urls = [];
  const [, page, id] = here.split('/');
  try {
    if (ios && !installed && !inBrowser) install();
    else if (page === 'card') await cardPage(id, () => mine === turn);
    else if (page === 'edit' || page === 'new') await editPage(page === 'edit' ? id : null, () => mine === turn);
    else await indexPage(() => mine === turn);
  } catch (e) {
    console.error(e);
    show(h('h1', { class: 'home' }, 'Med Cards'), h('p', null, "Your cards couldn't be opened. Close the app fully and open it again. If you're in a private window, use a normal one."));
  }
  old.forEach((u) => URL.revokeObjectURL(u));
}

// ---- first visit on an iPhone ----

function install() {
  show(h('div', { class: 'install' },
    h('h1', { class: 'home' }, 'Add Med Cards to your Home Screen'),
    h('p', null, 'Do this before adding any cards. Cards added here in Safari stay in Safari and will not appear in the app.'),
    h('ol', null,
      h('li', null, 'Tap the Share button, a square with an arrow pointing up. You may need to tap the \u2026 button first.'),
      h('li', null, 'Scroll down and tap Add to Home Screen, then Add.'),
      h('li', null, 'Open Med Cards from its new icon.')),
    h('p', { class: 'soft note' }, 'Your cards are kept only on this device. They are never uploaded.'),
    h('button', { type: 'button', class: 'quiet', onclick: () => { inBrowser = true; route(); } }, 'Use it in Safari anyway')));
}

// ---- index ----

async function indexPage(current) {
  const { cards, unsaved } = await store.load();
  const thumbs = await Promise.all(cards.map((c) => store.photo(c.id, 'thumb')));
  if (!current()) return;
  const list = h('ul', { class: 'list' }, cards.map((c, i) => h('li', { class: 'row', 'data-id': c.id },
    h('button', { type: 'button', class: 'open', onclick: () => go(`#/card/${c.id}`) },
      thumbs[i] ? h('img', { class: 'thumb', src: picture(thumbs[i]), alt: '', draggable: 'false' }) : h('span', { class: 'thumb' }),
      h('span', { class: 'words' }, h('b', null, c.name), c.values.member && h('span', { class: 'soft' }, c.values.member))),
    cards.length > 1 && h('button', { type: 'button', class: 'handle', 'aria-label': `Move ${c.name}. Drag, or use the up and down arrow keys.` },
      svg('svg', { width: 24, height: 24, 'aria-hidden': 'true' }, svg('path', { d: 'M4 8h16M4 12h16M4 16h16', stroke: 'currentColor', 'stroke-width': 2 }))))));
  sortable(list);
  show(h('h1', { class: 'home' }, 'Med Cards'),
    updated && h('div', { class: 'update' }, 'A new version is ready.', h('button', { type: 'button', class: 'quiet', onclick: () => updated.postMessage('update') }, 'Update')),
    cards.length ? list : h('p', { class: 'soft list' }, 'No cards yet. Take a photo of the front and back of a card and it will show up here.'),
    h('button', { type: 'button', class: 'main', onclick: () => go('#/new') }, 'Add a card'),
    h('div', { class: 'foot soft' },
      cards.length > 0 && h('p', { class: 'due' }, unsaved ? 'Your latest changes are not backed up. Your cards exist only on this device.' : 'All cards are in your last backup.'),
      cards.length > 0 && h('button', { type: 'button', class: 'quiet', onclick: saveBackup }, 'Back up'),
      h('button', { type: 'button', class: 'quiet', onclick: restoreBackup }, 'Restore a backup')));
}

function sortable(list) {
  const ids = () => [...list.children].map((r) => r.dataset.id);
  const persist = () => store.reorder(ids()).catch(failed);
  let held = null, startY = 0, y = 0, before = '';

  /** Neighbours step around the held row; the held row itself never leaves the page, so the finger keeps its grip. */
  const settle = () => {
    const place = () => { held.style.transform = `translateY(${y + scrollY - startY}px)`; };
    place();
    for (;;) {
      const box = held.getBoundingClientRect(), mid = box.top + box.height / 2;
      const next = held.nextElementSibling, prev = held.previousElementSibling;
      const past = (r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; };
      // getAnimations: a row that is still sliding is measured where it will end up.
      const down = next && !next.getAnimations().length && mid > past(next), up = prev && !prev.getAnimations().length && mid < past(prev);
      if (!down && !up) return;
      const other = down ? next : prev, from = other.getBoundingClientRect().top, was = held.offsetTop;
      if (down) held.before(other); else held.after(other);
      startY += held.offsetTop - was;
      place();
      const slid = from - other.getBoundingClientRect().top;
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        other.animate([{ transform: `translateY(${slid}px)` }, { transform: 'none' }], { duration: 130, easing: 'ease-out' });
      }
    }
  };
  const tick = () => {
    if (!held) return;
    const edge = 72, by = y < edge ? -9 : y > innerHeight - edge ? 9 : 0;
    if (by) scrollBy(0, by);
    settle();
    requestAnimationFrame(tick);
  };
  const drop = () => {
    if (!held) return;
    held.classList.remove('held');
    held.style.transform = '';
    held = null;
    if (ids().join() !== before) persist();
  };
  for (const handle of list.querySelectorAll('.handle')) {
    const row = handle.parentElement;
    handle.addEventListener('pointerdown', (e) => {
      if (held || e.button) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      held = row;
      y = e.clientY;
      startY = y + scrollY;
      before = ids().join();
      row.classList.add('held');
      requestAnimationFrame(tick);
    });
    handle.addEventListener('pointermove', (e) => { if (held === row) y = e.clientY; });
    handle.addEventListener('pointerup', () => { if (held === row) { settle(); drop(); } });
    handle.addEventListener('pointercancel', drop);
    handle.addEventListener('keydown', (e) => {
      const to = e.key === 'ArrowUp' ? row.previousElementSibling : e.key === 'ArrowDown' ? row.nextElementSibling : null;
      if (!to) return;
      e.preventDefault();
      if (e.key === 'ArrowUp') to.before(row); else to.after(row);
      handle.focus();
      persist();
    });
  }
}

// ---- backup ----

async function saveBackup() {
  let file;
  try { file = await backup.make(); } catch { failed(); return; }
  // The share menu only opens directly from a tap, so preparing and saving are two steps.
  const how = await ask('Your backup is ready', 'Save it somewhere safe, such as Files or iCloud Drive. It contains your card photos and numbers and has no password.',
    [['Save backup', () => share([file]), 'main'], ['Not now', null]]);
  if (!how) return;
  if (how === 'downloaded' && !(await ask('Did the backup save?', 'Check that the file is in your Files or Downloads.', [['Yes, it saved', true, 'main'], ['No', false]]))) return;
  await store.backedUp().catch(failed);
  route();
}

async function restoreBackup() {
  const file = await pick(ios ? '' : '.json,application/json');       // iOS greys out .json files when told to look for them
  if (!file) return;
  let entries;
  try { entries = await backup.open(file); } catch {
    tell("That isn't a Med Cards backup", 'Choose a file whose name starts with "Med Cards backup".');
    return;
  }
  if (!entries.length) { tell('This backup is empty', 'It has no cards in it.'); return; }
  const have = new Set((await store.load()).cards.map((c) => c.id)), same = entries.filter((e) => have.has(e.card.id)).length;
  const n = (k) => `${k} ${k === 1 ? 'card' : 'cards'}`;
  if (!(await ask(`Restore ${n(entries.length)}?`, same ? `${n(same)} already here will be replaced by the backup's version. Your other cards stay.` : 'They will be added to the cards already here.',
    [['Restore', true, 'main'], ['Cancel', false]]))) return;
  try {
    await backup.restore(entries);
    store.keep();
  } catch { failed(); }
  route();
}

// ---- one card ----

async function cardPage(id, current) {
  const card = (await store.load()).cards.find((c) => c.id === id);
  if (!card) { if (current()) swap('#/'); return; }
  const [front, back] = await Promise.all(['front', 'back'].map((s) => store.photo(id, s)));
  if (!current()) return;

  // Prepared now, because the share menu must open straight from the tap.
  const words = (card.name.match(/[\p{L}\p{N}]+/gu) || ['Card']).join(' ');
  const files = [[front, 'front'], [back, 'back']].filter(([b]) => b).map(([b, s]) => new File([b], `${words} ${s}.jpg`, { type: 'image/jpeg' }));

  let showingBack = false;
  const hint = h('p', { class: 'hint soft', 'aria-hidden': 'true' });
  const pic = front && h('img', { src: picture(front), alt: '' });
  const turner = h('span', { class: 'turn' }, pic, back && h('img', { src: picture(back), alt: '' }));
  const face = h('button', {
    type: 'button', class: 'face',
    onclick: () => { if (!back) { go(`#/edit/${id}`); return; } showingBack = !showingBack; label(); },
  }, turner);
  const label = () => {
    turner.classList.toggle('back', showingBack);
    const t = !back ? 'Front. Tap the card to add the back.' : showingBack ? 'Back. Tap the card to see the front.' : 'Front. Tap the card to see the back.';
    hint.textContent = t;
    face.setAttribute('aria-label', t);
  };
  label();
  if (pic) {
    pic.addEventListener('load', () => {
      const r = pic.naturalWidth / pic.naturalHeight;
      turner.style.aspectRatio = String(r);
      turner.style.maxWidth = `calc(62vh * ${r})`;
    });
  }
  const details = FIELDS.filter(([k]) => card.values[k]).map(([k, name]) => {
    const v = card.values[k], number = v.replace(/[^\d+]/g, '');
    return [h('dt', null, name), h('dd', { class: /^(memberId|group|rx)/.test(k) ? 'code' : null },
      k === 'phone' && number ? h('a', { href: `tel:${number}` }, v) : v)];
  });
  show(h('div', { class: 'bar' },
    h('button', { type: 'button', class: 'quiet', onclick: () => go('#/') }, 'Cards'), h('h1', null, card.name),
    h('button', { type: 'button', class: 'quiet', onclick: () => go(`#/edit/${id}`) }, 'Edit')),
  face, hint,
  h('button', {
    type: 'button', class: 'outline', disabled: !files.length,
    onclick: async () => {
      if ((await share(files, `${card.name} (${back ? 'front and back' : 'front'} of card)`)) === 'downloaded') {
        tell('Photos downloaded', "This browser can't open a share menu, so attach the photos to an email yourself.");
      }
    },
  }, back ? 'Email front and back' : 'Email front'),
  details.length ? h('dl', null, details.flat()) : h('p', { class: 'soft list' }, 'No details yet. Tap Edit to add them.'),
  h('button', {
    type: 'button', class: 'quiet danger',
    onclick: async () => {
      if (!(await ask('Delete this card?', "Its photos and details will be removed from this device. This can't be undone.", [['Keep', false, 'main'], ['Delete', true, 'quiet danger']]))) return;
      try { await store.remove(id); swap('#/'); } catch { failed(); }
    },
  }, 'Delete card'));
}

// ---- add or change a card ----

async function editPage(id, current) {
  const old = id && (await store.load()).cards.find((c) => c.id === id);
  if (id && !old) { if (current()) swap('#/'); return; }
  const stored = { front: null, back: null }, fresh = {};
  if (old) for (const side of ['front', 'back']) stored[side] = await store.photo(id, side);
  if (!current()) return;

  let reading = 0, filled = false, typed = false, saving = false;
  const status = h('p', { class: 'status soft', role: 'status' });
  const say = (s) => { status.textContent = reading ? 'Reading the card\u2026' : s; };
  const mark = () => { typed = true; };
  const box = (key, value) => {
    const p = { value, oninput: mark, autocomplete: 'off', spellcheck: 'false', autocapitalize: key === 'notes' ? 'sentences' : /^(name|member|plan)$/.test(key) ? 'words' : 'characters' };
    if (key === 'notes') { const t = h('textarea', { ...p, value: null }); t.value = value; return t; }
    return h('input', { ...p, type: key === 'phone' ? 'tel' : 'text', autocorrect: 'off' });
  };
  const inputs = { name: box('name', old?.name || '') };
  inputs.name.placeholder = 'Shown in your list';
  for (const [k] of FIELDS) inputs[k] = box(k, old?.values[k] || '');

  const slots = {};
  const fillSlot = (side) => {
    const bytes = fresh[side] || stored[side], word = side === 'front' ? 'Front' : 'Back';
    slots[side].replaceChildren(...(bytes ? [h('img', { src: picture(bytes), alt: '' }), h('span', null, word)] : [`Add ${side}`]));
    slots[side].setAttribute('aria-label', bytes ? `${word} photo. Tap to replace.` : `Add photo of the ${side}`);
  };
  for (const side of ['front', 'back']) {
    slots[side] = h('button', { type: 'button', class: 'slot', onclick: () => take(side) });
    fillSlot(side);
  }

  async function take(side) {
    const title = side === 'front' ? 'Front of card' : 'Back of card';
    let got = await ask(title, null, [['Take a photo', 'camera', 'main'], ['Choose a picture', () => pick('image/*'), 'outline'], ['Cancel', null]]);
    if (got === 'camera') got = await capture.camera(title);
    if (got === 'none') {
      got = await ask("The camera didn't open", 'Allow camera access if you were asked, or use one of these instead.',
        [['Use the phone camera', () => pick('image/*', true), 'main'], ['Choose a picture', () => pick('image/*'), 'outline'], ['Cancel', null]]);
    }
    if (got instanceof File) {
      try { got = { photo: await images.open(got, 2600) }; } catch { tell("That picture couldn't be opened", 'Try another one.'); return; }
    }
    if (!got || !current()) return;
    const card = await capture.trim(title, got.photo, got.corners);
    if (!card || !current()) return;
    const bytes = await images.jpeg(card);
    fresh[side] = bytes;
    if (side === 'front') fresh.thumb = await images.jpeg(images.shrink(card, 400), 0.85);
    fillSlot(side);
    reading++;
    say('');
    const lines = await read(bytes);
    reading--;
    if (current()) fill(lines ? parse(lines) : {}, side);
  }

  /** Fills empty boxes only, so nothing typed by hand is ever replaced. */
  function fill(found, side) {
    for (const [k, v] of Object.entries(found)) {
      if (k === 'name' && side === 'back') continue;      // the back has no headline worth using as a name
      if (!inputs[k].value.trim()) { inputs[k].value = v; filled = true; }
    }
    say(filled ? 'Filled in from your photo. Compare each number with the card before saving.'
      : Object.keys(found).length ? 'Your details were kept as they are. Check that they match the new photo.'
        : "Couldn't pick out any details. Type in what you need below.");
  }

  async function save() {
    if (saving) return;
    if (!fresh.front && !stored.front) { tell('Add the front first', 'A card needs a photo of its front.'); return; }
    const name = inputs.name.value.trim();
    if (!name) { await tell('Give the card a name', "It's how you'll find it in your list."); inputs.name.focus(); return; }
    const values = {};
    for (const [k] of FIELDS) { const v = inputs[k].value.trim(); if (v) values[k] = v; }
    const card = { id: id || crypto.randomUUID(), name, values };
    saving = true;
    try { await store.save(card, fresh); } catch { saving = false; failed(); return; }
    store.keep();
    leaving = null;
    swap(`#/card/${card.id}`);
  }

  leaving = { clean: () => !typed && !Object.keys(fresh).length };
  say(old ? 'Tap a photo to replace it.' : 'Add both photos and the details below fill in by themselves.');
  show(h('div', { class: 'bar' },
    h('button', { type: 'button', class: 'quiet', onclick: () => go(old ? `#/card/${id}` : '#/') }, 'Cancel'),
    h('h1', null, old ? 'Edit card' : 'Add a card'), h('button', { type: 'button', class: 'quiet', onclick: save }, 'Save')),
  h('div', { class: 'slots' }, slots.front, slots.back), status,
  h('label', null, 'Card name', inputs.name), FIELDS.map(([k, n]) => h('label', null, n, inputs[k])),
  h('button', { type: 'button', class: 'main save', onclick: save }, 'Save card'));
}

// ---- offline use and updates ----

if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const ready = (w) => { if (w && navigator.serviceWorker.controller) { updated = w; if (!leaving && /^(#\/)?$/.test(location.hash)) route(); } };
    ready(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w.addEventListener('statechange', () => { if (w.state === 'installed') ready(w); });
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}
route();

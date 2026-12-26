// Cards live in this browser's database on this device. Nothing is uploaded.
// "state" holds one record: the cards in their order, and how many changes the last backup is missing.
// "photos" holds JPEG bytes under "<card id>/front", "/back" and "/thumb".

let db;

function open() {
  db ||= new Promise((res, rej) => {
    const r = indexedDB.open('med-cards', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('state'); r.result.createObjectStore('photos'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => { db = null; rej(r.error); };
  });
  return db;
}

/** Runs body(state, photos) in one all-or-nothing transaction and returns what it returns. */
async function tx(mode, body) {
  const t = (await open()).transaction(['state', 'photos'], mode);
  return new Promise((res, rej) => {
    let out;
    t.oncomplete = () => res(out);
    t.onabort = t.onerror = () => rej(t.error || new Error('storage'));
    Promise.resolve(body(t.objectStore('state'), t.objectStore('photos')))
      .then((v) => { out = v; }, (e) => { try { t.abort(); } catch { /* already over */ } rej(e); });
  });
}
const get = (store, key) => new Promise((res, rej) => {
  const r = store.get(key);
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const read = async (state) => (await get(state, 'main')) || { cards: [], unsaved: 0 };

export const load = () => tx('readonly', read);
export const photo = (id, side) => tx('readonly', (_, p) => get(p, `${id}/${side}`));

/** photos: {front, back, thumb} as ArrayBuffers; missing ones stay as they were. */
export function save(card, photos) {
  return tx('readwrite', async (s, p) => {
    const st = await read(s);
    const i = st.cards.findIndex((c) => c.id === card.id);
    if (i < 0) st.cards.push(card); else st.cards[i] = card;       // an edited card keeps its place
    st.unsaved++;
    s.put(st, 'main');
    for (const [side, bytes] of Object.entries(photos)) if (bytes) p.put(bytes, `${card.id}/${side}`);
  });
}

export function remove(id) {
  return tx('readwrite', async (s, p) => {
    const st = await read(s);
    st.cards = st.cards.filter((c) => c.id !== id);
    st.unsaved = st.cards.length ? st.unsaved + 1 : 0;
    s.put(st, 'main');
    for (const side of ['front', 'back', 'thumb']) p.delete(`${id}/${side}`);
  });
}

export function reorder(ids) {
  return tx('readwrite', async (s) => {
    const st = await read(s);
    st.cards.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    s.put(st, 'main');
  });
}

export function backedUp() {
  return tx('readwrite', async (s) => {
    const st = await read(s);
    st.unsaved = 0;
    s.put(st, 'main');
  });
}

/** Asks the browser not to clear our data when space runs low. It may say no. */
export const keep = () => navigator.storage?.persist?.().catch(() => false);

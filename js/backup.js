// A backup is one file holding every card, photos included.
import * as store from './store.js';
import { FIELDS } from './parser.js';

const encode = (buf) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => rej(r.error);
  r.readAsDataURL(new Blob([buf]));
});
const decode = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;

export async function make() {
  const { cards } = await store.load();
  const out = [];
  for (const c of cards) {
    const photos = {};
    for (const side of ['front', 'back', 'thumb']) {
      const buf = await store.photo(c.id, side);
      if (buf) photos[side] = await encode(buf);
    }
    out.push({ ...c, photos });
  }
  const d = new Date(), two = (n) => String(n).padStart(2, '0');
  const name = `Med Cards backup ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json`;
  return new File([JSON.stringify({ app: 'med-cards', version: 1, cards: out })], name, { type: 'application/json' });
}

/** Reads and checks a backup without storing anything. Throws if it isn't one. */
export async function open(file) {
  const data = JSON.parse(await file.text());
  if (data?.app !== 'med-cards' || data.version !== 1 || !Array.isArray(data.cards)) throw new Error('not a backup');
  return data.cards.map((c) => {
    if (typeof c.id !== 'string' || !/^[\w-]{8,64}$/.test(c.id) || typeof c.name !== 'string') throw new Error('bad card');
    const values = {};
    for (const [key] of FIELDS) if (typeof c.values?.[key] === 'string' && c.values[key]) values[key] = c.values[key];
    const photos = {};
    for (const side of ['front', 'back', 'thumb']) {
      if (!c.photos?.[side]) continue;
      photos[side] = decode(c.photos[side]);
      const b = new Uint8Array(photos[side]);
      if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error('bad photo');
    }
    return { card: { id: c.id, name: c.name, values }, photos };
  });
}

export async function restore(entries) {
  for (const { card, photos } of entries) await store.save(card, photos);
}

/* Tesseract (WebAssembly). Reads the picture on this device; nothing is uploaded. */
const simd = WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]));

const ready = (async () => {
  importScripts(simd ? 'core-simd.js' : 'core.js');
  const [mod, res] = await Promise.all([TesseractCore({}), fetch('eng.traineddata')]);
  if (!res.ok) throw new Error('language data');
  mod.FS.writeFile('/eng.traineddata', new Uint8Array(await res.arrayBuffer()));
  const api = new mod.TessBaseAPI();
  if (api.Init('/', 'eng', 1) !== 0) throw new Error('init');
  api.SetPageSegMode(11);                 // sparse text: cards are scattered labels, not paragraphs
  api.SetVariable('user_defined_dpi', '400');
  return { mod, api };
})();
ready.catch(() => {});

/** Tesseract's table of words -> one entry per line of print. */
function lines(tsv) {
  const rows = [];
  let cur = null, key = null;
  for (const r of tsv.split('\n')) {
    const c = r.split('\t');
    if (c.length < 12 || c[0] !== '5' || !c[11].trim() || parseFloat(c[10]) < 25) continue;
    const k = c.slice(2, 5).join('.'), x = +c[6], y = +c[7], w = +c[8], h = +c[9], text = c[11].trim();
    // A wide gap means the next column has started.
    if (k !== key || x - (cur.x + cur.w) > 3 * Math.max(h, cur.h)) {
      cur = { x, y, w, h, text };
      rows.push(cur);
      key = k;
    } else {
      const bottom = Math.max(cur.y + cur.h, y + h);
      cur.y = Math.min(cur.y, y);
      cur.h = bottom - cur.y;
      cur.w = x + w - cur.x;
      cur.text += ' ' + text;
    }
  }
  return rows;
}

let queue = Promise.resolve();
onmessage = ({ data }) => {
  queue = queue.then(async () => {
    let out = null;
    try {
      const { mod, api } = await ready;
      mod.FS.writeFile('/input', new Uint8Array(data.bytes));
      if (api.SetImageFile(1, 0) === 1) throw new Error('image');
      api.Recognize(null);
      out = lines(api.GetTSVText(0));
      api.Clear();
    } catch { out = null; }
    postMessage({ id: data.id, lines: out });
  });
};

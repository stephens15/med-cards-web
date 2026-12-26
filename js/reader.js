// Text reading runs in a worker so the screen stays responsive. The worker is let go when idle to free memory.
let worker = null, jobs = new Map(), next = 1, idle = 0;

function drop() {
  worker?.terminate();
  worker = null;
  for (const res of jobs.values()) res(null);
  jobs.clear();
}

/** JPEG bytes in, [{x, y, w, h, text}] out; null if the text couldn't be read. */
export function read(bytes) {
  clearTimeout(idle);
  if (!worker) {
    worker = new Worker('ocr/worker.js');
    worker.onmessage = ({ data }) => {
      jobs.get(data.id)?.(data.lines);
      jobs.delete(data.id);
      if (!jobs.size) idle = setTimeout(drop, 60000);
    };
    worker.onerror = drop;
  }
  return new Promise((res) => {
    jobs.set(next, res);
    worker.postMessage({ id: next++, bytes });
  });
}

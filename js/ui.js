/** h('div', {class: 'x', onclick}, 'text', child). Text is always inserted as text, never as HTML. */
export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat().filter((k) => k != null && k !== false));
  return e;
}

export function svg(tag, props, ...kids) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props || {})) e.setAttribute(k, v);
  e.append(...kids);
  return e;
}

/**
 * Shows a question. choices: [[label, value, class]]. Resolves to the chosen value, or null if dismissed.
 * A choice may carry a function that runs inside the tap itself, which sharing and file picking require.
 */
export function ask(title, body, choices) {
  return new Promise((res) => {
    let value = null;
    const d = h('dialog', { 'aria-label': title }, h('h2', null, title), body && h('p', null, body),
      choices.map(([label, v, cls]) => h('button', {
        type: 'button', class: cls || 'quiet',
        onclick: () => { value = typeof v === 'function' ? v() : v; d.close(); },
      }, label)));
    d.addEventListener('close', () => { d.remove(); res(value); });
    document.body.append(d);
    d.showModal();
  });
}
export const tell = (title, body) => ask(title, body, [['OK', true, 'main']]);

/** Opens the file picker. Must be called inside a tap. */
export function pick(accept, capture) {
  return new Promise((res) => {
    const i = h('input', { type: 'file', accept, hidden: true });
    if (capture) i.setAttribute('capture', 'environment');
    i.addEventListener('change', () => { res(i.files[0] || null); i.remove(); });
    i.addEventListener('cancel', () => { res(null); i.remove(); });
    document.body.append(i);        // iOS can forget a picker whose input isn't on the page
    i.click();
  });
}

/** Hands files to the phone's share menu, or downloads them where there is none. Must be called inside a tap. */
export async function share(files, title) {
  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files, title });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return null;       // the person closed the menu
    }
  }
  for (const f of files) {
    const url = URL.createObjectURL(f), a = h('a', { href: url, download: f.name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  return 'downloaded';
}

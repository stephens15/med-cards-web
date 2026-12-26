// Full-screen camera with a grid, then trimming with four corner dots.
import { h, svg, tell } from './ui.js';
import * as images from './images.js';

function screen(title, onCancel, ...rest) {
  return h('div', { class: 'dark', role: 'dialog', 'aria-label': title },
    h('div', { class: 'bar' }, h('button', { type: 'button', class: 'quiet', onclick: onCancel }, 'Cancel'), h('h1', null, title), rest.shift()), ...rest);
}
const spacer = () => h('span', { class: 'quiet' });
const points = (q, w, ht) => q.map(([x, y]) => `${x * w},${y * ht}`).join(' ');

/** Resolves to {photo, corners}, to null if cancelled, or to 'none' if there is no usable camera. */
export async function camera(title) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: 'environment', width: { ideal: 3840 }, height: { ideal: 2160 } },
    });
  } catch { return 'none'; }
  const track = stream.getVideoTracks()[0], can = track.getCapabilities?.() || {};
  if (can.zoom?.max) {
    // Many phones can't focus as close as a card needs. A little zoom lets it fill the frame from further away.
    const now = track.getSettings().zoom || 1;
    await track.applyConstraints({ advanced: [{ zoom: Math.min(can.zoom.max, now * 1.5) }] }).catch(() => {});
  }

  return new Promise((res) => {
    const video = h('video', { playsinline: true, muted: true, autoplay: true });
    video.muted = true;
    video.srcObject = stream;
    const over = svg('svg'), stage = h('div', { class: 'stage' }, video, over);
    let lit = false;
    const light = can.torch ? h('button', {
      type: 'button', class: 'quiet',
      onclick: () => track.applyConstraints({ advanced: [{ torch: !lit }] })
        .then(() => { lit = !lit; light.textContent = lit ? 'Light off' : 'Light on'; }, () => {}),
    }, 'Light on') : h('span');
    const shutter = h('button', {
      type: 'button', class: 'shutter', 'aria-label': 'Take photo', disabled: true,
      onclick: () => finish({ photo: images.shrink(video, 2600), corners: images.frame(video.videoWidth / video.videoHeight) }),
    });

    /** The grid sits exactly over the picture, wherever that lands on this screen. */
    const lay = () => {
      const W = stage.clientWidth, H = stage.clientHeight, r = video.videoWidth / video.videoHeight;
      if (!r || !W) return;
      const w = Math.min(W, H * r), ht = w / r;
      Object.assign(over.style, { left: `${(W - w) / 2}px`, top: `${(H - ht) / 2}px`, width: `${w}px`, height: `${ht}px` });
      const grid = [1, 2].map((i) => `M${(w * i) / 3} 0V${ht}M0 ${(ht * i) / 3}H${w}`).join('');
      const q = images.frame(r), box = { x: q[0][0] * w, y: q[0][1] * ht, width: (q[1][0] - q[0][0]) * w, height: (q[3][1] - q[0][1]) * ht, rx: 12 };
      // Dark under light, so the lines show on white cards and dark tables alike.
      const draw = (tag, at, color, width) => svg(tag, { ...at, fill: 'none', stroke: color, 'stroke-width': width });
      over.replaceChildren(draw('path', { d: grid }, '#0006', 3), draw('path', { d: grid }, '#fffb', 1),
        draw('rect', box, '#0009', 5), draw('rect', box, '#fff', 2.5));
      shutter.disabled = false;
    };
    const watch = new ResizeObserver(lay);
    const finish = (v) => {
      watch.disconnect();
      document.removeEventListener('visibilitychange', back);
      track.stop();
      video.srcObject = null;
      root.remove();
      res(v);
    };
    const back = () => { if (!document.hidden) video.play().catch(() => {}); };
    const root = screen(title, () => finish(null), spacer(), stage,
      h('p', null, 'Line the card up with the frame. If it looks blurry, move back a little.'),
      h('div', { class: 'actions' }, h('span'), shutter, light));
    video.addEventListener('loadedmetadata', lay);
    video.addEventListener('resize', lay);
    document.addEventListener('visibilitychange', back);
    document.body.append(root);
    watch.observe(stage);
    video.play().catch(() => {});
  });
}

/** Resolves to the straightened card as a canvas, or null if cancelled. */
export function trim(title, photo, corners) {
  return new Promise((res) => {
    let quad = corners || images.frame(photo.width / photo.height), at = null, held = -1, grab = [0, 0];
    const view = images.canvas(1, 1), over = svg('svg');
    const stage = h('div', { class: 'stage' }, view, over);
    const PAD = 32;                 // keeps the dots clear of the edge-swipe area

    const lay = () => {
      const W = stage.clientWidth, H = stage.clientHeight;
      if (!W || !H) return;
      const s = Math.min((W - 2 * PAD) / photo.width, (H - 2 * PAD) / photo.height), w = photo.width * s, ht = photo.height * s;
      at = { x: (W - w) / 2, y: (H - ht) / 2, w, h: ht, W, H };
      const d = Math.min(3, devicePixelRatio || 1);
      view.width = W * d;
      view.height = H * d;
      Object.assign(view.style, { left: 0, top: 0, width: `${W}px`, height: `${H}px` });
      Object.assign(over.style, { left: 0, top: 0, width: `${W}px`, height: `${H}px` });
      draw();
    };
    const dots = () => quad.map(([x, y]) => [at.x + x * at.w, at.y + y * at.h]);
    const draw = () => {
      const d = view.width / at.W, g = view.getContext('2d'), p = dots();
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, at.W, at.H);
      g.drawImage(photo, at.x, at.y, at.w, at.h);
      const ring = p.map(([x, y]) => `${x} ${y}`).join('L');
      over.replaceChildren(
        svg('path', { d: `M0 0H${at.W}V${at.H}H0ZM${ring}Z`, fill: '#0009', 'fill-rule': 'evenodd' }),
        svg('polygon', { points: points(p, 1, 1), fill: 'none', stroke: '#fff', 'stroke-width': 2 }),
        ...p.map(([x, y]) => svg('circle', { cx: x, cy: y, r: 11, fill: '#0B5D4B', stroke: '#fff', 'stroke-width': 2 })));
      if (held < 0) return;
      // Fingers hide the corner being placed, so show it enlarged on the other side.
      const r = 58, cx = p[held][0] < at.W / 2 ? at.W - r - 12 : r + 12, cy = r + 12, z = 2.5;
      g.save();
      g.beginPath();
      g.arc(cx, cy, r, 0, 7);
      g.clip();
      g.fillStyle = '#000';
      g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
      g.drawImage(photo, cx - quad[held][0] * at.w * z, cy - quad[held][1] * at.h * z, at.w * z, at.h * z);
      g.restore();
      // The shade is drawn above the picture, so leave a hole in it for the magnifier.
      over.firstChild.setAttribute('d', `M0 0H${at.W}V${at.H}H0ZM${ring}ZM${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`);
      over.append(svg('circle', { cx, cy, r, fill: 'none', stroke: '#fff', 'stroke-width': 2 }),
        svg('path', { d: `M${cx - 12} ${cy}h24M${cx} ${cy - 12}v24`, stroke: '#fff', 'stroke-width': 1.5 }));
    };
    const where = (e) => { const b = stage.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    view.addEventListener('pointerdown', (e) => {
      if (held >= 0 || !at) return;
      const [x, y] = where(e), p = dots(), far = p.map((q) => Math.hypot(q[0] - x, q[1] - y)), i = far.indexOf(Math.min(...far));
      if (far[i] > 56) return;
      held = i;
      grab = [p[i][0] - x, p[i][1] - y];
      view.setPointerCapture(e.pointerId);
      draw();
    });
    view.addEventListener('pointermove', (e) => {
      if (held < 0) return;
      const [x, y] = where(e), clamp = (n) => Math.min(1, Math.max(0, n));
      quad = quad.map((q, i) => (i === held ? [clamp((x + grab[0] - at.x) / at.w), clamp((y + grab[1] - at.y) / at.h)] : q));
      draw();
    });
    const drop = () => { if (held >= 0) { held = -1; draw(); } };
    view.addEventListener('pointerup', drop);
    view.addEventListener('pointercancel', drop);

    const watch = new ResizeObserver(lay);
    const finish = (v) => { watch.disconnect(); root.remove(); res(v); };
    const root = screen(title, () => finish(null), h('button', {
      type: 'button', class: 'quiet',
      onclick: () => { photo = images.rotate(photo); quad = images.frame(photo.width / photo.height); lay(); },
    }, 'Rotate'), stage, h('p', null, 'Drag each dot onto a corner of the card.'),
    h('button', {
      type: 'button', class: 'main',
      onclick: () => (images.valid(quad) ? finish(images.straighten(photo, quad)) : tell('Check the corners', 'Put one dot on each corner of the card.')),
    }, 'Use photo'));
    document.body.append(root);
    watch.observe(stage);
  });
}

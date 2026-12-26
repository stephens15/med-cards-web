// Turns the printed lines found on a card into named fields. Same rules as the Android app.

export const FIELDS = [
  ['member', 'Member name'], ['memberId', 'Member ID'], ['group', 'Group number'], ['plan', 'Plan'],
  ['effective', 'Effective date'], ['rxBin', 'RxBIN'], ['rxPcn', 'RxPCN'], ['rxGroup', 'RxGroup'],
  ['phone', 'Phone'], ['notes', 'Notes'],
];

const WHO = '(?:member|subscriber|insured|patient|enrollee|cardholder|beneficiary|recipient|participant)';
const NUM = String.raw`(?:id(?:entification)?(?:\s*(?:number|num|no\b\.?|#))?|number|no\b\.?|#)`;
const TAIL = String.raw`(?:\s*(?:number|no\b\.?|#))?`;
const rx = (s) => new RegExp(s, 'ig');

// Most specific first: on a tie the earlier label wins.
const LABELS = [
  ['rxBin', rx(String.raw`\b(?:rx\s*)?bin\b` + TAIL)],
  ['rxPcn', rx(String.raw`\b(?:rx\s*)?pcn\b` + TAIL)],
  ['rxGroup', rx(String.raw`\brx\s*(?:group|grp)\b` + TAIL)],
  ['memberId', rx(String.raw`\b(?:${WHO}|medicare|medicaid|policy|certificate|health\s*plan)(?:'s)?\s*${NUM}(?:\s*/\s*n\S+ de medicare)?`)],
  ['memberId', rx(String.raw`^(?:id|identification)\b(?:\s*(?:number|num|no\b\.?|#))?`)],
  ['group', rx(String.raw`\b(?:group|grp)\b\s*(?:id\b|number|num\b|no\b\.?|#|:)`)],
  ['group', rx('^(?:group|grp)$')],
  ['member', rx(String.raw`\b${WHO}(?:'s)?\s*name\b`)],
  ['member', rx(String.raw`^${WHO}\s*(?=:|$)`)],
  ['member', rx(String.raw`^name(?:\s*/\s*nombre)?\s*(?=:|$)`)],
  ['effective', rx(String.raw`\b(?:effective(?:\s*date)?|eff\.?\s*date|coverage\s*(?:starts?|date))\b(?:\s*/.*)?`)],
  ['plan', rx(String.raw`^plan(?:\s*(?:name|type))?\s*(?=:|$)`)],
];

const PHONE = /(?:^|[^\d-])((?:\+?1[-. ]?)?(?:\(\d{3}\) ?|\d{3}[-. ])\d{3}[-. ]\d{4})(?![\d-])/;
const DATE = /\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/;
const MEMBER_LINE = /member|customer|subscriber/i;
const CALLISH = /call|phone|service|tel\b|help|line|contact|^\W*\(?1?[-. (]*8\d\d/i;
const PLAN_WORD = /\b(?:PPO|HMO|EPO|POS|HDHP|Medigap)\b/;

/** lines: [{x, y, w, h, text}]. Returns field ids plus "name" for the index; only what was found. */
export function parse(lines) {
  const out = {}, used = new Set();
  for (const line of lines) {
    const hits = findLabels(line.text);
    if (hits.length) used.add(line);
    hits.forEach((hit, i) => {
      if (hit.key in out) return;
      const end = i + 1 < hits.length ? hits[i + 1].start : line.text.length;
      let v = tidy(hit.key, line.text.slice(hit.end, end));
      if (!v) {
        const near = beside(line, lines, hit.key) || below(line, lines, hit.key);
        if (near) { v = tidy(hit.key, near.text); used.add(near); }
      }
      if (v) out[hit.key] = v;
    });
  }

  const calls = lines.filter((l) => !used.has(l) && PHONE.test(l.text));
  const call = calls.find((l) => MEMBER_LINE.test(l.text)) || calls.find((l) => CALLISH.test(l.text));
  if (call) out.phone = PHONE.exec(call.text)[1].trim();

  const notes = [];
  for (const line of lines) {
    if (/\bpart\s*[abd]\b/i.test(line.text)) {
      used.add(line);
      const when = lines.filter((o) => sameRow(line, o) && o.x > line.x && DATE.test(o.text)).pop();
      notes.push(line.text + (when ? ' ' + when.text : ''));
    } else if (/\$\s?\d/.test(line.text)) {
      used.add(line);
      notes.push(line.text);
    }
  }
  if (notes.length) out.notes = notes.join('\n');

  if (!out.plan) {
    const plan = lines.find((l) => !used.has(l) && l.text.length < 40 && PLAN_WORD.test(l.text));
    if (plan) { out.plan = plan.text; used.add(plan); }
  }
  const name = title(lines, used);
  if (name) out.name = name;
  return out;
}

/** The biggest print in the top part of the card is nearly always the insurer. */
function title(lines, used) {
  if (lines.some((l) => /\bmedicare (?:number|health insurance)/i.test(l.text))) return 'Medicare';
  const bottom = Math.max(0, ...lines.map((l) => l.y + l.h));
  let best = null;
  for (const l of lines) {
    if (used.has(l) || l.y > bottom * 0.4 || l.text.length > 40) continue;
    if (l.text.replace(/[^A-Za-z]/g, '').length < 4 || PHONE.test(l.text)) continue;
    if (!best || l.h > best.h * 1.1) best = l;
  }
  return best && best.text.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.)]+$/g, '');
}

/** Non-overlapping, left to right. */
function findLabels(text) {
  const hits = [];
  for (let from = 0; from < text.length;) {
    let best = null;
    for (const [key, re] of LABELS) {
      re.lastIndex = from;
      const m = re.exec(text);
      if (m && (!best || m.index < best.start)) best = { key, start: m.index, end: m.index + m[0].length };
    }
    if (!best) break;
    hits.push(best);
    from = Math.max(best.end, from + 1);
  }
  return hits;
}

const sameRow = (a, b) => a !== b && Math.abs(a.y + a.h / 2 - b.y - b.h / 2) < Math.max(a.h, b.h) * 0.7;
const candidate = (l, key) => !findLabels(l.text).length && !!tidy(key, l.text);
const least = (list, by) => list.reduce((m, l) => (!m || l[by] < m[by] ? l : m), null);

function beside(a, lines, key) {
  return least(lines.filter((l) => {
    const gap = l.x - (a.x + a.w);
    return sameRow(a, l) && gap >= 0 && gap <= a.h * 6 && candidate(l, key);
  }), 'x');
}

function below(a, lines, key) {
  return least(lines.filter((l) => {
    const gap = l.y - (a.y + a.h);
    return l !== a && gap >= -a.h / 3 && gap <= Math.max(a.h, l.h) * 2
      && Math.abs(l.x - a.x) <= Math.max(a.w / 2, a.h * 3) && candidate(l, key);
  }), 'y');
}

/** Cleans a value and returns null when it cannot be what the label promises. */
function tidy(key, raw) {
  const v = raw.replace(/^[\s:#.\-/|=]+|[\s:|,;=-]+$/g, '').replace(/\s+/g, ' ');
  if (!v) return null;
  const fits = (re) => (re.test(v) ? v : null);
  switch (key) {
    case 'rxBin': return (/\b\d{6}\b/.exec(v.replace(/o/gi, '0')) || [null])[0];
    case 'rxPcn': case 'rxGroup': return fits(/^[a-z0-9][a-z0-9 -]{1,18}$/i);
    case 'memberId': return fits(/^(?=.*\d)[a-z0-9][a-z0-9 \-*]{3,28}$/i);
    case 'group': return fits(/^(?=.*\d)[a-z0-9][a-z0-9 -]{1,24}$/i);
    case 'member': return v.includes(' ') ? fits(/^\p{L}[\p{L} .,'-]{3,40}$/u) : null;
    case 'effective': return (DATE.exec(v) || [null])[0];
    default: return v;
  }
}

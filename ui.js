// Tiny DOM helpers. Text always goes in as text, never as HTML, so chart contents can't run as code.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) { for (const k of kids) if (Array.isArray(k)) add(el, k); else if (k != null && k !== false) el.append(k); }
export const btn = (label, onclick, props) => h('button', { type: 'button', onclick, ...props }, label);

let timer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'on';
  clearTimeout(timer); timer = setTimeout(() => { t.className = ''; }, 3600);
}

const layer = document.getElementById('layer');
export const sheetOpen = () => layer.childElementCount > 0;
export function sheet(title, build, { big, low, wide } = {}) {
  const scrim = h('div', { class: 'scrim' + (low ? ' low' : '') });
  const close = () => { document.activeElement?.blur(); scrim.remove(); removeEventListener('keydown', esc); };
  const esc = e => { if (e.key === 'Escape' && layer.lastChild === scrim) close(); };
  const box = h('div', { class: 'sheet' + (big ? ' big' : '') + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title }, h('h2', null, title));
  add(box, [build(close)].flat(9));
  scrim.append(box);
  let downOn;
  scrim.addEventListener('pointerdown', e => { downOn = e.target; }, true);
  // The tap that opened this sheet can end in a click on whatever is now under the finger. Only count taps that began here.
  scrim.addEventListener('click', e => { if (!downOn && e.detail > 0) { e.stopPropagation(); e.preventDefault(); } }, true);
  scrim.addEventListener('click', e => { if (!big && e.target === scrim && downOn === scrim) close(); });
  addEventListener('keydown', esc);
  layer.append(scrim);
  box.querySelector('[autofocus]')?.focus();
  return close;
}
export const confirmSheet = (title, text, yes, act) => sheet(title, close => [
  h('p', null, text),
  h('div', { class: 'btns' }, btn('Cancel', close), btn(yes, () => { close(); act(); }, { class: 'danger' })),
]);
export const seg = (options, current, pick) => {
  const el = h('div', { class: 'seg' }, options.map(([v, label]) => btn(label, e => {
    for (const b of el.children) b.setAttribute('aria-pressed', b === e.currentTarget);
    pick(v);
  }, { 'aria-pressed': String(v === current) })));
  return el;
};

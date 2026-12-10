// toast.js — card-style notifications (f5stud gta6_notify look, original code).
// Small dark cards with a pink/mint accent bar, queued, auto-dismissing.
// Duplicate messages merge (timer refreshes) instead of stacking.

const ICONS = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  music: '<path d="M9 18V6l10-2v11"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  car: '<path d="M4 16l1.6-6A2 2 0 0 1 7.5 8.5h9A2 2 0 0 1 18.4 10L20 16M4 16h16M4 16v3m16-3v3"/><circle cx="7.5" cy="16" r="1.4"/><circle cx="16.5" cy="16" r="1.4"/>',
  warn: '<path d="M12 4L2.5 20h19zM12 10v4m0 3h.01"/>',
};

export function toastIcon(name) {
  const body = ICONS[name] ?? ICONS.info;
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/**
 * @param {HTMLElement} container  #hud-toasts
 * @returns {(msg:string, opts?:{icon?:string, sub?:string, ms?:number, accent?:string})=>void}
 */
export function createToasts(container, { max = 3 } = {}) {
  const live = new Map(); // key -> {el, timer}

  function dismiss(key) {
    const item = live.get(key);
    if (!item) return;
    clearTimeout(item.timer);
    live.delete(key);
    item.el.classList.add('hud-toast-out');
    setTimeout(() => item.el.remove(), 320);
  }

  return function toast(message, { icon = 'info', sub = '', ms = 3400, accent = '' } = {}) {
    const key = `${icon}:${message}`;
    if (live.has(key)) { // merge duplicates: refresh timer, bump once
      const item = live.get(key);
      clearTimeout(item.timer);
      item.timer = setTimeout(() => dismiss(key), ms);
      item.el.classList.remove('hud-toast-bump'); void item.el.offsetWidth;
      item.el.classList.add('hud-toast-bump');
      return;
    }
    while (live.size >= max) dismiss(live.keys().next().value);
    const el = document.createElement('div');
    el.className = 'hud-toast' + (accent ? ` hud-toast-${accent}` : '');
    el.innerHTML =
      `<span class="hud-toast-icon">${toastIcon(icon)}</span>` +
      `<span class="hud-toast-text"><strong></strong>${sub ? '<small></small>' : ''}</span>`;
    el.querySelector('strong').textContent = message;
    if (sub) el.querySelector('small').textContent = sub;
    container.appendChild(el);
    requestAnimationFrame(() => el.classList.add('hud-toast-in'));
    live.set(key, { el, timer: setTimeout(() => dismiss(key), ms) });
  };
}

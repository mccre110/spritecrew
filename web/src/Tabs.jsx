import { useRef } from 'react';

export const tabId = (base, k) => `${base}-tab-${k}`;
export const panelId = (base, k) => `${base}-panel-${k}`;

// Was the last thing the person did a click on the tab with this key, with focus still on it?
// Any key press since then means they moved on by keyboard. Lazy-loaded panels (the terminal) ask this.
let lastPointer = null;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', (e) => (lastPointer = e.target), true);
  window.addEventListener('keydown', () => (lastPointer = null), true);
}
export function clickedTabNow(key) {
  const tab = lastPointer?.closest?.('[role="tab"]');
  if (!tab || !tab.id.endsWith(`-tab-${key}`)) return false;
  const a = document.activeElement;
  return a === tab || !a || a === document.body;
}

// The ARIA tabs pattern: one tab in the Tab order, arrow keys, Home and End move between them.
export function Tabs({ items, value, onChange, base, label, className = 'tabs', tabRef }) {
  const list = useRef(null);
  const enabled = items.filter((t) => !t.disabled);
  const key = (e) => {
    const i = enabled.findIndex((t) => t.key === value);
    let next = null;
    if (e.key === 'ArrowRight') next = enabled[(i + 1) % enabled.length];
    if (e.key === 'ArrowLeft') next = enabled[(i - 1 + enabled.length) % enabled.length];
    if (e.key === 'Home') next = enabled[0];
    if (e.key === 'End') next = enabled.at(-1);
    if (!next) return;
    e.preventDefault();
    onChange(next.key);
    list.current?.querySelector(`#${CSS.escape(tabId(base, next.key))}`)?.focus();
  };
  return (
    <div className={className} role="tablist" aria-label={label} ref={list} onKeyDown={key}>
      {items.map((t) => (
        <button
          key={t.key}
          id={tabId(base, t.key)}
          ref={t.key === value ? tabRef : undefined}
          type="button"
          role="tab"
          aria-selected={value === t.key}
          aria-controls={panelId(base, t.key)}
          tabIndex={value === t.key ? 0 : -1}
          className={value === t.key ? 'on' : ''}
          disabled={t.disabled}
          title={t.title}
          onClick={() => onChange(t.key)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

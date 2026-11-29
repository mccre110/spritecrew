import { useRef } from 'react';
import { cn } from '@/lib/utils';
import { tabsListVariants, tabsTriggerClass } from '@/components/ui/tabs';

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

// shadcn's Tabs look, with the ARIA tabs pattern done here: panels stay mounted (hidden) and have fixed ids,
// one tab is in the Tab order, and arrow keys, Home and End move between them.
export function Tabs({ items, value, onChange, base, label, className, tabRef }) {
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
    <div
      className={cn(tabsListVariants(), 'h-9 max-w-full justify-start overflow-x-auto', className)}
      data-slot="tabs-list"
      data-variant="default"
      role="tablist"
      aria-label={label}
      ref={list}
      onKeyDown={key}
    >
      {items.map((t) => (
        <button
          key={t.key}
          id={tabId(base, t.key)}
          ref={t.key === value ? tabRef : undefined}
          type="button"
          role="tab"
          data-slot="tabs-trigger"
          data-state={value === t.key ? 'active' : 'inactive'}
          aria-selected={value === t.key}
          aria-controls={panelId(base, t.key)}
          tabIndex={value === t.key ? 0 : -1}
          className={cn(tabsTriggerClass, 'flex-none px-3')}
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

import { useLayoutEffect, useRef } from 'react';
import { Tabs as TabsRoot, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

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

// shadcn Tabs for the tab row. Radix does the ARIA tabs pattern (one tab in the Tab order; arrows, Home and End move).
// The panels live elsewhere in the page and some stay mounted while hidden, so they're plain role="tabpanel" elements
// with fixed ids (panelId), and each trigger points at its panel by that id.
export function Tabs({ items, value, onChange, base, label, className, tabRef }) {
  // tabRef always points at the selected tab. It's set here rather than passed as a ref, because moving a ref
  // from one Radix trigger to another mid-render confuses its arrow-key order for a moment.
  const list = useRef(null);
  useLayoutEffect(() => {
    if (tabRef) tabRef.current = list.current?.querySelector(`#${CSS.escape(tabId(base, value))}`) || null;
  });
  return (
    <TabsRoot value={value} onValueChange={onChange} className={cn('min-w-0', className)}>
      <TabsList ref={list} className="h-9 max-w-full justify-start overflow-x-auto" aria-label={label}>
        {items.map((t) => (
          <TabsTrigger
            key={t.key}
            value={t.key}
            id={tabId(base, t.key)}
            aria-controls={panelId(base, t.key)}
            className="flex-none px-3 forced-colors:data-[state=active]:outline-2 forced-colors:data-[state=active]:outline-solid forced-colors:data-[state=active]:outline-[CanvasText]"
            disabled={t.disabled}
            title={t.title}
          >
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </TabsRoot>
  );
}

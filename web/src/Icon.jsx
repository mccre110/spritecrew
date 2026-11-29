import { Menu, Plus, Settings, X } from 'lucide-react';

// The few icons the app uses, from lucide (shadcn's icon set), so they match everywhere.
const ICONS = { gear: Settings, close: X, menu: Menu, plus: Plus };
export function Icon({ name, size = 18 }) {
  const C = ICONS[name];
  return <C className="icon shrink-0" width={size} height={size} aria-hidden="true" focusable="false" />;
}

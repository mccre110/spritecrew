import { Shuffle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { PALETTE, COLOR_NAMES } from './colors.js';

// Palette swatches plus a custom color and a random pick.
export function Swatches({ value, onChange }) {
  return (
    <div className="flex flex-col gap-2">
      <ToggleGroup type="single" spacing={1.5} className="flex-wrap" aria-label="Color" value={value} onValueChange={(c) => c && onChange(c)}>
        {PALETTE.map((c) => (
          <ToggleGroupItem
            key={c}
            value={c}
            className="swatch size-7 min-w-0 rounded-md border-2 border-transparent p-0 transition-transform hover:scale-110 data-[state=on]:border-foreground data-[state=on]:shadow-[inset_0_0_0_2px_var(--background)] forced-colors:data-[state=on]:outline-2 forced-colors:data-[state=on]:outline-solid forced-colors:data-[state=on]:outline-[CanvasText]"
            style={{ background: c }}
            aria-label={COLOR_NAMES[c] || c}
            title={COLOR_NAMES[c] || c}
          />
        ))}
      </ToggleGroup>
      <div className="flex items-center gap-2">
        <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border border-input px-2 text-sm dark:bg-input/30">
          <input type="color" className="size-5 cursor-pointer rounded border-0 bg-transparent p-0" value={value} onChange={(e) => onChange(e.target.value)} />
          Custom
        </label>
        <Button type="button" variant="outline" size="sm" onClick={() => onChange(PALETTE[Math.floor(Math.random() * PALETTE.length)])}>
          <Shuffle aria-hidden />
          Random
        </Button>
      </div>
    </div>
  );
}

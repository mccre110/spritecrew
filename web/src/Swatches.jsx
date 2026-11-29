import { Shuffle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PALETTE, COLOR_NAMES } from './colors.js';

// Palette swatches plus a custom color and a random pick.
export function Swatches({ value, onChange }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-1.5">
        {PALETTE.map((c) => (
          <button
            type="button"
            key={c}
            className={`swatch ${value === c ? 'on' : ''}`}
            style={{ background: c }}
            aria-label={COLOR_NAMES[c] || c}
            title={COLOR_NAMES[c] || c}
            aria-pressed={value === c}
            onClick={() => onChange(c)}
          />
        ))}
      </div>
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

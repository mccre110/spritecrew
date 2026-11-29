import { PALETTE } from './colors.js';

// Palette swatches plus a custom color and a random pick.
export function Swatches({ value, onChange }) {
  return (
    <>
      <div className="swatches">
        {PALETTE.map((c) => (
          <button
            type="button"
            key={c}
            className={`swatch ${value === c ? 'on' : ''}`}
            style={{ background: c }}
            aria-label={c}
            aria-pressed={value === c}
            onClick={() => onChange(c)}
          />
        ))}
      </div>
      <div className="row small">
        <label className="custom-color">
          Custom <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
        </label>
        <button type="button" className="ghost small" onClick={() => onChange(PALETTE[Math.floor(Math.random() * PALETTE.length)])}>
          Random
        </button>
      </div>
    </>
  );
}

// Each teammate has a profile color, so they're easy to tell apart. New hires get a random one
// (server side); older bots without one get a stable color from their id.
export const PALETTE = ['#7c3aed', '#db2777', '#ea580c', '#ca8a04', '#16a34a', '#0d9488', '#0284c7', '#4f46e5', '#c026d3', '#dc2626', '#65a30d', '#475569'];

const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
export const colorOf = (b) => (/^#[0-9a-f]{6}$/i.test(b?.color || '') ? b.color : PALETTE[hash(b?.id || '') % PALETTE.length]);

// Darken a hex color a little for the gradient's far end.
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v * f));
  return `rgb(${c.join(',')})`;
}
// Initials take whichever of white or near-black has more contrast (WCAG) against the middle of the gradient.
const lum = (rgb) =>
  rgb
    .map((v) => v / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const DARK = '#1a1205';
function ink(hex) {
  const n = parseInt(hex.slice(1), 16);
  const mid = lum([n >> 16, (n >> 8) & 255, n & 255].map((v) => v * 0.81));
  const white = 1.05 / (mid + 0.05);
  const dark = (mid + 0.05) / (lum([0x1a, 0x12, 0x05]) + 0.05);
  return dark > white ? DARK : 'white';
}
export function avatarStyle(b) {
  const c = colorOf(b);
  return { background: `linear-gradient(135deg, ${c}, ${shade(c, 0.62)})`, color: ink(c) };
}
// Spoken names for the palette, so a swatch says "Purple", not a hex code.
export const COLOR_NAMES = {
  '#7c3aed': 'Purple',
  '#db2777': 'Pink',
  '#ea580c': 'Orange',
  '#ca8a04': 'Gold',
  '#16a34a': 'Green',
  '#0d9488': 'Teal',
  '#0284c7': 'Sky blue',
  '#4f46e5': 'Indigo',
  '#c026d3': 'Magenta',
  '#dc2626': 'Red',
  '#65a30d': 'Lime',
  '#475569': 'Slate',
};

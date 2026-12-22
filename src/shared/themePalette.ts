/**
 * The "Custom" theme: the user picks two colours and everything else is
 * derived from them.
 *   main  the brand / accent colour (buttons, highlights, the logo badge)
 *   side  the surface colour (backgrounds and cards). A light side colour
 *         gives a light theme, a dark one a dark theme.
 * Used by the UI (CSS tokens + logo) and by the main process (window colours).
 */

type RGB = [number, number, number];

const HEX = /^#[0-9a-f]{6}$/i;
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);

const toRgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const toHex = ([r, g, b]: RGB): string =>
  '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
/** t = 0 gives a, t = 1 gives b. */
const mix = (a: string, b: string, t: number): string => {
  const x = toRgb(a);
  const y = toRgb(b);
  return toHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB);
};
const triplet = (hex: string): string => toRgb(hex).join(', ');

/** WCAG relative luminance (0 = black, 1 = white). */
export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface CustomPalette {
  tone: 'light' | 'dark';
  /** CSS custom properties (name -> value) for :root. */
  tokens: Record<string, string>;
  window: { background: string; symbols: string };
  /** Text colour that reads well on the main colour (primary buttons). */
  onMain: string;
}

export function customPalette(mainIn: string, sideIn: string): CustomPalette {
  const main = isHexColor(mainIn) ? mainIn.toLowerCase() : '#8b5cf6';
  const side = isHexColor(sideIn) ? sideIn.toLowerCase() : '#14101f';
  const light = luminance(side) > 0.45;
  const W = '#ffffff';
  const K = '#000000';
  const pd = mix(main, K, 0.3);
  const pl = mix(main, W, 0.45);
  const b3 = mix(main, W, 0.22);
  const onMain = luminance(main) > 0.45 ? mix(main, K, 0.82) : '#ffffff';

  let s: Record<string, string>;
  if (light) {
    const bg = mix(side, W, 0.55);
    const card = mix(side, W, 0.85);
    const deep = mix(main, K, 0.75);
    s = {
      bg, bg2: card, card, card2: side, hover: mix(side, main, 0.14), elev: card, quiet: mix(side, W, 0.7),
      text: deep, text2: mix(main, K, 0.62), muted: mix(mix(main, K, 0.45), side, 0.35), faint: mix(mix(main, K, 0.25), side, 0.55),
      accentFg: mix(main, K, 0.18), deep
    };
  } else {
    s = {
      bg: mix(side, K, 0.25), bg2: side, card: mix(side, W, 0.05), card2: mix(side, W, 0.09), hover: mix(side, W, 0.13),
      elev: mix(side, W, 0.03), quiet: mix(side, W, 0.05),
      text: mix(main, W, 0.93), text2: mix(main, W, 0.8), muted: mix(mix(side, W, 0.6), main, 0.15), faint: mix(side, W, 0.38),
      accentFg: pl, deep: mix(main, K, 0.75)
    };
  }

  const t: Record<string, string> = {
    '--c-primary': main,
    '--c-primary-dark': pd,
    '--c-primary-light': pl,
    '--c-accent-fg': s.accentFg,
    '--rgb-primary': triplet(main),
    '--rgb-deep': triplet(pd),
    '--rgb-light': triplet(pl),
    '--rgb-muted': triplet(s.muted),
    '--rgb-scrim': triplet(light ? s.deep : s.bg),
    '--rgb-on-art': light ? '255, 255, 255' : triplet(s.text2),
    '--c-bg': s.bg,
    '--c-bg-2': s.bg2,
    '--c-card': s.card,
    '--c-card-2': s.card2,
    '--c-card-hover': s.hover,
    '--c-elevated': s.elev,
    '--c-text': s.text,
    '--c-text-2': s.text2,
    '--c-muted': s.muted,
    '--c-faint': s.faint,
    '--c-border': light ? `rgba(${triplet(pd)}, 0.12)` : `rgba(${triplet(pl)}, 0.1)`,
    '--c-border-strong': light ? `rgba(${triplet(pd)}, 0.24)` : `rgba(${triplet(pl)}, 0.22)`,
    '--c-overlay': `rgba(${triplet(light ? s.deep : s.bg)}, ${light ? 0.32 : 0.74})`,
    '--c-fill': light ? s.card : `rgba(${triplet(s.card2)}, 0.7)`,
    '--c-field': light ? s.card : `rgba(${triplet(s.bg)}, 0.55)`,
    '--c-fill-quiet': light ? s.quiet : `rgba(${triplet(s.card)}, 0.55)`,
    '--c-fill-hover': `rgba(${triplet(main)}, ${light ? 0.08 : 0.1})`,
    '--grad-brand': `linear-gradient(135deg, ${pd} 0%, ${main} 48%, ${pl} 100%)`,
    '--grad-button': `linear-gradient(135deg, ${pd} 0%, ${main} 55%, ${b3} 100%)`,
    '--grad-button-hover': `linear-gradient(135deg, ${main} 0%, ${b3} 55%, ${pl} 100%)`,
    '--grad-text': light
      ? `linear-gradient(95deg, ${pd} 0%, ${main} 55%, ${b3} 100%)`
      : `linear-gradient(95deg, ${b3} 0%, ${pl} 45%, #ffffff 100%)`,
    '--grad-soft': light
      ? `linear-gradient(135deg, rgba(${triplet(pl)}, 0.38), rgba(255, 255, 255, 0.7))`
      : `linear-gradient(135deg, rgba(${triplet(main)}, 0.24), rgba(${triplet(pl)}, 0.06))`,
    '--grad-card': light
      ? `linear-gradient(160deg, ${s.card} 0%, ${s.quiet} 100%)`
      : `linear-gradient(160deg, rgba(${triplet(s.card2)}, 0.95) 0%, rgba(${triplet(s.card)}, 0.95) 100%)`,
    '--grad-footer': `linear-gradient(90deg, ${pd} 0%, ${main} 30%, ${pl} 66%, #ffffff 100%)`,
    '--grad-banner': light
      ? `radial-gradient(600px 260px at 88% 0%, rgba(255, 255, 255, 0.75), transparent 70%), linear-gradient(120deg, ${mix(side, main, 0.3)} 0%, ${side} 45%, #ffffff 100%)`
      : `radial-gradient(600px 260px at 90% 0%, rgba(${triplet(pl)}, 0.22), transparent 70%), linear-gradient(120deg, rgba(${triplet(pd)}, 0.6) 0%, rgba(${triplet(main)}, 0.22) 55%, rgba(255, 255, 255, 0.04) 100%)`,
    '--grad-sidebar': light
      ? `linear-gradient(180deg, rgba(${triplet(s.card)}, 0.95), rgba(${triplet(s.card2)}, 0.95))`
      : `linear-gradient(180deg, rgba(${triplet(s.bg2)}, 0.92), rgba(${triplet(s.bg)}, 0.96))`,
    '--grad-skeleton': `linear-gradient(90deg, ${s.card2} 0, ${s.hover} 40%, ${s.card2} 80%)`,
    '--grad-thumb': `radial-gradient(circle at 30% 20%, rgba(255, 255, 255, ${light ? 0.75 : 0.3}), transparent 50%), linear-gradient(135deg, ${light ? side : s.deep}, ${light ? pl : pd})`,
    '--art-1': s.deep,
    '--art-2': pd,
    '--art-3': main,
    '--glow-1': `rgba(${triplet(main)}, ${light ? 0.14 : 0.16})`,
    '--glow-2': `rgba(${triplet(light ? pl : pd)}, ${light ? 0.2 : 0.14})`,
    '--c-footer-text': s.deep,
    '--c-footer-icon': pd,
    '--shadow-card': light ? `0 10px 30px rgba(${triplet(s.deep)}, 0.08)` : '0 12px 32px rgba(0, 0, 0, 0.45)',
    '--shadow-pop': light ? `0 24px 60px rgba(${triplet(s.deep)}, 0.18)` : '0 24px 60px rgba(0, 0, 0, 0.62)',
    '--shadow-glow': `0 10px 32px rgba(${triplet(main)}, 0.32)`,
    '--c-on-primary': onMain
  };
  if (light) Object.assign(t, { '--c-success': '#059669', '--c-warning': '#d97706', '--c-danger': '#e11d48', '--c-info': '#0284c7' });
  return {
    tone: light ? 'light' : 'dark',
    tokens: t,
    window: { background: s.bg, symbols: light ? mix(main, K, 0.4) : pl },
    onMain
  };
}

/** Every token customPalette() can set, so the UI can clear them again. */
export const CUSTOM_TOKEN_NAMES = Object.keys(customPalette('#8b5cf6', '#ffffff').tokens);

/**
 * The Custom theme's logo: the Underune badge in the main colour with the
 * "U" in the side colour (or white when the side colour is too dark to read).
 */
export function customLogoSvg(mainIn: string, sideIn: string): string {
  const main = isHexColor(mainIn) ? mainIn : '#8b5cf6';
  const side = isHexColor(sideIn) ? sideIn : '#14101f';
  const W = '#ffffff';
  const K = '#000000';
  const glyph = Math.abs(luminance(side) - luminance(main)) > 0.25 ? side : luminance(main) > 0.5 ? mix(main, K, 0.75) : W;
  const gem = luminance(glyph) > 0.5 ? mix(glyph, W, 0.6) : mix(glyph, main, 0.35);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <defs>
    <linearGradient id="bg" x1="20" y1="8" x2="108" y2="120" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${mix(main, W, 0.45)}"/><stop offset="0.45" stop-color="${main}"/><stop offset="1" stop-color="${mix(main, K, 0.55)}"/>
    </linearGradient>
    <radialGradient id="shine" cx="40" cy="22" r="70" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.5"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="rim" x1="64" y1="8" x2="64" y2="120" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${mix(side, W, 0.5)}" stop-opacity="0.95"/><stop offset="1" stop-color="${side}" stop-opacity="0.2"/>
    </linearGradient>
    <filter id="drop" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="3" stdDeviation="2.6" flood-color="${mix(main, K, 0.7)}" flood-opacity="0.5"/></filter>
  </defs>
  <rect x="8" y="8" width="112" height="112" rx="32" fill="url(#bg)"/>
  <rect x="8" y="8" width="112" height="112" rx="32" fill="url(#shine)"/>
  <rect x="9.5" y="9.5" width="109" height="109" rx="30.5" fill="none" stroke="url(#rim)" stroke-width="3"/>
  <g filter="url(#drop)">
    <path d="M41 34v31a23 23 0 0 0 46 0V34" fill="none" stroke="${glyph}" stroke-width="14" stroke-linecap="round"/>
    <path d="M64 37l10 13-10 13-10-13z" fill="${gem}"/>
  </g>
  <path d="M64 37l10 13H54z" fill="#FFFFFF" opacity="0.45"/>
  <path d="M96 20l1.8 4.6 4.6 1.8-4.6 1.8-1.8 4.6-1.8-4.6-4.6-1.8 4.6-1.8z" fill="${glyph}"/>
</svg>`;
}
/* Made by Crumbs + 21kid */

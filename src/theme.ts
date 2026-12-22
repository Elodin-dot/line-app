/**
 * Line's look, in one place. Change a value here and the whole app follows.
 *
 * Quantum Frost: cold, clear air in a silent lab. Headings use Marcellus (a classical serif), everything
 * else uses Hanken Grotesk. Fonts are loaded in App.tsx from assets/fonts.
 */
import type { TextStyle } from 'react-native';

export type SchemeName = 'dark' | 'light';

export interface Palette {
  bg: string;
  surface: string;
  surfaceHi: string;
  hairline: string;
  text: string;
  muted: string;
  brass: string;
  brassSoft: string;
  onBrass: string;
  garnet: string;
  garnetText: string;
  go: string;
  online: string;
  warn: string;
  warnBg: string;
  /** Text on a solid garnet or green button. */
  onSolid: string;
}

/**
 * Quantum Frost, dark: deep navy ink with frost-blue accents. The six palette colours are
 * #0D1424, #22334F, #46607F, #7E99B3, #C3D3E0 and #F4F8FB. The key called `brass` is the accent
 * colour (primary buttons, active tab, links); the name is kept from the first design so the
 * screens did not have to change.
 */
export const darkPalette: Palette = {
  bg: '#0D1424', // ink navy
  surface: '#18253B', // raised areas: fields, cards (between #0D1424 and #22334F)
  surfaceHi: '#22334F', // pressed rows, avatar fill
  hairline: 'rgba(195, 211, 224, 0.16)', // thin dividers and borders
  text: '#F4F8FB', // frost white
  muted: '#7E99B3', // mist blue, for secondary text
  brass: '#C3D3E0', // the accent: primary buttons, active tab, links
  brassSoft: 'rgba(195, 211, 224, 0.14)',
  onBrass: '#0D1424', // text on an accent button
  garnet: '#B5443C', // decline, end call, destructive actions
  garnetText: '#E8908A', // garnet as text on the dark background
  go: '#2F7449', // accept a call
  online: '#8CC7A0', // presence dot and "good" signal
  warn: '#D9A441', // fair signal, reconnecting
  warnBg: '#2B2A1C',
  onSolid: '#F4F8FB',
};

/** Quantum Frost, light: frost-white paper, navy ink, and #22334F as the accent. */
export const lightPalette: Palette = {
  bg: '#F4F8FB',
  surface: '#FFFFFF',
  surfaceHi: '#C3D3E0',
  hairline: 'rgba(13, 20, 36, 0.14)',
  text: '#0D1424',
  muted: '#46607F',
  brass: '#22334F',
  brassSoft: 'rgba(34, 51, 79, 0.10)',
  onBrass: '#F4F8FB',
  garnet: '#A93A33',
  garnetText: '#A93A33',
  go: '#2D7A4D',
  online: '#2B8556',
  warn: '#7F5605',
  warnBg: '#F3E4B8',
  onSolid: '#FFFFFF',
};

let activeName: SchemeName = 'dark';
let active: Palette = darkPalette;
let version = 0;

/**
 * The colours in use right now. Read them while rendering (`colors.text`) and they follow the
 * chosen scheme: App.tsx calls applyScheme() before the screens draw, so every screen picks up
 * a change on its next render. Do not copy a colour into a module-level constant.
 */
export const colors: Palette = new Proxy({} as Palette, {
  get: (_target, key) => active[key as keyof Palette],
});

export function currentScheme(): SchemeName {
  return activeName;
}

/** Switch palettes. Returns true when something changed. */
export function applyScheme(name: SchemeName): boolean {
  if (name === activeName) return false;
  activeName = name;
  active = name === 'light' ? lightPalette : darkPalette;
  version++;
  return true;
}

/**
 * For styles that use colours (StyleSheet.create and the text styles below): the styles are
 * rebuilt once per palette change, and each palette gets its own style objects so React Native
 * notices the difference and repaints.
 */
export function themed<T extends object>(build: () => T): T {
  let built: T | null = null;
  let builtFor = -1;
  return new Proxy({} as T, {
    get: (_target, key) => {
      if (built === null || builtFor !== version) {
        built = build();
        builtFor = version;
      }
      return (built as any)[key];
    },
  });
}

export const fonts = {
  display: 'Marcellus',
  regular: 'HankenGrotesk',
  medium: 'HankenGrotesk-Medium',
  semibold: 'HankenGrotesk-SemiBold',
};

/** The files behind the font names above (loaded with expo-font). */
export const fontFiles = {
  [fonts.display]: require('../assets/fonts/Marcellus_400Regular.ttf'),
  [fonts.regular]: require('../assets/fonts/HankenGrotesk_400Regular.ttf'),
  [fonts.medium]: require('../assets/fonts/HankenGrotesk_500Medium.ttf'),
  [fonts.semibold]: require('../assets/fonts/HankenGrotesk_600SemiBold.ttf'),
};

export const radius = { field: 10, card: 14, pill: 999 };

/** Text styles. Android picks the weight from the font name, so no fontWeight here. */
export const type: Record<string, TextStyle> = themed<Record<string, TextStyle>>(() => ({
  wordmark: { fontFamily: fonts.display, fontSize: 56, color: colors.text, letterSpacing: 1 },
  title: { fontFamily: fonts.display, fontSize: 30, color: colors.text, letterSpacing: 0.3 },
  callName: { fontFamily: fonts.display, fontSize: 38, color: colors.text, letterSpacing: 0.4 },
  heading: { fontFamily: fonts.semibold, fontSize: 13, color: colors.muted, letterSpacing: 0.3 },
  name: { fontFamily: fonts.medium, fontSize: 18, color: colors.text },
  body: { fontFamily: fonts.regular, fontSize: 16, color: colors.text, lineHeight: 23 },
  small: { fontFamily: fonts.regular, fontSize: 14, color: colors.muted, lineHeight: 20 },
  caption: { fontFamily: fonts.regular, fontSize: 13, color: colors.muted, lineHeight: 18 },
  button: { fontFamily: fonts.semibold, fontSize: 16, color: colors.text },
  timer: { fontFamily: fonts.medium, fontSize: 28, color: colors.text, fontVariant: ['tabular-nums'] },
}));

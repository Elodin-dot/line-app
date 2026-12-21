/**
 * Line's look, in one place. Change a value here and the whole app follows.
 *
 * Night green and brass: the green is the deep colour of a Lagos night, the brass is the
 * colour of old telephone fittings. Headings use Marcellus (a classical serif), everything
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

/** Night green and brass (the original look). */
export const darkPalette: Palette = {
  bg: '#0B1F1B', // night green
  surface: '#12302A', // raised areas: fields, cards
  surfaceHi: '#183A31', // pressed rows, avatar fill
  hairline: 'rgba(236, 226, 200, 0.14)', // thin dividers and borders
  text: '#F3EBD9', // ivory
  muted: '#9DAA9F', // sage grey, for secondary text
  brass: '#C8A25A', // the accent: primary buttons, active tab, links
  brassSoft: 'rgba(200, 162, 90, 0.16)',
  onBrass: '#1B1405', // text on a brass button
  garnet: '#B5443C', // decline, end call, destructive actions
  garnetText: '#E08A80', // garnet as text on the dark background
  go: '#2F7449', // accept a call
  online: '#8CC7A0', // presence dot and "good" signal
  warn: '#D9A441', // fair signal, reconnecting
  warnBg: '#33290F',
  onSolid: '#F3EBD9',
};

/** Warm ivory paper with deep green ink; the brass is darkened so it stays readable on light. */
export const lightPalette: Palette = {
  bg: '#F6F0E3',
  surface: '#FBF8EF',
  surfaceHi: '#E9DEC6',
  hairline: 'rgba(16, 35, 31, 0.15)',
  text: '#10231F',
  muted: '#56675E',
  brass: '#85651D',
  brassSoft: 'rgba(133, 101, 29, 0.16)',
  onBrass: '#FFF8E7',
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

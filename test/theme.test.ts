// The theme is a set of live lookups: switching the scheme changes every colour and every style
// built from them, without anything having to be rebuilt by hand.
import assert from 'node:assert/strict';
import { test } from 'node:test';

// The font files are only for the phone; stand in for them here.
(require as any).extensions['.ttf'] = (m: any) => { m.exports = 1; };

test('switching the scheme changes colours and the styles built from them', () => {
  const theme = require('../src/theme');
  const { colors, type, themed, applyScheme, currentScheme, darkPalette, lightPalette } = theme;

  const sample = themed(() => ({ box: { backgroundColor: colors.bg, color: colors.text } }));

  applyScheme('dark');
  assert.equal(currentScheme(), 'dark');
  assert.equal(colors.bg, darkPalette.bg);
  assert.equal(type.body.color, darkPalette.text);
  assert.equal(sample.box.backgroundColor, darkPalette.bg);

  applyScheme('light');
  assert.equal(currentScheme(), 'light');
  assert.equal(colors.bg, lightPalette.bg);
  assert.equal(type.body.color, lightPalette.text);
  assert.equal(sample.box.backgroundColor, lightPalette.bg);
  assert.notEqual(darkPalette.bg, lightPalette.bg);

  applyScheme('dark');
  assert.equal(sample.box.color, darkPalette.text);
});

test('both palettes define every colour, and text is readable on the background', () => {
  const { darkPalette, lightPalette } = require('../src/theme');
  assert.deepEqual(Object.keys(lightPalette).sort(), Object.keys(darkPalette).sort());

  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  for (const [name, p] of [['dark', darkPalette], ['light', lightPalette]] as const) {
    assert.ok(ratio(p.text, p.bg) >= 7, `${name}: text on background`);
    assert.ok(ratio(p.muted, p.bg) >= 4.5, `${name}: secondary text on background`);
    assert.ok(ratio(p.brass, p.bg) >= 4.5, `${name}: brass on background`);
    assert.ok(ratio(p.onBrass, p.brass) >= 4.5, `${name}: text on a brass button`);
    assert.ok(ratio(p.onSolid, p.garnet) >= 4.5, `${name}: text on a red button`);
    assert.ok(ratio(p.onSolid, p.go) >= 4.5, `${name}: text on a green button`);
  }
});

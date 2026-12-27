#!/usr/bin/env node
/**
 * Generates the Tailwind v4 @theme block from packages/theme/tokens.json (@taskflow/theme).
 *
 * The JSON file is the single source of truth for the design system (shared with Angular web and
 * React Native mobile). Run with `--check` in CI to fail when tokens.generated.css is stale, when
 * a token pair drops below WCAG AA contrast, or when source files hard-code colour literals.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import { evaluateContrast } from './theme-contrast.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tokensPath = resolve(root, 'packages/theme/tokens.json');
const outputPath = resolve(root, 'src/theme/tokens.generated.css');

const tokens = JSON.parse(readFileSync(tokensPath, 'utf8'));

const contrastFailures = evaluateContrast(tokens).filter((result) => !result.pass);
if (contrastFailures.length > 0) {
  console.error('packages/theme/tokens.json fails WCAG AA contrast:');
  for (const { fg, bg, ratio, min } of contrastFailures) {
    console.error(`  ${fg} on ${bg}: ${ratio.toFixed(2)}:1 (needs ${min}:1)`);
  }
  process.exit(1);
}

function findColourLiterals() {
  const literalInCss = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/i;
  const literalInTemplate =
    /\[#[0-9a-f]{3,8}\]|\b(?:fill|stroke|stop-color|color)="#[0-9a-f]{3,8}"|\b(?:rgba?|hsla?)\(/i;
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (
        path === outputPath ||
        entry.name.endsWith('.test.ts') ||
        entry.name.endsWith('.test.tsx')
      )
        continue;
      else if (/\.(css|ts|tsx)$/.test(entry.name)) {
        const isCss = entry.name.endsWith('.css');
        const text = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (c) =>
          c.replace(/[^\n]/g, ' '),
        );
        text.split('\n').forEach((line, index) => {
          if ((isCss ? literalInCss : literalInTemplate).test(line)) {
            found.push(`${relative(root, path)}:${index + 1}: ${line.trim()}`);
          }
        });
      }
    }
  };
  walk(resolve(root, 'src'));
  return found;
}

const colourLiterals = findColourLiterals();
if (colourLiterals.length > 0) {
  console.error('Hard-coded colours (use a token from packages/theme/tokens.json):');
  for (const line of colourLiterals) console.error(`  ${line}`);
  process.exit(1);
}

function paletteColor(path) {
  const value = path.split('.').reduce((node, key) => node?.[key], tokens.colors);
  if (typeof value !== 'string')
    throw new Error(`semantic token points at unknown colour "${path}"`);
  return value;
}

function withAlpha(hex, alpha) {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match) throw new Error(`a shade needs an opaque #rrggbb colour, got "${hex}"`);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(match[1].slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function shadeColor(name, { color, opacity }) {
  const path = tokens.semantic[color];
  if (typeof path !== 'string') throw new Error(`shade "${name}" names unknown colour "${color}"`);
  return withAlpha(paletteColor(path), opacity);
}

const variables = [
  ...Object.entries(tokens.semantic)
    .filter(([name]) => !name.startsWith('$'))
    .map(([name, path]) => [`--color-${name}`, paletteColor(path)]),
  ...Object.entries(tokens.radius).map(([name, value]) => [`--radius-${name}`, value]),
  ...Object.entries(tokens.shadow).map(([name, value]) => [`--shadow-${name}`, value]),
  ...Object.entries(tokens.font).map(([name, value]) => [`--font-${name}`, value]),
];

const shades = Object.entries(tokens.shade ?? {})
  .filter(([name]) => !name.startsWith('$'))
  .map(([name, shade]) => [`--shade-${name}`, shadeColor(name, shade)]);

const generated = await prettier.format(
  [
    '/* GENERATED FILE — do not edit.',
    ' * Source: packages/theme/tokens.json',
    ' * Regenerate with: npm run theme:build',
    ' */',
    '@theme {',
    ...variables.map(([name, value]) => `  ${name}: ${value};`),
    '}',
    ':root {',
    ...shades.map(([name, value]) => `  ${name}: ${value};`),
    '}',
    '',
  ].join('\n'),
  { ...(await prettier.resolveConfig(outputPath)), parser: 'css' },
);

if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(outputPath, 'utf8');
  } catch {
    current = '';
  }
  if (current !== generated) {
    console.error(
      'src/theme/tokens.generated.css is stale. Run `npm run theme:build` and commit the result.',
    );
    process.exit(1);
  }
  console.log('theme tokens are in sync.');
} else {
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, generated);
  console.log(`wrote ${outputPath}`);
}

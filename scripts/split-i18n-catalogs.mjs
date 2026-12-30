/**
 * One-shot: split monolithic catalogs/{zh-CN,en}.ts into per-prefix domain
 * files under catalogs/{locale}/*.ts. Prefer editing those (or their
 * second-level subfolders) going forward.
 *
 * Large domains (finance/hr/…) were further split by:
 *   node scripts/split-i18n-domain-subfiles.mjs
 *
 * Usage (repo root; needs restored monolothic zh-CN.ts/en.ts):
 *   node scripts/split-i18n-catalogs.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('packages/i18n/src/catalogs');

/** @param {string} source @param {boolean} skipImport */
function extractEntries(source, skipImport) {
  let body = source;
  if (skipImport) {
    body = body.replace(/^import[\s\S]*?;\r?\n\r?\n/, '');
  }
  // If already a re-export shim, refuse
  if (/^export \{/.test(body.trim())) {
    throw new Error(
      'Catalog entrypoints are already shims. Restore monolothic zh-CN.ts/en.ts before re-running, or edit domain files directly.',
    );
  }
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < 0) throw new Error('catalog object braces not found');
  const inner = body.slice(start + 1, end);

  /** @type {{ key: string, prefix: string, valueExpr: string }[]} */
  const entries = [];
  const re = /(^|\n)(\s*'([^']+)'\s*:\s*)/g;
  const matches = [...inner.matchAll(re)];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const key = m[3];
    const valueStart = m.index + m[1].length + m[2].length;
    const next = matches[i + 1];
    const valueEnd = next ? next.index + next[1].length : inner.length;
    let valueExpr = inner.slice(valueStart, valueEnd).replace(/\s+$/u, '');
    if (valueExpr.endsWith(',')) valueExpr = valueExpr.slice(0, -1).replace(/\s+$/u, '');
    // Normalize multi-line string indent: first line as-is, continuation lines → 4 spaces
    const valueLines = valueExpr.split(/\r?\n/);
    if (valueLines.length > 1) {
      valueExpr = [valueLines[0].trimEnd(), ...valueLines.slice(1).map((l) => `    ${l.trim()}`)].join(
        '\n',
      );
    } else {
      valueExpr = valueExpr.trim();
    }
    const prefix = key.split('.')[0] ?? 'misc';
    entries.push({ key, prefix, valueExpr });
  }
  return entries;
}

function writeLocale(localeDir, entries, { asConst, messageKeyImport }) {
  fs.mkdirSync(localeDir, { recursive: true });
  const byPrefix = new Map();
  for (const e of entries) {
    if (!byPrefix.has(e.prefix)) byPrefix.set(e.prefix, []);
    byPrefix.get(e.prefix).push(e);
  }
  const prefixes = [...byPrefix.keys()].sort((a, b) => a.localeCompare(b));

  for (const prefix of prefixes) {
    const list = byPrefix.get(prefix);
    const exportName = `${prefix.replace(/[^a-zA-Z0-9]/g, '_')}Messages`;
    const bodyLines = list.map((e, idx) => {
      const comma = idx < list.length - 1 ? ',' : ',';
      if (e.valueExpr.includes('\n')) {
        return `  '${e.key}':\n${e.valueExpr}${comma}`;
      }
      return `  '${e.key}': ${e.valueExpr}${comma}`;
    });
    const lines = [
      `/** Keys under \`${prefix}.*\` — keep zh-CN / en in sync. */`,
      `export const ${exportName} = {`,
      ...bodyLines,
      '} as const;',
      '',
    ];
    fs.writeFileSync(path.join(localeDir, `${prefix}.ts`), lines.join('\n'), 'utf8');
  }

  const importLines = prefixes.map((p) => {
    const exportName = `${p.replace(/[^a-zA-Z0-9]/g, '_')}Messages`;
    return `import { ${exportName} } from './${p}.js';`;
  });
  const spread = prefixes
    .map((p) => `  ...${p.replace(/[^a-zA-Z0-9]/g, '_')}Messages,`)
    .join('\n');

  const index = asConst
    ? [
        ...importLines,
        '',
        'export const zhCN = {',
        spread,
        '} as const;',
        '',
        'export type MessageKey = keyof typeof zhCN;',
        '',
      ].join('\n')
    : [
        messageKeyImport,
        ...importLines,
        '',
        'export const en: Record<MessageKey, string> = {',
        spread,
        '};',
        '',
      ].join('\n');

  fs.writeFileSync(path.join(localeDir, 'index.ts'), index, 'utf8');
  return prefixes;
}

const zhPath = path.join(root, 'zh-CN.ts');
const enPath = path.join(root, 'en.ts');
const zhSource = fs.readFileSync(zhPath, 'utf8');
const enSource = fs.readFileSync(enPath, 'utf8');

const zhEntries = extractEntries(zhSource, false);
const enEntries = extractEntries(enSource, true);

console.log(`zh-CN entries: ${zhEntries.length}`);
console.log(`en entries: ${enEntries.length}`);

const zhKeys = new Set(zhEntries.map((e) => e.key));
const enKeys = new Set(enEntries.map((e) => e.key));
const missingInEn = [...zhKeys].filter((k) => !enKeys.has(k));
const extraInEn = [...enKeys].filter((k) => !zhKeys.has(k));
if (missingInEn.length || extraInEn.length) {
  console.warn('key mismatch', { missingInEn: missingInEn.slice(0, 20), extraInEn: extraInEn.slice(0, 20) });
  process.exitCode = 1;
}

const zhPrefixes = writeLocale(path.join(root, 'zh-CN'), zhEntries, { asConst: true });
writeLocale(path.join(root, 'en'), enEntries, {
  asConst: false,
  messageKeyImport: `import type { MessageKey } from '../zh-CN/index.js';`,
});

fs.writeFileSync(zhPath, `export { zhCN, type MessageKey } from './zh-CN/index.js';\n`, 'utf8');
fs.writeFileSync(enPath, `export { en } from './en/index.js';\n`, 'utf8');

console.log('prefixes:', zhPrefixes.join(', '));

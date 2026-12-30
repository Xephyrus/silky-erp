/** Normalize indentation in already-split i18n domain catalogs. */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('packages/i18n/src/catalogs');

function normalizeFile(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  if (!src.includes('export const ')) return;
  const start = src.indexOf('{');
  const end = src.lastIndexOf('}');
  if (start < 0 || end < 0) return;
  const header = src.slice(0, start + 1);
  const footer = src.slice(end);
  const inner = src.slice(start + 1, end);

  const re = /(^|\n)(\s*'([^']+)'\s*:\s*)/g;
  const matches = [...inner.matchAll(re)];
  /** @type {string[]} */
  const parts = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const key = m[3];
    const valueStart = m.index + m[1].length + m[2].length;
    const next = matches[i + 1];
    const valueEnd = next ? next.index + next[1].length : inner.length;
    let valueExpr = inner.slice(valueStart, valueEnd).replace(/\s+$/u, '');
    if (valueExpr.endsWith(',')) valueExpr = valueExpr.slice(0, -1).replace(/\s+$/u, '');
    const valueLines = valueExpr.split(/\r?\n/).map((l) => l.trim()).filter((l, idx, arr) => l || idx === 0);
    let rendered;
    if (valueLines.length > 1) {
      rendered = `  '${key}':\n    ${valueLines.join('\n    ')},`;
    } else {
      rendered = `  '${key}': ${valueLines[0] || "''"},`;
    }
    parts.push(rendered);
  }

  const prefix = path.basename(filePath, '.ts');
  const exportMatch = src.match(/export const (\w+)/);
  const exportName = exportMatch?.[1] ?? `${prefix}Messages`;
  const out = [
    `/** Keys under \`${prefix}.*\` — keep zh-CN / en in sync. */`,
    `export const ${exportName} = {`,
    ...parts,
    '} as const;',
    '',
  ].join('\n');
  fs.writeFileSync(filePath, out, 'utf8');
}

/** @param {string} dir @param {string} rel */
function walkTs(dir, rel = '') {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const nextRel = rel ? `${rel}/${name}` : name;
    if (fs.statSync(full).isDirectory()) {
      walkTs(full, nextRel);
      continue;
    }
    if (name === 'index.ts' || !name.endsWith('.ts')) continue;
    normalizeFile(full);
    console.log('normalized', nextRel);
  }
}

for (const locale of ['zh-CN', 'en']) {
  walkTs(path.join(root, locale), locale);
}

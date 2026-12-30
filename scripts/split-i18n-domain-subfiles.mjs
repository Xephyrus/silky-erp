/**
 * Further-split large domain catalogs (finance/hr/…) into second-level subfiles.
 *
 * Usage (repo root):
 *   node scripts/split-i18n-domain-subfiles.mjs
 *
 * Domains listed below become:
 *   catalogs/{locale}/{domain}/index.ts  (+ bank.ts, shell.ts, …)
 * and the old catalogs/{locale}/{domain}.ts is removed.
 * Locale index imports stay `./{domain}.js` → NodeNext resolves to `{domain}/index.js`.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('packages/i18n/src/catalogs');

/** Domains large enough to warrant a second split. */
const DOMAINS = ['finance', 'hr', 'manufacturing', 'inventory', 'sales', 'purchase'];

/**
 * Optional alias: second-segment → subfile stem (without .ts).
 * Unlisted 3+ part segments become their own file; bare 2-part keys → shell
 * unless aliased.
 * @type {Record<string, Record<string, string>>}
 */
const GROUP_ALIASES = {
  finance: {
    journal: 'journals',
    period: 'periods',
    monthEnd: 'periods',
    yearEnd: 'periods',
    plClose: 'periods',
    balances: 'coa',
    gl: 'coa',
    selectAccount: 'coa',
    fxReval: 'fx',
    openDocs: 'settlements',
    aging: 'settlements',
    payment: 'settlements',
    application: 'settlements',
    tab: 'shell',
    pageTitle: 'shell',
    pageLede: 'shell',
    loading: 'shell',
    codeRequired: 'shell',
    nameRequired: 'shell',
  },
  hr: {
    tab: 'shell',
    pageTitle: 'shell',
    pageLede: 'shell',
    pageLedeShort: 'shell',
    loading: 'shell',
    daySession: 'shift',
    leaveType: 'leave',
    accrualMode: 'leave',
    balance: 'leave',
  },
  manufacturing: {
    tab: 'shell',
    pageTitle: 'shell',
    pageLede: 'shell',
    pageLedeShort: 'shell',
    loading: 'shell',
    finished: 'shell',
    component: 'shell',
    validation: 'shell',
  },
  inventory: {
    tab: 'shell',
    pageTitle: 'shell',
    pageLede: 'shell',
    loading: 'shell',
    items: 'item',
    warehouses: 'warehouse',
    bins: 'bin',
    lots: 'lot',
    lotStatus: 'lot',
    lotCode: 'lot',
    expiryDate: 'lot',
    levels: 'stock',
    movements: 'stock',
    movement: 'stock',
    movementType: 'stock',
    onHand: 'stock',
    available: 'stock',
    reserved: 'stock',
    reserve: 'stock',
    release: 'stock',
    query: 'stock',
    stock: 'stock',
    unitCost: 'stock',
    instant: 'transfer',
    fromWarehouse: 'transfer',
    toWarehouse: 'transfer',
  },
  sales: {
    tab: 'shell',
    pageTitle: 'shell',
    pageLede: 'shell',
    loading: 'shell',
    so: 'order',
    customers: 'customer',
    priceLists: 'priceList',
    lines: 'shell',
    pricedLines: 'shell',
    invalidStatus: 'shell',
    textTooLong: 'shell',
    warehouseIdRequiredToSubmit: 'shell',
  },
  purchase: {
    tab: 'shell',
    pageTitle: 'shell',
    pageLede: 'shell',
    loading: 'shell',
    po: 'order',
    vendors: 'vendor',
    lines: 'shell',
    invalidStatus: 'shell',
    textTooLong: 'shell',
  },
};

/** @param {string} source */
function extractEntries(source) {
  const start = source.indexOf('{');
  const end = source.lastIndexOf('}');
  if (start < 0 || end < 0) throw new Error('object braces not found');
  const inner = source.slice(start + 1, end);
  const re = /(^|\n)(\s*'([^']+)'\s*:\s*)/g;
  const matches = [...inner.matchAll(re)];
  /** @type {{ key: string, valueExpr: string }[]} */
  const entries = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const key = m[3];
    const valueStart = m.index + m[1].length + m[2].length;
    const next = matches[i + 1];
    const valueEnd = next ? next.index + next[1].length : inner.length;
    let valueExpr = inner.slice(valueStart, valueEnd).replace(/\s+$/u, '');
    if (valueExpr.endsWith(',')) valueExpr = valueExpr.slice(0, -1).replace(/\s+$/u, '');
    const valueLines = valueExpr
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l, idx) => l || idx === 0);
    valueExpr = valueLines.length > 1 ? valueLines.join('\n') : valueLines[0] || "''";
    entries.push({ key, valueExpr });
  }
  return entries;
}

/** @param {string} domain @param {string} key */
function subfileFor(domain, key) {
  const parts = key.split('.');
  if (parts[0] !== domain) return 'shell';
  const seg = parts[1] ?? 'shell';
  const aliases = GROUP_ALIASES[domain] ?? {};
  if (aliases[seg]) return aliases[seg];
  // domain.foo (exactly 2 segments) with no alias → shell bucket
  if (parts.length === 2) return 'shell';
  return seg;
}

/**
 * Merge tiny subfiles (< minKeys) into shell.
 * @param {Map<string, {key:string,valueExpr:string}[]>} bySub
 * @param {number} minKeys
 */
function mergeTiny(bySub, minKeys = 8) {
  for (const [name, list] of [...bySub.entries()]) {
    if (name === 'shell') continue;
    if (list.length < minKeys) {
      const shell = bySub.get('shell') ?? [];
      shell.push(...list);
      bySub.set('shell', shell);
      bySub.delete(name);
    }
  }
}

/** @param {string} stem */
function exportName(domain, stem) {
  const camel = stem.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  return `${domain}${camel[0].toUpperCase()}${camel.slice(1)}Messages`;
}

/** @param {{key:string,valueExpr:string}} e */
function renderEntry(e) {
  if (e.valueExpr.includes('\n')) {
    const lines = e.valueExpr.split('\n');
    return `  '${e.key}':\n    ${lines.join('\n    ')},`;
  }
  return `  '${e.key}': ${e.valueExpr},`;
}

function writeDomain(locale, domain) {
  const filePath = path.join(root, locale, `${domain}.ts`);
  if (!fs.existsSync(filePath)) {
    const dirIndex = path.join(root, locale, domain, 'index.ts');
    if (fs.existsSync(dirIndex)) {
      console.log(`skip ${locale}/${domain} (already directory)`);
      return;
    }
    throw new Error(`missing ${filePath}`);
  }
  const source = fs.readFileSync(filePath, 'utf8');
  const entries = extractEntries(source);

  /** @type {Map<string, {key:string,valueExpr:string}[]>} */
  const bySub = new Map();
  for (const e of entries) {
    const sub = subfileFor(domain, e.key);
    if (!bySub.has(sub)) bySub.set(sub, []);
    bySub.get(sub).push(e);
  }
  mergeTiny(bySub, 8);

  const outDir = path.join(root, locale, domain);
  fs.mkdirSync(outDir, { recursive: true });

  const stems = [...bySub.keys()].sort((a, b) => a.localeCompare(b));
  for (const stem of stems) {
    const list = bySub.get(stem);
    list.sort((a, b) => a.key.localeCompare(b.key));
    const name = exportName(domain, stem);
    const out = [
      `/** Keys under \`${domain}.*\` → \`${stem}\` — keep zh-CN / en in sync. */`,
      `export const ${name} = {`,
      ...list.map(renderEntry),
      '} as const;',
      '',
    ].join('\n');
    fs.writeFileSync(path.join(outDir, `${stem}.ts`), out, 'utf8');
  }

  const imports = stems.map(
    (stem) => `import { ${exportName(domain, stem)} } from './${stem}.js';`,
  );
  const spreads = stems.map((stem) => `  ...${exportName(domain, stem)},`);
  const indexBody = [
    ...imports,
    '',
    `export const ${domain}Messages = {`,
    ...spreads,
    '} as const;',
    '',
  ];
  fs.writeFileSync(path.join(outDir, 'index.ts'), indexBody.join('\n'), 'utf8');

  fs.unlinkSync(filePath);
  console.log(
    `${locale}/${domain}: ${entries.length} keys → ${stems.length} files (${stems.join(', ')})`,
  );
}

for (const domain of DOMAINS) {
  writeDomain('zh-CN', domain);
  writeDomain('en', domain);
}

console.log('done');

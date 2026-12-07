import fs from 'node:fs';

function analyze(file) {
  const src = fs.readFileSync(file, 'utf8');
  const injected = [...src.matchAll(/private readonly (\w+)/g)].map((m) => m[1]);
  const unused = [];
  const used = [];
  for (const name of injected) {
    const re = new RegExp(`this\\.${name}\\b`, 'g');
    const matches = src.match(re) || [];
    if (matches.length === 0) unused.push(name);
    else used.push(name);
  }
  console.log(`\n== ${file}`);
  console.log('used:', used.join(', ') || '(none)');
  console.log('unused:', unused.join(', ') || '(none)');
}

const files = process.argv.slice(2);
for (const f of files) analyze(f);

import fs from 'node:fs';
import path from 'node:path';

const roots = ['src', 'tests'];
let changed = 0;

const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (!entry.name.endsWith('.js')) continue;
    const before = fs.readFileSync(full, 'utf8');
    const after = before.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    if (before !== after) {
      fs.writeFileSync(full, after, 'utf8');
      changed += 1;
    }
  }
};

for (const root of roots) walk(root);
console.log(`normalized ${changed} file(s)`);

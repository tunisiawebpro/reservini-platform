import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inheritedKeys = new Set(Object.keys(process.env));

for (const file of ['.env.test', '.env.test.local']) {
  const filePath = path.join(backendDir, file);
  let contents;
  try {
    contents = readFileSync(filePath, 'utf8');
  } catch (err) {
    if (file === '.env.test.local' && err.code === 'ENOENT') continue;
    throw err;
  }

  for (const [key, value] of Object.entries(dotenv.parse(contents))) {
    if (!inheritedKeys.has(key)) process.env[key] = value;
  }
}

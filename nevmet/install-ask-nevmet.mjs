import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const archive = fileURLToPath(new URL('./dist/history-data/', import.meta.url));
const script = '<script type="module" src="/ask-nevmet.js"></script>';
for (const file of readdirSync(archive, { recursive: true })) {
  if (!file.endsWith('.html')) continue;
  const path = resolve(archive, file);
  const text = readFileSync(path, 'utf8');
  if (!text.includes(script)) {
    writeFileSync(path, text.replace(/<\/(?:body|html)>/i, ending => script + ending));
  }
}

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = '<script type="module" src="/ask-nevmet.js"></script>';
for (const folder of ['history-data', 'assets']) {
  const root = fileURLToPath(new URL(`./dist/${folder}/`, import.meta.url));
  for (const file of readdirSync(root, { recursive: true })) {
    if (!/\.html?$/i.test(file)) continue;
    const path = resolve(root, file);
    const original = readFileSync(path, 'latin1');
    if (original.includes(script)) continue;
    const text = /<meta\s+[^>]*name=["']viewport["']/i.test(original) ? original
      : original.replace(/<\/head>/i, '<meta name="viewport" content="width=device-width,initial-scale=1"></head>');
    writeFileSync(path, text.replace(/<\/(?:body|html)>/i, ending => script + ending), 'latin1');
  }
}

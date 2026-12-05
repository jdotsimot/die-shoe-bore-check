// Builds the single-file page from the tested engine (src/bore.js) and the template.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const here = new URL('..', import.meta.url).pathname;
const engine = readFileSync(here + 'src/bore.js', 'utf8')
  .split('\n')
  .filter((l) => !/^import\s/.test(l))
  .map((l) => l.replace(/^export\s+/, ''))
  .join('\n');
const tpl = readFileSync(here + 'web/template.html', 'utf8');
if (!tpl.includes('/*ENGINE*/')) throw new Error('template missing engine slot');
const body = tpl.replace('/*ENGINE*/', () => engine);
const page = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n${body.replace('<div class="app">', '</head>\n<body>\n<div class="app">')}\n</body>\n</html>\n`;
// dist/ is the GitHub Pages site.
mkdirSync(here + 'dist', { recursive: true });
writeFileSync(here + 'dist/index.html', page);
console.log('built dist/index.html', page.length, 'bytes');

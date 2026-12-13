import { readFile, writeFile } from 'node:fs/promises';

const output = new URL('./dist/', import.meta.url);
const html = await readFile(new URL('index.html', output), 'utf8');
const script = html.match(/<script\s+type="module"[^>]*src="([^"]+)"[^>]*><\/script>/);
const stylesheet = html.match(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/);
if (!script || !stylesheet) throw new Error('Vite output is missing its script or stylesheet.');

const js = await readFile(new URL(script[1], output), 'utf8');
const css = await readFile(new URL(stylesheet[1], output), 'utf8');
const standalone = html.replace(script[0], () => `<script type="module">${js.replace(/<\/script/gi, '<\\/script')}</script>`)
  .replace(stylesheet[0], () => `<style>${css}</style>`);

const credits=await readFile(new URL('THIRD-PARTY.txt', output),'utf8');
if(credits.includes('-->'))throw new Error('Invalid license comment');
await writeFile(new URL('Frostline.html', output), standalone+'\n<!--\n'+credits+'\n-->\n');

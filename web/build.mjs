// Build webu (druhý vstup buildu vedle esbuild.config.mjs): web/vstup.ts + sdílené jádro src/ → dist-web/{mozek.js, mozek.css, index.html}.
// mozek.css je styles.css beze změny (celý pod .mozek-koren). Do jádra build nic nevkládá ani nepřepisuje: tests/validace-web.sh
// porovnává mozek.js bajtově s nezávislou sestavou téhož vstupu, volby esbuildu tu a tam proto musí zůstat stejné.
// Použití z kořene repa: node web/build.mjs. Odkazy na mozek.css a mozek.js v index.html jsou relativní; nasazení, které stránku
// vydává i na adrese bez koncového lomítka, předá svou veřejnou předponu v MOZEK_WEB_ZAKLAD (repo pluginu žádnou nezná).
import esbuild from 'esbuild';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const koren = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cil = path.join(koren, 'dist-web');
const zaklad = process.env.MOZEK_WEB_ZAKLAD ?? '';
if (zaklad && !/^\/(?:[\w.~-]+\/)*$/.test(zaklad)) {
  console.error(`MOZEK_WEB_ZAKLAD must be an absolute URL path ending with a slash, got: ${zaklad}`);
  process.exit(2);
}

await rm(cil, { recursive: true, force: true });
await mkdir(cil, { recursive: true });
await esbuild.build({
  absWorkingDir: koren,
  entryPoints: ['web/vstup.ts'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  legalComments: 'none',
  charset: 'utf8',
  logLevel: 'warning',
  outfile: 'dist-web/mozek.js',
});
await copyFile(path.join(koren, 'styles.css'), path.join(cil, 'mozek.css'));
const stranka = await readFile(path.join(koren, 'web/index.html'), 'utf8');
if (stranka.split('__ZAKLAD__').length !== 3) {
  console.error('web/index.html: expected exactly two __ZAKLAD__ placeholders (mozek.css, mozek.js)');
  process.exit(1);
}
await writeFile(path.join(cil, 'index.html'), stranka.replaceAll('__ZAKLAD__', zaklad));
console.log(`dist-web: mozek.js, mozek.css, index.html${zaklad ? ` (base ${zaklad})` : ''}`);

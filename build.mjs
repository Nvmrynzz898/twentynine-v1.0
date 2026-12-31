// Makes one self-contained page per version: docs/index.html (the live site) and dist/solo.html.
// Tests set BROKER to a local PeerJS server and OUT to another folder.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

// The deployed server/. Empty: no friends list, and no way round networks that block direct play.
// Tests (BROKER is set) never use the real one.
const SERVER = process.env.BROKER ? '' : 'https://twentynine29.ryansarkar-98.workers.dev';

const out = process.env.OUT ?? 'docs';
for (const d of ['dist', out]) mkdirSync(d, { recursive: true });
const page = readFileSync('web/index.html', 'utf8');
for (const [online, file] of [[false, 'dist/solo.html'], [true, `${out}/index.html`]]) {
  const r = await build({
    entryPoints: ['web/app.ts'], bundle: true, write: false, format: 'esm', target: 'es2022',
    charset: 'utf8', minifySyntax: true, minifyWhitespace: online, alias: { '#net': online ? './web/net.ts' : './web/net-none.ts' },
    define: { ONLINE: String(online), BROKER: process.env.BROKER ?? '{}', RELAY: JSON.stringify(process.env.RELAY ?? (SERVER && `${SERVER}/ice`)),
      HUB: JSON.stringify(process.env.HUB ?? (SERVER && `${SERVER.replace(/^http/, 'ws')}/hub`)),
      POST: JSON.stringify(process.env.POST ?? (SERVER && `${SERVER.replace(/^http/, 'ws')}/post`)), TEST: String(!!process.env.BROKER) },
  });
  const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
  const html = page.replace('/*APP*/', () => `\n${js}`);
  writeFileSync(file, html);
  console.log(`${file}: ${(html.length / 1024).toFixed(0)} KB`);
}
copyFileSync('web/icon.png', `${out}/icon.png`);
writeFileSync(`${out}/.nojekyll`, '');

// Run after any change: node tools/build-assets.mjs
// Lists every file the app needs offline and stamps a version from their contents.
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
    const p = path.posix.join(d, f.name);
    if (f.name.startsWith('.') || ['tools', 'tests', 'node_modules'].includes(p) || /\.(md|txt)$|^package|^(assets|sw)\.js$|LICENSE/.test(p)) continue;
    f.isDirectory() ? walk(p) : files.push(p);
  }
})('');
files.sort();
const h = createHash('sha256');
const swPath = path.join(root, 'sw.js'), stamp = /assets\.js\?v=\w+/, sw = fs.readFileSync(swPath, 'utf8');
for (const f of files) h.update(f).update(fs.readFileSync(path.join(root, f)));
const version = h.update(sw.replace(stamp, '')).digest('hex').slice(0, 10);
fs.writeFileSync(swPath, sw.replace(stamp, `assets.js?v=${version}`));
const assets = ['./', 'assets.js', ...files.filter(f => f !== 'index.html')];
fs.writeFileSync(path.join(root, 'assets.js'), `self.APP = ${JSON.stringify({ version, assets }, null, 1)};\n`);
console.log(assets.length, 'files');

import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(process.env.CINCON_UPSTREAM_DIR || 'upstream');
const read = (p) => fs.readFile(path.join(root, p), 'utf8');
const write = (p, s) => fs.writeFile(path.join(root, p), s, 'utf8');

const addon = await fs.readFile('addon/oyun.ts', 'utf8');
await fs.mkdir(path.join(root, 'src/cincon'), { recursive: true });
await fs.writeFile(path.join(root, 'src/cincon/oyun.ts'), addon, 'utf8');

let main = await read('src/sayfa/ana.ts');
const mainAnchor = "import { Ses } from './ses.ts';";
if (!main.includes(mainAnchor)) throw new Error('ana.ts anchor not found; upstream source changed.');
if (!main.includes("import '../cincon/oyun.ts';")) {
  main = main.replace(mainAnchor, mainAnchor + "\nimport '../cincon/oyun.ts';");
}
await write('src/sayfa/ana.ts', main);

let worker = await read('src/sayfa/sahne_isci.ts');
const workerAnchor = "  /** İmleç, basılı mı (sol düğme). */ aletYer(s, x: number, y: number, basili = false) {";
const workerInsert =
  "  /** Cincon sends hits into Nobody's original Huy response queue. */\n" +
  "  cinconDarbe(s, bolge: 'yanak' | 'kulak' | 'burunucu' | 'cene' | 'alin', yan: 'L' | 'R', kuvvet: number) {\n" +
  "    const olaylar = (s as unknown as { olaylar: unknown[] }).olaylar;\n" +
  "    if (!Array.isArray(olaylar)) throw new Error('Nobody hit queue is unavailable.');\n" +
  "    olaylar.push({ tur: 'saplak', bolge, yan, kuvvet: Math.max(0.1, Math.min(1, kuvvet)) });\n" +
  "    return true;\n" +
  "  },\n";
if (!worker.includes(workerAnchor)) throw new Error('sahne_isci.ts anchor not found; upstream source changed.');
if (!worker.includes('cinconDarbe(s,')) worker = worker.replace(workerAnchor, workerInsert + workerAnchor);
await write('src/sayfa/sahne_isci.ts', worker);

let html = await read('index.html');
html = html.replace('<html lang="en">', '<html lang="tr">');
html = html.replace('<title>Nobody</title>', '<title>Cimbomlu Döv — Cincon</title>');
await write('index.html', html);

console.log('Cincon addon applied to upstream Nobody checkout.');

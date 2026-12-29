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
const kolAnchor = "const KOL: Record<string, (s: Sahne, ...v: never[]) => unknown> = {";
const kolInsert =
  "\n  /** Cincon hit input routes directly into Nobody's original Huy reaction queue. */\n" +
  "  cinconDarbe(s, bolge: 'yanak' | 'kulak' | 'burunucu' | 'cene' | 'alin', yan: 'L' | 'R', kuvvet: number) {\n" +
  "    const olaylar = (s as unknown as { olaylar: unknown[] }).olaylar;\n" +
  "    if (!Array.isArray(olaylar)) throw new Error('Nobody hit queue is unavailable.');\n" +
  "    olaylar.push({ tur: 'saplak', bolge, yan, kuvvet: Math.max(0.1, Math.min(1, kuvvet)) });\n" +
  "    return true;\n" +
  "  },";
if (!worker.includes(kolAnchor)) throw new Error('KOL action registry anchor not found; upstream source changed.');
if (!worker.includes('cinconDarbe(s,')) worker = worker.replace(kolAnchor, kolAnchor + kolInsert);
await write('src/sayfa/sahne_isci.ts', worker);

let html = await read('index.html');
html = html.replace('<html lang="en">', '<html lang="tr">');
html = html.replace('<title>Nobody</title>', '<title>Cimbomlu Döv — Cincon</title>');
await write('index.html', html);

let fabric = await read('src/giysi/kalip.ts');
const fabricId = "ad: 'tisort', tohum: 1967";
const fabricIdNext = "ad: 'gs-26-27-home', tohum: 784991";
if (fabric.includes(fabricId)) fabric = fabric.replace(fabricId, fabricIdNext);
else if (!fabric.includes(fabricIdNext)) throw new Error('Nobody shirt pattern anchor not found; upstream source changed.');
const fabricLine = "  renk: [0.0121, 0.0107, 0.0133], solma: 1.25, kiris: 0.7, benek: 0.08, kircil: 0.6, kat: 1, hav: { sik: 0.8, boy: 0.7, cap: 13, ak: 0.004 }, boncuk: 0.05, igne: [3, 7.8], iplik: [0.0121, 0.0107, 0.0133],";
const fabricLineNext = "  renk: [0.32, 0.006, 0.028], solma: 1.04, kiris: 0.72, benek: 0.045, kircil: 0.22, kat: 0.82, hav: { sik: 0.22, boy: 0.34, cap: 10, ak: 0.002 }, boncuk: 0.025, igne: [3, 7.8], iplik: [0.32, 0.006, 0.028],";
if (fabric.includes(fabricLine)) fabric = fabric.replace(fabricLine, fabricLineNext);
else if (!fabric.includes(fabricLineNext)) throw new Error('Nobody shirt material anchor not found; upstream source changed.');
await write('src/giysi/kalip.ts', fabric);

let jerseyShader = await read('src/giysi/giysi.wgsl');
const shaderAnchor = '@fragment fn fs(v: Ara) -> Cik {';
const oldColor = 'var ort = 0.0; var ipk = 1.0; var rk = gy[2].rgb;';
const newColor = 'var ort = 0.0; var ipk = 1.0; var rk = cinconFormaRenk(v.u);';
if (!jerseyShader.includes('fn cinconFormaRenk')) {
  if (!jerseyShader.includes(shaderAnchor) || !jerseyShader.includes(oldColor)) {
    throw new Error('Nobody garment shader anchors not found; upstream source changed.');
  }
  const design = [
    'fn cinconStar(p: vec2f) -> f32 {',
    '  let a = atan2(p.y, p.x);',
    '  return length(p) - (0.62 + 0.28 * cos(5.0 * a));',
    '}',
    'fn cinconSeg(p: vec2f, a: vec2f, b: vec2f) -> f32 {',
    '  let v = b - a;',
    '  let h = clamp(dot(p - a, v) / max(dot(v, v), 1e-5), 0.0, 1.0);',
    '  return length(p - (a + h * v));',
    '}',
    '/** Galatasaray 2026/27 PUMA home kit: Dark Cherry / Summer Sunset. Pattern stays in garment UV so it follows cloth folds. */',
    'fn cinconFormaRenk(uv: vec4f) -> vec3f {',
    '  let red = vec3f(0.32, 0.006, 0.028);',
    '  let yellow = vec3f(0.96, 0.50, 0.014);',
    '  let white = vec3f(0.82, 0.80, 0.73);',
    '  let gold = vec3f(0.92, 0.46, 0.025);',
    '  if (uv.z > 0.5) { return vec3f(0.075, 0.004, 0.012); }',
    '  let front = uv.x <= f32(NF);',
    '  let t = select((uv.x - f32(NF)) / f32(A - NF), uv.x / f32(NF), front);',
    '  var color = select(red, yellow, t < 0.5);',
    '  // The shoulder/sleeve panels use the opposite club colour, as on the official shirt.',
    '  if (uv.y < 16.0 && (t < 0.12 || t > 0.88)) { color = select(yellow, red, t < 0.5); }',
    '  // Dark cherry crew-neck ribbing.',
    '  if (uv.y < f32(YK) + 0.02) { return red; }',
    '  if (front) {',
    '    // PUMA leaping-cat mark on the yellow chest panel.',
    '    let p = vec2f((t - 0.265) * 96.0, (uv.y - 13.3) * 2.7);',
    '    let cat = min(min(length((p - vec2f(0.0, 0.0)) / vec2f(3.1, 0.78)) - 1.0, length((p - vec2f(2.75, -0.82)) / vec2f(0.9, 0.72)) - 1.0),',
    '      min(min(cinconSeg(p, vec2f(-2.1, -0.1), vec2f(-4.0, -1.7)) - 0.25, cinconSeg(p, vec2f(-0.9, 0.45), vec2f(-2.6, 1.55)) - 0.24),',
    '      min(cinconSeg(p, vec2f(1.2, 0.38), vec2f(3.1, 1.35)) - 0.23, cinconSeg(p, vec2f(0.5, -0.45), vec2f(1.8, -1.55)) - 0.22)));',
    '    if (cat < 0.0) { color = vec3f(0.008, 0.006, 0.006); }',
    '    // Official round Turkish-flag detail at the centre of the chest.',
    '    let flag = vec2f((t - 0.5) * 96.0, (uv.y - 16.8) * 2.8);',
    '    let fd = length(vec2f(flag.x / 1.45, flag.y / 1.0));',
    '    if (fd < 1.20) { color = white; }',
    '    if (fd < 0.96) { color = red; }',
    '    let moonA = length(flag - vec2f(-0.18, 0.0));',
    '    let moonB = length(flag - vec2f(0.16, 0.0));',
    '    if (moonA < 0.48 && moonB > 0.42) { color = white; }',
    '    if (cinconStar((flag - vec2f(0.55, 0.0)) * 1.25) < 0.0) { color = white; }',
    '    // Galatasaray crest: white roundel, cherry ring, yellow/red monogram and five stars.',
    '    let crest = vec2f((t - 0.745) * 96.0 / 4.2, (uv.y - 13.4) * 2.8 / 3.0);',
    '    let cd = length(crest);',
    '    if (cd < 1.08) { color = white; }',
    '    if (cd < 0.88) { color = red; }',
    '    if (cd < 0.64) { color = gold; }',
    '    if (cd < 0.42) { color = red; }',
    '    if (abs(crest.x) < 0.075 && abs(crest.y) < 0.33 && cd < 0.62) { color = gold; }',
    '    for (var i = 0; i < 5; i++) {',
    '      let sp = vec2f((t - 0.745) * 96.0 - (f32(i) - 2.0) * 1.35, (uv.y - 10.65) * 2.8);',
    '      if (cinconStar(sp) < 0.0) { color = gold; }',
    '    }',
    '  }',
    '  // Subtle dark seam at the split-panel join; the knitted surface and simulated folds remain unchanged.',
    '  if (abs(t - 0.5) < 0.0035) { color *= 0.82; }',
    '  return color;',
    '}',
    ''
  ].join('\n');
  jerseyShader = jerseyShader.replace(shaderAnchor, design + shaderAnchor);
  jerseyShader = jerseyShader.replace(oldColor, newColor);
}
await write('src/giysi/giysi.wgsl', jerseyShader);

console.log('Cincon addon and 2026/27 Galatasaray home jersey applied to upstream Nobody checkout.');

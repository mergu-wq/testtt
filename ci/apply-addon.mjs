import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(process.env.CINCON_UPSTREAM_DIR || 'upstream');
const read = (p) => fs.readFile(path.join(root, p), 'utf8');
const write = (p, s) => fs.writeFile(path.join(root, p), s, 'utf8');

const addon = await fs.readFile('addon/oyun.ts', 'utf8');
await fs.mkdir(path.join(root, 'src/cincon'), { recursive: true });
await fs.writeFile(path.join(root, 'src/cincon/oyun.ts'), addon, 'utf8');

let main = await read('src/sayfa/ana.ts');
const startupErrorAnchor = "case 'nefes': ses.nefes(m.v); break; case 'yok': olmadi(m.neden, m.bellek); break;";
const startupErrorReplacement = "case 'nefes': ses.nefes(m.v); break; case 'yok': if (m.not) { document.documentElement.dataset.cinconGpuError = String(m.not); console.error('[CINCON_WEBGPU_STARTUP]', m.neden, m.not); } olmadi(m.neden, m.bellek); break;";
if (main.includes(startupErrorAnchor)) main = main.replace(startupErrorAnchor, startupErrorReplacement);
else if (!main.includes(startupErrorReplacement)) throw new Error('Worker error diagnostic anchor not found; upstream source changed.');
const workerErrorAnchor = "const kazalar: number[] = [], bozuk = (e: ErrorEvent): void => { console.error('işçi', e.message ?? 'açılmadı');";
const workerErrorReplacement = "const kazalar: number[] = [], bozuk = (e: ErrorEvent): void => { document.documentElement.dataset.cinconGpuError = `${e.message ?? 'Worker başlatılamadı'} (${e.filename ?? 'worker'}:${e.lineno ?? 0})`; console.error('[CINCON_WORKER_ERROR]', e.message ?? 'açılmadı', e.filename, e.lineno);";
if (main.includes(workerErrorAnchor)) main = main.replace(workerErrorAnchor, workerErrorReplacement);
else if (!main.includes(workerErrorReplacement)) throw new Error('Worker onerror diagnostic anchor not found; upstream source changed.');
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

let ageModel = await read('src/yas/yas.ts');
const ageBoundsOld = 'export const ANAHTAR = [8, 24, 58, 90] as const, EN_AZ = 8, EN_COK = 90, ADAM_YAS = 58;';
const ageBoundsNew = 'export const ANAHTAR = [8, 24, 58, 90] as const, EN_AZ = 18, EN_COK = 60, ADAM_YAS = 58;';
if (ageModel.includes(ageBoundsOld)) ageModel = ageModel.replace(ageBoundsOld, ageBoundsNew);
else if (!ageModel.includes(ageBoundsNew)) throw new Error('Nobody age-range anchor not found; upstream source changed.');
// Keep the four measured internal age profiles available for background preparation.
// Only the visible/user-selectable slider and YasCanli.git are restricted to 18–60.
const ageClampOld = 'const y = Math.max(EN_AZ, Math.min(EN_COK, yas)), w: Agirlik';
const ageClampNew = 'const y = Math.max(ANAHTAR[0], Math.min(ANAHTAR[3], yas)), w: Agirlik';
if (ageModel.includes(ageClampOld)) ageModel = ageModel.replace(ageClampOld, ageClampNew);
else if (!ageModel.includes(ageClampNew)) throw new Error('Nobody internal age interpolation anchor not found; upstream source changed.');
await write('src/yas/yas.ts', ageModel);

let ageSlider = await read('src/yas/kaydirici.ts');
const ticksOld = 'ANAHTAR.map((y) =>';
const ticksNew = '[EN_AZ, ...ANAHTAR.filter((y) => y > EN_AZ && y < EN_COK), EN_COK].map((y) =>';
if (ageSlider.includes(ticksOld)) ageSlider = ageSlider.replace(ticksOld, ticksNew);
else if (!ageSlider.includes(ticksNew)) throw new Error('Nobody age-slider tick anchor not found; upstream source changed.');
await write('src/yas/kaydirici.ts', ageSlider);

jerseyShader = await read('src/giysi/giysi.wgsl');
const shaderAnchorNext = '@fragment fn fs(v: Ara) -> Cik {';
const designStart = jerseyShader.indexOf('fn cinconStar(');
const designEnd = jerseyShader.indexOf(shaderAnchorNext);
if (designStart < 0 || designEnd <= designStart) throw new Error('Cincon jersey shader insertion point not found.');
const crestDesign = [
  'fn cinconStar(p: vec2f) -> f32 {',
  '  let a = atan2(p.y, p.x);',
  '  return length(p) - (0.62 + 0.28 * cos(5.0 * a));',
  '}',
  'fn cinconSeg(p: vec2f, a: vec2f, b: vec2f) -> f32 {',
  '  let v = b - a;',
  '  let h = clamp(dot(p - a, v) / max(dot(v, v), 1e-5), 0.0, 1.0);',
  '  return length(p - (a + h * v));',
  '}',
  'fn cinconEllipse(p: vec2f, r: vec2f) -> f32 {',
  '  return (length(p / r) - 1.0) * min(r.x, r.y);',
  '}',
  'fn cinconDigit(p: vec2f, digit: u32) -> f32 {',
  '  var mask = 0u;',
  '  switch (digit) {',
  '    case 0u: { mask = 63u; }',
  '    case 1u: { mask = 6u; }',
  '    case 2u: { mask = 91u; }',
  '    case 3u: { mask = 79u; }',
  '    case 4u: { mask = 102u; }',
  '    case 5u: { mask = 109u; }',
  '    case 6u: { mask = 125u; }',
  '    case 7u: { mask = 7u; }',
  '    case 8u: { mask = 127u; }',
  '    case 9u: { mask = 111u; }',
  '    default: { mask = 0u; }',
  '  }',
  '  let a = array<vec2f, 7>(vec2f(-0.38, -0.55), vec2f(0.42, -0.52), vec2f(0.42, 0.02), vec2f(-0.38, 0.55), vec2f(-0.42, 0.02), vec2f(-0.42, -0.52), vec2f(-0.38, 0.0));',
  '  let b = array<vec2f, 7>(vec2f(0.38, -0.55), vec2f(0.42, 0.0), vec2f(0.42, 0.55), vec2f(0.38, 0.55), vec2f(-0.42, 0.55), vec2f(-0.42, 0.0), vec2f(0.38, 0.0));',
  '  var d = 1000.0;',
  '  for (var i = 0u; i < 7u; i++) {',
  '    if ((mask & (1u << i)) != 0u) { d = min(d, cinconSeg(p, a[i], b[i]) - 0.085); }',
  '  }',
  '  return d;',
  '}',
  '/** Official 2026/27 PUMA home-shirt treatment, mapped in cloth coordinates so the badges bend with the simulated knit. */',
  'fn cinconFormaRenk(uv: vec4f) -> vec3f {',
  '  let red = vec3f(0.32, 0.006, 0.028);',
  '  let yellow = vec3f(0.96, 0.50, 0.014);',
  '  let white = vec3f(0.88, 0.86, 0.81);',
  '  let gold = vec3f(0.96, 0.48, 0.018);',
  '  let dark = vec3f(0.025, 0.006, 0.008);',
  '  if (uv.z > 0.5) { return vec3f(0.075, 0.004, 0.012); }',
  '  let front = uv.x <= f32(NF);',
  '  let t = select((uv.x - f32(NF)) / f32(A - NF), uv.x / f32(NF), front);',
  '  // The front and back retain the official split colour blocking; shoulder panels reverse colour.',
  '  var color = select(red, yellow, t < 0.5);',
  '  if (uv.y < 16.0 && (t < 0.12 || t > 0.88)) { color = select(yellow, red, t < 0.5); }',
  '  if (uv.y < f32(YK) + 0.02) { return red; }',
  '  if (front) {',
  '    // PUMA leaping cat: body, head, tail and four extended limbs, printed in dark cherry red.',
  '    let p = vec2f((t - 0.265) * 110.0, (uv.y - 13.35) * 7.0);',
  '    var cat = cinconEllipse(p - vec2f(-0.35, 0.05), vec2f(2.5, 0.58));',
  '    cat = min(cat, cinconEllipse(p - vec2f(2.25, -0.35), vec2f(0.62, 0.52)));',
  '    cat = min(cat, cinconSeg(p, vec2f(-1.6, -0.05), vec2f(-3.8, -1.65)) - 0.24);',
  '    cat = min(cat, cinconSeg(p, vec2f(-0.7, -0.28), vec2f(0.15, -1.85)) - 0.23);',
  '    cat = min(cat, cinconSeg(p, vec2f(0.55, -0.22), vec2f(2.3, -1.45)) - 0.22);',
  '    cat = min(cat, cinconSeg(p, vec2f(1.3, 0.24), vec2f(3.1, 1.55)) - 0.23);',
  '    cat = min(cat, cinconSeg(p, vec2f(-1.55, 0.22), vec2f(-2.85, 1.55)) - 0.23);',
  '    if (cat < 0.0) { color = vec3f(0.62, 0.004, 0.025); }',
  '    // Turkish flag badge, centred on the vertical split: white rim, red disc, crescent and five-point star.',
  '    let flag = vec2f((t - 0.5) * 110.0, (uv.y - 16.1) * 7.0);',
  '    let flagR = length(flag);',
  '    if (flagR < 4.05) { color = white; }',
  '    if (flagR < 3.55) { color = red; }',
  '    if (length(flag - vec2f(-0.62, 0.0)) < 1.72 && length(flag - vec2f(0.02, 0.0)) > 1.42) { color = white; }',
  '    if (cinconStar((flag - vec2f(1.24, 0.0)) / 0.82) < 0.0) { color = white; }',
  '    // Galatasaray crest: vertically oval white embroidered patch, double border, split GS field and the 1905 founding year.',
  '    let crest = vec2f((t - 0.745) * 110.0, (uv.y - 13.55) * 7.0);',
  '    let outer = cinconEllipse(crest, vec2f(6.15, 8.15));',
  '    if (outer < 0.58) { color = dark; }',
  '    if (outer < 0.32) { color = gold; }',
  '    if (outer < -0.04) { color = white; }',
  '    let inner = cinconEllipse(crest, vec2f(4.95, 6.75));',
  '    if (inner < -0.08) { color = select(red, yellow, crest.x < 0.0); }',
  '    // Interlocking, high-contrast G and S monogram rather than empty decorative circles.',
  '    if (inner < -0.32) {',
  '      let gp = crest - vec2f(-1.05, 0.0);',
  '      let ga = atan2(gp.y, gp.x);',
  '      var gd = abs(length(gp) - 2.05) - 0.42;',
  '      if (gp.x > 0.0 && abs(ga) < 0.72) { gd = 100.0; }',
  '      gd = min(gd, cinconSeg(gp, vec2f(-0.10, 0.34), vec2f(1.27, 0.34)) - 0.38);',
  '      gd = min(gd, cinconSeg(gp, vec2f(1.08, 0.30), vec2f(1.08, 1.24)) - 0.34);',
  '      let sp = crest - vec2f(0.92, 0.0);',
  '      var sd = cinconSeg(sp, vec2f(-0.95, -2.1), vec2f(0.55, -2.1)) - 0.39;',
  '      sd = min(sd, cinconSeg(sp, vec2f(0.55, -2.1), vec2f(0.90, -1.2)) - 0.39);',
  '      sd = min(sd, cinconSeg(sp, vec2f(0.90, -1.2), vec2f(-0.65, 0.0)) - 0.39);',
  '      sd = min(sd, cinconSeg(sp, vec2f(-0.65, 0.0), vec2f(-0.90, 1.15)) - 0.39);',
  '      sd = min(sd, cinconSeg(sp, vec2f(-0.90, 1.15), vec2f(0.72, 2.1)) - 0.39);',
  '      sd = min(sd, cinconSeg(sp, vec2f(0.72, 2.1), vec2f(0.95, 1.55)) - 0.39);',
  '      if (gd < 0.0) { color = red; }',
  '      if (sd < 0.0) { color = gold; }',
  '    }',
  '    // Four clear 7-segment digits: 1905, at the lower edge of the crest.',
  '    let digits = array<u32, 4>(1u, 9u, 0u, 5u);',
  '    for (var i = 0u; i < 4u; i++) {',
  '      let dp = vec2f(crest.x - (f32(i) - 1.5) * 1.02, crest.y - 5.55);',
  '      if (cinconDigit(dp, digits[i]) < 0.0) { color = dark; }',
  '    }',
  '    // Five gold stars in a single row, matching the 2026/27 shirt layout.',
  '    for (var i = 0; i < 5; i++) {',
  '      let star = vec2f((t - 0.745) * 110.0 - (f32(i) - 2.0) * 2.25, (uv.y - 11.25) * 7.0);',
  '      if (cinconStar(star / 1.12) < 0.0) { color = gold; }',
  '    }',
  '  }',
  '  if (abs(t - 0.5) < 0.0035) { color *= 0.82; }',
  '  return color;',
  '}',
  ''
].join('\n');
jerseyShader = jerseyShader.slice(0, designStart) + crestDesign + jerseyShader.slice(designEnd);
const oldRk = 'var ort = 0.0; var ipk = 1.0; var rk = gy[2].rgb;';
const simpleRk = 'var ort = 0.0; var ipk = 1.0; var rk = cinconFormaRenk(v.u);';
const newRk = String.raw`var ort = 0.0; var ipk = 1.0; var rk = cinconFormaRenk(v.u); let formaFront = v.u.x <= f32(NF); let formaUv = vec2f(clamp(v.u.x / f32(NF), 0.0, 1.0), clamp(v.u.y / f32(R - 1u), 0.0, 1.0)); let formaDx = dpdx(formaUv); let formaDy = dpdy(formaUv); let formaDecal = textureSampleGrad(gsFormaTex, gsFormaSampler, formaUv, formaDx, formaDy); if (formaFront && v.u.z < 0.5) { rk = mix(rk, formaDecal.rgb, formaDecal.a); }`;
if (jerseyShader.includes(oldRk)) jerseyShader = jerseyShader.replace(oldRk, newRk);
else if (jerseyShader.includes(simpleRk)) jerseyShader = jerseyShader.replace(simpleRk, newRk);
else if (!jerseyShader.includes(newRk)) throw new Error('Nobody shirt colour binding anchor not found; upstream source changed.');
await write('src/giysi/giysi.wgsl', jerseyShader);

const jerseyModule = "import type { Gpu } from '../ortak/gpu.ts';\n\nconst WIDTH = 2048;\nconst HEIGHT = 1050;\nconst CREST_URL = 'https://upload.wikimedia.org/wikipedia/commons/5/5f/Galatasaray_S.K._Logo_2026.svg';\nconst PUMA_URL = 'https://upload.wikimedia.org/wikipedia/commons/c/c0/Leaping_puma_icon_-_black.svg';\n\nasync function loadSvg(url: string): Promise<ImageBitmap | null> {\n  try {\n    const controller = new AbortController();\n    const stop = setTimeout(() => controller.abort(), 1800);\n    try {\n      const response = await fetch(url, { mode: 'cors', cache: 'force-cache', signal: controller.signal });\n      if (!response.ok) return null;\n      const source = await response.text();\n      const bitmap = await createImageBitmap(new Blob([source], { type: 'image/svg+xml' }));\n      return bitmap;\n    } finally {\n      clearTimeout(stop);\n    }\n  } catch {\n    return null;\n  }\n}\n\nfunction star(ctx: OffscreenCanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number): void {\n  ctx.beginPath();\n  for (let i = 0; i < 10; i++) {\n    const a = -Math.PI / 2 + i * Math.PI / 5;\n    const r = i % 2 === 0 ? 1 : 0.43;\n    const x = cx + Math.cos(a) * rx * r;\n    const y = cy + Math.sin(a) * ry * r;\n    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);\n  }\n  ctx.closePath();\n  ctx.fill();\n}\n\nfunction drawFallbackCrest(ctx: OffscreenCanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {\n  ctx.save();\n  ctx.translate(x, y);\n  ctx.scale(w / 180, h / 230);\n  ctx.shadowColor = 'rgba(20,0,4,.24)';\n  ctx.shadowBlur = 3;\n  ctx.fillStyle = '#fff';\n  ctx.strokeStyle = '#252020';\n  ctx.lineWidth = 2;\n  ctx.beginPath();\n  ctx.ellipse(90, 115, 82, 108, 0, 0, Math.PI * 2);\n  ctx.fill();\n  ctx.stroke();\n  ctx.shadowBlur = 0;\n  // The interlocked Galatasaray G and S, drawn as two continuous heraldic bands.\n  ctx.strokeStyle = '#A51C39';\n  ctx.lineWidth = 21;\n  ctx.lineCap = 'butt';\n  ctx.lineJoin = 'round';\n  ctx.beginPath();\n  ctx.moveTo(132, 101);\n  ctx.bezierCurveTo(119, 66, 73, 52, 48, 82);\n  ctx.bezierCurveTo(22, 113, 31, 169, 75, 183);\n  ctx.bezierCurveTo(102, 192, 131, 178, 143, 154);\n  ctx.lineTo(143, 130);\n  ctx.lineTo(112, 130);\n  ctx.stroke();\n  ctx.strokeStyle = '#F4B000';\n  ctx.lineWidth = 20;\n  ctx.beginPath();\n  ctx.moveTo(123, 68);\n  ctx.bezierCurveTo(103, 51, 62, 54, 59, 79);\n  ctx.bezierCurveTo(56, 99, 93, 108, 115, 125);\n  ctx.bezierCurveTo(144, 148, 117, 174, 83, 167);\n  ctx.bezierCurveTo(72, 165, 62, 159, 54, 151);\n  ctx.stroke();\n  ctx.fillStyle = '#171313';\n  ctx.font = 'bold 22px Arial, sans-serif';\n  ctx.textAlign = 'center';\n  ctx.textBaseline = 'middle';\n  ctx.fillText('1905', 90, 133);\n  ctx.restore();\n}\n\nfunction drawPumaFallback(ctx: OffscreenCanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {\n  ctx.save();\n  ctx.translate(x, y);\n  ctx.scale(w / 340, h / 190);\n  ctx.fillStyle = '#C8102E';\n  ctx.beginPath();\n  ctx.moveTo(8, 116);\n  ctx.bezierCurveTo(31, 86, 61, 66, 111, 65);\n  ctx.bezierCurveTo(150, 65, 182, 80, 213, 75);\n  ctx.bezierCurveTo(244, 70, 261, 43, 278, 16);\n  ctx.bezierCurveTo(282, 41, 268, 62, 258, 76);\n  ctx.bezierCurveTo(283, 91, 307, 91, 332, 82);\n  ctx.bezierCurveTo(319, 110, 291, 120, 261, 108);\n  ctx.lineTo(242, 150);\n  ctx.lineTo(219, 150);\n  ctx.lineTo(223, 107);\n  ctx.bezierCurveTo(205, 103, 185, 99, 164, 97);\n  ctx.lineTo(137, 154);\n  ctx.lineTo(115, 154);\n  ctx.lineTo(126, 98);\n  ctx.bezierCurveTo(103, 97, 80, 90, 56, 84);\n  ctx.lineTo(30, 125);\n  ctx.lineTo(10, 122);\n  ctx.closePath();\n  ctx.fill();\n  ctx.restore();\n}\n\nfunction drawFlag(ctx: OffscreenCanvasRenderingContext2D, cx: number, cy: number, sx: number, sy: number): void {\n  const rx = 2.05 * sx, ry = 1.45 * sy;\n  ctx.save();\n  ctx.shadowColor = 'rgba(0,0,0,.22)';\n  ctx.shadowBlur = 2;\n  ctx.fillStyle = '#F7F3EB';\n  ctx.beginPath(); ctx.ellipse(cx, cy, rx * 1.12, ry * 1.12, 0, 0, Math.PI * 2); ctx.fill();\n  ctx.shadowBlur = 0;\n  ctx.fillStyle = '#D20B36';\n  ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();\n  ctx.translate(cx, cy);\n  ctx.scale(sx, sy);\n  ctx.fillStyle = '#fff';\n  // Crescent cut as a clean crescent silhouette, not two overlapping circles with a visible seam.\n  ctx.beginPath();\n  ctx.arc(-0.28, 0, 0.86, -1.28, 1.28);\n  ctx.arc(0.19, 0, 0.73, 1.1, -1.1, true);\n  ctx.closePath();\n  ctx.fill();\n  star(ctx, 0.88, 0, 0.39, 0.39);\n  ctx.restore();\n}\n\nfunction drawHemBadge(ctx: OffscreenCanvasRenderingContext2D, cx: number, cy: number, sx: number, sy: number): void {\n  const rx = 0.82 * sx, ry = 0.82 * sy;\n  ctx.save();\n  ctx.fillStyle = '#171717';\n  ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();\n  ctx.fillStyle = '#B7A06C';\n  ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.77, ry * 0.77, 0, 0, Math.PI * 2); ctx.strokeStyle = '#B7A06C'; ctx.lineWidth = 1.3; ctx.stroke();\n  ctx.font = 'bold 7px Arial, sans-serif';\n  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';\n  ctx.fillText('GS', cx, cy - 1);\n  ctx.font = '4px Arial, sans-serif';\n  ctx.fillText('1905', cx, cy + 5);\n  ctx.restore();\n}\n\n/** A high-resolution decal atlas. The UV units are the exact shirt-pattern units used by giysi.wgsl. */\nexport async function cinconFormaKur(g: Gpu): Promise<Record<string, GPUTexture | GPUSampler>> {\n  const canvas = new OffscreenCanvas(WIDTH, HEIGHT);\n  canvas.width = WIDTH;\n  canvas.height = HEIGHT;\n  const ctx = canvas.getContext('2d', { alpha: true });\n  if (!ctx) throw new Error('Forma baskı atlası için 2D canvas açılamadı.');\n  ctx.clearRect(0, 0, WIDTH, HEIGHT);\n  ctx.imageSmoothingEnabled = true;\n  ctx.imageSmoothingQuality = 'high';\n  const sx = WIDTH / 96;\n  const sy = HEIGHT / 37;\n  const px = (x: number): number => x * sx;\n  const py = (y: number): number => y * sy;\n\n  // Official 2026 Galatasaray crest (no stars): the five shirt stars are separately arranged in a horizontal row.\n  const [crest, puma] = await Promise.all([loadSvg(CREST_URL), loadSvg(PUMA_URL)]);\n  const crestX = 25.6, crestY = 14.9, crestW = 7.0, crestH = 6.9;\n  if (crest) {\n    ctx.save();\n    ctx.shadowColor = 'rgba(12,0,0,.24)';\n    ctx.shadowBlur = 2.8;\n    ctx.drawImage(crest, px(crestX - crestW / 2), py(crestY - crestH / 2), px(crestW), py(crestH));\n    ctx.restore();\n    crest.close();\n  } else {\n    drawFallbackCrest(ctx, px(crestX - crestW / 2), py(crestY - crestH / 2), px(crestW), py(crestH));\n  }\n\n  // Five stars: flat row above the crest, exactly as on the 26/27 PUMA home shirt.\n  ctx.fillStyle = '#F8B51B';\n  ctx.shadowColor = 'rgba(72,35,0,.25)';\n  ctx.shadowBlur = 1.2;\n  for (let i = 0; i < 5; i++) {\n    star(ctx, px(crestX + (i - 2) * 1.42), py(10.55), px(0.46), py(0.42));\n  }\n  ctx.shadowBlur = 0;\n\n  // PUMA leaping-cat mark in the yellow half (character's right chest).\n  const pumaX = 72.2, pumaY = 14.5, pumaW = 10.4, pumaH = 4.45;\n  if (puma) {\n    const temp = new OffscreenCanvas(560, 322);\n    temp.width = 560; temp.height = 322;\n    const tc = temp.getContext('2d');\n    if (tc) {\n      tc.drawImage(puma, 0, 0, temp.width, temp.height);\n      tc.globalCompositeOperation = 'source-in';\n      tc.fillStyle = '#C8102E';\n      tc.fillRect(0, 0, temp.width, temp.height);\n      ctx.drawImage(temp, px(pumaX - pumaW / 2), py(pumaY - pumaH / 2), px(pumaW), py(pumaH));\n    } else {\n      drawPumaFallback(ctx, px(pumaX - pumaW / 2), py(pumaY - pumaH / 2), px(pumaW), py(pumaH));\n    }\n    puma.close();\n  } else {\n    drawPumaFallback(ctx, px(pumaX - pumaW / 2), py(pumaY - pumaH / 2), px(pumaW), py(pumaH));\n  }\n\n  // Circular Turkish flag on the centre split.\n  drawFlag(ctx, px(48), py(14.7), sx, sy);\n\n  // Small authenticity/technology tab near the lower front hem, like the tiny dark mark on the product photo.\n  drawHemBadge(ctx, px(83.5), py(34.5), sx, sy);\n\n  const texture = g.d.createTexture({\n    label: 'Galatasaray 26/27 jersey decal atlas',\n    size: [WIDTH, HEIGHT],\n    format: 'rgba8unorm-srgb',\n    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST\n  });\n  const pixels = ctx.getImageData(0, 0, WIDTH, HEIGHT).data;\n  g.d.queue.writeTexture(\n    { texture },\n    pixels,\n    { offset: 0, bytesPerRow: WIDTH * 4, rowsPerImage: HEIGHT },\n    [WIDTH, HEIGHT]\n  );\n  const sampler = g.d.createSampler({\n    addressModeU: 'clamp-to-edge',\n    addressModeV: 'clamp-to-edge',\n    magFilter: 'linear',\n    minFilter: 'linear',\n    mipmapFilter: 'linear'\n  });\n  return { gsFormaTex: texture, gsFormaSampler: sampler };\n}\n";
await write('src/giysi/cincon-forma.ts', jerseyModule);

let garment = await read('src/giysi/ek.ts');
const garmentImportAnchor = "import type { Gpu } from '../ortak/gpu.ts';";
const garmentImport = "import { cinconFormaKur } from './cincon-forma.ts';";
if (garment.includes(garmentImportAnchor) && !garment.includes(garmentImport)) {
  garment = garment.replace(garmentImportAnchor, garmentImportAnchor + "\n" + garmentImport);
} else if (!garment.includes(garmentImport)) {
  throw new Error('Garment GPU import anchor not found; upstream source changed.');
}
const garmentBufferAnchor = 'b.inceO = b.ince;';
if (garment.includes(garmentBufferAnchor) && !garment.includes('await cinconFormaKur(g)')) {
  garment = garment.replace(garmentBufferAnchor, garmentBufferAnchor + '\n  Object.assign(b, await cinconFormaKur(g));');
} else if (!garment.includes('await cinconFormaKur(g)')) {
  throw new Error('Garment resource-buffer anchor not found; upstream source changed.');
}
await write('src/giysi/ek.ts', garment);

const shaderInsert = '@bag var gsFormaTex: texture_2d<f32>;\n@bag var gsFormaSampler: sampler;\n';
const decalDesign = "fn cinconFormaRenk(uv: vec4f) -> vec3f {\n  let red = vec3f(0.15, 0.0015, 0.012);\n  let yellow = vec3f(0.92, 0.35, 0.001);\n  if (uv.z > 0.5) {\n    if (uv.z > 1.5) { return vec3f(0.075, 0.003, 0.012); }\n    if (uv.y < 0.85) { return yellow * 0.78; }\n    return red * 0.90;\n  }\n  let front = uv.x <= f32(NF);\n  let t = select((uv.x - f32(NF)) / f32(A - NF), uv.x / f32(NF), front);\n  var color = red;\n  if (front) {\n    // Character-left red = viewer-right; character-right yellow = viewer-left.\n    color = select(yellow, red, t < 0.5);\n    if (uv.y < 16.0 && t < 0.145) { color = yellow; }\n    if (uv.y < 16.0 && t > 0.855) { color = red; }\n  } else {\n    color = select(yellow, red, t > 0.5);\n    if (uv.y < 16.0 && t < 0.145) { color = red; }\n    if (uv.y < 16.0 && t > 0.855) { color = yellow; }\n  }\n  let centre = abs(t - 0.5);\n  if (centre < 0.0032) { color *= 0.74; }\n  if (abs(t - 0.125) < 0.0016 || abs(t - 0.875) < 0.0016) { color *= 0.92; }\n  if (uv.y > 34.5 && uv.y < 34.72) { color *= 0.83; }\n  if (uv.y > 15.35 && uv.y < 15.48 && (t < 0.16 || t > 0.84)) { color *= 0.82; }\n  return color;\n}";
let decalShader = await read('src/giysi/giysi.wgsl');
const orguAnchor = '@bag var orguA: texture_2d_array<f32>;';
if (!decalShader.includes('var gsFormaTex: texture_2d<f32>')) {
  if (!decalShader.includes(orguAnchor)) throw new Error('Garment texture binding anchor not found; upstream source changed.');
  decalShader = decalShader.replace(orguAnchor, shaderInsert + orguAnchor);
}
const fragmentAnchor = '@fragment fn fs(v: Ara) -> Cik {';
let fragmentStart = decalShader.indexOf('fn cinconStar(');
let fragmentEnd = decalShader.indexOf(fragmentAnchor);
if (fragmentStart >= 0 && fragmentEnd > fragmentStart) {
  decalShader = decalShader.slice(0, fragmentStart) + decalDesign + '\n' + decalShader.slice(fragmentEnd);
} else if (!decalShader.includes('fn cinconFormaRenk')) {
  decalShader = decalShader.replace(fragmentAnchor, decalDesign + '\n' + fragmentAnchor);
}
if (decalShader.includes(oldRk)) decalShader = decalShader.replace(oldRk, newRk);
else if (!decalShader.includes('textureSampleGrad(gsFormaTex')) throw new Error('Garment colour binding anchor not found; upstream source changed.');
await write('src/giysi/giysi.wgsl', decalShader);


console.log('Cincon addon: detailed Galatasaray 2026/27 crest and 18–60 age slider applied.');

import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const root = path.resolve(process.env.CINCON_UPSTREAM_DIR || 'upstream');
const read = (p) => fs.readFile(path.join(root, p), 'utf8');
const write = (p, s) => fs.writeFile(path.join(root, p), s, 'utf8');

const addon = await fs.readFile('addon/oyun.ts', 'utf8');
await fs.mkdir(path.join(root, 'src/cincon'), { recursive: true });
await fs.writeFile(path.join(root, 'src/cincon/oyun.ts'), addon, 'utf8');

// Stage the Creative Commons arms asset into this deployment so the browser
// loads it from the same origin (no runtime GitHub/CORS dependency).
const armsPublic = path.join(root, 'public', 'cincon-arms');
await fs.mkdir(path.join(armsPublic, 'textures'), { recursive: true });
const armsLicense = await fs.readFile('licenses/FPS-Arms-3D-MIT.txt');
await fs.writeFile(path.join(armsPublic, 'LICENSE.txt'), armsLicense);
const armsAttribution = await fs.readFile('licenses/FPS-Arms-CC-BY-4.0-ATTRIBUTION.txt');
await fs.writeFile(path.join(armsPublic, 'ATTRIBUTION.txt'), armsAttribution);
const armsSourceCommit = 'c80a452e680c5a27c9e936176eb17e446869529a';
const armsSource = 'https://raw.githubusercontent.com/Ayush-Mohanty/FPS-Arms-3D/' + armsSourceCommit + '/Models/fps_ak-74m_animations/';
const armsFiles = [
  ['scene.gltf', 'scene.gltf', 1207155, '581ad1b3102a186da511ffa2d6fe92ab72ebd669'],
  ['scene.bin', 'scene.bin', 7651736, '73c4f3b5a53f7fa1eac2175a2e88d1488255e39a'],
  ['textures/arms_baseColor.png', 'textures/arms_baseColor.png', 26292389, 'f011d102f1d673b1c65c7d72cb85297212050d05'],
  ['textures/arms_metallicRoughness.png', 'textures/arms_metallicRoughness.png', 8241968, 'e3d405a2d3af6c2af4e475c400fb669f36be8166'],
  ['textures/arms_normal.png', 'textures/arms_normal.png', 25669340, 'ab0d04619c5ee1043244368dd0fdfacb2c81c590']
];
for (const [sourcePath, targetPath, expectedBytes, expectedGitBlob] of armsFiles) {
  const response = await fetch(armsSource + sourcePath, { redirect: 'follow' });
  if (!response.ok) throw new Error('Could not stage pinned FPS arms asset ' + sourcePath + ': HTTP ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length !== expectedBytes) throw new Error('FPS arms size mismatch for ' + sourcePath + ': expected ' + expectedBytes + ', got ' + bytes.length);
  const gitBlob = createHash('sha1')
    .update(Buffer.concat([Buffer.from('blob ' + bytes.length + '\0'), bytes]))
    .digest('hex');
  if (gitBlob !== expectedGitBlob) throw new Error('FPS arms Git blob SHA mismatch for ' + sourcePath + ': ' + gitBlob);
  await fs.writeFile(path.join(armsPublic, targetPath), bytes);
  console.log('Staged pinned FPS arms asset: ' + targetPath + ' (' + bytes.length + ' bytes, SHA verified)');
}

for (const asset of ['eller.ts', 'mocap.ts']) {
  const contents = await fs.readFile(path.join('addon', asset), 'utf8');
  await fs.writeFile(path.join(root, 'src/cincon', asset), contents, 'utf8');
}

// Stage the v2 runtime module for typechecking, but do not import it into the live game
// until its dedicated human GLB passes the asset gate and visual review.
const viewmodelRuntimeDir = path.join(root, 'src/cincon/viewmodel');
await fs.mkdir(viewmodelRuntimeDir, { recursive: true });
const viewmodelRuntime = await fs.readFile(path.join('addon/viewmodel', 'rig.ts'), 'utf8');
await fs.writeFile(path.join(viewmodelRuntimeDir, 'rig.ts'), viewmodelRuntime, 'utf8');
const proceduralRuntime = await fs.readFile(path.join('addon/viewmodel', 'procedural.ts'), 'utf8');
await fs.writeFile(path.join(viewmodelRuntimeDir, 'procedural.ts'), proceduralRuntime, 'utf8');

// Bundle the pinned, MIT-licensed human GLB at build time. The game itself loads
// the file from this site's own origin, not from a third-party CDN.
const viewmodelAssetSource = path.join('addon/viewmodel/assets', 'model.glb');
const viewmodelAssetTarget = path.join(root, 'public/cincon-viewmodel/model.glb');
await fs.mkdir(path.dirname(viewmodelAssetTarget), { recursive: true });
try {
  await fs.access(viewmodelAssetSource);
  await fs.copyFile(viewmodelAssetSource, viewmodelAssetTarget);
  console.log('Staged local Cincon first-person viewmodel v2.');
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
  const manifestPath = path.join('addon/viewmodel/assets', 'model-source.json');
  const source = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const viewmodelUrl = 'https://raw.githubusercontent.com/' + source.repository + '/' + source.commit + '/' + source.path;
  const response = await fetch(viewmodelUrl, { redirect: 'follow' });
  if (!response.ok) throw new Error('Could not download the pinned Cincon viewmodel: HTTP ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length !== source.bytes) throw new Error('Viewmodel byte-size mismatch: expected ' + source.bytes + ', got ' + bytes.length);
  const gitBlob = createHash('sha1')
    .update(Buffer.concat([Buffer.from('blob ' + bytes.length + '\0'), bytes]))
    .digest('hex');
  if (gitBlob !== source.git_blob_sha) throw new Error('Pinned viewmodel Git blob SHA mismatch: ' + gitBlob);
  if (bytes.length > 15 * 1024 * 1024) throw new Error('Viewmodel exceeds the 15 MiB browser asset budget.');
  if (bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) {
    throw new Error('Pinned viewmodel is not a valid GLB 2.0 file.');
  }
  await fs.writeFile(viewmodelAssetTarget, bytes);
  console.log('Staged pinned Rocketbox-based viewmodel v2 (' + bytes.length + ' bytes).');
}

// Three.js is used only by the transparent first-person arms overlay.
// Regenerate the upstream lockfile so both GitHub Actions and Vercel can use npm ci.
const packageJson = JSON.parse(await read('package.json'));
packageJson.dependencies ||= {};
packageJson.dependencies.three = '0.180.0';
packageJson.devDependencies ||= {};
packageJson.devDependencies['@types/three'] = '0.180.0';
await write('package.json', JSON.stringify(packageJson, null, 2) + '\n');
const lockUpdate = spawnSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: root, stdio: 'inherit', shell: false });
if (lockUpdate.error) throw lockUpdate.error;
if (lockUpdate.status !== 0) throw new Error('Could not update the Nobody lockfile with Three.js.');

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
const kolInsert = [
  "",
  "  /** Cincon hit input routes directly into Nobody's original Huy reaction queue. */",
  "  cinconDarbe(s, bolge: 'yanak' | 'kulak' | 'burunucu' | 'cene' | 'alin', yan: 'L' | 'R', kuvvet: number) {",
  "    const olaylar = (s as unknown as { olaylar: unknown[] }).olaylar;",
  "    if (!Array.isArray(olaylar)) throw new Error('Nobody hit queue is unavailable.');",
  "    olaylar.push({ tur: 'saplak', bolge, yan, kuvvet: Math.max(0.1, Math.min(1, kuvvet)) });",
  "    return true;",
  "  },",
  "  /** Read the actual Huy output and saplak event log for integration diagnostics. */",
  "  cinconTepki(s) {",
  "    const q = s.hal?.c?.huy;",
  "    const dav = s as unknown as { davranis?: { c?: { huy?: { tutanak?: { t: number; ad: string }[] } } } };",
  "    const huy = dav.davranis?.c?.huy;",
  "    const tutanak = huy?.tutanak ?? [];",
  "    return { stress: q?.S ?? 0, head: s.hal?.bas ?? null, jaw: q?.cene ?? 0, blink: q?.kapak ?? [], muscles: Array.from(q?.kas ?? []), reactionCount: tutanak.length, lastReaction: tutanak[tutanak.length - 1] ?? null };",
  "  },"
].join('\n');
if (!worker.includes(kolAnchor)) throw new Error('KOL action registry anchor not found; upstream source changed.');
if (!worker.includes('cinconDarbe(s,')) worker = worker.replace(kolAnchor, kolAnchor + kolInsert);

const earlyWaitProbeFn = [
  "const cinconWaitProbe = (name: string, task: Promise<unknown>): void => {",
  "  const start = performance.now();",
  "  performance.mark('cincon:wait:' + name + ':start');",
  "  void task.then(() => {",
  "    performance.mark('cincon:wait:' + name + ':ready');",
  "    console.info('[CINCON_WAIT_STAGE]', name, Math.round(performance.now() - start));",
  "  }, (error) => {",
  "    performance.mark('cincon:wait:' + name + ':failed');",
  "    console.error('[CINCON_WAIT_STAGE_FAILED]', name, String(error));",
  "  });",
  "};",
  "performance.mark('cincon:wait:probe-installed');"
].join('\n') + '\n';
const faceAssetsAnchor = "const [G] = await Promise.all([giysiP, haritaP]);";
const faceAssetsProbe = earlyWaitProbeFn + "cinconWaitProbe('clothing', giysiP);\ncinconWaitProbe('face-maps', haritaP);\ncinconWaitProbe('clothing-and-maps', Promise.all([giysiP, haritaP]));\n" + faceAssetsAnchor;
if (!worker.includes(faceAssetsAnchor)) throw new Error('Face asset wait anchor not found; upstream source changed.');
if (!worker.includes("cinconWaitProbe('clothing'")) worker = worker.replace(faceAssetsAnchor, faceAssetsProbe);
const facePartsAnchor = "const [kil, deri, gozEk, agac] = await Promise.all([kilTakP, deriP, gozEkP, agacP]);";
const facePartsProbe = "cinconWaitProbe('hair', kilTakP);\ncinconWaitProbe('skin', deriP);\ncinconWaitProbe('eyes', gozEkP);\ncinconWaitProbe('tree', agacP);\ncinconWaitProbe('face-parts', Promise.all([kilTakP, deriP, gozEkP, agacP]));\n" + facePartsAnchor;
if (!worker.includes(facePartsAnchor)) throw new Error('Face geometry wait anchor not found; upstream source changed.');
if (!worker.includes("cinconWaitProbe('face-parts'")) worker = worker.replace(facePartsAnchor, facePartsProbe);
const renderResourcesAnchor = "const ag = await c.kaynakla(G.kafa, ADAM);";
const renderResourcesProbe = "const cinconResourcesP = c.kaynakla(G.kafa, ADAM); cinconWaitProbe('render-resources', cinconResourcesP); const ag = await cinconResourcesP;";
if (!worker.includes(renderResourcesAnchor)) throw new Error('Render resource wait anchor not found; upstream source changed.');
if (!worker.includes("cinconWaitProbe('render-resources'")) worker = worker.replace(renderResourcesAnchor, renderResourcesProbe);
const startupProbeAnchor = "const gozle = <T>(p: Promise<T>): Promise<T> => Promise.race([p, gozHatP.then(() => p)]);";
const startupProbe = [
  "const cinconStartupProbe = (name: string, task: Promise<unknown>): void => {",
  "  const start = performance.now();",
  "  performance.mark('cincon:startup:' + name + ':start');",
  "  void task.then(() => {",
  "    performance.mark('cincon:startup:' + name + ':ready');",
  "    console.info('[CINCON_STARTUP_STAGE]', name, Math.round(performance.now() - start));",
  "  }, (error) => {",
  "    performance.mark('cincon:startup:' + name + ':failed');",
  "    console.error('[CINCON_STARTUP_STAGE_FAILED]', name, String(error));",
  "  });",
  "};",
  "cinconStartupProbe('initial-head', kafaP);",
  "cinconStartupProbe('initial-pipelines', ilkP);",
  "cinconStartupProbe('clothing', giysiP);",
  "cinconStartupProbe('face-maps', haritaP);",
  "cinconStartupProbe('hair', kilTakP);",
  "cinconStartupProbe('skin', deriP);",
  "cinconStartupProbe('eyes', gozEkP);",
  "cinconStartupProbe('tree', agacP);",
  "cinconStartupProbe('face-parts', Promise.all([kilTakP, deriP, gozEkP, agacP]));",
  "cinconStartupProbe('skin-pipelines', hazirMi);",
  "cinconStartupProbe('mouth', agizTak);",
  "cinconStartupProbe('soft-tissue', alanlar);",
  "cinconStartupProbe('age-hair', kilYas);",
  "cinconStartupProbe('age', yasP);",
  "cinconStartupProbe('tools', aletP);",
  "cinconStartupProbe('eyelid-mesh', yamaP);",
  "cinconStartupProbe('eye-pipelines', gozHatP);",
  "cinconStartupProbe('all-startup', hepsi);"
].join('\n') + '\n';
if (!worker.includes(startupProbeAnchor)) throw new Error('Startup probe anchor not found; upstream source changed.');
if (!worker.includes("cinconStartupProbe('all-startup'")) worker = worker.replace(startupProbeAnchor, startupProbe + startupProbeAnchor);
await write('src/sayfa/sahne_isci.ts', worker);

let giysiSource = await read('src/giysi/ek.ts');
if (!giysiSource.includes("export function giysiHatlar(g: Gpu, TEMEL: string, sec: Pick<Secenek, 'kumas' | 'yel' | 'alet'> = {}) {")) throw new Error('Giysi shader registry anchor not found; upstream source changed.');
if (!giysiSource.includes('const cinconGiysiProbe')) giysiSource = giysiSource.replace("export function giysiHatlar(g: Gpu, TEMEL: string, sec: Pick<Secenek, 'kumas' | 'yel' | 'alet'> = {}) {", "const cinconGiysiProbe = <T>(name: string, task: Promise<T>): Promise<T> => {\n  const start = performance.now();\n  performance.mark('cincon:giysi:' + name + ':start');\n  void task.then(() => {\n    performance.mark('cincon:giysi:' + name + ':ready');\n    console.info('[CINCON_GIYSI_STAGE]', name, Math.round(performance.now() - start));\n  }, (error) => {\n    performance.mark('cincon:giysi:' + name + ':failed');\n    console.error('[CINCON_GIYSI_STAGE_FAILED]', name, String(error));\n  });\n  return task;\n};\nexport function giysiHatlar(g: Gpu, TEMEL: string, sec: Pick<Secenek, 'kumas' | 'yel' | 'alet'> = {}) {");
const giysiOrguAnchor = "const K = sec.kumas ?? TISORT, orgu = orguHat(g);";
if (!giysiSource.includes(giysiOrguAnchor)) throw new Error('Giysi weave pipeline anchor not found.');
if (!giysiSource.includes("cinconGiysiProbe('orgu-module'")) giysiSource = giysiSource.replace(giysiOrguAnchor, giysiOrguAnchor + "\n  void cinconGiysiProbe('orgu-module', orgu);");
const pipelineS1Anchor = "const [ho, hs, hc] = HAV.split";
if (!giysiSource.includes(pipelineS1Anchor)) throw new Error('Giysi pipeline probe anchor missing: ' + pipelineS1Anchor);
if (!giysiSource.includes("cinconGiysiProbe('pipeline-s1'")) giysiSource = giysiSource.replace(pipelineS1Anchor, "  void cinconGiysiProbe('pipeline-s1', s1);\n  const [ho, hs, hc] = HAV.split");
const pipelineS2Anchor = "  /** 1 mm geriye yazılır";
if (!giysiSource.includes(pipelineS2Anchor)) throw new Error('Giysi pipeline probe anchor missing: ' + pipelineS2Anchor);
if (!giysiSource.includes("cinconGiysiProbe('pipeline-s2'")) giysiSource = giysiSource.replace(pipelineS2Anchor, "  void cinconGiysiProbe('pipeline-s2', s2);\n  /** 1 mm geriye yazılır");
const pipelineS5Anchor = "  const s3 = Cizim.kur";
if (!giysiSource.includes(pipelineS5Anchor)) throw new Error('Giysi pipeline probe anchor missing: ' + pipelineS5Anchor);
if (!giysiSource.includes("cinconGiysiProbe('pipeline-s5'")) giysiSource = giysiSource.replace(pipelineS5Anchor, "  void cinconGiysiProbe('pipeline-s5', s5);\n  const s3 = Cizim.kur");
const pipelineS3Anchor = "  const [ko, kc, kh, kz, esB, esY] = KUMASW.split";
if (!giysiSource.includes(pipelineS3Anchor)) throw new Error('Giysi pipeline probe anchor missing: ' + pipelineS3Anchor);
if (!giysiSource.includes("cinconGiysiProbe('pipeline-s3'")) giysiSource = giysiSource.replace(pipelineS3Anchor, "  void cinconGiysiProbe('pipeline-s3', s3);\n  const [ko, kc, kh, kz, esB, esY] = KUMASW.split");
const pipelineS4Anchor = "  const hepsi = Promise.all([s1, s2, s3, s4, s5])";
if (!giysiSource.includes(pipelineS4Anchor)) throw new Error('Giysi pipeline probe anchor missing: ' + pipelineS4Anchor);
if (!giysiSource.includes("cinconGiysiProbe('pipeline-s4'")) giysiSource = giysiSource.replace(pipelineS4Anchor, "  void cinconGiysiProbe('pipeline-s4', s4);\n  const hepsi = Promise.all([s1, s2, s3, s4, s5])");
const allAnchor = "  const hepsi = Promise.all([s1, s2, s3, s4, s5]) /* aynı anda derlenir */; hepsi.catch(() => {}); return { sbt, yo, GK, hed, ko, kz, orgu, hepsi };";
if (!giysiSource.includes(allAnchor)) throw new Error('Giysi all-pipelines anchor missing.');
if (!giysiSource.includes("cinconGiysiProbe('pipeline-all'")) giysiSource = giysiSource.replace(allAnchor, "  const hepsi = Promise.all([s1, s2, s3, s4, s5]); hepsi.catch(() => {}); void cinconGiysiProbe('pipeline-all', hepsi); return { sbt, yo, GK, hed, ko, kz, orgu, hepsi };");
const orguWait = "sn('tampon'); const { sbt, yo, GK, hed, ko, kz, orgu, hepsi } = sec.hatlar ?? giysiHatlar(g, TEMEL, sec); await orguKur(g, K, b, orgu); sn('orgu');";
if (!giysiSource.includes(orguWait)) throw new Error('Giysi organza await anchor missing.');
giysiSource = giysiSource.replace(orguWait, "sn('tampon'); const { sbt, yo, GK, hed, ko, kz, orgu, hepsi } = sec.hatlar ?? giysiHatlar(g, TEMEL, sec); void cinconGiysiProbe('pipeline-bundle', hepsi); const __cinconOrguStart = performance.now(); await orguKur(g, K, b, orgu); performance.mark('cincon:giysi:orgu-ready'); console.info('[CINCON_GIYSI_STAGE]', 'orgu-ready', Math.round(performance.now() - __cinconOrguStart)); sn('orgu');");
const hepsiWait = "const [[hY, hV, hG, hS, hC, cG], [hSec, hSon, cH], cT, [cD, hH, hB, hZ], cZ] = await hepsi; sn('boru');";
if (!giysiSource.includes(hepsiWait)) throw new Error('Giysi pipeline await anchor missing.');
giysiSource = giysiSource.replace(hepsiWait, "const __cinconPipelinesStart = performance.now(); const [[hY, hV, hG, hS, hC, cG], [hSec, hSon, cH], cT, [cD, hH, hB, hZ], cZ] = await hepsi; performance.mark('cincon:giysi:pipelines-ready'); console.info('[CINCON_GIYSI_STAGE]', 'pipelines-ready', Math.round(performance.now() - __cinconPipelinesStart)); sn('boru');");
await write('src/giysi/ek.ts', giysiSource);

let html = await read('index.html');
html = html.replace('<html lang="en">', '<html lang="tr">');
html = html.replace('<title>Nobody</title>', '<title>Cinconlu Döv</title>');
const sozStart = html.indexOf('<p id="soz"');
const sozSvgStart = html.indexOf('<svg', sozStart);
const sozSvgEnd = html.indexOf('</svg>', sozSvgStart);
if (sozStart < 0 || sozSvgStart < 0 || sozSvgEnd < 0) throw new Error('Nobody loading wordmark anchor not found.');
html = html.slice(0, sozSvgStart) + '<span class="cincon-wordmark">CINCON</span>' + html.slice(sozSvgEnd + 6);
html = html.replace('He is drawn with JavaScript, and it is turned off here.', 'Cincon needs JavaScript to start. Turn it on and reload the page.');
html = html.replace('He could not start. Something here blocks the page’s script, or the browser is too old.', 'Cincon could not start. Something here blocks the page’s script, or the browser is too old.');
await write('index.html', html);

let wordmarkCss = await read('src/sayfa/arayuz.css');
const cssWordmarkAnchor = '#soz.ad svg { display: block;';
if (!wordmarkCss.includes('.cincon-wordmark')) {
  const cssAt = wordmarkCss.indexOf(cssWordmarkAnchor);
  if (cssAt < 0) throw new Error('Loading wordmark CSS anchor not found.');
  const cssEnd = wordmarkCss.indexOf('}', cssAt) + 1;
  const cssWordmarkRule = '#soz.ad .cincon-wordmark { display:block; margin:0 auto .18em; color:currentColor; font:900 1.45rem/1 system-ui,sans-serif; letter-spacing:.24em; text-indent:.24em; white-space:nowrap; }';
  wordmarkCss = wordmarkCss.slice(0, cssEnd) + '\n' + cssWordmarkRule + '\n' + wordmarkCss.slice(cssEnd);
}
await write('src/sayfa/arayuz.css', wordmarkCss);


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

let language = await read('src/sayfa/dil.ts');
language = language.replaceAll("baslik: 'Nobody'", "baslik: 'Cinconlu Döv'");
language = language.replaceAll("Every age from 8 to 90.", "Every age from 18 to 60.");
language = language.replaceAll("every age from 8 to 90", "every age from 18 to 60");
language = language.replaceAll("8’den 90’a bütün yaşlar.", "18’den 60’a bütün yaşlar.");
language = language.replaceAll("8’den 90’a bütün yaşlar", "18’den 60’a bütün yaşlar");
language = language.replaceAll("Todas las edades, de 8 a 90.", "Todas las edades, de 18 a 60.");
language = language.replaceAll("todas las edades, de 8 a 90", "todas las edades, de 18 a 60");
language = language.replaceAll("8 岁到 90 岁，每个年龄都有。", "18 岁到 60 岁，每个年龄都有。");
language = language.replaceAll("8 到 90 岁的样子", "18 到 60 岁的样子");
language = language.replaceAll("8歳から90歳まで、どの年齢にも変わります。", "18歳から60歳まで、どの年齢にも変わります。");
language = language.replaceAll("8歳から90歳までの各年齢", "18歳から60歳までの各年齢");
language = language.replace(
  "yapim: 'Resim dosyası yok. Cildi kodla çiziliyor: 7.000’i aşkın çizgi, 11.000’i aşkın benek. Bütün kodu Claude Opus 5.6 yazdı.'",
  "yapim: 'Cincon’un yüzü resim dosyası olmadan, kodla oluşturuluyor: 7.000’i aşkın ince çizgi ve 11.000’i aşkın benek.'"
);
await write('src/sayfa/dil.ts', language);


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
  '/** Shirt panels only. All badges are rendered once by the high-resolution cloth decal atlas. */',
  'fn cinconFormaRenk(uv: vec4f) -> vec3f {',
  '  let red = vec3f(0.32, 0.006, 0.028);',
  '  let yellow = vec3f(0.96, 0.50, 0.014);',
  '  if (uv.z > 0.5) { return vec3f(0.075, 0.004, 0.012); }',
  '  let front = uv.x <= f32(NF);',
  '  let t = select((uv.x - f32(NF)) / f32(A - NF), uv.x / f32(NF), front);',
  '  var color = red;',
  '  if (front) {',
  '    // Front UV starts at the wearer-left shoulder: red is wearer-left (viewer-right).',
  '    color = select(yellow, red, t < 0.5);',
  '    if (uv.y < 16.0 && (t < 0.12 || t > 0.88)) { color = select(red, yellow, t < 0.5); }',
  '  } else {',
  '    // Back UV starts at the wearer-right shoulder, so its split direction is reversed.',
  '    color = select(red, yellow, t < 0.5);',
  '    if (uv.y < 16.0 && (t < 0.12 || t > 0.88)) { color = select(yellow, red, t < 0.5); }',
  '  }',
  '  if (uv.y < f32(YK) + 0.02) { return red; }',
  '  // Fine vertical joining seam and subtle panel stitch shading.',
  '  if (abs(t - 0.5) < 0.0035) { color *= 0.82; }',
  '  if (abs(t - 0.125) < 0.0016 || abs(t - 0.875) < 0.0016) { color *= 0.94; }',
  '  if (uv.y > 34.5 && uv.y < 34.72) { color *= 0.86; }',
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

const jerseyModule = "import type { Gpu } from '../ortak/gpu.ts';\n\nconst WIDTH = 2048;\nconst HEIGHT = 1050;\nconst CREST_SVG = \"<svg width=\\\"200\\\" height=\\\"262\\\" clip-rule=\\\"evenodd\\\" fill-rule=\\\"evenodd\\\" stroke-miterlimit=\\\"3.864\\\" viewBox=\\\"180 98 200 262\\\" xmlns=\\\"http://www.w3.org/2000/svg\\\"><path d=\\\"m0 0c0 130.456 79.758 236.208 178.152 236.208 98.388 0 178.137-105.752 178.137-236.208 0-130.459-79.749-236.211-178.137-236.211-98.394 0-178.152 105.752-178.152 236.211\\\" fill=\\\"#fff\\\" fill-rule=\\\"nonzero\\\" transform=\\\"matrix(.529531 0 0 -.529531 185.678333714 228.627833725)\\\"/><path d=\\\"m0 0c0 130.456 79.758 236.208 178.152 236.208 98.388 0 178.137-105.752 178.137-236.208 0-130.459-79.749-236.211-178.137-236.211-98.394 0-178.152 105.752-178.152 236.211z\\\" fill=\\\"none\\\" stroke=\\\"#231f20\\\" stroke-width=\\\"1.43\\\" transform=\\\"matrix(.529531 0 0 -.529531 185.678333714 228.627833725)\\\"/><path d=\\\"m0 0c2.126-9.111 3.223-18.604 3.223-28.361 0-68.629-55.636-124.265-124.271-124.265s-124.271 55.636-124.271 124.265c0 68.627 55.636 124.26 124.271 124.26 34.265 0 65.291-13.87 87.891-36.298l-20.202-20.52c-17.346 17.632-40.998 28.182-67.689 28.182-52.812 0-95.629-42.814-95.629-95.624 0-52.812 42.817-95.626 95.629-95.626 52.818 0 95.692 42.814 95.692 95.626h-35.776v28.33z\\\" fill=\\\"#a90432\\\" transform=\\\"matrix(.529531 0 0 -.529531 344.479914835 238.639676342)\\\"/><path d=\\\"m0 0c-9.142 6.406-15.18 17.022-15.18 29.035 0 19.568 15.866 35.433 35.436 35.433 19.574 0 35.439-15.865 35.561-35.433h28.154c-.122 35.119-28.596 63.587-63.715 63.587-35.121 0-63.589-28.468-63.589-63.587 0-21.413 10.584-40.348 26.801-51.877l76.862-51.596c19.394-14.885 26.43-39.35 26.43-53.796 0-36.728-29.772-66.498-66.504-66.498-36.728 0-66.5 29.77-66.5 66.498 0 9.533 2.483 20.135 6.077 28.333h-27.343c-2.886-8.904-4.005-18.474-4.005-28.333 0-50.686 41.088-91.766 91.771-91.766 50.687 0 91.772 41.08 91.772 91.766 0 30.223-14.576 57.031-37.12 73.749z\\\" fill=\\\"#fdb912\\\" transform=\\\"matrix(.529531 0 0 -.529531 269.654007349 185.75435631)\\\"/><path d=\\\"m28.519 0h-64.357v28.332l61.134.029c2.126-9.108 3.223-18.604 3.223-28.361z\\\" fill=\\\"#a90432\\\" transform=\\\"matrix(.529531 0 0 -.529531 331.08542819 253.657705033)\\\"/><path d=\\\"m0 0h-5.709v19.981h-6.931v3.79c1.197 0 2.381.125 3.549.372 1.168.272 2.092.652 2.773 1.136.705.519 1.275 1.075 1.712 1.673.465.598.737 1.253.813 1.961h3.793z\\\" fill=\\\"#231f20\\\" transform=\\\"matrix(.529531 0 0 -.529531 262.799758085 253.786910597)\\\"/><path d=\\\"m0 0c-1.25 0-2.197-.38-2.852-1.142-.652-.76-1.085-1.48-1.306-2.16-.188-.681-.281-1.398-.281-2.16 0-.735.093-1.429.281-2.078.221-.629.666-1.307 1.346-2.041.709-.706 1.698-1.06 2.979-1.06 1.222 0 2.174.354 2.855 1.06.703.734 1.153 1.412 1.346 2.041.187.623.284 1.301.284 2.038 0 .896-.134 1.738-.411 2.526-.244.816-.57 1.411-.975 1.794-.38.383-.857.666-1.429.856-.57.218-1.185.326-1.837.326m-3.589-18.105c-.105-.649.151-1.358.777-2.12.652-.734 1.429-1.097 2.324-1.097h.488c.952 0 1.766.255 2.446.771.683.544 1.143 1.156 1.392 1.834.269.683.485 1.403.652 2.163.187.788.284 1.496.284 2.12 0 .519-.08 1.009-.244 1.468-.794-1.031-1.551-1.672-2.288-1.913-.703-.247-1.244-.414-1.627-.493-.354-.08-.68-.122-.981-.122h-1.261c-.439.082-1.021.178-1.755.289-.708.133-1.59.598-2.647 1.383-1.063.788-1.922 1.877-2.574 3.26-.627 1.415-.936 3.087-.936 5.017 0 2.146.409 3.969 1.222 5.466.842 1.493 1.973 2.676 3.385 3.546 1.417.898 3.004 1.343 4.77 1.343.488 0 .981-.036 1.469-.121 1.139 0 2.568-.528 4.286-1.588 1.737-1.035 2.812-2.367 3.214-3.994.516-1.173.899-2.506 1.148-4 .27-1.496.403-3.044.403-4.646 0-2.177-.216-4.322-.652-6.446-.406-2.092-1.046-3.94-1.916-5.544-.842-1.573-2.056-2.69-3.626-3.345-1.579-.621-3.129-.935-4.652-.935-3.016 0-5.269.935-6.772 2.814-1.493 1.874-2.131 3.507-1.913 4.89z\\\" fill=\\\"#231f20\\\" transform=\\\"matrix(.529531 0 0 -.529531 270.788792282 240.615356503)\\\"/><path d=\\\"m0 0c.541 1.468.814 4.173.814 8.113 0 3.946-.188 6.432-.57 7.463-.377 1.032-.896 1.715-1.551 2.041-.646.352-1.355.528-2.12.528-.785 0-1.494-.162-2.12-.488-.627-.3-1.14-.981-1.545-2.041-.383-1.057-.576-3.557-.576-7.503 0-3.94.193-6.426.576-7.461.377-1.032.895-1.726 1.545-2.078.652-.326 1.36-.49 2.12-.49.791 0 1.494.15 2.12.448.627.328 1.063.816 1.307 1.468m-10.437-4.32c-1.089 1.329-1.848 3.059-2.285 5.176-.434 2.152-.655 4.567-.655 7.257 0 2.639.221 5.031.655 7.177.437 2.174 1.117 3.821 2.035 4.935.927 1.14 2.002 1.942 3.223 2.404 1.225.49 2.569.734 4.037.734 1.446 0 2.775-.244 3.997-.734 1.253-.462 2.341-1.264 3.262-2.404.925-1.114 1.605-2.747 2.041-4.895.434-2.118.655-4.521.655-7.217 0-2.636-.221-5.04-.655-7.217-.436-2.146-1.116-3.79-2.041-4.933-.921-1.114-1.995-1.902-3.217-2.361-1.224-.493-2.568-.737-4.042-.737-1.44 0-2.784.244-4.037.737-1.221.459-2.213 1.151-2.973 2.078\\\" fill=\\\"#231f20\\\" transform=\\\"matrix(.529531 0 0 -.529531 284.846251739 250.503818397)\\\"/><path d=\\\"m0 0c0-1.057.283-1.93.859-2.608.592-.68 1.738-1.018 3.421-1.018 1.494 0 2.586.514 3.266 1.551.674 1.057 1.017 2.364 1.017 3.912 0 1.684-.269 2.894-.819 3.628-.513.737-1.083 1.236-1.709 1.508-.598.298-1.236.448-1.916.448h-.448c-.737-.054-1.4-.272-1.999-.649-.569-.354-.992-.842-1.261-1.471h-5.185l2.614 16.109h15.409v-5.142h-11.903l-.98-5.95c.465.298.941.556 1.428.774.488.244.953.434 1.384.57.465.136.819.218 1.063.246.272.054.654.08 1.139.08.462 0 .916-.026 1.347-.08.459-.054 1.363-.311 2.69-.776 1.335-.46 2.486-1.548 3.466-3.263.981-1.681 1.472-3.586 1.472-5.703 0-2.285-.491-4.23-1.472-5.834-.98-1.604-2.12-2.798-3.421-3.586-1.278-.791-2.979-1.185-5.099-1.185-1.795 0-3.195.187-4.201.57-.976.383-1.945.952-2.897 1.715-.919.763-1.645 1.63-2.16 2.608-.485.981-.735 2.163-.735 3.546z\\\" fill=\\\"#231f20\\\" transform=\\\"matrix(.529531 0 0 -.529531 292.706080372 249.813839504)\\\"/></svg>\";\nconst PUMA_MARK_SVG = \"<svg role=\\\"img\\\" viewBox=\\\"0 0 24 24\\\" xmlns=\\\"http://www.w3.org/2000/svg\\\"><title>Puma</title><path d=\\\"M23.845 3.008c-.417-.533-1.146-.106-1.467.08-2.284 1.346-2.621 3.716-3.417 5.077-.626 1.09-1.652 1.89-2.58 1.952-.686.049-1.43-.084-2.168-.405-1.807-.781-2.78-1.792-3.017-1.97-.487-.37-4.23-4.015-7.28-4.164 0 0-.372-.75-.465-.763-.222-.025-.45.451-.616.501-.15.053-.413-.512-.565-.487-.153.02-.302.586-.6.877-.22.213-.486.2-.637.463-.052.096-.034.265-.093.42-.127.32-.551.354-.555.697 0 .381.357.454.669.72.248.212.265.362.554.461.258.088.632-.187.964-.088.277.081.543.14.602.423.054.256 0 .658-.34.613-.112-.015-.598-.174-1.198-.11-.725.077-1.553.309-1.634 1.11-.041.447.514.97 1.055.866.371-.071.196-.506.399-.716.267-.27 1.772.944 3.172.944.593 0 1.031-.15 1.467-.605.04-.029.093-.102.155-.11a.632.632 0 01.195.088c1.131.897 1.984 2.7 6.13 2.721.582.007 1.25.279 1.796.777.48.433.764 1.125 1.037 1.825.418 1.053 1.161 2.069 2.292 3.203.06.068.99.78 1.06.833.012.01.084.167.053.255-.02.69-.123 2.67 1.365 2.753.366.02.275-.231.275-.41-.005-.341-.065-.685.113-1.04.253-.478-.526-.709-.509-1.756.019-.784-.645-.651-.984-1.25-.19-.343-.368-.532-.35-.946.073-2.38-.517-3.948-.805-4.327-.227-.294-.423-.403-.207-.54 1.24-.815 1.525-1.574 1.525-1.574.66-1.541 1.256-2.945 2.075-3.57.166-.12.589-.44.852-.56.763-.362 1.173-.578 1.388-.788.356-.337.635-1.053.294-1.48z\\\"/></svg>\";\n\nfunction star(ctx: OffscreenCanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number): void {\n  ctx.beginPath();\n  for (let i = 0; i < 10; i++) {\n    const a = -Math.PI / 2 + i * Math.PI / 5;\n    const r = i % 2 === 0 ? 1 : 0.42;\n    const x = cx + Math.cos(a) * rx * r;\n    const y = cy + Math.sin(a) * ry * r;\n    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);\n  }\n  ctx.closePath();\n  ctx.fill();\n}\n\n/** Five-point, upright, equal-pixel-radius star with a subtle metallic-gold shirt-print finish. */\nfunction drawJerseyStar(ctx: OffscreenCanvasRenderingContext2D, cx: number, cy: number, radius: number, rotation: number): void {\n  const path = new Path2D();\n  for (let i = 0; i < 10; i++) {\n    const angle = -Math.PI / 2 + i * Math.PI / 5;\n    const r = i % 2 === 0 ? radius : radius * 0.405;\n    const x = Math.cos(angle) * r;\n    const y = Math.sin(angle) * r;\n    if (i === 0) path.moveTo(x, y); else path.lineTo(x, y);\n  }\n  path.closePath();\n\n  ctx.save();\n  ctx.translate(cx, cy);\n  ctx.rotate(rotation);\n  ctx.lineJoin = 'miter';\n  ctx.miterLimit = 2.1;\n\n  // Soft, very small depth cue below the gold print — no dark outline.\n  ctx.save();\n  ctx.translate(0, 0.55);\n  ctx.shadowColor = 'rgba(67, 37, 5, .20)';\n  ctx.shadowBlur = 0.7;\n  ctx.fillStyle = '#B98216';\n  ctx.fill(path);\n  ctx.restore();\n\n  // Fine warm-gold gradient, similar to the small gold stars printed above the official crest.\n  const gold = ctx.createLinearGradient(0, -radius, 0, radius);\n  gold.addColorStop(0, '#FFE99A');\n  gold.addColorStop(0.34, '#F8D45D');\n  gold.addColorStop(0.72, '#E8B83C');\n  gold.addColorStop(1, '#C88E20');\n  ctx.fillStyle = gold;\n  ctx.fill(path);\n\n  // Hairline top highlight gives a clean printed edge without the previous heavy brown stroke.\n  ctx.lineWidth = 0.38;\n  ctx.strokeStyle = 'rgba(255, 241, 190, .48)';\n  ctx.stroke(path);\n  ctx.restore();\n}\n\nfunction drawPumaMark(\n  ctx: OffscreenCanvasRenderingContext2D,\n  svg: string,\n  cx: number,\n  cy: number,\n  width: number,\n  height: number\n): void {\n  // PUMA standalone Running Cat mark. Exact single-path Simple Icons brand glyph, embedded locally; no remote loading or bitmap distortion.\n  const match = svg.match(/<path\\b[^>]*d=\"([^\"]+)\"/);\n  if (!match) throw new Error('PUMA vector path is missing.');\n  const path = new Path2D(match[1]);\n\n  ctx.save();\n  ctx.translate(cx, cy);\n  // Match the same front-facing UV correction used for the GS crest.\n  // Width/height are calibrated to the official jersey mark proportions, not stretched to a square.\n  ctx.scale(-width / 24, height / 24);\n  ctx.translate(-12, -12);\n\n  // A restrained transfer-print shadow follows the cloth without changing the official silhouette.\n  ctx.save();\n  ctx.translate(0.035, 0.045);\n  ctx.fillStyle = 'rgba(28, 0, 9, .14)';\n  ctx.fill(path);\n  ctx.restore();\n\n  ctx.fillStyle = '#A90432';\n  ctx.fill(path);\n  ctx.restore();\n}\n\nfunction svgAttr(tag: string, name: string): string | null {\n  const match = tag.match(new RegExp('\\\\b' + name + '=\"([^\"]*)\"'));\n  return match ? match[1] : null;\n}\n\n/**\n * Rasterize the original Galatasaray paths directly with Path2D.\n * This deliberately avoids createImageBitmap(SVG), which can fail in Chromium workers.\n * The source vector has a 200x262 tight viewBox crop and contains only the oval GS/1905 crest.\n */\nfunction drawCrestVector(\n  ctx: OffscreenCanvasRenderingContext2D,\n  svg: string,\n  cx: number,\n  cy: number,\n  width: number,\n  height: number\n): void {\n  const pathTags = svg.match(/<path\\b[^>]*\\/>/g);\n  if (!pathTags?.length) throw new Error('Galatasaray crest vector has no paths.');\n  ctx.save();\n  ctx.translate(cx, cy);\n  // Reverse the front UV horizontally so the GS monogram and 1905 read correctly from the front.\n  ctx.scale(-width / 200, height / 262);\n  ctx.translate(-280, -229);\n  for (const tag of pathTags) {\n    const data = svgAttr(tag, 'd');\n    if (!data) continue;\n    const path = new Path2D(data);\n    ctx.save();\n    const matrix = svgAttr(tag, 'transform')?.match(/matrix\\(([^)]+)\\)/);\n    if (matrix) {\n      const values = matrix[1].trim().split(/[ ,]+/).map(Number);\n      if (values.length === 6 && values.every(Number.isFinite)) {\n        ctx.transform(values[0], values[1], values[2], values[3], values[4], values[5]);\n      }\n    }\n    const fill = svgAttr(tag, 'fill');\n    if (fill && fill !== 'none') {\n      ctx.fillStyle = fill;\n      ctx.fill(path, 'evenodd');\n    }\n    const stroke = svgAttr(tag, 'stroke');\n    if (stroke && stroke !== 'none') {\n      ctx.strokeStyle = stroke;\n      ctx.lineWidth = Number(svgAttr(tag, 'stroke-width') || 1);\n      ctx.miterLimit = 3.864;\n      ctx.stroke(path);\n    }\n    ctx.restore();\n  }\n  ctx.restore();\n}\n\nfunction drawFlag(ctx: OffscreenCanvasRenderingContext2D, cx: number, cy: number, sx: number, sy: number): void {\n  const rx = 2.05 * sx, ry = 1.45 * sy;\n  ctx.save();\n  ctx.shadowColor = 'rgba(0,0,0,.22)';\n  ctx.shadowBlur = 2;\n  ctx.fillStyle = '#F7F3EB';\n  ctx.beginPath(); ctx.ellipse(cx, cy, rx * 1.12, ry * 1.12, 0, 0, Math.PI * 2); ctx.fill();\n  ctx.shadowBlur = 0;\n  ctx.fillStyle = '#D20B36';\n  ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();\n  ctx.translate(cx, cy);\n  // Correct the fabric UV's reversed horizontal projection: the crescent opens toward the star.\n  ctx.scale(-sx, sy);\n  ctx.fillStyle = '#fff';\n  // Crescent cut as a clean crescent silhouette, not two overlapping circles with a visible seam.\n  ctx.beginPath();\n  ctx.arc(-0.28, 0, 0.86, -1.28, 1.28);\n  ctx.arc(0.19, 0, 0.73, 1.1, -1.1, true);\n  ctx.closePath();\n  ctx.fill();\n  star(ctx, 0.88, 0, 0.39, 0.39);\n  ctx.restore();\n}\n\nfunction drawHemBadge(ctx: OffscreenCanvasRenderingContext2D, cx: number, cy: number, sx: number, sy: number): void {\n  const rx = 0.82 * sx, ry = 0.82 * sy;\n  ctx.save();\n  ctx.fillStyle = '#171717';\n  ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();\n  ctx.fillStyle = '#B7A06C';\n  ctx.beginPath(); ctx.ellipse(cx, cy, rx * 0.77, ry * 0.77, 0, 0, Math.PI * 2); ctx.strokeStyle = '#B7A06C'; ctx.lineWidth = 1.3; ctx.stroke();\n  // Text on the hem tab follows the same front-facing UV correction as the large crest.\n  ctx.translate(cx, cy);\n  ctx.scale(-1, 1);\n  ctx.font = 'bold 7px Arial, sans-serif';\n  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';\n  ctx.fillText('GS', 0, -1);\n  ctx.font = '4px Arial, sans-serif';\n  ctx.fillText('1905', 0, 5);\n  ctx.restore();\n}\n\n/** A high-resolution decal atlas. The UV units are the exact shirt-pattern units used by giysi.wgsl. */\nexport async function cinconFormaKur(g: Gpu): Promise<Record<string, GPUTexture | GPUSampler>> {\n  const canvas = new OffscreenCanvas(WIDTH, HEIGHT);\n  canvas.width = WIDTH;\n  canvas.height = HEIGHT;\n  const ctx = canvas.getContext('2d', { alpha: true });\n  if (!ctx) throw new Error('Forma baskı atlası için 2D canvas açılamadı.');\n  ctx.clearRect(0, 0, WIDTH, HEIGHT);\n  ctx.imageSmoothingEnabled = true;\n  ctx.imageSmoothingQuality = 'high';\n  const sx = WIDTH / 96;\n  const sy = HEIGHT / 37;\n  const px = (x: number): number => x * sx;\n  const py = (y: number): number => y * sy;\n\n  // Official 2026 Galatasaray crest (no stars): the five shirt stars are separately arranged in a horizontal row.\n\n  // Wearer's left chest = screen-right on a front-facing character. The official crest artwork is tall, not square.\n  // 2026/27 product reference: the actual GS monogram is inside a tall white oval patch.\n  // Tight crop removes the large empty margins from the source vector, keeping the crest at its real proportions.\n  const crestX = 25.6, crestY = 14.72, crestW = 4.98, crestH = 6.52;\n  ctx.save();\n  ctx.shadowColor = 'rgba(35,0,8,.18)';\n  ctx.shadowBlur = 2.0;\n  drawCrestVector(ctx, CREST_SVG, px(crestX), py(crestY), px(crestW), py(crestH));\n  ctx.restore();\n\n  // Five larger 26/27 stars follow a pronounced crown around the upper oval edge of the crest.\n  // The centre star reaches the top; inner and outer stars descend in steps and rotate along the arc.\n  const starHalfSpan = 2.04;\n  const starXOffsets = [-2.04, -1.02, 0, 1.02, 2.04];\n  const starArcDepth = 1.25;\n  const starArcTopY = 9.78;\n  const starRadius = px(0.39);\n  for (const xOffset of starXOffsets) {\n    const normalized = xOffset / starHalfSpan;\n    const sx = px(crestX + xOffset);\n    const sy = py(starArcTopY + starArcDepth * normalized * normalized);\n    // The outer stars turn away from the centre; this makes the five-star crown follow the oval crest.\n    const tangent = (2 * starArcDepth * xOffset) / (starHalfSpan * starHalfSpan);\n    const rotation = Math.atan(tangent) * 0.70;\n    drawJerseyStar(ctx, sx, sy, starRadius, rotation);\n  }\n\n  // Central Turkish flag print, restored as its own cloth-mapped mark.\n  drawFlag(ctx, px(48), py(14.7), sx, sy);\n\n  // PUMA standalone Running Cat, positioned on the yellow (wearer's right) chest panel.\n  // Official 26/27 front reference: the cat mark is slightly narrower than the GS oval and distinctly shorter vertically.\n  // The icon is drawn as its exact vector path, not decoded from an image or replaced with a hand-made approximation.\n  const pumaX = 72.2, pumaY = 14.5, pumaW = 4.60, pumaH = 3.65;\n  drawPumaMark(ctx, PUMA_MARK_SVG, px(pumaX), py(pumaY), px(pumaW), py(pumaH));\n\n  // Small authenticity/technology tab near the lower front hem, like the tiny dark mark on the product photo.\n  drawHemBadge(ctx, px(83.5), py(34.5), sx, sy);\n\n  const texture = g.d.createTexture({\n    label: 'Galatasaray 26/27 jersey decal atlas',\n    size: [WIDTH, HEIGHT],\n    format: 'rgba8unorm-srgb',\n    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST\n  });\n  const pixels = ctx.getImageData(0, 0, WIDTH, HEIGHT).data;\n  g.d.queue.writeTexture(\n    { texture },\n    pixels,\n    { offset: 0, bytesPerRow: WIDTH * 4, rowsPerImage: HEIGHT },\n    [WIDTH, HEIGHT]\n  );\n  const sampler = g.d.createSampler({\n    addressModeU: 'clamp-to-edge',\n    addressModeV: 'clamp-to-edge',\n    magFilter: 'linear',\n    minFilter: 'linear',\n    mipmapFilter: 'linear'\n  });\n  return { gsFormaTex: texture, gsFormaSampler: sampler };\n}\n";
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


console.log('Cincon addon: Galatasaray kit, 18–60 age slider, CMU strike mocap and CC-BY first-person arms applied.');

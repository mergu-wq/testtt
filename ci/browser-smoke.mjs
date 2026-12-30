import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const upstream = path.resolve('upstream');
const require = createRequire(path.join(upstream, 'package.json'));
const { chromium } = require('playwright');
const reportPath = path.join(upstream, 'cincon-browser-test.txt');
const server = spawn(process.execPath, [path.join(upstream, 'node_modules/vite/bin/vite.js'), 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], {
  cwd: upstream, stdio: ['ignore', 'pipe', 'pipe']
});
let browser;
let page;
let report = '';
  const captureCdpScreenshot = async (filePath) => {
    if (!page) throw new Error('Browser page is not initialized.');
    const session = await page.context().newCDPSession(page);
    try {
      const result = await session.send('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: false
      });
      await fs.writeFile(filePath, Buffer.from(result.data, 'base64'));
    } finally {
      await session.detach();
    }
  };

try {
  let readyServer = false;
  for (let i = 0; i < 90; i++) {
    if (server.exitCode !== null) throw new Error('Vite preview exited before it was ready.');
    try {
      const response = await fetch('http://127.0.0.1:4173');
      if (response.ok) { readyServer = true; break; }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (!readyServer) throw new Error('Vite preview did not start.');

  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=swiftshader']
  });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const pageErrors = [];
  const diagnostics = [];
  const workerContexts = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') diagnostics.push('page ' + message.type() + ': ' + message.text()); });
  page.on('worker', (worker) => {
    workerContexts.push(worker);
    diagnostics.push('worker started: ' + worker.url());
    worker.on('console', (message) => { if (message.type() === 'error' || message.type() === 'warning') diagnostics.push('worker ' + message.type() + ': ' + message.text()); });
    worker.on('close', () => diagnostics.push('worker closed: ' + worker.url()));
    worker.on('pageerror', (error) => pageErrors.push('worker ' + worker.url() + ': ' + String(error)));
  });
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#cg-panel', { polling: 100, timeout: 30000 });
  const buttonCount = await page.locator('#cg-buttons button').count();
  if (buttonCount !== 6) throw new Error('Expected six action buttons; found ' + buttonCount + '.');
  const panelLayout = await page.locator('#cg-panel').evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
      centerY: rect.top + rect.height / 2, viewportWidth: window.innerWidth, viewportHeight: window.innerHeight };
  });
  if (panelLayout.left < 8 || panelLayout.right > panelLayout.viewportWidth - 16 ||
      panelLayout.top < 8 || panelLayout.bottom > panelLayout.viewportHeight - 8 ||
      panelLayout.centerY < panelLayout.viewportHeight / 2 + 18) {
    throw new Error('The action panel is clipped or was not lowered: ' + JSON.stringify(panelLayout));
  }
  await page.waitForFunction(() => window.__cinconArms?.state === 'ready' || window.__cinconArms?.state === 'failed', null, { polling: 100, timeout: 150000 });
  const armsInfo = await page.evaluate(() => window.__cinconArms || null);
  if (!armsInfo || armsInfo.state !== 'ready') throw new Error('First-person arms model failed to load: ' + JSON.stringify(armsInfo));
  if (armsInfo.debug?.fitInsideViewport !== true) {
    throw new Error('The first-person arms do not fit the viewport: ' + JSON.stringify(armsInfo.debug));
  }
  const armsMeshes = armsInfo.debug?.meshes ?? [];
  const isProcedural = armsInfo.debug?.assetVersion === 3;
  const isNativeSource = armsInfo.debug?.nativeSource === true && armsInfo.debug?.assetVersion === 4;
  const isLegacyFpsArms = armsInfo.debug?.assetVersion === 1 && armsInfo.debug?.modelMode === 'legacy';
  const totalVertices = armsMeshes.reduce((sum, mesh) => sum + Number(mesh.vertices || 0), 0);
  const totalTriangles = armsMeshes.reduce((sum, mesh) => sum + Number(mesh.triangles || 0), 0);
  const skeletonJoints = Math.max(0, ...armsMeshes.map((mesh) => Number(mesh.skeletonJoints || 0)));
  // The live model is one complete authored arms mesh, never fragments cropped from a full avatar.
  const geometryPass = isNativeSource
    ? armsMeshes.length === 4 && totalVertices >= 20000 && totalTriangles >= 50000 && skeletonJoints === 26
    : isLegacyFpsArms
      ? armsMeshes.length === 1 && totalVertices >= 8000 && totalTriangles >= 12000 && skeletonJoints >= 80
      : isProcedural
        ? armsMeshes.length === 1 && totalVertices >= 8000 && totalTriangles >= 14000 && skeletonJoints >= 35
        : armsMeshes.length === 2 && totalVertices >= 1450 && totalTriangles >= 2400 && skeletonJoints >= 80;
  if (!geometryPass) {
    throw new Error('Expected the complete authored first-person arms pair with hands and a real rig: ' + JSON.stringify({ armsMeshes, totalVertices, totalTriangles, skeletonJoints, modelMode: armsInfo.debug?.modelMode }));
  }
  if (isLegacyFpsArms) {
    const actualMeshName = String(armsMeshes[0]?.name ?? '').toLowerCase();
    // GLTFLoader uses the scene node name (Object_11) for the SkinnedMesh;
    // the GLTF mesh definition itself is named "arms_arms_0".
    if (!actualMeshName.includes('arms') && actualMeshName !== 'object_11') {
      throw new Error('The default game did not load the dedicated arms mesh: ' + JSON.stringify(armsMeshes));
    }
    if (armsMeshes[0].vertices < 8000 || armsMeshes[0].triangles < 12000 || armsMeshes[0].skeletonJoints < 80) {
      throw new Error('The Object_11 scene node is not the full skinned arms mesh: ' + JSON.stringify(armsMeshes[0]));
    }
  }
  if (isNativeSource) {
    const visibleNames = new Set(armsMeshes.map((mesh) => mesh.name));
    const requiredMeshes = [
      'Left fitted shirt sleeve',
      'Right fitted shirt sleeve',
      'Left anatomical arm and independently articulated fingers',
      'Right anatomical arm and independently articulated fingers'
    ];
    const missing = requiredMeshes.filter((name) => !visibleNames.has(name));
    const fingerJoints = armsInfo.debug?.rigFingerJoints;
    if (missing.length || armsMeshes.some((mesh) => mesh.skeletonJoints !== 26 || !mesh.vertexColors) ||
        fingerJoints?.left !== 19 || fingerJoints?.right !== 19) {
      throw new Error('Native source GLB is missing its skinned sleeves, source vertex colours or finger chains: ' +
        JSON.stringify({ missing, armsMeshes, fingerJoints }));
    }
  } else if (armsInfo.debug?.modelMode === 'v2') {
    const visibleNames = new Set(armsMeshes.map((mesh) => mesh.name));
    const sleeveMesh = armsMeshes.find((mesh) => mesh.name === 'Top_tee');
    if (!visibleNames.has('Skin_tee') || !sleeveMesh ||
        armsMeshes.some((mesh) => !['Skin_tee', 'Top_tee'].includes(mesh.name)) ||
        sleeveMesh.triangles > 280) {
      throw new Error('The experimental full-body viewmodel is not arms-only: ' + JSON.stringify(armsMeshes));
    }
  }
  const armsMaterials = armsMeshes.flatMap((mesh) => mesh.materialMaps ?? []);
  if (!isNativeSource && (!armsMaterials.length || armsMaterials.some((material) => !material.baseColor || !material.normal || !material.roughness))) {
    throw new Error('First-person arms PBR maps are incomplete; expected base color, normal and roughness maps: ' + JSON.stringify(armsMaterials));
  }
  const armsCanvas = page.locator('#cincon-arms-canvas');
  if (await armsCanvas.count() !== 1) throw new Error('The first-person arms canvas was not mounted.');
  // No debug flag or manual showTest call: normal startup must reveal the actual
  // WebGL hands independently of the face engine reaching its interactive phase.
  await page.waitForFunction(() => {
    const canvas = document.querySelector('#cincon-arms-canvas');
    return canvas instanceof HTMLCanvasElement
      && getComputedStyle(canvas).opacity === '1'
      && canvas.width > 0 && canvas.height > 0
      && (window.__cinconArms?.renderFrames ?? 0) >= 3;
  }, null, { polling: 100, timeout: 12000 });
  const armsLayer = await page.evaluate(() => {
    const arms = document.querySelector('#cincon-arms-canvas');
    const game = document.querySelector('#cincon-game');
    const otherCanvases = Array.from(document.querySelectorAll('canvas'))
      .filter((canvas) => canvas !== arms)
      .map((canvas) => ({ id: canvas.id || '(unnamed)', zIndex: getComputedStyle(canvas).zIndex }));
    return {
      zIndex: arms ? getComputedStyle(arms).zIndex : 'missing',
      gameZIndex: game ? getComputedStyle(game).zIndex : 'missing',
      otherCanvases
    };
  });
  if (Number(armsLayer.zIndex) < 45 || Number(armsLayer.zIndex) >= Number(armsLayer.gameZIndex)) {
    throw new Error('First-person arms must layer over the opponent canvas but under the action panel: ' + JSON.stringify(armsLayer));
  }
  const armsVisibility = await page.evaluate(() => {
    const canvas = document.querySelector('#cincon-arms-canvas');
    const rect = canvas?.getBoundingClientRect();
    return {
      opacity: canvas instanceof HTMLCanvasElement ? getComputedStyle(canvas).opacity : 'missing',
      width: canvas instanceof HTMLCanvasElement ? canvas.width : 0,
      height: canvas instanceof HTMLCanvasElement ? canvas.height : 0,
      cssWidth: rect?.width ?? 0,
      cssHeight: rect?.height ?? 0,
      renderFrames: window.__cinconArms?.renderFrames ?? 0,
      rendering: window.__cinconArms?.rendering ?? false,
      facePhase: window.nobody?.durum?.evre ?? 'unknown'
    };
  });
  if (armsVisibility.opacity !== '1' || armsVisibility.cssWidth < 100 || armsVisibility.cssHeight < 100 || armsVisibility.renderFrames < 3) {
    throw new Error('First-person boxing guard did not become visible on the normal startup path: ' + JSON.stringify(armsVisibility));
  }
  let firstPersonScreenshot = 'SKIPPED';
  const armPixelCoverage = await page.evaluate(() => window.__cinconArms?.samplePixelCoverage?.() ?? null);
  if (!armPixelCoverage || armPixelCoverage.visiblePixels < 80 ||
      armPixelCoverage.leftVisiblePixels < 20 || armPixelCoverage.rightVisiblePixels < 20 ||
      armPixelCoverage.maxAlpha < 24) {
    throw new Error('The arms canvas is active but does not contain visible hand/arm pixels on both sides: ' + JSON.stringify(armPixelCoverage));
  }
  const guardState = await page.evaluate(() => ({
    mode: window.__cinconArms?.guardMode ?? 'missing',
    left: window.__cinconArms?.guardLeftNdc ?? null,
    right: window.__cinconArms?.guardRightNdc ?? null,
    leftShoulder: window.__cinconArms?.guardLeftShoulderNdc ?? null,
    rightShoulder: window.__cinconArms?.guardRightShoulderNdc ?? null,
    leftElbow: window.__cinconArms?.guardLeftElbowNdc ?? null,
    rightElbow: window.__cinconArms?.guardRightElbowNdc ?? null,
    leftElbowAngle: window.__cinconArms?.guardLeftElbowAngle ?? null,
    rightElbowAngle: window.__cinconArms?.guardRightElbowAngle ?? null,
    leftFistAlignmentDeg: window.__cinconArms?.guardLeftFistAlignmentDeg ?? null,
    rightFistAlignmentDeg: window.__cinconArms?.guardRightFistAlignmentDeg ?? null,
    leftTarget: window.__cinconArms?.guardLeftTargetNdc ?? null,
    rightTarget: window.__cinconArms?.guardRightTargetNdc ?? null,
    leftTip: window.__cinconArms?.guardLeftTipNdc ?? null,
    rightTip: window.__cinconArms?.guardRightTipNdc ?? null,
    leftControl: window.__cinconArms?.guardLeftControlNdc ?? null,
    rightControl: window.__cinconArms?.guardRightControlNdc ?? null,
    leftWristBase: window.__cinconArms?.guardLeftWristBaseNdc ?? null,
    rightWristBase: window.__cinconArms?.guardRightWristBaseNdc ?? null,
    fistCurl: window.__cinconArms?.guardFistCurl ?? 0,
    reachFallback: window.__cinconArms?.guardReachFallback ?? true
  }));
  const validGuardPoint = (point) => Array.isArray(point) && point.length === 3 &&
    point.every(Number.isFinite) && Math.abs(point[0]) < 1 && Math.abs(point[1]) < 1 &&
    point[2] >= 0 && point[2] <= 1;
  const correctSides = validGuardPoint(guardState.leftShoulder) && validGuardPoint(guardState.rightShoulder) &&
    validGuardPoint(guardState.leftElbow) && validGuardPoint(guardState.rightElbow) &&
    guardState.leftShoulder[0] < -0.05 && guardState.left[0] < -0.12 &&
    guardState.rightShoulder[0] > 0.05 && guardState.right[0] > 0.12;
  // A boxing guard tucks elbows toward the ribs. They must remain distinct,
  // inside their own shoulder line and on their own side of the centreline.
  const tuckedElbows = guardState.leftShoulder[0] < guardState.leftElbow[0] &&
    guardState.leftElbow[0] < -0.01 &&
    guardState.rightShoulder[0] > guardState.rightElbow[0] &&
    guardState.rightElbow[0] > 0.01 &&
    guardState.leftElbow[0] < guardState.rightElbow[0] - 0.04 &&
    guardState.leftShoulder[1] < -0.25 && guardState.rightShoulder[1] < -0.25 &&
    guardState.left[0] > guardState.leftShoulder[0] &&
    guardState.right[0] < guardState.rightShoulder[0] &&
    guardState.left[0] < -0.10 && guardState.right[0] > 0.10 &&
    guardState.leftElbow[1] < guardState.left[1] - 0.08 &&
    guardState.rightElbow[1] < guardState.right[1] - 0.08;
  const naturalElbows = [guardState.leftElbowAngle, guardState.rightElbowAngle]
    .every((angle) => Number.isFinite(angle) && angle >= 25 && angle <= 155);
  const alignedFists = [guardState.leftFistAlignmentDeg, guardState.rightFistAlignmentDeg]
    .every((angle) => Number.isFinite(angle) && angle <= 12);
  if (guardState.mode !== 'boxer' || !validGuardPoint(guardState.left) || !validGuardPoint(guardState.right) ||
      !correctSides || !tuckedElbows || !naturalElbows || !alignedFists ||
      guardState.fistCurl < 0.9 || guardState.reachFallback) {
    throw new Error('First-person boxing guard must keep fists on their own sides, elbows tucked but separated, bend both elbows and align fists with forearms: ' + JSON.stringify(guardState));
  }

  const animationCases = [
    ['left', 'L', 'left:L'], ['right', 'R', 'right:R'], ['slap', 'L', 'slap:L'],
    ['kick', 'R', 'kick:R'], ['head', 'L', 'head:L'], ['nose', 'R', 'nose:R']
  ];
  const animationReports = [];
  for (const [move, side, expected] of animationCases) {
    await page.evaluate(([m, selectedSide]) => {
      const state = window.__cinconArms;
      if (!state?.hitTest) throw new Error('Arms hitTest hook is unavailable.');
      state.hitTest(m, selectedSide, () => { if (window.__cinconArms) window.__cinconArms.impactFired = true; });
    }, [move, side]);
    await page.waitForFunction((value) => window.__cinconArms?.lastMove === value, expected, { polling: 100, timeout: 5000 });
    try {
      await page.waitForFunction(() => {
        const state = window.__cinconArms;
        return (state?.animationFrames ?? 0) >= 3 && (state?.poseDelta ?? 0) > 0.0001 && (state?.animationProgress ?? 0) > 0.005;
      }, null, { polling: 100, timeout: 8000 });
    } catch (error) {
      const poseState = await page.evaluate(() => ({
        lastMove: window.__cinconArms?.lastMove,
        activeClip: window.__cinconArms?.activeClip,
        animationState: window.__cinconArms?.animationState,
        clipCompleted: window.__cinconArms?.clipCompleted,
        recoveryComplete: window.__cinconArms?.recoveryComplete,
        recoveryProgress: window.__cinconArms?.recoveryProgress,
        restPoseError: window.__cinconArms?.restPoseError,
        animationFrames: window.__cinconArms?.animationFrames,
        poseDelta: window.__cinconArms?.poseDelta,
        renderFrames: window.__cinconArms?.renderFrames,
        rendering: window.__cinconArms?.rendering,
        renderLoopRestarts: window.__cinconArms?.renderLoopRestarts,
        fallbackFrameCount: window.__cinconArms?.fallbackFrameCount,
        lastFrameScheduler: window.__cinconArms?.lastFrameScheduler,
        renderStallRecoveries: window.__cinconArms?.renderStallRecoveries,
        lastRenderAt: window.__cinconArms?.lastRenderAt,
        opacity: document.querySelector('#cincon-arms-canvas')?.style.opacity,
        visibility: document.visibilityState,
        webglContextLost: (() => { const canvas = document.querySelector('#cincon-arms-canvas'); const gl = canvas?.getContext('webgl2'); return gl?.isContextLost() ?? null; })()
      }));
      throw new Error('Arm pose did not advance after hit: ' + JSON.stringify(poseState) + '; ' + String(error));
    }
    try {
      await page.waitForFunction(() => {
        const state = window.__cinconArms;
        return Boolean(state?.impactFired) && Math.abs(state?.impactError ?? 99) <= 0.08 && Math.abs(state?.impactAnimationError ?? 99) <= 0.08;
      }, null, { polling: 100, timeout: 5000 });
    } catch (error) {
      const state = await page.evaluate(() => ({
        lastMove: window.__cinconArms?.lastMove,
        activeClip: window.__cinconArms?.activeClip,
        animationFrames: window.__cinconArms?.animationFrames,
        poseDelta: window.__cinconArms?.poseDelta,
        animationProgress: window.__cinconArms?.animationProgress,
        impactFired: window.__cinconArms?.impactFired,
        impactExpected: window.__cinconArms?.impactExpected,
        impactActual: window.__cinconArms?.impactActual,
        impactError: window.__cinconArms?.impactError,
        impactAnimationActual: window.__cinconArms?.impactAnimationActual,
        impactAnimationError: window.__cinconArms?.impactAnimationError,
        impactSource: window.__cinconArms?.impactSource,
        renderStallRecoveries: window.__cinconArms?.renderStallRecoveries,
        lastRenderAt: window.__cinconArms?.lastRenderAt
      }));
      const canvasState = await page.evaluate(() => ({ opacity: document.querySelector('#cincon-arms-canvas')?.style.opacity ?? 'missing', rendering: window.__cinconArms?.rendering, renderFrames: window.__cinconArms?.renderFrames, visibility: document.visibilityState }));
      throw new Error('Impact contact assertion failed for ' + expected + ': ' + JSON.stringify({ state, canvasState, pageErrors, diagnostics: diagnostics.slice(-30) }) + '; ' + String(error));
    }
    try {
      await page.waitForFunction((value) => {
        const state = window.__cinconArms;
        return state?.lastMove === value && state.animationState === 'idle' && state.clipCompleted === true && state.recoveryComplete === true && (state.recoveryProgress ?? 0) >= 1;
      }, expected, { polling: 100, timeout: 7000 });
    } catch (error) {
      const lifecycle = await page.evaluate(() => ({
        lastMove: window.__cinconArms?.lastMove,
        clip: window.__cinconArms?.activeClip,
        state: window.__cinconArms?.animationState,
        frames: window.__cinconArms?.animationFrames,
        progress: window.__cinconArms?.animationProgress,
        clipCompleted: window.__cinconArms?.clipCompleted,
        recoveryComplete: window.__cinconArms?.recoveryComplete,
        recoveryProgress: window.__cinconArms?.recoveryProgress,
        restPoseError: window.__cinconArms?.restPoseError,
        renderFrames: window.__cinconArms?.renderFrames,
        fallbackFrameCount: window.__cinconArms?.fallbackFrameCount,
        scheduler: window.__cinconArms?.lastFrameScheduler
      }));
      throw new Error('Full strike/recovery lifecycle did not complete for ' + expected + ': ' + JSON.stringify(lifecycle) + '; ' + String(error));
    }
    const lifecycle = await page.evaluate(() => ({
      state: window.__cinconArms?.animationState ?? 'unknown',
      frames: window.__cinconArms?.animationFrames ?? 0,
      progress: window.__cinconArms?.animationProgress ?? 0,
      clipCompleted: window.__cinconArms?.clipCompleted ?? false,
      recoveryComplete: window.__cinconArms?.recoveryComplete ?? false,
      recoveryProgress: window.__cinconArms?.recoveryProgress ?? 0,
      restPoseError: window.__cinconArms?.restPoseError ?? Infinity
    }));
    if (lifecycle.frames < 12 || lifecycle.progress < 0.999 || !lifecycle.clipCompleted || !lifecycle.recoveryComplete || lifecycle.recoveryProgress < 1 || lifecycle.restPoseError > 0.0001) {
      throw new Error('Strike/recovery quality gate failed for ' + expected + ': ' + JSON.stringify(lifecycle));
    }
    animationReports.push(await page.evaluate(() => ({
      clip: window.__cinconArms?.activeClip ?? 'unknown',
      frames: window.__cinconArms?.animationFrames ?? 0,
      poseDelta: window.__cinconArms?.poseDelta ?? 0,
      progress: window.__cinconArms?.animationProgress ?? 0,
      impactFired: window.__cinconArms?.impactFired ?? false,
      impactExpected: window.__cinconArms?.impactExpected ?? null,
      impactActual: window.__cinconArms?.impactActual ?? null,
      impactError: window.__cinconArms?.impactError ?? null,
      impactAnimationActual: window.__cinconArms?.impactAnimationActual ?? null,
      impactAnimationError: window.__cinconArms?.impactAnimationError ?? null,
      impactSource: window.__cinconArms?.impactSource ?? 'unknown',
      animationState: window.__cinconArms?.animationState ?? 'unknown',
      clipCompleted: window.__cinconArms?.clipCompleted ?? false,
      recoveryComplete: window.__cinconArms?.recoveryComplete ?? false,
      recoveryProgress: window.__cinconArms?.recoveryProgress ?? 0,
      restPoseError: window.__cinconArms?.restPoseError ?? null,
      fallbackFrameCount: window.__cinconArms?.fallbackFrameCount ?? 0,
      lastFrameScheduler: window.__cinconArms?.lastFrameScheduler ?? 'unknown'
    })));
  }

  await page.waitForFunction(() => Boolean(window.nobody?.durum), null, { polling: 100, timeout: 30000 });
  const gpu = await page.evaluate(() => Boolean(navigator.gpu));
  let phase = await page.evaluate(() => window.nobody?.durum?.evre ?? 'unknown');
  const gpuError = await page.evaluate(() => document.documentElement.dataset.cinconGpuError ?? null);
  // Keep the hand-only test independent, but give the full Nobody face pipeline
  // a bounded opportunity to reach its interactive phase before reporting integration.
  if (gpu && phase !== 'isik') {
    try {
      await page.waitForFunction(() => {
        const value = window.nobody?.durum?.evre ?? '';
        return value === 'isik' || ['bozuldu', 'acilmadi', 'yok', 'kapali', 'guvensiz'].includes(value);
      }, null, { polling: 100, timeout: 125000 });
    } catch {}
    phase = await page.evaluate(() => window.nobody?.durum?.evre ?? 'unknown');
  }
  const workerProgress = await Promise.all(workerContexts.map(async (worker, index) => {
    try {
      const state = await worker.evaluate(() => ({
        marks: performance.getEntriesByType('mark').map((entry) => entry.name).filter((name) => name.startsWith('an ') || name.startsWith('cincon:startup:') || name.startsWith('cincon:wait:') || name.startsWith('cincon:giysi:')),
        now: Math.round(performance.now()),
        errors: performance.getEntriesByType('measure').map((entry) => entry.name)
      }));
      return { index, url: worker.url(), ...state };
    } catch (error) {
      return { index, url: worker.url(), error: String(error) };
    }
  }));
  const faceState = await page.evaluate(() => ({
    phase: window.nobody?.durum?.evre ?? 'unknown',
    timings: window.nobody?.durum?.sure ?? {},
    loaded: window.nobody?.durum?.yuklenen ?? {},
    gpuError: document.documentElement.dataset.cinconGpuError ?? null
  }));

  // Capture after the face pipeline's bounded ready wait, not during the silhouette phase.
  try {
    await page.evaluate(() => document.fonts?.ready);
    await captureCdpScreenshot(path.join(upstream, 'cincon-viewmodel-first-person.png'));
    firstPersonScreenshot = 'CAPTURED_AFTER_FACE_WAIT:' + faceState.phase;
  } catch (error) {
    diagnostics.push('FIRST_PERSON_SCREENSHOT=SKIPPED:' + faceState.phase + ':' + String(error));
  }

  let uiHitState = null;
  let integrationResult = 'SKIPPED: face did not reach the interactive phase';
  if (phase === 'isik') {
    await page.waitForFunction(() => {
      const status = document.querySelector('#cg-status')?.textContent ?? '';
      const buttons = Array.from(document.querySelectorAll('#cg-buttons button'));
      const canvas = document.querySelector('#cincon-arms-canvas');
      return /OYUN HAZIR/.test(status)
        && buttons.length === 6
        && buttons.every((button) => !button.disabled)
        && canvas instanceof HTMLCanvasElement
        && getComputedStyle(canvas).opacity === '1';
    }, null, { polling: 100, timeout: 150000 });
    await page.evaluate(() => {
      const api = window.nobody;
      if (!api) throw new Error('Nobody API unavailable for contact-sync probe.');
      const original = api.cagri.bind(api);
      api.cagri = (name, ...args) => {
        if (name === 'cinconDarbe') {
          const state = window.__cinconArms;
          if (state) {
            state.faceHitCalls = (state.faceHitCalls ?? 0) + 1;
            if (!state.impactFired) state.faceHitBeforeContact = (state.faceHitBeforeContact ?? 0) + 1;
          }
        }
        return original(name, ...args);
      };
    });
    // First action is a real click on the production right-panel button; verify
    // that it starts an on-screen 3D fist, not just the emoji reaction.
    const renderFramesBeforeUiHit = await page.evaluate(() => window.__cinconArms?.renderFrames ?? 0);
    await page.locator('#cg-buttons [data-action="left"]').click({ force: true });
    await page.waitForFunction(() => window.__cinconArms?.lastMove === 'left:L'
      && window.__cinconArms?.animationState === 'playing'
      && (window.__cinconArms?.animationFrames ?? 0) >= 2, null, { polling: 100, timeout: 8000 });
    uiHitState = await page.evaluate(() => ({
      game: {
        ready: Array.from(document.querySelectorAll('#cg-buttons button')).some((button) => !button.disabled),
        handsReady: window.__cinconArms?.state === 'ready',
        canvasOpacity: document.querySelector('#cincon-arms-canvas') instanceof HTMLCanvasElement
          ? getComputedStyle(document.querySelector('#cincon-arms-canvas')).opacity
          : 'missing',
        status: document.querySelector('#cg-status')?.textContent ?? ''
      },
      lastMove: window.__cinconArms?.lastMove ?? '',
      animationState: window.__cinconArms?.animationState ?? 'unknown',
      renderFrames: window.__cinconArms?.renderFrames ?? 0,
      opacity: document.querySelector('#cincon-arms-canvas') instanceof HTMLCanvasElement
        ? getComputedStyle(document.querySelector('#cincon-arms-canvas')).opacity
        : 'missing'
    }));
    if (!uiHitState.game?.handsReady || uiHitState.game.canvasOpacity !== '1' || uiHitState.opacity !== '1'
      || uiHitState.animationState !== 'playing' || uiHitState.renderFrames <= renderFramesBeforeUiHit) {
      throw new Error('Right-panel button did not produce a visible 3D fist animation: ' + JSON.stringify(uiHitState));
    }
    for (let i = 1; i < buttonCount; i++) {
      await page.locator('#cg-buttons button').nth(i).click({ force: true });
      const expectedCount = String(i + 1);
      await page.waitForFunction((n) => document.querySelector('#cg-count')?.textContent === n, expectedCount, { polling: 100, timeout: 15000 });
      await page.waitForFunction(
        (value) => window.__cinconArms?.lastMove === value,
        ['left:L','right:R','slap:L','kick:R','head:L','nose:R'][i],
        { polling: 100, timeout: 5000 }
      );
    }
    const contactProbe = await page.evaluate(() => ({
      calls: window.__cinconArms?.faceHitCalls ?? 0,
      early: window.__cinconArms?.faceHitBeforeContact ?? 0
    }));
    if (contactProbe.calls !== buttonCount || contactProbe.early !== 0) {
      throw new Error('Face hit timing mismatch: ' + JSON.stringify(contactProbe));
    }
    const beforeReaction = await page.evaluate(() => window.nobody.cagri('cinconTepki'));
    await page.evaluate(() => window.nobody.cagri('cinconDarbe', 'yanak', 'L', 0.9));
    await page.waitForFunction(async (before) => {
      const after = await window.nobody.cagri('cinconTepki');
      const muscleDelta = Math.max(0, ...after.muscles.map((value, index) => Math.abs(value - (before.muscles[index] ?? 0))));
      return after.reactionCount > before.reactionCount
        && after.lastReaction?.ad === 'saplak'
        && after.stress >= before.stress + 8
        && muscleDelta >= 0.01;
    }, beforeReaction, { polling: 100, timeout: 8000 });
    const afterReaction = await page.evaluate(() => window.nobody.cagri('cinconTepki'));
    const muscleDelta = Math.max(0, ...afterReaction.muscles.map((value, index) => Math.abs(value - (beforeReaction.muscles[index] ?? 0))));
    if (afterReaction.reactionCount <= beforeReaction.reactionCount || afterReaction.lastReaction?.ad !== 'saplak'
      || afterReaction.stress < beforeReaction.stress + 8 || muscleDelta < 0.01) {
      throw new Error('Nobody Huy did not produce a measurable face reaction: ' + JSON.stringify({ before: beforeReaction, after: afterReaction, muscleDelta }));
    }
    integrationResult = JSON.stringify({
      result: 'PASS: six UI hits reached Nobody after arm contact; one direct hit changed the live Huy face state',
      uiHitCalls: contactProbe.calls,
      earlyHitCalls: contactProbe.early,
      before: { stress: beforeReaction.stress, head: beforeReaction.head, jaw: beforeReaction.jaw },
      after: { stress: afterReaction.stress, head: afterReaction.head, jaw: afterReaction.jaw, reaction: afterReaction.lastReaction },
      muscleDelta
    });
  } else {
    // Even when the face renderer is still in silhouette/loading, the player's 3D
    // hands and first-person strike animation must remain fully playable.
    const firstButton = page.locator('#cg-buttons [data-action="left"]');
    if (await firstButton.isDisabled()) {
      throw new Error('3D boxing button stayed disabled while the independent hand rig was ready. Status=' +
        await page.locator('#cg-status').textContent());
    }
    const buttonProbe = await page.evaluate(() => {
      const button = document.querySelector('#cg-buttons [data-action="left"]');
      if (!(button instanceof HTMLButtonElement)) return { missing: true };
      const rect = button.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const ancestors = [];
      let node = button;
      while (node && ancestors.length < 7) {
        const style = getComputedStyle(node);
        const r = node.getBoundingClientRect();
        ancestors.push({
          tag: node.tagName, id: node.id, className: typeof node.className === 'string' ? node.className : '',
          display: style.display, visibility: style.visibility, opacity: style.opacity,
          pointerEvents: style.pointerEvents, zIndex: style.zIndex,
          position: style.position, transform: style.transform,
          rect: [r.left, r.top, r.width, r.height].map(v => +v.toFixed(1))
        });
        node = node.parentElement;
      }
      return {
        disabled: button.disabled,
        rect: [rect.left, rect.top, rect.width, rect.height].map(v => +v.toFixed(1)),
        viewport: [innerWidth, innerHeight],
        center: [x, y],
        topAtCenter: document.elementsFromPoint(x, y).slice(0, 8).map(el => ({
          tag: el.tagName, id: el.id, className: typeof el.className === 'string' ? el.className : '',
          pointerEvents: getComputedStyle(el).pointerEvents, zIndex: getComputedStyle(el).zIndex
        })),
        ancestors
      };
    });
    const framesBefore = await page.evaluate(() => window.__cinconArms?.renderFrames ?? 0);
    try {
      await firstButton.click({ force: true, timeout: 10000 });
    } catch (error) {
      throw new Error('Visible first-person attack button could not be clicked: ' + JSON.stringify(buttonProbe) + '; ' + String(error));
    }
    await page.waitForFunction(() =>
      window.__cinconArms?.lastMove === 'left:L' &&
      window.__cinconArms?.animationState === 'playing' &&
      (window.__cinconArms?.animationFrames ?? 0) >= 2,
      null, { polling: 100, timeout: 8000 });
    await page.waitForFunction(() => document.querySelector('#cg-count')?.textContent === '1',
      null, { polling: 100, timeout: 8000 });
    uiHitState = await page.evaluate(() => ({
      lastMove: window.__cinconArms?.lastMove ?? '',
      animationState: window.__cinconArms?.animationState ?? 'unknown',
      renderFrames: window.__cinconArms?.renderFrames ?? 0,
      opacity: document.querySelector('#cincon-arms-canvas') instanceof HTMLCanvasElement
        ? getComputedStyle(document.querySelector('#cincon-arms-canvas')).opacity
        : 'missing',
      counter: document.querySelector('#cg-count')?.textContent ?? 'missing'
    }));
    if (uiHitState.opacity !== '1' || uiHitState.animationState !== 'playing' ||
        uiHitState.renderFrames <= framesBefore || uiHitState.counter !== '1') {
      throw new Error('3D first-person strike did not play while face was loading: ' + JSON.stringify(uiHitState));
    }
    integrationResult = 'PASS: visible first-person UI strike plays independently; face integration skipped because phase=' +
      phase + ', WebGPU=' + (gpu ? 'available' : 'unavailable');
  }

  const renderedFrameCount = await page.evaluate(() => window.__cinconArms?.renderFrames ?? 0);
  if (pageErrors.length) throw new Error('Browser page errors: ' + JSON.stringify(pageErrors));
  try {
    await captureCdpScreenshot(path.join(upstream, 'cincon-browser-smoke.png'));
    diagnostics.push('SCREENSHOT=CAPTURED');
  } catch (error) {
    diagnostics.push('SCREENSHOT=SKIPPED:' + String(error));
  }

  report = [
    'UI_SMOKE=PASS',
    'BUTTONS=' + buttonCount,
    'PANEL_LAYOUT=' + JSON.stringify(panelLayout),
    'ACTIVE_ARMS_MODEL=' + (isLegacyFpsArms ? 'PURPOSE_BUILT_FPS_ARMS' : armsInfo.debug?.modelMode),
    'ARMS_MODEL=READY',
    'ARMS_MESH_QUALITY=' + JSON.stringify(armsMeshes.map(({ name, vertices, triangles, skeletonJoints, materialMaps }) => ({ name, vertices, triangles, skeletonJoints, materialMaps }))),
    'ARMS_DEBUG=' + JSON.stringify(armsInfo.debug || {}),
    'ARMS_RENDER_FRAMES=' + renderedFrameCount,
    'ARMS_VISIBILITY=' + JSON.stringify(armsVisibility),
    'ARMS_LAYER=' + JSON.stringify(armsLayer),
    'ARMS_PIXEL_COVERAGE=' + JSON.stringify(armPixelCoverage),
    'FIRST_PERSON_SCREENSHOT=' + firstPersonScreenshot,
    'BOXER_GUARD=' + JSON.stringify(guardState),
    'ARMS_FRAMING=FIT',
    'ANIMATIONS=6/6',
    'PANEL_BUTTON_3D_HIT=' + JSON.stringify(uiHitState),
    'ANIMATION_POSES=' + JSON.stringify(animationReports),
    'WEBGPU=' + (gpu ? 'AVAILABLE' : 'UNAVAILABLE'),
    'PHASE=' + phase,
    'FACE_STAGE_TIMES=' + JSON.stringify(faceState),
    'GPU_ERROR=' + JSON.stringify(gpuError),
    'WORKER_PROGRESS=' + JSON.stringify(workerProgress),
    'FACE_INTEGRATION=' + integrationResult,
    'PAGE_ERRORS=' + JSON.stringify(pageErrors),
    'DIAGNOSTICS=' + JSON.stringify(diagnostics.slice(-80))
  ].join('\n') + '\n';
  await fs.writeFile(reportPath, report, 'utf8');
  console.log(report);
  if (pageErrors.length) console.log('Browser page errors:', pageErrors);
} catch (error) {
  let failureSnapshot = null;
  if (page) {
    try {
      failureSnapshot = await page.evaluate(() => ({
        location: location.href,
        phase: window.nobody?.durum?.evre ?? 'unknown',
        arms: window.__cinconArms ? {
          state: window.__cinconArms.state,
          lastMove: window.__cinconArms.lastMove,
          activeClip: window.__cinconArms.activeClip,
          animationFrames: window.__cinconArms.animationFrames,
          animationProgress: window.__cinconArms.animationProgress,
          poseDelta: window.__cinconArms.poseDelta,
          renderFrames: window.__cinconArms.renderFrames,
          fallbackFrameCount: window.__cinconArms.fallbackFrameCount,
          lastFrameScheduler: window.__cinconArms.lastFrameScheduler,
          renderStallRecoveries: window.__cinconArms.renderStallRecoveries,
          webglContextLost: (() => { const canvas = document.querySelector('#cincon-arms-canvas'); const gl = canvas?.getContext('webgl2'); return gl?.isContextLost() ?? null; })()
        } : null,
        visibility: document.visibilityState
      }));
    } catch (snapshotError) { failureSnapshot = { error: String(snapshotError) }; }
    try { await captureCdpScreenshot(path.join(upstream, 'cincon-browser-smoke.png')); }
    catch (screenshotError) { failureSnapshot = { ...failureSnapshot, screenshotError: String(screenshotError) }; }
  }
  report = 'BROWSER_TEST=FAILED\n' + JSON.stringify({ failureSnapshot }) + '\n' + String(error && error.stack ? error.stack : error) + '\n';
  await fs.writeFile(reportPath, report, 'utf8');
  console.error(report);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill('SIGTERM');
}

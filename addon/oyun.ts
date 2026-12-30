import { cinconEllerKur } from './eller.ts';

export {};

type Side = 'L' | 'R';
type HitId = 'left' | 'right' | 'slap' | 'kick' | 'head' | 'nose';
type Hit = {
  id: HitId;
  title: string;
  key: string;
  icon: string;
  region: 'yanak' | 'kulak' | 'burunucu' | 'cene' | 'alin';
  side: Side | 'alternate';
  force: number;
};

type NobodyApi = {
  durum: { evre: string };
  cagri: (name: string, ...args: unknown[]) => Promise<unknown>;
};

declare global {
  interface Window {
    nobody?: NobodyApi;
  }
}

const HITS: Hit[] = [
  { id: 'left', title: 'Sol yumruk', key: 'A', icon: '👊', region: 'yanak', side: 'L', force: 0.9 },
  { id: 'right', title: 'Sağ yumruk', key: 'S', icon: '👊', region: 'yanak', side: 'R', force: 0.9 },
  { id: 'slap', title: 'Tokat', key: 'D', icon: '✋', region: 'kulak', side: 'alternate', force: 0.82 },
  { id: 'kick', title: 'Tekme · çene', key: 'F', icon: '🦶', region: 'cene', side: 'alternate', force: 1 },
  { id: 'head', title: 'Alın darbesi', key: 'G', icon: '💥', region: 'alin', side: 'alternate', force: 0.86 },
  { id: 'nose', title: 'Burun yumruğu', key: 'H', icon: '👊', region: 'burunucu', side: 'alternate', force: 0.78 }
];

const STYLE = [
  '#cincon-game{position:fixed;inset:0;z-index:50;pointer-events:none;color:#f6e7c2;font-family:system-ui,sans-serif;text-shadow:0 1px 2px #000}',
  '#cincon-game *{box-sizing:border-box}',
  '#cg-panel{position:absolute;z-index:60;left:auto;right:clamp(40px,3.5vw,64px);top:calc(50% + 52px);bottom:auto;transform:translateY(-50%);box-sizing:border-box;width:min(210px,calc(100vw - 88px));max-width:calc(100vw - 88px);max-height:calc(100vh - 24px);overflow-y:auto;padding:11px;border:1px solid #d0ab5b;border-top:3px solid #b5122b;border-radius:10px;background:#171115ee;pointer-events:auto}',
  '#cg-buttons{display:grid;grid-template-columns:1fr 1fr;gap:7px}',
  '#cg-panel button{min-height:54px;border:1px solid #c6a04d88;border-radius:7px;background:#302126;color:#fff1d3;font:700 12px system-ui;cursor:pointer;position:relative}',
  '#cg-panel button:hover{border-color:#edcf7b;background:#562535}',
  '#cg-panel button:active{transform:translateY(2px)}',
  '#cg-panel button:disabled{opacity:.42;cursor:not-allowed;filter:grayscale(.45)}',
  '#cg-panel button .cg-icon{display:block;font-size:21px}',
  '#cg-status{margin:9px 2px 1px;text-align:center;font-size:10px;color:#d2c3a8;min-height:28px;overflow-wrap:anywhere;max-height:68px;overflow:auto}',
  '#cg-status.ready{color:#efd37d}#cg-status.error{color:#ff9a9a}',
  '#cg-panel #cg-status .cg-retry{display:block;min-height:25px;margin:6px auto 0;padding:3px 10px;border-color:#d18f79;background:#48242a;font-size:10px}',
  '#cg-hitfx{position:absolute;left:50%;top:42%;width:82px;height:82px;border:2px solid rgba(238,195,99,.88);border-radius:50%;box-shadow:0 0 26px rgba(238,195,99,.30);opacity:0;transform:translate(-50%,-50%) scale(.32);pointer-events:none}',
  '#cg-hitfx.play{animation:cg-impact .34s ease-out}',
  '@keyframes cg-impact{0%{opacity:0;transform:translate(-50%,-50%) scale(.32)}24%{opacity:.85}100%{opacity:0;transform:translate(-50%,-50%) scale(1.5)}}',
  /* The upstream sound toggle must stay above the game overlay. */
  '#ui #ses{z-index:100;pointer-events:auto;opacity:.85}',
  '@media(max-width:700px){#cg-panel{top:auto;bottom:8px;left:50%;right:auto;transform:translateX(-50%);width:min(96vw,430px);padding:8px}#cg-buttons{grid-template-columns:repeat(3,1fr);gap:5px}#cg-panel button{min-height:48px;font-size:10px}}'
].join('\n');

function mount(api: NobodyApi): void {
  if (document.getElementById('cincon-game')) return;

  const style = document.createElement('style');
  style.id = 'cincon-style';
  style.textContent = STYLE;
  document.head.append(style);

  const root = document.createElement('div');
  root.id = 'cincon-game';
  // Keep the hidden hit counter for the automated browser test; do not show score/combo HUD.
  root.innerHTML =
    '<div id="cg-stats" hidden aria-hidden="true"><span id="cg-count">0</span></div>' +
    '<div id="cg-panel"><div id="cg-buttons"></div><div id="cg-status">Cincon hazırlanıyor…</div></div>' +
    '<div id="cg-hitfx"></div>';
  document.body.append(root);

  const buttons = root.querySelector('#cg-buttons') as HTMLDivElement;
  const status = root.querySelector('#cg-status') as HTMLDivElement;
  type HandsController = { hit: (move: HitId, side: Side, onImpact?: () => void) => void; visible: (show: boolean) => void; dispose: () => void };
  let hands: HandsController | null = null;
  let handsLoading = false;
  let handsFailed = false;
  const countEl = root.querySelector('#cg-count') as HTMLSpanElement;
  const hitFx = root.querySelector('#cg-hitfx') as HTMLDivElement;

  let count = 0;
  let nextSide: Side = 'L';
  let busy = false;
  let ready = false;
  const syncButtons = (): void => {
    for (const button of Array.from(buttons.querySelectorAll('button'))) {
      button.disabled = !hands || handsFailed || busy;
      button.setAttribute('aria-disabled', button.disabled ? 'true' : 'false');
    }
  };
  const loadHands = async (): Promise<void> => {
    if (handsLoading || hands) return;
    handsLoading = true;
    try {
      const controller = await cinconEllerKur(root);
      hands = controller;
      if (window.__cinconArms) window.__cinconArms.hitTest = (move, side, onImpact) => controller.hit(move, side, onImpact);
      // The first-person guard is an independent WebGL overlay. Reveal it as soon
      // as the rig is loaded; do not wait for the face renderer's later "isik" state.
      controller.visible(true);
      status.textContent = ready ? 'OYUN HAZIR · 3D BOKS GARDI AKTIF' : '3D BOKS GARDI HAZIR · KARAKTER YÜKLENİYOR';
      status.className = 'ready';
      syncButtons();
    } catch (error) {
      handsFailed = true;
      const detail = error instanceof Error ? error.message : String(error);
      const stage = window.__cinconArms?.stage ?? 'unknown-stage';
      status.replaceChildren();
      const message = document.createElement('span');
      message.textContent = '3D ELLER YÜKLENEMEDİ · ' + stage;
      const reason = document.createElement('small');
      reason.textContent = detail.slice(0, 180);
      reason.style.cssText = 'display:block;margin-top:4px;font-size:9px;line-height:1.35;color:#ffd0c8;overflow-wrap:anywhere';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'cg-retry';
      retry.textContent = 'Yeniden dene';
      retry.addEventListener('click', () => {
        if (handsLoading) return;
        handsFailed = false;
        status.textContent = '3D ELLER TEKRAR YÜKLENİYOR…';
        status.className = 'ready';
        status.title = '';
        syncButtons();
        void loadHands();
      });
      status.append(message, reason, retry);
      status.title = stage + ': ' + detail;
      status.className = 'error';
      document.documentElement.dataset.cinconArmsLoadError = stage + ': ' + detail;
      console.error('[CINCON_ARMS_LOAD]', stage, error);
      syncButtons();
    } finally {
      handsLoading = false;
      // Recompute button state after the loading flag clears; otherwise the buttons
      // remain disabled even though the 3D fist controller is already ready.
      syncButtons();
    }
  };

  const doHit = async (hit: Hit): Promise<void> => {
    if (busy) return;
    // Never send a face-only hit and show only an emoji when the visible fist rig
    // is missing. This was the misleading fallback users experienced.
    if (!hands) {
      status.textContent = handsLoading
        ? '3D ELLER YÜKLENİYOR · LÜTFEN BEKLE'
        : handsFailed
          ? '3D ELLER HAZIR DEĞİL · SALDIRI DEVRE DIŞI'
          : '3D ELLER BAŞLATILIYOR';
      status.className = handsFailed ? 'error' : 'ready';
      if (!handsLoading && !handsFailed) void loadHands();
      return;
    }
    hands.visible(true);
    busy = true;
    const side = hit.side === 'alternate' ? nextSide : hit.side;
    if (hit.side === 'alternate') nextSide = nextSide === 'L' ? 'R' : 'L';
    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let fallbackTimer = 0;
        const sendFaceHit = (): void => {
          if (settled) return;
          settled = true;
          if (fallbackTimer) window.clearTimeout(fallbackTimer);
          // The first-person strike remains playable while the face/WebGPU scene loads.
          // Facial physics is sent only if the live face API has reached its ready phase.
          if (!ready) { resolve(); return; }
          void api.cagri('cinconDarbe', hit.region, side, hit.force).then(() => resolve(), reject);
        };
        // The 3D movement is the authoritative attack. The face reaction is sent
        // only at its authored impact timestamp; never replace a missing fist by emoji.
        hands!.hit(hit.id, side, sendFaceHit);
      });
      count += 1;
      countEl.textContent = String(count);
      // The actual fist is the strike visual; never replace it with a large emoji.
      hitFx.textContent = '';
      hitFx.classList.remove('play');
      void hitFx.offsetWidth;
      hitFx.classList.add('play');
      status.textContent = ready
        ? hit.title.toLocaleUpperCase('tr-TR') + '!'
        : '3D ' + hit.title.toLocaleUpperCase('tr-TR') + ' · YÜZ MOTORU BEKLENİYOR';
      status.className = 'ready';
    } catch (error) {
      status.textContent = 'Darbe gönderilemedi. Karakteri yeniden yükle.';
      status.className = 'error';
      console.error('Cincon hit failed:', error);
    } finally {
      busy = false;
      syncButtons();
    }
  };

  for (const hit of HITS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.action = hit.id;
    // Keep the action buttons, but remove the visible keyboard-letter hints.
    button.innerHTML = '<span class="cg-icon">' + hit.icon + '</span><span>' + hit.title + '</span>';
    button.addEventListener('click', () => void doHit(hit));
    buttons.append(button);
  }

  const byKey = new Map(HITS.map((hit) => [hit.key.toLowerCase(), hit]));
  window.addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    const hit = byKey.get(event.key.toLowerCase());
    if (!hit) return;
    event.preventDefault();
    void doHit(hit);
  });

  const check = (): void => {
    // Keep the detailed loader failure visible. Previously this 300ms poll replaced
    // the actual stage/error and retry button with a generic "hits stopped" message,
    // hiding the information needed to diagnose a failed WebGL/GLTF load.
    if (handsFailed) {
      syncButtons();
      status.className = 'error';
      return;
    }
    const phase = api.durum.evre;
    if (phase === 'isik') {
      ready = true;
      void loadHands();
      hands?.visible(true);
      if (hands) {
        status.textContent = 'OYUN HAZIR · 3D ELLER GÖRÜNÜR';
        status.className = 'ready';
      } else if (handsFailed) {
        status.textContent = '3D ELLER YÜKLENEMEDİ · VURUŞLAR DURDURULDU';
        status.className = 'error';
      } else {
        status.textContent = 'OYUN HAZIR · 3D ELLER YÜKLENİYOR';
        status.className = 'ready';
      }
      syncButtons();
    } else if (['bozuldu', 'acilmadi', 'yok', 'kapali', 'guvensiz'].includes(phase)) {
      ready = false;
      // Face WebGPU may fail while the independent first-person arm renderer is healthy.
      hands?.visible(true);
      syncButtons();
      const detail = document.documentElement.dataset.cinconGpuError;
      status.textContent = detail
        ? ('3D ELLER AKTİF · YÜZ GPU HATASI: ' + detail.slice(0, 90))
        : '3D ELLER AKTİF · YÜZ MOTORU BAŞLATILAMADI';
      status.title = detail || 'WebGPU yüzü başlatılamadı';
      status.className = 'error';
    } else {
      // Show the player's own guard even while face clothing/maps are still loading.
      hands?.visible(true);
      if (!ready && hands && !handsFailed) {
        status.textContent = '3D BOKS GARDI AKTIF · KARAKTER YÜKLENİYOR';
        status.className = 'ready';
      } else if (!ready && handsFailed) {
        status.textContent = '3D ELLER YÜKLENEMEDİ · VURUŞLAR DEVRE DIŞI';
        status.className = 'error';
      }
    }
  };
  // Preload, reveal and allow first-person strike animation independently of the
  // face-scene startup. Face deformation is added automatically when phase === 'isik'.
  void loadHands();
  check();
  window.setInterval(check, 300);
}

function waitForNobody(): void {
  if (window.nobody) {
    mount(window.nobody);
    return;
  }
  window.setTimeout(waitForNobody, 80);
}

waitForNobody();

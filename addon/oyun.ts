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
  '#cg-panel{position:absolute;z-index:60;right:18px;top:50%;transform:translateY(-50%);width:220px;padding:12px;border:1px solid #d0ab5b;border-top:3px solid #b5122b;border-radius:10px;background:#171115ee;pointer-events:auto}',
  '#cg-buttons{display:grid;grid-template-columns:1fr 1fr;gap:7px}',
  '#cg-panel button{min-height:54px;border:1px solid #c6a04d88;border-radius:7px;background:#302126;color:#fff1d3;font:700 12px system-ui;cursor:pointer;position:relative}',
  '#cg-panel button:hover{border-color:#edcf7b;background:#562535}',
  '#cg-panel button:active{transform:translateY(2px)}',
  '#cg-panel button .cg-icon{display:block;font-size:21px}',
  '#cg-status{margin:9px 2px 1px;text-align:center;font-size:10px;color:#d2c3a8;min-height:28px;overflow-wrap:anywhere;max-height:68px;overflow:auto}',
  '#cg-status.ready{color:#efd37d}#cg-status.error{color:#ff9a9a}',
  '#cg-hitfx{position:absolute;left:50%;top:42%;font-size:80px;opacity:0;pointer-events:none}',
  '#cg-hitfx.play{animation:cg-impact .4s ease-out}',
  '@keyframes cg-impact{0%{opacity:0;transform:scale(.3) rotate(-20deg)}30%{opacity:1;transform:scale(1.2) rotate(8deg)}100%{opacity:0;transform:scale(1.5) rotate(18deg)}}',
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
  const armsDebug = new URLSearchParams(location.search).get('armsDebug') === '1';
  let pendingHit: { move: HitId; side: Side; onImpact: () => void } | null = null;
  let handsFailed = false;
  const countEl = root.querySelector('#cg-count') as HTMLSpanElement;
  const hitFx = root.querySelector('#cg-hitfx') as HTMLDivElement;

  let count = 0;
  let nextSide: Side = 'L';
  let busy = false;
  let ready = false;
  const loadHands = async (): Promise<void> => {
    if (handsLoading || hands) return;
    handsLoading = true;
    try {
      const controller = await cinconEllerKur(root);
      hands = controller;
      if (armsDebug && window.__cinconArms) window.__cinconArms.hitTest = (move, side, onImpact) => controller.hit(move, side, onImpact);
      controller.visible(armsDebug || api.durum.evre === 'isik');
      if (pendingHit) {
        const queued = pendingHit;
        pendingHit = null;
        controller.hit(queued.move, queued.side, queued.onImpact);
      }
      if (ready) { status.textContent = 'OYUN HAZIR · 3D ELLER HAZIR'; status.className = 'ready'; }
    } catch (error) {
      handsFailed = true;
      const queued = pendingHit;
      pendingHit = null;
      queued?.onImpact();
      const detail = error instanceof Error ? error.message : String(error);
      status.textContent = '3D el modeli yüklenemedi; vuruşlar çalışıyor.';
      status.title = detail;
      console.error('[CINCON_ARMS_LOAD]', error);
    }
  };

  const doHit = async (hit: Hit): Promise<void> => {
    if (!ready || busy) return;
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
          void api.cagri('cinconDarbe', hit.region, side, hit.force).then(() => resolve(), reject);
        };
        if (hands) {
          hands.hit(hit.id, side, sendFaceHit);
        } else if (handsLoading && !handsFailed) {
          pendingHit = { move: hit.id, side, onImpact: sendFaceHit };
          // If the texture/model request stalls, keep gameplay responsive instead of hanging the hit.
          fallbackTimer = window.setTimeout(() => {
            if (pendingHit?.onImpact === sendFaceHit) pendingHit = null;
            sendFaceHit();
          }, 2200);
        } else {
          sendFaceHit();
        }
      });
      count += 1;
      countEl.textContent = String(count);
      hitFx.textContent = hit.icon;
      hitFx.classList.remove('play');
      void hitFx.offsetWidth;
      hitFx.classList.add('play');
      status.textContent = hit.title.toLocaleUpperCase('tr-TR') + '!';
      status.className = 'ready';
    } catch (error) {
      status.textContent = 'Darbe gönderilemedi. Karakteri yeniden yükle.';
      status.className = 'error';
      console.error('Cincon hit failed:', error);
    } finally {
      busy = false;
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
    const phase = api.durum.evre;
    if (phase === 'isik') {
      ready = true;
      void loadHands();
      hands?.visible(true);
      status.textContent = hands ? 'OYUN HAZIR · 3D ELLER HAZIR' : 'OYUN HAZIR · 3D ELLER YÜKLENİYOR';
      status.className = 'ready';
    } else if (['bozuldu', 'acilmadi', 'yok', 'kapali', 'guvensiz'].includes(phase)) {
      ready = false;
      hands?.visible(armsDebug);
      const detail = document.documentElement.dataset.cinconGpuError;
      status.textContent = detail ? ('GPU: ' + detail.slice(0, 115)) : 'WebGPU yüzü başlatılamadı. Chrome / Edge ve donanım hızlandırmayı kontrol et.';
      status.title = detail || 'WebGPU yüzü başlatılamadı';
      status.className = 'error';
    }
  };
  if (armsDebug) void loadHands();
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

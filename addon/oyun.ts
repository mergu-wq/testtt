export {};

type Side = 'L' | 'R';
type Hit = {
  id: string;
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
  '#cg-brand,#cg-stats,#cg-hint{position:absolute;background:#100e10df;border:1px solid #caa34b77;border-radius:7px;padding:10px 14px}',
  '#cg-brand{top:18px;left:20px;border-left:4px solid #b5122b}',
  '#cg-brand strong{display:block;color:#f1d17a;font-size:20px;letter-spacing:.1em}',
  '#cg-brand small{color:#e7c5a4;font-size:11px;letter-spacing:.12em}',
  '#cg-stats{top:18px;right:20px;text-align:right;min-width:150px}',
  '#cg-stats b{color:#f4d47c;font-size:20px}',
  '#cg-stats small{display:block;color:#d4c4a5;font-size:10px;letter-spacing:.12em}',
  '#cg-meter{height:5px;background:#44343a;margin-top:7px;border-radius:8px;overflow:hidden}',
  '#cg-meter i{display:block;height:100%;width:0;background:linear-gradient(90deg,#a50e2c,#edc75a)}',
  '#cg-panel{position:absolute;right:18px;top:50%;transform:translateY(-50%);width:220px;padding:12px;border:1px solid #d0ab5b;border-top:3px solid #b5122b;border-radius:10px;background:#171115ee;pointer-events:auto}',
  '#cg-panel h2{text-align:center;color:#efce78;font-size:13px;letter-spacing:.15em;margin:0 0 9px}',
  '#cg-buttons{display:grid;grid-template-columns:1fr 1fr;gap:7px}',
  '#cg-panel button{min-height:54px;border:1px solid #c6a04d88;border-radius:7px;background:#302126;color:#fff1d3;font:700 12px system-ui;cursor:pointer;position:relative}',
  '#cg-panel button:hover{border-color:#edcf7b;background:#562535}',
  '#cg-panel button:active{transform:translateY(2px)}',
  '#cg-panel button .cg-icon{display:block;font-size:21px}',
  '#cg-panel button kbd{position:absolute;right:5px;top:4px;color:#dcc58e;font:10px monospace}',
  '#cg-status{margin:9px 2px 1px;text-align:center;font-size:10px;color:#d2c3a8;min-height:28px}',
  '#cg-status.ready{color:#efd37d}#cg-status.error{color:#ff9a9a}',
  '#cg-hitfx{position:absolute;left:50%;top:42%;font-size:80px;opacity:0;pointer-events:none}',
  '#cg-hitfx.play{animation:cg-impact .4s ease-out}',
  '@keyframes cg-impact{0%{opacity:0;transform:scale(.3) rotate(-20deg)}30%{opacity:1;transform:scale(1.2) rotate(8deg)}100%{opacity:0;transform:scale(1.5) rotate(18deg)}}',
  '@media(max-width:700px){#cg-brand{top:8px;left:8px;padding:7px}#cg-brand strong{font-size:14px}#cg-stats{top:8px;right:8px;min-width:100px;padding:7px}#cg-panel{top:auto;bottom:8px;left:50%;right:auto;transform:translateX(-50%);width:min(96vw,430px);padding:8px}#cg-buttons{grid-template-columns:repeat(3,1fr);gap:5px}#cg-panel button{min-height:48px;font-size:10px}#cg-panel button kbd,#cg-hint{display:none}}'
].join('\n');

function mount(api: NobodyApi): void {
  if (document.getElementById('cincon-game')) return;

  const style = document.createElement('style');
  style.id = 'cincon-style';
  style.textContent = STYLE;
  document.head.append(style);

  const root = document.createElement('div');
  root.id = 'cincon-game';
  root.innerHTML = '<div id="cg-brand"><strong>CİMBOMLU DÖV</strong><small>KARAKTER: CİNCON</small></div>' +
    '<div id="cg-stats"><small>VURUŞ / COMBO</small><b><span id="cg-count">0</span> / <span id="cg-combo">0</span></b><div id="cg-meter"><i id="cg-meter-fill"></i></div></div>' +
    '<div id="cg-panel"><h2>HAMLE SEÇ</h2><div id="cg-buttons"></div><div id="cg-status">Nobody yüzü hazırlanıyor…</div></div>' +
    '<div id="cg-hint">A / S: Yumruk · D: Tokat · F: Tekme · G: Alın · H: Burun</div><div id="cg-hitfx"></div>';
  document.body.append(root);

  const buttons = root.querySelector('#cg-buttons') as HTMLDivElement;
  const status = root.querySelector('#cg-status') as HTMLDivElement;
  const countEl = root.querySelector('#cg-count') as HTMLSpanElement;
  const comboEl = root.querySelector('#cg-combo') as HTMLSpanElement;
  const meter = root.querySelector('#cg-meter-fill') as HTMLElement;
  const hitFx = root.querySelector('#cg-hitfx') as HTMLDivElement;

  let count = 0;
  let combo = 0;
  let lastHit = 0;
  let nextSide: Side = 'L';
  let busy = false;
  let ready = false;

  const doHit = async (hit: Hit): Promise<void> => {
    if (!ready || busy) return;
    busy = true;
    const side = hit.side === 'alternate' ? nextSide : hit.side;
    if (hit.side === 'alternate') nextSide = nextSide === 'L' ? 'R' : 'L';
    try {
      await api.cagri('cinconDarbe', hit.region, side, hit.force);
      const now = performance.now();
      combo = now - lastHit < 1250 ? combo + 1 : 1;
      lastHit = now;
      count += 1;
      countEl.textContent = String(count);
      comboEl.textContent = String(combo);
      meter.style.width = String(Math.min(100, count * 2.5)) + '%';
      hitFx.textContent = hit.icon;
      hitFx.classList.remove('play');
      void hitFx.offsetWidth;
      hitFx.classList.add('play');
      status.textContent = combo >= 3 ? String(combo) + ' COMBO! CİNCON SARSILDI!' : hit.title.toLocaleUpperCase('tr-TR') + '!';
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
    button.innerHTML = '<span class="cg-icon">' + hit.icon + '</span><span>' + hit.title + '</span><kbd>' + hit.key + '</kbd>';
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
      status.textContent = 'OYUN HAZIR · CİNCON KARŞINDA';
      status.className = 'ready';
    } else if (['bozuldu', 'acilmadi', 'yok', 'kapali', 'guvensiz'].includes(phase)) {
      ready = false;
      status.textContent = 'WebGPU yüzü başlatılamadı. Chrome / Edge ve donanım hızlandırmayı kontrol et.';
      status.className = 'error';
    }
  };
  check();
  window.setInterval(check, 300);
}

function waitForNobody(): void {
  if (window.nobody && window.nobody.cagri && window.nobody.durum) {
    mount(window.nobody);
    return;
  }
  window.setTimeout(waitForNobody, 80);
}

waitForNobody();

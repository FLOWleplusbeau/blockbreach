import type { GoCode } from '../game/plan';
import type { Phase } from '../game/mission';

export interface HudTrooper {
  name: string;
  cls: string;
  icon: string;
  hp: number;
  maxHp: number;
  alive: boolean;
  color: string;
  holding: GoCode | null;
}

export interface HudData {
  phase: Phase;
  started: boolean;
  time: number;
  tangosLeft: number;
  hostage: 'alive' | 'secured' | 'dead' | null;
  execCountdown: number | null;
  tool: 'flash' | null;
  selT: number;
  selWpHasCode: boolean;
  waiting: Record<GoCode, number>;
  troopers: HudTrooper[];
}

export interface HudCallbacks {
  onPause: () => void;
  onGo: (c: GoCode) => void;
  onFlash: () => void;
  onRestart: () => void;
  onSelect: (i: number) => void;
}

export function fmtTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export class Hud {
  private root: HTMLElement;

  constructor(root: HTMLElement, cb: HudCallbacks) {
    this.root = root;
    root.innerHTML = `
      <div class="hud-top">
        <button id="hud-pause" class="btn-exec">&#9654; EXECUTE</button>
        <div id="hud-phase" class="hud-phase planning">PLANNING</div>
        <div id="hud-time">0:00</div>
        <div id="hud-objective"></div>
        <div id="hud-exec" class="hud-exec hidden"></div>
      </div>
      <div class="hud-bottom">
        <div id="hud-troopers"></div>
        <div class="hud-actions">
          ${(['A', 'B', 'C'] as GoCode[])
            .map((c) => `<button class="go-btn" data-go="${c}">GO ${c}<span class="go-count hidden"></span></button>`)
            .join('')}
          <button id="hud-flash" class="tool-btn" title="Queue a flashbang throw (F)">&#9889; FLASH</button>
          <button id="hud-restart" class="tool-btn" title="Restart mission">&#8635;</button>
        </div>
      </div>
      <div id="hud-hint"></div>
    `;
    root.querySelector('#hud-pause')!.addEventListener('click', cb.onPause);
    root.querySelectorAll<HTMLButtonElement>('.go-btn').forEach((b) => {
      b.addEventListener('click', () => cb.onGo(b.dataset.go as GoCode));
    });
    root.querySelector('#hud-flash')!.addEventListener('click', cb.onFlash);
    root.querySelector('#hud-restart')!.addEventListener('click', cb.onRestart);

    const tr = root.querySelector('#hud-troopers')!;
    for (let i = 0; i < 4; i++) {
      const card = document.createElement('div');
      card.className = 'trooper-card';
      card.innerHTML = `
        <div class="tc-head"><span class="tc-icon"></span><span class="tc-name"></span><span class="tc-hold"></span></div>
        <div class="tc-cls"></div>
        <div class="tc-hpbar"><div class="tc-hp"></div></div>`;
      card.addEventListener('click', () => cb.onSelect(i));
      tr.appendChild(card);
    }
  }

  update(d: HudData) {
    const q = <T extends Element>(sel: string) => this.root.querySelector(sel) as T;
    const pauseBtn = q<HTMLButtonElement>('#hud-pause');
    const running = d.phase === 'run';
    pauseBtn.innerHTML = running ? '&#10074;&#10074; PAUSE' : '&#9654; EXECUTE';
    pauseBtn.classList.toggle('running', running);
    const phaseEl = q<HTMLElement>('#hud-phase');
    phaseEl.textContent = d.phase === 'run' ? 'LIVE' : d.phase === 'plan' ? (d.started ? 'PAUSED' : 'PLANNING') : d.phase.toUpperCase();
    phaseEl.className = `hud-phase ${running ? 'live' : 'planning'}`;
    q<HTMLElement>('#hud-time').textContent = fmtTime(d.time);

    let obj = `HOSTILES: ${d.tangosLeft}`;
    if (d.hostage) {
      obj += d.hostage === 'secured' ? ' &middot; HOSTAGE SECURED &check;' : d.hostage === 'alive' ? ' &middot; HOSTAGE: LOCATE &amp; SECURE' : '';
    }
    q<HTMLElement>('#hud-objective').innerHTML = obj;

    const exec = q<HTMLElement>('#hud-exec');
    if (d.execCountdown !== null) {
      exec.classList.remove('hidden');
      exec.textContent = `EXECUTION IN ${d.execCountdown.toFixed(1)}s`;
    } else {
      exec.classList.add('hidden');
    }

    this.root.querySelectorAll<HTMLButtonElement>('.go-btn').forEach((b) => {
      const c = b.dataset.go as GoCode;
      const n = d.waiting[c];
      b.classList.toggle('armed', n > 0);
      const count = b.querySelector('.go-count')!;
      count.classList.toggle('hidden', n === 0);
      count.textContent = n > 0 ? String(n) : '';
    });
    q<HTMLButtonElement>('#hud-flash').classList.toggle('active', d.tool === 'flash');

    const cards = this.root.querySelectorAll<HTMLElement>('.trooper-card');
    d.troopers.forEach((t, i) => {
      const card = cards[i];
      card.classList.toggle('selected', d.selT === i);
      card.classList.toggle('dead', !t.alive);
      card.style.setProperty('--tc', t.color);
      (card.querySelector('.tc-icon') as HTMLElement).textContent = t.icon;
      (card.querySelector('.tc-name') as HTMLElement).textContent = t.name;
      (card.querySelector('.tc-cls') as HTMLElement).textContent = t.alive ? t.cls : 'K.I.A.';
      (card.querySelector('.tc-hold') as HTMLElement).textContent = t.holding ? `⏳${t.holding}` : '';
      (card.querySelector('.tc-hp') as HTMLElement).style.width = `${(100 * t.hp) / t.maxHp}%`;
    });

    const hint = q<HTMLElement>('#hud-hint');
    if (d.tool === 'flash') {
      hint.textContent = 'FLASHBANG — click a target point (thrown from the end of the plan) · right-click to cancel';
    } else if (!d.started) {
      hint.textContent =
        'Click map: add waypoint · Drag from waypoint: set facing · Right-click waypoint: delete · A/B/C on waypoint: go-code · Click door badge: quiet/kick · Drag troopers to reposition · SPACE: execute';
    } else if (d.phase === 'plan') {
      hint.textContent = 'PAUSED — edit plans freely · A/B/C fire go-codes · SPACE to resume';
    } else {
      hint.textContent = 'SPACE: pause · 1-4: select trooper · F: flashbang · A/B/C: fire go-codes';
    }
  }
}

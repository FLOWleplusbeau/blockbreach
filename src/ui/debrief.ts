import type { MissionResult } from '../game/mission';
import type { MissionDef } from '../data/missions';
import { fmtTime } from './hud';

export function showDebrief(
  root: HTMLElement,
  def: MissionDef,
  r: MissionResult,
  hasNext: boolean,
  cb: { onRetry: () => void; onNext: () => void; onMenu: () => void }
) {
  root.innerHTML = `
    <div class="debrief-box">
      <div class="db-result"></div>
      <div class="db-reason"></div>
      <div class="db-stars"></div>
      <div class="db-checks"></div>
      <div class="db-stats"></div>
      <div class="db-buttons">
        <button class="btn-play" id="db-retry">RETRY</button>
        <button class="btn-play hidden" id="db-next">NEXT MISSION &rarr;</button>
        <button class="btn-secondary" id="db-menu">MAIN MENU</button>
      </div>
    </div>
  `;
  const q = (sel: string) => root.querySelector(sel) as HTMLElement;
  const title = q('.db-result');
  title.textContent = r.won ? 'MISSION COMPLETE' : 'MISSION FAILED';
  title.classList.add(r.won ? 'win' : 'lose');
  q('.db-reason').textContent = r.won ? def.name : r.reason;
  q('.db-stars').textContent = '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars);

  const checks = q('.db-checks');
  const rows: [boolean, string][] = [
    [r.starDetail.done, 'Mission accomplished'],
    [r.starDetail.noLosses, 'No casualties'],
    [r.starDetail.underPar && r.won, `Under par time (${fmtTime(r.parTime)})`],
  ];
  for (const [ok, label] of rows) {
    const row = document.createElement('div');
    row.className = `db-check ${ok ? 'ok' : 'no'}`;
    row.textContent = `${ok ? '✓' : '✗'} ${label}`;
    checks.appendChild(row);
  }

  const stats = q('.db-stats');
  const acc = r.shots > 0 ? Math.round((100 * r.hits) / r.shots) : 0;
  const cells: [string, string][] = [
    ['TIME', fmtTime(r.time)],
    ['KILLS', String(r.kills)],
    ['LOST', String(r.lost)],
    ['SHOTS', String(r.shots)],
    ['ACCURACY', `${acc}%`],
  ];
  for (const [k, v] of cells) {
    const cell = document.createElement('div');
    cell.className = 'db-stat';
    const kEl = document.createElement('div');
    kEl.className = 'k';
    kEl.textContent = k;
    const vEl = document.createElement('div');
    vEl.className = 'v';
    vEl.textContent = v;
    cell.append(kEl, vEl);
    stats.appendChild(cell);
  }

  q('#db-retry').addEventListener('click', cb.onRetry);
  const next = q('#db-next');
  if (r.won && hasNext) next.classList.remove('hidden');
  next.addEventListener('click', cb.onNext);
  q('#db-menu').addEventListener('click', cb.onMenu);
}

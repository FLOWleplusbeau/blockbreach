import { MISSIONS, loadStars, type MissionDef } from '../data/missions';

export function showTitle(root: HTMLElement, onPick: (m: MissionDef) => void) {
  root.innerHTML = `
    <div class="logo">BLOCK<span class="alt">BREACH</span></div>
    <div class="tagline">Plan the assault. Kick the door. Own the room.</div>
    <div class="mission-list"></div>
    <div class="footer-hint">
      A Door Kickers-style tactical squad game — plan waypoint paths while paused, sync breaches with
      go-codes, execute in real time. <kbd>SPACE</kbd> pauses anytime.
    </div>
  `;
  const list = root.querySelector('.mission-list')!;
  MISSIONS.forEach((m, idx) => {
    const stars = loadStars(m.id);
    const card = document.createElement('div');
    card.className = 'mission-card';
    card.innerHTML = `
      <div class="mc-num"></div>
      <div class="mc-body">
        <div class="mc-head"><span class="mc-name"></span><span class="mc-tag"></span></div>
        <div class="mc-brief"></div>
        <div class="mc-foot"><span class="mc-stars"></span><span class="mc-par"></span></div>
      </div>`;
    (card.querySelector('.mc-num') as HTMLElement).textContent = String(idx + 1).padStart(2, '0');
    (card.querySelector('.mc-name') as HTMLElement).textContent = m.name;
    const tag = card.querySelector('.mc-tag') as HTMLElement;
    tag.textContent = m.objective === 'rescue' ? 'HOSTAGE RESCUE' : 'CLEAR';
    tag.classList.add(m.objective);
    (card.querySelector('.mc-brief') as HTMLElement).textContent = m.briefing;
    (card.querySelector('.mc-stars') as HTMLElement).textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    (card.querySelector('.mc-par') as HTMLElement).textContent = `PAR ${Math.floor(m.parTime / 60)}:${String(m.parTime % 60).padStart(2, '0')}`;
    card.addEventListener('click', () => onPick(m));
    list.appendChild(card);
  });
}

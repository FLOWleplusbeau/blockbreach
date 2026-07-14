import { CLASSES, CLASS_IDS, CALLSIGNS, loadSquad, saveSquad, type ClassId } from '../data/classes';
import { WEAPONS } from '../data/weapons';
import type { MissionDef } from '../data/missions';
import { TROOPER_COLORS } from '../game/session';

export function showSquad(root: HTMLElement, mission: MissionDef, onBack: () => void, onStart: (squad: ClassId[]) => void) {
  const squad = loadSquad();
  root.innerHTML = `
    <div class="squad-head">
      <button class="btn-secondary" id="sq-back">&larr; BACK</button>
      <div>
        <div class="sq-mission"></div>
        <div class="sq-sub">SELECT YOUR ENTRY TEAM</div>
      </div>
      <button class="btn-play" id="sq-start">DEPLOY &rarr;</button>
    </div>
    <div class="squad-slots"></div>
    <div class="sq-brief"></div>
  `;
  (root.querySelector('.sq-mission') as HTMLElement).textContent = mission.name;
  (root.querySelector('.sq-brief') as HTMLElement).textContent = mission.briefing;

  const slots = root.querySelector('.squad-slots')!;
  for (let i = 0; i < 4; i++) {
    const slot = document.createElement('div');
    slot.className = 'squad-slot';
    slot.style.setProperty('--tc', TROOPER_COLORS[i]);
    slot.innerHTML = `
      <div class="ss-callsign"></div>
      <div class="ss-classes"></div>
      <div class="ss-name"></div>
      <div class="ss-desc"></div>
      <div class="ss-stats"></div>`;
    (slot.querySelector('.ss-callsign') as HTMLElement).textContent = CALLSIGNS[i];
    const btnRow = slot.querySelector('.ss-classes')!;
    for (const cid of CLASS_IDS) {
      const b = document.createElement('button');
      b.className = 'ss-class-btn';
      b.textContent = CLASSES[cid].icon;
      b.title = CLASSES[cid].name;
      b.addEventListener('click', () => {
        squad[i] = cid;
        saveSquad(squad);
        render();
      });
      btnRow.appendChild(b);
    }
    slots.appendChild(slot);
  }

  function render() {
    root.querySelectorAll<HTMLElement>('.squad-slot').forEach((slot, i) => {
      const def = CLASSES[squad[i]];
      const w = WEAPONS[def.weapon];
      (slot.querySelector('.ss-name') as HTMLElement).textContent = def.name;
      (slot.querySelector('.ss-desc') as HTMLElement).textContent = def.desc;
      (slot.querySelector('.ss-stats') as HTMLElement).textContent =
        `${w.name} · DMG ${w.damage} · RNG ${w.range} · SPD ${def.speed}`;
      slot.querySelectorAll<HTMLButtonElement>('.ss-class-btn').forEach((b, j) => {
        b.classList.toggle('picked', CLASS_IDS[j] === squad[i]);
      });
    });
  }
  render();

  root.querySelector('#sq-back')!.addEventListener('click', onBack);
  root.querySelector('#sq-start')!.addEventListener('click', () => onStart([...squad]));
}

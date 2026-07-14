import { angleDiff, angleTo, dist, lerp, type V2 } from '../core/math';
import type { Unit } from './unit';
import type { World } from './world';

export interface Shot {
  from: V2;
  to: V2;
  hit: boolean;
  bySwat: boolean;
}

export interface Noise {
  pos: V2;
  r: number;
}

export interface CombatEvents {
  shots: Shot[];
  noises: Noise[];
  deaths: Unit[];
}

/** Geometric visibility a→b. Does not require b to be alive (corpse spotting uses this too). */
export function canSee(world: World, a: Unit, b: Unit): boolean {
  if (!a.alive) return false;
  const d = dist(a.pos, b.pos);
  if (d > a.viewRange) return false;
  if (d > 0.001 && Math.abs(angleDiff(a.facing, angleTo(a.pos, b.pos))) > a.viewCone / 2) return false;
  return world.lineOfSight(a.pos, b.pos);
}

/** Target acquisition + aim timers + firing for every living unit. */
export function updateCombat(world: World, units: Unit[], dt: number, out: CombatEvents) {
  for (const u of units) {
    if (!u.alive) continue;
    u.fireCd = Math.max(0, u.fireCd - dt);
    if (u.stunT > 0) {
      u.target = null;
      u.aimT = 0;
      continue;
    }

    // keep the current target while alive and visible, otherwise take the nearest visible hostile
    if (u.target && (!u.target.alive || !canSee(world, u, u.target))) u.target = null;
    if (!u.target) {
      let best: Unit | null = null;
      let bestD = Infinity;
      for (const other of units) {
        if (other.team === u.team || !other.alive) continue;
        const d = dist(u.pos, other.pos);
        if (d < bestD && canSee(world, u, other)) {
          best = other;
          bestD = d;
        }
      }
      if (best) {
        u.target = best;
        u.aimT = 0;
      }
    }

    const t = u.target;
    if (!t) {
      u.aimT = Math.max(0, u.aimT - dt * 2);
      continue;
    }

    u.aimT += dt;
    const aimNeeded = u.weapon.aimTime * u.reaction * (u.team === 'tango' && u.alerted ? 0.55 : 1);
    const facingErr = Math.abs(angleDiff(u.facing, angleTo(u.pos, t.pos)));
    if (u.aimT < aimNeeded || facingErr > 0.14 || u.fireCd > 0) continue;

    // fire!
    u.fireCd = 1 / u.weapon.rof;
    const d = dist(u.pos, t.pos);
    let acc = lerp(u.weapon.baseAcc, u.weapon.endAcc, Math.min(1, d / u.weapon.range));
    // desperate fire past effective range — possible, just bad
    if (d > u.weapon.range) acc = Math.max(0.07, acc * (1 - (d - u.weapon.range) / u.weapon.range));
    if (t.moving) acc *= 0.65;
    if (u.moving) acc *= u.weapon.moveAccMult;
    if (u.team === 'swat' && !t.alerted) acc = Math.min(0.98, acc * 1.3); // the drop on an unaware target
    const hit = Math.random() < acc;

    const to: V2 = { ...t.pos };
    if (!hit) {
      const ang = angleTo(u.pos, t.pos) + (Math.random() - 0.5) * 0.5;
      const over = d + 0.8 + Math.random() * 1.5;
      to.x = u.pos.x + Math.cos(ang) * over;
      to.y = u.pos.y + Math.sin(ang) * over;
    }
    out.shots.push({ from: { ...u.pos }, to, hit, bySwat: u.team === 'swat' });
    out.noises.push({ pos: { ...u.pos }, r: u.weapon.noise });
    t.alerted = true;

    if (hit) {
      t.hp -= u.weapon.damage;
      if (t.hp <= 0) {
        t.hp = 0;
        t.alive = false;
        t.target = null;
        out.deaths.push(t);
      }
    }
  }
}

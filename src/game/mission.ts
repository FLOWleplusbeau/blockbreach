import { angleTo, clamp, dist, turnToward, v2, type V2 } from '../core/math';
import type { ClassId } from '../data/classes';
import { CALLSIGNS } from '../data/classes';
import type { MissionDef } from '../data/missions';
import { canSee, updateCombat, type Noise, type Shot } from './combat';
import { makeAI, noiseHeard, updateEnemyAI, type EnemyAI } from './enemy';
import { findPath } from './nav';
import { addWaypoint, deleteFrom, newPlan, setThrow, planEnd, type GoCode, type TrooperPlan } from './plan';
import { makeEnemy, makeTrooper, moveAlongPath, type Unit } from './unit';
import { Tile, World, type Door } from './world';

export type Phase = 'plan' | 'run' | 'won' | 'lost';

export interface Hostage {
  pos: V2;
  alive: boolean;
  secured: boolean;
  seen: boolean;
}

export interface Grenade {
  from: V2;
  to: V2;
  pos: V2;
  t: number;
}

const GRENADE_FLY = 0.5;
const GRENADE_FUSE = 0.55;
const STUN_RADIUS = 4.5;
export const SECURE_RANGE = 1.6;

export interface MissionEvents {
  shots: Shot[];
  noises: Noise[];
  deaths: Unit[];
  flashes: V2[];
  doorOpened: { door: Door; kicked: boolean }[];
  goFired: GoCode[];
  secured: boolean;
  started: boolean;
}

const emptyEvents = (): MissionEvents => ({
  shots: [], noises: [], deaths: [], flashes: [], doorOpened: [], goFired: [], secured: false, started: false,
});

export interface MissionResult {
  won: boolean;
  reason: string;
  time: number;
  parTime: number;
  stars: number;
  starDetail: { done: boolean; noLosses: boolean; underPar: boolean };
  kills: number;
  lost: number;
  shots: number;
  hits: number;
}

export class Mission {
  world: World;
  def: MissionDef;
  troopers: Unit[] = [];
  plans: TrooperPlan[] = [];
  enemies: Unit[] = [];
  ais: EnemyAI[] = [];
  hostage: Hostage | null = null;
  takerAI: EnemyAI | null = null;
  grenades: Grenade[] = [];
  phase: Phase = 'plan';
  time = 0;
  started = false;
  reason = '';
  execCountdown: number | null = null;
  stats = { shots: 0, hits: 0, kills: 0, lost: 0 };
  events: MissionEvents = emptyEvents();

  constructor(def: MissionDef, squad: ClassId[]) {
    this.def = def;
    this.world = new World(def.grid);

    // troopers spread over the deploy zone, facing the middle of the map
    const dep = this.world.deploy;
    const center = v2(this.world.w / 2, this.world.h / 2);
    for (let i = 0; i < 4; i++) {
      const tile = dep[Math.min(dep.length - 1, Math.floor((i * dep.length) / 4))];
      const trooper = makeTrooper(squad[i], CALLSIGNS[i], tile);
      trooper.facing = trooper.baseFacing = angleTo(tile, center);
      this.troopers.push(trooper);
      this.plans.push(newPlan());
    }

    for (const spawn of this.world.enemySpawns) {
      const e = makeEnemy(spawn.pos, spawn.facing, spawn.taker);
      this.enemies.push(e);
      const ai = makeAI(e, null, spawn.taker);
      this.ais.push(ai);
      if (spawn.taker) this.takerAI = ai;
    }
    for (const route of this.world.patrols) {
      const e = makeEnemy(route[0], null, false);
      this.enemies.push(e);
      this.ais.push(makeAI(e, route, false));
    }
    if (this.world.hostage) {
      this.hostage = { pos: { ...this.world.hostage }, alive: true, secured: false, seen: false };
    }
  }

  get allUnits(): Unit[] {
    return [...this.troopers, ...this.enemies];
  }

  aliveTangos(): number {
    return this.enemies.filter((e) => e.alive).length;
  }

  togglePause() {
    if (this.phase === 'plan') {
      this.phase = 'run';
      if (!this.started) {
        this.started = true;
        this.events.started = true;
      }
    } else if (this.phase === 'run') {
      this.phase = 'plan';
    }
  }

  /** Release every trooper holding on this go-code. */
  fireGo(code: GoCode) {
    let released = 0;
    for (let i = 0; i < this.plans.length; i++) {
      const plan = this.plans[i];
      if (plan.state === 'hold' && plan.wps[plan.cur]?.goCode === code) {
        this.beginThrowOrAdvance(plan, this.troopers[i]);
        released++;
      }
    }
    if (released > 0) this.events.goFired.push(code);
  }

  waitingOn(code: GoCode): number {
    return this.plans.filter((p) => p.state === 'hold' && p.wps[p.cur]?.goCode === code).length;
  }

  // ---- plan editing (session calls these) ----

  addWaypoint(t: number, to: V2) {
    const wp = addWaypoint(this.plans[t], this.world, this.troopers[t].pos, to);
    return wp;
  }

  deleteWaypointsFrom(t: number, i: number) {
    deleteFrom(this.plans[t], i);
    const plan = this.plans[t];
    if (plan.state === 'move' && plan.cur >= plan.wps.length) plan.state = 'idle';
  }

  /** Queue a flashbang. Returns the clamped landing point (line of sight from the throw spot). */
  queueThrow(t: number, target: V2): V2 {
    const plan = this.plans[t];
    const origin = planEnd(plan, this.troopers[t].pos);
    const clamped = this.clampThrow(origin, target);
    setThrow(plan, this.troopers[t].pos, clamped);
    return clamped;
  }

  /** Flashbangs are stopped by walls only — troopers crack doors to roll them through. */
  clampThrow(origin: V2, target: V2): V2 {
    const d = dist(origin, target);
    if (d < 0.01) return { ...target };
    const dx = (target.x - origin.x) / d;
    const dy = (target.y - origin.y) / d;
    const max = Math.min(d, 8);
    const hit = this.world.raycast(origin.x, origin.y, dx, dy, max, (x, y) => this.world.tile(x, y) === Tile.Wall);
    const reach = Math.max(0.3, hit - 0.3);
    return v2(origin.x + dx * reach, origin.y + dy * reach);
  }

  // ---- simulation ----

  consumeEvents(): MissionEvents {
    const e = this.events;
    this.events = emptyEvents();
    return e;
  }

  update(dt: number) {
    if (this.phase !== 'run') return;
    this.time += dt;

    for (const u of this.allUnits) if (u.stunT > 0) u.stunT = Math.max(0, u.stunT - dt);

    this.updateTroopers(dt);

    for (const ai of this.ais) {
      updateEnemyAI(ai, this.world, dt);
      const u = ai.unit;
      if (u.alive && u.stunT <= 0) moveAlongPath(u, dt, this.world);
      else u.moving = false;
    }

    this.updateDoors(dt);
    updateCombat(this.world, this.allUnits, dt, this.events);
    this.updateGrenades(dt);

    // facing resolution
    for (const u of this.allUnits) {
      if (!u.alive || u.stunT > 0) continue;
      const desired = u.target ? angleTo(u.pos, u.target.pos) : u.moving ? u.moveDir : u.baseFacing;
      u.facing = turnToward(u.facing, desired, u.turnRate * dt);
    }

    // noise propagation
    for (const n of this.events.noises) {
      for (const ai of this.ais) noiseHeard(ai, n.pos, n.r);
    }

    // fog-of-war bookkeeping
    for (const e of this.enemies) {
      const visible = this.troopers.some((t) => canSee(this.world, t, e));
      e.seen = visible;
      if (visible) {
        e.everSeen = true;
        if (e.alive) e.lastKnown = { ...e.pos };
      }
    }
    if (this.hostage) {
      this.hostage.seen ||= this.troopers.some(
        (t) => t.alive && dist(t.pos, this.hostage!.pos) < t.viewRange && this.world.lineOfSight(t.pos, this.hostage!.pos)
      );
    }

    this.updateHostage(dt);
    this.updateStats();
    this.checkEnd();
  }

  private updateTroopers(dt: number) {
    for (let i = 0; i < this.troopers.length; i++) {
      const u = this.troopers[i];
      const plan = this.plans[i];
      if (!u.alive || u.stunT > 0) {
        u.moving = false;
        continue;
      }
      switch (plan.state) {
        case 'idle': {
          u.moving = false;
          if (plan.cur < plan.wps.length) {
            u.path = findPath(this.world, u.pos, plan.wps[plan.cur].pos);
            u.pathI = 0;
            plan.state = 'move';
          }
          break;
        }
        case 'move': {
          const wp = plan.wps[plan.cur];
          if (!wp) {
            plan.state = 'idle';
            break;
          }
          const res = moveAlongPath(u, dt, this.world);
          if (res === 'arrived' || res === 'idle' || dist(u.pos, wp.pos) < 0.12) {
            if (dist(u.pos, wp.pos) > 0.3 && res === 'idle') {
              plan.state = 'idle'; // path was lost (edited mid-run) — recompute next tick
              break;
            }
            if (res !== 'moving' && res !== 'blocked') {
              if (wp.facing !== null) u.baseFacing = wp.facing;
              // order: hold for the go-code first, throw on release, then move on
              if (wp.goCode) plan.state = 'hold';
              else this.beginThrowOrAdvance(plan, u);
            }
          }
          break;
        }
        case 'throw': {
          u.moving = false;
          plan.throwT -= dt;
          if (plan.throwT <= 0) {
            const wp = plan.wps[plan.cur];
            const to = wp?.throwTo ?? u.pos;
            this.grenades.push({ from: { ...u.pos }, to: { ...to }, pos: { ...u.pos }, t: 0 });
            if (wp) wp.throwTo = null;
            plan.cur++;
            plan.state = 'idle';
          }
          break;
        }
        case 'hold': {
          u.moving = false;
          break;
        }
      }
    }
  }

  private beginThrowOrAdvance(plan: TrooperPlan, u: Unit) {
    const wp = plan.wps[plan.cur];
    if (wp?.throwTo) {
      plan.state = 'throw';
      plan.throwT = 0.45;
      u.baseFacing = angleTo(u.pos, wp.throwTo);
    } else {
      plan.cur++;
      plan.state = 'idle';
    }
  }

  private updateDoors(dt: number) {
    for (const door of this.world.doors) {
      if (door.state !== 'closed') continue;
      const wanters = this.allUnits.filter((u) => u.alive && u.stunT <= 0 && u.wantDoor === door);
      if (wanters.length === 0) continue;
      const swat = wanters.filter((w) => w.team === 'swat');
      const kicked = door.mode === 'kick' && swat.length > 0;
      const time = kicked ? Math.max(0.05, Math.min(...swat.map((w) => w.kickTime))) : swat.length > 0 ? 0.8 : 0.9;
      door.openT += dt / time;
      if (door.openT >= 1) {
        door.openT = 1;
        door.state = kicked ? 'broken' : 'open';
        const c = v2(door.x + 0.5, door.y + 0.5);
        this.events.noises.push({ pos: c, r: kicked ? 10 : 2.5 });
        this.events.doorOpened.push({ door, kicked });
      }
    }
  }

  private updateGrenades(dt: number) {
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.t += dt;
      const flyT = Math.min(1, g.t / GRENADE_FLY);
      g.pos.x = g.from.x + (g.to.x - g.from.x) * flyT;
      g.pos.y = g.from.y + (g.to.y - g.from.y) * flyT;
      if (g.t >= GRENADE_FLY + GRENADE_FUSE) {
        this.grenades.splice(i, 1);
        this.events.flashes.push({ ...g.pos });
        this.events.noises.push({ pos: { ...g.pos }, r: 10 });
        for (const u of this.allUnits) {
          if (!u.alive) continue;
          const d = dist(u.pos, g.pos);
          if (d <= STUN_RADIUS && this.world.lineOfSight(g.pos, u.pos)) {
            // trained troopers shake it off twice as fast
            const mult = u.team === 'swat' ? 0.45 : 1;
            u.stunT = Math.max(u.stunT, clamp(4.2 - 0.5 * d, 1.5, 4.2) * mult);
            u.aimT = 0;
            u.target = null;
          }
        }
      }
    }
  }

  private updateHostage(dt: number) {
    if (!this.hostage || !this.takerAI) {
      this.execCountdown = null;
      return;
    }
    const taker = this.takerAI.unit;
    if (this.hostage.alive && !this.hostage.secured && taker.alive && taker.alerted) {
      if (taker.stunT <= 0) this.takerAI.execT -= dt;
      this.execCountdown = Math.max(0, this.takerAI.execT);
      if (this.takerAI.execT <= 0) {
        this.hostage.alive = false;
      }
    } else {
      this.execCountdown = null;
    }
    if (this.hostage.alive && !this.hostage.secured && !taker.alive) {
      const near = this.troopers.some((t) => t.alive && dist(t.pos, this.hostage!.pos) <= SECURE_RANGE);
      if (near) {
        this.hostage.secured = true;
        this.events.secured = true;
      }
    }
  }

  private updateStats() {
    for (const s of this.events.shots) {
      if (s.bySwat) {
        this.stats.shots++;
        if (s.hit) this.stats.hits++;
      }
    }
    for (const d of this.events.deaths) {
      if (d.team === 'tango') this.stats.kills++;
      else this.stats.lost++;
    }
  }

  private checkEnd() {
    if (this.hostage && !this.hostage.alive) {
      this.phase = 'lost';
      this.reason = 'The hostage was executed.';
      return;
    }
    if (!this.troopers.some((t) => t.alive)) {
      this.phase = 'lost';
      this.reason = 'Your squad was wiped out.';
      return;
    }
    const cleared = this.aliveTangos() === 0;
    if (cleared && (this.def.objective === 'clear' || (this.hostage && this.hostage.secured))) {
      this.phase = 'won';
    }
  }

  result(): MissionResult {
    const won = this.phase === 'won';
    const noLosses = this.stats.lost === 0;
    const underPar = this.time <= this.def.parTime;
    const stars = won ? 1 + (noLosses ? 1 : 0) + (underPar ? 1 : 0) : 0;
    return {
      won, reason: this.reason, time: this.time, parTime: this.def.parTime,
      stars, starDetail: { done: won, noLosses, underPar },
      kills: this.stats.kills, lost: this.stats.lost, shots: this.stats.shots, hits: this.stats.hits,
    };
  }
}

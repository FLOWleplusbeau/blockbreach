import { angleTo, dist, type V2 } from '../core/math';
import { WEAPONS, type WeaponDef } from '../data/weapons';
import { CLASSES, type ClassId } from '../data/classes';
import type { Door, World } from './world';

export type Team = 'swat' | 'tango';

export interface Unit {
  id: number;
  team: Team;
  name: string;
  cls: ClassId | null;
  pos: V2;
  facing: number;
  /** Facing to hold when neither moving nor engaging. */
  baseFacing: number;
  moveDir: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  speed: number;
  turnRate: number;
  viewCone: number;
  viewRange: number;
  weapon: WeaponDef;
  /** Multiplier on weapon aimTime — reaction quality. */
  reaction: number;
  kickTime: number;
  aimT: number;
  fireCd: number;
  stunT: number;
  moving: boolean;
  target: Unit | null;
  path: V2[];
  pathI: number;
  wantDoor: Door | null;
  /** Tangos: has this unit noticed trouble (shoots faster, moves to noise). */
  alerted: boolean;
  /** Render bookkeeping for fog of war. */
  seen: boolean;
  everSeen: boolean;
  lastKnown: V2 | null;
}

let nextId = 1;

export function makeTrooper(cls: ClassId, name: string, pos: V2): Unit {
  const def = CLASSES[cls];
  return {
    id: nextId++, team: 'swat', name, cls,
    pos: { ...pos }, facing: -Math.PI / 2, baseFacing: -Math.PI / 2, moveDir: 0,
    hp: def.hp, maxHp: def.hp, alive: true,
    speed: def.speed, turnRate: 9,
    viewCone: def.viewCone, viewRange: def.viewRange,
    weapon: WEAPONS[def.weapon], reaction: 1, kickTime: def.kickTime,
    aimT: 0, fireCd: 0, stunT: 0, moving: false, target: null,
    path: [], pathI: 0, wantDoor: null,
    alerted: false, seen: true, everSeen: true, lastKnown: null,
  };
}

export function makeEnemy(pos: V2, facing: number | null, taker: boolean): Unit {
  return {
    id: nextId++, team: 'tango', name: taker ? 'TAKER' : 'TANGO', cls: null,
    pos: { ...pos },
    facing: facing ?? Math.random() * Math.PI * 2,
    baseFacing: facing ?? Math.random() * Math.PI * 2,
    moveDir: 0,
    hp: 70, maxHp: 70, alive: true,
    speed: 2.6, turnRate: 6,
    viewCone: (80 * Math.PI) / 180, viewRange: 11,
    weapon: taker ? WEAPONS.pistol : WEAPONS.ak,
    reaction: 1.15 + Math.random() * 0.9, kickTime: 0.6,
    aimT: 0, fireCd: 0, stunT: 0, moving: false, target: null,
    path: [], pathI: 0, wantDoor: null,
    alerted: false, seen: false, everSeen: false, lastKnown: null,
  };
}

export type MoveResult = 'idle' | 'moving' | 'blocked' | 'arrived';

/**
 * Advance the unit along its path. Stops in front of closed doors and requests
 * them via `wantDoor` (the mission advances door timers).
 */
export function moveAlongPath(u: Unit, dt: number, world: World): MoveResult {
  u.moving = false;
  u.wantDoor = null;
  if (u.pathI >= u.path.length) return 'idle';
  const target = u.path[u.pathI];
  const d = dist(u.pos, target);
  if (d < 0.08) {
    u.pathI++;
    if (u.pathI >= u.path.length) return 'arrived';
    return 'moving';
  }
  const dir = angleTo(u.pos, target);
  // closed door ahead? stop and work on it
  const aheadX = u.pos.x + Math.cos(dir) * 0.55;
  const aheadY = u.pos.y + Math.sin(dir) * 0.55;
  const door = world.doorAt(Math.floor(aheadX), Math.floor(aheadY));
  if (door && door.state === 'closed') {
    u.wantDoor = door;
    return 'blocked';
  }
  const step = Math.min(u.speed * dt, d);
  u.pos.x += Math.cos(dir) * step;
  u.pos.y += Math.sin(dir) * step;
  u.moveDir = dir;
  u.moving = true;
  if (dist(u.pos, target) < 0.08) {
    u.pathI++;
    if (u.pathI >= u.path.length) return 'arrived';
  }
  return 'moving';
}

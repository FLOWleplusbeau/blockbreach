import { angleTo, dist, v2, type V2 } from '../core/math';
import { findPath } from './nav';
import type { Unit } from './unit';
import type { World } from './world';

export type AiState = 'idle' | 'patrol' | 'investigate' | 'engage' | 'hunt';

export interface EnemyAI {
  unit: Unit;
  state: AiState;
  route: V2[] | null;
  routeI: number;
  routeDir: 1 | -1;
  waitT: number;
  sideT: number;
  lostT: number;
  lastKnownEnemy: V2 | null;
  investigatePos: V2 | null;
  taker: boolean;
  /** Hostage execution countdown, runs while the taker is alerted and not stunned. */
  execT: number;
}

export const EXEC_TIME = 12;

export function makeAI(unit: Unit, route: V2[] | null, taker: boolean): EnemyAI {
  return {
    unit, state: route ? 'patrol' : 'idle',
    route, routeI: 0, routeDir: 1,
    waitT: 0, sideT: 1 + Math.random() * 1.5, lostT: 0,
    lastKnownEnemy: null, investigatePos: null,
    taker, execT: EXEC_TIME,
  };
}

export function noiseHeard(ai: EnemyAI, pos: V2, r: number) {
  const u = ai.unit;
  if (!u.alive || dist(u.pos, pos) > r) return;
  u.alerted = true;
  if (ai.taker) return; // the taker stays put — his job is the hostage
  if (ai.state === 'engage' || ai.state === 'hunt') return;
  ai.state = 'investigate';
  ai.investigatePos = v2(pos.x + (Math.random() - 0.5), pos.y + (Math.random() - 0.5));
  ai.waitT = 0.3 + Math.random() * 0.5; // hesitation before moving
  u.path = [];
}

export function updateEnemyAI(ai: EnemyAI, world: World, dt: number) {
  const u = ai.unit;
  if (!u.alive || u.stunT > 0) {
    u.path = [];
    return;
  }

  if (u.target) {
    // combat.ts found someone to shoot — stand and fight, with the odd sidestep
    if (ai.state !== 'engage') u.path = []; // drop whatever walk was in progress
    ai.state = 'engage';
    u.alerted = true;
    ai.lastKnownEnemy = { ...u.target.pos };
    ai.lostT = 0;
    ai.sideT -= dt;
    if (ai.sideT <= 0) {
      ai.sideT = 1.4 + Math.random() * 1.4;
      if (Math.random() < 0.35 && !ai.taker) {
        const tx = Math.floor(u.pos.x) + (Math.random() < 0.5 ? -1 : 1);
        const ty = Math.floor(u.pos.y) + (Math.random() < 0.5 ? -1 : 1);
        if (world.walkable(tx, ty)) {
          u.path = findPath(world, u.pos, v2(tx + 0.5, ty + 0.5));
          u.pathI = 0;
        }
      }
    }
    return;
  }

  switch (ai.state) {
    case 'engage': {
      ai.lostT += dt;
      if (ai.lostT > 1.2) {
        if (!ai.taker && ai.lastKnownEnemy) {
          ai.state = 'hunt';
          u.path = findPath(world, u.pos, ai.lastKnownEnemy);
          u.pathI = 0;
        } else {
          ai.state = 'idle';
          ai.waitT = 2;
        }
      }
      break;
    }
    case 'hunt': {
      if (u.pathI >= u.path.length) {
        ai.state = 'idle';
        ai.waitT = 2.5;
        u.baseFacing = Math.random() * Math.PI * 2;
      }
      break;
    }
    case 'investigate': {
      if (ai.waitT > 0) {
        ai.waitT -= dt;
        if (ai.investigatePos) u.baseFacing = angleTo(u.pos, ai.investigatePos);
        break;
      }
      if (ai.investigatePos && u.path.length === 0) {
        u.path = findPath(world, u.pos, ai.investigatePos);
        u.pathI = 0;
        if (u.path.length === 0) {
          ai.state = 'idle';
          break;
        }
      }
      if (u.pathI >= u.path.length) {
        ai.investigatePos = null;
        ai.state = 'idle';
        ai.waitT = 2;
        u.baseFacing = Math.random() * Math.PI * 2;
      }
      break;
    }
    case 'idle': {
      if (ai.waitT > 0) {
        ai.waitT -= dt;
        break;
      }
      if (ai.route) {
        ai.state = 'patrol';
      }
      break;
    }
    case 'patrol': {
      if (!ai.route) {
        ai.state = 'idle';
        break;
      }
      if (u.path.length > 0 && u.pathI < u.path.length) break; // en route
      if (u.path.length > 0) {
        // reached a patrol point — pause, then ping-pong to the next
        ai.routeI += ai.routeDir;
        if (ai.routeI >= ai.route.length || ai.routeI < 0) {
          ai.routeDir = -ai.routeDir as 1 | -1;
          ai.routeI += ai.routeDir * 2;
        }
        u.path = [];
        ai.state = 'idle';
        ai.waitT = 1 + Math.random();
        break;
      }
      u.path = findPath(world, u.pos, ai.route[ai.routeI]);
      u.pathI = 0;
      if (u.path.length === 0) {
        ai.state = 'idle';
        ai.waitT = 3;
      }
      break;
    }
  }
}

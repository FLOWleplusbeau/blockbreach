import type { V2 } from '../core/math';
import { findPath } from './nav';
import type { World } from './world';

export type GoCode = 'A' | 'B' | 'C';
export const GO_CODES: GoCode[] = ['A', 'B', 'C'];

export interface Waypoint {
  pos: V2;
  /** Route from the previous waypoint (or trooper start), for drawing. Recomputed on execution. */
  path: V2[];
  /** Face this way on arrival (radians), if set. */
  facing: number | null;
  /** Hold at this waypoint until the go-code is fired. */
  goCode: GoCode | null;
  /** Throw a flashbang at this point on arrival. */
  throwTo: V2 | null;
}

export type PlanState = 'idle' | 'move' | 'hold' | 'throw';

export interface TrooperPlan {
  wps: Waypoint[];
  /** Index of the waypoint currently being traveled to / held at. */
  cur: number;
  state: PlanState;
  throwT: number;
}

export function newPlan(): TrooperPlan {
  return { wps: [], cur: 0, state: 'idle', throwT: 0 };
}

/** Append a waypoint routed from the previous one (or the trooper's position). */
export function addWaypoint(plan: TrooperPlan, world: World, unitPos: V2, to: V2): Waypoint | null {
  const from = plan.wps.length > 0 ? plan.wps[plan.wps.length - 1].pos : unitPos;
  const path = findPath(world, from, to);
  if (path.length === 0) return null;
  const wp: Waypoint = { pos: { ...path[path.length - 1] }, path, facing: null, goCode: null, throwTo: null };
  plan.wps.push(wp);
  return wp;
}

/** Delete waypoint i and everything after it. */
export function deleteFrom(plan: TrooperPlan, i: number) {
  plan.wps.length = Math.min(plan.wps.length, Math.max(0, i));
  if (plan.cur >= plan.wps.length) {
    plan.cur = plan.wps.length;
    if (plan.state === 'move' || plan.state === 'hold') plan.state = 'idle';
  }
}

/** Attach a flashbang throw to the last waypoint, creating one in place if the plan is empty. */
export function setThrow(plan: TrooperPlan, unitPos: V2, target: V2) {
  if (plan.wps.length === 0 || plan.cur >= plan.wps.length) {
    plan.wps.push({ pos: { ...unitPos }, path: [{ ...unitPos }], facing: null, goCode: null, throwTo: { ...target } });
    if (plan.state === 'hold') plan.state = 'idle';
  } else {
    plan.wps[plan.wps.length - 1].throwTo = { ...target };
  }
}

/** The position a new waypoint/throw would originate from. */
export function planEnd(plan: TrooperPlan, unitPos: V2): V2 {
  return plan.wps.length > 0 ? plan.wps[plan.wps.length - 1].pos : unitPos;
}

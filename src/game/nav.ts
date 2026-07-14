import { v2, type V2 } from '../core/math';
import { World } from './world';

export const UNIT_RADIUS = 0.3;

/** A* over the tile grid (8-directional, no corner cutting) + line-of-walk smoothing. */
export function findPath(world: World, from: V2, to: V2): V2[] {
  const { w, h } = world;
  const startX = Math.floor(from.x);
  const startY = Math.floor(from.y);
  let goal = nearestWalkableTile(world, Math.floor(to.x), Math.floor(to.y));
  if (!goal) return [];
  const start = nearestWalkableTile(world, startX, startY);
  if (!start) return [];

  const startI = start.y * w + start.x;
  const goalI = goal.y * w + goal.x;

  if (startI === goalI) {
    const end = world.walkable(Math.floor(to.x), Math.floor(to.y)) ? { ...to } : v2(goal.x + 0.5, goal.y + 0.5);
    return smooth(world, [{ ...from }, end]);
  }

  const g = new Float32Array(w * h).fill(Infinity);
  const cameFrom = new Int32Array(w * h).fill(-1);
  const closed = new Uint8Array(w * h);
  g[startI] = 0;
  const open: number[] = [startI];
  const f = new Float32Array(w * h).fill(Infinity);
  f[startI] = octile(start.x, start.y, goal.x, goal.y);

  while (open.length > 0) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (f[open[i]] < f[open[best]]) best = i;
    const cur = open[best];
    open[best] = open[open.length - 1];
    open.pop();
    if (cur === goalI) break;
    if (closed[cur]) continue;
    closed[cur] = 1;
    const cx = cur % w;
    const cy = (cur / w) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (!world.walkable(nx, ny)) continue;
        // no cutting corners diagonally past a wall
        if (dx !== 0 && dy !== 0 && (!world.walkable(cx + dx, cy) || !world.walkable(cx, cy + dy))) continue;
        const ni = ny * w + nx;
        if (closed[ni]) continue;
        const cost = dx !== 0 && dy !== 0 ? 1.4142 : 1;
        const ng = g[cur] + cost;
        if (ng < g[ni]) {
          g[ni] = ng;
          f[ni] = ng + octile(nx, ny, goal.x, goal.y);
          cameFrom[ni] = cur;
          open.push(ni);
        }
      }
    }
  }

  if (cameFrom[goalI] === -1 && goalI !== startI) return [];

  const tilePath: V2[] = [];
  let node = goalI;
  while (node !== -1) {
    tilePath.push(v2((node % w) + 0.5, ((node / w) | 0) + 0.5));
    node = cameFrom[node];
  }
  tilePath.reverse();

  const pts: V2[] = [{ ...from }, ...tilePath];
  // exact destination if it sits on a walkable tile
  if (world.walkable(Math.floor(to.x), Math.floor(to.y))) pts.push({ ...to });
  return smooth(world, pts);
}

function octile(x0: number, y0: number, x1: number, y1: number): number {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  return Math.max(dx, dy) + 0.4142 * Math.min(dx, dy);
}

function nearestWalkableTile(world: World, x: number, y: number): { x: number; y: number } | null {
  if (world.walkable(x, y)) return { x, y };
  for (let r = 1; r <= 4; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (world.walkable(x + dx, y + dy)) return { x: x + dx, y: y + dy };
      }
    }
  }
  return null;
}

/** Greedy string-pulling: skip intermediate points reachable in a straight walkable line. */
function smooth(world: World, pts: V2[]): V2[] {
  if (pts.length <= 2) return pts;
  const out: V2[] = [pts[0]];
  let i = 0;
  while (i < pts.length - 1) {
    let j = pts.length - 1;
    while (j > i + 1 && !world.lineWalkable(pts[i], pts[j], UNIT_RADIUS)) j--;
    out.push(pts[j]);
    i = j;
  }
  return out;
}

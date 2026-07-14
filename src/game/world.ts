import { v2, type V2 } from '../core/math';

export const enum Tile {
  Floor = 0,
  Wall = 1,
  Door = 2,
}

export type DoorState = 'closed' | 'open' | 'broken';
export type DoorMode = 'quiet' | 'kick';

export interface Door {
  x: number;
  y: number;
  /** Door slab lies along the X axis (sits in a horizontal wall run). */
  horizontal: boolean;
  state: DoorState;
  mode: DoorMode;
  /** 0..1 opening progress while a unit works on it. */
  openT: number;
}

export interface EnemySpawn {
  pos: V2;
  facing: number | null;
  taker: boolean;
}

const FACING_CHARS: Record<string, number> = {
  '>': 0,
  v: Math.PI / 2,
  '<': Math.PI,
  '^': -Math.PI / 2,
};

export class World {
  w: number;
  h: number;
  tiles: Uint8Array;
  doors: Door[] = [];
  private doorIndex = new Map<number, Door>();

  deploy: V2[] = [];
  enemySpawns: EnemySpawn[] = [];
  patrols: V2[][] = [];
  hostage: V2 | null = null;

  constructor(grid: string[]) {
    this.h = grid.length;
    this.w = grid[0].length;
    for (const row of grid) {
      if (row.length !== this.w) {
        throw new Error(`map row width mismatch: expected ${this.w}, got ${row.length} in "${row}"`);
      }
    }
    this.tiles = new Uint8Array(this.w * this.h);
    const patrolMap = new Map<string, V2[]>();

    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const c = grid[y][x];
        const center = v2(x + 0.5, y + 0.5);
        let tile = Tile.Floor;
        if (c === '#') tile = Tile.Wall;
        else if (c === '-' || c === '|') {
          tile = Tile.Door;
          const door: Door = { x, y, horizontal: c === '-', state: 'closed', mode: 'quiet', openT: 0 };
          this.doors.push(door);
          this.doorIndex.set(y * this.w + x, door);
        } else if (c === 'd') this.deploy.push(center);
        else if (c === 'e') this.enemySpawns.push({ pos: center, facing: null, taker: false });
        else if (c in FACING_CHARS) this.enemySpawns.push({ pos: center, facing: FACING_CHARS[c], taker: false });
        else if (c === 'x') this.enemySpawns.push({ pos: center, facing: null, taker: true });
        else if (c === 'h') this.hostage = center;
        else if (c >= '1' && c <= '9') {
          if (!patrolMap.has(c)) patrolMap.set(c, []);
          patrolMap.get(c)!.push(center);
        }
        this.tiles[y * this.w + x] = tile;
      }
    }
    for (const [digit, pts] of [...patrolMap.entries()].sort()) {
      if (pts.length < 2) throw new Error(`patrol route ${digit} needs at least 2 points`);
      this.patrols.push(pts);
    }
    if (this.deploy.length < 4) throw new Error('map needs at least 4 deploy tiles');
  }

  tile(x: number, y: number): Tile {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return Tile.Wall;
    return this.tiles[y * this.w + x];
  }

  doorAt(x: number, y: number): Door | undefined {
    return this.doorIndex.get(y * this.w + x);
  }

  blocksSight(x: number, y: number): boolean {
    const t = this.tile(x, y);
    if (t === Tile.Wall) return true;
    if (t === Tile.Door) return this.doorAt(x, y)!.state === 'closed';
    return false;
  }

  blocksMove(x: number, y: number): boolean {
    return this.blocksSight(x, y);
  }

  /** Walls only — doors count as passable (they get opened). Used for planning/pathfinding. */
  walkable(x: number, y: number): boolean {
    return this.tile(x, y) !== Tile.Wall;
  }

  /**
   * Grid DDA raycast. Returns distance to the first blocking tile edge, capped at maxDist.
   * `blocks` decides what stops the ray.
   */
  raycast(ox: number, oy: number, dx: number, dy: number, maxDist: number, blocks: (x: number, y: number) => boolean): number {
    let tx = Math.floor(ox);
    let ty = Math.floor(oy);
    if (blocks(tx, ty)) return 0;
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    let tMaxX = dx !== 0 ? (dx > 0 ? tx + 1 - ox : ox - tx) * tDeltaX : Infinity;
    let tMaxY = dy !== 0 ? (dy > 0 ? ty + 1 - oy : oy - ty) * tDeltaY : Infinity;
    for (;;) {
      let t: number;
      if (tMaxX < tMaxY) {
        t = tMaxX;
        tMaxX += tDeltaX;
        tx += stepX;
      } else {
        t = tMaxY;
        tMaxY += tDeltaY;
        ty += stepY;
      }
      if (t > maxDist) return maxDist;
      if (blocks(tx, ty)) return t;
    }
  }

  lineOfSight(a: V2, b: V2): boolean {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d < 1e-6) return true;
    const dx = (b.x - a.x) / d;
    const dy = (b.y - a.y) / d;
    return this.raycast(a.x, a.y, dx, dy, d, (x, y) => this.blocksSight(x, y)) >= d - 1e-6;
  }

  /** Can a circle of radius r travel the straight line a→b without touching walls? Doors are fine. */
  lineWalkable(a: V2, b: V2, r: number): boolean {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(d / 0.2));
    for (let i = 0; i <= steps; i++) {
      const px = a.x + ((b.x - a.x) * i) / steps;
      const py = a.y + ((b.y - a.y) * i) / steps;
      if (
        !this.walkable(Math.floor(px), Math.floor(py)) ||
        !this.walkable(Math.floor(px + r), Math.floor(py)) ||
        !this.walkable(Math.floor(px - r), Math.floor(py)) ||
        !this.walkable(Math.floor(px), Math.floor(py + r)) ||
        !this.walkable(Math.floor(px), Math.floor(py - r))
      ) {
        return false;
      }
    }
    return true;
  }
}

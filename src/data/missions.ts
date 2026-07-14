/**
 * Missions are ASCII grids, one char per tile:
 *   #        wall
 *   .        floor
 *   -  |     door (in a horizontal / vertical wall run)
 *   d        deploy zone tile
 *   e        enemy, random facing
 *   ^ v < >  enemy facing up / down / left / right
 *   1-9      patrol route point; same digit = same route (scan order, ping-pong).
 *            Each route spawns one enemy at its first point.
 *   h        hostage    x  hostage-taker (executes the hostage when alerted)
 * New mission = new entry here. Zero code.
 */
export interface MissionDef {
  id: string;
  name: string;
  briefing: string;
  objective: 'clear' | 'rescue';
  /** Finish under this for the time star (seconds). */
  parTime: number;
  grid: string[];
}

export const MISSIONS: MissionDef[] = [
  {
    id: 'shakedown',
    name: 'SHAKEDOWN',
    briefing:
      'A stash house with four guards. Two front doors, three rooms. ' +
      'Learn the trade: plan paths, watch your facings, breach together.',
    objective: 'clear',
    parTime: 60,
    grid: [
      '##########################',
      '#........#......#........#',
      '#...v....#..e...#....<...#',
      '#........#......#........#',
      '#........#......#........#',
      '####-#######-######-######',
      '#........................#',
      '#...........e............#',
      '#........................#',
      '#........................#',
      '######-###########-#######',
      '#........................#',
      '#..dddd..........dddd....#',
      '#..dddd..........dddd....#',
      '#........................#',
      '##########################',
    ],
  },
  {
    id: 'compound',
    name: 'COMPOUND',
    briefing:
      'A walled compound, eight hostiles, sentries circling the yard. ' +
      'Three ways in — north, west, south. Sync your entries with go-codes and lead with flashbangs.',
    objective: 'clear',
    parTime: 120,
    grid: [
      '##################################',
      '#................................#',
      '#................................#',
      '#.......###############-######...#',
      '#....1..#..........#.........#.2.#',
      '#.......#....e.....#....<....#...#',
      '#.......#..........|.........#...#',
      '#.......#......e...#.........#...#',
      '#.......|..........#.........#...#',
      '#.......#..........#.........#...#',
      '#.......#####-###########-####...#',
      '#..ddd..#.....#..............#...#',
      '#..ddd..#..e..#.......v......#...#',
      '#..ddd..#.....#..............#...#',
      '#.......#.....|..............#...#',
      '#.......#.....#..............#...#',
      '#.......#.....#...........e..#...#',
      '#....1..#.....#..............#.2.#',
      '#.......###########-##########...#',
      '#................................#',
      '#................................#',
      '##################################',
    ],
  },
  {
    id: 'motel',
    name: 'MOTEL SIEGE',
    briefing:
      'Hostage held in room 1 of a roadside motel — the taker executes if he smells trouble. ' +
      'Guards in the rooms, the corridor and the lot. Get to him fast, or get to him quiet.',
    objective: 'rescue',
    parTime: 150,
    grid: [
      '##############################',
      '#.....#.....#.....#.....#....#',
      '#.h...#..e..#.....#..e..#....#',
      '#.x...#.....#.....#.....#..>.#',
      '#.....#.....#.....#.....#....#',
      '#.....#.....#.....#.....#....#',
      '#.....#.....#.....#.....#....#',
      '###-#####-#####-#####-####-###',
      '#...1....................1...#',
      '#.........e........v.........#',
      '#............................#',
      '#######-##############-#######',
      '#............................#',
      '#.....e................e.....#',
      '#............................#',
      '#..dddddd....................#',
      '#..dddddd....................#',
      '#..dddddd....................#',
      '#............................#',
      '##############################',
    ],
  },
];

export function missionById(id: string): MissionDef {
  return MISSIONS.find((m) => m.id === id) ?? MISSIONS[0];
}

const STARS_KEY = (id: string) => `bb_stars_${id}`;

export function loadStars(id: string): number {
  const n = parseInt(localStorage.getItem(STARS_KEY(id)) ?? '0');
  return Number.isFinite(n) ? Math.max(0, Math.min(3, n)) : 0;
}

export function saveStars(id: string, stars: number) {
  if (stars > loadStars(id)) localStorage.setItem(STARS_KEY(id), String(stars));
}

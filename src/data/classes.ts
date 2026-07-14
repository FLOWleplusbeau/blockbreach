import type { WeaponId } from './weapons';

export type ClassId = 'assaulter' | 'pointman' | 'breacher' | 'marksman';

export interface ClassDef {
  id: ClassId;
  name: string;
  desc: string;
  weapon: WeaponId;
  /** Tiles per second. */
  speed: number;
  /** View cone in radians. */
  viewCone: number;
  viewRange: number;
  hp: number;
  /** Seconds to kick a door open. */
  kickTime: number;
  /** Short letter for HUD portraits. */
  icon: string;
}

const deg = (d: number) => (d * Math.PI) / 180;

export const CLASSES: Record<ClassId, ClassDef> = {
  assaulter: {
    id: 'assaulter', name: 'Assaulter', icon: 'A',
    desc: 'M4 carbine. Balanced speed, vision and firepower.',
    weapon: 'ar', speed: 3.2, viewCone: deg(100), viewRange: 13, hp: 100, kickTime: 0.35,
  },
  pointman: {
    id: 'pointman', name: 'Pointman', icon: 'P',
    desc: 'MP5. Fastest mover, widest vision, short reach.',
    weapon: 'smg', speed: 4.1, viewCone: deg(120), viewRange: 10, hp: 100, kickTime: 0.3,
  },
  breacher: {
    id: 'breacher', name: 'Breacher', icon: 'B',
    desc: 'M870 shotgun. Kicks doors instantly, deadly up close.',
    weapon: 'shotgun', speed: 3.2, viewCone: deg(90), viewRange: 11, hp: 110, kickTime: 0.05,
  },
  marksman: {
    id: 'marksman', name: 'Marksman', icon: 'M',
    desc: 'Mk14 DMR. Long, narrow vision. One shot, one kill — but slow.',
    weapon: 'dmr', speed: 2.7, viewCone: deg(70), viewRange: 22, hp: 90, kickTime: 0.45,
  },
};

export const CLASS_IDS: ClassId[] = ['assaulter', 'pointman', 'breacher', 'marksman'];

export const CALLSIGNS = ['RAM', 'GHOST', 'TEX', 'HAVOC'];

const SQUAD_KEY = 'bb_squad';
const DEFAULT_SQUAD: ClassId[] = ['pointman', 'assaulter', 'breacher', 'marksman'];

export function loadSquad(): ClassId[] {
  try {
    const raw = localStorage.getItem(SQUAD_KEY);
    if (!raw) return [...DEFAULT_SQUAD];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr) || arr.length !== 4) return [...DEFAULT_SQUAD];
    return arr.map((c) => (c in CLASSES ? (c as ClassId) : 'assaulter'));
  } catch {
    return [...DEFAULT_SQUAD];
  }
}

export function saveSquad(squad: ClassId[]) {
  localStorage.setItem(SQUAD_KEY, JSON.stringify(squad));
}

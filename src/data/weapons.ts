export type WeaponId = 'ar' | 'smg' | 'shotgun' | 'dmr' | 'ak' | 'pistol';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  damage: number;
  /** Shots per second once aimed. */
  rof: number;
  /** Seconds from acquiring a target to the first shot (modified by unit reaction). */
  aimTime: number;
  /** Max engagement distance in tiles. */
  range: number;
  /** Hit chance at point blank / at max range. */
  baseAcc: number;
  endAcc: number;
  /** Accuracy multiplier while the shooter is moving. */
  moveAccMult: number;
  /** Noise radius per shot, in tiles. */
  noise: number;
  /** Synth pitch hint for audio. */
  pitch: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  ar: {
    id: 'ar', name: 'M4 Carbine',
    damage: 40, rof: 5, aimTime: 0.25, range: 13,
    baseAcc: 0.85, endAcc: 0.45, moveAccMult: 0.55, noise: 11, pitch: 220,
  },
  smg: {
    id: 'smg', name: 'MP5',
    damage: 26, rof: 9, aimTime: 0.18, range: 9,
    baseAcc: 0.8, endAcc: 0.35, moveAccMult: 0.7, noise: 9, pitch: 300,
  },
  shotgun: {
    id: 'shotgun', name: 'M870',
    damage: 95, rof: 1.2, aimTime: 0.3, range: 6,
    baseAcc: 0.92, endAcc: 0.5, moveAccMult: 0.65, noise: 13, pitch: 120,
  },
  dmr: {
    id: 'dmr', name: 'Mk14 DMR',
    damage: 85, rof: 1.6, aimTime: 0.45, range: 22,
    baseAcc: 0.97, endAcc: 0.75, moveAccMult: 0.25, noise: 13, pitch: 160,
  },
  ak: {
    id: 'ak', name: 'AKM',
    damage: 24, rof: 3.5, aimTime: 0.6, range: 11,
    baseAcc: 0.42, endAcc: 0.14, moveAccMult: 0.5, noise: 12, pitch: 190,
  },
  pistol: {
    id: 'pistol', name: 'Pistol',
    damage: 18, rof: 3, aimTime: 0.5, range: 8,
    baseAcc: 0.36, endAcc: 0.12, moveAccMult: 0.6, noise: 9, pitch: 340,
  },
};

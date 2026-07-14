import './style.css';
import { MISSIONS, saveStars, type MissionDef } from './data/missions';
import type { ClassId } from './data/classes';
import { GameSession } from './game/session';
import type { MissionResult } from './game/mission';
import { showTitle } from './ui/title';
import { showSquad } from './ui/squad';
import { showDebrief } from './ui/debrief';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const overlay = document.getElementById('overlay-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud')!;
const titleEl = document.getElementById('screen-title')!;
const squadEl = document.getElementById('screen-squad')!;
const debriefEl = document.getElementById('screen-debrief')!;

let session: GameSession | null = null;
let currentDef: MissionDef = MISSIONS[0];
let currentSquad: ClassId[] = [];

function show(el: HTMLElement, visible: boolean) {
  el.classList.toggle('hidden', !visible);
}

function killSession() {
  session?.dispose();
  session = null;
}

function toTitle() {
  killSession();
  show(titleEl, true);
  show(squadEl, false);
  show(debriefEl, false);
  show(hudRoot, false);
  showTitle(titleEl, toSquad);
}

function toSquad(def: MissionDef) {
  currentDef = def;
  killSession();
  show(titleEl, false);
  show(debriefEl, false);
  show(squadEl, true);
  showSquad(squadEl, def, toTitle, (squad) => startGame(def, squad));
}

function startGame(def: MissionDef, squad: ClassId[]) {
  currentDef = def;
  currentSquad = squad;
  killSession();
  show(titleEl, false);
  show(squadEl, false);
  show(debriefEl, false);
  show(hudRoot, true);
  session = new GameSession(canvas, overlay, hudRoot, def, squad, onEnd);
  session.onRestart = () => startGame(currentDef, currentSquad);
}

function onEnd(result: MissionResult) {
  killSession();
  saveStars(currentDef.id, result.stars);
  show(hudRoot, false);
  show(debriefEl, true);
  const idx = MISSIONS.indexOf(currentDef);
  const hasNext = idx >= 0 && idx < MISSIONS.length - 1;
  showDebrief(debriefEl, currentDef, result, hasNext, {
    onRetry: () => startGame(currentDef, currentSquad),
    onNext: () => toSquad(MISSIONS[idx + 1]),
    onMenu: toTitle,
  });
}

toTitle();

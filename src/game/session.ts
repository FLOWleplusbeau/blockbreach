import * as THREE from 'three';
import { Input } from '../core/input';
import { startLoop } from '../core/loop';
import { angleTo, clamp, v2, type V2 } from '../core/math';
import { CLASSES, type ClassId } from '../data/classes';
import type { MissionDef } from '../data/missions';
import { Sfx } from './audio';
import { Mission, type MissionResult } from './mission';
import { GO_CODES, planEnd, type GoCode } from './plan';
import type { Unit } from './unit';
import { Tile, type Door } from './world';
import { Hud, type HudData } from '../ui/hud';

export const TROOPER_COLORS = ['#4da3ff', '#41d98d', '#ffb84d', '#c98bff'];

interface UnitVis {
  group: THREE.Group;
  mat: THREE.MeshLambertMaterial;
  deathT: number;
  bledOut: boolean;
}

interface DoorVis {
  hinge: THREE.Group;
  door: Door;
  angle: number;
}

interface Tracer {
  from: V2;
  to: V2;
  age: number;
}

interface Fx {
  pos: V2;
  age: number;
  r?: number;
}

type DragKind = 'facing' | 'deploy' | 'pan' | 'maybe-add';

export class GameSession {
  mission: Mission;
  selT = 0;
  selWp: number | null = null;
  tool: 'flash' | null = null;

  private overlay: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private fogCanvas = document.createElement('canvas');
  private fogCtx = this.fogCanvas.getContext('2d')!;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  private view = { cx: 0, cy: 0, scale: 30, minScale: 10 };
  private hud: Hud;
  private input = new Input();
  private sfx = new Sfx();
  private unitVis = new Map<number, UnitVis>();
  private doorVis: DoorVis[] = [];
  private hostageVis: THREE.Group | null = null;
  private tracers: Tracer[] = [];
  private flashFx: Fx[] = [];
  private noiseFx: Fx[] = [];
  private mouse = v2(0, 0);
  private mouseWorld = v2(0, 0);
  private drag: { kind: DragKind; t?: number; i?: number; sx: number; sy: number; active: boolean } | null = null;
  private stop: () => void;
  private endTimer: number | null = null;
  private ended = false;
  private deploySet = new Set<string>();
  private onEnd: (r: MissionResult) => void;
  onRestart: () => void = () => {};

  constructor(
    canvas: HTMLCanvasElement,
    overlay: HTMLCanvasElement,
    hudRoot: HTMLElement,
    def: MissionDef,
    squad: ClassId[],
    onEnd: (r: MissionResult) => void
  ) {
    this.overlay = overlay;
    this.ctx = overlay.getContext('2d')!;
    this.onEnd = onEnd;
    this.mission = new Mission(def, squad);
    for (const d of this.mission.world.deploy) this.deploySet.add(`${Math.floor(d.x)},${Math.floor(d.y)}`);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(0x0b0e13);
    this.buildScene();

    this.hud = new Hud(hudRoot, {
      onPause: () => this.togglePause(),
      onGo: (c) => this.fireGo(c),
      onFlash: () => this.toggleFlashTool(),
      onRestart: () => this.onRestart(),
      onSelect: (i) => this.select(i),
    });

    const { world } = this.mission;
    this.view.cx = world.w / 2;
    this.view.cy = world.h / 2;
    this.fitView();
    window.addEventListener('resize', this.onResize);
    overlay.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mouseup', this.onMouseUp);
    overlay.addEventListener('contextmenu', this.onContextMenu);
    overlay.addEventListener('wheel', this.onWheel, { passive: false });

    this.onResize();
    this.stop = startLoop((dt) => this.step(dt));
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__session = this;
  }

  // ---------- scene ----------

  private buildScene() {
    const { world } = this.mission;
    this.scene.add(new THREE.HemisphereLight(0xaebfd6, 0x2c313a, 1.0));
    const sun = new THREE.DirectionalLight(0xfff0d0, 1.6);
    sun.position.set(world.w * 0.25, 26, world.h * 0.85);
    sun.target.position.set(world.w / 2, 0, world.h / 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const span = Math.max(world.w, world.h) * 0.72;
    sun.shadow.camera.left = -span;
    sun.shadow.camera.right = span;
    sun.shadow.camera.top = span;
    sun.shadow.camera.bottom = -span;
    sun.shadow.camera.far = 80;
    this.scene.add(sun, sun.target);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(world.w, world.h),
      new THREE.MeshLambertMaterial({ color: 0x2b313b })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(world.w / 2, 0, world.h / 2);
    floor.receiveShadow = true;
    this.scene.add(floor);

    const wallGeo = new THREE.BoxGeometry(1, 1.35, 1);
    const wallMat = new THREE.MeshLambertMaterial({ color: 0x59636f });
    for (let y = 0; y < world.h; y++) {
      for (let x = 0; x < world.w; x++) {
        if (world.tile(x, y) !== Tile.Wall) continue;
        const m = new THREE.Mesh(wallGeo, wallMat);
        m.position.set(x + 0.5, 0.675, y + 0.5);
        m.castShadow = true;
        m.receiveShadow = true;
        this.scene.add(m);
      }
    }

    const doorMat = new THREE.MeshLambertMaterial({ color: 0xc8a24a });
    for (const door of world.doors) {
      const hinge = new THREE.Group();
      const slab = new THREE.Mesh(
        door.horizontal ? new THREE.BoxGeometry(0.95, 1.15, 0.16) : new THREE.BoxGeometry(0.16, 1.15, 0.95),
        doorMat
      );
      slab.castShadow = true;
      if (door.horizontal) {
        hinge.position.set(door.x + 0.03, 0, door.y + 0.5);
        slab.position.set(0.475, 0.575, 0);
      } else {
        hinge.position.set(door.x + 0.5, 0, door.y + 0.03);
        slab.position.set(0, 0.575, 0.475);
      }
      hinge.add(slab);
      this.scene.add(hinge);
      this.doorVis.push({ hinge, door, angle: 0 });
    }

    for (let i = 0; i < this.mission.troopers.length; i++) {
      this.addUnitVis(this.mission.troopers[i], new THREE.Color(TROOPER_COLORS[i]));
    }
    for (const e of this.mission.enemies) {
      this.addUnitVis(e, new THREE.Color(e.name === 'TAKER' ? 0x8a2626 : 0xd0554a));
    }
    if (this.mission.hostage) {
      const g = new THREE.Group();
      const mat = new THREE.MeshLambertMaterial({ color: 0xe8d060 });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.45, 12), mat);
      body.position.y = 0.225;
      body.castShadow = true;
      g.add(body);
      g.position.set(this.mission.hostage.pos.x, 0, this.mission.hostage.pos.y);
      g.visible = false;
      this.scene.add(g);
      this.hostageVis = g;
    }
  }

  private addUnitVis(u: Unit, color: THREE.Color) {
    const group = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.55, 12), mat);
    body.position.y = 0.275;
    body.castShadow = true;
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.16), mat);
    nose.position.set(0.3, 0.5, 0);
    group.add(body, nose);
    group.position.set(u.pos.x, 0, u.pos.y);
    if (u.team === 'tango') group.visible = false;
    this.scene.add(group);
    this.unitVis.set(u.id, { group, mat, deathT: -1, bledOut: false });
  }

  // ---------- controls ----------

  togglePause() {
    if (this.mission.phase !== 'plan' && this.mission.phase !== 'run') return;
    this.sfx.ensure();
    this.mission.togglePause();
  }

  fireGo(code: GoCode) {
    this.sfx.ensure();
    this.mission.fireGo(code);
  }

  select(i: number) {
    if (i >= 0 && i < 4) {
      this.selT = i;
      this.selWp = null;
    }
  }

  toggleFlashTool() {
    this.tool = this.tool === 'flash' ? null : 'flash';
  }

  private onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    const dpr = Math.min(window.devicePixelRatio, 2);
    this.overlay.width = w * dpr;
    this.overlay.height = h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.fogCanvas.width = w;
    this.fogCanvas.height = h;
    const { world } = this.mission;
    this.view.minScale = Math.min(w / (world.w + 2), h / (world.h + 2)) * 0.85;
    this.view.scale = clamp(this.view.scale, this.view.minScale, 130);
  };

  private fitView() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const { world } = this.mission;
    this.view.scale = Math.min(w / (world.w + 2), h / (world.h + 2));
  }

  private w2s(p: V2): [number, number] {
    return [
      (p.x - this.view.cx) * this.view.scale + window.innerWidth / 2,
      (p.y - this.view.cy) * this.view.scale + window.innerHeight / 2,
    ];
  }

  private s2w(sx: number, sy: number): V2 {
    return v2(
      this.view.cx + (sx - window.innerWidth / 2) / this.view.scale,
      this.view.cy + (sy - window.innerHeight / 2) / this.view.scale
    );
  }

  private hitTest(sx: number, sy: number): { kind: 'wp'; t: number; i: number } | { kind: 'trooper'; t: number } | { kind: 'door'; door: Door } | { kind: 'map' } {
    // waypoints of the selected trooper get priority, then the others
    const order = [this.selT, ...[0, 1, 2, 3].filter((i) => i !== this.selT)];
    for (const t of order) {
      const plan = this.mission.plans[t];
      for (let i = plan.wps.length - 1; i >= Math.max(plan.cur, 0); i--) {
        const [wx, wy] = this.w2s(plan.wps[i].pos);
        if (Math.hypot(wx - sx, wy - sy) < 13) return { kind: 'wp', t, i };
      }
    }
    for (const t of order) {
      const u = this.mission.troopers[t];
      if (!u.alive) continue;
      const [ux, uy] = this.w2s(u.pos);
      if (Math.hypot(ux - sx, uy - sy) < Math.max(16, 0.45 * this.view.scale)) return { kind: 'trooper', t };
    }
    for (const door of this.mission.world.doors) {
      if (door.state !== 'closed') continue;
      const [dx, dy] = this.w2s(v2(door.x + 0.5, door.y + 0.5));
      if (Math.hypot(dx - sx, dy - sy) < 15) return { kind: 'door', door };
    }
    return { kind: 'map' };
  }

  private onMouseDown = (e: MouseEvent) => {
    e.preventDefault();
    this.sfx.ensure();
    const sx = e.clientX;
    const sy = e.clientY;
    if (e.button === 1) {
      this.drag = { kind: 'pan', sx, sy, active: true };
      return;
    }
    if (e.button !== 0) return;
    const world = this.s2w(sx, sy);

    if (this.tool === 'flash') {
      this.mission.queueThrow(this.selT, world);
      this.tool = null;
      return;
    }

    const hit = this.hitTest(sx, sy);
    if (hit.kind === 'wp') {
      this.selT = hit.t;
      this.selWp = hit.i;
      this.drag = { kind: 'facing', t: hit.t, i: hit.i, sx, sy, active: false };
    } else if (hit.kind === 'trooper') {
      this.selT = hit.t;
      this.selWp = null;
      if (!this.mission.started && this.mission.phase === 'plan') {
        this.drag = { kind: 'deploy', t: hit.t, sx, sy, active: false };
      }
    } else if (hit.kind === 'door') {
      hit.door.mode = hit.door.mode === 'quiet' ? 'kick' : 'quiet';
    } else {
      this.drag = { kind: 'maybe-add', sx, sy, active: false };
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;
    this.mouseWorld = this.s2w(e.clientX, e.clientY);
    const d = this.drag;
    if (!d) return;
    if (!d.active && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 6) d.active = true;
    if (!d.active) return;
    if (d.kind === 'pan') {
      this.view.cx -= e.movementX / this.view.scale;
      this.view.cy -= e.movementY / this.view.scale;
    } else if (d.kind === 'facing' && d.t !== undefined && d.i !== undefined) {
      const wp = this.mission.plans[d.t].wps[d.i];
      if (wp) wp.facing = angleTo(wp.pos, this.mouseWorld);
    } else if (d.kind === 'deploy' && d.t !== undefined) {
      const tx = Math.floor(this.mouseWorld.x);
      const ty = Math.floor(this.mouseWorld.y);
      if (this.deploySet.has(`${tx},${ty}`)) {
        const u = this.mission.troopers[d.t];
        u.pos.x = this.mouseWorld.x;
        u.pos.y = this.mouseWorld.y;
        const plan = this.mission.plans[d.t];
        if (plan.wps.length > 0) {
          plan.wps[0].path = [{ ...u.pos }, ...plan.wps[0].path.slice(1)];
        }
      }
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    const d = this.drag;
    this.drag = null;
    if (!d || e.button !== 0) return;
    if (d.kind === 'maybe-add' && !d.active) {
      const target = this.s2w(e.clientX, e.clientY);
      const { world } = this.mission;
      if (target.x < 0 || target.y < 0 || target.x > world.w || target.y > world.h) return;
      const wp = this.mission.addWaypoint(this.selT, target);
      if (wp) this.selWp = this.mission.plans[this.selT].wps.length - 1;
    }
  };

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    if (this.tool) {
      this.tool = null;
      return;
    }
    const hit = this.hitTest(e.clientX, e.clientY);
    if (hit.kind === 'wp') {
      this.mission.deleteWaypointsFrom(hit.t, hit.i);
      this.selWp = null;
    } else {
      this.selWp = null;
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const f = Math.pow(1.0015, -e.deltaY);
    const before = this.s2w(e.clientX, e.clientY);
    this.view.scale = clamp(this.view.scale * f, this.view.minScale, 130);
    const after = this.s2w(e.clientX, e.clientY);
    this.view.cx += before.x - after.x;
    this.view.cy += before.y - after.y;
  };

  private handleKeys(dt: number) {
    const inp = this.input;
    if (inp.wasPressed('Space')) this.togglePause();
    for (let i = 0; i < 4; i++) if (inp.wasPressed(`Digit${i + 1}`)) this.select(i);
    if (inp.wasPressed('KeyF')) this.toggleFlashTool();
    if (inp.wasPressed('Escape')) {
      this.tool = null;
      this.selWp = null;
    }
    for (const code of GO_CODES) {
      if (inp.wasPressed(`Key${code}`)) {
        if (this.selWp !== null) {
          const wp = this.mission.plans[this.selT].wps[this.selWp];
          if (wp) wp.goCode = wp.goCode === code ? null : code;
        } else {
          this.fireGo(code);
        }
      }
    }
    const pan = (dt * 600) / this.view.scale; // ~600 px/s regardless of zoom
    if (inp.keys.has('ArrowLeft')) this.view.cx -= pan;
    if (inp.keys.has('ArrowRight')) this.view.cx += pan;
    if (inp.keys.has('ArrowUp')) this.view.cy -= pan;
    if (inp.keys.has('ArrowDown')) this.view.cy += pan;
  }

  // ---------- frame ----------

  private step(dt: number) {
    this.handleKeys(dt);
    this.mission.update(dt);
    this.consumeEvents();
    this.checkEnd();
    this.syncMeshes(dt);
    this.updateCamera();
    this.renderer.render(this.scene, this.camera);
    this.drawOverlay(dt);
    this.hud.update(this.hudData());
    this.input.endFrame();
  }

  private consumeEvents() {
    const ev = this.mission.consumeEvents();
    for (const s of ev.shots) {
      this.tracers.push({ from: s.from, to: s.to, age: 0 });
      this.sfx.shot(s.bySwat ? 240 : 180);
    }
    for (const f of ev.flashes) {
      this.flashFx.push({ pos: f, age: 0 });
      this.sfx.flash();
    }
    for (const d of ev.doorOpened) {
      if (d.kicked) this.sfx.kick();
      else this.sfx.doorOpen();
    }
    for (const n of ev.noises) {
      if (n.r >= 9) this.noiseFx.push({ pos: n.pos, age: 0, r: n.r });
    }
    if (ev.goFired.length > 0) this.sfx.go();
    if (ev.deaths.length > 0) this.sfx.death();
    if (ev.secured) this.sfx.secure();
  }

  private checkEnd() {
    if (this.ended) return;
    if (this.mission.phase === 'won' || this.mission.phase === 'lost') {
      this.ended = true;
      if (this.mission.phase === 'won') this.sfx.win();
      else this.sfx.lose();
      this.endTimer = window.setTimeout(() => this.onEnd(this.mission.result()), 1400);
    }
  }

  private updateCamera() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const s = this.view.scale;
    this.camera.left = -w / 2 / s;
    this.camera.right = w / 2 / s;
    this.camera.top = h / 2 / s;
    this.camera.bottom = -h / 2 / s;
    this.camera.position.set(this.view.cx, 40, this.view.cy);
    this.camera.up.set(0, 0, -1);
    this.camera.lookAt(this.view.cx, 0, this.view.cy);
    this.camera.updateProjectionMatrix();
  }

  private syncMeshes(dt: number) {
    for (const u of this.mission.allUnits) {
      const vis = this.unitVis.get(u.id)!;
      vis.group.position.set(u.pos.x, 0, u.pos.y);
      if (u.alive) {
        vis.group.rotation.y = -u.facing;
      } else {
        if (vis.deathT < 0) {
          vis.deathT = 0;
          vis.mat.color.multiplyScalar(0.55);
        }
        if (vis.deathT < 0.3) {
          vis.deathT += dt;
          const k = Math.min(1, vis.deathT / 0.3);
          vis.group.rotation.z = (Math.PI / 2) * k;
          vis.group.position.y = 0.12 * k;
          if (!vis.bledOut && k >= 1) {
            vis.bledOut = true;
            const blood = new THREE.Mesh(
              new THREE.CircleGeometry(0.5, 16),
              new THREE.MeshLambertMaterial({ color: 0x4d1010 })
            );
            blood.rotation.x = -Math.PI / 2;
            blood.position.set(u.pos.x, 0.02, u.pos.y);
            this.scene.add(blood);
          }
        }
      }
      if (u.team === 'tango') {
        vis.group.visible = u.alive ? u.seen : u.everSeen;
      }
    }
    for (const dv of this.doorVis) {
      const door = dv.door;
      let target = 0;
      let speed = 8;
      if (door.state === 'closed') target = -0.35 * door.openT;
      else if (door.state === 'open') target = -1.9;
      else {
        target = -2.5;
        speed = 22;
      }
      dv.angle += (target - dv.angle) * Math.min(1, dt * speed);
      dv.hinge.rotation.y = door.horizontal ? dv.angle : -dv.angle;
    }
    if (this.hostageVis && this.mission.hostage) {
      const hz = this.mission.hostage;
      this.hostageVis.visible = hz.seen;
      const mat = (this.hostageVis.children[0] as THREE.Mesh).material as THREE.MeshLambertMaterial;
      if (!hz.alive) mat.color.set(0x5a4a20);
      else if (hz.secured) mat.color.set(0x5fd06a);
    }
  }

  // ---------- overlay ----------

  private drawOverlay(dt: number) {
    const ctx = this.ctx;
    const W = window.innerWidth;
    const H = window.innerHeight;
    ctx.clearRect(0, 0, W, H);
    const m = this.mission;
    const s = this.view.scale;

    this.drawGridAndDeploy(ctx);
    this.drawFog();
    this.drawMarkers(ctx);
    this.drawPlans(ctx);
    this.drawDoors(ctx);
    this.drawGrenades(ctx);
    this.drawTracersAndFx(ctx, dt);

    // selection ring
    const sel = m.troopers[this.selT];
    if (sel.alive) {
      const [x, y] = this.w2s(sel.pos);
      ctx.strokeStyle = TROOPER_COLORS[this.selT];
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 0.5 * s, 0, Math.PI * 2);
      ctx.stroke();
    }

    // flash tool preview
    if (this.tool === 'flash') {
      const origin = planEnd(m.plans[this.selT], m.troopers[this.selT].pos);
      const land = m.clampThrow(origin, this.mouseWorld);
      const [ox, oy] = this.w2s(origin);
      const [lx, ly] = this.w2s(land);
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(255,230,120,0.9)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ox, oy);
      ctx.lineTo(lx, ly);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(lx, ly, 4.5 * s, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,230,120,0.35)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(lx, ly, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffe678';
      ctx.fill();
    }

    // paused tint
    if (m.phase === 'plan' && m.started) {
      ctx.strokeStyle = 'rgba(110,160,255,0.55)';
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, W - 6, H - 6);
    }
  }

  private drawGridAndDeploy(ctx: CanvasRenderingContext2D) {
    const { world } = this.mission;
    const s = this.view.scale;
    const [x0, y0] = this.w2s(v2(0, 0));
    const [x1, y1] = this.w2s(v2(world.w, world.h));
    if (s > 14) {
      ctx.strokeStyle = 'rgba(255,255,255,0.045)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 0; x <= world.w; x++) {
        const sx = x0 + x * s;
        ctx.moveTo(sx, y0);
        ctx.lineTo(sx, y1);
      }
      for (let y = 0; y <= world.h; y++) {
        const sy = y0 + y * s;
        ctx.moveTo(x0, sy);
        ctx.lineTo(x1, sy);
      }
      ctx.stroke();
    }
    if (this.mission.phase === 'plan' && !this.mission.started) {
      ctx.fillStyle = 'rgba(90,150,255,0.13)';
      ctx.strokeStyle = 'rgba(90,150,255,0.35)';
      for (const d of this.mission.world.deploy) {
        const [dx, dy] = this.w2s(v2(d.x - 0.5, d.y - 0.5));
        ctx.fillRect(dx, dy, s, s);
      }
    }
  }

  private drawFog() {
    const fctx = this.fogCtx;
    const W = this.fogCanvas.width;
    const H = this.fogCanvas.height;
    fctx.clearRect(0, 0, W, H);
    fctx.fillStyle = 'rgba(7,9,14,0.92)';
    fctx.fillRect(0, 0, W, H);
    fctx.globalCompositeOperation = 'destination-out';
    const { world } = this.mission;
    for (const t of this.mission.troopers) {
      if (!t.alive) continue;
      // view cone polygon
      const n = 40;
      fctx.beginPath();
      const [px, py] = this.w2s(t.pos);
      fctx.moveTo(px, py);
      for (let i = 0; i <= n; i++) {
        const a = t.facing - t.viewCone / 2 + (t.viewCone * i) / n;
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        const d = world.raycast(t.pos.x, t.pos.y, dx, dy, t.viewRange, (x, y) => world.blocksSight(x, y)) + 0.25;
        const [ex, ey] = this.w2s(v2(t.pos.x + dx * d, t.pos.y + dy * d));
        fctx.lineTo(ex, ey);
      }
      fctx.closePath();
      fctx.fill();
      // near awareness circle
      fctx.beginPath();
      fctx.moveTo(px, py);
      const nc = 24;
      for (let i = 0; i <= nc; i++) {
        const a = (Math.PI * 2 * i) / nc;
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        const d = world.raycast(t.pos.x, t.pos.y, dx, dy, 1.9, (x, y) => world.blocksSight(x, y)) + 0.25;
        const [ex, ey] = this.w2s(v2(t.pos.x + dx * d, t.pos.y + dy * d));
        fctx.lineTo(ex, ey);
      }
      fctx.closePath();
      fctx.fill();
    }
    fctx.globalCompositeOperation = 'source-over';
    this.ctx.drawImage(this.fogCanvas, 0, 0);
  }

  private drawMarkers(ctx: CanvasRenderingContext2D) {
    // last-known enemy positions
    ctx.font = 'bold 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const e of this.mission.enemies) {
      if (!e.alive || e.seen || !e.everSeen || !e.lastKnown) continue;
      const [x, y] = this.w2s(e.lastKnown);
      ctx.fillStyle = 'rgba(255,150,60,0.85)';
      ctx.fillText('?', x, y);
    }
    // stunned stars
    for (const u of this.mission.allUnits) {
      if (!u.alive || u.stunT <= 0) continue;
      if (u.team === 'tango' && !u.seen) continue;
      const [x, y] = this.w2s(u.pos);
      const t = performance.now() / 200;
      ctx.fillStyle = '#ffe95e';
      for (let i = 0; i < 3; i++) {
        const a = t + (i * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * 12, y - 14 + Math.sin(a) * 4, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // hold badges above holding troopers
    ctx.font = 'bold 11px sans-serif';
    for (let i = 0; i < 4; i++) {
      const plan = this.mission.plans[i];
      const u = this.mission.troopers[i];
      if (!u.alive || plan.state !== 'hold') continue;
      const code = plan.wps[plan.cur]?.goCode;
      if (!code) continue;
      const [x, y] = this.w2s(u.pos);
      ctx.fillStyle = '#101418';
      ctx.beginPath();
      ctx.arc(x, y - 18, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = TROOPER_COLORS[i];
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(code, x, y - 17.5);
    }
  }

  private drawPlans(ctx: CanvasRenderingContext2D) {
    const m = this.mission;
    for (let t = 0; t < 4; t++) {
      const u = m.troopers[t];
      const plan = m.plans[t];
      if (!u.alive) continue;
      const color = TROOPER_COLORS[t];
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 2;
      ctx.globalAlpha = t === this.selT ? 0.95 : 0.55;

      // current leg from the unit's live position
      ctx.beginPath();
      let [cx, cy] = this.w2s(u.pos);
      ctx.moveTo(cx, cy);
      if (plan.state === 'move') {
        for (let i = u.pathI; i < u.path.length; i++) {
          const [x, y] = this.w2s(u.path[i]);
          ctx.lineTo(x, y);
        }
      }
      for (let w = plan.state === 'move' || plan.state === 'hold' || plan.state === 'throw' ? plan.cur + 1 : plan.cur; w < plan.wps.length; w++) {
        const wp = plan.wps[w];
        for (let i = 1; i < wp.path.length; i++) {
          const [x, y] = this.w2s(wp.path[i]);
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();

      for (let i = plan.cur; i < plan.wps.length; i++) {
        const wp = plan.wps[i];
        const [x, y] = this.w2s(wp.pos);
        ctx.beginPath();
        ctx.arc(x, y, this.selWp === i && this.selT === t ? 6.5 : 5, 0, Math.PI * 2);
        ctx.fill();
        if (this.selWp === i && this.selT === t) {
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
        }
        if (wp.facing !== null) {
          const fx = x + Math.cos(wp.facing) * 16;
          const fy = y + Math.sin(wp.facing) * 16;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(fx, fy);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(fx, fy, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
        if (wp.goCode) {
          ctx.font = 'bold 10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#0f1216';
          ctx.beginPath();
          ctx.arc(x + 10, y - 10, 7.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffd75e';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = '#ffd75e';
          ctx.fillText(wp.goCode, x + 10, y - 9.5);
          ctx.strokeStyle = color;
          ctx.fillStyle = color;
          ctx.lineWidth = 2;
        }
        if (wp.throwTo) {
          const [tx, ty] = this.w2s(wp.throwTo);
          ctx.setLineDash([4, 5]);
          ctx.strokeStyle = 'rgba(255,230,120,0.8)';
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(tx, ty);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = '#ffe678';
          ctx.beginPath();
          ctx.arc(tx, ty, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = color;
          ctx.fillStyle = color;
        }
      }
      ctx.globalAlpha = 1;
    }
  }

  private drawDoors(ctx: CanvasRenderingContext2D) {
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const door of this.mission.world.doors) {
      if (door.state !== 'closed') continue;
      const [x, y] = this.w2s(v2(door.x + 0.5, door.y + 0.5));
      const kick = door.mode === 'kick';
      ctx.fillStyle = kick ? 'rgba(200,60,40,0.92)' : 'rgba(30,38,48,0.92)';
      ctx.beginPath();
      ctx.arc(x, y, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = kick ? '#ff9a80' : '#7d8ea3';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(kick ? 'K' : 'Q', x, y + 0.5);
    }
  }

  private drawGrenades(ctx: CanvasRenderingContext2D) {
    const s = this.view.scale;
    for (const g of this.mission.grenades) {
      const [tx, ty] = this.w2s(g.to);
      ctx.strokeStyle = 'rgba(255,230,120,0.4)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(tx, ty, 4.5 * s, 0, Math.PI * 2);
      ctx.stroke();
      const [x, y] = this.w2s(g.pos);
      const blink = g.t > 0.5 && Math.floor(g.t * 12) % 2 === 0;
      ctx.fillStyle = blink ? '#fff' : '#cfd6e0';
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawTracersAndFx(ctx: CanvasRenderingContext2D, dt: number) {
    const s = this.view.scale;
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.age += dt;
      if (tr.age > 0.13) {
        this.tracers.splice(i, 1);
        continue;
      }
      const a = 1 - tr.age / 0.13;
      const [fx, fy] = this.w2s(tr.from);
      const [tx, ty] = this.w2s(tr.to);
      ctx.strokeStyle = `rgba(255,240,160,${0.9 * a})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      if (tr.age < 0.06) {
        ctx.fillStyle = `rgba(255,250,220,${a})`;
        ctx.beginPath();
        ctx.arc(fx, fy, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (let i = this.flashFx.length - 1; i >= 0; i--) {
      const f = this.flashFx[i];
      f.age += dt;
      if (f.age > 0.4) {
        this.flashFx.splice(i, 1);
        continue;
      }
      const k = f.age / 0.4;
      const [x, y] = this.w2s(f.pos);
      ctx.fillStyle = `rgba(255,255,235,${0.85 * (1 - k)})`;
      ctx.beginPath();
      ctx.arc(x, y, (0.8 + k * 4.5) * s, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = this.noiseFx.length - 1; i >= 0; i--) {
      const f = this.noiseFx[i];
      f.age += dt;
      if (f.age > 0.7) {
        this.noiseFx.splice(i, 1);
        continue;
      }
      const k = f.age / 0.7;
      const [x, y] = this.w2s(f.pos);
      ctx.strokeStyle = `rgba(255,170,80,${0.4 * (1 - k)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, k * (f.r ?? 8) * s, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // ---------- HUD ----------

  private hudData(): HudData {
    const m = this.mission;
    return {
      phase: m.phase,
      started: m.started,
      time: m.time,
      tangosLeft: m.aliveTangos(),
      hostage: m.hostage ? (m.hostage.secured ? 'secured' : m.hostage.alive ? 'alive' : 'dead') : null,
      execCountdown: m.execCountdown,
      tool: this.tool,
      selT: this.selT,
      selWpHasCode: this.selWp !== null,
      waiting: { A: m.waitingOn('A'), B: m.waitingOn('B'), C: m.waitingOn('C') },
      troopers: m.troopers.map((u, i) => ({
        name: u.name,
        cls: u.cls ? CLASSES[u.cls].name : '',
        icon: u.cls ? CLASSES[u.cls].icon : '?',
        hp: u.hp,
        maxHp: u.maxHp,
        alive: u.alive,
        color: TROOPER_COLORS[i],
        holding: m.plans[i].state === 'hold' ? m.plans[i].wps[m.plans[i].cur]?.goCode ?? null : null,
      })),
    };
  }

  dispose() {
    this.stop();
    if (this.endTimer !== null) window.clearTimeout(this.endTimer);
    window.removeEventListener('resize', this.onResize);
    this.overlay.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.overlay.removeEventListener('contextmenu', this.onContextMenu);
    this.overlay.removeEventListener('wheel', this.onWheel);
    this.input.dispose();
    this.ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    this.renderer.dispose();
    if (import.meta.env.DEV) delete (window as unknown as Record<string, unknown>).__session;
  }
}

import {
  CanvasTexture, Color, CylinderGeometry, DirectionalLight, DynamicDrawUsage, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, NeutralToneMapping, OctahedronGeometry, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Quaternion, Scene, SphereGeometry, Vector3, WebGLRenderer, type BufferGeometry, type Object3D, ExtrudeGeometry, Shape
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CHARACTERS, modelOf, type Who } from '@/lib/app/characters';
import { MOVES, type Act, type Frame } from './moves';

/**
 * Where a character lives: one small 3D picture that is drawn anew many times a second. There is only one, however many
 * screens want it; the screen that asked last gets it. It loads on its own, after the app, and rests whenever nobody can
 * see it, so that it costs little battery.
 */

export type Mood = 'calm' | 'happy' | 'sleepy';
const CLOSED = 0.60; // how far a lid turns down past the middle of the eye, to where the lower one begins
const DOZE = 100; // seconds without a touch until it falls asleep
const ease = (now: number, to: number, speed: number, dt: number) => now + (to - now) * (1 - Math.exp(-speed * dt));

class Rig {
  readonly parts = new Map<string, { o: Object3D; q: Quaternion; p: Vector3; s: Vector3 }>();
  constructor(readonly model: Group) { model.traverse((o) => { if (o.name) this.parts.set(o.name, { o, q: o.quaternion.clone(), p: o.position.clone(), s: o.scale.clone() }); }); }
  /** Back to how it was modelled. Every picture starts from there, so movements never add up. */
  rest() { for (const { o, q, p, s } of this.parts.values()) { o.quaternion.copy(q); o.position.copy(p); o.scale.copy(s); } }
  turn(name: string, x = 0, y = 0, z = 0) { const o = this.parts.get(name)?.o; if (!o) return; if (x) o.rotateX(x); if (y) o.rotateY(y); if (z) o.rotateZ(z); }
  move(name: string, x = 0, y = 0, z = 0) { const o = this.parts.get(name)?.o; if (o) { o.position.x += x; o.position.y += y; o.position.z += z; } }
  size(name: string, x: number, y = x, z = x) { this.parts.get(name)?.o.scale.multiply(new Vector3(x, y, z)); }
  shape(name: string, amount: number) { const mesh = this.parts.get(name)?.o as Mesh | undefined; if (mesh?.morphTargetInfluences) mesh.morphTargetInfluences[0] = amount; }
}

function heart(): BufferGeometry {
  const s = new Shape();
  s.moveTo(0, -1); s.bezierCurveTo(-0.5, -0.55, -1.15, -0.1, -1.15, 0.42); s.bezierCurveTo(-1.15, 1.05, -0.3, 1.2, 0, 0.55); s.bezierCurveTo(0.3, 1.2, 1.15, 1.05, 1.15, 0.42); s.bezierCurveTo(1.15, -0.1, 0.5, -0.55, 0, -1);
  return new ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.12, bevelSegments: 3, curveSegments: 10 }).center();
}

const BITS = 40;
class Stage {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(26, 1, 0.1, 40);
  private spot = new Group(); // turns with the finger
  private shadow: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private bits: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  private flying: { p: Vector3; v: Vector3; spin: Vector3; age: number; life: number; size: number }[] = [];
  private shapes = { cap: new CylinderGeometry(1, 0.86, 0.42, 14), drop: new SphereGeometry(1, 12, 8), spark: new OctahedronGeometry(1), heart: heart() };
  private rig: Rig | null = null;
  private wanted: Who | null = null;
  who: Who | null = null;
  private box: HTMLElement | null = null;
  private holders: { box: HTMLElement; told: (has: boolean) => void }[] = [];
  private seen = new IntersectionObserver((list) => { this.visible = list[list.length - 1].isIntersecting; this.wake(); });
  private sized = new ResizeObserver(() => this.fit());
  private visible = false;
  private frame = 0;
  private last = 0;
  private time = 0;
  private waited = 0;
  private quiet = 0;
  private act: { name: Act; at: number; long: number } | null = null;
  private queue: (Act | 'love')[] = [];
  private mood: Mood = 'calm';
  private talking = false;
  private mouth = 0;
  private joy = 0;
  private lids = 0;
  private blink = { next: 2, at: -1 };
  private look = { x: 0, y: 0, tx: 0, ty: 0, until: 0, next: 1 };
  private pull = { yaw: 0, held: false, speed: 0 };
  private arrive = 1;
  private still = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor() {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.toneMapping = NeutralToneMapping;
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;pointer-events:none;max-width:none';
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => this.wake());
    const light = new PMREMGenerator(this.renderer);
    this.scene.environment = light.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    light.dispose();
    const [key, rim] = [new DirectionalLight(0xfff2e2, 2.2), new DirectionalLight(0xbfe0ff, 1.5)];
    key.position.set(-1.5, 3, 3.5); rim.position.set(2.5, 2, -3);
    this.shadow = new Mesh(new PlaneGeometry(2.3, 1.5), new MeshBasicMaterial({ map: softSpot(), transparent: true, depthWrite: false, toneMapped: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.bits = new InstancedMesh<BufferGeometry, MeshStandardMaterial>(this.shapes.cap, new MeshStandardMaterial({ roughness: 0.3 }), BITS);
    this.bits.instanceMatrix.setUsage(DynamicDrawUsage);
    this.bits.frustumCulled = false;
    for (let i = 0; i < BITS; i++) this.bits.setColorAt(i, new Color('#fff'));
    this.bits.count = 0;
    this.scene.add(key, rim, new HemisphereLight(0xffffff, 0xd8c8c0, 0.7), this.spot, this.shadow, this.bits);
    window.addEventListener('pointermove', this.follow, { passive: true });
    window.addEventListener('pointerdown', this.follow, { passive: true });
    document.addEventListener('visibilitychange', () => this.wake());
    this.still.addEventListener('change', () => this.wake());
  }

  /** Gives it to a screen, until that lets go or another one asks. told: whether that screen has it now. */
  attach(box: HTMLElement, told: (has: boolean) => void) {
    this.holders[this.holders.length - 1]?.told(false);
    this.holders.push({ box, told });
    this.settle();
  }
  detach(box: HTMLElement) {
    this.holders = this.holders.filter((h) => h.box !== box);
    if (this.box === box) this.settle();
  }
  private settle() {
    if (this.box) { this.seen.unobserve(this.box); this.sized.unobserve(this.box); }
    const last = this.holders[this.holders.length - 1];
    this.box = last?.box ?? null;
    this.visible = Boolean(last);
    this.pull.yaw = this.pull.speed = 0;
    this.talking = false;
    if (!last) { this.renderer.domElement.remove(); return; }
    last.box.append(this.renderer.domElement);
    this.fit();
    this.seen.observe(last.box);
    this.sized.observe(last.box);
    last.told(true);
    this.wake();
  }

  /** Brings a character on, and sends away the one before. */
  async show(who: Who): Promise<void> {
    if (this.wanted === who) return this.loading;
    this.wanted = who;
    this.loading = (async () => {
      const { scene } = await new GLTFLoader().loadAsync(modelOf(who));
      if (this.wanted !== who) return;
      if (this.rig) { this.spot.remove(this.rig.model); this.rig.model.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); (o.material as MeshStandardMaterial).dispose(); } }); }
      scene.traverse((o) => { if (o instanceof Mesh) { o.frustumCulled = false; o.material = finish(who, o.material as MeshStandardMaterial); } });
      this.rig = new Rig(scene);
      this.spot.add(scene);
      this.who = who;
      this.arrive = this.still.matches ? 1 : 0;
      this.act = null; this.queue = [];
      this.fit();
      this.wake();
    })();
    this.loading.catch(() => { if (this.wanted === who) this.wanted = null; });
    return this.loading;
  }
  private loading: Promise<void> = Promise.resolve();

  /** Does something once. Two in a row are done one after the other. */
  play(name: Act | 'love') {
    this.quiet = 0;
    if (this.still.matches) { this.joy = 1; this.wake(); return; }
    if (this.act && this.time - this.act.at < this.act.long * 0.6) { this.queue = [name]; return; }
    this.begin(name);
  }
  private begin(name: Act | 'love') {
    if (!this.who) { this.queue = [name]; return; }
    const act = name === 'love' ? 'cheer' : name; // the same jump, with hearts
    const move = MOVES[this.who].acts[act];
    this.act = { name: act, at: this.time, long: move.long };
    if (name === 'love') this.burst('heart', ['#D6009A', '#FF5C8A', '#E4002B', '#FF9EBB'], 20);
    else if (name === 'cheer') this.burst('cap', ['#D6009A', '#F2B705', '#2E9F57', '#1F8FE0', '#F2662B'], 26);
    else if (move.bits) this.burst(...move.bits);
    this.wake();
  }
  feel(mood: Mood) { this.mood = mood; this.wake(); }
  talk(on: boolean) { this.talking = on; if (on) this.quiet = 0; this.wake(); }
  /** A finger turns it. Let go, and it turns back by itself. */
  spin(by: number, held: boolean) { this.pull.yaw += by; this.pull.speed = by * 60; this.pull.held = held; this.quiet = 0; this.wake(); }

  private follow = (e: PointerEvent) => {
    if (!this.box || !this.visible) return;
    const r = this.box.getBoundingClientRect();
    this.look.tx = Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / 170));
    this.look.ty = Math.max(-1, Math.min(1, (r.top + r.height * 0.42 - e.clientY) / 170));
    this.look.until = this.time + 2.2;
    this.quiet = 0;
    this.wake();
  };

  private fit() {
    if (!this.box) return;
    const { clientWidth: w, clientHeight: h } = this.box;
    if (!w || !h) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // The picture is larger than the box, for jumps and confetti, but never wider than the screen.
    const at = this.box.getBoundingClientRect();
    const side = Math.max(0, Math.min(Math.round(w * 0.3), Math.floor(at.left), Math.floor(document.documentElement.clientWidth - at.right)));
    const top = Math.round(h * 0.28);
    this.renderer.setSize(w + 2 * side, h + top);
    Object.assign(this.renderer.domElement.style, { left: `${-side}px`, top: `${-top}px` });
    const view = CHARACTERS[this.who ?? 'dolphin'].view;
    this.camera.aspect = w / h;
    // Far enough away that it fits, however narrow the box is.
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const away = Math.max(view.tall / 2 / tan, view.wide / 2 / tan / this.camera.aspect);
    this.camera.position.set(0, view.middle + away * 0.06, away);
    this.camera.lookAt(0, view.middle, 0);
    this.camera.setViewOffset(w, h, -side, -top, w + 2 * side, h + top);
    this.shadow.position.y = view.ground;
    this.draw(0);
  }

  private wake() {
    if (this.frame || !this.visible || !this.box || document.visibilityState !== 'visible') return;
    this.last = performance.now();
    this.waited = 0;
    this.frame = requestAnimationFrame(this.tick);
  }
  private tick = (now: number) => {
    this.frame = 0;
    if (!this.visible || !this.box || document.visibilityState !== 'visible') return;
    this.frame = requestAnimationFrame(this.tick);
    this.waited += Math.max(0, now - this.last) / 1000;
    this.last = now;
    // Full speed for a jump or a turn, half of it for breathing, less when asleep.
    const lively = this.act || this.flying.length || this.pull.held || Math.abs(this.pull.yaw) > 0.02 || this.arrive < 1;
    const gap = lively ? 0 : this.quiet > DOZE ? 1 / 13 : 1 / 32;
    if (this.waited < gap) return;
    const dt = Math.min(this.waited, 0.08);
    this.waited = 0;
    this.time += dt;
    this.quiet += dt;
    this.draw(dt);
    // Nothing moves by itself for people who asked for that: stop once the face is at rest.
    if (this.still.matches && !this.talking && this.joy < 0.02 && !this.pull.held && Math.abs(this.pull.yaw) < 0.02 && this.mouth < 0.02) { cancelAnimationFrame(this.frame); this.frame = 0; }
  };

  private draw(dt: number) {
    const rig = this.rig;
    if (!rig || !this.who) return;
    const t = this.time;
    const still = this.still.matches;
    const asleep = !still && !this.talking && (this.quiet > DOZE || (this.mood === 'sleepy' && this.quiet > 6));

    if (this.act && t - this.act.at >= this.act.long) { this.act = null; const next = this.queue.shift(); if (next) this.begin(next); }
    else if (!this.act && this.queue.length) this.begin(this.queue.shift()!);
    const move = this.act && MOVES[this.who].acts[this.act.name];
    const p = this.act ? Math.min(1, (t - this.act.at) / this.act.long) : 0;

    // Eyes: at the finger, at the words it says, or wherever something might be.
    const l = this.look;
    if (t > l.until && !still) {
      if (this.talking) { l.tx = 0.15; l.ty = 0.05; }
      else if (t > l.next) { l.next = t + 1.4 + Math.random() * 3; const away = Math.random() < 0.45; l.tx = away ? (Math.random() - 0.5) * 1.3 : 0; l.ty = away ? (Math.random() - 0.4) * 0.7 : 0; }
    }
    l.x = ease(l.x, asleep || still ? 0 : l.tx, 9, dt); l.y = ease(l.y, asleep || still ? 0 : l.ty, 9, dt);

    // Lids, mouth and mood.
    if (t > this.blink.next) { this.blink.at = t; this.blink.next = t + 1.8 + Math.random() * 3.6; }
    const since = (t - this.blink.at) / 0.17;
    const wink = !still && since >= 0 && since <= 1 ? Math.sin(since * Math.PI) : 0;
    this.joy = ease(this.joy, move?.joy ? 1 : this.mood === 'happy' ? 0.25 : 0, still ? 1.2 : 7, dt);
    this.lids = ease(this.lids, asleep ? 1 : this.mood === 'sleepy' ? 0.42 : move?.squint ?? 0, 6, dt);
    const word = this.talking ? Math.max(0, 0.45 + 0.55 * Math.sin(t * 21) * Math.sin(t * 6.7 + 1)) : 0;
    this.mouth = ease(this.mouth, asleep ? 0 : Math.max(word, this.joy * 0.95), 22, dt);

    rig.rest();
    const frame: Frame = { t, dt, p, acting: Boolean(move), calm: still ? 0 : asleep ? 0.55 : 1, asleep, look: l, rig, mouth: this.mouth, joy: this.joy };
    MOVES[this.who].idle(frame);
    move?.go(frame);
    for (const s of ['L', 'R']) {
      rig.turn(`ball${s}`, -l.y * 0.30, l.x * 0.34, 0);
      const lid = rig.parts.get(`lid${s}`);
      if (lid) { const rest = 2 * Math.acos(Math.min(1, Math.abs(lid.q.w))); lid.o.rotateX((rest + CLOSED) * Math.max(wink, this.lids)); }
      rig.size(`eye${s}`, 1, 1, 1 - 0.24 * this.lids); // a closed eye is flatter, and nothing shines in it
      for (const g of ['glint', 'spark']) rig.size(g + s, Math.max(0.001, 1 - 1.4 * Math.max(wink, this.lids)));
    }
    rig.shape('mouth', this.mouth);

    // Turning with the finger, and coming on.
    if (!this.pull.held) this.pull.yaw = ease(this.pull.yaw + this.pull.speed * dt * 0.2, 0, 2.6, dt);
    this.pull.speed = ease(this.pull.speed, 0, 6, dt);
    this.spot.rotation.y = CHARACTERS[this.who].view.turned + this.pull.yaw + l.x * 0.10;
    this.arrive = Math.min(1, this.arrive + dt * 1.9);
    const a = this.arrive - 1;
    this.spot.scale.setScalar(Math.max(0.001, 1 + 2.4 * a ** 3 + 1.4 * a ** 2));

    const root = rig.parts.get('root')!.o;
    const high = Math.max(0, root.position.y - rig.parts.get('root')!.p.y);
    this.shadow.position.x = root.position.x * 0.9;
    this.shadow.scale.setScalar((CHARACTERS[this.who].view.shade / (1 + high * 0.5)) * this.spot.scale.x);
    this.shadow.material.opacity = 0.34 / (1 + high * 1.6);
    this.fly(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /** Caps, drops of water or sparks that jump up and fall. */
  private burst(shape: keyof Stage['shapes'], colours: string[], count: number) {
    this.bits.geometry = this.shapes[shape];
    this.flying = Array.from({ length: Math.min(count, BITS) }, (_, i) => {
      const a = (i / count) * Math.PI * 2 + Math.random();
      this.bits.setColorAt(i, new Color(colours[i % colours.length]));
      const out = 0.5 + Math.random() * 0.8;
      return { p: new Vector3(Math.cos(a) * 0.35, shape === 'cap' || shape === 'heart' ? 0.1 : -0.5, Math.sin(a) * 0.3 - 0.15), v: new Vector3(Math.cos(a) * out, 1.9 + Math.random() * 1.5, Math.sin(a) * out * 0.6), spin: shape === 'heart' ? new Vector3(0, 1 + Math.random() * 2.5, 0) : new Vector3(Math.random() * 9, Math.random() * 9, Math.random() * 9), age: -Math.random() * 0.25, life: 1.3 + Math.random() * 0.5, size: shape === 'heart' ? 0.06 + Math.random() * 0.05 : shape === 'cap' ? 0.052 + Math.random() * 0.022 : 0.022 + Math.random() * 0.03 };
    });
    if (this.bits.instanceColor) this.bits.instanceColor.needsUpdate = true;
  }
  private fly(dt: number) {
    const [m, q, s] = [new Matrix4(), new Quaternion(), new Vector3()];
    this.bits.count = this.flying.length;
    let alive = false;
    this.flying.forEach((b, i) => {
      b.age += dt;
      if (b.age > 0) { b.v.y -= 4.6 * dt; b.p.addScaledVector(b.v, dt); }
      if (b.age < b.life) alive = true;
      const size = b.age <= 0 ? 0 : b.size * Math.min(1, b.age * 9) * Math.max(0, Math.min(1, (b.life - b.age) * 4));
      q.setFromAxisAngle(s.copy(b.spin).normalize(), b.age * b.spin.length());
      this.bits.setMatrixAt(i, m.compose(b.p, q, s.setScalar(size)));
    });
    this.bits.instanceMatrix.needsUpdate = true;
    if (!alive) this.flying = [];
  }
}

/** What the file cannot say: wet skin, soft skin, shimmering wings. */
function finish(who: Who, plain: MeshStandardMaterial): MeshStandardMaterial {
  const kind = plain.name;
  if (kind !== 'skin' && kind !== 'wing' && kind !== 'cloth' && kind !== 'fur') return plain;
  const m = new MeshPhysicalMaterial();
  MeshStandardMaterial.prototype.copy.call(m, plain);
  if (kind === 'wing') { m.iridescence = 0.8; m.iridescenceIOR = 1.7; m.iridescenceThicknessRange = [180, 420]; m.emissive = new Color('#ff5fa2'); m.emissiveIntensity = 0.05; }
  else if (who === 'dolphin') { m.clearcoat = 0.55; m.clearcoatRoughness = 0.28; }
  else { m.sheen = kind === 'skin' ? 0.35 : 0.8; m.sheenRoughness = 0.6; m.sheenColor = new Color(kind === 'skin' ? '#ffb9a0' : '#ffffff').multiplyScalar(kind === 'skin' ? 0.8 : 0.35); }
  plain.dispose();
  return m;
}

function softSpot() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const fill = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fill.addColorStop(0, 'rgba(60,45,40,.9)'); fill.addColorStop(0.5, 'rgba(60,45,40,.35)'); fill.addColorStop(1, 'rgba(60,45,40,0)');
  g.fillStyle = fill;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
}

let stage: Stage | null = null;
/** Throws on a phone that cannot draw in 3D. The app then shows a picture instead. */
export const getStage = () => (stage ??= new Stage());
export type { Act, Stage };

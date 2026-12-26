import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Ball } from "../../shared/types.ts";

/**
 * A cricket ground at dusk, one unit to the metre. It plays back real deliveries: where the
 * ball went, how far and what happened all come from the ball data. The pitch runs along z,
 * with the striker at the +z end.
 */
const ROPE = 70;
const STRIKER = new THREE.Vector3(0, 0, 9);
const PINK = 0xff4f8b, CHALK = 0xf4f6fb, STRAW = 0xe3c58b, FLOOD = 0xfff3c4;

export type View = "aerial" | "arm" | "top" | "broadcast";
const VIEWS: Record<View, { pos: [number, number, number]; look: [number, number, number]; fov: number }> = {
  aerial: { pos: [-74, 66, -146], look: [0, 13, 0], fov: 43 },
  arm: { pos: [-3.4, 6.4, -29], look: [0.6, 1.6, 14], fov: 46 },
  top: { pos: [0, 176, -34], look: [0, 0, 0], fov: 50 },
  broadcast: { pos: [0, 30, -74], look: [0, 0, 12], fov: 46 },
};

const FIELD: [number, number][] = [[0, 19], [-9, 17], [24, -4], [-26, -8], [30, 20], [-33, 24], [44, -34], [-48, -30], [8, 58], [-54, 8]];

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (t: number) => Math.min(1, Math.max(0, t));

function groundTexture() {
  const size = 1024, c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!, m = size / 168, mid = size / 2;
  g.fillStyle = "#1f7a4d"; g.fillRect(0, 0, size, size);
  for (let i = 0; i < 24; i++) if (i % 2) { g.fillStyle = "#25875699"; g.fillRect((i * size) / 24, 0, size / 24, size); }
  for (let i = 0; i < 24; i++) if (i % 2) { g.fillStyle = "#1a6b4366"; g.fillRect(0, (i * size) / 24, size, size / 24); }
  g.strokeStyle = "#f4f6fb77"; g.lineWidth = 2; g.setLineDash([10, 9]);
  g.beginPath(); g.ellipse(mid, mid, 27 * m, 32 * m, 0, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
  g.fillStyle = "#c9b27a"; g.fillRect(mid - 9 * m, mid - 13 * m, 18 * m, 26 * m); g.globalAlpha = 0.45;
  g.fillStyle = "#1f7a4d"; g.fillRect(mid - 9 * m, mid - 13 * m, 18 * m, 26 * m); g.globalAlpha = 1;
  g.fillStyle = "#e3c58b"; g.fillRect(mid - 1.9 * m, mid - 11.5 * m, 3.8 * m, 23 * m);
  g.strokeStyle = "#f4f6fb"; g.lineWidth = 1.6;
  for (const z of [-8.8, 8.8]) { g.beginPath(); g.moveTo(mid - 1.9 * m, mid + z * m); g.lineTo(mid + 1.9 * m, mid + z * m); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function glowTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!, r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,248,220,1)"); r.addColorStop(0.18, "rgba(255,243,196,.55)"); r.addColorStop(1, "rgba(255,243,196,0)");
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

interface Play {
  ball: Ball; start: number; bounce: THREE.Vector3; end: THREE.Vector3; high: number; hit: number; total: number;
  fielder: number; stumps: boolean; dead: boolean; cheered: boolean;
}

export class Stadium {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(44, 1, 0.5, 900);
  private ball: THREE.Mesh;
  private trail: THREE.InstancedMesh;
  private trailAt: THREE.Vector3[] = [];
  private fielders: THREE.Mesh[] = [];
  private batters: THREE.Mesh[] = [];
  private fieldMat = new THREE.MeshLambertMaterial({ color: 0x4aa8ff });
  private batMat = new THREE.MeshLambertMaterial({ color: 0xff8a3d });
  private stumps: { mesh: THREE.Mesh; home: THREE.Vector3; spin: THREE.Vector3 }[] = [];
  private wheel?: THREE.Mesh;
  private wheelMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  private ring: THREE.Mesh;
  private crowd = { uTime: { value: 0 }, uJump: { value: 0 } };
  private play?: Play;
  private from: View; private to: View; private mix = 0;
  private shift = { x: 0, y: 0 };
  private yaw = 0; private yawTo = 0; private sway = 0;
  private frame = 0; private visible = true; private last = 0; private slowFrames = 0;
  private observers: { disconnect(): void }[] = [];
  private off: (() => void)[] = [];
  private calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(private canvas: HTMLCanvasElement, view: View = "aerial") {
    this.from = this.to = view;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.scene.fog = new THREE.Fog(0x6a4f96, 170, 420);

    this.scene.add(new THREE.HemisphereLight(0xc9c4ff, 0x1f7a4d, 1.5));
    for (const [x, z] of [[-90, -90], [90, 90]] as const) {
      const l = new THREE.DirectionalLight(FLOOD, 1.25); l.position.set(x, 80, z); this.scene.add(l);
    }
    this.sky(); this.stands(); this.floodlights();

    const ground = new THREE.Mesh(new THREE.CircleGeometry(84, 96), new THREE.MeshLambertMaterial({ map: groundTexture() }));
    ground.rotation.x = -Math.PI / 2; this.scene.add(ground);
    const rope = new THREE.Mesh(new THREE.TorusGeometry(ROPE, 0.32, 6, 128), new THREE.MeshBasicMaterial({ color: CHALK }));
    rope.rotation.x = -Math.PI / 2; rope.position.y = 0.3; this.scene.add(rope);
    this.people(); this.wickets();

    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), new THREE.MeshBasicMaterial({ color: PINK }));
    this.trail = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: PINK, transparent: true, opacity: 0.5, depthWrite: false }), 34);
    this.trail.frustumCulled = false;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 64), new THREE.MeshBasicMaterial({ color: PINK, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.4;
    this.ball.visible = this.trail.visible = false;
    this.scene.add(this.ball, this.trail, this.ring);

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas.parentElement ?? canvas);
    const io = new IntersectionObserver(([e]) => { this.visible = !!e?.isIntersecting; this.wake(); });
    io.observe(canvas);
    this.observers.push(ro, io);
    this.listen();
    this.resize();
  }

  private sky() {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: "varying vec3 p; void main(){ p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
      fragmentShader: `varying vec3 p;
        void main(){ float h = max(p.y, 0.); float sun = pow(max(dot(normalize(vec3(p.x,0.,p.z)), normalize(vec3(.45,0.,.9))),0.), 3.);
        vec3 top = vec3(.050,.046,.185), mid = vec3(.205,.115,.40), low = mix(vec3(.46,.20,.46), vec3(1.,.42,.36), sun);
        vec3 c = mix(low, mid, smoothstep(0., .22, h)); c = mix(c, top, smoothstep(.16, .72, h));
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
        }`,
    });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(500, 32, 20), mat));
  }

  private stands() {
    const profile = [[84, 0], [84, 2.4], [104, 13], [104, 16.5], [122, 29], [124, 29], [124, 0]].map(([x, y]) => new THREE.Vector2(x, y));
    this.scene.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 96), new THREE.MeshLambertMaterial({ color: 0x34327e, side: THREE.DoubleSide })));
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(106, 128, 6, 72, 1, true, (282 * Math.PI) / 180, (210 * Math.PI) / 180), new THREE.MeshLambertMaterial({ color: 0xdfe3f5, side: THREE.DoubleSide }));
    roof.position.y = 38; roof.scale.y = -1; // open on the side the opening shot looks in from
    this.scene.add(roof);

    const count = innerWidth < 700 ? 3600 : 7600;
    const mat = new THREE.MeshLambertMaterial();
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.crowd);
      s.vertexShader = `uniform float uTime; uniform float uJump;\n${s.vertexShader}`.replace("#include <begin_vertex>",
        "#include <begin_vertex>\n transformed.y += abs(sin(uTime * 8. + instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.9)) * uJump;");
    };
    const people = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1.35, 0.7), mat, count);
    const at = new THREE.Object3D(), colour = new THREE.Color(), shades = [0xf4f6fb, 0xc9c4ff, 0x8f8be0, 0xe3c58b, 0xff8fb5, 0x5e5bb8, 0x7772cf];
    for (let i = 0; i < count; i++) {
      const upper = i % 2 === 0, row = Math.floor(Math.random() * 11) / 11, a = Math.random() * Math.PI * 2;
      const r = (upper ? 105 : 86) + row * (upper ? 16 : 17);
      at.position.set(Math.sin(a) * r, (upper ? 17.6 : 4) + row * (upper ? 11.2 : 9.2), Math.cos(a) * r);
      at.rotation.y = a; at.updateMatrix();
      people.setMatrixAt(i, at.matrix); people.setColorAt(i, colour.set(shades[Math.floor(Math.random() * shades.length)]!));
    }
    this.scene.add(people);
  }

  private floodlights() {
    const steel = new THREE.MeshLambertMaterial({ color: 0x9a98cf }), lamp = new THREE.MeshBasicMaterial({ color: 0xfffbe8, fog: false });
    const glow = new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85, fog: false });
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2 + 0.18, g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.8, 56, 8), steel); pole.position.y = 28;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(18, 11, 0.8), steel); frame.position.y = 60;
      g.add(pole, frame);
      for (let n = 0; n < 24; n++) {
        const l = new THREE.Mesh(new THREE.CircleGeometry(1.15, 10), lamp);
        l.position.set(((n % 6) - 2.5) * 2.8, 56.3 + Math.floor(n / 6) * 2.5, 0.5); g.add(l);
      }
      const s = new THREE.Sprite(glow); s.scale.setScalar(62); s.position.set(0, 60, 3); g.add(s);
      g.position.set(Math.sin(a) * 131, 0, Math.cos(a) * 131); g.rotation.y = a + Math.PI;
      this.scene.add(g);
    }
  }

  private person(mat: THREE.Material, bat = false) {
    const parts: THREE.BufferGeometry[] = [new THREE.CapsuleGeometry(0.52, 1.15, 4, 8).translate(0, 1.25, 0), new THREE.SphereGeometry(0.4, 10, 8).translate(0, 2.65, 0)];
    if (bat) parts.push(new THREE.BoxGeometry(0.28, 1.7, 0.12).rotateZ(0.5).translate(0.95, 1.1, 0));
    const mesh = new THREE.Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed()))!, mat);
    const shade = new THREE.Mesh(new THREE.CircleGeometry(0.95, 16), new THREE.MeshBasicMaterial({ color: 0x0c2f22, transparent: true, opacity: 0.4, depthWrite: false }));
    shade.rotation.x = -Math.PI / 2; shade.position.y = 0.06; mesh.add(shade);
    this.scene.add(mesh);
    return mesh;
  }

  private people() {
    this.fielders = [...FIELD, [1.4, -13] as [number, number]].map(([x, z]) => {
      const p = this.person(this.fieldMat); p.position.set(x, 0, z); p.userData.home = p.position.clone(); return p;
    });
    this.batters = [this.person(this.batMat, true), this.person(this.batMat, true)];
    this.restBatters();
  }
  private restBatters() { this.batters[0]!.position.set(-1.1, 0, 8.6); this.batters[1]!.position.set(1.7, 0, -8.6); }

  private wickets() {
    const wood = new THREE.MeshLambertMaterial({ color: STRAW, emissive: 0x4a3a18 });
    for (const z of [10, -10]) for (const x of [-0.32, 0, 0.32]) {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 1.7, 6), wood);
      mesh.position.set(x, 0.85, z); this.scene.add(mesh);
      if (z > 0) this.stumps.push({ mesh, home: mesh.position.clone(), spin: new THREE.Vector3(x * 9 + (Math.random() - 0.5) * 3, 7 + Math.random() * 4, 5 + Math.random() * 4) });
    }
  }

  private listen() {
    let x = 0, down = false;
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, k: K, fn: (e: HTMLElementEventMap[K]) => void) => {
      t.addEventListener(k, fn as EventListener, { passive: true }); this.off.push(() => t.removeEventListener(k, fn as EventListener));
    };
    on(this.canvas, "pointerdown", (e) => { down = true; x = e.clientX; });
    on(window, "pointerup", () => { down = false; }); on(window, "pointercancel", () => { down = false; });
    on(window, "pointermove", (e) => {
      if (down) { this.yawTo += (e.clientX - x) * 0.006; x = e.clientX; } else if (e.pointerType === "mouse" && !this.calm) this.sway = (e.clientX / innerWidth - 0.5) * 0.1;
      if (down || !this.calm) this.wake();
    });
    const vis = () => this.wake();
    document.addEventListener("visibilitychange", vis); this.off.push(() => document.removeEventListener("visibilitychange", vis));
  }

  /** Turns the ground by hand. Buttons use this, so dragging is never the only way. */
  turn(by: number) { this.yawTo += by; this.wake(); }

  setTeams(batting: string, bowling: string) { this.batMat.color.set(batting); this.fieldMat.color.set(bowling); this.wake(); }

  /** mix runs from 0 (all `from`) to 1 (all `to`). */
  setView(from: View, to: View = from, mix = 0) { this.from = from; this.to = to; this.mix = mix; this.wake(); }

  /** Moves the ground off-centre, as a fraction of the canvas, to leave room for words. */
  setShift(x: number, y: number) { this.shift = { x, y }; this.resize(); }

  /** Draws this innings' scoring shots on the grass, as a wagon wheel. */
  setShots(balls: Ball[]) {
    if (this.wheel) { this.scene.remove(this.wheel); this.wheel.geometry.dispose(); }
    const pos: number[] = [], col: number[] = [], c = new THREE.Color();
    for (const b of balls) {
      if (!b.runsBat) continue;
      const end = this.target(b), dir = end.clone().sub(STRIKER).setY(0), w = b.runsBat >= 4 ? 0.42 : 0.2;
      const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(w);
      const s = STRIKER, y = b.runsBat === 6 ? 0.24 : b.runsBat === 4 ? 0.2 : 0.16;
      const q = [[s.x, s.z], [end.x + side.x, end.z + side.z], [end.x - side.x, end.z - side.z]] as const;
      c.set(b.runsBat === 6 ? PINK : b.runsBat === 4 ? 0xffd97a : CHALK);
      for (const [px, pz] of q) { pos.push(px, y, pz); col.push(c.r, c.g, c.b); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    this.wheel = new THREE.Mesh(g, this.wheelMat); this.wheel.frustumCulled = false; this.scene.add(this.wheel); this.wake();
  }

  /** Where a shot ends. Fours stop just past the rope and sixes land in the crowd, whatever the angle. */
  private target(b: Ball) {
    const a = (b.shot.angle * Math.PI) / 180, dx = Math.sin(a), dz = Math.cos(a);
    const half = STRIKER.z * dz, toRope = -half + Math.sqrt(half * half + ROPE * ROPE - STRIKER.z * STRIKER.z);
    const d = b.runsBat === 6 ? toRope + 12 + (b.shot.distance - 66) * 0.55 : b.runsBat === 4 ? toRope + 2 : Math.min(b.shot.distance, toRope - 4);
    return new THREE.Vector3(STRIKER.x + dx * d, b.runsBat === 6 ? 9 : 0.5, STRIKER.z + dz * d);
  }

  bowl(b: Ball) {
    this.settle();
    const end = this.target(b), dead = b.shot.distance < 3 || (b.isWicket && b.wicketKind !== "caught") || b.extraType === "wide";
    if (dead) end.set(b.extraType === "wide" ? 2.4 : 0, 0.8, b.extraType === "wide" ? 17 : 10);
    const far = end.distanceTo(STRIKER);
    const zLand = { yorker: 8.2, full: 5.6, "good length": 2.2, short: -1.6 }[b.length] ?? 2.2;
    const high = b.runsBat === 6 ? 30 : b.isWicket && !dead ? 20 : b.runsBat === 4 ? 2.2 : 0.7;
    const run = dead ? 0.35 : b.runsBat === 6 ? 2.0 : b.isWicket ? 1.7 : b.runsBat === 4 ? 1.35 : 0.5 + far * 0.016;
    let fielder = -1;
    if (!dead && b.runsBat < 4) fielder = this.fielders.reduce((best, f, i) => (f.userData.home.distanceTo(end) < this.fielders[best]!.userData.home.distanceTo(end) ? i : best), 0);
    this.play = {
      ball: b, start: performance.now(), bounce: new THREE.Vector3(0.1, 0.4, zLand), end, high, hit: 0.62, total: 0.62 + run, fielder, dead, cheered: false,
      stumps: b.isWicket && ["bowled", "stumped", "run out"].includes(b.wicketKind ?? ""),
    };
    this.trailAt = [];
    if (this.calm) this.play.start -= 60_000; // no flight: show only where it finished
    this.wake();
  }

  private settle() {
    this.play = undefined; this.restBatters();
    for (const f of this.fielders) f.position.copy(f.userData.home);
    for (const s of this.stumps) { s.mesh.position.copy(s.home); s.mesh.rotation.set(0, 0, 0); }
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0;
    this.ball.visible = this.trail.visible = false;
  }

  private flight(p: Play, t: number, out: THREE.Vector3) {
    if (t < p.hit) {
      const release = new THREE.Vector3(0.7, 2.5, -8.6), k = t / p.hit, zEnd = 9;
      const split = (p.bounce.z - release.z) / (zEnd - release.z);
      if (k < split) { const q = k / split; out.lerpVectors(release, p.bounce, q); out.y = 2.5 + (0.4 - 2.5) * q * q; }
      else { const q = (k - split) / Math.max(0.01, 1 - split); out.lerpVectors(p.bounce, new THREE.Vector3(0, 1.1, zEnd), q); }
      return out;
    }
    const q = clamp((t - p.hit) / (p.total - p.hit));
    out.lerpVectors(new THREE.Vector3(0, 1.1, 9), p.end, p.high > 5 ? q : 1 - (1 - q) ** 1.8);
    if (p.high > 1) out.y += Math.sin(Math.PI * q) * p.high; else out.y = 0.5 + Math.abs(Math.sin(q * 9)) * p.high * (1 - q);
    return out;
  }

  private step(now: number) {
    const p = this.play;
    if (!p) return;
    const t = (now - p.start) / 1000, at = this.flight(p, Math.min(t, p.total), new THREE.Vector3());
    this.ball.visible = true; this.ball.position.copy(at);
    if (t < p.total + 0.4 && !this.calm) {
      this.trailAt.unshift(at.clone()); this.trailAt.length = Math.min(this.trailAt.length, 34);
      const o = new THREE.Object3D();
      for (let i = 0; i < 34; i++) {
        const q = this.trailAt[i]; o.scale.setScalar(q ? Math.max(0.001, (1 - i / 34) * 1.05) : 0.001); if (q) o.position.copy(q);
        o.updateMatrix(); this.trail.setMatrixAt(i, o.matrix);
      }
      this.trail.instanceMatrix.needsUpdate = true; this.trail.visible = true;
    } else this.trail.visible = false;

    const after = t - p.hit;
    if (after > 0 && p.fielder >= 0) {
      const f = this.fielders[p.fielder]!, k = clamp(after / (p.total - p.hit)), back = clamp((after - 1.9) / 0.6);
      f.position.lerpVectors(f.userData.home, p.end, ease(k) * 0.96 * (1 - ease(back))).setY(0);
    }
    if (after > 0 && p.ball.runsBat % 2 === 1 && !p.dead) {
      const k = ease(clamp(after / 1.3));
      this.batters[0]!.position.z = 8.6 - 17.2 * k; this.batters[1]!.position.z = -8.6 + 17.2 * k;
    }
    if (after > 0.06 && p.stumps) {
      const k = Math.min(after - 0.06, 1.1);
      for (const s of this.stumps) {
        s.mesh.position.set(s.home.x + s.spin.x * k, Math.max(0.12, s.home.y + s.spin.y * k - 11 * k * k), s.home.z + s.spin.z * k);
        s.mesh.rotation.set(k * 7, 0, k * s.spin.x);
      }
    }
    const big = p.ball.isWicket || p.ball.runsBat >= 4, mat = this.ring.material as THREE.MeshBasicMaterial;
    const boom = t - p.total + (p.dead ? 0.3 : 0);
    if (big && boom > 0 && boom < 1.4) {
      this.ring.position.set(p.dead ? 0 : p.end.x, p.ball.runsBat === 6 ? 10 : 0.4, p.dead ? 10 : p.end.z);
      this.ring.scale.setScalar(2 + boom * 26); mat.opacity = 0.85 * (1 - boom / 1.4);
      mat.color.set(p.ball.isWicket || p.ball.runsBat === 6 ? PINK : FLOOD);
      if (!p.cheered) { p.cheered = true; this.crowd.uJump.value = this.calm ? 0 : 1.7; }
    } else mat.opacity = 0;
  }

  private place() {
    const a = VIEWS[this.from], b = VIEWS[this.to], k = ease(clamp(this.mix)), narrow = this.camera.aspect < 0.8;
    const pos = new THREE.Vector3(...a.pos).lerp(new THREE.Vector3(...b.pos), k), look = new THREE.Vector3(...a.look).lerp(new THREE.Vector3(...b.look), k);
    pos.sub(look).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).add(look);
    this.camera.position.copy(pos); this.camera.lookAt(look);
    const top = (this.from === "top" ? 1 - k : 0) + (this.to === "top" ? k : 0);
    this.camera.fov = (a.fov + (b.fov - a.fov) * k) * (narrow ? 1.32 + top * 0.3 : 1); this.camera.updateProjectionMatrix();
    this.wheelMat.opacity = clamp(top * 1.4 - 0.4) * 0.92;
  }

  private resize() {
    const box = this.canvas.parentElement ?? this.canvas, w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, -this.shift.x * w, -this.shift.y * h, w, h);
    this.wake();
  }

  private wake() { if (!this.frame && this.visible && !document.hidden) this.frame = requestAnimationFrame(this.tick); }

  private tick = (now: number) => {
    this.frame = 0;
    const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    // If this device can't keep up, draw fewer pixels rather than fewer frames.
    if (dt > 0.03 && dt < 0.1) this.slowFrames++; else this.slowFrames = Math.max(0, this.slowFrames - 0.5);
    if (this.slowFrames > 40 && this.renderer.getPixelRatio() > 0.8) { this.renderer.setPixelRatio(this.renderer.getPixelRatio() * 0.75); this.slowFrames = 0; this.resize(); }
    const drift = this.calm ? 0 : Math.sin(now / 9000) * 0.09;
    this.yaw += (this.yawTo + drift + this.sway - this.yaw) * (this.calm ? 1 : Math.min(1, dt * 4));
    this.crowd.uTime.value = now / 1000; this.crowd.uJump.value *= Math.max(0, 1 - dt * 0.9);
    this.step(now); this.place();
    this.renderer.render(this.scene, this.camera);
    if (!this.calm) this.wake();
  };

  dispose() {
    cancelAnimationFrame(this.frame); this.visible = false;
    this.observers.forEach((o) => o.disconnect()); this.off.forEach((f) => f());
    this.scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); for (const x of [m.material].flat()) x?.dispose?.(); });
    this.renderer.dispose();
  }
}

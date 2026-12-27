import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Ball } from "../../shared/types.ts";

/**
 * A model of a cricket ground, one unit to the metre. It has no sky of its own: the page behind it is
 * painted in the batting side's colour. Every ball it plays back is a real one, and a shot whose
 * direction nobody recorded is never given one.
 *
 * The pitch runs along z. The striker stands at +z and faces -z, so +x is a right-hander's off side
 * and an angle of 0 is straight back past the bowler.
 */
const ROPE = 70;
const CREASE = 8.8;
const RUN = 0.38;
const FLY = 0.5;
const PINK = 0xff4f8b;
const INK = 0x1b1a4b;
const CHALK = 0xf6f7ff;
const STRAW = 0xf0cf8e;
const BAT = new THREE.Vector3(0.25, 0.9, CREASE - 0.4);
const UP = new THREE.Vector3(0, 1, 0);

export type View = "model" | "broadcast" | "arm" | "top" | "bat";
interface Spot {
  pos: [number, number, number];
  look: [number, number, number];
  fov: number;
  /** Radius that must fit in the picture. */
  fit?: number;
  tall?: number;
  figure: number;
  ball: number;
}

const VIEWS: Record<View, Spot> = {
  model: { pos: [-150, 285, -330], look: [0, 8, 0], fov: 30, fit: 128, tall: 0.8, figure: 3, ball: 2.5 },
  broadcast: { pos: [0, 47, -112], look: [0, 9, 8], fov: 41, figure: 1.75, ball: 1.3 },
  arm: { pos: [-3.4, 6.2, -31], look: [0.4, 1.9, 14], fov: 44, figure: 1.05, ball: 0.42 },
  top: { pos: [0, 240, -0.5], look: [0, 0, 0], fov: 36, fit: 78, tall: 1, figure: 2.2, ball: 1.8 },
  bat: { pos: [2.3, 3.6, 19.5], look: [-0.5, 1.5, -12], fov: 46, figure: 1.05, ball: 0.3 },
};

/** Everyone but the bowler: keeper, slip, point, cover, mid-off, mid-on, midwicket, square leg, fine leg, third. */
const FIELD: [number, number][] = [
  [0.3, 14],
  [4.6, 16.5],
  [29, 7],
  [27, -13],
  [14, -30],
  [-14, -30],
  [-29, -10],
  [-27, 11],
  [-41, 43],
  [36, 48],
];

export interface Shot {
  runsBat: number;
  isWicket: boolean;
  wicketKind: string | null;
  extraType: Ball["extraType"];
  length: string | null;
  shot: Ball["shot"];
}

export interface Board {
  team: string;
  score: string;
  line: string;
  colour: string;
  ink: string;
}

interface Play {
  shot: Shot;
  start: number;
  hit: number;
  total: number;
  from: THREE.Vector3;
  bounce: THREE.Vector3;
  end: THREE.Vector3 | null;
  high: number;
  fielder: number;
  dead: boolean;
  stumps: boolean;
  cheered: boolean;
  /** Waiting for somebody to swing. */
  open: boolean;
}

const ease = (t: number) => t * t * (3 - 2 * t);
const clamp = (t: number) => Math.min(1, Math.max(0, t));
const part = (t: number, from: number, to: number) => clamp((t - from) / (to - from));

function drawing(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Adds movement to one of three.js's own shaders: the inputs it needs, and lines that run once a point is placed. */
const moving = (shader: string, inputs: string, ...lines: string[]) =>
  `${inputs}\n${shader}`.replace("#include <begin_vertex>", ["#include <begin_vertex>", ...lines].join("\n "));

const grass = () =>
  drawing(1024, 1024, (g) => {
    const m = 1024 / 156;
    const mid = 512;
    g.fillStyle = "#2fa765";
    g.fillRect(0, 0, 1024, 1024);
    g.fillStyle = "#3bb873";
    for (let i = 0; i < 16; i += 2) g.fillRect(i * 64, 0, 64, 1024);
    g.fillStyle = "#ffffff12";
    for (let i = 0; i < 16; i += 2) g.fillRect(0, i * 64, 1024, 64);
    g.strokeStyle = "#ffffffb0";
    g.lineWidth = 3;
    g.setLineDash([13, 11]);
    g.beginPath();
    g.moveTo(mid - 27 * m, mid - 10 * m);
    g.arc(mid, mid - 10 * m, 27 * m, Math.PI, 0);
    g.lineTo(mid + 27 * m, mid + 10 * m);
    g.arc(mid, mid + 10 * m, 27 * m, 0, Math.PI);
    g.closePath();
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = "#6cc48a";
    g.fillRect(mid - 11 * m, mid - 13 * m, 22 * m, 26 * m);
    g.fillStyle = "#eccf95";
    g.fillRect(mid - 2.1 * m, mid - 11.6 * m, 4.2 * m, 23.2 * m);
    g.strokeStyle = "#fff";
    g.lineWidth = 2;
    for (const z of [-CREASE, CREASE]) {
      g.beginPath();
      g.moveTo(mid - 2.1 * m, mid + z * m);
      g.lineTo(mid + 2.1 * m, mid + z * m);
      g.stroke();
    }
  });
const arches = () => {
  const t = drawing(128, 256, (g) => {
    g.fillStyle = "#eef0ff";
    g.fillRect(0, 0, 128, 256);
    g.fillStyle = "#cfd3f3";
    g.fillRect(0, 0, 128, 18);
    g.fillStyle = "#4b48a0";
    for (const [y, h] of [
      [46, 74],
      [150, 106],
    ] as const) {
      g.beginPath();
      g.moveTo(26, y + h);
      g.lineTo(26, y + 38);
      g.arc(64, y + 38, 38, Math.PI, 0);
      g.lineTo(102, y + h);
      g.fill();
    }
  });
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(44, 1);
  return t;
};

const shade = () =>
  drawing(256, 256, (g) => {
    const r = g.createRadialGradient(128, 128, 70, 128, 128, 128);
    r.addColorStop(0, "rgba(255,255,255,.62)");
    r.addColorStop(0.45, "rgba(255,255,255,.2)");
    r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r;
    g.fillRect(0, 0, 256, 256);
  });

const paint = (g: THREE.BufferGeometry, hex: number) => {
  const c = new THREE.Color(hex);
  const n = g.attributes.position!.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  return g.setAttribute("color", new THREE.BufferAttribute(a, 3));
};

const join = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
const limb = (x: number, y: number, z: number, r: number, len: number, lean = 0, out = 0) =>
  new THREE.CapsuleGeometry(r, len, 3, 8).rotateX(lean).rotateZ(out).translate(x, y, z);
const round = (x: number, y: number, z: number, r: number) => new THREE.SphereGeometry(r, 12, 9).translate(x, y, z);

export class Stadium {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.5, 1400);
  private batKit = new THREE.MeshLambertMaterial({ color: 0xff8a3d });
  private bowlKit = new THREE.MeshLambertMaterial({ color: 0x4aa8ff });
  private skin = new THREE.MeshLambertMaterial({ vertexColors: true });
  private soft = new THREE.MeshBasicMaterial({ map: shade(), color: 0x7a3a10, transparent: true, depthWrite: false });
  private fielders: THREE.Group[] = [];
  private batters: THREE.Group[] = [];
  private bats: THREE.Object3D[] = [];
  private bowler!: THREE.Group;
  private arm!: THREE.Object3D;
  private stumps: { mesh: THREE.Mesh; home: THREE.Vector3; spin: THREE.Vector3 }[] = [];
  private ends: THREE.Group[] = [];
  private ball: THREE.Mesh;
  private ballShade: THREE.Mesh;
  private trail: THREE.InstancedMesh;
  private trailAt: THREE.Vector3[] = [];
  private ring: THREE.Mesh;
  private confetti: THREE.InstancedMesh;
  private bits: { p: THREE.Vector3; v: THREE.Vector3; r: number }[] = [];
  private seats!: THREE.InstancedMesh;
  private flags!: THREE.InstancedMesh;
  private seed: number[] = [];
  private lamps = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private screen = new THREE.Group();
  private screenMap = drawing(1024, 448, () => {});
  private board?: Board;
  private wheel?: THREE.Mesh;
  private wheelMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  private crowd = {
    uTime: { value: 0 },
    uJump: { value: 0 },
    uAt: { value: new THREE.Vector2() },
    uNear: { value: 0 },
  };
  private play?: Play;
  private from: View;
  private to: View;
  private mix = 0;
  private shift = { x: 0, y: 0, zoom: 1 };
  private yaw = 0;
  private yawTo = 0;
  private sway = 0;
  private spin = 0;
  private frame = 0;
  private visible = true;
  private last = 0;
  private slowFrames = 0;
  private figure = 1;
  private observers: { disconnect(): void }[] = [];
  private off: (() => void)[] = [];
  private calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(
    private canvas: HTMLCanvasElement,
    view: View = "model",
  ) {
    this.from = this.to = view;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb9e6cb, 2.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.9);
    sun.position.set(-160, 220, -120);
    this.scene.add(sun);

    const flat = (g: THREE.BufferGeometry, m: THREE.Material, y: number) => {
      const x = new THREE.Mesh(g, m);
      x.rotation.x = -Math.PI / 2;
      x.position.y = y;
      this.scene.add(x);
      return x;
    };
    flat(new THREE.PlaneGeometry(430, 430), this.soft, -1.2);
    flat(new THREE.CircleGeometry(78, 96), new THREE.MeshLambertMaterial({ map: grass() }), 0);
    flat(new THREE.TorusGeometry(ROPE, 0.55, 6, 128), new THREE.MeshBasicMaterial({ color: CHALK }), 0.4);
    this.stands();
    this.people();
    this.wickets();

    this.ball = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14), new THREE.MeshBasicMaterial({ color: PINK }));
    this.ballShade = flat(
      new THREE.CircleGeometry(1, 18),
      new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.35, depthWrite: false }),
      0.12,
    );
    this.trail = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 8, 6),
      new THREE.MeshBasicMaterial({ color: PINK, transparent: true, opacity: 0.55, depthWrite: false }),
      40,
    );
    this.ring = flat(
      new THREE.RingGeometry(0.88, 1, 64),
      new THREE.MeshBasicMaterial({
        color: PINK,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      0.5,
    );
    this.confetti = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1.7, 1.1),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      90,
    );
    this.trail.frustumCulled = this.confetti.frustumCulled = false;
    this.ball.visible = this.ballShade.visible = this.trail.visible = this.confetti.visible = false;
    this.scene.add(this.ball, this.trail, this.confetti);

    const ro = new ResizeObserver(() => this.resize());
    ro.observe(canvas.parentElement ?? canvas);
    const io = new IntersectionObserver(([e]) => {
      this.visible = !!e?.isIntersecting;
      this.wake();
    });
    io.observe(canvas);
    this.observers.push(ro, io);
    this.listen();
    this.resize();
  }

  private stands() {
    const bowl = [
      [77, 0],
      [77, 2.2],
      [97, 12],
      [97, 15.5],
      [115, 26],
      [118, 26],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    this.scene.add(
      new THREE.Mesh(
        new THREE.LatheGeometry(bowl, 96),
        new THREE.MeshLambertMaterial({ color: 0x34328a, side: THREE.DoubleSide }),
      ),
    );
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(118.2, 118.2, 27.2, 96, 1, true),
      new THREE.MeshLambertMaterial({ map: arches() }),
    );
    wall.position.y = 12.4;
    this.scene.add(wall);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(117, 1.5, 8, 96), this.batKit);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 26.4;
    this.scene.add(rim);

    // One small box for each spectator. The shader makes them jump, highest where the ball came down.
    const jump = (s: { uniforms: object; vertexShader: string }) => {
      Object.assign(s.uniforms, this.crowd);
      s.vertexShader = moving(
        s.vertexShader,
        "uniform float uTime; uniform float uJump; uniform float uNear; uniform vec2 uAt;",
        "vec3 seat = instanceMatrix[3].xyz;",
        "float near = uNear * smoothstep(90., 0., distance(seat.xz, uAt));",
        "transformed.y += abs(sin(uTime * 9. + seat.x * 1.7 + seat.z * 2.9)) * (uJump + near * 3.2);",
      );
    };
    const mat = new THREE.MeshLambertMaterial();
    mat.onBeforeCompile = jump;
    const count = innerWidth < 700 ? 3000 : 5600;
    const at = new THREE.Object3D();
    this.seats = new THREE.InstancedMesh(new THREE.BoxGeometry(1.25, 1.9, 0.9), mat, count);
    for (let i = 0; i < count; i++) {
      const upper = i % 5 < 3;
      const row = Math.floor(Math.random() * 8) / 7.4;
      const a = Math.random() * Math.PI * 2;
      const r = upper ? 99 + row * 14.5 : 79.5 + row * 16;
      at.position.set(Math.sin(a) * r, (upper ? 17.4 : 4.2) + row * (upper ? 8.6 : 8), Math.cos(a) * r);
      at.rotation.y = a;
      at.updateMatrix();
      this.seats.setMatrixAt(i, at.matrix);
      this.seed.push(Math.floor(Math.random() * 7));
    }
    const pole = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.28, 0.28, 13, 6).translate(0, 32, 0),
      new THREE.MeshLambertMaterial({ color: INK }),
      24,
    );
    const wave = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    wave.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.crowd);
      s.vertexShader = moving(
        s.vertexShader,
        "uniform float uTime;",
        "transformed.z += sin(uTime * 5. + position.x * .7 + instanceMatrix[3].x) * position.x * .16;",
      );
    };
    const flag = new THREE.BufferGeometry().setFromPoints(
      [
        [0, 0],
        [0, 5.6],
        [4, 1.4],
        [4, 1.4],
        [0, 5.6],
        [4, 4.2],
        [4, 1.4],
        [4, 4.2],
        [9, 2.8],
      ].map(([x, y]) => new THREE.Vector3(x, y! + 32.6, 0)),
    );
    flag.computeVertexNormals();
    this.flags = new THREE.InstancedMesh(flag, wave, 24);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + 0.1;
      at.position.set(Math.sin(a) * 117, 0, Math.cos(a) * 117);
      at.rotation.y = 0.5;
      at.updateMatrix();
      pole.setMatrixAt(i, at.matrix);
      this.flags.setMatrixAt(i, at.matrix);
    }
    this.scene.add(this.seats, pole, this.flags);

    const steel = new THREE.MeshLambertMaterial({ color: 0x4b48a0 });
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2 + 0.3;
      const g = new THREE.Group();
      g.add(
        new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.5, 62, 8).translate(0, 31, 0), steel),
        new THREE.Mesh(new THREE.BoxGeometry(17, 10, 1.4).translate(0, 64, 0), steel),
      );
      g.add(
        new THREE.Mesh(
          join(
            Array.from({ length: 15 }, (_, n) =>
              new THREE.CircleGeometry(1.25, 12).translate(((n % 5) - 2) * 3.1, 61.2 + Math.floor(n / 5) * 2.9, 0.8),
            ),
          ),
          this.lamps,
        ),
      );
      g.position.set(Math.sin(a) * 121, 0, Math.cos(a) * 121);
      g.rotation.y = a + Math.PI;
      this.scene.add(g);
    }
    // The big screen slides round the rim to stay opposite whoever is looking.
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(58, 25.4),
      new THREE.MeshBasicMaterial({ map: this.screenMap }),
    );
    face.position.set(0, 47, -1.3);
    face.rotation.y = Math.PI;
    this.screen.add(
      new THREE.Mesh(new THREE.BoxGeometry(61, 28.4, 2.4).translate(0, 47, 0), steel),
      new THREE.Mesh(join([-20, 20].map((x) => new THREE.CylinderGeometry(1, 1, 12, 8).translate(x, 28, 0))), steel),
      face,
    );
    this.scene.add(this.screen);
  }

  /** Shirt and cap in the team's kit, and everything else in its own colours. */
  private person(kit: THREE.Material, i: number, bat = false, keeper = false) {
    const g = new THREE.Group();
    const tone = [0x8d5a3c, 0xb27a50, 0x6f4329, 0xc68f63][i % 4]!;
    const trousers = bat ? 0xf6f7ff : 0x2b2a63;
    const shirt: THREE.BufferGeometry[] = [
      new THREE.CapsuleGeometry(0.25, 0.42, 4, 10).scale(1.12, 1, 0.84).translate(0, 1.2, 0),
      limb(0.37, 1.23, 0.04, 0.085, 0.4, 0.25, 0.42),
      limb(-0.37, 1.23, 0.04, 0.085, 0.4, 0.25, -0.42),
    ];
    shirt.push(
      new THREE.SphereGeometry(0.215, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.74, 0),
      new THREE.CylinderGeometry(0.17, 0.17, 0.03, 12, 1, false, -Math.PI / 2, Math.PI).translate(0, 1.76, 0.14),
    );
    const rest = [
      paint(limb(0.14, 0.45, 0, 0.115, 0.56), trousers),
      paint(limb(-0.14, 0.45, 0, 0.115, 0.56), trousers),
      paint(round(0, 1.69, 0, 0.19), tone),
      paint(round(0.48, 0.96, 0.1, keeper ? 0.15 : 0.085), keeper ? STRAW : tone),
      paint(round(-0.48, 0.96, 0.1, keeper ? 0.15 : 0.085), keeper ? STRAW : tone),
    ];
    if (bat || keeper)
      for (const x of [0.14, -0.14])
        rest.push(paint(new THREE.BoxGeometry(0.24, 0.66, 0.12).translate(x, 0.4, 0.12), CHALK));
    g.add(new THREE.Mesh(join(shirt), kit), new THREE.Mesh(join(rest), this.skin));
    const s = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 18),
      new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.28, depthWrite: false }),
    );
    s.rotation.x = -Math.PI / 2;
    s.position.y = 0.05;
    g.add(s);
    this.scene.add(g);
    return g;
  }
  private people() {
    this.fielders = FIELD.map(([x, z], i) => {
      const p = this.person(this.bowlKit, i, false, !i);
      p.position.set(x, 0, z);
      p.userData.home = p.position.clone();
      p.lookAt(0, 0, CREASE);
      if (!i) p.rotation.y = Math.PI;
      return p;
    });
    this.bowler = this.person(this.bowlKit, 2);
    this.arm = new THREE.Group();
    this.arm.position.set(-0.32, 1.42, 0);
    this.arm.add(
      new THREE.Mesh(limb(0, -0.3, 0, 0.085, 0.5), this.bowlKit),
      new THREE.Mesh(paint(round(0, -0.64, 0, 0.09), 0x8d5a3c), this.skin),
    );
    this.bowler.add(this.arm);
    this.batters = [0, 1].map((i) => {
      const p = this.person(this.batKit, i + 1, true);
      const bat = new THREE.Group();
      bat.position.set(0.1, 1.02, 0.34);
      bat.add(
        new THREE.Mesh(
          join([
            paint(new THREE.CylinderGeometry(0.035, 0.035, 0.34, 8).translate(0, 0, 0), INK),
            paint(new THREE.BoxGeometry(0.14, 0.72, 0.07).translate(0, -0.5, 0), STRAW),
          ]),
          this.skin,
        ),
      );
      p.add(bat);
      this.bats.push(bat);
      return p;
    });
    this.rest();
  }
  /** Everyone back to where they wait between balls. */
  private rest() {
    this.batters[0]!.position.set(-0.75, 0, CREASE - 0.2);
    this.batters[0]!.rotation.y = Math.PI / 2;
    this.batters[1]!.position.set(1.9, 0, -CREASE);
    this.batters[1]!.rotation.y = 0;
    this.bats[0]!.rotation.set(0, 0, -0.35);
    this.bats[1]!.rotation.set(0, 0, 0);
    this.bowler.position.set(-1.2, 0, -19);
    this.bowler.rotation.y = 0;
    this.arm.rotation.x = 0;
    for (const f of this.fielders) f.position.copy(f.userData.home);
    for (const s of this.stumps) {
      s.mesh.position.copy(s.home);
      s.mesh.rotation.set(0, 0, 0);
    }
  }
  private wickets() {
    const wood = new THREE.MeshLambertMaterial({ color: STRAW, emissive: 0x5a4316 });
    for (const z of [10, -10]) {
      const g = new THREE.Group();
      g.position.z = z;
      this.scene.add(g);
      this.ends.push(g);
      for (const x of [-0.13, 0, 0.13]) {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.74, 6), wood);
        mesh.position.set(x, 0.37, 0);
        g.add(mesh);
        if (z > 0)
          this.stumps.push({
            mesh,
            home: mesh.position.clone(),
            spin: new THREE.Vector3(x * 12 + (Math.random() - 0.5), 4 + Math.random() * 2, 2.5 + Math.random() * 2),
          });
      }
    }
  }

  private listen() {
    let x = 0;
    let down = false;
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, k: K, fn: (e: HTMLElementEventMap[K]) => void) => {
      t.addEventListener(k, fn as EventListener, { passive: true });
      this.off.push(() => t.removeEventListener(k, fn as EventListener));
    };
    on(this.canvas, "pointerdown", (e) => {
      down = true;
      x = e.clientX;
      this.spin = 0;
    });
    const up = () => {
      down = false;
    };
    on(window, "pointerup", up);
    on(window, "pointercancel", up);
    on(window, "pointermove", (e) => {
      if (down && this.to !== "bat") {
        this.spin = (e.clientX - x) * 0.006;
        this.yawTo += this.spin;
        x = e.clientX;
      } else if (e.pointerType === "mouse" && !this.calm) this.sway = (e.clientX / innerWidth - 0.5) * 0.12;
      if (down || !this.calm) this.wake();
    });
    const seen = () => this.wake();
    document.addEventListener("visibilitychange", seen);
    this.off.push(() => document.removeEventListener("visibilitychange", seen));
  }

  /** Turns the ground by hand. Buttons use this, so dragging is never the only way. */
  turn(by: number) {
    this.yawTo += by;
    this.wake();
  }

  setTeams(batting: string, bowling: string) {
    this.batKit.color.set(batting);
    this.bowlKit.color.set(bowling);
    // The shadow under the ground is a deeper shade of the same colour.
    this.soft.color.set(batting).offsetHSL(0, 0.05, -0.3);
    const c = new THREE.Color();
    const wear = [batting, batting, batting, bowling, "#ffffff", "#ffffff", "#8f8be0"];
    this.seed.forEach((s, i) => this.seats.setColorAt(i, c.set(wear[s]!)));
    for (let i = 0; i < 24; i++) this.flags.setColorAt(i, c.set(i % 3 ? batting : bowling));
    for (let i = 0; i < 90; i++) this.confetti.setColorAt(i, c.set([batting, "#ffffff", bowling, "#ff4f8b"][i % 4]!));
    for (const m of [this.seats, this.flags, this.confetti]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
    this.wake();
  }

  /** The score on the big screen, in the site's own lettering. */
  setBoard(b: Board) {
    if (this.board && Object.keys(b).every((k) => b[k as keyof Board] === this.board![k as keyof Board])) return;
    this.board = b;
    const draw = () => {
      const g = (this.screenMap.image as HTMLCanvasElement).getContext("2d")!;
      const fit = (text: string, size: number, max: number) => {
        g.font = `800 ${size}px Anybody, sans-serif`;
        const w = g.measureText(text).width;
        if (w > max) g.font = `800 ${(size * max) / w}px Anybody, sans-serif`;
      };
      g.fillStyle = "#1b1a4b";
      g.fillRect(0, 0, 1024, 448);
      g.fillStyle = b.colour;
      g.fillRect(0, 0, 1024, 300);
      g.fillStyle = b.ink;
      g.textBaseline = "alphabetic";
      g.textAlign = "left";
      fit(b.team, 170, 350);
      g.fillText(b.team, 44, 214);
      g.textAlign = "right";
      fit(b.score, 230, 510);
      g.fillText(b.score, 984, 232);
      g.fillStyle = "#fff";
      g.textAlign = "center";
      fit(b.line, 82, 940);
      g.fillText(b.line, 512, 404);
      this.screenMap.needsUpdate = true;
      this.wake();
    };
    draw();
    void document.fonts.load("800 80px Anybody").then(draw, () => {});
  }

  /** mix runs from 0 (all `from`) to 1 (all `to`). */
  setView(from: View, to: View = from, mix = 0) {
    this.from = from;
    this.to = to;
    this.mix = mix;
    this.fielders[0]!.visible = this.fielders[1]!.visible = to !== "bat";
    this.wake();
  }
  /** Moves the ground off-centre, as a fraction of the canvas, to leave room for words. */
  setShift(x: number, y: number, zoom = 1) {
    this.shift = { x, y, zoom };
    this.wake();
  }
  private room() {
    const { clientWidth: w, clientHeight: h } = this.canvas.parentElement ?? this.canvas;
    return { w, h, whole: Math.min(w, h / VIEWS.model.tall!) }; // how wide the ground is drawn at zoom 1
  }
  /** Puts the ground beside words that end `from` pixels in, as large as fits with a sixth of it off the far edge. */
  beside(from: number) {
    const { w, whole } = this.room();
    const left = from + w * 0.02;
    const wide = Math.min((w - left) / 0.84, whole);
    this.setShift((left + wide / 2) / w - 0.5, 0.035, wide / whole);
  }
  /** Puts the ground below words that end `from` pixels down, with its big screen clear of them. */
  below(from: number) {
    const { h, whole } = this.room();
    const zoom = Math.min(1.06, (h - from) / (whole * 0.76));
    const spare = h - from - whole * 0.76 * zoom;
    this.setShift(0, (from + spare * 0.35 + whole * 0.4 * zoom) / h - 0.5, zoom);
  }

  /** Draws scoring shots on the grass, as a wagon wheel. Only the ones whose direction was recorded. */
  setShots(balls: Ball[]) {
    if (this.wheel) {
      this.scene.remove(this.wheel);
      this.wheel.geometry.dispose();
    }
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color();
    for (const b of balls) {
      const end = b.runsBat ? this.target(b) : null;
      if (!end) continue;
      const w = b.runsBat >= 4 ? 0.85 : 0.5;
      const dir = end.clone().sub(BAT).setY(0);
      const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(w);
      const y = b.runsBat === 6 ? 0.34 : b.runsBat === 4 ? 0.28 : 0.2;
      if (b.runsBat === 6) end.setLength(Math.min(end.length(), 76));
      c.set(b.runsBat === 6 ? PINK : b.runsBat === 4 ? 0xffe27a : CHALK);
      for (const [x, z] of [
        [BAT.x, BAT.z],
        [end.x + side.x, end.z + side.z],
        [end.x - side.x, end.z - side.z],
      ] as const) {
        pos.push(x, y, z);
        col.push(c.r, c.g, c.b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    this.wheel = new THREE.Mesh(g, this.wheelMat);
    this.wheel.frustumCulled = false;
    this.scene.add(this.wheel);
    this.wake();
  }

  /** Where a shot ends, or null if nobody recorded its direction. Fours stop just past the rope, sixes in the crowd. */
  private target(b: Pick<Shot, "runsBat" | "shot">) {
    if (b.shot.angle === null) return null;
    const a = (b.shot.angle * Math.PI) / 180;
    const dx = Math.sin(a);
    const dz = -Math.cos(a);
    const half = BAT.z * dz + BAT.x * dx;
    const toRope = -half + Math.sqrt(half * half + ROPE * ROPE - BAT.z * BAT.z - BAT.x * BAT.x);
    const d =
      b.runsBat === 6
        ? toRope + 14 + clamp(((b.shot.distance ?? 75) - 66) / 40) * 22
        : b.runsBat === 4
          ? toRope + 3
          : Math.min(b.shot.distance ?? 24, toRope - 4);
    const end = new THREE.Vector3(BAT.x + dx * d, 0.5, BAT.z + dz * d);
    const r = Math.hypot(end.x, end.z);
    if (b.runsBat === 6) end.y = r > 97 ? 17 + ((r - 97) / 18) * 9 : 4 + ((r - 78) / 19) * 8;
    return end;
  }

  bowl(b: Shot) {
    this.settle();
    const z = { yorker: 7.6, full: 5.4, "good length": 2.2, short: -1.8 }[b.length ?? ""] ?? 2.6;
    this.play = {
      shot: b,
      start: performance.now(),
      hit: RUN + FLY,
      total: 0,
      from: BAT.clone(),
      bounce: new THREE.Vector3(0.15, 0.2, z),
      end: null,
      high: 0,
      fielder: -1,
      dead: false,
      stumps: false,
      cheered: false,
      open: false,
    };
    this.after(this.play, b);
    if (this.calm) this.play.start -= 60_000; // no flight: show only where it finished
    this.wake();
  }
  /** Works out everything that follows the moment of the hit. */
  private after(p: Play, b: Shot) {
    const end = this.target(b);
    const dead =
      !end || (b.shot.distance ?? 99) < 3 || (b.isWicket && b.wicketKind !== "caught") || b.extraType === "wide";
    p.shot = b;
    p.dead = dead;
    p.open = false;
    p.stumps = b.isWicket && ["bowled", "stumped", "run out"].includes(b.wicketKind ?? "");
    p.end = dead
      ? new THREE.Vector3(
          b.extraType === "wide" ? 1.7 : 0.1,
          0.6,
          b.extraType === "wide" ? 13.6 : p.stumps ? 10 : CREASE - 0.4,
        )
      : end!;
    const far = p.end.distanceTo(BAT);
    p.high = dead ? 0.1 : b.runsBat === 6 ? 34 : b.isWicket ? 20 : b.runsBat === 4 ? 2.4 : 0.8;
    p.total =
      p.hit + (dead ? 0.22 : b.runsBat === 6 ? 1.5 : b.isWicket ? 1.4 : b.runsBat === 4 ? 1.1 : 0.45 + far * 0.013);
    if (!dead && b.runsBat < 4)
      p.fielder = this.fielders.reduce(
        (best, f, i) =>
          f.userData.home.distanceTo(p.end!) < this.fielders[best]!.userData.home.distanceTo(p.end!) ? i : best,
        0,
      );
  }
  private settle() {
    this.play = undefined;
    this.trailAt = [];
    this.rest();
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0;
    this.ball.visible = this.ballShade.visible = this.trail.visible = false;
  }

  /** For the nets on the home page: a ball that waits for somebody to swing at it. */
  feed(seconds: number, line: number, z: number) {
    this.settle();
    this.play = {
      shot: {
        runsBat: 0,
        isWicket: false,
        wicketKind: null,
        extraType: null,
        length: null,
        shot: { angle: null, distance: null },
      },
      start: performance.now(),
      hit: RUN + seconds,
      total: RUN + seconds + 0.5,
      from: BAT.clone(),
      bounce: new THREE.Vector3(line, 0.2, z),
      end: new THREE.Vector3(line, 0.8, 17),
      high: 0,
      fielder: -1,
      dead: true,
      stumps: false,
      cheered: false,
      open: true,
    };
    this.wake();
  }
  /** Seconds since the ball reached the bat. Negative means it is still on its way. */
  timing() {
    return this.play ? (performance.now() - this.play.start) / 1000 - this.play.hit : null;
  }
  strike(shot: Shot) {
    const p = this.play;
    if (!p?.open) return;
    p.hit = Math.max(0.2, (performance.now() - p.start) / 1000);
    p.from = this.ball.position.clone();
    this.after(p, shot);
  }
  /** Fans pressed the cheer button. */
  cheer(n: number) {
    if (!this.calm) {
      this.crowd.uJump.value = Math.min(2.6, this.crowd.uJump.value + 0.5 + n * 0.15);
      this.wake();
    }
  }

  private flight(p: Play, t: number, out: THREE.Vector3) {
    const release = new THREE.Vector3(-0.75, 2.3 * Math.min(1.5, this.figure), -CREASE + 0.6);
    if (t < RUN) return out.set(-1.2 + t, 1.2, this.bowler.position.z);
    if (t < p.hit) {
      const k = part(t, RUN, p.hit);
      const zEnd = p.from.z;
      const split = clamp((p.bounce.z - release.z) / (zEnd - release.z));
      if (k < split) {
        const q = k / split;
        out.lerpVectors(release, p.bounce, q);
        out.y = release.y + (p.bounce.y - release.y) * q * q;
      } else
        out.lerpVectors(
          p.bounce,
          new THREE.Vector3(p.open ? p.bounce.x : BAT.x, 0.95, zEnd),
          (k - split) / Math.max(0.01, 1 - split),
        );
      return out;
    }
    const q = part(t, p.hit, p.total);
    const far = p.high > 5 ? q : 1 - (1 - q) ** 1.8;
    out.lerpVectors(p.from, p.end!, far);
    if (p.high > 1) out.y += Math.sin(Math.PI * q) * p.high;
    else if (!p.dead) out.y = 0.4 + Math.abs(Math.sin(q * 9)) * p.high * (1 - q);
    return out;
  }

  private step(now: number) {
    const p = this.play;
    if (!p) return;
    const t = (now - p.start) / 1000;
    const o = new THREE.Object3D();
    const size = this.ballSize;
    const after = t - p.hit;
    const b = p.shot;
    const at = this.flight(p, Math.min(t, p.total), new THREE.Vector3());
    at.y = Math.max(at.y, size);
    this.ball.visible = t > RUN * 0.9 && !(p.dead && b.shot.angle === null && b.runsBat >= 4 && after > 0.1);
    this.ball.position.copy(at);
    this.ballShade.visible = this.ball.visible && at.y < 60 && Math.hypot(at.x, at.z) < 76;
    this.ballShade.position.set(at.x, 0.13, at.z);
    this.ballShade.scale.setScalar(size * (1 + at.y * 0.02));
    if (t > RUN && t < p.total + 0.5 && !this.calm) {
      this.trailAt.unshift(at.clone());
      this.trailAt.length = Math.min(this.trailAt.length, 40);
      for (let i = 0; i < 40; i++) {
        const q = this.trailAt[i];
        o.scale.setScalar(q ? Math.max(0.001, size * 0.82 * (1 - i / 40)) : 0.001);
        if (q) o.position.copy(q);
        o.updateMatrix();
        this.trail.setMatrixAt(i, o.matrix);
      }
      this.trail.instanceMatrix.needsUpdate = true;
      this.trail.visible = this.ball.visible;
    } else this.trail.visible = false;

    const run = part(t, 0, RUN);
    const throwing = part(t, RUN - 0.2, RUN + 0.12);
    this.bowler.position.z = -19 + 9.2 * run + 1.2 * ease(part(t, RUN, RUN + 0.5));
    this.bowler.position.y = Math.abs(Math.sin(run * 9)) * 0.14 * (1 - run);
    this.arm.rotation.x = throwing < 1 ? Math.PI * 2 * throwing : 0;
    // The backlift goes up as the ball comes, and through as it arrives. A leave has no swing.
    const swing = part(t, p.hit - 0.13, p.hit + 0.17);
    const lift = part(t, p.hit - 0.5, p.hit - 0.15);
    const swings = !p.open && b.extraType !== "wide" && !(b.isWicket && b.wicketKind === "lbw");
    this.bats[0]!.rotation.z = swing > 0 && swings ? -1.9 + 4.3 * ease(swing) : -0.35 - 1.55 * ease(lift);
    this.batters[0]!.rotation.y = Math.PI / 2 + (swings ? ease(swing) * 0.5 : 0);

    if (after > 0 && p.fielder >= 0) {
      const f = this.fielders[p.fielder]!;
      const back = clamp((after - 1.9) / 0.6);
      f.position
        .lerpVectors(f.userData.home, p.end!, ease(clamp(after / (p.total - p.hit))) * 0.95 * (1 - ease(back)))
        .setY(0);
    }
    if (after > 0.15 && b.runsBat % 2 === 1 && !p.open) {
      const k = ease(clamp((after - 0.15) / 1.1));
      this.batters[0]!.position.set(-0.75 - 1.1 * k, 0, CREASE - 0.2 - 17.2 * k);
      this.batters[1]!.position.z = -CREASE + 17.4 * k;
    }
    if (after > 0.06 && p.stumps) {
      const k = Math.min(after - 0.06, 0.8);
      for (const s of this.stumps) {
        s.mesh.position.set(
          s.home.x + s.spin.x * k * 0.5,
          Math.max(0.06, s.home.y + s.spin.y * k - 7 * k * k),
          s.home.z + s.spin.z * k * 0.6,
        );
        s.mesh.rotation.set(k * 7, 0, k * s.spin.x);
      }
    }

    const big = b.isWicket || b.runsBat >= 4;
    const mat = this.ring.material as THREE.MeshBasicMaterial;
    const boom = t - p.total;
    if (big && boom > 0 && boom < 1.3 && !p.open) {
      const nowhere = b.shot.angle === null && !b.isWicket; // a boundary with no direction lights up the whole rope
      this.ring.position.set(
        nowhere || p.dead ? 0 : p.end!.x,
        nowhere ? 0.6 : Math.max(0.6, p.end!.y + 0.5),
        nowhere ? 0 : p.dead ? 10 : p.end!.z,
      );
      this.ring.scale.setScalar(nowhere ? ROPE + boom * 5 : (2 + boom * 30) * (this.figure > 1.2 ? 1 : 0.3));
      mat.opacity = 0.95 * (1 - boom / 1.3);
      mat.color.set(b.isWicket || b.runsBat === 6 ? PINK : 0xffffff);
      if (!p.cheered) {
        p.cheered = true;
        if (!this.calm) {
          this.crowd.uJump.value = 1.5;
          this.crowd.uNear.value = p.dead ? 0 : 1;
          this.crowd.uAt.value.set(p.end!.x, p.end!.z);
          if (b.runsBat === 6 && !p.dead) this.party(p.end!);
        }
      }
      this.lamps.color.set(!this.calm && Math.floor(boom * 11) % 2 ? this.batKit.color : 0xffffff);
    } else {
      mat.opacity = 0;
      this.lamps.color.set(0xffffff);
    }
  }
  private party(at: THREE.Vector3) {
    this.bits = Array.from({ length: 90 }, () => ({
      p: at.clone(),
      v: new THREE.Vector3((Math.random() - 0.5) * 34, 16 + Math.random() * 26, (Math.random() - 0.5) * 34),
      r: Math.random() * 6,
    }));
    this.confetti.visible = true;
  }
  private flutter(dt: number) {
    if (!this.confetti.visible) return;
    const o = new THREE.Object3D();
    let left = false;
    this.bits.forEach((b, i) => {
      b.v.y -= 30 * dt;
      b.v.multiplyScalar(1 - dt * 0.9);
      b.p.addScaledVector(b.v, dt);
      b.r += dt * 7;
      if (b.p.y > 0) left = true;
      o.position.copy(b.p);
      o.rotation.set(b.r, b.r * 0.7, b.r * 0.4);
      o.scale.setScalar(b.p.y > 0 ? 1.2 : 0.001);
      o.updateMatrix();
      this.confetti.setMatrixAt(i, o.matrix);
    });
    this.confetti.instanceMatrix.needsUpdate = true;
    this.confetti.visible = left;
  }

  private ballSize = 1;
  private place() {
    const a = VIEWS[this.from];
    const b = VIEWS[this.to];
    const k = ease(clamp(this.mix));
    const aspect = this.camera.aspect;
    const narrow = aspect < 0.8;
    const see = (s: Spot) => {
      const look = new THREE.Vector3(...s.look);
      const arm = new THREE.Vector3(...s.pos).sub(look);
      const fov = s.fit ? s.fov : s.fov * (narrow ? 1.34 : 1);
      if (s.fit) {
        const v = Math.tan((fov * Math.PI) / 360);
        arm.setLength(Math.max(s.fit / (v * aspect), (s.fit * (s.tall ?? 1)) / v) / this.shift.zoom);
      }
      return { look, pos: arm.applyAxisAngle(UP, this.yaw).add(look), fov };
    };
    const p = see(a);
    const q = see(b);
    this.camera.position.lerpVectors(p.pos, q.pos, k);
    this.camera.lookAt(p.look.lerp(q.look, k));
    this.camera.fov = p.fov + (q.fov - p.fov) * k;
    const { width: w, height: h } = this.canvas;
    this.camera.setViewOffset(w, h, -this.shift.x * w, -this.shift.y * h, w, h);
    const top = (this.from === "top" ? 1 - k : 0) + (this.to === "top" ? k : 0);
    this.wheelMat.opacity = clamp(top * 1.4 - 0.4);
    this.figure = a.figure + (b.figure - a.figure) * k;
    this.ballSize = a.ball + (b.ball - a.ball) * k;
    this.ball.scale.setScalar(this.ballSize);
    for (const g of [...this.fielders, ...this.batters, this.bowler, ...this.ends]) g.scale.setScalar(this.figure);
    const away = Math.atan2(-this.camera.position.x, -this.camera.position.z);
    this.screen.position.set(Math.sin(away) * 117, 0, Math.cos(away) * 117);
    this.screen.rotation.y = away;
    this.screen.visible = top < 0.5 && this.to !== "bat";
  }

  private resize() {
    const box = this.canvas.parentElement ?? this.canvas;
    const w = box.clientWidth;
    const h = box.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.wake();
  }
  private wake() {
    if (!this.frame && this.visible && !document.hidden) this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = 0;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    // If this device can't keep up, draw fewer pixels rather than fewer frames.
    if (dt > 0.03 && dt < 0.1) this.slowFrames++;
    else this.slowFrames = Math.max(0, this.slowFrames - 0.5);
    if (this.slowFrames > 40 && this.renderer.getPixelRatio() > 0.8) {
      this.renderer.setPixelRatio(this.renderer.getPixelRatio() * 0.75);
      this.slowFrames = 0;
      this.resize();
    }
    this.spin *= Math.max(0, 1 - dt * 3);
    if (Math.abs(this.spin) > 0.0005 && !this.calm) this.yawTo += this.spin * dt * 24;
    const drift = this.calm || this.to === "bat" || this.to === "top" ? 0 : Math.sin(now / 9000) * 0.1 + this.sway;
    this.yaw += (this.yawTo + drift - this.yaw) * (this.calm ? 1 : Math.min(1, dt * 5));
    this.crowd.uTime.value = now / 1000;
    this.crowd.uJump.value *= Math.max(0, 1 - dt * 1.1);
    this.crowd.uNear.value *= Math.max(0, 1 - dt * 0.7);
    this.place();
    this.step(now);
    this.flutter(dt);
    this.renderer.render(this.scene, this.camera);
    if (!this.calm) this.wake();
  };

  dispose() {
    cancelAnimationFrame(this.frame);
    this.visible = false;
    this.observers.forEach((o) => o.disconnect());
    this.off.forEach((f) => f());
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const x of [m.material ?? []].flat()) {
        if ("map" in x && x.map instanceof THREE.Texture) x.map.dispose();
        x.dispose();
      }
    });
    this.renderer.dispose();
  }
}

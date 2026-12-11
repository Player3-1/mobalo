import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { FOUNTAINS, MAP_HALF_SIZE, NEXUS_POS } from '../shared/gameData.ts';
import type {
  ChampionState,
  GameEvent,
  GameSnapshot,
  MinionState,
  MonsterState,
  ProjectileState,
  Team,
  TowerState,
} from '../shared/types.ts';
import { soundEngine } from './audio.ts';
import {
  createChampionModel,
  createMinionModel,
  createMonsterModel,
  createTowerModel,
} from './models.ts';
import type { AnimatedActor } from './models.ts';

interface VFXItem {
  mesh: THREE.Object3D;
  age: number;
  maxAge: number;
  kind:
    | 'ring'
    | 'burst'
    | 'slash'
    | 'axe_cleave'
    | 'beam'
    | 'click'
    | 'levelup'
    | 'potion_cross'
    | 'vine_root'
    | 'sky_arrow'
    | 'dash_trail'
    | 'spinning_axe';
  startScale: number;
  endScale: number;
  baseY?: number;
  riseSpeed?: number;
  spinSpeed?: number;
  startRotY?: number;
  endRotY?: number;
}

interface FloatingTextItem {
  el: HTMLDivElement;
  worldPos: THREE.Vector3;
  age: number;
  maxAge: number;
}

interface ProjectedBar {
  el: HTMLDivElement;
  hpWrap?: HTMLDivElement;
  hpFill: HTMLDivElement;
  hpTrail: HTMLDivElement;
  shieldFill: HTMLDivElement;
  manaFill?: HTMLDivElement;
  lvlBadge?: HTMLSpanElement;
  trailPct: number;
  lastTrailPct: number;
  lastHpPct: number;
  lastManaPct: number;
  lastShieldPct: number;
  lastLevel: number;
  lastExecReady?: boolean;
  visible: boolean;
}

const _v3 = new THREE.Vector3();
const _v3b = new THREE.Vector3();
const _hitVec = new THREE.Vector3();
const _mouse = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function makeGrassTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#142c21';
  ctx.fillRect(0, 0, 512, 512);

  // Soft mossy, emerald & sunlit meadow patches
  for (let i = 0; i < 85; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 16 + Math.random() * 44;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    if (i % 4 === 0) {
      g.addColorStop(0, 'rgba(46, 118, 76, 0.28)');
    } else if (i % 4 === 1) {
      g.addColorStop(0, 'rgba(11, 26, 20, 0.36)');
    } else if (i % 4 === 2) {
      g.addColorStop(0, 'rgba(84, 142, 82, 0.16)');
    } else {
      g.addColorStop(0, 'rgba(30, 86, 62, 0.22)');
    }
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine grass tufts & subtle clover/pebble accents
  for (let i = 0; i < 2200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const h = 3 + Math.random() * 5.5;
    ctx.strokeStyle =
      i % 4 === 0
        ? 'rgba(74, 168, 108, 0.3)'
        : i % 4 === 1
          ? 'rgba(12, 30, 21, 0.4)'
          : 'rgba(52, 128, 84, 0.24)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 3.5, y - h);
    ctx.stroke();
  }

  for (let i = 0; i < 95; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(148, 163, 184, 0.14)' : 'rgba(163, 230, 53, 0.12)';
    ctx.beginPath();
    ctx.arc(x, y, 1.2 + Math.random() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(12, 12);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeStoneRoadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#242d3d';
  ctx.fillRect(0, 0, 512, 512);

  // Ashlar stone courses
  for (let row = 0; row < 8; row++) {
    const y = row * 64;
    const stagger = row % 2 === 0 ? 0 : 48;
    for (let col = -1; col < 6; col++) {
      const x = col * 96 + stagger;
      const shade = (row + col) % 3 === 0 ? '#39455c' : (row + col) % 2 === 0 ? '#313c50' : '#2b3548';
      ctx.fillStyle = shade;
      ctx.fillRect(x + 3, y + 3, 90, 58);

      // Top highlight bevel
      ctx.fillStyle = 'rgba(203, 213, 225, 0.08)';
      ctx.fillRect(x + 3, y + 3, 90, 4);

      // Mortar seam
      ctx.strokeStyle = 'rgba(9, 14, 26, 0.78)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 3, y + 3, 90, 58);
    }
  }

  // Subtle moss specks in stone joints
  for (let i = 0; i < 180; i++) {
    ctx.fillStyle = 'rgba(34, 112, 74, 0.22)';
    ctx.fillRect(24 + Math.random() * 464, Math.random() * 512, 4, 3);
  }

  // Central Hextech inlaid diamond runes
  ctx.strokeStyle = 'rgba(200, 155, 60, 0.24)';
  ctx.lineWidth = 2;
  for (let y = 64; y < 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(256, y - 14);
    ctx.lineTo(270, y);
    ctx.lineTo(256, y + 14);
    ctx.lineTo(242, y);
    ctx.closePath();
    ctx.stroke();
  }

  // Raised stone curb borders + Hextech brass trim
  ctx.fillStyle = '#1b2230';
  ctx.fillRect(0, 0, 22, 512);
  ctx.fillRect(490, 0, 22, 512);
  ctx.fillStyle = '#c89b3c';
  ctx.fillRect(18, 0, 5, 512);
  ctx.fillRect(489, 0, 5, 512);
  ctx.fillStyle = 'rgba(246, 196, 83, 0.45)';
  ctx.fillRect(23, 0, 2, 512);
  ctx.fillRect(487, 0, 2, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWaterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#073b58');
  grad.addColorStop(0.5, '#0a5a82');
  grad.addColorStop(1, '#073b58');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 140; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const w = 28 + Math.random() * 72;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(186, 230, 253, 0.12)';
    ctx.fillRect(x, y, w, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWaterFoamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const w = 16 + Math.random() * 44;
    ctx.fillStyle = 'rgba(224, 242, 254, 0.16)';
    ctx.fillRect(x, y, w, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface ArenaCallbacks {
  onGroundCommand: (x: number, z: number, rightClick: boolean) => void;
  onAttackMoveCommand: (x: number, z: number) => void;
  onTargetCommand: (entityId: string) => void;
  onMouseWorldMove: (x: number, z: number) => void;
}

export class ArenaRenderer {
  private container: HTMLElement;
  private overlayLayer: HTMLDivElement;
  private callbacks: ArenaCallbacks;

  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private startTimeMs = performance.now();
  private lastFrameMs = performance.now();
  private frameId = 0;
  private disposed = false;

  private nexusExplosion: {
    x: number;
    z: number;
    color: string;
    age: number;
    duration: number;
    detonated: boolean;
    chargeSphere: THREE.Mesh;
    shards: { mesh: THREE.Mesh; vx: number; vy: number; vz: number; rx: number; ry: number; rz: number }[];
  } | null = null;

  private camTarget = new THREE.Vector3(-62, 0, 62);
  private desiredCamTarget = new THREE.Vector3(-62, 0, 62);
  private camZoom = 1.0;
  private targetZoom = 1.0;
  public cameraLocked = true;
  private keysDown = new Set<string>();
  public mouseWorld = { x: 0, z: 0 };
  private mouseScreen = { x: 0.5, y: 0.5 };
  private isDraggingMove = false;
  private lastDragSend = 0;
  private isMiddlePanning = false;
  private lastPanPos = { x: 0, y: 0 };
  private lastHoverCheck = 0;
  private hoveredEnemyId: string | null = null;

  // Instant Client-Side Prediction state for own champion
  private predSelf = {
    initialized: false,
    x: -78,
    z: 78,
    rotY: 0,
    targetX: -78,
    targetZ: 78,
    moving: false,
  };

  private latestSnapshot: GameSnapshot | null = null;
  private selfId = '';
  private lastSnapshotTimeMs = performance.now();

  private champActors = new Map<
    string,
    {
      actor: AnimatedActor;
      data: ChampionState;
      bar: ProjectedBar;
      proxy: THREE.Mesh;
      specialAnim: 'none' | 'axe' | 'potion' | 'slime_jump';
      specialTimer: number;
      specialMax: number;
      leap?: {
        startX: number;
        startZ: number;
        endX: number;
        endZ: number;
        height: number;
        elapsed: number;
        duration: number;
        style: 'wolf_q' | 'wolf_r' | 'blooder_r' | 'frogy_w' | 'frogy_r' | 'slime_r' | 'titan_e';
        impactColor: string;
        impactRadius: number;
      };
    }
  >();
  private minionActors = new Map<
    string,
    {
      actor: AnimatedActor;
      data: MinionState;
      bar: ProjectedBar;
      proxy: THREE.Mesh;
      estVx: number;
      estVz: number;
      moveSpeedVisual: number;
    }
  >();
  private towerMeshes = new Map<
    string,
    { group: THREE.Group; crystal: THREE.Object3D; rangeRing?: THREE.Mesh; data: TowerState; bar: ProjectedBar; proxy: THREE.Mesh }
  >();
  private monsterMeshes = new Map<
    string,
    { group: THREE.Group; data: MonsterState; bar: ProjectedBar; proxy: THREE.Mesh; estVx: number; estVz: number }
  >();
  private projMeshes = new Map<
    string,
    { mesh: THREE.Mesh; data: ProjectileState; estVx: number; estVz: number }
  >();

  private vfxList: VFXItem[] = [];
  private floatingTexts: FloatingTextItem[] = [];
  private floatingPool: HTMLDivElement[] = [];
  private processedEventIds = new Set<string>();
  private invisibleMat = new THREE.MeshBasicMaterial({ visible: false });
  private projMats = new Map<string, THREE.MeshStandardMaterial>();
  private containerRect = { left: 0, top: 0, width: 1280, height: 720 };

  private clickableProxies: THREE.Mesh[] = [];
  private sunLight!: THREE.DirectionalLight;
  private riverTex!: THREE.CanvasTexture;
  private riverFoamTex!: THREE.CanvasTexture;
  private dustPoints!: THREE.Points;
  private animatedRunes: THREE.Mesh[] = [];
  private animatedCrystals: { mesh: THREE.Object3D; baseY: number; speed: number }[] = [];
  private hoverReticle!: THREE.Mesh;
  private aimRangeRing!: THREE.Mesh;
  private aimCursorRing!: THREE.Mesh;

  private sharedGeos: {
    arrow: THREE.BufferGeometry;
    pierceArrow: THREE.BufferGeometry;
    orb: THREE.BufferGeometry;
    towerShot: THREE.BufferGeometry;
    champProxy: THREE.BufferGeometry;
    minionProxy: THREE.BufferGeometry;
    towerProxy: THREE.BufferGeometry;
    nexusProxy: THREE.BufferGeometry;
    monsterProxy: THREE.BufferGeometry;
    monsterBigProxy: THREE.BufferGeometry;
    ringVfx: THREE.BufferGeometry;
    clickVfx: THREE.BufferGeometry;
    burstVfx: THREE.BufferGeometry;
    levelUpVfx: THREE.BufferGeometry;
    beamVfx: THREE.BufferGeometry;
    slashArc: THREE.BufferGeometry;
    axeBlade: THREE.BufferGeometry;
    crossBarV: THREE.BufferGeometry;
    crossBarH: THREE.BufferGeometry;
    vineStalk: THREE.BufferGeometry;
    skyArrow: THREE.BufferGeometry;
    dashTrail: THREE.BufferGeometry;
  };

  constructor(container: HTMLElement, overlayLayer: HTMLDivElement, callbacks: ArenaCallbacks) {
    this.container = container;
    this.overlayLayer = overlayLayer;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    const arrow = new THREE.ConeGeometry(0.24, 1.35, 6);
    arrow.rotateX(Math.PI / 2);
    const pierceArrow = new THREE.ConeGeometry(0.32, 1.95, 6);
    pierceArrow.rotateX(Math.PI / 2);
    const ringVfx = new THREE.RingGeometry(0.65, 1.0, 28);
    ringVfx.rotateX(-Math.PI / 2);
    const clickVfx = new THREE.RingGeometry(0.32, 0.6, 20);
    clickVfx.rotateX(-Math.PI / 2);
    const beamVfx = new THREE.CylinderGeometry(0.55, 0.55, 1, 8);
    beamVfx.rotateX(Math.PI / 2);
    const slashArc = new THREE.TorusGeometry(1.15, 0.13, 6, 16, Math.PI * 0.9);
    slashArc.rotateX(Math.PI / 2);
    const axeBlade = new THREE.BoxGeometry(1.15, 0.14, 0.72);
    const crossBarV = new THREE.BoxGeometry(0.16, 0.56, 0.12);
    const crossBarH = new THREE.BoxGeometry(0.56, 0.16, 0.12);
    const vineStalk = new THREE.CylinderGeometry(0.09, 0.15, 2.4, 6);
    vineStalk.translate(0, 1.2, 0);
    const skyArrow = new THREE.ConeGeometry(0.75, 4.2, 6);
    skyArrow.rotateX(Math.PI);
    const dashTrail = new THREE.BoxGeometry(0.65, 0.14, 1);
    dashTrail.translate(0, 0.9, 0);
    this.sharedGeos = {
      arrow,
      pierceArrow,
      orb: new THREE.SphereGeometry(0.45, 8, 8),
      towerShot: new THREE.SphereGeometry(0.52, 8, 8),
      champProxy: new THREE.CylinderGeometry(1.25, 1.25, 2.9, 8),
      minionProxy: new THREE.CylinderGeometry(0.85, 0.85, 1.6, 6),
      towerProxy: new THREE.CylinderGeometry(2.5, 2.5, 6.8, 8),
      nexusProxy: new THREE.CylinderGeometry(4.0, 4.0, 6.8, 8),
      monsterProxy: new THREE.CylinderGeometry(1.8, 1.8, 3.4, 8),
      monsterBigProxy: new THREE.CylinderGeometry(2.6, 2.6, 3.4, 8),
      ringVfx,
      clickVfx,
      burstVfx: new THREE.SphereGeometry(1, 14, 10),
      levelUpVfx: new THREE.CylinderGeometry(1.15, 1.45, 9.5, 14, 1, true),
      beamVfx,
      slashArc,
      axeBlade,
      crossBarV,
      crossBarH,
      vineStalk,
      skyArrow,
      dashTrail,
    };

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#090e1a');
    this.scene.fog = new THREE.FogExp2('#090e1a', 0.0036);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const aspect = Math.max(0.5, container.clientWidth / Math.max(1, container.clientHeight));
    this.camera = new THREE.PerspectiveCamera(36, aspect, 0.5, 320);

    this.setupLighting();
    this.buildArenaEnvironment();
    this.buildIndicators();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.startLoop();
  }

  private setupLighting() {
    const hemi = new THREE.HemisphereLight('#a5d8ff', '#16241d', 0.85);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff0cc', 2.2);
    sun.position.set(-42, 74, 38);
    if (!this.isSoftwareGl) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      const d = 54;
      sun.shadow.camera.left = -d;
      sun.shadow.camera.right = d;
      sun.shadow.camera.top = d;
      sun.shadow.camera.bottom = -d;
      sun.shadow.camera.near = 10;
      sun.shadow.camera.far = 190;
      sun.shadow.bias = -0.0005;
      sun.shadow.normalBias = 0.02;
    }
    this.sunLight = sun;
    this.scene.add(sun);
    this.scene.add(sun.target);

    const rim = new THREE.DirectionalLight('#38bdf8', 0.65);
    rim.position.set(62, 44, -68);
    this.scene.add(rim);
  }

  private buildIndicators() {
    this.hoverReticle = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.38, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#f43f5e', transparent: true, opacity: 0.9, depthWrite: false }),
    );
    this.hoverReticle.position.y = 0.14;
    this.hoverReticle.visible = false;
    this.scene.add(this.hoverReticle);

    this.aimRangeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.96, 1.0, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#f6c453', transparent: true, opacity: 0.55, depthWrite: false }),
    );
    this.aimRangeRing.position.y = 0.16;
    this.aimRangeRing.visible = false;
    this.scene.add(this.aimRangeRing);

    this.aimCursorRing = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1.0, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.75, depthWrite: false }),
    );
    this.aimCursorRing.position.y = 0.17;
    this.aimCursorRing.visible = false;
    this.scene.add(this.aimCursorRing);
  }

  public setAbilityPreview(range: number | null, radius: number, color: string) {
    if (range === null) {
      this.aimRangeRing.visible = false;
      this.aimCursorRing.visible = false;
      return;
    }
    const self = this.champActors.get(this.selfId);
    if (!self) return;

    const r = Math.max(2, range);
    this.aimRangeRing.visible = true;
    this.aimRangeRing.scale.setScalar(r);
    this.aimRangeRing.position.set(self.actor.root.position.x, 0.16, self.actor.root.position.z);
    (this.aimRangeRing.material as THREE.MeshBasicMaterial).color.set(color);

    this.aimCursorRing.visible = true;
    this.aimCursorRing.scale.setScalar(Math.max(1.2, radius));
    (this.aimCursorRing.material as THREE.MeshBasicMaterial).color.set(color);
  }

  private buildArenaEnvironment() {
    const maxAniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());

    // Base Meadow Turf (y = 0.0)
    const grassTex = makeGrassTexture();
    grassTex.anisotropy = maxAniso;
    const groundGeo = new THREE.PlaneGeometry(420, 420);
    groundGeo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(
      groundGeo,
      new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.92, metalness: 0.03 }),
    );
    ground.receiveShadow = true;
    this.scene.add(ground);

    const stoneMat = new THREE.MeshStandardMaterial({ color: '#2b3446', roughness: 0.78, metalness: 0.22 });
    const darkSlateMat = new THREE.MeshStandardMaterial({ color: '#1c2331', roughness: 0.84, metalness: 0.18 });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#c89b3c', roughness: 0.28, metalness: 0.86 });

    // Organic Riverbank Bed + Dual-Layer Shimmering River (from Top-Left to Bot-Right along x = z)
    const bankGeo = new THREE.PlaneGeometry(250, 19.2, 1, 1);
    bankGeo.rotateX(-Math.PI / 2);
    bankGeo.rotateY(-Math.PI / 4);
    const bankMat = new THREE.MeshStandardMaterial({ color: '#273a32', roughness: 0.92, metalness: 0.05 });
    const bankMesh = new THREE.Mesh(bankGeo, bankMat);
    bankMesh.position.y = 0.015;
    bankMesh.receiveShadow = true;
    this.scene.add(bankMesh);

    this.riverTex = makeWaterTexture();
    this.riverTex.anisotropy = maxAniso;
    const riverGeo = new THREE.PlaneGeometry(250, 14.2, 1, 1);
    riverGeo.rotateX(-Math.PI / 2);
    riverGeo.rotateY(-Math.PI / 4);
    const riverMat = new THREE.MeshStandardMaterial({
      map: this.riverTex,
      color: '#0ea5e9',
      emissive: '#075985',
      emissiveIntensity: 0.48,
      roughness: 0.14,
      metalness: 0.72,
      transparent: true,
      opacity: 0.92,
    });
    const riverMesh = new THREE.Mesh(riverGeo, riverMat);
    riverMesh.position.y = 0.035;
    riverMesh.receiveShadow = true;
    this.scene.add(riverMesh);

    this.riverFoamTex = makeWaterFoamTexture();
    this.riverFoamTex.anisotropy = maxAniso;
    const foamGeo = new THREE.PlaneGeometry(250, 13.4, 1, 1);
    foamGeo.rotateX(-Math.PI / 2);
    foamGeo.rotateY(-Math.PI / 4);
    const foamMesh = new THREE.Mesh(
      foamGeo,
      new THREE.MeshBasicMaterial({
        map: this.riverFoamTex,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      }),
    );
    foamMesh.position.y = 0.045;
    this.scene.add(foamMesh);

    // Non-Overlapping Cobblestone Roads (exact stops at Base Terraces, Plazas & Mid Bridge)
    const roadTex = makeStoneRoadTexture();
    roadTex.anisotropy = maxAniso;
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex,
      roughness: 0.76,
      metalness: 0.16,
    });

    const addCleanRoad = (ax: number, az: number, bx: number, bz: number, width: number) => {
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1) return;
      const geo = new THREE.BoxGeometry(width, 0.14, len);
      const mesh = new THREE.Mesh(geo, roadMat);
      mesh.position.set((ax + bx) / 2, 0.07, (az + bz) / 2);
      mesh.rotation.y = Math.atan2(bx - ax, bz - az);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    };

    // Mid Lane segments
    addCleanRoad(-50, 50, -7, 7, 9.6);
    addCleanRoad(7, -7, 50, -50, 9.6);

    // Top Lane segments
    addCleanRoad(-72, 46, -72, -58, 9.0);
    addCleanRoad(-58, -72, 46, -72, 9.0);

    // Bot Lane segments
    addCleanRoad(-46, 72, 58, 72, 9.0);
    addCleanRoad(72, 58, 72, -46, 9.0);

    // Ornate Two-Tiered Corner Battle Plazas (Top-Left & Bot-Right river crossings)
    const buildCornerPlaza = (cx: number, cz: number, glowColor: string) => {
      const tier1 = new THREE.Mesh(new THREE.CylinderGeometry(14.5, 15.6, 0.24, 8), darkSlateMat);
      tier1.position.set(cx, 0.12, cz);
      tier1.receiveShadow = true;

      const tier2 = new THREE.Mesh(new THREE.CylinderGeometry(12.2, 12.8, 0.16, 8), stoneMat);
      tier2.position.set(cx, 0.28, cz);
      tier2.receiveShadow = true;

      const goldRing = new THREE.Mesh(
        new THREE.RingGeometry(8.2, 8.7, 32).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#c89b3c', transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
      );
      goldRing.position.set(cx, 0.37, cz);

      const centerRune = new THREE.Mesh(
        new THREE.RingGeometry(3.2, 3.6, 24).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0.65, side: THREE.DoubleSide }),
      );
      centerRune.position.set(cx, 0.37, cz);
      this.animatedRunes.push(goldRing, centerRune);
      this.scene.add(tier1, tier2, goldRing, centerRune);

      // 4 perimeter corner rune pylons
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const px = cx + Math.cos(a) * 11.4;
        const pz = cz + Math.sin(a) * 11.4;
        const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 2.2, 6), stoneMat);
        pylon.position.set(px, 1.3, pz);
        const cap = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.32, 0),
          new THREE.MeshStandardMaterial({ color: glowColor, emissive: glowColor, emissiveIntensity: 1.35 }),
        );
        cap.position.set(px, 2.65, pz);
        this.animatedCrystals.push({ mesh: cap, baseY: 2.65, speed: 1.8 });
        this.scene.add(pylon, cap);
      }
    };
    buildCornerPlaza(-69, -69, '#38bdf8');
    buildCornerPlaza(69, 69, '#f59e0b');

    // Mid Grand Bridge spanning (-7, 7) to (7, -7) with stone parapets & lanterns
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(0, 0, 0);
    bridgeGroup.rotation.y = Math.PI / 4;

    const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.34, 21.2), stoneMat);
    bridgeDeck.position.y = 0.17;
    bridgeDeck.receiveShadow = true;
    bridgeGroup.add(bridgeDeck);

    const bridgeInlay = new THREE.Mesh(
      new THREE.RingGeometry(2.8, 3.25, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#c89b3c', transparent: true, opacity: 0.78, side: THREE.DoubleSide }),
    );
    bridgeInlay.position.y = 0.36;
    bridgeGroup.add(bridgeInlay);

    for (const sx of [-5.1, 5.1]) {
      const parapet = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 20.8), darkSlateMat);
      parapet.position.set(sx, 0.5, 0);
      parapet.receiveShadow = true;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 20.9), goldMat);
      trim.position.set(sx, 0.8, 0);
      bridgeGroup.add(parapet, trim);

      for (const sz of [-7.8, 7.8]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 1.9, 6), stoneMat);
        post.position.set(sx, 1.45, sz);
        const flame = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.28, 0),
          new THREE.MeshStandardMaterial({ color: '#fde047', emissive: '#f59e0b', emissiveIntensity: 1.5 }),
        );
        flame.position.set(sx, 2.65, sz);
        bridgeGroup.add(post, flame);
      }
    }
    this.scene.add(bridgeGroup);

    // 4 Golem Jungle Camp Sanctuaries (with camp-colored runic circles & stone altars)
    const plateauTopMat = new THREE.MeshStandardMaterial({ map: grassTex, color: '#9ee8c4', roughness: 0.88 });
    const junglePads = [
      { x: -12, z: 44, r: 9.5, glow: '#fb923c' },
      { x: -44, z: -12, r: 9.5, glow: '#38bdf8' },
      { x: 12, z: -44, r: 9.5, glow: '#fb923c' },
      { x: 44, z: 12, r: 9.5, glow: '#38bdf8' },
    ];
    for (const p of junglePads) {
      const cliff = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 0.92, p.r * 1.02, 0.44, 8), darkSlateMat);
      cliff.position.set(p.x, 0.22, p.z);
      cliff.receiveShadow = true;

      const top = new THREE.Mesh(new THREE.CylinderGeometry(p.r * 0.88, p.r * 0.9, 0.08, 8), plateauTopMat);
      top.position.set(p.x, 0.48, p.z);
      top.receiveShadow = true;

      const campRune = new THREE.Mesh(
        new THREE.RingGeometry(3.4, 3.85, 24).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: p.glow, transparent: true, opacity: 0.65, side: THREE.DoubleSide }),
      );
      campRune.position.set(p.x, 0.54, p.z);
      this.scene.add(cliff, top, campRune);
    }

    // Volcanic Dragon Sanctuary (28, 28) & Ancient Rift Guardian Pit (-28, -28)
    const buildBossPit = (cx: number, cz: number, glowColor: string, outwardSign: number) => {
      const dais = new THREE.Mesh(new THREE.CylinderGeometry(8.6, 9.6, 0.24, 10), darkSlateMat);
      dais.position.set(cx, 0.12, cz);
      dais.receiveShadow = true;

      const innerFloor = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.6, 0.12, 10), stoneMat);
      innerFloor.position.set(cx, 0.24, cz);
      innerFloor.receiveShadow = true;

      const outerRune = new THREE.Mesh(
        new THREE.RingGeometry(5.6, 6.1, 32).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
      );
      outerRune.position.set(cx, 0.32, cz);

      const innerRune = new THREE.Mesh(
        new THREE.RingGeometry(2.8, 3.1, 24).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#c89b3c', transparent: true, opacity: 0.6, side: THREE.DoubleSide }),
      );
      innerRune.position.set(cx, 0.32, cz);
      this.animatedRunes.push(outerRune, innerRune);
      this.scene.add(dais, innerFloor, outerRune, innerRune);

      // 4 Curved Rune Pillars framing the sanctuary away from river flow
      const baseAngle = outwardSign > 0 ? Math.PI / 4 : -Math.PI * 0.75;
      for (let i = -2; i <= 2; i++) {
        if (i === 0) continue;
        const a = baseAngle + i * 0.38;
        const px = cx + Math.cos(a) * 8.2;
        const pz = cz + Math.sin(a) * 8.2;
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 2.8, 6), darkSlateMat);
        pillar.position.set(px, 1.4, pz);
        pillar.castShadow = !this.isSoftwareGl;
        const gem = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.38, 0),
          new THREE.MeshStandardMaterial({ color: glowColor, emissive: glowColor, emissiveIntensity: 1.45 }),
        );
        gem.position.set(px, 3.1, pz);
        this.animatedCrystals.push({ mesh: gem, baseY: 3.1, speed: 2.0 });
        this.scene.add(pillar, gem);
      }
    };
    buildBossPit(28, 28, '#f97316', 1);
    buildBossPit(-28, -28, '#10b981', -1);

    // Stepped Base Citadels & Glowing Healing Fountains
    const buildBase = (team: Team) => {
      const pos = FOUNTAINS[team];
      const nex = NEXUS_POS[team];
      const glowColor = team === 'blue' ? '#38bdf8' : '#f43f5e';
      const baseColor = team === 'blue' ? '#1e3a8a' : '#7f1d1d';

      const terraceOuter = new THREE.Mesh(new THREE.CylinderGeometry(24.6, 26.8, 0.28, 12), darkSlateMat);
      terraceOuter.position.set(nex.x, 0.14, nex.z);
      terraceOuter.receiveShadow = true;

      const terraceInner = new THREE.Mesh(new THREE.CylinderGeometry(20.5, 22.0, 0.16, 12), stoneMat);
      terraceInner.position.set(nex.x, 0.3, nex.z);
      terraceInner.receiveShadow = true;

      const citadelRim = new THREE.Mesh(
        new THREE.RingGeometry(19.6, 20.3, 36).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#c89b3c', transparent: true, opacity: 0.65, side: THREE.DoubleSide }),
      );
      citadelRim.position.set(nex.x, 0.39, nex.z);

      const nexusRune = new THREE.Mesh(
        new THREE.RingGeometry(5.2, 5.9, 32).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: glowColor, transparent: true, opacity: 0.6, side: THREE.DoubleSide }),
      );
      nexusRune.position.set(nex.x, 0.4, nex.z);

      const fountainRing = new THREE.Mesh(
        new THREE.RingGeometry(4.8, 6.4, 32).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: glowColor, side: THREE.DoubleSide }),
      );
      fountainRing.position.set(pos.x, 0.41, pos.z);

      const fountainCore = new THREE.Mesh(
        new THREE.CylinderGeometry(4.0, 4.6, 0.36, 24),
        new THREE.MeshStandardMaterial({
          color: baseColor,
          emissive: glowColor,
          emissiveIntensity: 0.68,
          roughness: 0.18,
          metalness: 0.65,
        }),
      );
      fountainCore.position.set(pos.x, 0.25, pos.z);
      this.scene.add(terraceOuter, terraceInner, citadelRim, nexusRune, fountainRing, fountainCore);

      const dir = team === 'blue' ? 1 : -1;
      for (const offset of [
        { dx: 18 * dir, dz: -6 * dir },
        { dx: 6 * dir, dz: -18 * dir },
        { dx: -11 * dir, dz: 11 * dir },
      ]) {
        const px = nex.x + offset.dx;
        const pz = nex.z + offset.dz;
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.64, 3.2, 6), darkSlateMat);
        pillar.position.set(px, 1.6, pz);
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.36, 0.5, 8), goldMat);
        bowl.position.set(px, 3.35, pz);
        const orb = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.45, 0),
          new THREE.MeshStandardMaterial({ color: glowColor, emissive: glowColor, emissiveIntensity: 1.55 }),
        );
        orb.position.set(px, 4.1, pz);
        this.animatedCrystals.push({ mesh: orb, baseY: 4.1, speed: 1.5 });
        this.scene.add(pillar, bowl, orb);
      }
    };
    buildBase('blue');
    buildBase('red');

    // Helper: ensure perimeter props NEVER overlap bases, spawns, or corner plazas
    const isClearOfSpawnAndPlazas = (x: number, z: number, minClearance: number) => {
      const protectedZones = [
        FOUNTAINS.blue,
        FOUNTAINS.red,
        NEXUS_POS.blue,
        NEXUS_POS.red,
        { x: -69, z: -69 },
        { x: 69, z: 69 },
      ];
      return protectedZones.every((pz) => Math.hypot(x - pz.x, z - pz.z) >= minClearance);
    };

    // Outer Mountain Valley Cliff Monoliths (Square Perimeter strictly OUTSIDE ±106 so spawns stay 100% clear)
    const cliffSpots: { x: number; z: number; sx: number; sy: number; sz: number; ry: number }[] = [];
    const cliffSides = 18;
    const addCliff = (x: number, z: number, idx: number) => {
      if (!isClearOfSpawnAndPlazas(x, z, 28)) return;
      cliffSpots.push({
        x,
        z,
        sx: 5.2 + (idx % 4) * 1.4,
        sy: 8.5 + (idx % 5) * 2.4,
        sz: 5.2 + ((idx + 2) % 4) * 1.3,
        ry: idx * 0.7,
      });
    };
    for (let i = 0; i <= cliffSides; i++) {
      const t = -112 + (i / cliffSides) * 224;
      const jitter = (i % 3) * 3.5;
      addCliff(t, -112 - jitter, i);
      addCliff(t, 112 + jitter, i + 20);
      addCliff(-112 - jitter, t, i + 40);
      addCliff(112 + jitter, t, i + 60);
    }
    const cliffGeo = new THREE.DodecahedronGeometry(1.0, 0);
    cliffGeo.translate(0, 0.55, 0);
    const cliffInstMat = new THREE.MeshStandardMaterial({ color: '#1e2736', roughness: 0.9, metalness: 0.1 });
    const cliffs = new THREE.InstancedMesh(cliffGeo, cliffInstMat, cliffSpots.length);
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    cliffSpots.forEach((c, idx) => {
      dummy.position.set(c.x, 0, c.z);
      dummy.scale.set(c.sx, c.sy, c.sz);
      dummy.rotation.set(0, c.ry, 0);
      dummy.updateMatrix();
      cliffs.setMatrixAt(idx, dummy.matrix);
      tint.setHSL(0.58, 0.18, 0.14 + (idx % 4) * 0.03);
      cliffs.setColorAt(idx, tint);
    });
    cliffs.instanceMatrix.needsUpdate = true;
    if (cliffs.instanceColor) cliffs.instanceColor.needsUpdate = true;
    cliffs.computeBoundingSphere();
    this.scene.add(cliffs);

    // 3-Tier Stylized Pine & Emerald Trees (Square Perimeter outside ±99 + interior jungle groves)
    const treeSpots: { x: number; z: number; s: number }[] = [];
    const treeSides = 22;
    const addPerimeterTree = (x: number, z: number, idx: number) => {
      if (!isClearOfSpawnAndPlazas(x, z, 24)) return;
      treeSpots.push({ x, z, s: 1.15 + (idx % 4) * 0.22 });
    };
    for (let i = 0; i <= treeSides; i++) {
      const t = -102 + (i / treeSides) * 204;
      const offset = (i % 3) * 2.8;
      addPerimeterTree(t, -101 - offset, i);
      addPerimeterTree(t, 101 + offset, i + 25);
      addPerimeterTree(-101 - offset, t, i + 50);
      addPerimeterTree(101 + offset, t, i + 75);
    }
    const jungleGroves = [
      { x: -42, z: 14 }, { x: -48, z: 22 }, { x: -38, z: -22 }, { x: -46, z: -30 },
      { x: 14, z: 42 }, { x: 22, z: 48 }, { x: 42, z: -14 }, { x: 48, z: -22 },
      { x: -14, z: -42 }, { x: -22, z: -48 }, { x: 38, z: 22 }, { x: 46, z: 30 },
      { x: -56, z: -4 }, { x: -4, z: 56 }, { x: 56, z: 4 }, { x: 4, z: -56 },
    ];
    for (const c of jungleGroves) {
      treeSpots.push({ x: c.x, z: c.z, s: 1.08 });
      treeSpots.push({ x: c.x + 3.0, z: c.z - 2.3, s: 0.88 });
    }

    const trunkGeo = new THREE.CylinderGeometry(0.3, 0.56, 2.5, 6);
    trunkGeo.translate(0, 1.25, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#451a03', roughness: 0.92 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);

    const canopyLowGeo = new THREE.ConeGeometry(2.35, 3.4, 7);
    canopyLowGeo.translate(0, 3.1, 0);
    const canopyMidGeo = new THREE.ConeGeometry(1.75, 2.8, 7);
    canopyMidGeo.translate(0, 4.7, 0);
    const canopyTopGeo = new THREE.ConeGeometry(1.1, 2.3, 7);
    canopyTopGeo.translate(0, 6.1, 0);
    const canopyMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.78 });

    const canopiesLow = new THREE.InstancedMesh(canopyLowGeo, canopyMat, treeSpots.length);
    const canopiesMid = new THREE.InstancedMesh(canopyMidGeo, canopyMat, treeSpots.length);
    const canopiesTop = new THREE.InstancedMesh(canopyTopGeo, canopyMat, treeSpots.length);

    treeSpots.forEach((tp, idx) => {
      dummy.position.set(tp.x, 0, tp.z);
      dummy.scale.setScalar(tp.s);
      dummy.rotation.set(0, idx * 0.85, 0);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);
      canopiesLow.setMatrixAt(idx, dummy.matrix);
      canopiesMid.setMatrixAt(idx, dummy.matrix);
      canopiesTop.setMatrixAt(idx, dummy.matrix);
      tint.setHSL(0.37 + (idx % 6) * 0.015, 0.55, 0.22 + (idx % 3) * 0.05);
      canopiesLow.setColorAt(idx, tint);
      canopiesMid.setColorAt(idx, tint.clone().offsetHSL(0.01, 0.02, 0.05));
      canopiesTop.setColorAt(idx, tint.clone().offsetHSL(0.02, 0.03, 0.09));
    });
    trunks.instanceMatrix.needsUpdate = true;
    canopiesLow.instanceMatrix.needsUpdate = true;
    canopiesMid.instanceMatrix.needsUpdate = true;
    canopiesTop.instanceMatrix.needsUpdate = true;
    if (canopiesLow.instanceColor) canopiesLow.instanceColor.needsUpdate = true;
    if (canopiesMid.instanceColor) canopiesMid.instanceColor.needsUpdate = true;
    if (canopiesTop.instanceColor) canopiesTop.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    canopiesLow.computeBoundingSphere();
    canopiesMid.computeBoundingSphere();
    canopiesTop.computeBoundingSphere();
    this.scene.add(trunks, canopiesLow, canopiesMid, canopiesTop);

    // MOBA Brush Patches & Mossy River/Jungle Boulders (InstancedMesh)
    const brushPatches: { x: number; z: number; s: number }[] = [
      // Mid river side brushes
      { x: -12, z: 22, s: 1.1 }, { x: -13.5, z: 23.5, s: 0.9 },
      { x: 12, z: -22, s: 1.1 }, { x: 13.5, z: -23.5, s: 0.9 },
      // Top & Bot lane edge brushes
      { x: -64, z: -12, s: 1.15 }, { x: -64, z: -15, s: 0.95 },
      { x: -12, z: -64, s: 1.15 }, { x: -15, z: -64, s: 0.95 },
      { x: 64, z: 12, s: 1.15 }, { x: 64, z: 15, s: 0.95 },
      { x: 12, z: 64, s: 1.15 }, { x: 15, z: 64, s: 0.95 },
      // Jungle camp entrance bushes
      { x: -24, z: 38, s: 1.0 }, { x: 24, z: -38, s: 1.0 },
      { x: -38, z: -24, s: 1.0 }, { x: 38, z: 24, s: 1.0 },
    ];
    const brushGeo = new THREE.DodecahedronGeometry(1.1, 0);
    brushGeo.scale(1.2, 0.72, 1.2);
    brushGeo.translate(0, 0.42, 0);
    const brushMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 });
    const brushes = new THREE.InstancedMesh(brushGeo, brushMat, brushPatches.length);
    brushPatches.forEach((b, idx) => {
      dummy.position.set(b.x, 0, b.z);
      dummy.scale.setScalar(b.s);
      dummy.rotation.set(0, idx * 1.1, 0);
      dummy.updateMatrix();
      brushes.setMatrixAt(idx, dummy.matrix);
      tint.setHSL(0.35 + (idx % 3) * 0.02, 0.62, 0.25 + (idx % 2) * 0.05);
      brushes.setColorAt(idx, tint);
    });
    brushes.instanceMatrix.needsUpdate = true;
    if (brushes.instanceColor) brushes.instanceColor.needsUpdate = true;
    brushes.computeBoundingSphere();
    this.scene.add(brushes);

    // Riverbank Boulders & Glowing River Lotus Crystals (InstancedMesh)
    const rockCoords = [
      { x: -14, z: -3, s: 1.1 }, { x: 14, z: 3, s: 1.15 },
      { x: -42, z: -29, s: 1.2 }, { x: 42, z: 29, s: 1.2 },
      { x: -53, z: -40, s: 1.0 }, { x: 53, z: 40, s: 1.0 },
      { x: -16, z: 37, s: 0.9 }, { x: 16, z: -37, s: 0.9 },
      { x: -37, z: -16, s: 0.9 }, { x: 37, z: 16, s: 0.9 },
    ];
    const rockGeo = new THREE.DodecahedronGeometry(0.95, 0);
    rockGeo.translate(0, 0.45, 0);
    const rocks = new THREE.InstancedMesh(rockGeo, darkSlateMat, rockCoords.length);
    const crystalGeo = new THREE.OctahedronGeometry(0.38, 0);
    crystalGeo.scale(0.75, 1.55, 0.75);
    crystalGeo.translate(0, 0.95, 0);
    const crystalInstMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0ea5e9',
      emissiveIntensity: 1.35,
      roughness: 0.2,
    });
    const riverCrystals = new THREE.InstancedMesh(crystalGeo, crystalInstMat, rockCoords.length);

    rockCoords.forEach((rc, idx) => {
      dummy.position.set(rc.x, 0, rc.z);
      dummy.scale.set(rc.s * 1.25, rc.s * 0.85, rc.s);
      dummy.rotation.set(0, idx * 1.3, 0);
      dummy.updateMatrix();
      rocks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(rc.x + 0.6, 0.2, rc.z - 0.5);
      dummy.scale.setScalar(0.85 + (idx % 3) * 0.2);
      dummy.updateMatrix();
      riverCrystals.setMatrixAt(idx, dummy.matrix);
    });
    rocks.instanceMatrix.needsUpdate = true;
    riverCrystals.instanceMatrix.needsUpdate = true;
    rocks.computeBoundingSphere();
    riverCrystals.computeBoundingSphere();
    this.scene.add(rocks, riverCrystals);

    // Ornate Hextech Lane Lantern Posts along Top, Mid & Bot lanes (InstancedMesh)
    const lanternSpots: { x: number; z: number }[] = [
      { x: -77.5, z: 32 }, { x: -77.5, z: -38 },
      { x: -38, z: -77.5 }, { x: 32, z: -77.5 },
      { x: -32, z: 77.5 }, { x: 38, z: 77.5 },
      { x: 77.5, z: 38 }, { x: 77.5, z: -32 },
      { x: -34, z: 22 }, { x: -22, z: 34 },
      { x: 34, z: -22 }, { x: 22, z: -34 },
    ];
    const postGeo = new THREE.CylinderGeometry(0.2, 0.32, 2.6, 6);
    postGeo.translate(0, 1.3, 0);
    const postInst = new THREE.InstancedMesh(postGeo, darkSlateMat, lanternSpots.length);
    const lanternGemGeo = new THREE.OctahedronGeometry(0.32, 0);
    lanternGemGeo.translate(0, 2.95, 0);
    const lanternGemMat = new THREE.MeshStandardMaterial({
      color: '#fde047',
      emissive: '#f59e0b',
      emissiveIntensity: 1.6,
      roughness: 0.2,
    });
    const lanternGems = new THREE.InstancedMesh(lanternGemGeo, lanternGemMat, lanternSpots.length);
    lanternSpots.forEach((lp, idx) => {
      dummy.position.set(lp.x, 0, lp.z);
      dummy.scale.setScalar(1);
      dummy.rotation.set(0, idx * 0.6, 0);
      dummy.updateMatrix();
      postInst.setMatrixAt(idx, dummy.matrix);
      lanternGems.setMatrixAt(idx, dummy.matrix);
    });
    postInst.instanceMatrix.needsUpdate = true;
    lanternGems.instanceMatrix.needsUpdate = true;
    postInst.computeBoundingSphere();
    lanternGems.computeBoundingSphere();
    this.scene.add(postInst, lanternGems);

    // 3D Tall Grass Tufts around Jungle Groves & Riverbanks (InstancedMesh)
    const tuftSpots: { x: number; z: number; s: number }[] = [];
    for (const b of brushPatches) {
      tuftSpots.push({ x: b.x - 1.3, z: b.z + 1.1, s: 0.95 });
      tuftSpots.push({ x: b.x + 1.4, z: b.z - 0.9, s: 0.85 });
    }
    for (const rc of rockCoords) {
      tuftSpots.push({ x: rc.x - 1.1, z: rc.z + 0.9, s: 0.9 });
    }
    const tuftGeo = new THREE.ConeGeometry(0.32, 1.05, 5);
    tuftGeo.translate(0, 0.52, 0);
    const tuftMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88 });
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftSpots.length);
    tuftSpots.forEach((ts, idx) => {
      dummy.position.set(ts.x, 0, ts.z);
      dummy.scale.set(ts.s, ts.s * (0.85 + (idx % 3) * 0.2), ts.s);
      dummy.rotation.set(0.08 * (idx % 2 === 0 ? 1 : -1), idx * 0.9, 0.06);
      dummy.updateMatrix();
      tufts.setMatrixAt(idx, dummy.matrix);
      tint.setHSL(0.34 + (idx % 3) * 0.02, 0.58, 0.26 + (idx % 3) * 0.05);
      tufts.setColorAt(idx, tint);
    });
    tufts.instanceMatrix.needsUpdate = true;
    if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
    tufts.computeBoundingSphere();
    this.scene.add(tufts);

    // Lightweight Arcane Dust Motes
    const dustCount = 120;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * 180;
      dustPos[i * 3 + 1] = 1.2 + Math.random() * 6;
      dustPos[i * 3 + 2] = (Math.random() - 0.5) * 180;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    this.dustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({ color: '#f6c453', size: 0.35, transparent: true, opacity: 0.38, depthWrite: false }),
    );
    this.scene.add(this.dustPoints);
  }

  private getProjectileMat(color: string): THREE.MeshStandardMaterial {
    let mat = this.projMats.get(color);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 1.5,
        roughness: 0.2,
      });
      this.projMats.set(color, mat);
    }
    return mat;
  }

  private bindEvents() {
    const dom = this.renderer.domElement;

    const refreshRect = () => {
      const rect = dom.getBoundingClientRect();
      this.containerRect.left = rect.left;
      this.containerRect.top = rect.top;
      this.containerRect.width = Math.max(1, rect.width);
      this.containerRect.height = Math.max(1, rect.height);
    };
    refreshRect();

    const getWorldPoint = (clientX: number, clientY: number): THREE.Vector3 | null => {
      _mouse.x = ((clientX - this.containerRect.left) / this.containerRect.width) * 2 - 1;
      _mouse.y = -((clientY - this.containerRect.top) / this.containerRect.height) * 2 + 1;
      _raycaster.setFromCamera(_mouse, this.camera);
      if (_raycaster.ray.intersectPlane(_groundPlane, _hitVec)) {
        return _hitVec;
      }
      return null;
    };

    const pickTargetId = (clientX: number, clientY: number): string | null => {
      _mouse.x = ((clientX - this.containerRect.left) / this.containerRect.width) * 2 - 1;
      _mouse.y = -((clientY - this.containerRect.top) / this.containerRect.height) * 2 + 1;
      _raycaster.setFromCamera(_mouse, this.camera);
      const hits = _raycaster.intersectObjects(this.clickableProxies, false);
      if (hits.length > 0) {
        return (hits[0].object.userData.entityId as string) ?? null;
      }
      return null;
    };

    const issueLocalMovePrediction = (wx: number, wz: number) => {
      const cx = THREE.MathUtils.clamp(wx, -MAP_HALF_SIZE + 4, MAP_HALF_SIZE - 4);
      const cz = THREE.MathUtils.clamp(wz, -MAP_HALF_SIZE + 4, MAP_HALF_SIZE - 4);
      this.predSelf.targetX = cx;
      this.predSelf.targetZ = cz;
      this.predSelf.moving = true;
      this.predSelf.rotY = Math.atan2(cx - this.predSelf.x, cz - this.predSelf.z);
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 1) {
        e.preventDefault();
        this.isMiddlePanning = true;
        this.lastPanPos = { x: e.clientX, y: e.clientY };
        return;
      }

      const isRight = e.button === 2;
      const isLeft = e.button === 0;
      if (!isRight && !isLeft) return;

      // Right Click -> Strictly Movement (click or hold-drag)
      if (isRight) {
        const pt = getWorldPoint(e.clientX, e.clientY);
        if (pt) {
          this.isDraggingMove = true;
          this.lastDragSend = performance.now();
          issueLocalMovePrediction(pt.x, pt.z);
          this.spawnClickMarker(pt.x, pt.z, '#22c55e');
          this.callbacks.onGroundCommand(pt.x, pt.z, true);
        }
        return;
      }

      // Left Click -> Strictly Attack (direct target hit or nearest enemy near cursor)
      if (isLeft) {
        this.isDraggingMove = false;
        this.predSelf.moving = false;
        const targetId = pickTargetId(e.clientX, e.clientY);
        if (targetId) {
          const pt = getWorldPoint(e.clientX, e.clientY);
          if (pt) this.spawnClickMarker(pt.x, pt.z, '#f43f5e');
          this.callbacks.onTargetCommand(targetId);
          soundEngine.play('click');
          return;
        }

        const pt = getWorldPoint(e.clientX, e.clientY);
        if (pt) {
          this.spawnClickMarker(pt.x, pt.z, '#f43f5e');
          this.callbacks.onAttackMoveCommand(pt.x, pt.z);
          soundEngine.play('click');
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 2 || e.buttons === 0) {
        this.isDraggingMove = false;
      }
      if (e.button === 1 || e.buttons === 0) {
        this.isMiddlePanning = false;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      this.mouseScreen.x = (e.clientX - this.containerRect.left) / this.containerRect.width;
      this.mouseScreen.y = (e.clientY - this.containerRect.top) / this.containerRect.height;

      if (this.isMiddlePanning && !this.cameraLocked) {
        const dx = e.clientX - this.lastPanPos.x;
        const dy = e.clientY - this.lastPanPos.y;
        this.lastPanPos = { x: e.clientX, y: e.clientY };
        this.desiredCamTarget.x -= dx * 0.08 * this.camZoom;
        this.desiredCamTarget.z -= dy * 0.08 * this.camZoom;
        return;
      }

      const pt = getWorldPoint(e.clientX, e.clientY);
      if (pt) {
        this.mouseWorld.x = pt.x;
        this.mouseWorld.z = pt.z;
        if (this.aimCursorRing.visible) {
          this.aimCursorRing.position.set(pt.x, 0.17, pt.z);
        }
        this.callbacks.onMouseWorldMove(pt.x, pt.z);

        const selfActor = this.champActors.get(this.selfId);
        if (selfActor && selfActor.data.championId === 'slime' && selfActor.data.slimeWTimer > 0) {
          const dx = pt.x - this.predSelf.x;
          const dz = pt.z - this.predSelf.z;
          if (Math.hypot(dx, dz) > 0.2) {
            this.predSelf.rotY = Math.atan2(dx, dz);
          }
        }

        if (this.isDraggingMove) {
          issueLocalMovePrediction(pt.x, pt.z);
          const now = performance.now();
          if (now - this.lastDragSend >= 50) {
            this.lastDragSend = now;
            this.callbacks.onGroundCommand(pt.x, pt.z, true);
          }
        }
      }

      const now = performance.now();
      if (now - this.lastHoverCheck >= 60) {
        this.lastHoverCheck = now;
        const hitId = pickTargetId(e.clientX, e.clientY);
        if (hitId !== this.hoveredEnemyId) {
          this.hoveredEnemyId = hitId;
          dom.style.cursor = hitId ? 'crosshair' : 'default';
        }
        if (hitId) {
          const champ = this.champActors.get(hitId);
          const minion = this.minionActors.get(hitId);
          const tower = this.towerMeshes.get(hitId);
          const monster = this.monsterMeshes.get(hitId);
          const pos =
            champ?.actor.root.position ??
            minion?.actor.root.position ??
            tower?.group.position ??
            monster?.group.position;
          if (pos) {
            this.hoverReticle.visible = true;
            this.hoverReticle.position.set(pos.x, 0.15, pos.z);
            this.hoverReticle.scale.setScalar(tower ? 2.2 : monster ? 1.5 : minion ? 0.85 : 1.15);
          } else {
            this.hoverReticle.visible = false;
          }
        } else {
          this.hoverReticle.visible = false;
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      this.targetZoom = THREE.MathUtils.clamp(this.targetZoom + e.deltaY * 0.00055, 0.68, 1.48);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      this.keysDown.add(e.code);
      if (e.code === 'Space') {
        const self = this.champActors.get(this.selfId);
        if (self) {
          this.desiredCamTarget.set(this.predSelf.x, 0, this.predSelf.z);
        }
      } else if (e.code === 'KeyA' && !e.repeat) {
        this.spawnClickMarker(this.mouseWorld.x, this.mouseWorld.z, '#f43f5e');
        this.callbacks.onAttackMoveCommand(this.mouseWorld.x, this.mouseWorld.z);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      this.keysDown.delete(e.code);
    };

    const onResize = () => {
      if (this.disposed) return;
      const w = this.container.clientWidth;
      const h = Math.max(1, this.container.clientHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      refreshRect();
    };

    dom.addEventListener('contextmenu', onContextMenu);
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', onResize);

    this.cleanupListeners = () => {
      dom.removeEventListener('contextmenu', onContextMenu);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
    };
  }

  private cleanupListeners: () => void = () => {};

  public centerCameraOn(x: number, z: number) {
    this.desiredCamTarget.set(x, 0, z);
  }

  public setMinimapMoveTarget(x: number, z: number) {
    const cx = THREE.MathUtils.clamp(x, -MAP_HALF_SIZE + 4, MAP_HALF_SIZE - 4);
    const cz = THREE.MathUtils.clamp(z, -MAP_HALF_SIZE + 4, MAP_HALF_SIZE - 4);
    this.predSelf.targetX = cx;
    this.predSelf.targetZ = cz;
    this.predSelf.moving = true;
    this.predSelf.rotY = Math.atan2(cx - this.predSelf.x, cz - this.predSelf.z);
    this.spawnClickMarker(cx, cz, '#22c55e');
    soundEngine.play('click');
  }

  public applySnapshot(snap: GameSnapshot, selfId: string) {
    const nowMs = performance.now();
    const snapDt = Math.max(0.016, Math.min(0.15, (nowMs - this.lastSnapshotTimeMs) / 1000));
    this.lastSnapshotTimeMs = nowMs;

    this.latestSnapshot = snap;
    this.selfId = selfId;

    const selfChamp = snap.champions.find((c) => c.id === selfId);
    const selfTeam: Team = selfChamp?.team ?? 'blue';
    this.clickableProxies = [];

    const activeSelfLeap = Boolean(this.champActors.get(selfId)?.leap);
    if (selfChamp) {
      if (!this.predSelf.initialized) {
        this.predSelf.initialized = true;
        this.predSelf.x = selfChamp.x;
        this.predSelf.z = selfChamp.z;
        this.predSelf.rotY = selfChamp.rotY;
        this.camTarget.set(selfChamp.x, 0, selfChamp.z);
        this.desiredCamTarget.set(selfChamp.x, 0, selfChamp.z);
      } else if (activeSelfLeap && selfChamp.alive) {
        this.predSelf.moving = false;
      } else if (
        !selfChamp.alive ||
        selfChamp.stunTimer > 0 ||
        Math.hypot(this.predSelf.x - selfChamp.x, this.predSelf.z - selfChamp.z) > 9.0
      ) {
        // Hard snap only on death, respawn, stun lock, flash, or recall
        this.predSelf.x = selfChamp.x;
        this.predSelf.z = selfChamp.z;
        this.predSelf.moving = false;
      }
    }

    for (const c of snap.champions) {
      let entry = this.champActors.get(c.id);
      if (!entry) {
        const actor = createChampionModel(c.championId, c.team, c.id === selfId);
        const proxy = new THREE.Mesh(this.sharedGeos.champProxy, this.invisibleMat);
        proxy.position.y = 1.45;
        proxy.userData.entityId = c.id;
        actor.root.add(proxy);
        actor.root.position.set(c.x, 0, c.z);
        actor.root.rotation.y = c.rotY;
        this.scene.add(actor.root);

        const bar = this.createChampBar(c, c.id === selfId);
        entry = {
          actor,
          data: c,
          bar,
          proxy,
          specialAnim: 'none',
          specialTimer: 0,
          specialMax: 0.4,
        };
        this.champActors.set(c.id, entry);
      } else {
        entry.data = c;
      }

      entry.actor.root.visible = c.alive;
      if (c.alive && (c.team !== selfTeam || (selfChamp?.wizardQReady && c.id !== selfId))) {
        this.clickableProxies.push(entry.proxy);
      }
      if (entry.actor.auraMesh) {
        entry.actor.auraMesh.visible = c.alive && c.wolfWAuraTimer > 0;
      }
      if (entry.actor.shieldDome) {
        entry.actor.shieldDome.visible = c.alive && (c.shield > 0 || c.titanBlockCharges > 0 || c.superShieldTimer > 0);
      }
      if (entry.actor.dragonShieldDome) {
        const showDragonShield = c.alive && c.dragonBuff !== null;
        entry.actor.dragonShieldDome.visible = showDragonShield;
        if (showDragonShield) {
          const col = c.dragonBuff === 'fire' ? '#ef4444' : c.dragonBuff === 'ice' ? '#38bdf8' : '#a855f7';
          (entry.actor.dragonShieldDome.material as THREE.MeshBasicMaterial).color.set(col);
        }
      }
      if (entry.actor.recallGroup) {
        entry.actor.recallGroup.visible = c.alive && c.recalling;
      }
      if (entry.actor.rageAura) {
        entry.actor.rageAura.visible =
          c.alive &&
          (c.rageTimer > 0 || c.blooderETimer > 0 || c.blooderWTimer > 0 || c.superMightTimer > 0 || c.superTerrorTimer > 0);
      }
      if (entry.actor.blooderHandMat && entry.actor.blooderHands) {
        const qReady = c.alive && c.blooderQReady;
        if (qReady) {
          entry.actor.blooderHandMat.color.set('#ef4444');
          entry.actor.blooderHandMat.emissive.set('#dc2626');
          entry.actor.blooderHandMat.emissiveIntensity = 2.4;
          entry.actor.blooderHands[0].scale.setScalar(1.65);
          entry.actor.blooderHands[1].scale.setScalar(1.65);
        } else {
          entry.actor.blooderHandMat.color.set('#fb7185');
          entry.actor.blooderHandMat.emissive.set('#fb7185');
          entry.actor.blooderHandMat.emissiveIntensity = 0.58;
          entry.actor.blooderHands[0].scale.setScalar(1.0);
          entry.actor.blooderHands[1].scale.setScalar(1.0);
        }
      }
      if (entry.actor.executeRing) {
        const execReady = Boolean(
          c.alive &&
            selfChamp &&
            selfChamp.alive &&
            selfChamp.superId === 'execute' &&
            selfChamp.superCooldown <= 0 &&
            c.team !== selfTeam &&
            c.hp <= c.maxHp * 0.4,
        );
        entry.actor.executeRing.visible = execReady;
        if (entry.bar.hpWrap && entry.bar.lastExecReady !== execReady) {
          entry.bar.lastExecReady = execReady;
          entry.bar.hpWrap.style.border = execReady
            ? '1px solid #ef4444'
            : '1px solid rgba(200,155,60,0.55)';
          entry.bar.hpWrap.style.boxShadow = execReady
            ? '0 0 10px rgba(239, 68, 68, 0.95)'
            : 'none';
        }
      }
    }

    const seenMinions = new Set<string>();
    for (const m of snap.minions) {
      seenMinions.add(m.id);
      let entry = this.minionActors.get(m.id);
      if (!entry) {
        const actor = createMinionModel(m.team, m.kind);
        const proxy = new THREE.Mesh(this.sharedGeos.minionProxy, this.invisibleMat);
        if (m.kind === 'mega') proxy.scale.setScalar(1.55);
        proxy.position.y = m.kind === 'mega' ? 1.2 : 0.8;
        proxy.userData.entityId = m.id;
        actor.root.add(proxy);
        actor.root.position.set(m.x, 0, m.z);
        this.scene.add(actor.root);

        const bar = this.createSimpleBar(
          m.kind === 'mega' ? '#fbbf24' : m.team === 'blue' ? '#38bdf8' : '#f43f5e',
          m.kind === 'mega' ? 56 : 36,
        );
        entry = { actor, data: m, bar, proxy, estVx: 0, estVz: 0, moveSpeedVisual: 0 };
        this.minionActors.set(m.id, entry);
      } else {
        entry.estVx = (m.x - entry.data.x) / snapDt;
        entry.estVz = (m.z - entry.data.z) / snapDt;
        entry.data = m;
      }
      if (m.team !== selfTeam) {
        this.clickableProxies.push(entry.proxy);
      }
    }
    for (const [id, entry] of this.minionActors.entries()) {
      if (!seenMinions.has(id)) {
        this.scene.remove(entry.actor.root);
        entry.bar.el.remove();
        this.minionActors.delete(id);
      }
    }

    for (const t of snap.towers) {
      let entry = this.towerMeshes.get(t.id);
      if (!entry) {
        const built = createTowerModel(t);
        const proxy = new THREE.Mesh(
          t.kind === 'nexus' ? this.sharedGeos.nexusProxy : this.sharedGeos.towerProxy,
          this.invisibleMat,
        );
        proxy.position.y = 3.4;
        proxy.userData.entityId = t.id;
        built.root.add(proxy);
        built.root.position.set(t.x, 0, t.z);
        this.scene.add(built.root);

        let rangeRing: THREE.Mesh | undefined;
        if (t.kind !== 'nexus' && t.team !== selfTeam) {
          rangeRing = new THREE.Mesh(
            new THREE.RingGeometry(14.3, 14.6, 48).rotateX(-Math.PI / 2),
            new THREE.MeshBasicMaterial({ color: '#f43f5e', transparent: true, opacity: 0.25, depthWrite: false }),
          );
          rangeRing.position.set(t.x, 0.14, t.z);
          rangeRing.visible = false;
          this.scene.add(rangeRing);
        }

        const bar = this.createSimpleBar(t.team === 'blue' ? '#38bdf8' : '#f43f5e', t.kind === 'nexus' ? 96 : 70);
        entry = { group: built.root, crystal: built.crystal, rangeRing, data: t, bar, proxy };
        this.towerMeshes.set(t.id, entry);
      } else {
        entry.data = t;
      }

      const explodingThisNexus = Boolean(
        this.nexusExplosion &&
          !this.nexusExplosion.detonated &&
          t.kind === 'nexus' &&
          Math.hypot(t.x - this.nexusExplosion.x, t.z - this.nexusExplosion.z) < 5,
      );
      entry.group.visible = t.alive || explodingThisNexus;
      if (entry.rangeRing && selfChamp) {
        const d = Math.hypot(selfChamp.x - t.x, selfChamp.z - t.z);
        entry.rangeRing.visible = t.alive && d < 21;
      }
      if (t.alive && t.team !== selfTeam) {
        this.clickableProxies.push(entry.proxy);
      }
    }

    const seenMonsters = new Set<string>();
    for (const mon of snap.monsters) {
      seenMonsters.add(mon.id);
      let entry = this.monsterMeshes.get(mon.id);
      if (!entry) {
        const group = createMonsterModel(mon);
        const isBig = mon.isDragon || mon.kind === 'dinosaur';
        const proxy = new THREE.Mesh(
          isBig ? this.sharedGeos.monsterBigProxy : this.sharedGeos.monsterProxy,
          this.invisibleMat,
        );
        proxy.position.y = 1.7;
        proxy.userData.entityId = mon.id;
        group.add(proxy);
        group.position.set(mon.x, 0, mon.z);
        this.scene.add(group);

        const bar = this.createSimpleBar(mon.isDragon ? '#fb923c' : '#a3e635', isBig ? 86 : 62);
        entry = { group, data: mon, bar, proxy, estVx: 0, estVz: 0 };
        this.monsterMeshes.set(mon.id, entry);
      } else {
        entry.estVx = (mon.x - entry.data.x) / snapDt;
        entry.estVz = (mon.z - entry.data.z) / snapDt;
        entry.data = mon;
      }
      entry.group.visible = mon.alive;
      if (mon.alive) {
        this.clickableProxies.push(entry.proxy);
      }
    }
    for (const [id, entry] of this.monsterMeshes.entries()) {
      if (!seenMonsters.has(id)) {
        this.scene.remove(entry.group);
        entry.bar.el.remove();
        this.monsterMeshes.delete(id);
      }
    }

    const seenProj = new Set<string>();
    for (const p of snap.projectiles) {
      seenProj.add(p.id);
      let entry = this.projMeshes.get(p.id);
      if (!entry) {
        const geo =
          p.kind === 'arrow'
            ? this.sharedGeos.arrow
            : p.kind === 'pierce_arrow'
              ? this.sharedGeos.pierceArrow
              : p.kind === 'tower_shot'
                ? this.sharedGeos.towerShot
                : this.sharedGeos.orb;
        const mat = this.getProjectileMat(p.color);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(p.x, 1.35, p.z);
        mesh.rotation.y = Math.atan2(p.tx - p.x, p.tz - p.z);
        this.scene.add(mesh);
        const dx = p.tx - p.x;
        const dz = p.tz - p.z;
        const d = Math.max(0.01, Math.hypot(dx, dz));
        const initSpeed = p.kind === 'tower_shot' ? 28 : 36;
        entry = { mesh, data: p, estVx: (dx / d) * initSpeed, estVz: (dz / d) * initSpeed };
        this.projMeshes.set(p.id, entry);
      } else {
        const vx = (p.x - entry.data.x) / snapDt;
        const vz = (p.z - entry.data.z) / snapDt;
        if (Math.hypot(vx, vz) > 1.0) {
          entry.estVx = THREE.MathUtils.lerp(entry.estVx, vx, 0.7);
          entry.estVz = THREE.MathUtils.lerp(entry.estVz, vz, 0.7);
        }
        entry.data = p;
      }
    }
    for (const [id, entry] of this.projMeshes.entries()) {
      if (!seenProj.has(id)) {
        this.scene.remove(entry.mesh);
        this.projMeshes.delete(id);
      }
    }

    for (const ev of snap.events) {
      if (this.processedEventIds.has(ev.id)) continue;
      this.processedEventIds.add(ev.id);
      if (this.processedEventIds.size > 400) {
        const first = this.processedEventIds.values().next().value;
        if (first) this.processedEventIds.delete(first);
      }
      this.handleGameEvent(ev);
    }
  }

  private handleGameEvent(ev: GameEvent) {
    if (ev.type === 'sfx' && ev.sfxKind) {
      if (!ev.targetPlayerId || ev.targetPlayerId === this.selfId) {
        soundEngine.play(ev.sfxKind);
      }
      return;
    }

    if (ev.type === 'damage' && ev.x !== undefined && ev.z !== undefined && ev.amount) {
      this.spawnFloatingNumber(
        ev.x,
        ev.z,
        ev.isHeal ? `+${ev.amount}` : `${ev.amount}${ev.isCrit ? '!' : ''}`,
        ev.isHeal ? '#4ade80' : ev.isCrit ? '#f6c453' : ev.color || '#f8fafc',
        ev.isCrit,
      );
      return;
    }

    if (ev.type === 'vfx' && ev.x !== undefined && ev.z !== undefined) {
      const col = ev.color || '#f6c453';
      const rad = ev.radius || 3;
      const actorEntry = ev.targetPlayerId ? this.champActors.get(ev.targetPlayerId) : undefined;

      if (ev.vfxKind === 'beam' && ev.tx !== undefined && ev.tz !== undefined) {
        this.spawnBeamVfx(ev.x, ev.z, ev.tx, ev.tz, col);
      } else if (ev.vfxKind === 'levelup') {
        this.spawnLevelUpVfx(ev.x, ev.z, col);
      } else if (ev.vfxKind === 'slash') {
        const ang = ev.angle ?? (ev.tx !== undefined && ev.tz !== undefined ? Math.atan2(ev.tx - ev.x, ev.tz - ev.z) : 0);
        this.spawnSlashArcVfx(ev.x, ev.z, ang, col, rad * 0.85, 0.24);
        if (ev.tx !== undefined && ev.tz !== undefined) {
          this.spawnRingVfx(ev.tx, ev.tz, col, 1.5, 0.24);
        }
      } else if (ev.vfxKind === 'axe_cleave') {
        if (actorEntry) {
          actorEntry.specialAnim = 'axe';
          actorEntry.specialTimer = 0.44;
          actorEntry.specialMax = 0.44;
        }
        const ang = ev.angle ?? (ev.tx !== undefined && ev.tz !== undefined ? Math.atan2(ev.tx - ev.x, ev.tz - ev.z) : 0);
        this.spawnAxeCleaveVfx(ev.x, ev.z, ev.tx ?? ev.x, ev.tz ?? ev.z, ang, col, rad);
      } else if (ev.vfxKind === 'potion' || ev.vfxKind === 'heal') {
        if (ev.vfxKind === 'potion' && actorEntry) {
          actorEntry.specialAnim = 'potion';
          actorEntry.specialTimer = 0.55;
          actorEntry.specialMax = 0.55;
        }
        this.spawnPotionHealVfx(ev.x, ev.z, col, rad);
      } else if (ev.vfxKind === 'vine') {
        this.spawnVineRootVfx(ev.x, ev.z, col, rad);
        if (ev.tx !== undefined && ev.tz !== undefined) {
          this.spawnDashTrailVfx(ev.tx, ev.tz, ev.x, ev.z, col);
        }
      } else if (ev.vfxKind === 'rage') {
        this.spawnBurstVfx(ev.x, ev.z, col, rad);
        this.spawnPotionHealVfx(ev.x, ev.z, '#ef4444', rad * 0.85);
      } else if (ev.vfxKind === 'leap' && ev.tx !== undefined && ev.tz !== undefined) {
        const style = ev.leapStyle ?? 'wolf_q';
        const cfg =
          style === 'wolf_r'
            ? { height: 4.3, duration: 0.36 }
            : style === 'frogy_r'
              ? { height: 6.8, duration: 0.5 }
              : style === 'slime_r'
                ? { height: 6.4, duration: 0.52 }
                : style === 'frogy_w'
                  ? { height: 4.8, duration: 0.42 }
                  : style === 'blooder_r'
                    ? { height: 1.5, duration: 0.26 }
                    : style === 'titan_e'
                      ? { height: 1.65, duration: 0.24 }
                      : { height: 2.3, duration: 0.28 };
        if (actorEntry) {
          actorEntry.leap = {
            startX: ev.x,
            startZ: ev.z,
            endX: ev.tx,
            endZ: ev.tz,
            height: cfg.height,
            elapsed: 0,
            duration: cfg.duration,
            style,
            impactColor: col,
            impactRadius: rad,
          };
          actorEntry.actor.root.position.set(ev.x, 0, ev.z);
        }
        if (ev.targetPlayerId === this.selfId) {
          this.predSelf.x = ev.x;
          this.predSelf.z = ev.z;
          this.predSelf.moving = false;
        }
        this.spawnRingVfx(ev.x, ev.z, col, 1.9, 0.28);
        if (style === 'blooder_r' || style === 'wolf_q' || style === 'wolf_r' || style === 'titan_e') {
          this.spawnDashTrailVfx(ev.x, ev.z, ev.tx, ev.tz, col);
        }
      } else if (ev.vfxKind === 'slime_jump') {
        if (actorEntry) {
          actorEntry.specialAnim = 'slime_jump';
          actorEntry.specialTimer = 0.55;
          actorEntry.specialMax = 0.55;
        }
      } else if (ev.vfxKind === 'sky_arrow') {
        this.spawnSkyArrowVfx(ev.x, ev.z, col);
      } else if (ev.vfxKind === 'flash' && ev.tx !== undefined && ev.tz !== undefined) {
        if (ev.targetPlayerId === this.selfId) {
          this.predSelf.x = ev.tx;
          this.predSelf.z = ev.tz;
          this.predSelf.moving = false;
        }
        this.spawnBurstVfx(ev.x, ev.z, col, rad * 0.65);
        this.spawnDashTrailVfx(ev.x, ev.z, ev.tx, ev.tz, col);
        this.spawnBurstVfx(ev.tx, ev.tz, col, rad);
      } else if (ev.vfxKind === 'execute' && ev.tx !== undefined && ev.tz !== undefined) {
        this.spawnBeamVfx(ev.x, ev.z, ev.tx, ev.tz, col);
        this.spawnSlashArcVfx(ev.tx, ev.tz, Math.atan2(ev.tx - ev.x, ev.tz - ev.z), col, rad * 0.8, 0.35);
        this.spawnBurstVfx(ev.tx, ev.tz, col, rad);
      } else if ((ev.vfxKind === 'dash' || ev.vfxKind === 'tongue') && ev.tx !== undefined && ev.tz !== undefined) {
        this.spawnDashTrailVfx(ev.x, ev.z, ev.tx, ev.tz, col);
        this.spawnRingVfx(ev.tx, ev.tz, col, rad, 0.36);
      } else if (ev.vfxKind === 'frost') {
        this.spawnRingVfx(ev.x, ev.z, '#7dd3fc', rad, 0.42);
      } else if (ev.vfxKind === 'burn') {
        this.spawnBurstVfx(ev.x, ev.z, '#f97316', rad * 0.75);
      } else if (ev.vfxKind === 'nexus_explosion') {
        this.startNexusExplosion(ev.x, ev.z, col);
      } else if (ev.vfxKind === 'meteor' || ev.vfxKind === 'burst') {
        this.spawnBurstVfx(ev.x, ev.z, col, rad);
      } else {
        this.spawnRingVfx(ev.x, ev.z, col, rad, 0.48);
      }
    }
  }

  private startNexusExplosion(x: number, z: number, color: string) {
    if (this.nexusExplosion) return;
    this.targetZoom = 0.88;

    const sphereGeo = new THREE.SphereGeometry(2.4, 22, 18);
    const sphereMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const chargeSphere = new THREE.Mesh(sphereGeo, sphereMat);
    chargeSphere.position.set(x, 4.0, z);
    chargeSphere.scale.setScalar(0.55);
    this.scene.add(chargeSphere);

    this.nexusExplosion = {
      x,
      z,
      color,
      age: 0,
      duration: 2.8,
      detonated: false,
      chargeSphere,
      shards: [],
    };
  }

  private detonateNexusExplosion() {
    const nex = this.nexusExplosion;
    if (!nex || nex.detonated) return;
    nex.detonated = true;

    this.scene.remove(nex.chargeSphere);
    nex.chargeSphere.geometry.dispose();
    (nex.chargeSphere.material as THREE.Material).dispose();

    for (const entry of this.towerMeshes.values()) {
      if (entry.data.kind === 'nexus' && Math.hypot(entry.data.x - nex.x, entry.data.z - nex.z) < 5) {
        entry.group.visible = false;
      }
    }

    // Multi-layered fireball, shockwaves, and light pillar
    this.spawnBurstVfx(nex.x, nex.z, '#ffffff', 10.5);
    this.spawnBurstVfx(nex.x, nex.z, nex.color, 13.5);
    this.spawnRingVfx(nex.x, nex.z, '#ffffff', 16, 0.75);
    this.spawnRingVfx(nex.x, nex.z, nex.color, 22, 1.05);
    this.spawnRingVfx(nex.x, nex.z, '#f6c453', 28, 1.35);
    this.spawnLevelUpVfx(nex.x, nex.z, nex.color);

    const shardGeo = new THREE.OctahedronGeometry(0.65, 0);
    const chunkGeo = new THREE.BoxGeometry(0.75, 0.55, 0.75);
    for (let i = 0; i < 28; i++) {
      const a = (i * Math.PI * 2) / 28 + (Math.random() - 0.5) * 0.25;
      const spd = 8 + Math.random() * 14;
      const isCoreShard = i % 3 !== 0;
      const mat = new THREE.MeshBasicMaterial({
        color: i % 4 === 0 ? '#f6c453' : isCoreShard ? nex.color : '#64748b',
        transparent: true,
        opacity: 0.96,
      });
      const mesh = new THREE.Mesh(isCoreShard ? shardGeo : chunkGeo, mat);
      mesh.position.set(nex.x + Math.cos(a) * 1.2, 3.4 + Math.random() * 1.8, nex.z + Math.sin(a) * 1.2);
      mesh.scale.setScalar(0.65 + Math.random() * 0.85);
      this.scene.add(mesh);
      nex.shards.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 9 + Math.random() * 13,
        vz: Math.sin(a) * spd,
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        rz: (Math.random() - 0.5) * 14,
      });
    }
  }

  private spawnClickMarker(x: number, z: number, color: string) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(this.sharedGeos.clickVfx, mat);
    mesh.position.set(x, 0.16, z);
    this.scene.add(mesh);
    this.vfxList.push({ mesh, age: 0, maxAge: 0.32, kind: 'click', startScale: 1.25, endScale: 0.2 });
  }

  private spawnRingVfx(x: number, z: number, color: string, radius: number, maxAge: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(this.sharedGeos.ringVfx, mat);
    mesh.position.set(x, 0.24, z);
    this.scene.add(mesh);
    this.vfxList.push({ mesh, age: 0, maxAge, kind: 'ring', startScale: 0.3, endScale: radius });
  }

  private spawnSlashArcVfx(x: number, z: number, angle: number, color: string, radius: number, maxAge: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(this.sharedGeos.slashArc, mat);
    mesh.position.set(x + Math.sin(angle) * 0.8, 1.35, z + Math.cos(angle) * 0.8);
    mesh.rotation.y = angle - 0.9;
    this.scene.add(mesh);
    this.vfxList.push({
      mesh,
      age: 0,
      maxAge,
      kind: 'slash',
      startScale: 0.65,
      endScale: radius,
      startRotY: angle - 0.95,
      endRotY: angle + 1.15,
    });
  }

  private spawnAxeCleaveVfx(x: number, z: number, tx: number, tz: number, angle: number, color: string, radius: number) {
    this.spawnSlashArcVfx(x, z, angle, color, radius * 1.1, 0.34);
    this.spawnBurstVfx(tx, tz, color, 2.2);

    const axeMat = new THREE.MeshBasicMaterial({ color: '#fb923c', transparent: true, opacity: 0.95, depthWrite: false });
    const axeMesh = new THREE.Mesh(this.sharedGeos.axeBlade, axeMat);
    axeMesh.position.set((x + tx) * 0.5, 1.45, (z + tz) * 0.5);
    this.scene.add(axeMesh);
    this.vfxList.push({
      mesh: axeMesh,
      age: 0,
      maxAge: 0.38,
      kind: 'spinning_axe',
      startScale: 1.1,
      endScale: 1.7,
      spinSpeed: 22,
    });
  }

  private spawnPotionHealVfx(x: number, z: number, color: string, radius: number) {
    this.spawnRingVfx(x, z, color, radius, 0.6);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.random() * 0.4;
      const offR = 0.7 + (i % 2) * 0.45;
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false });
      const group = new THREE.Group();
      const vMesh = new THREE.Mesh(this.sharedGeos.crossBarV, mat);
      const hMesh = new THREE.Mesh(this.sharedGeos.crossBarH, mat);
      group.add(vMesh, hMesh);
      group.position.set(x + Math.cos(a) * offR, 1.1 + i * 0.35, z + Math.sin(a) * offR);
      this.scene.add(group);
      this.vfxList.push({
        mesh: group,
        age: 0,
        maxAge: 0.85,
        kind: 'potion_cross',
        startScale: 0.85,
        endScale: 1.2,
        baseY: group.position.y,
        riseSpeed: 2.6 + i * 0.25,
        spinSpeed: 3.5,
      });
    }
  }

  private spawnVineRootVfx(x: number, z: number, color: string, radius: number) {
    this.spawnRingVfx(x, z, color, radius, 1.8);
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false });
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      const stalk = new THREE.Mesh(this.sharedGeos.vineStalk, mat);
      stalk.position.set(Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05);
      stalk.rotation.z = Math.cos(a) * 0.35;
      stalk.rotation.x = -Math.sin(a) * 0.35;
      group.add(stalk);
    }
    group.position.set(x, 0, z);
    this.scene.add(group);
    this.vfxList.push({
      mesh: group,
      age: 0,
      maxAge: 1.8,
      kind: 'vine_root',
      startScale: 0.2,
      endScale: 1.05,
      spinSpeed: 0.9,
    });
  }

  private spawnSkyArrowVfx(x: number, z: number, color: string) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false });
    const mesh = new THREE.Mesh(this.sharedGeos.skyArrow, mat);
    mesh.position.set(x, 18, z);
    this.scene.add(mesh);
    this.vfxList.push({
      mesh,
      age: 0,
      maxAge: 0.35,
      kind: 'sky_arrow',
      startScale: 1.15,
      endScale: 1.35,
      baseY: 18,
    });
  }

  private spawnDashTrailVfx(sx: number, sz: number, tx: number, tz: number, color: string) {
    const len = Math.max(0.6, Math.hypot(tx - sx, tz - sz));
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, depthWrite: false });
    const mesh = new THREE.Mesh(this.sharedGeos.dashTrail, mat);
    mesh.position.set((sx + tx) / 2, 0.1, (sz + tz) / 2);
    mesh.rotation.y = Math.atan2(tx - sx, tz - sz);
    mesh.scale.set(1, 1, len);
    this.scene.add(mesh);
    this.vfxList.push({ mesh, age: 0, maxAge: 0.32, kind: 'dash_trail', startScale: 1, endScale: 0.15 });
  }

  private spawnBurstVfx(x: number, z: number, color: string, radius: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, depthWrite: false });
    const mesh = new THREE.Mesh(this.sharedGeos.burstVfx, mat);
    mesh.position.set(x, 0.65, z);
    this.scene.add(mesh);
    this.vfxList.push({ mesh, age: 0, maxAge: 0.45, kind: 'burst', startScale: 0.4, endScale: radius });
    this.spawnRingVfx(x, z, color, radius * 1.15, 0.5);
  }

  private spawnLevelUpVfx(x: number, z: number, color: string) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.68, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(this.sharedGeos.levelUpVfx, mat);
    mesh.position.set(x, 4.75, z);
    this.scene.add(mesh);
    this.vfxList.push({ mesh, age: 0, maxAge: 0.95, kind: 'levelup', startScale: 0.8, endScale: 1.65 });
  }

  private spawnBeamVfx(sx: number, sz: number, tx: number, tz: number, color: string) {
    const len = Math.max(0.5, Math.hypot(tx - sx, tz - sz));
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, depthWrite: false });
    const mesh = new THREE.Mesh(this.sharedGeos.beamVfx, mat);
    mesh.position.set((sx + tx) / 2, 1.35, (sz + tz) / 2);
    mesh.rotation.y = Math.atan2(tx - sx, tz - sz);
    mesh.scale.set(1, 1, len);
    this.scene.add(mesh);
    this.vfxList.push({ mesh, age: 0, maxAge: 0.38, kind: 'beam', startScale: 1.0, endScale: 1.85 });
  }

  private spawnFloatingNumber(x: number, z: number, text: string, color: string, big = false) {
    let el = this.floatingPool.pop();
    if (!el) {
      el = document.createElement('div');
      el.style.position = 'absolute';
      el.style.left = '0';
      el.style.top = '0';
      el.style.pointerEvents = 'none';
      el.style.willChange = 'transform, opacity';
      el.style.fontFamily = 'var(--font-mono)';
      el.style.fontWeight = '700';
      el.style.textShadow = '0 2px 4px rgba(0,0,0,0.95)';
      el.style.whiteSpace = 'nowrap';
      this.overlayLayer.appendChild(el);
    }
    el.textContent = text;
    el.style.fontSize = big ? '18px' : '13px';
    el.style.color = color;
    el.style.opacity = '1';
    el.style.display = 'block';

    this.floatingTexts.push({
      el,
      worldPos: new THREE.Vector3(x + (Math.random() - 0.5) * 0.8, 2.9, z),
      age: 0,
      maxAge: 0.85,
    });
  }

  private createChampBar(c: ChampionState, isSelf: boolean): ProjectedBar {
    const el = document.createElement('div');
    el.style.position = 'absolute';
    el.style.left = '0';
    el.style.top = '0';
    el.style.pointerEvents = 'none';
    el.style.willChange = 'transform';
    el.style.width = '106px';

    const nameRow = document.createElement('div');
    nameRow.style.display = 'flex';
    nameRow.style.alignItems = 'center';
    nameRow.style.gap = '4px';
    nameRow.style.marginBottom = '3px';

    const lvlBadge = document.createElement('span');
    lvlBadge.textContent = `${c.level}`;
    lvlBadge.style.fontFamily = 'var(--font-mono)';
    lvlBadge.style.fontSize = '10px';
    lvlBadge.style.fontWeight = '700';
    lvlBadge.style.background = '#090e1a';
    lvlBadge.style.color = '#f6c453';
    lvlBadge.style.padding = '0 4px';
    lvlBadge.style.borderRadius = '3px';
    lvlBadge.style.border = '1px solid rgba(200, 155, 60, 0.75)';

    const nameLabel = document.createElement('span');
    nameLabel.textContent = c.name.replace(' (Bot)', '');
    nameLabel.style.fontSize = '11px';
    nameLabel.style.fontWeight = '600';
    nameLabel.style.color = '#f5eedc';
    nameLabel.style.textShadow = '0 1px 3px #000';
    nameLabel.style.overflow = 'hidden';
    nameLabel.style.textOverflow = 'ellipsis';
    nameLabel.style.whiteSpace = 'nowrap';
    nameLabel.style.maxWidth = '78px';

    nameRow.append(lvlBadge, nameLabel);

    const hpWrap = document.createElement('div');
    hpWrap.style.position = 'relative';
    hpWrap.style.height = '9px';
    hpWrap.style.background = 'rgba(9,14,26,0.92)';
    hpWrap.style.border = '1px solid rgba(200,155,60,0.55)';
    hpWrap.style.borderRadius = '2px';
    hpWrap.style.overflow = 'hidden';

    const hpTrail = document.createElement('div');
    hpTrail.style.position = 'absolute';
    hpTrail.style.top = '0';
    hpTrail.style.left = '0';
    hpTrail.style.height = '100%';
    hpTrail.style.width = '100%';
    hpTrail.style.background = 'rgba(255,255,255,0.75)';

    const hpFill = document.createElement('div');
    hpFill.style.position = 'relative';
    hpFill.style.height = '100%';
    hpFill.style.width = '100%';
    hpFill.style.background = isSelf
      ? 'linear-gradient(180deg, #4ade80, #16a34a)'
      : c.team === 'blue'
        ? 'linear-gradient(180deg, #38bdf8, #0284c7)'
        : 'linear-gradient(180deg, #fb7185, #dc2626)';

    const shieldFill = document.createElement('div');
    shieldFill.style.position = 'absolute';
    shieldFill.style.top = '0';
    shieldFill.style.right = '0';
    shieldFill.style.height = '100%';
    shieldFill.style.width = '0%';
    shieldFill.style.background = 'rgba(248, 250, 252, 0.85)';

    const ticks = document.createElement('div');
    ticks.style.position = 'absolute';
    ticks.style.inset = '0';
    ticks.style.backgroundImage = 'repeating-linear-gradient(to right, transparent, transparent 20px, rgba(0,0,0,0.4) 20px, rgba(0,0,0,0.4) 21px)';

    hpWrap.append(hpTrail, hpFill, shieldFill, ticks);

    el.append(nameRow, hpWrap);
    this.overlayLayer.appendChild(el);
    return {
      el,
      hpWrap,
      hpFill,
      hpTrail,
      shieldFill,
      lvlBadge,
      trailPct: 100,
      lastTrailPct: 100,
      lastHpPct: 100,
      lastManaPct: 100,
      lastShieldPct: 0,
      lastLevel: c.level,
      lastExecReady: false,
      visible: true,
    };
  }

  private createSimpleBar(color: string, widthPx: number): ProjectedBar {
    const el = document.createElement('div');
    el.style.position = 'absolute';
    el.style.left = '0';
    el.style.top = '0';
    el.style.pointerEvents = 'none';
    el.style.willChange = 'transform';
    el.style.width = `${widthPx}px`;
    el.style.height = '5px';
    el.style.background = 'rgba(9,14,26,0.9)';
    el.style.border = '1px solid rgba(200,155,60,0.4)';
    el.style.borderRadius = '2px';
    el.style.overflow = 'hidden';

    const hpTrail = document.createElement('div');
    const hpFill = document.createElement('div');
    hpFill.style.height = '100%';
    hpFill.style.width = '100%';
    hpFill.style.background = color;
    const shieldFill = document.createElement('div');
    el.appendChild(hpFill);
    this.overlayLayer.appendChild(el);
    return {
      el,
      hpFill,
      hpTrail,
      shieldFill,
      trailPct: 100,
      lastTrailPct: 100,
      lastHpPct: 100,
      lastManaPct: 100,
      lastShieldPct: 0,
      lastLevel: 1,
      visible: true,
    };
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      const nowMs = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      const elapsed = (nowMs - this.startTimeMs) / 1000;
      this.updateScene(dt, elapsed);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 4);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 25);
      }
    };
    this.frameId = window.setTimeout(poll, 4);
  }

  private updateScene(dt: number, elapsed: number) {
    if (this.riverTex) {
      this.riverTex.offset.x = (elapsed * 0.055) % 1;
    }
    if (this.riverFoamTex) {
      this.riverFoamTex.offset.x = (elapsed * 0.085) % 1;
      this.riverFoamTex.offset.y = Math.sin(elapsed * 0.7) * 0.06;
    }
    if (this.dustPoints) {
      this.dustPoints.rotation.y = elapsed * 0.015;
    }
    for (let i = 0; i < this.animatedRunes.length; i++) {
      this.animatedRunes[i].rotation.z += dt * (i % 2 === 0 ? 0.22 : -0.34);
    }
    for (let i = 0; i < this.animatedCrystals.length; i++) {
      const ac = this.animatedCrystals[i];
      ac.mesh.rotation.y += dt * ac.speed;
      ac.mesh.position.y = ac.baseY + Math.sin(elapsed * 2.2 + i) * 0.16;
    }

    this.camZoom = THREE.MathUtils.damp(this.camZoom, this.targetZoom, 14, dt);

    // Advance instant local prediction + 60fps chase extrapolation for own champion
    const selfEntry = this.champActors.get(this.selfId);
    let selfMovingLocally = false;
    if (selfEntry && selfEntry.data.alive && selfEntry.data.stunTimer <= 0) {
      if (selfEntry.data.championId === 'slime' && selfEntry.data.slimeWTimer > 0) {
        const dx = this.mouseWorld.x - this.predSelf.x;
        const dz = this.mouseWorld.z - this.predSelf.z;
        if (Math.hypot(dx, dz) > 0.2) {
          this.predSelf.rotY = Math.atan2(dx, dz);
        }
        const speed = selfEntry.data.moveSpeed;
        const step = speed * dt;
        this.predSelf.x = THREE.MathUtils.clamp(
          this.predSelf.x + Math.sin(this.predSelf.rotY) * step,
          -MAP_HALF_SIZE + 4,
          MAP_HALF_SIZE - 4,
        );
        this.predSelf.z = THREE.MathUtils.clamp(
          this.predSelf.z + Math.cos(this.predSelf.rotY) * step,
          -MAP_HALF_SIZE + 4,
          MAP_HALF_SIZE - 4,
        );
        selfMovingLocally = true;
        const err = Math.hypot(this.predSelf.x - selfEntry.data.x, this.predSelf.z - selfEntry.data.z);
        const corrLambda = err > 1.8 ? 8.5 : 2.5;
        this.predSelf.x = THREE.MathUtils.damp(this.predSelf.x, selfEntry.data.x, corrLambda, dt);
        this.predSelf.z = THREE.MathUtils.damp(this.predSelf.z, selfEntry.data.z, corrLambda, dt);
      } else if (this.predSelf.moving) {
        const dx = this.predSelf.targetX - this.predSelf.x;
        const dz = this.predSelf.targetZ - this.predSelf.z;
        const d = Math.hypot(dx, dz);
        if (d <= 0.35) {
          this.predSelf.moving = false;
        } else {
          const step = Math.min(d, selfEntry.data.moveSpeed * dt);
          this.predSelf.x += (dx / d) * step;
          this.predSelf.z += (dz / d) * step;
          selfMovingLocally = true;
        }
        const expectedX = selfEntry.data.x + selfEntry.data.vx * 0.045;
        const expectedZ = selfEntry.data.z + selfEntry.data.vz * 0.045;
        const err = Math.hypot(this.predSelf.x - expectedX, this.predSelf.z - expectedZ);
        const corrLambda = err > 1.8 ? 9.0 : 3.0;
        this.predSelf.x = THREE.MathUtils.damp(this.predSelf.x, expectedX, corrLambda, dt);
        this.predSelf.z = THREE.MathUtils.damp(this.predSelf.z, expectedZ, corrLambda, dt);
      } else {
        const targetX = selfEntry.data.x + selfEntry.data.vx * 0.032;
        const targetZ = selfEntry.data.z + selfEntry.data.vz * 0.032;
        this.predSelf.x = THREE.MathUtils.damp(this.predSelf.x, targetX, 24, dt);
        this.predSelf.z = THREE.MathUtils.damp(this.predSelf.z, targetZ, 24, dt);
      }
    }

    if (this.aimRangeRing.visible && selfEntry) {
      this.aimRangeRing.position.set(this.predSelf.x, 0.16, this.predSelf.z);
    }

    // Camera follow, free pan, or Nexus explosion cinematic focus
    if (this.nexusExplosion) {
      const nex = this.nexusExplosion;
      nex.age += dt;
      this.desiredCamTarget.set(nex.x, 0, nex.z);
      this.camTarget.x = THREE.MathUtils.damp(this.camTarget.x, nex.x, 9, dt);
      this.camTarget.z = THREE.MathUtils.damp(this.camTarget.z, nex.z, 9, dt);

      if (!nex.detonated) {
        const p = Math.min(1, nex.age / 0.55);
        const swell = THREE.MathUtils.lerp(0.65, 2.5, p * p);
        nex.chargeSphere.scale.setScalar(swell + Math.sin(elapsed * 42) * 0.12);
        (nex.chargeSphere.material as THREE.MeshBasicMaterial).opacity = 0.55 + p * 0.4;
        for (const entry of this.towerMeshes.values()) {
          if (entry.data.kind === 'nexus' && Math.hypot(entry.data.x - nex.x, entry.data.z - nex.z) < 5) {
            entry.crystal.rotation.y += dt * 18;
            entry.crystal.scale.setScalar(1 + p * 0.55);
            entry.group.position.set(
              nex.x + (Math.random() - 0.5) * 0.55 * p,
              0,
              nex.z + (Math.random() - 0.5) * 0.55 * p,
            );
          }
        }
        if (nex.age >= 0.55) {
          this.detonateNexusExplosion();
        }
      } else {
        const afterAge = nex.age - 0.55;
        const fade = Math.max(0, 1 - afterAge / Math.max(0.1, nex.duration - 0.55));
        for (const sh of nex.shards) {
          sh.vy -= 24 * dt;
          sh.mesh.position.x += sh.vx * dt;
          sh.mesh.position.y += sh.vy * dt;
          sh.mesh.position.z += sh.vz * dt;
          if (sh.mesh.position.y < 0.35) {
            sh.mesh.position.y = 0.35;
            sh.vy = Math.abs(sh.vy) * 0.42;
            sh.vx *= 0.78;
            sh.vz *= 0.78;
          }
          sh.mesh.rotation.x += sh.rx * dt;
          sh.mesh.rotation.y += sh.ry * dt;
          sh.mesh.rotation.z += sh.rz * dt;
          (sh.mesh.material as THREE.MeshBasicMaterial).opacity = fade;
        }
      }
    } else if (!this.cameraLocked) {
      const panSpeed = 52 * dt;
      if (this.keysDown.has('ArrowUp')) this.desiredCamTarget.z -= panSpeed;
      if (this.keysDown.has('ArrowDown')) this.desiredCamTarget.z += panSpeed;
      if (this.keysDown.has('ArrowLeft')) this.desiredCamTarget.x -= panSpeed;
      if (this.keysDown.has('ArrowRight')) this.desiredCamTarget.x += panSpeed;
      if (this.mouseScreen.x < 0.025) this.desiredCamTarget.x -= panSpeed * 0.85;
      else if (this.mouseScreen.x > 0.975) this.desiredCamTarget.x += panSpeed * 0.85;
      if (this.mouseScreen.y < 0.025) this.desiredCamTarget.z -= panSpeed * 0.85;
      else if (this.mouseScreen.y > 0.975) this.desiredCamTarget.z += panSpeed * 0.85;
      this.desiredCamTarget.x = THREE.MathUtils.clamp(this.desiredCamTarget.x, -MAP_HALF_SIZE, MAP_HALF_SIZE);
      this.desiredCamTarget.z = THREE.MathUtils.clamp(this.desiredCamTarget.z, -MAP_HALF_SIZE, MAP_HALF_SIZE);
      this.camTarget.x = THREE.MathUtils.damp(this.camTarget.x, this.desiredCamTarget.x, 22, dt);
      this.camTarget.z = THREE.MathUtils.damp(this.camTarget.z, this.desiredCamTarget.z, 22, dt);
    } else if (selfEntry) {
      this.desiredCamTarget.set(this.predSelf.x, 0, this.predSelf.z);
      this.camTarget.x = THREE.MathUtils.damp(this.camTarget.x, this.desiredCamTarget.x, 18, dt);
      this.camTarget.z = THREE.MathUtils.damp(this.camTarget.z, this.desiredCamTarget.z, 18, dt);
    }

    this.camTarget.x = THREE.MathUtils.clamp(this.camTarget.x, -MAP_HALF_SIZE, MAP_HALF_SIZE);
    this.camTarget.z = THREE.MathUtils.clamp(this.camTarget.z, -MAP_HALF_SIZE, MAP_HALF_SIZE);

    let shakeX = 0;
    let shakeY = 0;
    if (this.nexusExplosion && this.nexusExplosion.detonated) {
      const post = this.nexusExplosion.age - 0.55;
      if (post < 0.65) {
        const amp = (1 - post / 0.65) * 1.15;
        shakeX = (Math.random() - 0.5) * amp;
        shakeY = (Math.random() - 0.5) * amp;
      }
    }

    const camOffsetY = 28 * this.camZoom;
    const camOffsetZ = 22.5 * this.camZoom;
    this.camera.position.set(this.camTarget.x + shakeX, camOffsetY + shakeY, this.camTarget.z + camOffsetZ);
    this.camera.lookAt(this.camTarget.x, 0.6, this.camTarget.z);

    // Texel-snapped camera-locked directional shadow frustum (shimmer-free soft shadows)
    if (this.sunLight && !this.isSoftwareGl) {
      const texel = (54 * 2) / 2048;
      const sx = Math.round(this.camTarget.x / texel) * texel;
      const sz = Math.round(this.camTarget.z / texel) * texel;
      this.sunLight.target.position.set(sx, 0, sz);
      this.sunLight.position.set(sx - 42, 74, sz + 38);
    }

    // Update Hover Reticle
    let reticleShown = false;
    if (this.hoveredEnemyId) {
      const cEntry = this.champActors.get(this.hoveredEnemyId);
      const mEntry = this.minionActors.get(this.hoveredEnemyId);
      const monEntry = this.monsterMeshes.get(this.hoveredEnemyId);
      const tEntry = this.towerMeshes.get(this.hoveredEnemyId);
      const pos =
        cEntry?.actor.root.position ??
        mEntry?.actor.root.position ??
        monEntry?.group.position ??
        tEntry?.group.position;
      if (pos) {
        this.hoverReticle.position.set(pos.x, 0.14, pos.z);
        this.hoverReticle.scale.setScalar(tEntry ? 2.1 : monEntry ? 1.5 : 1.0);
        this.hoverReticle.visible = true;
        reticleShown = true;
      }
    }
    if (!reticleShown) this.hoverReticle.visible = false;

    const width = this.containerRect.width;
    const height = Math.max(1, this.containerRect.height);

    const projectBar = (bar: ProjectedBar, wx: number, wy: number, wz: number, visible: boolean) => {
      if (!visible) {
        if (bar.visible) {
          bar.el.style.display = 'none';
          bar.visible = false;
        }
        return;
      }
      _v3.set(wx, wy, wz).project(this.camera);
      if (_v3.z > 1 || _v3.x < -1.15 || _v3.x > 1.15 || _v3.y < -1.15 || _v3.y > 1.15) {
        if (bar.visible) {
          bar.el.style.display = 'none';
          bar.visible = false;
        }
        return;
      }
      if (!bar.visible) {
        bar.el.style.display = 'block';
        bar.visible = true;
      }
      const sx = Math.round(((_v3.x + 1) / 2) * width);
      const sy = Math.round((-(_v3.y - 1) / 2) * height);
      bar.el.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -100%)`;
    };

    for (const entry of this.champActors.values()) {
      const { actor, data, bar } = entry;
      const isSelf = data.id === this.selfId;

      if (entry.leap && data.alive) {
        entry.leap.elapsed += dt;
        const p = Math.min(1, entry.leap.elapsed / entry.leap.duration);
        const lx = THREE.MathUtils.lerp(entry.leap.startX, entry.leap.endX, p);
        const lz = THREE.MathUtils.lerp(entry.leap.startZ, entry.leap.endZ, p);
        actor.root.position.x = lx;
        actor.root.position.z = lz;
        if (isSelf) {
          this.predSelf.x = lx;
          this.predSelf.z = lz;
        }
        const leapAng = Math.atan2(entry.leap.endX - entry.leap.startX, entry.leap.endZ - entry.leap.startZ);
        if (Math.hypot(entry.leap.endX - entry.leap.startX, entry.leap.endZ - entry.leap.startZ) > 0.2) {
          actor.root.rotation.y = dampAngle(actor.root.rotation.y, leapAng, 32, dt);
        } else {
          actor.root.rotation.y = dampAngle(actor.root.rotation.y, data.rotY, 22, dt);
        }
      } else if (isSelf && this.predSelf.initialized) {
        actor.root.position.x = this.predSelf.x;
        actor.root.position.z = this.predSelf.z;
        const targetRot = selfMovingLocally ? this.predSelf.rotY : data.rotY;
        actor.root.rotation.y = dampAngle(actor.root.rotation.y, targetRot, 26, dt);
      } else {
        const leadX = data.x + data.vx * 0.025;
        const leadZ = data.z + data.vz * 0.025;
        actor.root.position.x = THREE.MathUtils.damp(actor.root.position.x, leadX, 22, dt);
        actor.root.position.z = THREE.MathUtils.damp(actor.root.position.z, leadZ, 22, dt);
        actor.root.rotation.y = dampAngle(actor.root.rotation.y, data.rotY, 22, dt);
      }

      if (entry.specialTimer > 0) {
        entry.specialTimer = Math.max(0, entry.specialTimer - dt);
        if (entry.specialTimer <= 0) entry.specialAnim = 'none';
      }

      const isMoving = !entry.leap && ((isSelf && selfMovingLocally) || Math.hypot(data.vx, data.vz) > 0.5);
      if (isMoving && data.alive && !data.recalling) {
        const stride = Math.sin(elapsed * 14);
        actor.body.position.y = Math.abs(stride) * 0.12;
        actor.leftLeg.rotation.x = stride * 0.68;
        actor.rightLeg.rotation.x = -stride * 0.68;
        if (data.attackAnimTimer <= 0 && data.castAnimTimer <= 0 && entry.specialTimer <= 0) {
          actor.offArm.rotation.x = stride * 0.42;
        }
        if (actor.tailMesh) actor.tailMesh.rotation.y = Math.sin(elapsed * 12) * 0.35;
        if (actor.capeMesh) actor.capeMesh.rotation.x = 0.28 + Math.abs(stride) * 0.16;
      } else if (!entry.leap) {
        actor.body.position.y = Math.sin(elapsed * 2.5) * 0.03;
        actor.leftLeg.rotation.x = THREE.MathUtils.damp(actor.leftLeg.rotation.x, 0, 14, dt);
        actor.rightLeg.rotation.x = THREE.MathUtils.damp(actor.rightLeg.rotation.x, 0, 14, dt);
        if (actor.tailMesh) actor.tailMesh.rotation.y = Math.sin(elapsed * 3.5) * 0.12;
        if (actor.capeMesh) actor.capeMesh.rotation.x = THREE.MathUtils.damp(actor.capeMesh.rotation.x, 0.22, 10, dt);
      }

      // Reset body lunge/twist defaults smoothly unless actively animated below
      let bodyZ = 0;
      let bodyRotY = 0;
      let bodyRotX = isMoving && data.championId !== 'slime' ? 0.09 : 0;
      let sx = actor.baseScale;
      let sy = actor.baseScale;
      let sz = actor.baseScale;

      if (data.championId === 'slime' && !entry.leap && data.slimeWTimer <= 0 && data.attackAnimTimer <= 0) {
        const squish = isMoving ? Math.sin(elapsed * 14) * 0.1 : Math.sin(elapsed * 3.2) * 0.04;
        sx = actor.baseScale * (1 + squish);
        sy = actor.baseScale * (1 - squish * 1.15);
        sz = actor.baseScale * (1 + squish);
      }

      if (entry.leap && data.alive) {
        const p = Math.min(1, entry.leap.elapsed / entry.leap.duration);
        const arc = Math.sin(p * Math.PI);
        const style = entry.leap.style;
        actor.body.position.y = arc * entry.leap.height;

        if (style === 'wolf_q' || style === 'wolf_r') {
          const mult = style === 'wolf_r' ? 1.2 : 0.85;
          bodyRotX = (0.45 - p * 0.72) * mult;
          actor.weaponArm.rotation.x = -2.15 + p * 1.4;
          actor.offArm.rotation.x = -2.15 + p * 1.4;
          actor.weaponArm.rotation.z = -0.35 * arc;
          actor.offArm.rotation.z = 0.35 * arc;
          actor.leftLeg.rotation.x = arc * 0.9;
          actor.rightLeg.rotation.x = arc * 0.7;
          if (p > 0.82) {
            sx = actor.baseScale * 1.18;
            sy = actor.baseScale * 0.84;
            sz = actor.baseScale * 1.18;
          } else {
            sx = actor.baseScale * 0.92;
            sy = actor.baseScale * 1.12;
            sz = actor.baseScale * 1.08;
          }
        } else if (style === 'frogy_w' || style === 'frogy_r') {
          bodyRotX = p < 0.45 ? -0.36 * arc : 0.44 * arc;
          actor.leftLeg.rotation.x = arc * 1.18;
          actor.rightLeg.rotation.x = arc * 1.18;
          actor.weaponArm.rotation.x = -1.25 * arc;
          actor.offArm.rotation.x = -1.25 * arc;
          actor.weaponArm.rotation.z = -0.65 * arc;
          actor.offArm.rotation.z = 0.65 * arc;
          if (p > 0.84) {
            sx = actor.baseScale * 1.38;
            sy = actor.baseScale * 0.65;
            sz = actor.baseScale * 1.38;
          } else {
            sx = actor.baseScale * 0.88;
            sy = actor.baseScale * 1.24;
            sz = actor.baseScale * 0.88;
          }
        } else if (style === 'blooder_r') {
          bodyRotX = 0.58 * arc;
          bodyZ = arc * 0.45;
          actor.weaponArm.rotation.x = -2.1 + p * 2.7;
          actor.offArm.rotation.x = 0.95 * arc;
          actor.leftLeg.rotation.x = arc * 0.75;
          actor.rightLeg.rotation.x = -arc * 0.4;
        } else if (style === 'titan_e') {
          bodyRotX = 0.42 * arc;
          bodyZ = arc * 0.4;
          actor.offArm.rotation.x = -1.35 * arc;
          actor.offArm.rotation.z = 0.45 * arc;
          actor.weaponArm.rotation.x = -1.65 + p * 2.4;
          actor.leftLeg.rotation.x = arc * 0.6;
          actor.rightLeg.rotation.x = -arc * 0.5;
        } else if (style === 'slime_r') {
          if (p > 0.84) {
            sx = actor.baseScale * 1.52;
            sy = actor.baseScale * 0.56;
            sz = actor.baseScale * 1.52;
          } else {
            sx = actor.baseScale * (1 - arc * 0.22);
            sy = actor.baseScale * (1 + arc * 0.46);
            sz = actor.baseScale * (1 - arc * 0.22);
          }
        }

        if (p >= 1) {
          const isBigImpact = style === 'wolf_r' || style === 'frogy_r' || style === 'slime_r' || style === 'titan_e';
          if (isBigImpact) {
            this.spawnBurstVfx(entry.leap.endX, entry.leap.endZ, entry.leap.impactColor, entry.leap.impactRadius);
          } else {
            this.spawnRingVfx(entry.leap.endX, entry.leap.endZ, entry.leap.impactColor, entry.leap.impactRadius, 0.36);
          }
          entry.leap = undefined;
          actor.body.position.y = 0;
        }
      } else if (data.recalling && data.alive) {
        actor.body.position.y = 0.22 + Math.sin(elapsed * 6.5) * 0.08;
        actor.weaponArm.rotation.x = -0.95;
        actor.weaponArm.rotation.z = -0.35;
        actor.offArm.rotation.x = -0.95;
        actor.offArm.rotation.z = 0.35;
        if (actor.recallGroup) {
          actor.recallGroup.rotation.y += dt * 3.8;
          const pulse = 1 + Math.sin(elapsed * 8) * 0.08;
          actor.recallGroup.scale.set(pulse, 1, pulse);
        }
      } else if (entry.specialTimer > 0) {
        const p = 1 - entry.specialTimer / entry.specialMax;
        if (entry.specialAnim === 'axe') {
          actor.weaponArm.rotation.x = -2.2 + p * 3.2;
          actor.weaponArm.rotation.z = -0.55 + p * 1.15;
          actor.offArm.rotation.x = -1.6 + p * 2.2;
          bodyRotY = (0.5 - p) * 1.15;
          bodyZ = Math.sin(p * Math.PI) * 0.55;
        } else if (entry.specialAnim === 'potion') {
          actor.offArm.rotation.x = -2.15 + Math.sin(p * Math.PI * 2) * 0.2;
          actor.offArm.rotation.z = 0.52;
          actor.weaponArm.rotation.x = -0.35;
          actor.body.position.y = 0.1 + Math.sin(p * Math.PI) * 0.18;
        } else if (entry.specialAnim === 'slime_jump') {
          const arc = Math.sin(p * Math.PI);
          actor.body.position.y = arc * 4.2;
          sx = actor.baseScale * (p > 0.85 ? 1.35 : 0.88);
          sy = actor.baseScale * (p > 0.85 ? 0.68 : 1.22);
          sz = actor.baseScale * (p > 0.85 ? 1.35 : 0.88);
        }
      } else if (data.slimeWTimer > 0 && data.championId === 'slime') {
        actor.body.position.y = 0.45 + Math.abs(Math.sin(elapsed * 14)) * 0.25;
        bodyRotX = (elapsed * 11) % (Math.PI * 2);
      } else if (data.attackAnimTimer > 0) {
        const p = 1 - Math.min(1, data.attackAnimTimer / 0.28);
        if (data.championId === 'slime') {
          bodyZ = Math.sin(p * Math.PI) * 0.65;
          sx = actor.baseScale * 1.18;
          sy = actor.baseScale * 0.84;
          sz = actor.baseScale * 1.24;
        } else if (data.championId === 'archer' || data.championId === 'wizard') {
          actor.weaponArm.rotation.x = -1.4 + Math.sin(p * Math.PI) * 0.55;
          actor.weaponArm.rotation.z = 0;
          bodyRotY = -0.24 * Math.sin(p * Math.PI);
        } else {
          actor.weaponArm.rotation.x = -1.95 + p * 2.85;
          actor.weaponArm.rotation.z = -0.38 + p * 0.72;
          bodyRotY = (0.45 - p) * 0.88;
          bodyZ = Math.sin(p * Math.PI) * 0.42;
          if (data.championId === 'wolf' || data.championId === 'blooder') {
            actor.offArm.rotation.x = -1.5 + p * 2.35;
          }
        }
      } else if (data.castAnimTimer > 0) {
        actor.weaponArm.rotation.x = -1.35 + Math.sin(elapsed * 22) * 0.18;
        actor.weaponArm.rotation.z = -0.25;
        actor.offArm.rotation.x = -1.35 + Math.sin(elapsed * 22) * 0.18;
        actor.offArm.rotation.z = 0.25;
      } else {
        actor.weaponArm.rotation.x = THREE.MathUtils.damp(actor.weaponArm.rotation.x, 0, 14, dt);
        actor.weaponArm.rotation.z = THREE.MathUtils.damp(actor.weaponArm.rotation.z, 0, 14, dt);
        actor.offArm.rotation.z = THREE.MathUtils.damp(actor.offArm.rotation.z, 0, 14, dt);
        if (!isMoving) actor.offArm.rotation.x = THREE.MathUtils.damp(actor.offArm.rotation.x, 0, 14, dt);
      }

      actor.body.position.z = THREE.MathUtils.damp(actor.body.position.z, bodyZ, 22, dt);
      actor.body.rotation.y = THREE.MathUtils.damp(actor.body.rotation.y, bodyRotY, 22, dt);
      actor.body.rotation.x = bodyRotX !== 0 ? THREE.MathUtils.damp(actor.body.rotation.x, bodyRotX, 18, dt) : THREE.MathUtils.damp(actor.body.rotation.x, 0, 16, dt);
      actor.body.scale.set(
        THREE.MathUtils.damp(actor.body.scale.x, sx, 18, dt),
        THREE.MathUtils.damp(actor.body.scale.y, sy, 18, dt),
        THREE.MathUtils.damp(actor.body.scale.z, sz, 18, dt),
      );

      if (actor.rageAura && actor.rageAura.visible) {
        const rp = 1 + Math.sin(elapsed * 12) * 0.1;
        actor.rageAura.scale.setScalar(rp);
        actor.rageAura.rotation.z += dt * 2.5;
      }
      if (actor.dragonShieldDome && actor.dragonShieldDome.visible) {
        actor.dragonShieldDome.rotation.y += dt * 0.9;
        const dp = 1 + Math.sin(elapsed * 3.5) * 0.04;
        actor.dragonShieldDome.scale.setScalar(dp);
      }
      if (actor.executeRing && actor.executeRing.visible) {
        const ep = 1 + Math.sin(elapsed * 8.5) * 0.08;
        actor.executeRing.scale.set(ep, 1, ep);
        actor.executeRing.rotation.y += dt * 2.2;
      }

      if (actor.extraSpin) {
        actor.extraSpin.rotation.y += dt * 2.4;
      }

      if (bar.lvlBadge && bar.lastLevel !== data.level) {
        bar.lastLevel = data.level;
        bar.lvlBadge.textContent = `${data.level}`;
      }
      const hpPct = Math.round(Math.max(0, Math.min(100, (data.hp / Math.max(1, data.maxHp)) * 100)));
      if (bar.lastHpPct !== hpPct) {
        bar.lastHpPct = hpPct;
        bar.hpFill.style.width = `${hpPct}%`;
      }
      bar.trailPct = THREE.MathUtils.damp(bar.trailPct, hpPct, 6, dt);
      const trailRounded = Math.round(Math.max(hpPct, bar.trailPct));
      if (bar.lastTrailPct !== trailRounded) {
        bar.lastTrailPct = trailRounded;
        bar.hpTrail.style.width = `${trailRounded}%`;
      }

      const shieldPct = Math.round(Math.max(0, Math.min(100, (data.shield / Math.max(1, data.maxHp)) * 100)));
      if (bar.lastShieldPct !== shieldPct) {
        bar.lastShieldPct = shieldPct;
        bar.shieldFill.style.width = `${shieldPct}%`;
      }
      projectBar(bar, actor.root.position.x, 3.35, actor.root.position.z, data.alive);
    }

    for (const entry of this.minionActors.values()) {
      const { actor, data, bar } = entry;
      const targetX = data.x + entry.estVx * 0.025;
      const targetZ = data.z + entry.estVz * 0.025;
      const prevRx = actor.root.position.x;
      const prevRz = actor.root.position.z;
      actor.root.position.x = THREE.MathUtils.damp(prevRx, targetX, 24, dt);
      actor.root.position.z = THREE.MathUtils.damp(prevRz, targetZ, 24, dt);
      actor.root.rotation.y = dampAngle(actor.root.rotation.y, data.rotY, 20, dt);

      const instSpd = Math.hypot(actor.root.position.x - prevRx, actor.root.position.z - prevRz) / dt;
      entry.moveSpeedVisual = THREE.MathUtils.damp(entry.moveSpeedVisual, instSpd, 14, dt);
      if (entry.moveSpeedVisual > 0.65) {
        actor.body.position.y = Math.abs(Math.sin(elapsed * 11 + actor.root.position.x * 0.5)) * 0.075;
      } else {
        actor.body.position.y = THREE.MathUtils.damp(actor.body.position.y, 0, 14, dt);
      }

      const targetArmX = data.attackAnimTimer > 0 ? -0.95 : 0;
      actor.weaponArm.rotation.x = THREE.MathUtils.damp(actor.weaponArm.rotation.x, targetArmX, 22, dt);
      const hpPct = Math.round(Math.max(0, Math.min(100, (data.hp / Math.max(1, data.maxHp)) * 100)));
      if (bar.lastHpPct !== hpPct) {
        bar.lastHpPct = hpPct;
        bar.hpFill.style.width = `${hpPct}%`;
      }
      projectBar(bar, actor.root.position.x, data.kind === 'mega' ? 2.85 : 1.9, actor.root.position.z, data.hp > 0);
    }

    for (const entry of this.towerMeshes.values()) {
      entry.crystal.rotation.y += dt * 1.4;
      entry.crystal.position.y = (entry.data.kind === 'nexus' ? 4.0 : 7.1) + Math.sin(elapsed * 2.5) * 0.2;
      const hpPct = Math.round(Math.max(0, Math.min(100, (entry.data.hp / Math.max(1, entry.data.maxHp)) * 100)));
      if (barUpdateNeeded(entry.bar, hpPct)) {
        entry.bar.hpFill.style.width = `${hpPct}%`;
      }
      projectBar(
        entry.bar,
        entry.data.x,
        entry.data.kind === 'nexus' ? 6.6 : 9.0,
        entry.data.z,
        entry.data.alive,
      );
    }

    for (const entry of this.monsterMeshes.values()) {
      const targetX = entry.data.x + entry.estVx * 0.024;
      const targetZ = entry.data.z + entry.estVz * 0.024;
      entry.group.position.x = THREE.MathUtils.damp(entry.group.position.x, targetX, 20, dt);
      entry.group.position.z = THREE.MathUtils.damp(entry.group.position.z, targetZ, 20, dt);
      entry.group.rotation.y = dampAngle(entry.group.rotation.y, entry.data.rotY, 18, dt);
      const hpPct = Math.round(Math.max(0, Math.min(100, (entry.data.hp / Math.max(1, entry.data.maxHp)) * 100)));
      if (barUpdateNeeded(entry.bar, hpPct)) {
        entry.bar.hpFill.style.width = `${hpPct}%`;
      }
      projectBar(entry.bar, entry.group.position.x, 3.7, entry.group.position.z, entry.data.alive);
    }

    for (const entry of this.projMeshes.values()) {
      entry.mesh.position.x += entry.estVx * dt;
      entry.mesh.position.z += entry.estVz * dt;
      entry.mesh.position.x = THREE.MathUtils.damp(entry.mesh.position.x, entry.data.x + entry.estVx * 0.025, 22, dt);
      entry.mesh.position.z = THREE.MathUtils.damp(entry.mesh.position.z, entry.data.z + entry.estVz * 0.025, 22, dt);
      entry.mesh.rotation.y = Math.atan2(entry.data.tx - entry.data.x, entry.data.tz - entry.data.z);
    }

    for (let i = this.vfxList.length - 1; i >= 0; i--) {
      const v = this.vfxList[i];
      v.age += dt;
      const t = Math.min(1, v.age / v.maxAge);
      const s = THREE.MathUtils.lerp(v.startScale, v.endScale, t);

      if (v.kind === 'beam' || v.kind === 'dash_trail') {
        v.mesh.scale.x = s;
        v.mesh.scale.y = s;
      } else if (v.kind === 'levelup') {
        v.mesh.scale.set(s, 1, s);
      } else if (v.kind === 'slash' || v.kind === 'axe_cleave') {
        v.mesh.scale.setScalar(s);
        if (v.startRotY !== undefined && v.endRotY !== undefined) {
          v.mesh.rotation.y = THREE.MathUtils.lerp(v.startRotY, v.endRotY, t);
        }
      } else if (v.kind === 'spinning_axe') {
        v.mesh.scale.setScalar(s);
        v.mesh.rotation.y += (v.spinSpeed ?? 18) * dt;
      } else if (v.kind === 'potion_cross') {
        v.mesh.scale.setScalar(s);
        v.mesh.position.y = (v.baseY ?? 1) + v.age * (v.riseSpeed ?? 2.5);
        v.mesh.rotation.y += (v.spinSpeed ?? 3) * dt;
      } else if (v.kind === 'vine_root') {
        const grow = Math.min(1, t * 4);
        v.mesh.scale.set(1, grow, 1);
        v.mesh.rotation.y += (v.spinSpeed ?? 0.8) * dt;
      } else if (v.kind === 'sky_arrow') {
        v.mesh.position.y = THREE.MathUtils.lerp(v.baseY ?? 18, 0.5, t * t);
        v.mesh.scale.setScalar(s);
      } else {
        v.mesh.scale.setScalar(s);
      }

      const opacity = v.kind === 'vine_root' ? (t > 0.75 ? (1 - t) * 4 * 0.9 : 0.9) : (1 - t) * 0.9;
      v.mesh.traverse((child) => {
        const m = (child as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
        if (m) m.opacity = opacity;
      });

      if (v.age >= v.maxAge) {
        this.scene.remove(v.mesh);
        const disposed = new Set<THREE.Material>();
        v.mesh.traverse((child) => {
          const m = (child as THREE.Mesh).material as THREE.Material | undefined;
          if (m && !disposed.has(m)) {
            disposed.add(m);
            m.dispose();
          }
        });
        this.vfxList.splice(i, 1);
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.age += dt;
      ft.worldPos.y += dt * 2.2;
      _v3b.copy(ft.worldPos).project(this.camera);
      const sx = Math.round(((_v3b.x + 1) / 2) * width);
      const sy = Math.round((-(_v3b.y - 1) / 2) * height);
      ft.el.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%)`;
      ft.el.style.opacity = `${Math.max(0, 1 - ft.age / ft.maxAge)}`;
      if (ft.age >= ft.maxAge) {
        if (this.floatingPool.length < 40) {
          ft.el.style.display = 'none';
          this.floatingPool.push(ft.el);
        } else {
          ft.el.remove();
        }
        this.floatingTexts.splice(i, 1);
      }
    }
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.cleanupListeners();

    for (const ft of this.floatingTexts) ft.el.remove();
    for (const el of this.floatingPool) el.remove();
    for (const c of this.champActors.values()) c.bar.el.remove();
    for (const m of this.minionActors.values()) m.bar.el.remove();
    for (const t of this.towerMeshes.values()) t.bar.el.remove();
    for (const m of this.monsterMeshes.values()) m.bar.el.remove();

    if (this.nexusExplosion) {
      this.scene.remove(this.nexusExplosion.chargeSphere);
      this.nexusExplosion.chargeSphere.geometry.dispose();
      (this.nexusExplosion.chargeSphere.material as THREE.Material).dispose();
      const shardGeos = new Set<THREE.BufferGeometry>();
      for (const sh of this.nexusExplosion.shards) {
        this.scene.remove(sh.mesh);
        shardGeos.add(sh.mesh.geometry);
        (sh.mesh.material as THREE.Material).dispose();
      }
      shardGeos.forEach((g) => g.dispose());
      this.nexusExplosion = null;
    }

    Object.values(this.sharedGeos).forEach((g) => g.dispose());
    this.invisibleMat.dispose();
    for (const mat of this.projMats.values()) mat.dispose();
    this.projMats.clear();
    this.riverTex?.dispose();
    this.riverFoamTex?.dispose();

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

function barUpdateNeeded(bar: ProjectedBar, hpPct: number): boolean {
  if (bar.lastHpPct === hpPct) return false;
  bar.lastHpPct = hpPct;
  return true;
}

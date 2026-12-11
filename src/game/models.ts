import * as THREE from 'three';
import { CHAMPIONS } from '../shared/gameData.ts';
import type { ChampionId, MonsterState, Team, TowerState } from '../shared/types.ts';

export interface AnimatedActor {
  root: THREE.Group;
  body: THREE.Group;
  weaponArm: THREE.Object3D;
  offArm: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  ringMesh: THREE.Mesh;
  baseScale: number;
  extraSpin?: THREE.Object3D;
  tailMesh?: THREE.Object3D;
  capeMesh?: THREE.Object3D;
  auraMesh?: THREE.Mesh;
  shieldDome?: THREE.Mesh;
  dragonShieldDome?: THREE.Mesh;
  recallGroup?: THREE.Group;
  rageAura?: THREE.Mesh;
  executeRing?: THREE.Object3D;
  blooderHands?: [THREE.Mesh, THREE.Mesh];
  blooderHandMat?: THREE.MeshStandardMaterial;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0,0,0,0.72)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let sharedShadowTex: THREE.CanvasTexture | null = null;
let sharedShadowGeo: THREE.PlaneGeometry | null = null;
let sharedShadowMat: THREE.MeshBasicMaterial | null = null;

function getShadowTex(): THREE.CanvasTexture {
  if (!sharedShadowTex) sharedShadowTex = createContactShadowTexture();
  return sharedShadowTex;
}

export function createGroundContactShadow(radius = 1.4): THREE.Mesh {
  if (!sharedShadowGeo) {
    sharedShadowGeo = new THREE.PlaneGeometry(2, 2);
    sharedShadowGeo.rotateX(-Math.PI / 2);
  }
  if (!sharedShadowMat) {
    sharedShadowMat = new THREE.MeshBasicMaterial({
      map: getShadowTex(),
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
    });
  }
  const m = new THREE.Mesh(sharedShadowGeo, sharedShadowMat);
  m.scale.setScalar(radius);
  m.position.y = 0.04;
  return m;
}

export function createChampionModel(
  championId: ChampionId,
  team: Team,
  isSelf: boolean,
): AnimatedActor {
  const def = CHAMPIONS[championId];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  root.add(createGroundContactShadow(championId === 'titan' ? 1.95 : 1.52));

  const ringColor = isSelf ? '#f6c453' : team === 'blue' ? '#38bdf8' : '#f43f5e';
  const ringGeo = new THREE.RingGeometry(1.06, 1.32, 40);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: ringColor,
    transparent: true,
    opacity: isSelf ? 0.95 : 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ringMesh = new THREE.Mesh(ringGeo, ringMat);
  ringMesh.position.y = 0.06;

  const chevronGeo = new THREE.ConeGeometry(0.28, 0.44, 3);
  chevronGeo.rotateX(Math.PI / 2);
  const chevron = new THREE.Mesh(
    chevronGeo,
    new THREE.MeshBasicMaterial({ color: ringColor, transparent: true, opacity: 0.92, depthWrite: false }),
  );
  chevron.position.set(0, 0.02, 1.48);
  ringMesh.add(chevron);
  root.add(ringMesh);

  const primaryMat = new THREE.MeshStandardMaterial({
    color: def.primaryColor,
    roughness: championId === 'slime' ? 0.1 : championId === 'titan' ? 0.32 : 0.44,
    metalness: championId === 'titan' ? 0.78 : championId === 'slime' ? 0.08 : 0.34,
    transparent: championId === 'slime',
    opacity: championId === 'slime' ? 0.84 : 1.0,
  });
  const secondaryMat = new THREE.MeshStandardMaterial({
    color: def.secondaryColor,
    roughness: 0.72,
    metalness: 0.18,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: def.accentColor,
    emissive: def.accentColor,
    emissiveIntensity: 0.68,
    roughness: 0.2,
    metalness: 0.82,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: '#d4a33b',
    roughness: 0.26,
    metalness: 0.88,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color:
      championId === 'wolf'
        ? '#64748b'
        : championId === 'frogy'
          ? '#14b8a6'
          : championId === 'titan'
            ? '#78716c'
            : championId === 'slime'
              ? '#22c55e'
              : '#e4c5a8',
    roughness: 0.58,
    metalness: 0.08,
  });
  const eyeGlowMat = new THREE.MeshStandardMaterial({
    color: def.accentColor,
    emissive: def.accentColor,
    emissiveIntensity: 1.65,
    roughness: 0.15,
  });

  const scale = championId === 'titan' ? 1.24 : championId === 'wolf' ? 1.08 : 1.02;
  body.scale.setScalar(scale);

  const legGeo = new THREE.CylinderGeometry(0.17, 0.22, 0.86, 10);
  legGeo.translate(0, -0.43, 0);
  const bootGeo = new THREE.BoxGeometry(0.26, 0.2, 0.38);
  bootGeo.translate(0, -0.78, 0.06);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.27, 0.86, 0);
  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.27, 0.86, 0);

  const weaponArm = new THREE.Group();
  weaponArm.position.set(0.6, 1.56, 0);
  const offArm = new THREE.Group();
  offArm.position.set(-0.6, 1.56, 0);
  body.add(leftLeg, rightLeg, weaponArm, offArm);

  let extraSpin: THREE.Object3D | undefined;
  let tailMesh: THREE.Object3D | undefined;
  let capeMesh: THREE.Object3D | undefined;
  let auraMesh: THREE.Mesh | undefined;
  let blooderHands: [THREE.Mesh, THREE.Mesh] | undefined;
  let blooderHandMat: THREE.MeshStandardMaterial | undefined;

  if (championId === 'slime') {
    // Multi-layered glossy gelatinous Slime with floating inner bubbles & crystal core
    const outerDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.98, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.66),
      primaryMat,
    );
    outerDome.scale.set(1.06, 1.18, 1.06);
    outerDome.position.y = 0.24;
    outerDome.castShadow = true;

    const baseRim = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 1.12, 0.36, 18), primaryMat);
    baseRim.position.y = 0.18;

    const slimePuddle = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.24, 0.08, 18),
      new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.22, transparent: true, opacity: 0.72 }),
    );
    slimePuddle.position.y = 0.04;

    const coreGroup = new THREE.Group();
    coreGroup.position.set(0, 0.76, 0);
    const innerCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.4, 0), accentMat);
    const bubble1 = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), accentMat);
    bubble1.position.set(0.42, 0.25, -0.2);
    const bubble2 = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 10), accentMat);
    bubble2.position.set(-0.38, -0.1, 0.22);
    coreGroup.add(innerCore, bubble1, bubble2);
    extraSpin = coreGroup;

    const eyeMat = new THREE.MeshStandardMaterial({ color: '#052e16', roughness: 0.1, metalness: 0.2 });
    const glintMat = new THREE.MeshBasicMaterial({ color: '#ecfdf5' });
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 10), eyeMat);
    eyeL.position.set(-0.33, 0.9, 0.78);
    const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 10), eyeMat);
    eyeR.position.set(0.33, 0.9, 0.78);
    const glintL = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), glintMat);
    glintL.position.set(-0.29, 0.95, 0.89);
    const glintR = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), glintMat);
    glintR.position.set(0.37, 0.95, 0.89);

    const crownDroplet = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.42, 10), accentMat);
    crownDroplet.position.set(0, 1.52, -0.05);
    crownDroplet.rotation.x = -0.18;

    body.add(slimePuddle, outerDome, baseRim, coreGroup, eyeL, eyeR, glintL, glintR, crownDroplet);
  } else if (championId === 'frogy') {
    // Sleek Amphibian Frog Warrior with throat sac, dorsal spots, webbed gear & glowing eyes
    const lMesh = new THREE.Mesh(legGeo, skinMat);
    const rMesh = new THREE.Mesh(legGeo, skinMat);
    const lFoot = new THREE.Mesh(bootGeo, secondaryMat);
    const rFoot = new THREE.Mesh(bootGeo, secondaryMat);
    leftLeg.add(lMesh, lFoot);
    rightLeg.add(rMesh, rFoot);

    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.56, 16, 12), primaryMat);
    torso.scale.set(1.08, 1.15, 0.94);
    torso.position.y = 1.16;
    torso.castShadow = true;

    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), accentMat);
    belly.scale.set(1.0, 0.92, 0.78);
    belly.position.set(0, 1.12, 0.3);

    const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.52, 0.16, 12), secondaryMat);
    sash.position.y = 0.86;

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.46, 14, 12), skinMat);
    head.scale.set(1.22, 0.68, 1.05);
    head.position.set(0, 1.88, 0.08);
    head.castShadow = true;

    const eyeBulbGeo = new THREE.SphereGeometry(0.18, 10, 10);
    const pupilMat = new THREE.MeshBasicMaterial({ color: '#090e1a' });
    const eyeL = new THREE.Mesh(eyeBulbGeo, accentMat);
    eyeL.position.set(-0.28, 2.15, 0.24);
    const eyeR = new THREE.Mesh(eyeBulbGeo, accentMat);
    eyeR.position.set(0.28, 2.15, 0.24);
    const pupL = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), pupilMat);
    pupL.position.set(-0.28, 2.16, 0.39);
    const pupR = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), pupilMat);
    pupR.position.set(0.28, 2.16, 0.39);

    const tongueAccent = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.055, 6, 12, Math.PI * 1.1),
      new THREE.MeshStandardMaterial({ color: '#f472b6', emissive: '#db2777', emissiveIntensity: 0.45, roughness: 0.3 }),
    );
    tongueAccent.position.set(0.14, 1.78, 0.45);
    tongueAccent.rotation.z = -0.35;

    const backCrest = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.55, 6), accentMat);
    backCrest.position.set(0, 1.56, -0.45);
    backCrest.rotation.x = -0.6;

    body.add(torso, belly, sash, head, eyeL, eyeR, pupL, pupR, tongueAccent, backCrest);

    const armGeo = new THREE.CylinderGeometry(0.12, 0.1, 0.68, 10);
    const wA = new THREE.Mesh(armGeo, skinMat);
    wA.position.y = -0.28;
    const oA = new THREE.Mesh(armGeo, skinMat);
    oA.position.y = -0.28;
    const dartTip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.32, 6), accentMat);
    dartTip.rotation.x = Math.PI / 2;
    dartTip.position.set(0, -0.58, 0.16);
    weaponArm.add(wA, dartTip);
    offArm.add(oA);
  } else {
    // Humanoid / Beast Hero Base with detailed Boots, Armor Cuirass, Pauldrons & Helm
    const lMesh = new THREE.Mesh(legGeo, secondaryMat);
    lMesh.castShadow = true;
    const lBoot = new THREE.Mesh(bootGeo, primaryMat);
    lBoot.castShadow = true;
    leftLeg.add(lMesh, lBoot);

    const rMesh = new THREE.Mesh(legGeo, secondaryMat);
    rMesh.castShadow = true;
    const rBoot = new THREE.Mesh(bootGeo, primaryMat);
    rBoot.castShadow = true;
    rightLeg.add(rMesh, rBoot);

    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.43, 0.22, 12), accentMat);
    belt.position.y = 0.88;

    const torsoWidth = championId === 'titan' ? 1.2 : 1.0;
    const torso = new THREE.Mesh(
      new THREE.CylinderGeometry(0.52 * torsoWidth, 0.38 * torsoWidth, 1.04, 12),
      primaryMat,
    );
    torso.position.y = 1.34;
    torso.castShadow = true;
    torso.receiveShadow = true;

    const chestPlate = new THREE.Mesh(
      new THREE.BoxGeometry(0.68 * torsoWidth, 0.56, 0.24),
      championId === 'titan' ? goldTrimMat : secondaryMat,
    );
    chestPlate.position.set(0, 1.44, 0.34);
    chestPlate.castShadow = true;

    const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), accentMat);
    crest.position.set(0, 1.46, 0.48);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.33, 16, 14), skinMat);
    head.position.y = 2.14;
    head.castShadow = true;

    const pauldronGeo = new THREE.SphereGeometry(championId === 'titan' ? 0.34 : 0.28, 12, 10);
    const pL = new THREE.Mesh(pauldronGeo, primaryMat);
    pL.position.set(-0.6 * torsoWidth, 1.72, 0);
    pL.scale.set(1.2, 0.85, 1.15);
    pL.castShadow = true;
    const pR = new THREE.Mesh(pauldronGeo, primaryMat);
    pR.position.set(0.6 * torsoWidth, 1.72, 0);
    pR.scale.set(1.2, 0.85, 1.15);
    pR.castShadow = true;
    body.add(belt, torso, chestPlate, crest, head, pL, pR);

    if (championId === 'titan') {
      weaponArm.position.x = 0.72;
      offArm.position.x = -0.72;
    }

    const armGeo = new THREE.CylinderGeometry(0.13, 0.11, 0.74, 10);
    const wArmMesh = new THREE.Mesh(armGeo, secondaryMat);
    wArmMesh.position.y = -0.3;
    wArmMesh.castShadow = true;
    weaponArm.add(wArmMesh);

    const oArmMesh = new THREE.Mesh(armGeo, secondaryMat);
    oArmMesh.position.y = -0.3;
    oArmMesh.castShadow = true;
    offArm.add(oArmMesh);

    if (championId === 'wolf') {
      const furRuff = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.64, 0.34, 8), secondaryMat);
      furRuff.position.set(0, 1.84, -0.02);

      const snout = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.48, 8), skinMat);
      snout.rotation.x = Math.PI / 2;
      snout.position.set(0, 2.08, 0.38);

      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), eyeGlowMat);
      eyeL.position.set(-0.14, 2.2, 0.28);
      const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), eyeGlowMat);
      eyeR.position.set(0.14, 2.2, 0.28);

      const earGeo = new THREE.ConeGeometry(0.12, 0.38, 6);
      const earL = new THREE.Mesh(earGeo, primaryMat);
      earL.position.set(-0.22, 2.5, 0);
      earL.rotation.z = 0.18;
      const earR = new THREE.Mesh(earGeo, primaryMat);
      earR.position.set(0.22, 2.5, 0);
      earR.rotation.z = -0.18;

      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.96, 8), primaryMat);
      tail.rotation.x = -Math.PI / 2.7;
      tail.position.set(0, 0.96, -0.64);
      tailMesh = tail;
      body.add(furRuff, snout, eyeL, eyeR, earL, earR, tail);

      const clawGeo = new THREE.ConeGeometry(0.075, 0.78, 4);
      for (const offset of [-0.08, 0.08]) {
        const c1 = new THREE.Mesh(clawGeo, accentMat);
        c1.rotation.x = Math.PI / 2;
        c1.position.set(offset, -0.44, 0.45);
        const c2 = new THREE.Mesh(clawGeo, accentMat);
        c2.rotation.x = Math.PI / 2;
        c2.position.set(offset, -0.44, 0.45);
        weaponArm.add(c1);
        offArm.add(c2);
      }
    } else if (championId === 'blooder') {
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.46, 0.38, 0.38, 8, 1, true, Math.PI * 0.4, Math.PI * 1.2),
        primaryMat,
      );
      collar.position.set(0, 1.98, -0.08);
      const mask = new THREE.Mesh(new THREE.ConeGeometry(0.37, 0.54, 8), secondaryMat);
      mask.position.set(0, 2.26, 0);
      const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.08), eyeGlowMat);
      eyeL.position.set(-0.12, 2.16, 0.3);
      const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.08), eyeGlowMat);
      eyeR.position.set(0.12, 2.16, 0.3);

      const cape = new THREE.Mesh(new THREE.BoxGeometry(0.82, 1.4, 0.07), primaryMat);
      cape.position.set(0, 1.15, -0.46);
      cape.rotation.x = 0.24;
      cape.castShadow = true;
      capeMesh = cape;
      body.add(collar, mask, eyeL, eyeR, cape);

      const handGlowGeo = new THREE.SphereGeometry(0.24, 12, 12);
      blooderHandMat = new THREE.MeshStandardMaterial({
        color: def.accentColor,
        emissive: def.accentColor,
        emissiveIntensity: 0.62,
        roughness: 0.2,
        metalness: 0.5,
      });
      const g1 = new THREE.Mesh(handGlowGeo, blooderHandMat);
      g1.position.set(0, -0.62, 0.1);
      const g2 = new THREE.Mesh(handGlowGeo, blooderHandMat);
      g2.position.set(0, -0.62, 0.1);
      const bladeGeo = new THREE.ConeGeometry(0.08, 0.55, 5);
      const b1 = new THREE.Mesh(bladeGeo, accentMat);
      b1.rotation.x = Math.PI / 2;
      b1.position.set(0, -0.62, 0.36);
      const b2 = new THREE.Mesh(bladeGeo, accentMat);
      b2.rotation.x = Math.PI / 2;
      b2.position.set(0, -0.62, 0.36);
      weaponArm.add(g1, b1);
      offArm.add(g2, b2);
      blooderHands = [g1, g2];
    } else if (championId === 'titan') {
      // Heavy Iron Fortress Knight: Horned Helm, Glowing Visor, Riveted Tower Shield & Spiked Hammer
      const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.38, 0.56, 8), primaryMat);
      helm.position.set(0, 2.16, 0);
      helm.castShadow = true;
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.38), eyeGlowMat);
      visor.position.set(0, 2.16, 0.22);

      const hornGeo = new THREE.ConeGeometry(0.1, 0.42, 6);
      const hornL = new THREE.Mesh(hornGeo, goldTrimMat);
      hornL.position.set(-0.32, 2.48, 0);
      hornL.rotation.z = 0.45;
      const hornR = new THREE.Mesh(hornGeo, goldTrimMat);
      hornR.position.set(0.32, 2.48, 0);
      hornR.rotation.z = -0.45;

      const backPlate = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.72, 0.26), secondaryMat);
      backPlate.position.set(0, 1.44, -0.36);
      body.add(helm, visor, hornL, hornR, backPlate);

      // Fortress Tower Shield on offArm
      const shieldBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.38, 1.04), primaryMat);
      shieldBody.position.set(-0.26, -0.34, 0.36);
      shieldBody.castShadow = true;
      const shieldFrame = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.42, 0.14), goldTrimMat);
      shieldFrame.position.set(-0.26, -0.34, 0.85);
      const shieldBoss = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), accentMat);
      shieldBoss.position.set(-0.34, -0.34, 0.38);
      offArm.add(shieldBody, shieldFrame, shieldBoss);

      // Spiked Mace on weaponArm
      const maceHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 1.56, 8), secondaryMat);
      maceHandle.rotation.x = Math.PI / 2.2;
      maceHandle.position.set(0, -0.35, 0.56);
      const maceHead = new THREE.Mesh(new THREE.DodecahedronGeometry(0.38, 0), goldTrimMat);
      maceHead.position.set(0, -0.25, 1.24);
      maceHead.castShadow = true;
      const maceCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), eyeGlowMat);
      maceCore.position.set(0, -0.25, 1.5);
      weaponArm.add(maceHandle, maceHead, maceCore);
    } else if (championId === 'wizard') {
      const robeSkirt = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.0, 12, 1, true), primaryMat);
      robeSkirt.position.set(0, 0.56, 0);
      const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.68, 0.08, 14), primaryMat);
      hatBrim.position.set(0, 2.34, 0);
      const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.1, 12), goldTrimMat);
      hatBand.position.set(0, 2.41, 0);
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.85, 10), primaryMat);
      hat.position.set(0, 2.78, -0.04);
      hat.rotation.x = -0.12;
      hat.castShadow = true;
      body.add(robeSkirt, hatBrim, hatBand, hat);

      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.15, 8), secondaryMat);
      staff.position.set(0, -0.08, 0.45);
      staff.rotation.x = 0.22;
      const cradle = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 6, 16), goldTrimMat);
      cradle.position.set(0, 0.98, 0.68);
      const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), eyeGlowMat);
      orb.position.set(0, 0.98, 0.68);
      weaponArm.add(staff, cradle, orb);

      const haloGroup = new THREE.Group();
      haloGroup.position.set(0, 1.52, 0);
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.045, 6, 28), accentMat);
      halo.rotation.x = Math.PI / 2;
      const halo2 = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.03, 6, 24), goldTrimMat);
      halo2.rotation.x = Math.PI / 2.6;
      haloGroup.add(halo, halo2);
      body.add(haloGroup);
      extraSpin = haloGroup;
    } else if (championId === 'archer') {
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.62, 10), primaryMat);
      hood.position.set(0, 2.28, -0.05);
      const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.64, 1.42, 10), secondaryMat);
      cloak.position.set(0, 1.12, -0.22);
      capeMesh = cloak;

      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), eyeGlowMat);
      eyeL.position.set(-0.11, 2.14, 0.28);
      const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 6), eyeGlowMat);
      eyeR.position.set(0.11, 2.14, 0.28);

      // Shoulder quiver + arrow fletching
      const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.72, 8), goldTrimMat);
      quiver.position.set(-0.22, 1.56, -0.48);
      quiver.rotation.z = -0.38;
      const arrowHead = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.22, 5), accentMat);
      arrowHead.position.set(-0.36, 1.94, -0.48);
      body.add(hood, cloak, eyeL, eyeR, quiver, arrowHead);

      const bowCurve = new THREE.TorusGeometry(0.74, 0.055, 8, 22, Math.PI * 1.15);
      const bow = new THREE.Mesh(bowCurve, goldTrimMat);
      bow.rotation.z = -Math.PI * 0.55;
      bow.position.set(0.1, -0.2, 0.58);
      const bowString = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.38, 4), eyeGlowMat);
      bowString.position.set(0.1, -0.2, 0.4);
      const notchedArrow = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.85, 5), eyeGlowMat);
      notchedArrow.rotation.x = Math.PI / 2;
      notchedArrow.position.set(0.1, -0.2, 0.8);
      weaponArm.add(bow, bowString, notchedArrow);
    }
  }

  // Wolf W red aura / ability indicator ring
  const auraGeo = new THREE.RingGeometry(5.6, 6.0, 44);
  auraGeo.rotateX(-Math.PI / 2);
  auraMesh = new THREE.Mesh(
    auraGeo,
    new THREE.MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  auraMesh.position.y = 0.1;
  auraMesh.visible = false;
  root.add(auraMesh);

  // Protective Shield Dome
  const shieldDome = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.55, 1),
    new THREE.MeshBasicMaterial({
      color: '#fde047',
      transparent: true,
      opacity: 0.25,
      wireframe: true,
      depthWrite: false,
    }),
  );
  shieldDome.position.y = 1.25;
  shieldDome.visible = false;
  root.add(shieldDome);

  // Dragon Buff Shield Aura
  const dragonShieldMat = new THREE.MeshBasicMaterial({
    color: '#ef4444',
    transparent: true,
    opacity: 0.34,
    wireframe: true,
    depthWrite: false,
  });
  const dragonShieldDome = new THREE.Mesh(new THREE.IcosahedronGeometry(1.78, 1), dragonShieldMat);
  dragonShieldDome.position.y = 1.25;
  const dragonRingGeo = new THREE.RingGeometry(1.66, 1.88, 32);
  dragonRingGeo.rotateX(-Math.PI / 2);
  const dragonGroundRing = new THREE.Mesh(dragonRingGeo, dragonShieldMat);
  dragonGroundRing.position.y = -1.14;
  dragonShieldDome.add(dragonGroundRing);
  dragonShieldDome.visible = false;
  root.add(dragonShieldDome);

  // Recall 6s channeling ring + teleport column
  const recallGroup = new THREE.Group();
  const recallRingGeo = new THREE.RingGeometry(1.45, 1.75, 28);
  recallRingGeo.rotateX(-Math.PI / 2);
  const recallRing = new THREE.Mesh(
    recallRingGeo,
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  recallRing.position.y = 0.12;
  const recallBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(1.25, 1.45, 4.6, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#7dd3fc',
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  recallBeam.position.y = 2.3;
  recallGroup.add(recallRing, recallBeam);
  recallGroup.visible = false;
  root.add(recallGroup);

  // Rage / Blooder fiery crimson aura
  const rageAuraGeo = new THREE.RingGeometry(1.3, 1.72, 28);
  rageAuraGeo.rotateX(-Math.PI / 2);
  const rageAura = new THREE.Mesh(
    rageAuraGeo,
    new THREE.MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  rageAura.position.y = 0.11;
  rageAura.visible = false;
  root.add(rageAura);

  // Kopart Execute red target ring + crimson danger aura
  const executeRing = new THREE.Group();
  const executeGroundGeo = new THREE.RingGeometry(1.64, 2.24, 36);
  executeGroundGeo.rotateX(-Math.PI / 2);
  const executeGroundMat = new THREE.MeshBasicMaterial({
    color: '#ff1f1f',
    transparent: true,
    opacity: 0.96,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const executeGroundRing = new THREE.Mesh(executeGroundGeo, executeGroundMat);
  executeGroundRing.position.y = 0.22;
  executeGroundRing.renderOrder = 6;

  const executeAuraCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(1.68, 1.9, 2.3, 24, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  executeAuraCylinder.position.y = 1.18;
  executeAuraCylinder.renderOrder = 5;

  const bracketGeo = new THREE.BoxGeometry(0.24, 0.08, 0.54);
  const bracketMat = new THREE.MeshBasicMaterial({
    color: '#fca5a5',
    transparent: true,
    opacity: 0.95,
    toneMapped: false,
  });
  for (let i = 0; i < 4; i++) {
    const bracket = new THREE.Mesh(bracketGeo, bracketMat);
    const ang = (i * Math.PI) / 2;
    bracket.position.set(Math.sin(ang) * 2.1, 0.26, Math.cos(ang) * 2.1);
    bracket.rotation.y = ang;
    bracket.renderOrder = 6;
    executeRing.add(bracket);
  }

  executeRing.add(executeGroundRing, executeAuraCylinder);
  executeRing.visible = false;
  root.add(executeRing);

  return {
    root,
    body,
    weaponArm,
    offArm,
    leftLeg,
    rightLeg,
    ringMesh,
    baseScale: scale,
    extraSpin,
    tailMesh,
    capeMesh,
    auraMesh,
    shieldDome,
    dragonShieldDome,
    recallGroup,
    rageAura,
    executeRing,
    blooderHands,
    blooderHandMat,
  };
}

interface MinionCache {
  meleeTorsoGeo: THREE.BufferGeometry;
  casterTorsoGeo: THREE.BufferGeometry;
  slimePetGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  helmCrestGeo: THREE.BufferGeometry;
  swordGeo: THREE.BufferGeometry;
  shieldGeo: THREE.BufferGeometry;
  staffGeo: THREE.BufferGeometry;
  orbGeo: THREE.BufferGeometry;
  ringGeo: THREE.BufferGeometry;
  megaCrownGeo: THREE.BufferGeometry;
  megaGoldMat: THREE.MeshStandardMaterial;
  teamAssets: Record<
    Team,
    {
      bodyMat: THREE.MeshStandardMaterial;
      trimMat: THREE.MeshStandardMaterial;
      orbMat: THREE.MeshStandardMaterial;
      petMat: THREE.MeshStandardMaterial;
      ringMat: THREE.MeshBasicMaterial;
    }
  >;
}

let minionCache: MinionCache | null = null;
function getMinionCache(): MinionCache {
  if (minionCache) return minionCache;
  const ringGeo = new THREE.RingGeometry(0.55, 0.66, 18);
  ringGeo.rotateX(-Math.PI / 2);

  const makeTeam = (mainColor: string, trimColor: string) => ({
    bodyMat: new THREE.MeshStandardMaterial({ color: mainColor, roughness: 0.48, metalness: 0.38 }),
    trimMat: new THREE.MeshStandardMaterial({ color: trimColor, roughness: 0.25, metalness: 0.7 }),
    orbMat: new THREE.MeshStandardMaterial({ color: trimColor, emissive: trimColor, emissiveIntensity: 0.95 }),
    petMat: new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#16a34a', emissiveIntensity: 0.38, roughness: 0.16 }),
    ringMat: new THREE.MeshBasicMaterial({ color: mainColor, transparent: true, opacity: 0.48, depthWrite: false }),
  });

  minionCache = {
    meleeTorsoGeo: new THREE.CylinderGeometry(0.34, 0.27, 0.84, 8),
    casterTorsoGeo: new THREE.ConeGeometry(0.42, 1.0, 8),
    slimePetGeo: new THREE.SphereGeometry(0.58, 12, 10),
    headGeo: new THREE.SphereGeometry(0.22, 8, 6),
    helmCrestGeo: new THREE.BoxGeometry(0.08, 0.22, 0.28),
    swordGeo: new THREE.BoxGeometry(0.08, 0.68, 0.07),
    shieldGeo: new THREE.BoxGeometry(0.09, 0.48, 0.38),
    staffGeo: new THREE.CylinderGeometry(0.04, 0.04, 1.05, 6),
    orbGeo: new THREE.SphereGeometry(0.14, 8, 6),
    ringGeo,
    megaCrownGeo: new THREE.OctahedronGeometry(0.2, 0),
    megaGoldMat: new THREE.MeshStandardMaterial({
      color: '#fbbf24',
      emissive: '#b45309',
      emissiveIntensity: 0.45,
      roughness: 0.24,
      metalness: 0.88,
    }),
    teamAssets: {
      blue: makeTeam('#2563eb', '#93c5fd'),
      red: makeTeam('#dc2626', '#fca5a5'),
    },
  };
  return minionCache;
}

export function createMinionModel(team: Team, kind: 'melee' | 'caster' | 'mega' | 'slime_pet'): AnimatedActor {
  const mc = getMinionCache();
  const ta = mc.teamAssets[team];
  const isMega = kind === 'mega';
  const baseScale = isMega ? 1.65 : 1;

  const root = new THREE.Group();
  const body = new THREE.Group();
  body.scale.setScalar(baseScale);
  root.add(body);
  root.add(createGroundContactShadow(isMega ? 1.28 : 0.78));

  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  const weaponArm = new THREE.Group();
  const offArm = new THREE.Group();
  body.add(leftLeg, rightLeg, weaponArm, offArm);

  if (kind === 'slime_pet') {
    const blob = new THREE.Mesh(mc.slimePetGeo, ta.petMat);
    blob.position.y = 0.5;
    body.add(blob);
  } else {
    const torso = new THREE.Mesh(kind === 'caster' ? mc.casterTorsoGeo : mc.meleeTorsoGeo, ta.bodyMat);
    torso.position.y = 0.56;
    body.add(torso);

    const head = new THREE.Mesh(mc.headGeo, isMega ? mc.megaGoldMat : ta.trimMat);
    head.position.y = 1.15;
    body.add(head);

    if (kind === 'melee' || isMega) {
      const crest = new THREE.Mesh(mc.helmCrestGeo, isMega ? mc.megaGoldMat : ta.orbMat);
      crest.position.set(0, 1.38, 0);
      body.add(crest);
    }

    if (isMega) {
      const crown = new THREE.Mesh(mc.megaCrownGeo, mc.megaGoldMat);
      crown.position.y = 1.56;
      body.add(crown);
    }

    weaponArm.position.set(0.36, 0.74, 0);
    offArm.position.set(-0.36, 0.74, 0);

    if (kind === 'melee' || isMega) {
      const sword = new THREE.Mesh(mc.swordGeo, isMega ? mc.megaGoldMat : ta.trimMat);
      sword.position.set(0, 0, 0.3);
      sword.rotation.x = Math.PI / 3;
      if (isMega) sword.scale.set(1.4, 1.45, 1.4);
      weaponArm.add(sword);
      const shield = new THREE.Mesh(mc.shieldGeo, isMega ? mc.megaGoldMat : ta.trimMat);
      shield.position.set(-0.08, -0.05, 0.16);
      if (isMega) shield.scale.set(1.25, 1.35, 1.35);
      offArm.add(shield);
    } else {
      const staff = new THREE.Mesh(mc.staffGeo, ta.trimMat);
      staff.position.set(0, 0.1, 0.22);
      const orb = new THREE.Mesh(mc.orbGeo, ta.orbMat);
      orb.position.set(0, 0.64, 0.22);
      weaponArm.add(staff, orb);
    }
  }

  const ringMesh = new THREE.Mesh(mc.ringGeo, ta.ringMat);
  ringMesh.position.y = 0.05;
  if (isMega) ringMesh.scale.setScalar(1.55);
  root.add(ringMesh);

  return { root, body, weaponArm, offArm, leftLeg, rightLeg, ringMesh, baseScale };
}

export function createTowerModel(spec: TowerState): { root: THREE.Group; crystal: THREE.Object3D } {
  const root = new THREE.Group();
  const isNexus = spec.kind === 'nexus';
  const teamColor = spec.team === 'blue' ? '#38bdf8' : '#f43f5e';

  const stoneMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.8, metalness: 0.2 });
  const trimMat = new THREE.MeshStandardMaterial({
    color: spec.team === 'blue' ? '#1e40af' : '#991b1b',
    roughness: 0.38,
    metalness: 0.72,
  });
  const goldMat = new THREE.MeshStandardMaterial({ color: '#c89b3c', roughness: 0.28, metalness: 0.85 });
  const crystalMat = new THREE.MeshStandardMaterial({
    color: teamColor,
    emissive: teamColor,
    emissiveIntensity: 1.05,
    roughness: 0.12,
    metalness: 0.85,
  });

  if (isNexus) {
    root.add(createGroundContactShadow(4.8));
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 4.3, 1.0, 8), stoneMat);
    plinth.position.y = 0.5;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    root.add(plinth);

    const goldRing = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.14, 8, 24).rotateX(Math.PI / 2), goldMat);
    goldRing.position.y = 1.02;
    root.add(goldRing);

    const innerRing = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.8, 0.75, 8), trimMat);
    innerRing.position.y = 1.3;
    root.add(innerRing);

    const crystalGroup = new THREE.Group();
    crystalGroup.position.y = 4.0;
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.6, 0), crystalMat);
    core.scale.set(0.85, 1.5, 0.85);
    core.castShadow = true;
    const orbit = new THREE.Mesh(new THREE.TorusGeometry(2.45, 0.12, 8, 28), goldMat);
    orbit.rotation.x = Math.PI / 3;
    const orbit2 = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.08, 8, 24), crystalMat);
    orbit2.rotation.y = Math.PI / 3;
    crystalGroup.add(core, orbit, orbit2);
    root.add(crystalGroup);

    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 3.0, 0.68), stoneMat);
      pillar.position.set(Math.cos(a) * 2.9, 1.9, Math.sin(a) * 2.9);
      pillar.lookAt(0, 1.9, 0);
      pillar.castShadow = true;
      const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), goldMat);
      cap.position.set(Math.cos(a) * 2.9, 3.55, Math.sin(a) * 2.9);
      root.add(pillar, cap);
    }

    return { root, crystal: crystalGroup };
  }

  const scale = spec.kind === 'nexus_guard' ? 1.2 : 1.02;
  root.scale.setScalar(scale);
  root.add(createGroundContactShadow(2.9));

  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.45, 1.1, 8), stoneMat);
  base.position.y = 0.55;
  base.castShadow = true;
  base.receiveShadow = true;
  root.add(base);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.7, 4.3, 8), stoneMat);
  shaft.position.y = 3.2;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  root.add(shaft);

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const buttress = new THREE.Mesh(new THREE.BoxGeometry(0.45, 2.6, 0.85), trimMat);
    buttress.position.set(Math.cos(a) * 1.45, 1.9, Math.sin(a) * 1.45);
    buttress.rotation.y = -a + Math.PI / 2;
    buttress.castShadow = true;
    root.add(buttress);
  }

  const crown = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.3, 0.95, 8), goldMat);
  crown.position.y = 5.55;
  crown.castShadow = true;
  root.add(crown);

  const crystalGroup = new THREE.Group();
  crystalGroup.position.y = 7.1;
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.88, 0), crystalMat);
  gem.scale.set(0.8, 1.45, 0.8);
  gem.castShadow = true;
  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.08, 6, 20).rotateX(Math.PI / 2), goldMat);
  crystalGroup.add(gem, halo);
  root.add(crystalGroup);

  return { root, crystal: crystalGroup };
}

export function createMonsterModel(spec: MonsterState): THREE.Group {
  const root = new THREE.Group();
  root.add(createGroundContactShadow(spec.isDragon || spec.kind === 'dinosaur' ? 2.8 : 1.7));

  if (spec.isDragon) {
    const scaleColor =
      spec.kind === 'fire_dragon' ? '#991b1b' : spec.kind === 'ice_dragon' ? '#0284c7' : '#581c87';
    const wingColor =
      spec.kind === 'fire_dragon' ? '#fb923c' : spec.kind === 'ice_dragon' ? '#bae6fd' : '#f6c453';
    const scaleMat = new THREE.MeshStandardMaterial({ color: scaleColor, roughness: 0.4, metalness: 0.38 });
    const wingMat = new THREE.MeshStandardMaterial({
      color: wingColor,
      emissive: wingColor,
      emissiveIntensity: 0.5,
      roughness: 0.3,
    });
    const hornMat = new THREE.MeshStandardMaterial({ color: '#f6c453', roughness: 0.3, metalness: 0.72 });

    if (spec.kind === 'mega_dragon') root.scale.setScalar(1.3);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.9, 1.55, 6, 12), scaleMat);
    body.rotation.x = Math.PI / 2.4;
    body.position.set(0, 1.48, 0);
    body.castShadow = true;
    root.add(body);

    const head = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.35, 6), scaleMat);
    head.rotation.x = Math.PI / 2;
    head.position.set(0, 2.2, 1.48);
    head.castShadow = true;
    root.add(head);

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.36, 1.65, 6), scaleMat);
    tail.rotation.x = -Math.PI / 2.3;
    tail.position.set(0, 1.05, -1.48);
    root.add(tail);

    const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.75, 5), hornMat);
    hornL.position.set(-0.28, 2.6, 1.1);
    hornL.rotation.x = -0.5;
    const hornR = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.75, 5), hornMat);
    hornR.position.set(0.28, 2.6, 1.1);
    hornR.rotation.x = -0.5;
    root.add(hornL, hornR);

    const wingGeo = new THREE.BoxGeometry(2.75, 0.12, 1.2);
    const wingL = new THREE.Mesh(wingGeo, wingMat);
    wingL.position.set(-1.68, 2.05, 0);
    wingL.rotation.z = 0.35;
    const wingR = new THREE.Mesh(wingGeo, wingMat);
    wingR.position.set(1.68, 2.05, 0);
    wingR.rotation.z = -0.35;
    root.add(wingL, wingR);
    return root;
  }

  if (spec.kind === 'frog') {
    const frogMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.45 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: '#fde047', emissive: '#ca8a04', emissiveIntensity: 0.55 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.0, 14, 12), frogMat);
    body.scale.set(1.2, 0.85, 1.1);
    body.position.y = 0.85;
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 8), eyeMat);
    eyeL.position.set(-0.45, 1.55, 0.65);
    const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 8), eyeMat);
    eyeR.position.set(0.45, 1.55, 0.65);
    root.add(body, eyeL, eyeR);
    return root;
  }

  if (spec.kind === 'snake') {
    const snakeMat = new THREE.MeshStandardMaterial({ color: '#059669', roughness: 0.4 });
    const accentMat = new THREE.MeshStandardMaterial({ color: '#a3e635', emissive: '#65a30d', emissiveIntensity: 0.45 });
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.34, 8, 18), snakeMat);
    coil.rotation.x = Math.PI / 2;
    coil.position.y = 0.38;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 1.5, 8), snakeMat);
    neck.position.set(0, 1.15, 0.55);
    neck.rotation.x = 0.25;
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.22), accentMat);
    hood.position.set(0, 1.78, 0.75);
    root.add(coil, neck, hood);
    return root;
  }

  if (spec.kind === 'bat') {
    const batMat = new THREE.MeshStandardMaterial({ color: '#4c1d95', roughness: 0.48 });
    const wingMat = new THREE.MeshStandardMaterial({ color: '#a855f7', emissive: '#7e22ce', emissiveIntensity: 0.45 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.65, 12, 10), batMat);
    body.position.y = 2.0;
    const wingGeo = new THREE.BoxGeometry(2.2, 0.1, 0.85);
    const wL = new THREE.Mesh(wingGeo, wingMat);
    wL.position.set(-1.3, 2.1, 0);
    wL.rotation.z = 0.28;
    const wR = new THREE.Mesh(wingGeo, wingMat);
    wR.position.set(1.3, 2.1, 0);
    wR.rotation.z = -0.28;
    root.add(body, wL, wR);
    return root;
  }

  // Dinosaur (Dinozor - Massive Boss)
  root.scale.setScalar(1.38);
  const rexMat = new THREE.MeshStandardMaterial({ color: '#b45309', roughness: 0.52, metalness: 0.25 });
  const spikeMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', emissive: '#d97706', emissiveIntensity: 0.48 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.85, 1.35, 6, 10), rexMat);
  torso.rotation.x = Math.PI / 3;
  torso.position.set(0, 1.5, 0);
  torso.castShadow = true;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.75, 1.25), rexMat);
  head.position.set(0, 2.38, 1.15);
  head.castShadow = true;
  const crest = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.65, 5), spikeMat);
  crest.position.set(0, 2.75, 0.25);
  const crest2 = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 5), spikeMat);
  crest2.position.set(0, 2.25, -0.35);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.8, 6), rexMat);
  tail.rotation.x = -Math.PI / 2.2;
  tail.position.set(0, 1.05, -1.45);
  root.add(torso, head, crest, crest2, tail);
  return root;
}

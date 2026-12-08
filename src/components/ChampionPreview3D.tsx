import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { createChampionModel } from '../game/models.ts';
import type { ChampionId, Team } from '../shared/types.ts';
import { ChampionCrestIcon } from './GameIcons.tsx';

interface ChampionPreview3DProps {
  championId: ChampionId;
  team?: Team;
  heightClass?: string;
}

function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
  });
}

export const ChampionPreview3D: React.FC<ChampionPreview3DProps> = ({
  championId,
  team = 'blue',
  heightClass = 'h-60',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const stageStateRef = useRef<{
    scene: THREE.Scene;
    holder: THREE.Group;
    actor: ReturnType<typeof createChampionModel> | null;
    pedestalRing: THREE.Mesh;
    pedestalMat: THREE.MeshBasicMaterial;
    targetYaw: number;
    currentYaw: number;
    dragging: boolean;
    lastX: number;
  } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      setWebglFailed(true);
      return;
    }

    const rect = container.getBoundingClientRect();
    const width = Math.max(200, Math.floor(rect.width || 360));
    const height = Math.max(180, Math.floor(rect.height || 240));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.24;
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 40);
    camera.position.set(0, 2.35, 5.4);
    camera.lookAt(0, 1.2, 0);

    // Bright hero lighting so champions pop vividly against the Hextech showcase
    const hemi = new THREE.HemisphereLight('#bce7ff', '#163554', 1.35);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff2d6', 2.05);
    keyLight.position.set(3.8, 5.5, 4.6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#22d3ee', 1.35);
    rimLight.position.set(-4.0, 3.2, -3.5);
    scene.add(rimLight);

    // Hextech pedestal
    const pedestalGroup = new THREE.Group();
    const baseGeo = new THREE.CylinderGeometry(1.58, 1.82, 0.24, 8);
    const baseMat = new THREE.MeshStandardMaterial({
      color: '#112a46',
      metalness: 0.72,
      roughness: 0.28,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = -0.12;
    pedestalGroup.add(baseMesh);

    const goldRimGeo = new THREE.CylinderGeometry(1.62, 1.62, 0.06, 8);
    const goldRimMat = new THREE.MeshStandardMaterial({
      color: '#c8aa6e',
      metalness: 0.88,
      roughness: 0.24,
    });
    const goldRim = new THREE.Mesh(goldRimGeo, goldRimMat);
    goldRim.position.y = -0.01;
    pedestalGroup.add(goldRim);

    const pedestalRingGeo = new THREE.RingGeometry(1.18, 1.36, 48);
    pedestalRingGeo.rotateX(-Math.PI / 2);
    const pedestalMat = new THREE.MeshBasicMaterial({
      color: '#0ac8b9',
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    const pedestalRing = new THREE.Mesh(pedestalRingGeo, pedestalMat);
    pedestalRing.position.y = 0.03;
    pedestalGroup.add(pedestalRing);
    scene.add(pedestalGroup);

    const holder = new THREE.Group();
    scene.add(holder);

    stageStateRef.current = {
      scene,
      holder,
      actor: null,
      pedestalRing,
      pedestalMat,
      targetYaw: 0.35,
      currentYaw: 0.35,
      dragging: false,
      lastX: 0,
    };

    const onPointerDown = (e: PointerEvent) => {
      const st = stageStateRef.current;
      if (!st) return;
      st.dragging = true;
      st.lastX = e.clientX;
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // Ignore pointer capture errors
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const st = stageStateRef.current;
      if (!st || !st.dragging) return;
      const dx = e.clientX - st.lastX;
      st.lastX = e.clientX;
      st.targetYaw += dx * 0.012;
    };

    const onPointerUp = (e: PointerEvent) => {
      const st = stageStateRef.current;
      if (!st) return;
      st.dragging = false;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerUp);

    const resizeObs = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(160, Math.floor(entry.contentRect.width));
      const h = Math.max(140, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObs.observe(container);

    let raf = 0;
    let lastMs = performance.now();
    let elapsed = 0;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    const animate = (nowMs: number) => {
      raf = window.requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastMs) * 0.001));
      lastMs = nowMs;
      elapsed += dt;

      const st = stageStateRef.current;
      if (!st) return;

      if (!st.dragging && !reducedMotion) {
        st.targetYaw += dt * 0.42;
      }
      st.currentYaw = THREE.MathUtils.damp(st.currentYaw, st.targetYaw, 8, dt);
      st.holder.rotation.y = st.currentYaw;
      st.pedestalRing.rotation.z = -elapsed * 0.35;

      const actor = st.actor;
      if (actor && !reducedMotion) {
        actor.body.position.y = Math.sin(elapsed * 2.4) * 0.04;
        actor.weaponArm.rotation.x = Math.sin(elapsed * 2.1) * 0.08;
        actor.offArm.rotation.x = -Math.sin(elapsed * 2.1) * 0.06;
        if (actor.extraSpin) {
          actor.extraSpin.rotation.y += dt * 1.4;
        }
        if (actor.tailMesh) {
          actor.tailMesh.rotation.y = Math.sin(elapsed * 3.8) * 0.24;
        }
        if (actor.capeMesh) {
          actor.capeMesh.rotation.x = 0.14 + Math.sin(elapsed * 2.5) * 0.06;
        }
      }

      renderer.render(scene, camera);
    };
    raf = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(raf);
      resizeObs.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerUp);
      if (stageStateRef.current?.actor) {
        disposeObject3D(stageStateRef.current.actor.root);
      }
      disposeObject3D(pedestalGroup);
      stageStateRef.current = null;
      renderer.dispose();
      container.innerHTML = '';
    };
  }, []);

  useEffect(() => {
    const st = stageStateRef.current;
    if (!st) return;

    if (st.actor) {
      st.holder.remove(st.actor.root);
      disposeObject3D(st.actor.root);
      st.actor = null;
    }

    const actor = createChampionModel(championId, team, true);
    actor.ringMesh.visible = false;
    actor.root.position.set(0, 0, 0);
    st.holder.add(actor.root);
    st.actor = actor;
    st.pedestalMat.color.set(team === 'blue' ? '#0ac8b9' : '#fb7185');
  }, [championId, team]);

  if (webglFailed) {
    return (
      <div className={`relative w-full ${heightClass} flex items-center justify-center rounded-lg bg-gradient-to-b from-[#133357] to-[#081a30] border border-[#c8aa6e]/40`}>
        <ChampionCrestIcon championId={championId} className="w-24 h-24 drop-shadow-xl" />
      </div>
    );
  }

  return (
    <div className={`relative w-full ${heightClass} rounded-lg overflow-hidden select-none`}>
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(14, 165, 233, 0.28) 0%, rgba(16, 48, 84, 0.45) 48%, rgba(7, 22, 42, 0.86) 100%)',
        }}
      />
      <div
        ref={containerRef}
        className="relative w-full h-full cursor-grab active:cursor-grabbing"
        title="Şampiyonu döndürmek için sürükle"
      />
      <div className="pointer-events-none absolute bottom-2 right-2.5 text-[10px] text-[#c8aa6e]/85 tracking-wide">
        Döndürmek için sürükle
      </div>
    </div>
  );
};

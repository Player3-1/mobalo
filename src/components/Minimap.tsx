import React, { useEffect, useRef } from 'react';
import { LANE_WAYPOINTS, MAP_HALF_SIZE } from '../shared/gameData.ts';
import type { GameSnapshot } from '../shared/types.ts';

interface MinimapProps {
  initialSnapshot: GameSnapshot | null;
  subscribeSnapshot: (listener: (snap: GameSnapshot) => void) => () => void;
  selfId: string;
  onMapCommand: (x: number, z: number, button: 'left' | 'right') => void;
}

export const Minimap: React.FC<MinimapProps> = React.memo(({
  initialSnapshot,
  subscribeSnapshot,
  selfId,
  onMapCommand,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const lastDrawRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = canvas.width;
    const toPx = (val: number) => ((val + MAP_HALF_SIZE) / (MAP_HALF_SIZE * 2)) * size;

    // Pre-render static terrain, river, and lanes once
    const bg = document.createElement('canvas');
    bg.width = size;
    bg.height = size;
    const bctx = bg.getContext('2d');
    if (bctx) {
      bctx.fillStyle = '#0d1b16';
      bctx.fillRect(0, 0, size, size);

      bctx.strokeStyle = 'rgba(200, 155, 60, 0.2)';
      bctx.lineWidth = 1;
      bctx.strokeRect(4, 4, size - 8, size - 8);

      bctx.strokeStyle = 'rgba(14, 165, 233, 0.35)';
      bctx.lineWidth = 14;
      bctx.beginPath();
      bctx.moveTo(toPx(-82), toPx(-82));
      bctx.lineTo(toPx(82), toPx(82));
      bctx.stroke();

      bctx.strokeStyle = '#334155';
      bctx.lineWidth = 7;
      bctx.lineCap = 'round';
      bctx.lineJoin = 'round';
      for (const lane of ['top', 'mid', 'bot'] as const) {
        const wps = LANE_WAYPOINTS[lane];
        bctx.beginPath();
        wps.forEach((wp, idx) => {
          if (idx === 0) bctx.moveTo(toPx(wp.x), toPx(wp.z));
          else bctx.lineTo(toPx(wp.x), toPx(wp.z));
        });
        bctx.stroke();
      }
    }
    bgCanvasRef.current = bg;

    const drawSnapshot = (snap: GameSnapshot) => {
      const now = performance.now();
      if (now - lastDrawRef.current < 55) return; // ~18fps minimap updates
      lastDrawRef.current = now;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (bgCanvasRef.current) {
        ctx.drawImage(bgCanvasRef.current, 0, 0);
      }

      // Jungle monsters & timed Dragons
      for (const mon of snap.monsters) {
        if (!mon.alive) continue;
        ctx.fillStyle = mon.isDragon ? '#fb923c' : '#a3e635';
        ctx.beginPath();
        ctx.arc(toPx(mon.x), toPx(mon.z), mon.isDragon || mon.kind === 'dinosaur' ? 4.4 : 3.0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Minions & Pets
      for (const m of snap.minions) {
        if (m.kind === 'mega') {
          const px = toPx(m.x);
          const py = toPx(m.z);
          ctx.fillStyle = m.team === 'blue' ? '#38bdf8' : '#f43f5e';
          ctx.fillRect(px - 2, py - 2, 4, 4);
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 1;
          ctx.strokeRect(px - 2, py - 2, 4, 4);
        } else {
          ctx.fillStyle = m.isPet ? '#4ade80' : m.team === 'blue' ? '#60a5fa' : '#f87171';
          ctx.fillRect(toPx(m.x) - 1, toPx(m.z) - 1, 2.2, 2.2);
        }
      }

      // Towers & Nexus
      for (const t of snap.towers) {
        if (!t.alive) continue;
        ctx.fillStyle = t.team === 'blue' ? '#38bdf8' : '#f43f5e';
        const r = t.kind === 'nexus' ? 5.2 : 3.2;
        ctx.fillRect(toPx(t.x) - r, toPx(t.z) - r, r * 2, r * 2);
        ctx.strokeStyle = '#090e1a';
        ctx.lineWidth = 1;
        ctx.strokeRect(toPx(t.x) - r, toPx(t.z) - r, r * 2, r * 2);
      }

      // Champions
      for (const c of snap.champions) {
        if (!c.alive) continue;
        const px = toPx(c.x);
        const py = toPx(c.z);
        ctx.beginPath();
        ctx.arc(px, py, c.id === selfId ? 5.5 : 4.2, 0, Math.PI * 2);
        ctx.fillStyle = c.team === 'blue' ? '#2563eb' : '#dc2626';
        ctx.fill();
        ctx.lineWidth = c.id === selfId ? 2 : 1.2;
        ctx.strokeStyle = c.id === selfId ? '#f6c453' : '#f8fafc';
        ctx.stroke();
      }
    };

    if (initialSnapshot) {
      lastDrawRef.current = 0;
      drawSnapshot(initialSnapshot);
    }

    return subscribeSnapshot(drawSnapshot);
  }, [initialSnapshot, subscribeSnapshot, selfId]);

  const emitMapPos = (clientX: number, clientY: number, button: 'left' | 'right') => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const nz = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const wx = nx * (MAP_HALF_SIZE * 2) - MAP_HALF_SIZE;
    const wz = nz * (MAP_HALF_SIZE * 2) - MAP_HALF_SIZE;
    onMapCommand(wx, wz, button);
  };

  return (
    <div className="hextech-panel rounded-lg p-2 relative">
      {/* Ornate gold corner accents */}
      <span className="pointer-events-none absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-[#f6c453] rounded-tl-md" />
      <span className="pointer-events-none absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-[#f6c453] rounded-tr-md" />
      <span className="pointer-events-none absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-[#f6c453] rounded-bl-md" />
      <span className="pointer-events-none absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-[#f6c453] rounded-br-md" />
      <canvas
        ref={canvasRef}
        width={172}
        height={172}
        onContextMenu={(e) => {
          e.preventDefault();
          emitMapPos(e.clientX, e.clientY, 'right');
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          draggingRef.current = true;
          emitMapPos(e.clientX, e.clientY, 'left');
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) emitMapPos(e.clientX, e.clientY, 'left');
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerLeave={() => {
          draggingRef.current = false;
        }}
        className="block rounded cursor-crosshair border border-slate-800"
        title="Sağ tık: Haritada o konuma yürü · Sol tık: Kamerayı taşı"
      />
    </div>
  );
});

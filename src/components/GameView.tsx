import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Coins,
  Flag,
  Home,
  Lock,
  LogOut,
  Plus,
  ShoppingBag,
  Trophy,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ArenaRenderer } from '../game/ArenaRenderer.ts';
import { soundEngine } from '../game/audio.ts';
import { CHAMPIONS, ITEMS, SUPERS, isChampionAtBase } from '../shared/gameData.ts';
import type { AbilitySlot, ClientMessage, GameSnapshot, ItemId } from '../shared/types.ts';
import { AbilityArtworkIcon, ChampionCrestIcon, ItemArtworkIcon, SuperArtworkIcon } from './GameIcons.tsx';
import { Minimap } from './Minimap.tsx';
import { ShopModal } from './ShopModal.tsx';

interface GameViewProps {
  initialSnapshot: GameSnapshot;
  subscribeSnapshot: (listener: (snap: GameSnapshot) => void) => () => void;
  selfId: string;
  connected: boolean;
  pingMs: number | null;
  send: (msg: ClientMessage) => void;
  onExitMatch: () => void;
}

interface KillFeedEntry {
  id: string;
  text: string;
  team?: 'blue' | 'red';
  createdAt: number;
}

export const GameView: React.FC<GameViewProps> = ({
  initialSnapshot,
  subscribeSnapshot,
  selfId,
  connected,
  pingMs,
  send,
  onExitMatch,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const projLayerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<ArenaRenderer | null>(null);

  const [snapshot, setSnapshot] = useState<GameSnapshot>(initialSnapshot);
  const [shopOpen, setShopOpen] = useState(false);
  const [scoreboardOpen, setScoreboardOpen] = useState(false);
  const [cameraLocked, setCameraLocked] = useState(true);
  const [muted, setMuted] = useState(false);
  const [hoveredAbility, setHoveredAbility] = useState<AbilitySlot | 'F' | null>(null);
  const [dragFromSlot, setDragFromSlot] = useState<number | null>(null);
  const justDraggedRef = useRef(false);
  const [killFeed, setKillFeed] = useState<KillFeedEntry[]>([]);
  const seenFeedIds = useRef(new Set<string>());
  const lastHudSyncRef = useRef(0);
  const prevHudSelfRef = useRef<{
    alive: boolean;
    level: number;
    skillPoints: number;
    itemsKey: string;
    itemCountsKey: string;
    dragonBuff: string | null;
    cdsActive: string;
    surrenderKey: string;
    lifeSteal: number;
    blooderQReady: boolean;
  } | null>(null);

  const [shopNotice, setShopNotice] = useState(false);
  const shopNoticeTimerRef = useRef<number>(0);
  const [showEndModal, setShowEndModal] = useState(false);

  useEffect(() => {
    setShowEndModal(false);
  }, [initialSnapshot]);

  useEffect(() => {
    if (snapshot.status === 'ended' && snapshot.winner) {
      const t = window.setTimeout(() => setShowEndModal(true), 2650);
      return () => window.clearTimeout(t);
    }
    setShowEndModal(false);
  }, [snapshot.status, snapshot.winner]);

  const self = snapshot.champions.find((c) => c.id === selfId) ?? snapshot.champions[0];
  const champDef = self ? CHAMPIONS[self.championId] : CHAMPIONS.wolf;
  const superDef = self ? SUPERS[self.superId || 'heal'] : SUPERS.heal;
  const atBase = Boolean(self && self.alive && isChampionAtBase(self.x, self.z, self.team));

  const sendRef = useRef(send);
  sendRef.current = send;
  const selfRef = useRef(self);
  selfRef.current = self;
  const atBaseRef = useRef(atBase);
  atBaseRef.current = atBase;
  const cameraLockedRef = useRef(cameraLocked);
  cameraLockedRef.current = cameraLocked;
  const lastSlimeSteerSendRef = useRef<number>(0);

  const triggerShopNotice = useCallback(() => {
    setShopNotice(true);
    window.clearTimeout(shopNoticeTimerRef.current);
    shopNoticeTimerRef.current = window.setTimeout(() => setShopNotice(false), 2400);
  }, []);

  const toggleShop = useCallback(() => {
    setShopOpen((prev) => {
      if (prev) return false;
      if (!atBaseRef.current) {
        triggerShopNotice();
        return false;
      }
      return true;
    });
  }, [triggerShopNotice]);

  useEffect(() => {
    if (shopOpen && !atBase) {
      setShopOpen(false);
    }
  }, [shopOpen, atBase]);

  useEffect(() => {
    return () => window.clearTimeout(shopNoticeTimerRef.current);
  }, []);

  // Periodic steer check while Slime is rolling so roll continues towards mouse even if mouse is held still
  useEffect(() => {
    if (self?.championId !== 'slime' || (self.slimeWTimer ?? 0) <= 0) return;
    const interval = setInterval(() => {
      const mw = rendererRef.current?.mouseWorld;
      if (mw) {
        sendRef.current({ type: 'cmd_steer', tx: mw.x, tz: mw.z });
      }
    }, 45);
    return () => clearInterval(interval);
  }, [self?.championId, (self?.slimeWTimer ?? 0) > 0]);

  useEffect(() => {
    if (!mountRef.current || !projLayerRef.current) return;
    const arena = new ArenaRenderer(mountRef.current, projLayerRef.current, {
      onGroundCommand: (x, z) => {
        sendRef.current({ type: 'cmd_move', x, z });
      },
      onAttackMoveCommand: (x, z) => {
        sendRef.current({ type: 'cmd_attack_move', x, z });
      },
      onTargetCommand: (entityId) => {
        sendRef.current({ type: 'cmd_attack', targetId: entityId });
      },
      onMouseWorldMove: (x, z) => {
        if (selfRef.current?.championId === 'slime' && (selfRef.current.slimeWTimer ?? 0) > 0) {
          const now = performance.now();
          if (now - lastSlimeSteerSendRef.current >= 35) {
            lastSlimeSteerSendRef.current = now;
            sendRef.current({ type: 'cmd_steer', tx: x, tz: z });
          }
        }
      },
    });
    rendererRef.current = arena;
    arena.applySnapshot(initialSnapshot, selfId);
    return () => {
      arena.dispose();
      rendererRef.current = null;
    };
  }, [initialSnapshot, selfId]);

  useEffect(() => {
    const processSnapshot = (snap: GameSnapshot) => {
      // 1. Feed Three.js renderer immediately at full 30Hz (zero React overhead)
      rendererRef.current?.applySnapshot(snap, selfId);

      // 2. Check kill feed events
      const additions: KillFeedEntry[] = [];
      for (const ev of snap.events) {
        if (seenFeedIds.current.has(ev.id)) continue;
        if (ev.type === 'kill' && ev.killerName && ev.victimName) {
          seenFeedIds.current.add(ev.id);
          additions.push({
            id: ev.id,
            text: `${ev.killerName} → ${ev.victimName}`,
            team: ev.killerTeam,
            createdAt: Date.now(),
          });
        } else if (ev.type === 'announcement' && ev.text) {
          seenFeedIds.current.add(ev.id);
          additions.push({
            id: ev.id,
            text: ev.text,
            team: ev.killerTeam,
            createdAt: Date.now(),
          });
        }
      }
      if (additions.length > 0) {
        setKillFeed((prev) => [...additions, ...prev].slice(0, 5));
      }

      // 3. Throttle React HUD updates to ~10Hz unless an urgent state transition occurred
      const now = performance.now();
      const s = snap.champions.find((c) => c.id === selfId) ?? snap.champions[0];
      const nextSignature = s
        ? {
            alive: s.alive,
            level: s.level,
            skillPoints: s.skillPoints,
            itemsKey: s.items.join(','),
            itemCountsKey: s.itemCounts.join(','),
            dragonBuff: s.dragonBuff,
            cdsActive: `${s.abilityCooldowns.Q > 0 ? 1 : 0}${s.abilityCooldowns.W > 0 ? 1 : 0}${s.abilityCooldowns.E > 0 ? 1 : 0}${s.abilityCooldowns.R > 0 ? 1 : 0}${s.superCooldown > 0 ? 1 : 0}`,
            surrenderKey: `${(snap.surrenderEligibleTeams ?? []).join(',')}:${snap.surrenderVotes?.[s.team]?.length ?? 0}`,
            lifeSteal: s.lifeSteal,
            blooderQReady: s.blooderQReady,
          }
        : null;

      const prev = prevHudSelfRef.current;
      const urgent =
        snap.status === 'ended' ||
        !prev ||
        !nextSignature ||
        prev.alive !== nextSignature.alive ||
        prev.level !== nextSignature.level ||
        prev.skillPoints !== nextSignature.skillPoints ||
        prev.itemsKey !== nextSignature.itemsKey ||
        prev.itemCountsKey !== nextSignature.itemCountsKey ||
        prev.dragonBuff !== nextSignature.dragonBuff ||
        prev.cdsActive !== nextSignature.cdsActive ||
        prev.surrenderKey !== nextSignature.surrenderKey ||
        prev.lifeSteal !== nextSignature.lifeSteal ||
        prev.blooderQReady !== nextSignature.blooderQReady;

      if (urgent || now - lastHudSyncRef.current >= 100) {
        lastHudSyncRef.current = now;
        prevHudSelfRef.current = nextSignature;
        setSnapshot(snap);
      }
    };

    processSnapshot(initialSnapshot);
    return subscribeSnapshot(processSnapshot);
  }, [initialSnapshot, subscribeSnapshot, selfId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const code = e.code;

      if (code === 'Tab') {
        e.preventDefault();
        setScoreboardOpen(true);
        return;
      }
      if (code === 'KeyP') {
        e.preventDefault();
        toggleShop();
        return;
      }
      if (code === 'Escape') {
        setShopOpen(false);
        return;
      }
      if (code === 'KeyY') {
        setCameraLocked((prev) => {
          const next = !prev;
          if (rendererRef.current) rendererRef.current.cameraLocked = next;
          return next;
        });
        return;
      }
      if (code === 'KeyB') {
        sendRef.current({ type: 'cmd_recall' });
        return;
      }

      if (code === 'KeyF') {
        e.preventDefault();
        const mw = rendererRef.current?.mouseWorld ?? { x: selfRef.current?.x ?? 0, z: selfRef.current?.z ?? 0 };
        sendRef.current({ type: 'cmd_super', tx: mw.x, tz: mw.z });
        return;
      }

      const abilityMap: Record<string, AbilitySlot> = {
        KeyQ: 'Q',
        KeyW: 'W',
        KeyE: 'E',
        KeyR: 'R',
      };
      const slot = abilityMap[code];
      if (slot) {
        e.preventDefault();
        if (e.ctrlKey || e.shiftKey) {
          sendRef.current({ type: 'cmd_upgrade', slot });
        } else {
          const mw = rendererRef.current?.mouseWorld ?? { x: selfRef.current?.x ?? 0, z: selfRef.current?.z ?? 0 };
          sendRef.current({ type: 'cmd_cast', slot, tx: mw.x, tz: mw.z });
          if (slot === 'W' && selfRef.current?.championId === 'slime') {
            sendRef.current({ type: 'cmd_steer', tx: mw.x, tz: mw.z });
          }
        }
        return;
      }

      const digitMap: Record<string, number> = {
        Digit1: 0,
        Digit2: 1,
        Digit3: 2,
        Digit4: 3,
        Digit5: 4,
        Digit6: 5,
      };
      if (code in digitMap) {
        const mw = rendererRef.current?.mouseWorld ?? { x: selfRef.current?.x ?? 0, z: selfRef.current?.z ?? 0 };
        sendRef.current({ type: 'cmd_use_item', slotIndex: digitMap[code], tx: mw.x, tz: mw.z });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        setScoreboardOpen(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [toggleShop]);

  const toggleMute = () => {
    soundEngine.muted = !muted;
    setMuted(!muted);
  };

  const toggleCamLock = () => {
    const next = !cameraLocked;
    setCameraLocked(next);
    if (rendererRef.current) rendererRef.current.cameraLocked = next;
  };

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const canUpgradeSlot = (slot: AbilitySlot): boolean => {
    if (!self || self.skillPoints <= 0) return false;
    const rank = self.abilityRanks[slot];
    const maxR = champDef.abilities[slot].maxRank;
    if (rank >= maxR) return false;
    if (slot === 'R') {
      const req = rank === 0 ? 6 : rank === 1 ? 12 : 18;
      if (self.level < req) return false;
    }
    return true;
  };

  const handleMapCommand = useCallback((x: number, z: number, button: 'left' | 'right') => {
    if (button === 'right') {
      sendRef.current({ type: 'cmd_move', x, z });
      rendererRef.current?.setMinimapMoveTarget(x, z);
    } else if (!cameraLockedRef.current) {
      rendererRef.current?.centerCameraOn(x, z);
    }
  }, []);

  const handleAbilityHover = (slot: AbilitySlot | 'F' | null) => {
    setHoveredAbility(slot);
    if (!slot) {
      rendererRef.current?.setAbilityPreview(null, 0, '#f6c453');
      return;
    }
    if (slot === 'F') {
      const range =
        superDef.id === 'flash'
          ? 36
          : superDef.id === 'poison'
            ? 6.5
            : superDef.id === 'execute'
              ? 20
              : 0;
      rendererRef.current?.setAbilityPreview(range || null, 0, superDef.color);
      return;
    }
    const ab = champDef.abilities[slot];
    rendererRef.current?.setAbilityPreview(ab.range || ab.radius, ab.radius, ab.color);
  };

  return (
    <div className="relative w-full h-full overflow-hidden select-none bg-[#090e1a]">
      {/* Isolated WebGL Viewport Container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* 60fps Projected HP Bars & Floating Damage Numbers Layer */}
      <div ref={projLayerRef} className="absolute inset-0 pointer-events-none overflow-hidden z-10" />

      {/* Top Ornate Scoreboard Crest */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-4 px-5 py-2 rounded-lg hextech-panel text-xs">
        <div className="flex items-center gap-2 font-mono-nums font-bold text-sm">
          <span className="text-sky-400">{snapshot.blueKills}</span>
          <span className="text-[#c89b3c] font-display text-xs">VS</span>
          <span className="text-rose-400">{snapshot.redKills}</span>
        </div>
        <span className="text-[#785a28]">|</span>
        <span className="font-mono-nums text-[#f5eedc] font-semibold">{formatTime(snapshot.matchTime)}</span>
        {self && (
          <>
            <span className="text-[#785a28]">|</span>
            <span className="font-mono-nums text-slate-200">
              {self.kills}/{self.deaths}/{self.assists} KDA
            </span>
            <span className="text-[#785a28]">|</span>
            <span className="font-mono-nums text-amber-200">{self.cs} CS</span>
          </>
        )}
        {snapshot.nextSpawnInfo && (
          <>
            <span className="text-[#785a28]">|</span>
            <span
              className={`font-mono-nums font-semibold ${
                snapshot.nextSpawnInfo.isDragon ? 'text-orange-300' : 'text-emerald-300'
              }`}
            >
              Sonraki: {snapshot.nextSpawnInfo.name} ({formatTime(snapshot.nextSpawnInfo.remainingSec)})
            </span>
          </>
        )}
      </div>

      {/* Top-Right Compact Controls */}
      <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
        <div
          className={`px-2.5 py-2 rounded-lg hextech-panel text-[11px] font-mono-nums font-semibold ${
            !connected
              ? 'text-rose-400 border-rose-500/60'
              : pingMs !== null && pingMs >= 160
                ? 'text-amber-300'
                : 'text-emerald-400'
          }`}
        >
          {connected ? (pingMs !== null ? `${pingMs} ms` : 'Bağlı') : 'Yeniden Bağlanıyor...'}
        </div>
        <button
          onClick={toggleShop}
          title={atBase ? 'Dükkanı Aç (P)' : 'Dükkan yalnızca üssünde (base) açılabilir'}
          className={`px-3.5 py-2 rounded-lg hextech-panel text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-opacity ${
            atBase ? 'hover:border-[#f6c453] text-[#f6c453]' : 'opacity-65 text-slate-400 hover:border-slate-500'
          }`}
        >
          <ShoppingBag className="w-3.5 h-3.5" />
          <span>{atBase ? 'Dükkan (P)' : 'Dükkan (Base)'}</span>
        </button>
        <button
          onClick={() => setScoreboardOpen((v) => !v)}
          className="px-3 py-2 rounded-lg hextech-panel hover:border-[#f6c453] text-[#f5eedc] text-xs font-semibold cursor-pointer"
        >
          Skor (Tab)
        </button>
        <button
          onClick={toggleCamLock}
          title={cameraLocked ? 'Kamera Kilitli (Y)' : 'Serbest Kamera (Y)'}
          className="p-2 rounded-lg hextech-panel hover:border-[#f6c453] text-[#f5eedc] cursor-pointer"
        >
          {cameraLocked ? <Lock className="w-4 h-4 text-[#f6c453]" /> : <Unlock className="w-4 h-4" />}
        </button>
        <button
          onClick={() => self && rendererRef.current?.centerCameraOn(self.x, self.z)}
          title="Kamerayı Odakla (Space)"
          className="p-2 rounded-lg hextech-panel hover:border-[#f6c453] text-[#f5eedc] cursor-pointer"
        >
          <Camera className="w-4 h-4" />
        </button>
        <button
          onClick={toggleMute}
          title={muted ? 'Sesi Aç' : 'Sesi Kapat'}
          className="p-2 rounded-lg hextech-panel hover:border-[#f6c453] text-[#f5eedc] cursor-pointer"
        >
          {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
        </button>
        {self &&
          snapshot.status === 'playing' &&
          snapshot.surrenderEligibleTeams?.includes(self.team) && (() => {
            const teamVotes = snapshot.surrenderVotes?.[self.team] ?? [];
            const needed = Math.max(1, snapshot.surrenderHumansCount?.[self.team] ?? 1);
            const alreadyVoted = teamVotes.includes(self.id);
            return (
              <button
                onClick={() => send({ type: 'cmd_surrender' })}
                disabled={alreadyVoted}
                title="Takım Arkadaşı Ayrıldığı İçin Teslim Ol"
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 shadow ${
                  alreadyVoted
                    ? 'bg-rose-950/50 border-rose-500/35 text-rose-300/75 cursor-default'
                    : 'bg-rose-950/85 border-rose-500/70 hover:border-rose-400 text-rose-100 cursor-pointer'
                }`}
              >
                <Flag className="w-4 h-4 text-rose-400" />
                <span>
                  {alreadyVoted
                    ? `Teslim Oyu (${teamVotes.length}/${needed})`
                    : needed > 1
                      ? `Teslim Ol (${teamVotes.length}/${needed})`
                      : 'Teslim Ol'}
                </span>
              </button>
            );
          })()}
        <button
          onClick={onExitMatch}
          title="Maçtan Çık"
          className="p-2 rounded-lg hextech-panel hover:border-rose-400 text-slate-300 hover:text-rose-300 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>

      {/* Top-Right Active Boosts HUD */}
      {self && (self.dragonBuff || self.mobBuffs.length > 0 || self.rageTimer > 0 || self.wolfWAuraTimer > 0 || self.blooderWTimer > 0 || self.blooderETimer > 0 || self.slimeWTimer > 0 || self.titanETimer > 0 || self.wizardWTimer > 0 || self.titanBlockCharges > 0 || self.wizardQReady || self.blooderQReady || self.superHealTimer > 0 || self.superMightTimer > 0 || self.superShieldTimer > 0 || self.superTerrorTimer > 0) && (
        <div className="absolute top-14 right-3 z-20 flex flex-col items-end gap-1.5 pointer-events-none max-w-[270px]">
          {self.dragonBuff && (
            <div
              className={`px-3 py-1.5 rounded-md border text-[11px] font-semibold shadow-lg ${
                self.dragonBuff === 'fire'
                  ? 'bg-red-950/95 border-red-400/75 text-red-100'
                  : self.dragonBuff === 'ice'
                    ? 'bg-sky-950/95 border-sky-400/75 text-sky-100'
                    : 'bg-purple-950/95 border-purple-400/75 text-purple-100'
              }`}
            >
              {self.dragonBuff === 'fire'
                ? 'Alev Ejderi · +%25 Hasar'
                : self.dragonBuff === 'ice'
                  ? 'Buz Ejderi · +%25 Dayanıklılık'
                  : 'Mega Ejder · +%25 Hasar & Dayanıklılık'}{' '}
              <span className="font-mono-nums opacity-90">({formatTime(self.dragonBuffTimer)})</span>
            </div>
          )}
          {self.mobBuffs.map((mb) => (
            <div
              key={mb}
              className="px-2.5 py-1 rounded-md bg-emerald-950/95 border border-emerald-400/55 text-emerald-100 text-[11px] font-semibold shadow"
            >
              {mb === 'frog'
                ? 'Kurbağa · +%5 Dayanıklılık'
                : mb === 'snake'
                  ? 'Yılan · +%8 Hasar'
                  : mb === 'bat'
                    ? 'Yarasa · +%9 Can Çalma'
                    : 'Dinozor · +%20 Hasar & +%5 Can Çalma'}
            </div>
          ))}
          {self.rageTimer > 0 && (
            <div className="px-2.5 py-1 rounded-md bg-rose-950/95 border border-rose-400/65 text-rose-100 text-[11px] font-semibold font-mono-nums shadow">
              Öfke · +%50 Hasar ({self.rageTimer.toFixed(1)}s)
            </div>
          )}
          {self.wolfWAuraTimer > 0 && (
            <div className="px-2.5 py-1 rounded-md bg-red-950/95 border border-red-400/60 text-red-100 text-[11px] font-semibold font-mono-nums shadow">
              Kurt Alanı ({self.wolfWAuraTimer.toFixed(1)}s)
            </div>
          )}
          {self.blooderWTimer > 0 && (
            <div className="px-2.5 py-1 rounded-md bg-rose-950/95 border border-rose-400/60 text-rose-100 text-[11px] font-semibold font-mono-nums shadow">
              Kanlı Deliş · Zırh Delme ({self.blooderWTimer.toFixed(1)}s)
            </div>
          )}
          {self.blooderETimer > 0 && (
            <div className="px-2.5 py-1 rounded-md bg-rose-950/95 border border-rose-400/60 text-rose-100 text-[11px] font-semibold font-mono-nums shadow">
              Kanlı Diken · +%Diken ({self.blooderETimer.toFixed(1)}s)
            </div>
          )}
          {self.slimeWTimer > 0 && (
            <div className="px-2.5 py-1 rounded-md bg-lime-950/95 border border-lime-400/60 text-lime-100 text-[11px] font-semibold font-mono-nums shadow">
              Yuvarlanma 2x Hız ({self.slimeWTimer.toFixed(1)}s)
            </div>
          )}
          {self.wizardWTimer > 0 && (
            <div className="px-2.5 py-1 rounded-md bg-indigo-950/95 border border-indigo-400/60 text-indigo-100 text-[11px] font-semibold font-mono-nums shadow">
              İkili Atış ({self.wizardWTimer.toFixed(1)}s)
            </div>
          )}
          {self.titanBlockCharges > 0 && (
            <div className="px-2.5 py-1 rounded-md bg-sky-950/90 border border-sky-400/65 text-sky-100 text-[11px] font-semibold shadow">
              Blok Kalkanı x{self.titanBlockCharges}
            </div>
          )}
          {self.wizardQReady && (
            <div className="px-2.5 py-1 rounded-md bg-emerald-950/90 border border-emerald-400/65 text-emerald-100 text-[11px] font-semibold shadow">
              Şifa Hazır (Sol Tık)
            </div>
          )}
          {self.blooderQReady && (
            <div className="px-2.5 py-1 rounded-md bg-rose-950/90 border border-rose-400/65 text-rose-100 text-[11px] font-semibold shadow">
              Kızıl Pençe Hazır
            </div>
          )}
          {self.superHealTimer > 0 && (
            <div className="px-2.5 py-1 rounded-md bg-emerald-950/90 border border-emerald-400/65 text-emerald-100 text-[11px] font-semibold font-mono-nums shadow">
              Süper Şifa · +%3/sn ({self.superHealTimer.toFixed(1)}s)
            </div>
          )}
          {self.superMightTimer > 0 && (
            <div className="px-2.5 py-1 rounded-md bg-orange-950/90 border border-orange-400/65 text-orange-100 text-[11px] font-semibold font-mono-nums shadow">
              Kuvvet · +%50 Hasar ({self.superMightTimer.toFixed(1)}s)
            </div>
          )}
          {self.superShieldTimer > 0 && (
            <div className="px-2.5 py-1 rounded-md bg-sky-950/90 border border-sky-400/65 text-sky-100 text-[11px] font-semibold font-mono-nums shadow">
              Kalkan · -%50 Hasar ({self.superShieldTimer.toFixed(1)}s)
            </div>
          )}
          {self.superTerrorTimer > 0 && (
            <div className="px-2.5 py-1 rounded-md bg-rose-950/90 border border-rose-400/65 text-rose-100 text-[11px] font-semibold font-mono-nums shadow">
              Dehşet · +%40 Can Çalma & +%10 Hasar ({self.superTerrorTimer.toFixed(1)}s)
            </div>
          )}
        </div>
      )}

      {/* Kill Feed & Announcements (Top-Left) */}
      <div className="absolute top-3 left-3 z-20 flex flex-col gap-1.5 pointer-events-none max-w-xs">
        {killFeed.map((kf) => (
          <div
            key={kf.id}
            className="px-3 py-1.5 rounded-md hextech-panel text-xs font-semibold shadow"
          >
            <span className={kf.team === 'blue' ? 'text-sky-400' : kf.team === 'red' ? 'text-rose-400' : 'text-[#f6c453]'}>
              {kf.text}
            </span>
          </div>
        ))}
      </div>

      {/* Respawn & Recall Banners */}
      {self && !self.alive && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 z-20 px-5 py-2.5 rounded-lg bg-rose-950/95 border border-rose-500/60 text-rose-100 text-sm font-semibold font-mono-nums shadow-xl">
          Katledildin · Yeniden Doğuş: {self.respawnTimer.toFixed(1)}s
        </div>
      )}
      {self && self.recalling && (
        <div className="absolute bottom-40 left-1/2 -translate-x-1/2 z-20 px-5 py-2 rounded-lg hextech-panel text-sky-300 text-xs font-semibold font-mono-nums">
          Üsse Dönülüyor... {self.recallTimer.toFixed(1)}s
        </div>
      )}
      {shopNotice && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-lg bg-amber-950/95 border border-[#f6c453]/70 text-[#f6c453] text-xs font-semibold shadow-xl">
          Dükkan yalnızca üssünde (base) açılabilir! Üsse dönmek için B&apos;ye bas.
        </div>
      )}

      {/* Bottom-Center Ornate MOBA Command HUD Dock */}
      {self && (
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 max-w-[96vw]">
          {/* Ability & Super Tooltip */}
          {hoveredAbility && (
            <div className="mb-2 mx-auto max-w-md p-3 rounded-lg hextech-panel text-xs">
              <div className="flex items-center justify-between font-bold text-[#f5eedc]">
                <span>
                  {hoveredAbility === 'F'
                    ? `[F] Süper: ${superDef.name}`
                    : `[${hoveredAbility}] ${champDef.abilities[hoveredAbility].name}`}
                </span>
                <span className="text-sky-300 font-mono-nums">
                  {hoveredAbility === 'F'
                    ? `${superDef.cooldown}sn BS`
                    : `Seviye ${self.abilityRanks[hoveredAbility]}/${champDef.abilities[hoveredAbility].maxRank}`}
                </span>
              </div>
              <p className="text-slate-300 mt-1 leading-relaxed">
                {hoveredAbility === 'F'
                  ? superDef.description
                  : champDef.abilities[hoveredAbility].description}
              </p>
            </div>
          )}

          <div className="relative flex flex-wrap md:flex-nowrap items-center gap-3.5 px-4 py-3 rounded-xl hextech-panel">
            {/* Corner gold rivets */}
            <span className="pointer-events-none absolute top-0 left-0 w-2.5 h-2.5 border-t-2 border-l-2 border-[#f6c453] rounded-tl-xl" />
            <span className="pointer-events-none absolute top-0 right-0 w-2.5 h-2.5 border-t-2 border-r-2 border-[#f6c453] rounded-tr-xl" />
            <span className="pointer-events-none absolute bottom-0 left-0 w-2.5 h-2.5 border-b-2 border-l-2 border-[#f6c453] rounded-bl-xl" />
            <span className="pointer-events-none absolute bottom-0 right-0 w-2.5 h-2.5 border-b-2 border-r-2 border-[#f6c453] rounded-br-xl" />

            {/* Champion Crest Portrait + Combat Stats */}
            <div className="flex items-center gap-3 pr-3 border-r border-[#785a28]/40">
              <div className="relative">
                <ChampionCrestIcon championId={self.championId} className="w-14 h-14" />
                <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#090e1a] border border-[#f6c453] flex items-center justify-center text-[11px] font-mono-nums font-bold text-[#f6c453]">
                  {self.level}
                </span>
              </div>

              <div className="text-[11px] font-mono-nums space-y-0.5 text-slate-300 min-w-[104px]">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Hasar</span>
                  <span className="text-[#f6c453] font-semibold">{self.ad}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Zırh</span>
                  <span>{self.armor}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Can Çalma</span>
                  <span className="text-rose-300 font-semibold">{Math.round(self.lifeSteal * 100)}%</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Dayanıklılık</span>
                  <span className="text-sky-300 font-semibold">{Math.round(self.damageReductionPct * 100)}%</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Hız</span>
                  <span>{self.moveSpeed.toFixed(1)}</span>
                </div>
              </div>
            </div>

            {/* Q W E R Abilities + Segmented HP & XP Bars */}
            <div className="flex flex-col gap-2">
              {self.skillPoints > 0 && (
                <div className="text-[11px] font-semibold text-[#f6c453] text-center">
                  +{self.skillPoints} Yetenek Puanı Mevcut (+ tıkla veya Ctrl+Tuş)
                </div>
              )}

              <div className="flex items-center gap-2 justify-center">
                {(['Q', 'W', 'E', 'R'] as const).map((slot) => {
                  const ab = champDef.abilities[slot];
                  const rank = self.abilityRanks[slot];
                  const cd = self.abilityCooldowns[slot];
                  const upgradeable = canUpgradeSlot(slot);

                  return (
                    <div key={slot} className="relative flex flex-col items-center">
                      {upgradeable && (
                        <button
                          onClick={() => send({ type: 'cmd_upgrade', slot })}
                          title={`${ab.name} Yeteneğini Yükselt`}
                          className="mb-1 px-2 py-0.5 rounded bg-[#f6c453] hover:bg-amber-300 text-slate-950 font-bold text-[10px] flex items-center gap-0.5 shadow cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Yükselt</span>
                        </button>
                      )}

                      <button
                        onMouseEnter={() => handleAbilityHover(slot)}
                        onMouseLeave={() => handleAbilityHover(null)}
                        onClick={() => {
                          const mw = rendererRef.current?.mouseWorld ?? { x: self.x, z: self.z };
                          send({ type: 'cmd_cast', slot, tx: mw.x, tz: mw.z });
                          if (slot === 'W' && self.championId === 'slime') {
                            send({ type: 'cmd_steer', tx: mw.x, tz: mw.z });
                          }
                        }}
                        className={`relative w-12 h-12 rounded-lg overflow-hidden flex items-center justify-center transition-all cursor-pointer hextech-slot ${
                          rank === 0
                            ? 'opacity-45'
                            : cd > 0
                              ? 'border-slate-700'
                              : 'border-[#c89b3c] hover:border-[#f6c453]'
                        }`}
                      >
                        <AbilityArtworkIcon slot={slot} color={ab.color} effectTag={ab.effectTag} className="w-9 h-9" />
                        <span className="absolute top-0.5 left-1 text-[10px] font-mono-nums font-bold text-[#f5eedc]">
                          {slot}
                        </span>
                        <span className="absolute bottom-0.5 right-1 text-[9px] text-slate-300 font-mono-nums font-semibold">
                          {rank > 0 ? `${ab.cooldown}s` : '·'}
                        </span>

                        {cd > 0 && (
                          <div className="absolute inset-0 bg-black/78 flex items-center justify-center font-mono-nums font-bold text-sm text-white">
                            {cd.toFixed(1)}
                          </div>
                        )}
                      </button>

                      {/* Rank pips */}
                      <div className="flex items-center gap-0.5 mt-1">
                        {Array.from({ length: ab.maxRank }).map((_, idx) => (
                          <span
                            key={idx}
                            className={`w-1.5 h-1.5 rounded-xs ${
                              idx < rank ? 'bg-[#f6c453]' : 'bg-slate-700'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
                {/* F Süper Slot */}
                {(() => {
                  const hasExecTarget =
                    self.alive &&
                    superDef.id === 'execute' &&
                    self.superCooldown <= 0 &&
                    snapshot.champions.some(
                      (en) =>
                        en.alive &&
                        en.team !== self.team &&
                        en.hp <= en.maxHp * 0.4 &&
                        Math.hypot(en.x - self.x, en.z - self.z) <= 20,
                    );
                  return (
                    <div className="relative flex flex-col items-center pl-2 ml-1 border-l border-[#785a28]/40">
                      <button
                        onMouseEnter={() => handleAbilityHover('F')}
                        onMouseLeave={() => handleAbilityHover(null)}
                        onClick={() => {
                          const mw = rendererRef.current?.mouseWorld ?? { x: self.x, z: self.z };
                          send({ type: 'cmd_super', tx: mw.x, tz: mw.z });
                        }}
                        className={`relative w-12 h-12 rounded-lg overflow-hidden flex items-center justify-center transition-all cursor-pointer hextech-slot ${
                          self.superCooldown > 0
                            ? 'border-slate-700'
                            : hasExecTarget
                              ? 'border-red-500 ring-2 ring-red-500/80 animate-pulse'
                              : 'border-[#f6c453] hover:brightness-110'
                        }`}
                      >
                        <SuperArtworkIcon superId={superDef.id} className="w-10 h-10" />
                        <span className="absolute top-0.5 left-1 text-[10px] font-mono-nums font-bold text-[#f6c453] drop-shadow">
                          F
                        </span>
                        <span className="absolute bottom-0.5 right-1 text-[9px] text-slate-200 font-mono-nums font-semibold drop-shadow">
                          {superDef.cooldown}s
                        </span>
                        {self.superCooldown > 0 && (
                          <div className="absolute inset-0 bg-black/82 flex items-center justify-center font-mono-nums font-bold text-xs text-white">
                            {Math.ceil(self.superCooldown)}
                          </div>
                        )}
                      </button>
                      <span className="mt-1 text-[9px] font-semibold text-[#f6c453] truncate max-w-[54px]">
                        {superDef.name}
                      </span>
                    </div>
                  );
                })()}
              </div>

              {/* Segmented HP & XP Bars */}
              <div className="space-y-1.5 min-w-[244px]">
                <div className="relative h-5 rounded-sm bg-[#060912] border border-[#785a28]/70 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-b from-emerald-400 to-emerald-600 transition-all duration-100"
                    style={{ width: `${Math.max(0, Math.min(100, (self.hp / Math.max(1, self.maxHp)) * 100))}%` }}
                  />
                  <div className="absolute inset-0 hp-segments pointer-events-none" />
                  <div className="absolute inset-0 flex items-center justify-center text-[11px] font-mono-nums font-bold text-white drop-shadow">
                    {self.hp} / {self.maxHp} {self.shield > 0 ? `(+${self.shield})` : ''}
                  </div>
                </div>
                <div className="h-2 rounded-sm bg-[#060912] overflow-hidden border border-[#785a28]/30">
                  <div
                    className="h-full bg-gradient-to-r from-amber-600 to-[#f6c453] transition-all duration-200"
                    style={{ width: `${Math.min(100, Math.floor((self.xp / Math.max(1, self.xpToNext)) * 100))}%` }}
                  />
                </div>
              </div>
            </div>

            {/* 6 Item Slots + Gold + Recall */}
            <div className="flex flex-col gap-2 pl-3 border-l border-[#785a28]/40">
              <div className="grid grid-cols-3 gap-1.5">
                {self.items.map((itemId, idx) => {
                  const item = itemId ? ITEMS[itemId] : null;
                  const count = self.itemCounts?.[idx] ?? (itemId ? 1 : 0);
                  const cd = self.itemCooldowns[idx];
                  const isDragSource = dragFromSlot === idx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      draggable={Boolean(item)}
                      onDragStart={(e) => {
                        if (!item) return;
                        justDraggedRef.current = true;
                        setDragFromSlot(idx);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(idx));
                      }}
                      onDragOver={(e) => {
                        if (dragFromSlot !== null) e.preventDefault();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const fromStr = e.dataTransfer.getData('text/plain');
                        const from = fromStr !== '' ? Number(fromStr) : dragFromSlot;
                        if (from !== null && !Number.isNaN(from) && from !== idx) {
                          send({ type: 'cmd_swap_items', fromSlot: from, toSlot: idx });
                        }
                        setDragFromSlot(null);
                        window.setTimeout(() => {
                          justDraggedRef.current = false;
                        }, 60);
                      }}
                      onDragEnd={() => {
                        setDragFromSlot(null);
                        window.setTimeout(() => {
                          justDraggedRef.current = false;
                        }, 60);
                      }}
                      onClick={() => {
                        if (justDraggedRef.current || !item || !item.active) return;
                        const mw = rendererRef.current?.mouseWorld ?? { x: self.x, z: self.z };
                        send({ type: 'cmd_use_item', slotIndex: idx, tx: mw.x, tz: mw.z });
                      }}
                      title={
                        item
                          ? `${item.name}${count > 1 ? ` (x${count})` : ''}: ${item.summary}${item.active ? ` [${idx + 1} tuşuyla kullan]` : ''} · Sürükleyerek yer değiştir`
                          : `Eşya Yuvası ${idx + 1} (Sürükleyip bırak)`
                      }
                      className={`relative w-10 h-10 rounded-md overflow-hidden flex items-center justify-center hextech-slot ${
                        isDragSource ? 'opacity-50 ring-2 ring-[#f6c453]' : ''
                      } ${
                        item
                          ? item.active
                            ? 'border-[#c89b3c] hover:border-[#f6c453] cursor-pointer'
                            : 'cursor-grab'
                          : 'text-slate-600'
                      }`}
                    >
                      {item && itemId ? (
                        <ItemArtworkIcon itemId={itemId} className="w-10 h-10" />
                      ) : (
                        <span className="text-[10px] font-mono-nums text-slate-600">{idx + 1}</span>
                      )}
                      <span className="absolute top-0.5 left-1 text-[8px] font-mono-nums font-bold text-[#f5eedc] drop-shadow">
                        {idx + 1}
                      </span>
                      {count > 1 && (
                        <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/85 border border-[#f6c453]/60 text-[9px] font-mono-nums font-bold text-[#f6c453] leading-tight">
                          {count}x
                        </span>
                      )}
                      {cd > 0 && (
                        <div className="absolute inset-0 bg-black/78 flex items-center justify-center font-mono-nums text-[10px] font-bold text-white">
                          {Math.ceil(cd)}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={toggleShop}
                  title={atBase ? 'Dükkanı Aç (P)' : 'Dükkan sadece üssünde (base) açılır'}
                  className="flex-1 px-2.5 py-1.5 rounded hextech-slot hover:border-[#f6c453] text-[#f6c453] font-mono-nums font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Coins className="w-3.5 h-3.5" />
                  <span>{self.gold}</span>
                </button>
                <button
                  onClick={() => send({ type: 'cmd_recall' })}
                  title="Üsse Dön (B)"
                  className="px-2.5 py-1.5 rounded hextech-slot hover:border-sky-400 text-sky-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Home className="w-3.5 h-3.5" />
                  <span>B</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom-Right Interactive Minimap */}
      <div className="absolute bottom-3 right-3 z-20 hidden sm:block">
        <Minimap
          initialSnapshot={initialSnapshot}
          subscribeSnapshot={subscribeSnapshot}
          selfId={selfId}
          onMapCommand={handleMapCommand}
        />
      </div>

      {/* Item Shop Modal (Base Only) */}
      {shopOpen && self && atBase && (
        <ShopModal
          self={self}
          atBase={atBase}
          onBuy={(itemId: ItemId) => send({ type: 'cmd_buy', itemId })}
          onSell={(slotIndex) => send({ type: 'cmd_sell', slotIndex })}
          onSwap={(fromSlot, toSlot) => send({ type: 'cmd_swap_items', fromSlot, toSlot })}
          onClose={() => setShopOpen(false)}
        />
      )}

      {/* Scoreboard Overlay (Tab) */}
      {scoreboardOpen && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 pointer-events-none p-4">
          <div className="w-full max-w-3xl hextech-panel rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#785a28]/40 pb-2">
              <span className="font-display font-bold text-lg text-[#f5eedc]">Skor Tablosu</span>
              <span className="font-mono-nums text-xs text-slate-300">
                Mavi {snapshot.blueKills} - {snapshot.redKills} Kırmızı · {formatTime(snapshot.matchTime)}
              </span>
            </div>

            {(['blue', 'red'] as const).map((team) => (
              <div key={team} className="space-y-1.5">
                <div className={`text-xs font-bold ${team === 'blue' ? 'text-sky-400' : 'text-rose-400'}`}>
                  {team === 'blue' ? 'Mavi Takım' : 'Kırmızı Takım'}
                </div>
                {snapshot.champions
                  .filter((c) => c.team === team)
                  .map((c) => (
                    <div
                      key={c.id}
                      className="flex items-center justify-between px-3 py-2 rounded-lg hextech-slot text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-[185px]">
                        <ChampionCrestIcon championId={c.championId} className="w-7 h-7" />
                        <span className="font-mono-nums text-[#f6c453] font-bold">Sv {c.level}</span>
                        <span className="font-semibold text-white flex items-center gap-1.5">
                          <span>{c.name}</span>
                          {c.isBot && c.botDifficulty && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                c.botDifficulty === 'easy'
                                  ? 'bg-emerald-950/70 border border-emerald-500/50 text-emerald-300'
                                  : c.botDifficulty === 'medium'
                                  ? 'bg-amber-950/70 border border-amber-500/50 text-amber-300'
                                  : 'bg-rose-950/70 border border-rose-500/50 text-rose-300'
                              }`}
                            >
                              {c.botDifficulty === 'easy' ? 'Kötü' : c.botDifficulty === 'medium' ? 'Orta' : 'İyi'}
                            </span>
                          )}
                        </span>
                      </div>
                      <div className="font-mono-nums text-slate-300">
                        {c.kills}/{c.deaths}/{c.assists} KDA · {c.cs} CS
                      </div>
                      <div className="flex items-center gap-1">
                        {c.items.map((it, idx) => (
                          <span key={idx} className="w-6 h-6 rounded hextech-slot flex items-center justify-center">
                            {it ? <ItemArtworkIcon itemId={it} className="w-6 h-6" /> : <span className="text-[10px] text-slate-600">·</span>}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Victory / Defeat Modal (appears after giant Nexus sphere explosion animation) */}
      {showEndModal && snapshot.status === 'ended' && snapshot.winner && (() => {
        const isVictory = Boolean(self && snapshot.winner === self.team);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="max-w-md w-full hextech-panel rounded-2xl p-8 text-center space-y-5">
              <Trophy
                className={`w-14 h-14 mx-auto ${
                  isVictory ? 'text-[#f6c453]' : 'text-rose-400'
                }`}
              />
              <div>
                <h2
                  className={`font-display text-3xl font-bold ${
                    isVictory ? 'text-[#f6c453]' : 'text-rose-400'
                  }`}
                >
                  {isVictory ? 'ZAFER!' : 'KAYIP!'}
                </h2>
                <p className="text-sm text-slate-300 mt-1">
                  {snapshot.endReason === 'surrender'
                    ? `${snapshot.winner === 'blue' ? 'Kırmızı Takım' : 'Mavi Takım'} teslim oldu · ${snapshot.winner === 'blue' ? 'Mavi Takım' : 'Kırmızı Takım'} kazandı!`
                    : `${snapshot.winner === 'blue' ? 'Mavi Takım' : 'Kırmızı Takım'} rakip Nexus'u yıktı!`}
                </p>
              </div>
              {self && (
                <div className="py-3 px-4 rounded-lg hextech-slot font-mono-nums text-sm text-slate-200">
                  Skorun: {self.kills} / {self.deaths} / {self.assists} · {self.cs} CS · Sv {self.level}
                </div>
              )}
              <button
                onClick={onExitMatch}
                className="w-full py-3 rounded-lg bg-[#c89b3c] hover:bg-[#dfb04d] text-slate-950 font-bold text-sm transition-colors cursor-pointer"
              >
                Lobiye Dön
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

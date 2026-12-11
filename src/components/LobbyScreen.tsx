import React, { useState } from 'react';
import {
  Bot,
  BookOpen,
  Check,
  Compass,
  Copy,
  Link2,
  Play,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Swords,
  Users,
  Wifi,
  Zap,
} from 'lucide-react';
import arenaBackdropImg from '../assets/images/mobalo_arena_backdrop_1796754318005.jpg';
import hextechCrestImg from '../assets/images/mobalo_hextech_crest_1796754317974.jpg';
import playModeArenaImg from '../assets/images/mobalo_play_mode_arena_1796754318176.jpg';
import { CHAMPIONS, CHAMPION_LIST, SUPERS, SUPER_LIST, TIMED_MONSTERS } from '../shared/gameData.ts';
import type {
  AbilitySlot,
  BotDifficultySetting,
  ChampionId,
  RoomLobbyState,
  RoomSummary,
  SuperId,
  Team,
  TeamPreference,
} from '../shared/types.ts';
import { ChampionPreview3D } from './ChampionPreview3D.tsx';
import { AbilityArtworkIcon, ChampionCrestIcon, SuperArtworkIcon } from './GameIcons.tsx';

interface LobbyScreenProps {
  connected: boolean;
  pingMs: number | null;
  selfId: string;
  rooms: RoomSummary[];
  currentLobby: RoomLobbyState | null;
  errorMsg: string | null;
  onRefreshRooms: () => void;
  onQuickBotStart: (
    playerName: string,
    mode: '3v3',
    championId: ChampionId,
    superId: SuperId,
    teamPreference: TeamPreference,
    allyBotDifficulty: BotDifficultySetting,
    enemyBotDifficulty: BotDifficultySetting,
  ) => void;
  onQuickMultiplayerMatch: (playerName: string, championId: ChampionId, superId: SuperId) => void;
  onCreateMultiplayerRoom: (
    playerName: string,
    roomName: string,
    mode: '3v3',
    fillWithBots: boolean,
    championId: ChampionId,
    superId: SuperId,
    botDifficulty: BotDifficultySetting,
  ) => void;
  onJoinRoom: (roomId: string, playerName: string, championId: ChampionId, superId: SuperId) => void;
  onLeaveRoom: () => void;
  onSelectChampion: (championId: ChampionId) => void;
  onSelectSuper: (superId: SuperId) => void;
  onSwitchTeam: (team: Team) => void;
  onSetBotDifficulty: (scope: 'all' | Team, difficulty: BotDifficultySetting) => void;
  onSetBotSlot: (
    team: Team,
    slotIndex: number,
    opts: { difficulty?: BotDifficultySetting; championId?: ChampionId | 'random' },
  ) => void;
  onToggleReady: () => void;
  onStartMatch: () => void;
  onSendLobbyChat: (text: string) => void;
}

type ClientTab = 'play' | 'champions' | 'guide';
type PlayModePane = 'solo' | 'multi';

function formatClockTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const DIFF_LABELS: Record<BotDifficultySetting, string> = {
  easy: 'Kötü',
  medium: 'Orta',
  hard: 'İyi',
  random: 'Rastgele',
};

const DIFF_SHORT_LABELS: Record<BotDifficultySetting, string> = {
  easy: 'Kötü',
  medium: 'Orta',
  hard: 'İyi',
  random: 'Rast.',
};

function diffActiveClass(d: BotDifficultySetting): string {
  if (d === 'easy') return 'bg-emerald-700/80 border-emerald-300 text-white';
  if (d === 'medium') return 'bg-amber-600/80 border-amber-300 text-white';
  if (d === 'hard') return 'bg-rose-700/80 border-rose-300 text-white';
  return 'bg-purple-700/80 border-purple-300 text-white';
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  connected,
  pingMs,
  selfId,
  rooms,
  currentLobby,
  errorMsg,
  onRefreshRooms,
  onQuickBotStart,
  onQuickMultiplayerMatch,
  onCreateMultiplayerRoom,
  onJoinRoom,
  onLeaveRoom,
  onSelectChampion,
  onSelectSuper,
  onSwitchTeam,
  onSetBotDifficulty,
  onSetBotSlot,
  onToggleReady,
  onStartMatch,
  onSendLobbyChat,
}) => {
  const [clientTab, setClientTab] = useState<ClientTab>('play');
  const [playPane, setPlayPane] = useState<PlayModePane>('solo');
  const [playerName, setPlayerName] = useState('Sihirdar');
  const [roomName, setRoomName] = useState('Mobalo Arenası');
  const [joinCode, setJoinCode] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const mode = '3v3' as const;
  const [fillWithBots, setFillWithBots] = useState(true);
  const [selectedChamp, setSelectedChamp] = useState<ChampionId>('wolf');
  const [selectedSuper, setSelectedSuper] = useState<SuperId>('heal');
  const [inspectedAbility, setInspectedAbility] = useState<AbilitySlot>('Q');
  const [previewTeam, setPreviewTeam] = useState<Team>('blue');

  // Resilient image fallback flags
  const [bgImgError, setBgImgError] = useState(false);
  const [crestImgError, setCrestImgError] = useState(false);
  const [modeImgError, setModeImgError] = useState(false);

  // Singleplayer Quick Match settings
  const [quickTeam, setQuickTeam] = useState<TeamPreference>('random');
  const [botDiffMode, setBotDiffMode] = useState<'uniform' | 'separate'>('uniform');
  const [uniformBotDiff, setUniformBotDiff] = useState<BotDifficultySetting>('medium');
  const [allyBotDiff, setAllyBotDiff] = useState<BotDifficultySetting>('medium');
  const [enemyBotDiff, setEnemyBotDiff] = useState<BotDifficultySetting>('medium');
  const [mpBotDiff, setMpBotDiff] = useState<BotDifficultySetting>('medium');

  const activeChampId = currentLobby
    ? currentLobby.players.find((p) => p.id === selfId)?.championId ?? selectedChamp
    : selectedChamp;
  const activeSuperId: SuperId = currentLobby
    ? currentLobby.players.find((p) => p.id === selfId)?.superId ?? selectedSuper
    : selectedSuper;
  const champDef = CHAMPIONS[activeChampId];
  const superDef = SUPERS[activeSuperId];

  const handlePickChamp = (id: ChampionId) => {
    setSelectedChamp(id);
    if (currentLobby) {
      onSelectChampion(id);
    }
  };

  const handlePickSuper = (id: SuperId) => {
    setSelectedSuper(id);
    if (currentLobby) {
      onSelectSuper(id);
    }
  };

  const handleCopy = async (kind: 'code' | 'link', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // Fallback ignored if clipboard permission denied
    }
  };

  const BackdropLayer = (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-gradient-to-br from-[#071a30] via-[#0c2d48] to-[#061526]">
      {!bgImgError && (
        <img
          src={arenaBackdropImg}
          alt="Mobalo 3v3 Arena Manzarası"
          referrerPolicy="no-referrer"
          onError={() => setBgImgError(true)}
          className="w-full h-full object-cover object-center opacity-42 scale-[1.02]"
        />
      )}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at 50% 18%, rgba(14, 165, 233, 0.22) 0%, rgba(7, 26, 48, 0.72) 60%, rgba(5, 17, 32, 0.92) 100%)',
        }}
      />
    </div>
  );

  const CrestBadge = (
    <div className="w-9 h-9 rounded-full overflow-hidden border-2 border-[#c8aa6e] bg-[#0a233f] shrink-0 shadow-md flex items-center justify-center">
      {!crestImgError ? (
        <img
          src={hextechCrestImg}
          alt="Mobalo Sihirdar Arması"
          referrerPolicy="no-referrer"
          onError={() => setCrestImgError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <Shield className="w-4 h-4 text-[#0ac8b9]" />
      )}
    </div>
  );

  // =========================================================================
  // IN-ROOM LOBBY (League of Legends Custom Match / Champion Select Layout)
  // =========================================================================
  if (currentLobby) {
    const selfPlayer = currentLobby.players.find((p) => p.id === selfId);
    const blueTeam = currentLobby.players.filter((p) => p.team === 'blue');
    const redTeam = currentLobby.players.filter((p) => p.team === 'red');
    const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${currentLobby.roomCode}`;
    const selfTeam: Team = selfPlayer?.team ?? 'blue';

    return (
      <div className="relative w-full h-full text-[#f0e6d2] flex flex-col overflow-hidden">
        {BackdropLayer}

        {/* Top LoL Client Room Header */}
        <header className="relative z-10 lol-client-bar px-5 py-3 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            {CrestBadge}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-lg sm:text-xl font-bold text-[#f0e6d2] truncate">
                  {currentLobby.name}
                </h1>
                <button
                  onClick={() => handleCopy('code', currentLobby.roomCode)}
                  title="Oda Kodunu Kopyala"
                  className="px-2.5 py-1 rounded lol-slot hover:border-[#f6c453] text-xs font-mono-nums font-bold text-[#f6c453] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedType === 'code' ? 'Kopyalandı!' : currentLobby.roomCode}</span>
                </button>
                <button
                  onClick={() => handleCopy('link', inviteUrl)}
                  title="Davet Linkini Kopyala"
                  className="px-2.5 py-1 rounded lol-slot hover:border-[#0ac8b9] text-xs font-semibold text-[#5eead4] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{copiedType === 'link' ? 'Link Kopyalandı!' : 'Davet Linki'}</span>
                </button>
              </div>
              <div className="text-xs text-sky-200/80 mt-0.5 flex items-center gap-2">
                <span>{currentLobby.mode} Arena</span>
                <span aria-hidden="true">·</span>
                <span>{currentLobby.fillWithBots ? 'Boş slotlar botlarla tamamlanır' : 'Sadece gerçek oyuncular'}</span>
                {pingMs !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-nums text-emerald-300">{pingMs} ms</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={onLeaveRoom}
              className="px-4 py-2 text-xs font-semibold rounded lol-slot hover:border-[#c8aa6e] text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              Odadan Ayrıl
            </button>
            {selfPlayer?.isHost ? (
              <button
                onClick={onStartMatch}
                className="px-6 py-2.5 text-xs font-bold tracking-wide rounded lol-play-btn flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>MAÇI BAŞLAT</span>
              </button>
            ) : (
              <button
                onClick={onToggleReady}
                className={`px-6 py-2.5 text-xs font-bold tracking-wide rounded transition-colors flex items-center gap-2 cursor-pointer whitespace-nowrap ${
                  selfPlayer?.ready
                    ? 'bg-emerald-600 border border-emerald-300 text-white hover:bg-emerald-500'
                    : 'lol-play-btn'
                }`}
              >
                <Check className="w-4 h-4" />
                <span>{selfPlayer?.ready ? 'HAZIRIM' : 'HAZIR OL'}</span>
              </button>
            )}
          </div>
        </header>

        {/* Scrollable Content */}
        <div className="relative z-10 flex-1 min-h-0 overflow-y-auto">
          <div className="max-w-[1440px] mx-auto px-5 py-5 flex flex-col gap-5">
            {errorMsg && (
              <div className="px-4 py-2.5 rounded-lg bg-rose-950/85 border border-rose-400/50 text-rose-100 text-xs font-medium">
                {errorMsg}
              </div>
            )}
            {/* Host Bot Difficulty Bar */}
            {selfPlayer?.isHost && currentLobby.fillWithBots && (() => {
              const blueSlots = currentLobby.botSlots?.blue ?? [];
              const redSlots = currentLobby.botSlots?.red ?? [];
              const blueUniform = (d: BotDifficultySetting) =>
                blueSlots.length > 0
                  ? blueSlots.every((s) => s.difficulty === d)
                  : currentLobby.blueBotDifficulty === d;
              const redUniform = (d: BotDifficultySetting) =>
                redSlots.length > 0
                  ? redSlots.every((s) => s.difficulty === d)
                  : currentLobby.redBotDifficulty === d;

              return (
                <div className="lol-panel rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#f0e6d2]">
                    <Bot className="w-4 h-4 text-[#0ac8b9]" />
                    <span>Oda Bot Seviyesi</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sky-200/75">Tümü:</span>
                      {(['easy', 'medium', 'hard', 'random'] as const).map((d) => {
                        const active = blueUniform(d) && redUniform(d);
                        return (
                          <button
                            key={d}
                            type="button"
                            onClick={() => onSetBotDifficulty('all', d)}
                            className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#0ac8b9]/30 border-[#0ac8b9] text-white'
                                : 'lol-slot text-slate-200 hover:border-[#c8aa6e] hover:text-[#f6c453]'
                            }`}
                          >
                            {DIFF_SHORT_LABELS[d]}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sky-300">Mavi:</span>
                      {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => onSetBotDifficulty('blue', d)}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer transition-colors ${
                            blueUniform(d)
                              ? 'bg-sky-700/75 border-sky-300 text-white'
                              : 'lol-slot text-slate-300 hover:text-white'
                          }`}
                        >
                          {DIFF_SHORT_LABELS[d]}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-rose-300">Kırmızı:</span>
                      {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => onSetBotDifficulty('red', d)}
                          className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer transition-colors ${
                            redUniform(d)
                              ? 'bg-rose-700/75 border-rose-300 text-white'
                              : 'lol-slot text-slate-300 hover:text-white'
                          }`}
                        >
                          {DIFF_SHORT_LABELS[d]}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* 3-Column League Draft Room */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* BLUE TEAM COLUMN */}
              <section className="lg:col-span-3 lol-panel rounded-lg p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between border-b border-sky-400/25 pb-2.5">
                  <h2 className="font-display text-base font-bold text-sky-300">
                    Mavi Takım ({blueTeam.length}/3)
                  </h2>
                  <button
                    onClick={() => onSwitchTeam('blue')}
                    className="text-xs font-semibold text-[#0ac8b9] hover:text-white transition-colors cursor-pointer"
                  >
                    Takıma Geç
                  </button>
                </div>

                <div className="space-y-2.5">
                  {Array.from({ length: 3 }).map((_, idx) => {
                    const p = blueTeam[idx];
                    if (p) {
                      return (
                        <div
                          key={p.id}
                          className={`flex items-center justify-between px-3 py-2.5 rounded-lg border ${
                            p.id === selfId
                              ? 'bg-sky-900/45 border-[#c8aa6e]'
                              : 'lol-slot border-sky-500/30'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ChampionCrestIcon championId={p.championId} className="w-10 h-10 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-white truncate">
                                {p.name} {p.id === selfId ? '(Sen)' : ''}
                              </div>
                              <div className="text-xs text-sky-200/75 truncate">
                                {CHAMPIONS[p.championId].name} · {SUPERS[p.superId || 'heal'].name}
                                {p.isBot && p.botDifficulty ? ` · ${DIFF_LABELS[p.botDifficulty]}` : ''}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-semibold shrink-0 ${
                              p.isHost ? 'text-[#f6c453]' : p.ready ? 'text-emerald-300' : 'text-slate-400'
                            }`}
                          >
                            {p.isHost ? 'Kurucu' : p.ready ? 'Hazır' : 'Bekliyor'}
                          </span>
                        </div>
                      );
                    }

                    if (!currentLobby.fillWithBots) {
                      return (
                        <div
                          key={`empty-blue-${idx}`}
                          className="px-3 py-3 rounded-lg lol-slot border-dashed text-center text-xs text-sky-200/50"
                        >
                          Slot #{idx + 1} · Oyuncu Bekleniyor
                        </div>
                      );
                    }

                    const slotCfg = currentLobby.botSlots?.blue?.[idx];
                    const slotDiff = slotCfg?.difficulty ?? currentLobby.blueBotDifficulty ?? 'medium';
                    const slotChamp = slotCfg?.championId ?? 'random';
                    return (
                      <div
                        key={`bot-blue-${idx}`}
                        className="flex flex-col gap-2 px-3 py-2.5 rounded-lg lol-slot border-sky-500/25"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {slotChamp !== 'random' ? (
                              <ChampionCrestIcon championId={slotChamp} className="w-9 h-9 shrink-0" />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-sky-900/60 border border-sky-400/50 flex items-center justify-center text-sky-300 shrink-0">
                                <Bot className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-sky-100 truncate">Mavi Bot #{idx + 1}</div>
                              <div className="text-[11px] text-sky-200/70 truncate">
                                {DIFF_LABELS[slotDiff]} · {slotChamp === 'random' ? 'Rastgele' : CHAMPIONS[slotChamp].name}
                              </div>
                            </div>
                          </div>
                          {selfPlayer?.isHost && (
                            <select
                              aria-label={`Mavi Bot ${idx + 1} Şampiyonu`}
                              value={slotChamp}
                              onChange={(e) =>
                                onSetBotSlot('blue', idx, { championId: e.target.value as ChampionId | 'random' })
                              }
                              className="px-2 py-1 rounded text-[11px] bg-[#071c33] border border-sky-400/35 text-sky-100 focus:outline-none focus:border-[#0ac8b9] cursor-pointer"
                            >
                              <option value="random">Rastgele</option>
                              {CHAMPION_LIST.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        {selfPlayer?.isHost && (
                          <div className="grid grid-cols-4 gap-1">
                            {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                              <button
                                key={d}
                                type="button"
                                onClick={() => onSetBotSlot('blue', idx, { difficulty: d })}
                                className={`py-1 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                                  slotDiff === d
                                    ? diffActiveClass(d)
                                    : 'bg-[#081d34]/70 border-sky-400/20 text-sky-200/75 hover:text-white'
                                }`}
                              >
                                {DIFF_SHORT_LABELS[d]}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* CENTER: 3D STAGE + CHAMPION LOCK-IN + ROOM CHAT */}
              <section className="lg:col-span-6 flex flex-col gap-4">
                <div className="lol-panel rounded-lg p-4 flex flex-col gap-4">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                    <div className="sm:col-span-5">
                      <ChampionPreview3D championId={activeChampId} team={selfTeam} heightClass="h-48" />
                    </div>
                    <div className="sm:col-span-7 space-y-2.5">
                      <div className="flex items-center gap-3">
                        <ChampionCrestIcon championId={champDef.id} className="w-12 h-12 shrink-0" />
                        <div>
                          <h3 className="font-display text-xl font-bold text-[#f0e6d2]">
                            {champDef.name} — {champDef.title}
                          </h3>
                          <div className="text-xs text-sky-200/75">
                            {champDef.role} · {champDef.attackType === 'melee' ? 'Yakın Dövüş' : champDef.attackType === 'hybrid' ? 'Yakın / Uzak' : 'Uzak Menzil'} · Zorluk: {champDef.difficulty}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-2 text-xs font-mono-nums">
                        <div className="px-2.5 py-1.5 rounded lol-slot text-center">
                          <div className="text-[10px] text-sky-200/65">Can</div>
                          <div className="font-bold text-white">{champDef.baseStats.maxHp}</div>
                        </div>
                        <div className="px-2.5 py-1.5 rounded lol-slot text-center">
                          <div className="text-[10px] text-sky-200/65">Hasar</div>
                          <div className="font-bold text-white">{champDef.baseStats.ad}</div>
                        </div>
                        <div className="px-2.5 py-1.5 rounded lol-slot text-center">
                          <div className="text-[10px] text-sky-200/65">Zırh</div>
                          <div className="font-bold text-white">{champDef.baseStats.armor}</div>
                        </div>
                        <div className="px-2.5 py-1.5 rounded lol-slot text-center">
                          <div className="text-[10px] text-sky-200/65">Menzil</div>
                          <div className="font-bold text-white">{champDef.baseStats.attackRange}</div>
                        </div>
                      </div>

                      {/* Compact Q W E R switcher */}
                      <div className="space-y-2">
                        <div className="grid grid-cols-4 gap-1.5">
                          {(['Q', 'W', 'E', 'R'] as const).map((slot) => {
                            const ab = champDef.abilities[slot];
                            const active = inspectedAbility === slot;
                            return (
                              <button
                                key={slot}
                                type="button"
                                onClick={() => setInspectedAbility(slot)}
                                className={`p-1.5 rounded flex items-center justify-center gap-1.5 border transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#12365c] border-[#0ac8b9]'
                                    : 'lol-slot hover:border-[#c8aa6e]'
                                }`}
                              >
                                <AbilityArtworkIcon slot={slot} color={ab.color} effectTag={ab.effectTag} className="w-6 h-6" />
                                <span className="text-xs font-mono-nums font-bold text-[#f0e6d2]">{slot}</span>
                              </button>
                            );
                          })}
                        </div>
                        <div className="px-3 py-2 rounded lol-slot text-xs">
                          <div className="font-bold text-[#f6c453]">
                            {inspectedAbility} · {champDef.abilities[inspectedAbility].name}
                            {inspectedAbility === 'R' ? ' (Ulti · Sv 6/12/18)' : ''}
                          </div>
                          <p className="text-sky-100/80 text-[11px] mt-0.5 leading-relaxed">
                            {champDef.abilities[inspectedAbility].description}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Champion Grid */}
                  <div>
                    <div className="text-xs font-semibold text-sky-200/80 mb-2">Şampiyonunu Seç</div>
                    <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                      {CHAMPION_LIST.map((c) => {
                        const isSelected = c.id === activeChampId;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => handlePickChamp(c.id)}
                            className={`p-2 rounded-lg flex flex-col items-center gap-1.5 border transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-[#153e66] border-[#f6c453] shadow-lg ring-1 ring-[#0ac8b9]'
                                : 'lol-slot hover:border-[#c8aa6e]'
                            }`}
                          >
                            <ChampionCrestIcon championId={c.id} className="w-10 h-10" />
                            <span className="font-display text-[11px] font-bold text-[#f0e6d2] truncate w-full text-center">
                              {c.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Süper Selection */}
                  <div>
                    <div className="flex items-center justify-between text-xs mb-2">
                      <span className="font-semibold text-sky-200/80">Süper Büyüsü [F Tuşu]</span>
                      <span className="text-[#0ac8b9] font-semibold">
                        {superDef.name} · {superDef.cooldown}sn
                      </span>
                    </div>
                    <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                      {SUPER_LIST.map((sup) => {
                        const active = sup.id === activeSuperId;
                        return (
                          <button
                            key={sup.id}
                            type="button"
                            title={`${sup.name} (${sup.cooldown}sn): ${sup.description}`}
                            onClick={() => handlePickSuper(sup.id)}
                            className={`p-2 rounded-lg flex flex-col items-center gap-1 border transition-all cursor-pointer ${
                              active
                                ? 'bg-[#153e66] border-[#0ac8b9] ring-1 ring-[#f6c453]'
                                : 'lol-slot hover:border-[#c8aa6e]'
                            }`}
                          >
                            <SuperArtworkIcon superId={sup.id} className="w-8 h-8" />
                            <span className="text-[10px] font-semibold text-[#f0e6d2] truncate w-full text-center">
                              {sup.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Room Chat */}
                <div className="lol-panel rounded-lg p-4 flex flex-col gap-2.5">
                  <div className="text-xs font-semibold text-sky-200/85">Oda Sohbeti</div>
                  <div className="max-h-28 overflow-y-auto space-y-1.5 text-xs pr-1">
                    {currentLobby.chat.length === 0 ? (
                      <div className="text-sky-200/50">Takım arkadaşlarınla sohbet et veya davet linkini paylaş.</div>
                    ) : (
                      currentLobby.chat.map((c) => (
                        <div key={c.id} className="flex items-baseline gap-2">
                          <span className={`font-semibold shrink-0 ${c.team === 'blue' ? 'text-sky-300' : 'text-rose-300'}`}>
                            {c.senderName}:
                          </span>
                          <span className="text-slate-100 break-words">{c.text}</span>
                        </div>
                      ))
                    )}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!chatInput.trim()) return;
                      onSendLobbyChat(chatInput);
                      setChatInput('');
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      maxLength={140}
                      placeholder="Mesaj yaz..."
                      className="flex-1 px-3 py-1.5 text-xs rounded lol-slot text-white focus:outline-none focus:border-[#0ac8b9]"
                    />
                    <button
                      type="submit"
                      className="px-4 py-1.5 rounded lol-gold-btn text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Gönder</span>
                    </button>
                  </form>
                </div>
              </section>

              {/* RED TEAM COLUMN */}
              <section className="lg:col-span-3 lol-panel rounded-lg p-4 flex flex-col gap-3">
                <div className="flex items-center justify-between border-b border-rose-400/25 pb-2.5">
                  <h2 className="font-display text-base font-bold text-rose-300">
                    Kırmızı Takım ({redTeam.length}/3)
                  </h2>
                  <button
                    onClick={() => onSwitchTeam('red')}
                    className="text-xs font-semibold text-[#0ac8b9] hover:text-white transition-colors cursor-pointer"
                  >
                    Takıma Geç
                  </button>
                </div>

                <div className="space-y-2.5">
                  {Array.from({ length: 3 }).map((_, idx) => {
                    const p = redTeam[idx];
                    if (p) {
                      return (
                        <div
                          key={p.id}
                          className={`flex items-center justify-between px-3 py-2.5 rounded-lg border ${
                            p.id === selfId
                              ? 'bg-rose-900/45 border-[#c8aa6e]'
                              : 'lol-slot border-rose-500/30'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <ChampionCrestIcon championId={p.championId} className="w-10 h-10 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-white truncate">
                                {p.name} {p.id === selfId ? '(Sen)' : ''}
                              </div>
                              <div className="text-xs text-rose-200/75 truncate">
                                {CHAMPIONS[p.championId].name} · {SUPERS[p.superId || 'heal'].name}
                                {p.isBot && p.botDifficulty ? ` · ${DIFF_LABELS[p.botDifficulty]}` : ''}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-semibold shrink-0 ${
                              p.isHost ? 'text-[#f6c453]' : p.ready ? 'text-emerald-300' : 'text-slate-400'
                            }`}
                          >
                            {p.isHost ? 'Kurucu' : p.ready ? 'Hazır' : 'Bekliyor'}
                          </span>
                        </div>
                      );
                    }

                    if (!currentLobby.fillWithBots) {
                      return (
                        <div
                          key={`empty-red-${idx}`}
                          className="px-3 py-3 rounded-lg lol-slot border-dashed text-center text-xs text-rose-200/50"
                        >
                          Slot #{idx + 1} · Oyuncu Bekleniyor
                        </div>
                      );
                    }

                    const slotCfg = currentLobby.botSlots?.red?.[idx];
                    const slotDiff = slotCfg?.difficulty ?? currentLobby.redBotDifficulty ?? 'medium';
                    const slotChamp = slotCfg?.championId ?? 'random';
                    return (
                      <div
                        key={`bot-red-${idx}`}
                        className="flex flex-col gap-2 px-3 py-2.5 rounded-lg lol-slot border-rose-500/25"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {slotChamp !== 'random' ? (
                              <ChampionCrestIcon championId={slotChamp} className="w-9 h-9 shrink-0" />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-rose-900/60 border border-rose-400/50 flex items-center justify-center text-rose-300 shrink-0">
                                <Bot className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-rose-100 truncate">Kırmızı Bot #{idx + 1}</div>
                              <div className="text-[11px] text-rose-200/70 truncate">
                                {DIFF_LABELS[slotDiff]} · {slotChamp === 'random' ? 'Rastgele' : CHAMPIONS[slotChamp].name}
                              </div>
                            </div>
                          </div>
                          {selfPlayer?.isHost && (
                            <select
                              aria-label={`Kırmızı Bot ${idx + 1} Şampiyonu`}
                              value={slotChamp}
                              onChange={(e) =>
                                onSetBotSlot('red', idx, { championId: e.target.value as ChampionId | 'random' })
                              }
                              className="px-2 py-1 rounded text-[11px] bg-[#2a111c] border border-rose-400/35 text-rose-100 focus:outline-none focus:border-[#0ac8b9] cursor-pointer"
                            >
                              <option value="random">Rastgele</option>
                              {CHAMPION_LIST.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                        {selfPlayer?.isHost && (
                          <div className="grid grid-cols-4 gap-1">
                            {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                              <button
                                key={d}
                                type="button"
                                onClick={() => onSetBotSlot('red', idx, { difficulty: d })}
                                className={`py-1 rounded text-[10px] font-bold border transition-colors cursor-pointer ${
                                  slotDiff === d
                                    ? diffActiveClass(d)
                                    : 'bg-[#1f0c16]/70 border-rose-400/20 text-rose-200/75 hover:text-white'
                                }`}
                              >
                                {DIFF_SHORT_LABELS[d]}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // MAIN LEAGUE-STYLE CLIENT HUB (Play Lobby, Champions & Süpers, Arena Guide)
  // =========================================================================
  return (
    <div className="relative w-full h-full text-[#f0e6d2] flex flex-col overflow-hidden">
      {BackdropLayer}

      {/* League Client Top Navigation Bar (3-Zone Contract) */}
      <header className="relative z-10 lol-client-bar px-5 py-2.5 flex flex-wrap items-center justify-between gap-4 shrink-0">
        {/* Zone 1 & 2: Crest + OYNA Button + Client Nav Tabs */}
        <div className="flex items-center gap-5 min-w-0">
          <div className="flex items-center gap-3 shrink-0">
            {CrestBadge}
            <span className="font-display text-xl font-bold tracking-wider text-[#f0e6d2] whitespace-nowrap">
              Mobalo
            </span>
          </div>

          <button
            type="button"
            onClick={() => setClientTab('play')}
            className="lol-play-btn px-5 py-1.5 rounded text-xs font-display font-bold tracking-widest flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>OYNA</span>
          </button>

          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold">
            {(
              [
                { id: 'play', label: 'Arena Lobisi' },
                { id: 'champions', label: 'Şampiyonlar' },
                { id: 'guide', label: 'Harita ve Rehber' },
              ] as const
            ).map((tab) => {
              const active = clientTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setClientTab(tab.id)}
                  className={`py-2 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#0ac8b9] text-[#f0e6d2]'
                      : 'border-transparent text-sky-200/70 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Zone 3: Summoner Profile & Connection */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded lol-slot">
            <ChampionCrestIcon championId={selectedChamp} className="w-6 h-6 shrink-0" />
            <input
              type="text"
              aria-label="Sihirdar Adı"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              maxLength={18}
              className="w-28 bg-transparent text-xs font-semibold text-white focus:outline-none"
            />
          </div>

          <div className="hidden sm:flex items-center gap-1.5 text-xs font-mono-nums text-sky-200/85 whitespace-nowrap">
            <Wifi className={`w-3.5 h-3.5 ${connected ? 'text-[#0ac8b9]' : 'text-rose-400'}`} />
            <span>
              3v3 Arena · {connected ? (pingMs !== null ? `${pingMs} ms` : 'Bağlı') : 'Bağlanıyor...'}
            </span>
          </div>
        </div>
      </header>

      {/* Mobile Tab Strip */}
      <div className="relative z-10 md:hidden flex items-center justify-around border-b border-[#c8aa6e]/30 bg-[#081c33]/90 text-xs font-semibold shrink-0">
        {(
          [
            { id: 'play', label: 'Arena Lobisi' },
            { id: 'champions', label: 'Şampiyonlar' },
            { id: 'guide', label: 'Harita & Rehber' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setClientTab(tab.id)}
            className={`py-2.5 px-3 border-b-2 cursor-pointer ${
              clientTab === tab.id ? 'border-[#0ac8b9] text-white' : 'border-transparent text-sky-200/70'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main Scrollable Client Stage */}
      <main className="relative z-10 flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-[1440px] mx-auto px-5 py-5 flex flex-col gap-5">
          {errorMsg && (
            <div className="px-4 py-2.5 rounded-lg bg-rose-950/85 border border-rose-400/50 text-rose-100 text-xs font-medium">
              {errorMsg}
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 1: ARENA LOBİSİ (Play Hub + Quick Champion Lock-In + 3D)    */}
          {/* =============================================================== */}
          {clientTab === 'play' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* LEFT/CENTER: Mode Banner + Match Controls + Champion Strip */}
              <div className="lg:col-span-7 flex flex-col gap-5">
                <section className="lol-panel rounded-lg overflow-hidden flex flex-col">
                  {/* Illustrated Arena Mode Header */}
                  <div className="relative h-36 sm:h-40 w-full overflow-hidden bg-gradient-to-r from-[#0b2a4a] via-[#10405c] to-[#3a1d2e]">
                    {!modeImgError && (
                      <img
                        src={playModeArenaImg}
                        alt="3v3 Sihirdar Arenası Haritası"
                        referrerPolicy="no-referrer"
                        onError={() => setModeImgError(true)}
                        className="w-full h-full object-cover object-center"
                      />
                    )}
                    <div
                      className="absolute inset-0"
                      style={{
                        background:
                          'linear-gradient(180deg, rgba(6, 22, 42, 0.25) 0%, rgba(6, 22, 42, 0.72) 65%, rgba(7, 22, 42, 0.96) 100%)',
                      }}
                    />
                    <div className="absolute inset-x-0 bottom-0 p-4 flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#f0e6d2] drop-shadow">
                          3v3 Sihirdar Arenası
                        </h1>
                        <p className="text-xs text-sky-100/85 mt-0.5">
                          Üç koridor · Orman güçlendirmeleri · Zamanlı ejderler
                        </p>
                      </div>

                      {/* Clean Mode Segmented Switcher */}
                      <div className="flex items-center gap-1 p-1 rounded-lg bg-[#06182c]/90 border border-[#c8aa6e]/50">
                        <button
                          type="button"
                          onClick={() => setPlayPane('solo')}
                          className={`px-3.5 py-1.5 rounded text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                            playPane === 'solo'
                              ? 'bg-[#0ac8b9] text-[#051828]'
                              : 'text-sky-100/80 hover:text-white'
                          }`}
                        >
                          <Bot className="w-3.5 h-3.5" />
                          <span>Botlara Karşı</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setPlayPane('multi')}
                          className={`px-3.5 py-1.5 rounded text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                            playPane === 'multi'
                              ? 'bg-[#c8aa6e] text-[#051828]'
                              : 'text-sky-100/80 hover:text-white'
                          }`}
                        >
                          <Users className="w-3.5 h-3.5" />
                          <span>3v3 Çevrimiçi</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Mode Controls Body */}
                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    {playPane === 'solo' ? (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {/* Team Choice */}
                          <div>
                            <div className="text-xs font-semibold text-sky-200/85 mb-2">Taraf Seçimi</div>
                            <div className="grid grid-cols-3 gap-2">
                              {(
                                [
                                  { id: 'blue', label: 'Mavi', activeCls: 'bg-sky-700/75 border-sky-300 text-white' },
                                  { id: 'red', label: 'Kırmızı', activeCls: 'bg-rose-700/75 border-rose-300 text-white' },
                                  { id: 'random', label: 'Rastgele', activeCls: 'bg-amber-600/75 border-[#f6c453] text-white' },
                                ] as const
                              ).map((t) => (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() => setQuickTeam(t.id)}
                                  className={`py-2 px-2 rounded text-xs font-bold border transition-colors cursor-pointer ${
                                    quickTeam === t.id ? t.activeCls : 'lol-slot text-sky-100/80 hover:text-white'
                                  }`}
                                >
                                  {t.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Bot Difficulty Mode */}
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <span className="text-xs font-semibold text-sky-200/85">Bot Zorluğu</span>
                              <div className="flex rounded lol-slot p-0.5 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => setBotDiffMode('uniform')}
                                  className={`px-2 py-0.5 rounded cursor-pointer ${
                                    botDiffMode === 'uniform' ? 'bg-[#c8aa6e] text-[#051828] font-bold' : 'text-sky-200/75'
                                  }`}
                                >
                                  Ortak
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setBotDiffMode('separate')}
                                  className={`px-2 py-0.5 rounded cursor-pointer ${
                                    botDiffMode === 'separate' ? 'bg-[#c8aa6e] text-[#051828] font-bold' : 'text-sky-200/75'
                                  }`}
                                >
                                  Takım/Rakip
                                </button>
                              </div>
                            </div>

                            {botDiffMode === 'uniform' ? (
                              <div className="grid grid-cols-4 gap-1.5">
                                {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                                  <button
                                    key={d}
                                    type="button"
                                    onClick={() => setUniformBotDiff(d)}
                                    className={`py-2 px-1 rounded text-xs font-bold border transition-colors cursor-pointer ${
                                      uniformBotDiff === d
                                        ? 'bg-[#0ac8b9]/25 border-[#0ac8b9] text-white'
                                        : 'lol-slot text-sky-100/75 hover:text-white'
                                    }`}
                                  >
                                    {DIFF_SHORT_LABELS[d]}
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] text-sky-300 font-semibold">Takım:</span>
                                  <div className="grid grid-cols-4 gap-1 flex-1 max-w-[200px]">
                                    {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                                      <button
                                        key={d}
                                        type="button"
                                        onClick={() => setAllyBotDiff(d)}
                                        className={`py-1 text-[11px] font-bold rounded border cursor-pointer ${
                                          allyBotDiff === d ? 'bg-sky-700/75 border-sky-300 text-white' : 'lol-slot text-sky-200/70'
                                        }`}
                                      >
                                        {DIFF_SHORT_LABELS[d]}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] text-rose-300 font-semibold">Rakip:</span>
                                  <div className="grid grid-cols-4 gap-1 flex-1 max-w-[200px]">
                                    {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                                      <button
                                        key={d}
                                        type="button"
                                        onClick={() => setEnemyBotDiff(d)}
                                        className={`py-1 text-[11px] font-bold rounded border cursor-pointer ${
                                          enemyBotDiff === d ? 'bg-rose-700/75 border-rose-300 text-white' : 'lol-slot text-sky-200/70'
                                        }`}
                                      >
                                        {DIFF_SHORT_LABELS[d]}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#c8aa6e]/25">
                          <div className="flex items-center gap-2.5 text-xs text-sky-100/85">
                            <ChampionCrestIcon championId={selectedChamp} className="w-8 h-8" />
                            <SuperArtworkIcon superId={selectedSuper} className="w-7 h-7" />
                            <span>
                              Seçili: <strong className="text-[#f0e6d2]">{champDef.name}</strong> · {superDef.name}
                            </span>
                          </div>
                          <button
                            disabled={!connected}
                            onClick={() => {
                              const actualAlly = botDiffMode === 'uniform' ? uniformBotDiff : allyBotDiff;
                              const actualEnemy = botDiffMode === 'uniform' ? uniformBotDiff : enemyBotDiff;
                              onQuickBotStart(
                                playerName,
                                mode,
                                selectedChamp,
                                selectedSuper,
                                quickTeam,
                                actualAlly,
                                actualEnemy,
                              );
                            }}
                            className="lol-play-btn px-7 py-2.5 rounded text-sm font-display font-bold tracking-wide flex items-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            <Swords className="w-4 h-4" />
                            <span>{connected ? 'MAÇA BAŞLA' : 'Bağlanıyor...'}</span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <button
                            disabled={!connected}
                            onClick={() => onQuickMultiplayerMatch(playerName, selectedChamp, selectedSuper)}
                            className="lol-play-btn px-5 py-2 rounded text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                          >
                            <Zap className="w-4 h-4" />
                            <span>Hızlı Eşleş (3v3 Online)</span>
                          </button>
                          <button
                            type="button"
                            onClick={onRefreshRooms}
                            className="px-3 py-1.5 rounded lol-slot text-xs font-semibold text-sky-200 hover:text-white flex items-center gap-1.5 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Odaları Yenile</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                          <div className="sm:col-span-5">
                            <label className="text-[11px] text-sky-200/75 block mb-1">Yeni Oda Adı</label>
                            <input
                              type="text"
                              value={roomName}
                              onChange={(e) => setRoomName(e.target.value)}
                              maxLength={28}
                              className="w-full px-3 py-1.5 text-xs rounded lol-slot text-white focus:outline-none focus:border-[#0ac8b9]"
                            />
                          </div>
                          <div className="sm:col-span-4">
                            <label className="text-[11px] text-sky-200/75 block mb-1">Bot Zorluğu</label>
                            <div className="grid grid-cols-4 gap-1 lol-slot p-1 rounded">
                              {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  onClick={() => setMpBotDiff(d)}
                                  className={`py-1 text-[11px] font-bold rounded cursor-pointer ${
                                    mpBotDiff === d ? 'bg-[#0ac8b9] text-[#051828]' : 'text-sky-200/75 hover:text-white'
                                  }`}
                                >
                                  {DIFF_SHORT_LABELS[d]}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="sm:col-span-3 flex items-center justify-end">
                            <button
                              disabled={!connected}
                              onClick={() =>
                                onCreateMultiplayerRoom(
                                  playerName,
                                  roomName,
                                  mode,
                                  fillWithBots,
                                  selectedChamp,
                                  selectedSuper,
                                  mpBotDiff,
                                )
                              }
                              className="w-full py-2 px-3 rounded lol-gold-btn text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Oda Kur</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <label className="flex items-center gap-2 text-xs text-sky-100/85 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={fillWithBots}
                              onChange={(e) => setFillWithBots(e.target.checked)}
                              className="accent-[#0ac8b9]"
                            />
                            <span>Boş slotlara bot ekle</span>
                          </label>

                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (!connected || !joinCode.trim()) return;
                              onJoinRoom(joinCode.trim().toUpperCase(), playerName, selectedChamp, selectedSuper);
                            }}
                            className="flex items-center gap-2 flex-1 max-w-xs"
                          >
                            <input
                              type="text"
                              value={joinCode}
                              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                              maxLength={12}
                              placeholder="Oda Kodu (AB4K9Z)"
                              className="flex-1 px-3 py-1.5 text-xs font-mono-nums rounded lol-slot text-white focus:outline-none focus:border-[#0ac8b9] uppercase"
                            />
                            <button
                              type="submit"
                              disabled={!connected || !joinCode.trim()}
                              className="px-3 py-1.5 rounded lol-slot hover:border-[#0ac8b9] text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                            >
                              Katıl
                            </button>
                          </form>
                        </div>

                        <div className="border-t border-[#c8aa6e]/25 pt-3">
                          <div className="text-xs font-semibold text-sky-200/80 mb-2">Açık Odalar ({rooms.length})</div>
                          {rooms.length === 0 ? (
                            <div className="text-xs text-sky-200/60 py-3 text-center lol-slot rounded">
                              Açık oda yok. Hızlı Eşleş veya Oda Kur ile hemen başlatabilirsin.
                            </div>
                          ) : (
                            <div className="space-y-2 max-h-36 overflow-y-auto">
                              {rooms.map((r) => (
                                <div
                                  key={r.roomId}
                                  className="flex items-center justify-between px-3 py-2 rounded lol-slot"
                                >
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold text-white truncate">
                                      {r.name} · <span className="font-mono-nums text-[#f6c453]">{r.roomCode}</span>
                                    </div>
                                    <div className="text-[11px] text-sky-200/70">
                                      {r.mode} Arena · {r.playerCount}/{r.maxHumans} Oyuncu
                                    </div>
                                  </div>
                                  <button
                                    disabled={!connected}
                                    onClick={() => onJoinRoom(r.roomId, playerName, selectedChamp, selectedSuper)}
                                    className="px-3.5 py-1.5 rounded lol-gold-btn text-xs font-bold cursor-pointer shrink-0"
                                  >
                                    Katıl
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                {/* Quick Champion & Süper Lock-In Strip */}
                <section className="lol-panel rounded-lg p-4 flex flex-col gap-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-bold text-[#f0e6d2]">
                      Şampiyon & Süper Seçimi
                    </h2>
                    <button
                      type="button"
                      onClick={() => setClientTab('champions')}
                      className="text-xs font-semibold text-[#0ac8b9] hover:text-white transition-colors cursor-pointer"
                    >
                      Tüm Yetenekleri Gör →
                    </button>
                  </div>

                  <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                    {CHAMPION_LIST.map((c) => {
                      const isSelected = c.id === selectedChamp;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handlePickChamp(c.id)}
                          className={`p-2 rounded-lg flex flex-col items-center gap-1.5 border transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-[#153e66] border-[#f6c453] shadow-lg ring-1 ring-[#0ac8b9]'
                              : 'lol-slot hover:border-[#c8aa6e]'
                          }`}
                        >
                          <ChampionCrestIcon championId={c.id} className="w-11 h-11" />
                          <span className="font-display text-xs font-bold text-[#f0e6d2] truncate w-full text-center">
                            {c.name}
                          </span>
                          <span className="text-[10px] text-sky-200/70 truncate w-full text-center">
                            {c.role.split(' · ')[0]}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t border-[#c8aa6e]/25">
                    <div className="flex items-center justify-between text-xs mb-2">
                      <span className="text-sky-200/80 font-semibold">Süper Büyüsü [F Tuşu]</span>
                      <span className="text-[#f6c453] font-semibold">
                        {superDef.name} · {superDef.cooldown}sn · {superDef.description}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                      {SUPER_LIST.map((sup) => {
                        const active = sup.id === selectedSuper;
                        return (
                          <button
                            key={sup.id}
                            type="button"
                            onClick={() => handlePickSuper(sup.id)}
                            className={`px-2 py-1.5 rounded flex items-center gap-2 border transition-all cursor-pointer ${
                              active
                                ? 'bg-[#153e66] border-[#0ac8b9] ring-1 ring-[#f6c453]'
                                : 'lol-slot hover:border-[#c8aa6e]'
                            }`}
                          >
                            <SuperArtworkIcon superId={sup.id} className="w-6 h-6 shrink-0" />
                            <span className="text-[11px] font-semibold text-[#f0e6d2] truncate">{sup.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>
              </div>

              {/* RIGHT COLUMN: LIVE 3D CHAMPION SPOTLIGHT */}
              <aside className="lg:col-span-5 lol-panel rounded-lg p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex items-center gap-3">
                      <ChampionCrestIcon championId={champDef.id} className="w-12 h-12 shrink-0" />
                      <div>
                        <h2 className="font-display text-2xl font-bold text-[#f0e6d2]">
                          {champDef.name}
                        </h2>
                        <div className="text-xs text-sky-200/80">
                          {champDef.title} · {champDef.role} · {champDef.difficulty}
                        </div>
                      </div>
                    </div>
                    <div className="flex rounded lol-slot p-0.5 text-[11px] shrink-0">
                      <button
                        type="button"
                        onClick={() => setPreviewTeam('blue')}
                        className={`px-2 py-0.5 rounded cursor-pointer ${
                          previewTeam === 'blue' ? 'bg-sky-600 text-white font-bold' : 'text-sky-200/70'
                        }`}
                      >
                        Mavi
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTeam('red')}
                        className={`px-2 py-0.5 rounded cursor-pointer ${
                          previewTeam === 'red' ? 'bg-rose-600 text-white font-bold' : 'text-sky-200/70'
                        }`}
                      >
                        Kırmızı
                      </button>
                    </div>
                  </div>

                  <ChampionPreview3D championId={champDef.id} team={previewTeam} heightClass="h-64" />
                </div>

                {/* Base Stats */}
                <div className="grid grid-cols-4 gap-2 text-xs font-mono-nums">
                  <div className="px-2.5 py-2 rounded lol-slot text-center">
                    <div className="text-[10px] text-sky-200/70">Can</div>
                    <div className="font-bold text-emerald-300 text-sm">{champDef.baseStats.maxHp}</div>
                  </div>
                  <div className="px-2.5 py-2 rounded lol-slot text-center">
                    <div className="text-[10px] text-sky-200/70">Hasar</div>
                    <div className="font-bold text-amber-300 text-sm">{champDef.baseStats.ad}</div>
                  </div>
                  <div className="px-2.5 py-2 rounded lol-slot text-center">
                    <div className="text-[10px] text-sky-200/70">Zırh</div>
                    <div className="font-bold text-sky-300 text-sm">{champDef.baseStats.armor}</div>
                  </div>
                  <div className="px-2.5 py-2 rounded lol-slot text-center">
                    <div className="text-[10px] text-sky-200/70">Menzil</div>
                    <div className="font-bold text-[#f0e6d2] text-sm">{champDef.baseStats.attackRange}</div>
                  </div>
                </div>

                {/* Interactive Ability Showcase */}
                <div className="space-y-2.5">
                  <div className="grid grid-cols-4 gap-2">
                    {(['Q', 'W', 'E', 'R'] as const).map((slot) => {
                      const ab = champDef.abilities[slot];
                      const active = inspectedAbility === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setInspectedAbility(slot)}
                          className={`p-2 rounded-lg flex flex-col items-center gap-1 border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#153e66] border-[#0ac8b9]'
                              : 'lol-slot hover:border-[#c8aa6e]'
                          }`}
                        >
                          <AbilityArtworkIcon slot={slot} color={ab.color} effectTag={ab.effectTag} className="w-8 h-8" />
                          <span className="text-xs font-mono-nums font-bold text-[#f6c453]">{slot}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="p-3.5 rounded-lg lol-slot min-h-[82px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#f0e6d2]">
                        {inspectedAbility} · {champDef.abilities[inspectedAbility].name}
                      </span>
                      <span className="text-[11px] font-mono-nums text-[#0ac8b9]">
                        {champDef.abilities[inspectedAbility].cooldown}sn BS
                      </span>
                    </div>
                    <p className="text-xs text-sky-100/80 mt-1 leading-relaxed">
                      {champDef.abilities[inspectedAbility].description}
                    </p>
                  </div>
                </div>
              </aside>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 2: ŞAMPİYONLAR VE SÜPERLER KOLEKSİYONU                      */}
          {/* =============================================================== */}
          {clientTab === 'champions' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Roster List */}
              <div className="lg:col-span-3 lol-panel rounded-lg p-4 space-y-2.5">
                <h2 className="font-display text-lg font-bold text-[#f0e6d2] border-b border-[#c8aa6e]/30 pb-2">
                  Şampiyonlar ({CHAMPION_LIST.length})
                </h2>
                <div className="space-y-2">
                  {CHAMPION_LIST.map((c) => {
                    const active = c.id === selectedChamp;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handlePickChamp(c.id)}
                        className={`w-full p-2.5 rounded-lg flex items-center gap-3 text-left border transition-all cursor-pointer ${
                          active
                            ? 'bg-[#153e66] border-[#f6c453] ring-1 ring-[#0ac8b9]'
                            : 'lol-slot hover:border-[#c8aa6e]'
                        }`}
                      >
                        <ChampionCrestIcon championId={c.id} className="w-11 h-11 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-display text-sm font-bold text-[#f0e6d2] truncate">{c.name}</div>
                          <div className="text-[11px] text-sky-200/75 truncate">{c.title} · {c.difficulty}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3D Showcase Center */}
              <div className="lg:col-span-4 lol-panel rounded-lg p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-2xl font-bold text-[#f0e6d2]">{champDef.name}</h2>
                    <div className="text-xs text-sky-200/80">{champDef.title} · {champDef.role}</div>
                  </div>
                  <div className="flex rounded lol-slot p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setPreviewTeam('blue')}
                      className={`px-2.5 py-1 rounded cursor-pointer ${
                        previewTeam === 'blue' ? 'bg-sky-600 text-white font-bold' : 'text-sky-200/75'
                      }`}
                    >
                      Mavi
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTeam('red')}
                      className={`px-2.5 py-1 rounded cursor-pointer ${
                        previewTeam === 'red' ? 'bg-rose-600 text-white font-bold' : 'text-sky-200/75'
                      }`}
                    >
                      Kırmızı
                    </button>
                  </div>
                </div>

                <ChampionPreview3D championId={champDef.id} team={previewTeam} heightClass="h-72" />

                <div className="grid grid-cols-2 gap-2.5 text-xs font-mono-nums">
                  <div className="px-3 py-2 rounded lol-slot flex justify-between">
                    <span className="text-sky-200/75">Maks. Can</span>
                    <span className="font-bold text-emerald-300">{champDef.baseStats.maxHp}</span>
                  </div>
                  <div className="px-3 py-2 rounded lol-slot flex justify-between">
                    <span className="text-sky-200/75">Saldırı Gücü</span>
                    <span className="font-bold text-amber-300">{champDef.baseStats.ad}</span>
                  </div>
                  <div className="px-3 py-2 rounded lol-slot flex justify-between">
                    <span className="text-sky-200/75">Zırh / Hız</span>
                    <span className="font-bold text-sky-300">{champDef.baseStats.armor} / {champDef.baseStats.moveSpeed}</span>
                  </div>
                  <div className="px-3 py-2 rounded lol-slot flex justify-between">
                    <span className="text-sky-200/75">Menzil</span>
                    <span className="font-bold text-white">{champDef.baseStats.attackRange}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setClientTab('play')}
                  className="w-full py-2.5 rounded lol-play-btn text-xs font-display font-bold tracking-wider cursor-pointer"
                >
                  {champDef.name} ile Lobiye Dön
                </button>
              </div>

              {/* Abilities + Süperler */}
              <div className="lg:col-span-5 space-y-5">
                <div className="lol-panel rounded-lg p-5 space-y-3">
                  <h3 className="font-display text-lg font-bold text-[#f0e6d2]">Yetenek Seti (Q / W / E / R)</h3>
                  <div className="space-y-2.5">
                    {(['Q', 'W', 'E', 'R'] as const).map((slot) => {
                      const ab = champDef.abilities[slot];
                      return (
                        <div key={slot} className="p-3 rounded-lg lol-slot flex items-start gap-3">
                          <div className="relative shrink-0">
                            <AbilityArtworkIcon slot={slot} color={ab.color} effectTag={ab.effectTag} className="w-10 h-10" />
                            <span className="absolute -bottom-1 -right-1 px-1 rounded bg-[#06182c] border border-[#c8aa6e] text-[10px] font-mono-nums font-bold text-[#f6c453]">
                              {slot}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-bold text-[#f0e6d2]">
                                {ab.name}
                                {slot === 'R' ? ' · Ulti (Sv 6/12/18)' : ''}
                              </span>
                              <span className="text-xs font-mono-nums text-[#0ac8b9] shrink-0">{ab.cooldown}sn</span>
                            </div>
                            <p className="text-xs text-sky-100/80 mt-0.5 leading-relaxed">{ab.description}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="lol-panel rounded-lg p-5 space-y-3">
                  <h3 className="font-display text-lg font-bold text-[#f0e6d2]">Süper Büyüleri [F Tuşu]</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {SUPER_LIST.map((sup) => {
                      const active = sup.id === selectedSuper;
                      return (
                        <button
                          key={sup.id}
                          type="button"
                          onClick={() => handlePickSuper(sup.id)}
                          className={`p-2.5 rounded-lg text-left flex items-start gap-2.5 border transition-all cursor-pointer ${
                            active
                              ? 'bg-[#153e66] border-[#0ac8b9] ring-1 ring-[#f6c453]'
                              : 'lol-slot hover:border-[#c8aa6e]'
                          }`}
                        >
                          <SuperArtworkIcon superId={sup.id} className="w-9 h-9 shrink-0" />
                          <div className="min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#f0e6d2]">{sup.name}</span>
                              <span className="text-[11px] font-mono-nums text-[#f6c453]">{sup.cooldown}sn</span>
                            </div>
                            <p className="text-[11px] text-sky-100/75 mt-0.5 leading-snug">{sup.description}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* TAB 3: HARİTA VE REHBER                                         */}
          {/* =============================================================== */}
          {clientTab === 'guide' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-7 lol-panel rounded-lg overflow-hidden">
                <div className="relative h-64 sm:h-80 w-full bg-[#071a30]">
                  {!modeImgError && (
                    <img
                      src={playModeArenaImg}
                      alt="Mobalo 3v3 Arena Harita Rehberi"
                      referrerPolicy="no-referrer"
                      onError={() => setModeImgError(true)}
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(6,22,42,0.12) 0%, rgba(6,22,42,0.85) 100%)',
                    }}
                  />
                  <div className="absolute bottom-4 left-5 right-5">
                    <div className="flex items-center gap-2 text-[#0ac8b9] text-xs font-semibold mb-1">
                      <Compass className="w-4 h-4" />
                      <span>3v3 Arena Taktiği</span>
                    </div>
                    <h2 className="font-display text-2xl font-bold text-[#f0e6d2]">
                      Üst, Orta, Alt Koridor & Ejder Çukuru
                    </h2>
                  </div>
                </div>

                <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-lg lol-slot space-y-1.5">
                    <div className="font-bold text-[#f6c453] flex items-center gap-1.5">
                      <BookOpen className="w-4 h-4" />
                      <span>Temel Kontroller</span>
                    </div>
                    <div className="text-sky-100/85 space-y-1">
                      <div>Sağ Tık: Hareket et</div>
                      <div>Sol Tık: Rakip veya hedefe saldır</div>
                      <div>Q / W / E / R: Yetenekleri kullan</div>
                      <div>F: Seçili Süper yeteneğini kullan</div>
                    </div>
                  </div>
                  <div className="p-3.5 rounded-lg lol-slot space-y-1.5">
                    <div className="font-bold text-[#0ac8b9]">Ek Kısayollar</div>
                    <div className="text-sky-100/85 space-y-1">
                      <div>1 - 6: Eşya aktifleri & iksirler</div>
                      <div>B: Üsse ışınlan (Recall)</div>
                      <div>Boşluk: Kamerayı şampiyonuna odakla</div>
                      <div>P / Mağaza: Üste yakınken eşya al</div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 lol-panel rounded-lg p-5 space-y-3">
                <h3 className="font-display text-lg font-bold text-[#f0e6d2]">
                  Orman Canavarları & Ejder Takvimi
                </h3>
                <div className="space-y-2">
                  {TIMED_MONSTERS.map((mob) => (
                    <div key={mob.id} className="px-3.5 py-2.5 rounded-lg lol-slot flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#f0e6d2] flex items-center gap-2">
                          <span>{mob.name}</span>
                          <span className="text-xs font-normal text-[#0ac8b9]">
                            {mob.isDragon ? 'Ejder' : 'Orman'}
                          </span>
                        </div>
                        <div className="text-xs text-sky-100/80 mt-0.5">{mob.buffSummary}</div>
                      </div>
                      <div className="text-right shrink-0 font-mono-nums">
                        <div className="text-xs font-bold text-[#f6c453]">{formatClockTime(mob.spawnTimeSec)}</div>
                        <div className="text-[11px] text-sky-200/70">{mob.maxHp} Can</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

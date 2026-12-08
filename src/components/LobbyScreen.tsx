import React, { useState } from 'react';
import { Bot, Check, Copy, Link2, Play, Plus, RefreshCw, Send, ShieldAlert, Sparkles, Swords, Users, Wifi, Zap } from 'lucide-react';
import { CHAMPIONS, CHAMPION_LIST, SUPERS, SUPER_LIST } from '../shared/gameData.ts';
import type {
  BotDifficultySetting,
  ChampionId,
  RoomLobbyState,
  RoomSummary,
  SuperId,
  Team,
  TeamPreference,
} from '../shared/types.ts';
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
  const [playerName, setPlayerName] = useState('Sihirdar');
  const [roomName, setRoomName] = useState('Mobalo Arenası');
  const [joinCode, setJoinCode] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const mode = '3v3' as const;
  const [fillWithBots, setFillWithBots] = useState(true);
  const [selectedChamp, setSelectedChamp] = useState<ChampionId>('wolf');
  const [selectedSuper, setSelectedSuper] = useState<SuperId>('heal');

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

  if (currentLobby) {
    const selfPlayer = currentLobby.players.find((p) => p.id === selfId);
    const blueTeam = currentLobby.players.filter((p) => p.team === 'blue');
    const redTeam = currentLobby.players.filter((p) => p.team === 'red');
    const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${currentLobby.roomCode}`;

    return (
      <div className="w-full h-full bg-[#090e1a] text-[#f5eedc] flex flex-col overflow-y-auto">
        <div className="max-w-6xl w-full mx-auto px-6 py-8 flex flex-col gap-6">
          {/* Room Header */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#785a28]/50 pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="font-display text-2xl font-bold text-[#f0e6d2]">{currentLobby.name}</h1>
                <button
                  onClick={() => handleCopy('code', currentLobby.roomCode)}
                  title="Oda Kodunu Kopyala"
                  className="px-2.5 py-1 rounded-md hextech-slot hover:border-[#f6c453] text-xs font-mono-nums font-bold text-[#f6c453] flex items-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedType === 'code' ? 'Kopyalandı!' : `Kod: ${currentLobby.roomCode}`}</span>
                </button>
                <button
                  onClick={() => handleCopy('link', inviteUrl)}
                  title="Davet Linkini Kopyala"
                  className="px-2.5 py-1 rounded-md hextech-slot hover:border-sky-400 text-xs font-semibold text-sky-300 flex items-center gap-1.5 cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{copiedType === 'link' ? 'Link Kopyalandı!' : 'Davet Linki'}</span>
                </button>
              </div>
              <p className="text-xs text-slate-400 mt-1.5 flex items-center gap-2">
                <span>
                  Mod: {currentLobby.mode} · {currentLobby.fillWithBots ? 'Boş slotlar botlarla doldurulacak' : 'Sadece gerçek oyuncular'}
                </span>
                {pingMs !== null && (
                  <span className="font-mono-nums text-emerald-400">· {pingMs} ms</span>
                )}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={onLeaveRoom}
                className="px-4 py-2 text-xs font-semibold rounded-lg hextech-slot hover:border-[#c89b3c] text-slate-200 transition-colors cursor-pointer"
              >
                Odadan Ayrıl
              </button>
              {selfPlayer?.isHost ? (
                <button
                  onClick={onStartMatch}
                  className="px-5 py-2 text-xs font-bold rounded-lg bg-[#c89b3c] hover:bg-[#dfb04d] text-slate-950 transition-colors flex items-center gap-2 cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span>Maçı Başlat</span>
                </button>
              ) : (
                <button
                  onClick={onToggleReady}
                  className={`px-5 py-2 text-xs font-bold rounded-lg transition-colors flex items-center gap-2 cursor-pointer ${
                    selfPlayer?.ready
                      ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                      : 'bg-[#c89b3c] text-slate-950 hover:bg-[#dfb04d]'
                  }`}
                >
                  <Check className="w-4 h-4" />
                  <span>{selfPlayer?.ready ? 'Hazırım' : 'Hazır Ol'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Host Bot Difficulty Controls */}
          {selfPlayer?.isHost && currentLobby.fillWithBots && (
            <div className="hextech-panel rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 border border-[#785a28]/60 bg-[#0c1220]/80">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-[#f6c453]" />
                <span className="text-xs font-bold text-[#f5eedc]">Bot Zorluk Ayarları:</span>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400">Tümü:</span>
                  {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                    <button
                      key={d}
                      onClick={() => onSetBotDifficulty('all', d)}
                      className="px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-900 border border-slate-700 text-slate-300 hover:border-[#f6c453] hover:text-[#f6c453] cursor-pointer"
                    >
                      {d === 'easy' ? 'Kolay' : d === 'medium' ? 'Orta' : d === 'hard' ? 'Zor' : 'Rast.'}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-sky-400">Mavi Botlar:</span>
                  {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                    <button
                      key={d}
                      onClick={() => onSetBotDifficulty('blue', d)}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold border cursor-pointer ${
                        currentLobby.blueBotDifficulty === d
                          ? 'bg-sky-950 border-sky-400 text-sky-200'
                          : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {d === 'easy' ? 'Kolay' : d === 'medium' ? 'Orta' : d === 'hard' ? 'Zor' : 'Rast.'}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-rose-400">Kırmızı Botlar:</span>
                  {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                    <button
                      key={d}
                      onClick={() => onSetBotDifficulty('red', d)}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold border cursor-pointer ${
                        currentLobby.redBotDifficulty === d
                          ? 'bg-rose-950 border-rose-400 text-rose-200'
                          : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {d === 'easy' ? 'Kolay' : d === 'medium' ? 'Orta' : d === 'hard' ? 'Zor' : 'Rast.'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Teams */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="hextech-panel rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-lg font-bold text-sky-400">Mavi Takım ({blueTeam.length}/3)</h2>
                <button
                  onClick={() => onSwitchTeam('blue')}
                  className="text-xs text-sky-300 hover:underline cursor-pointer"
                >
                  Mavi Takıma Geç
                </button>
              </div>
              <div className="space-y-2">
                {Array.from({ length: 3 }).map((_, idx) => {
                  const p = blueTeam[idx];
                  if (p) {
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between px-3.5 py-2.5 rounded-lg hextech-slot"
                      >
                        <div className="flex items-center gap-3">
                          <ChampionCrestIcon championId={p.championId} className="w-9 h-9" />
                          <div>
                            <div className="text-sm font-semibold text-white flex items-center gap-1.5">
                              <span>{p.name} {p.id === selfId ? '(Sen)' : ''}</span>
                              {p.isBot && p.botDifficulty && (
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  p.botDifficulty === 'easy'
                                    ? 'bg-emerald-950/70 border border-emerald-500/50 text-emerald-300'
                                    : p.botDifficulty === 'medium'
                                    ? 'bg-amber-950/70 border border-amber-500/50 text-amber-300'
                                    : 'bg-rose-950/70 border border-rose-500/50 text-rose-300'
                                }`}>
                                  {p.botDifficulty === 'easy' ? 'Kolay Bot' : p.botDifficulty === 'medium' ? 'Orta Bot' : 'Zor Bot'}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-400">
                              {CHAMPIONS[p.championId].name} · {SUPERS[p.superId || 'heal'].name}
                            </div>
                          </div>
                        </div>
                        <span className={`text-xs font-semibold ${p.ready ? 'text-emerald-400' : 'text-slate-500'}`}>
                          {p.isHost ? 'Kurucu' : p.ready ? 'Hazır' : 'Bekliyor'}
                        </span>
                      </div>
                    );
                  }

                  if (!currentLobby.fillWithBots) {
                    return (
                      <div key={`empty-blue-${idx}`} className="px-3.5 py-3 rounded-lg hextech-slot border-dashed text-center text-xs text-slate-500">
                        Slot #{idx + 1} · Oyuncu Bekleniyor
                      </div>
                    );
                  }

                  const slotDiff = currentLobby.botSlots?.blue?.[idx]?.difficulty ?? currentLobby.blueBotDifficulty ?? 'medium';
                  const diffLabels: Record<BotDifficultySetting, string> = {
                    easy: 'Kolay',
                    medium: 'Orta',
                    hard: 'Zor',
                    random: 'Rastgele',
                  };
                  const diffNext: Record<BotDifficultySetting, BotDifficultySetting> = {
                    easy: 'medium',
                    medium: 'hard',
                    hard: 'random',
                    random: 'easy',
                  };

                  return (
                    <div key={`bot-blue-${idx}`} className="flex items-center justify-between px-3.5 py-2.5 rounded-lg hextech-slot border-dashed border-sky-900/60">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-sky-950/80 border border-sky-500/40 flex items-center justify-center text-sky-400">
                          <Bot className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-sky-200 flex items-center gap-1.5">
                            <span>Mavi Bot #{idx + 1}</span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              slotDiff === 'easy'
                                ? 'bg-emerald-950/70 border border-emerald-500/50 text-emerald-300'
                                : slotDiff === 'medium'
                                ? 'bg-amber-950/70 border border-amber-500/50 text-amber-300'
                                : slotDiff === 'hard'
                                ? 'bg-rose-950/70 border border-rose-500/50 text-rose-300'
                                : 'bg-purple-950/70 border border-purple-500/50 text-purple-300'
                            }`}>
                              {diffLabels[slotDiff]}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {selfPlayer?.isHost ? 'Zorluğu değiştirmek için tıkla' : 'Maç başında otomatik katılacak'}
                          </div>
                        </div>
                      </div>

                      {selfPlayer?.isHost && (
                        <button
                          type="button"
                          onClick={() => onSetBotSlot('blue', idx, { difficulty: diffNext[slotDiff] })}
                          className="px-2.5 py-1 rounded text-xs font-semibold bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                        >
                          Değiştir ({diffLabels[diffNext[slotDiff]]})
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="hextech-panel rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-lg font-bold text-rose-400">Kırmızı Takım ({redTeam.length}/3)</h2>
                <button
                  onClick={() => onSwitchTeam('red')}
                  className="text-xs text-rose-300 hover:underline cursor-pointer"
                >
                  Kırmızı Takıma Geç
                </button>
              </div>
              <div className="space-y-2">
                {Array.from({ length: 3 }).map((_, idx) => {
                  const p = redTeam[idx];
                  if (p) {
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between px-3.5 py-2.5 rounded-lg hextech-slot"
                      >
                        <div className="flex items-center gap-3">
                          <ChampionCrestIcon championId={p.championId} className="w-9 h-9" />
                          <div>
                            <div className="text-sm font-semibold text-white flex items-center gap-1.5">
                              <span>{p.name} {p.id === selfId ? '(Sen)' : ''}</span>
                              {p.isBot && p.botDifficulty && (
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  p.botDifficulty === 'easy'
                                    ? 'bg-emerald-950/70 border border-emerald-500/50 text-emerald-300'
                                    : p.botDifficulty === 'medium'
                                    ? 'bg-amber-950/70 border border-amber-500/50 text-amber-300'
                                    : 'bg-rose-950/70 border border-rose-500/50 text-rose-300'
                                }`}>
                                  {p.botDifficulty === 'easy' ? 'Kolay Bot' : p.botDifficulty === 'medium' ? 'Orta Bot' : 'Zor Bot'}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-400">
                              {CHAMPIONS[p.championId].name} · {SUPERS[p.superId || 'heal'].name}
                            </div>
                          </div>
                        </div>
                        <span className={`text-xs font-semibold ${p.ready ? 'text-emerald-400' : 'text-slate-500'}`}>
                          {p.isHost ? 'Kurucu' : p.ready ? 'Hazır' : 'Bekliyor'}
                        </span>
                      </div>
                    );
                  }

                  if (!currentLobby.fillWithBots) {
                    return (
                      <div key={`empty-red-${idx}`} className="px-3.5 py-3 rounded-lg hextech-slot border-dashed text-center text-xs text-slate-500">
                        Slot #{idx + 1} · Oyuncu Bekleniyor
                      </div>
                    );
                  }

                  const slotDiff = currentLobby.botSlots?.red?.[idx]?.difficulty ?? currentLobby.redBotDifficulty ?? 'medium';
                  const diffLabels: Record<BotDifficultySetting, string> = {
                    easy: 'Kolay',
                    medium: 'Orta',
                    hard: 'Zor',
                    random: 'Rastgele',
                  };
                  const diffNext: Record<BotDifficultySetting, BotDifficultySetting> = {
                    easy: 'medium',
                    medium: 'hard',
                    hard: 'random',
                    random: 'easy',
                  };

                  return (
                    <div key={`bot-red-${idx}`} className="flex items-center justify-between px-3.5 py-2.5 rounded-lg hextech-slot border-dashed border-rose-900/60">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-rose-950/80 border border-rose-500/40 flex items-center justify-center text-rose-400">
                          <Bot className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-rose-200 flex items-center gap-1.5">
                            <span>Kırmızı Bot #{idx + 1}</span>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              slotDiff === 'easy'
                                ? 'bg-emerald-950/70 border border-emerald-500/50 text-emerald-300'
                                : slotDiff === 'medium'
                                ? 'bg-amber-950/70 border border-amber-500/50 text-amber-300'
                                : slotDiff === 'hard'
                                ? 'bg-rose-950/70 border border-rose-500/50 text-rose-300'
                                : 'bg-purple-950/70 border border-purple-500/50 text-purple-300'
                            }`}>
                              {diffLabels[slotDiff]}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {selfPlayer?.isHost ? 'Zorluğu değiştirmek için tıkla' : 'Maç başında otomatik katılacak'}
                          </div>
                        </div>
                      </div>

                      {selfPlayer?.isHost && (
                        <button
                          type="button"
                          onClick={() => onSetBotSlot('red', idx, { difficulty: diffNext[slotDiff] })}
                          className="px-2.5 py-1 rounded text-xs font-semibold bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                        >
                          Değiştir ({diffLabels[diffNext[slotDiff]]})
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Multiplayer Lobby Chat */}
          <div className="hextech-panel rounded-xl p-4 flex flex-col gap-3">
            <div className="text-xs font-semibold text-slate-300">Oda Sohbeti</div>
            <div className="max-h-28 overflow-y-auto space-y-1.5 text-xs pr-1">
              {currentLobby.chat.length === 0 ? (
                <div className="text-slate-500">Takım arkadaşlarınla sohbet et veya davet linkini paylaş.</div>
              ) : (
                currentLobby.chat.map((c) => (
                  <div key={c.id} className="flex items-baseline gap-2">
                    <span className={`font-semibold shrink-0 ${c.team === 'blue' ? 'text-sky-400' : 'text-rose-400'}`}>
                      {c.senderName}:
                    </span>
                    <span className="text-slate-200 break-words">{c.text}</span>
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
                className="flex-1 px-3 py-1.5 text-xs rounded-lg hextech-slot text-white focus:outline-none focus:border-[#f6c453]"
              />
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-[#c89b3c] hover:bg-[#dfb04d] text-slate-950 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Gönder</span>
              </button>
            </form>
          </div>

          <ChampionPickerSection
            selectedChamp={activeChampId}
            selectedSuper={activeSuperId}
            champDef={champDef}
            onPickChamp={handlePickChamp}
            onPickSuper={handlePickSuper}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-[#090e1a] text-[#f5eedc] overflow-y-auto">
      <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col gap-7">
        {/* Hero Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-[#785a28]/50 pb-6">
          <div>
            <h1 className="font-display text-4xl md:text-5xl font-bold text-[#f5eedc] tracking-wide">
              Mobalo
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-col">
              <label className="text-[11px] text-slate-400 mb-1">Sihirdar Adı</label>
              <input
                type="text"
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                maxLength={18}
                className="px-3.5 py-2 text-sm rounded-lg hextech-slot text-white focus:outline-none focus:border-[#f6c453]"
              />
            </div>

            <div className="flex flex-col">
              <label className="text-[11px] text-slate-400 mb-1">Maç Modu</label>
              <div className="px-4 py-2 text-xs font-bold rounded-lg bg-[#c89b3c] text-slate-950">
                3v3 Arena
              </div>
            </div>

            <div className="flex flex-col">
              <label className="text-[11px] text-slate-400 mb-1">Bağlantı</label>
              <div className="px-3 py-2 text-xs font-mono-nums font-semibold rounded-lg hextech-slot flex items-center gap-1.5">
                <Wifi className={`w-3.5 h-3.5 ${connected ? 'text-emerald-400' : 'text-rose-400'}`} />
                <span className={connected ? 'text-emerald-300' : 'text-rose-300'}>
                  {connected ? (pingMs !== null ? `${pingMs} ms` : 'Bağlı') : 'Bağlanıyor...'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="px-4 py-3 rounded-lg bg-rose-950/60 border border-rose-500/40 text-rose-200 text-sm">
            {errorMsg}
          </div>
        )}

        {/* Primary Modes Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 hextech-panel rounded-xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-[#f6c453] font-semibold text-sm">
                  <Bot className="w-5 h-5" />
                  <span>Tek Oyunculu · Bot Arenası</span>
                </div>
              </div>

              {/* Takım Seçimi */}
              <div>
                <label className="text-[11px] font-semibold text-slate-400 block mb-1.5">
                  Takımın (Mavi / Kırmızı / Rastgele)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'blue', label: 'Mavi Takım', color: 'border-sky-500/60 text-sky-300 bg-sky-950/40' },
                      { id: 'red', label: 'Kırmızı Takım', color: 'border-rose-500/60 text-rose-300 bg-rose-950/40' },
                      { id: 'random', label: 'Rastgele', color: 'border-amber-500/60 text-amber-300 bg-amber-950/40' },
                    ] as const
                  ).map((t) => {
                    const active = quickTeam === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setQuickTeam(t.id)}
                        className={`py-1.5 px-2 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                          active
                            ? `${t.color} ring-1 ring-[#f6c453]`
                            : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Bot Zorluk Ayarı */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] font-semibold text-slate-400">
                    Bot Zorluk Ayarı
                  </label>
                  <div className="flex rounded-md bg-slate-900/80 p-0.5 border border-slate-800 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setBotDiffMode('uniform')}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        botDiffMode === 'uniform' ? 'bg-[#c89b3c] text-slate-950 font-bold' : 'text-slate-400'
                      }`}
                    >
                      Tüm Botlar
                    </button>
                    <button
                      type="button"
                      onClick={() => setBotDiffMode('separate')}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        botDiffMode === 'separate' ? 'bg-[#c89b3c] text-slate-950 font-bold' : 'text-slate-400'
                      }`}
                    >
                      Ayrı (Takım / Rakip)
                    </button>
                  </div>
                </div>

                {botDiffMode === 'uniform' ? (
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'easy', label: 'Kolay', color: 'emerald' },
                        { id: 'medium', label: 'Orta', color: 'amber' },
                        { id: 'hard', label: 'Zor', color: 'rose' },
                        { id: 'random', label: 'Rastgele', color: 'purple' },
                      ] as const
                    ).map((d) => {
                      const active = uniformBotDiff === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setUniformBotDiff(d.id)}
                          className={`py-1.5 px-1.5 rounded-lg text-xs font-bold border transition-all text-center cursor-pointer ${
                            active
                              ? d.color === 'emerald'
                                ? 'bg-emerald-950/70 border-emerald-400 text-emerald-300 ring-1 ring-emerald-400'
                                : d.color === 'amber'
                                ? 'bg-amber-950/70 border-amber-400 text-amber-300 ring-1 ring-amber-400'
                                : d.color === 'rose'
                                ? 'bg-rose-950/70 border-rose-400 text-rose-300 ring-1 ring-rose-400'
                                : 'bg-purple-950/70 border-purple-400 text-purple-300 ring-1 ring-purple-400'
                              : 'border-slate-800 bg-slate-900/60 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <div>{d.label}</div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-sky-300 shrink-0">Takımındaki Botlar:</span>
                      <div className="grid grid-cols-4 gap-1 flex-1 max-w-[210px]">
                        {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setAllyBotDiff(d)}
                            className={`py-1 text-[11px] font-bold rounded border cursor-pointer ${
                              allyBotDiff === d
                                ? 'bg-sky-950 border-sky-400 text-sky-200 ring-1 ring-sky-400'
                                : 'border-slate-800 bg-slate-900/60 text-slate-400'
                            }`}
                          >
                            {d === 'easy' ? 'Kolay' : d === 'medium' ? 'Orta' : d === 'hard' ? 'Zor' : 'Rast.'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-rose-300 shrink-0">Rakip Botlar:</span>
                      <div className="grid grid-cols-4 gap-1 flex-1 max-w-[210px]">
                        {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setEnemyBotDiff(d)}
                            className={`py-1 text-[11px] font-bold rounded border cursor-pointer ${
                              enemyBotDiff === d
                                ? 'bg-rose-950 border-rose-400 text-rose-200 ring-1 ring-rose-400'
                                : 'border-slate-800 bg-slate-900/60 text-slate-400'
                            }`}
                          >
                            {d === 'easy' ? 'Kolay' : d === 'medium' ? 'Orta' : d === 'hard' ? 'Zor' : 'Rast.'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <button
              disabled={!connected}
              onClick={() => {
                const actualAlly = botDiffMode === 'uniform' ? uniformBotDiff : allyBotDiff;
                const actualEnemy = botDiffMode === 'uniform' ? uniformBotDiff : enemyBotDiff;
                onQuickBotStart(playerName, mode, selectedChamp, selectedSuper, quickTeam, actualAlly, actualEnemy);
              }}
              className="w-full py-3 px-5 rounded-lg bg-[#c89b3c] hover:bg-[#dfb04d] disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-lg"
            >
              <Swords className="w-4 h-4" />
              <span>{connected ? `${champDef.name} (${SUPERS[selectedSuper].name}) ile Başlat` : 'Sunucuya Bağlanıyor...'}</span>
            </button>
          </div>

          <div className="lg:col-span-7 hextech-panel rounded-xl p-6 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-sky-400 font-semibold text-sm">
                <Users className="w-5 h-5" />
                <span>Çok Oyunculu (3v3 Online)</span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  disabled={!connected}
                  onClick={() => onQuickMultiplayerMatch(playerName, selectedChamp, selectedSuper)}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>Hızlı Eşleş</span>
                </button>
                <button
                  onClick={onRefreshRooms}
                  className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Yenile</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[150px]">
                <label className="text-[11px] text-slate-400 block mb-1">Oda Adı</label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  maxLength={28}
                  className="w-full px-3.5 py-2 text-sm rounded-lg hextech-slot text-white focus:outline-none focus:border-sky-400"
                />
              </div>

              <div className="flex flex-col">
                <label className="text-[11px] text-slate-400 mb-1">Varsayılan Bot Zorluğu</label>
                <div className="flex rounded-lg hextech-slot p-1 gap-1">
                  {(['easy', 'medium', 'hard', 'random'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setMpBotDiff(d)}
                      className={`px-2 py-1 text-xs font-bold rounded cursor-pointer transition-colors ${
                        mpBotDiff === d
                          ? d === 'easy'
                            ? 'bg-emerald-600 text-white'
                            : d === 'medium'
                            ? 'bg-amber-600 text-white'
                            : d === 'hard'
                            ? 'bg-rose-600 text-white'
                            : 'bg-purple-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {d === 'easy' ? 'Kolay' : d === 'medium' ? 'Orta' : d === 'hard' ? 'Zor' : 'Rast.'}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={fillWithBots}
                  onChange={(e) => setFillWithBots(e.target.checked)}
                  className="accent-[#c89b3c]"
                />
                <span>Boş slotlara bot ekle</span>
              </label>

              <button
                disabled={!connected}
                onClick={() => onCreateMultiplayerRoom(playerName, roomName, mode, fillWithBots, selectedChamp, selectedSuper, mpBotDiff)}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:bg-slate-800 text-white text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Oda Kur</span>
              </button>
            </div>

            {/* Join by Room Code */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!connected || !joinCode.trim()) return;
                onJoinRoom(joinCode.trim().toUpperCase(), playerName, selectedChamp, selectedSuper);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                maxLength={12}
                placeholder="Oda Kodu Gir (Örn: AB4K9Z)"
                className="flex-1 px-3.5 py-1.5 text-xs font-mono-nums rounded-lg hextech-slot text-white focus:outline-none focus:border-sky-400 uppercase"
              />
              <button
                type="submit"
                disabled={!connected || !joinCode.trim()}
                className="px-4 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-600 disabled:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
              >
                Kodla Katıl
              </button>
            </form>

            <div className="border-t border-slate-800 pt-3">
              <div className="text-xs font-semibold text-slate-400 mb-2">Açık Odalar ({rooms.length})</div>
              {rooms.length === 0 ? (
                <div className="text-xs text-slate-500 py-3 text-center hextech-slot rounded-lg">
                  Açık oda yok. &quot;Hızlı Eşleş&quot; veya &quot;Oda Kur&quot; ile başlatabilirsin.
                </div>
              ) : (
                <div className="space-y-2 max-h-40 overflow-y-auto">
                  {rooms.map((r) => (
                    <div
                      key={r.roomId}
                      className="flex items-center justify-between px-3.5 py-2.5 rounded-lg hextech-slot"
                    >
                      <div>
                        <div className="text-sm font-semibold text-white flex items-center gap-2">
                          <span>{r.name}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-[#785a28]/60 text-[10px] font-mono-nums text-[#f6c453]">
                            {r.roomCode}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400">
                          Mod: {r.mode} · {r.playerCount}/{r.maxHumans} Oyuncu
                        </div>
                      </div>
                      <button
                        disabled={!connected}
                        onClick={() => onJoinRoom(r.roomId, playerName, selectedChamp, selectedSuper)}
                        className="px-3.5 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 disabled:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                      >
                        Katıl
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <ChampionPickerSection
          selectedChamp={activeChampId}
          selectedSuper={activeSuperId}
          champDef={champDef}
          onPickChamp={handlePickChamp}
          onPickSuper={handlePickSuper}
        />
      </div>
    </div>
  );
};

const ChampionPickerSection: React.FC<{
  selectedChamp: ChampionId;
  selectedSuper: SuperId;
  champDef: typeof CHAMPIONS[ChampionId];
  onPickChamp: (id: ChampionId) => void;
  onPickSuper: (id: SuperId) => void;
}> = ({ selectedChamp, selectedSuper, champDef, onPickChamp, onPickSuper }) => {
  return (
    <div className="hextech-panel rounded-xl p-6 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold text-[#f0e6d2]">
          Şampiyon Seçimi
        </h2>
        <span className="text-xs text-slate-400">
          Sağ Tık: Hareket · Sol Tık: Saldır · Q/W/E/R: Yetenek · F: Süper · 1-6: Eşya
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {CHAMPION_LIST.map((c) => {
          const isSelected = c.id === selectedChamp;
          return (
            <button
              key={c.id}
              onClick={() => onPickChamp(c.id)}
              className={`p-3 rounded-lg text-left transition-all cursor-pointer flex flex-col items-start gap-2 ${
                isSelected
                  ? 'bg-[#1a243d] border border-[#f6c453] shadow-lg'
                  : 'hextech-slot hover:border-[#c89b3c]/70'
              }`}
            >
              <ChampionCrestIcon championId={c.id} className="w-11 h-11" />
              <div className="w-full min-w-0">
                <div className="font-display font-bold text-sm text-[#f5eedc] truncate">{c.name}</div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">{c.title}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Champion Details + Q W E R */}
      <div className="border-t border-[#785a28]/40 pt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 space-y-3">
          <div className="flex items-center gap-3.5">
            <ChampionCrestIcon championId={champDef.id} className="w-14 h-14 shrink-0" />
            <div>
              <h3 className="font-display text-xl font-bold text-[#f5eedc]">
                {champDef.name} — {champDef.title}
              </h3>
              <div className="text-xs text-slate-400">
                {champDef.role} · {champDef.attackType === 'melee' ? 'Yakın Dövüş' : champDef.attackType === 'hybrid' ? 'Yakın / Uzak' : 'Uzak Menzil'} · Zorluk: {champDef.difficulty}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs text-slate-300 font-mono-nums">
            <div className="px-3 py-1.5 rounded hextech-slot flex items-center justify-between">
              <span className="text-slate-400">Can</span>
              <span>{champDef.baseStats.maxHp}</span>
            </div>
            <div className="px-3 py-1.5 rounded hextech-slot flex items-center justify-between">
              <span className="text-slate-400">Saldırı</span>
              <span>{champDef.baseStats.ad}</span>
            </div>
            <div className="px-3 py-1.5 rounded hextech-slot flex items-center justify-between">
              <span className="text-slate-400">Zırh</span>
              <span>{champDef.baseStats.armor}</span>
            </div>
            <div className="px-3 py-1.5 rounded hextech-slot flex items-center justify-between">
              <span className="text-slate-400">Menzil</span>
              <span>{champDef.baseStats.attackRange}</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(['Q', 'W', 'E', 'R'] as const).map((slot) => {
            const ab = champDef.abilities[slot];
            return (
              <div
                key={slot}
                className="p-3 rounded-lg hextech-slot flex items-start gap-3"
              >
                <div className="relative shrink-0">
                  <AbilityArtworkIcon slot={slot} color={ab.color} effectTag={ab.effectTag} className="w-9 h-9" />
                  <span className="absolute -bottom-1 -right-1 px-1 rounded bg-[#090e1a] border border-[#c89b3c] text-[9px] font-mono-nums font-bold text-[#f6c453]">
                    {slot}
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#f5eedc] flex items-center gap-1.5">
                    <span>{ab.name}</span>
                    {slot === 'R' && (
                      <span className="text-[10px] text-[#f6c453] font-normal">· Ulti (Sv 6/12/18)</span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">{ab.description}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Süperler Selection (F Key) */}
      <div className="border-t border-[#785a28]/40 pt-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg font-bold text-[#f0e6d2]">
            Süper Seçimi <span className="text-xs font-mono-nums text-[#f6c453] ml-1">[F Tuşu · 1 Özellik]</span>
          </h3>
          <span className="text-xs text-slate-400">
            Seçili Süper: <strong className="text-[#f6c453]">{SUPERS[selectedSuper].name}</strong> ({SUPERS[selectedSuper].cooldown}sn)
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {SUPER_LIST.map((sup) => {
            const active = sup.id === selectedSuper;
            return (
              <button
                key={sup.id}
                type="button"
                onClick={() => onPickSuper(sup.id)}
                className={`p-3 rounded-lg text-left transition-all cursor-pointer flex items-start gap-2.5 ${
                  active
                    ? 'bg-[#1a243d] border border-[#f6c453] shadow-lg'
                    : 'hextech-slot hover:border-[#c89b3c]/70'
                }`}
              >
                <SuperArtworkIcon superId={sup.id} className="w-9 h-9 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#f5eedc]">{sup.name}</span>
                    <span className="text-[10px] font-mono-nums text-[#f6c453] shrink-0">{sup.cooldown}sn</span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{sup.description}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

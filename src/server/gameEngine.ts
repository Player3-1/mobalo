import {
  CHAMPIONS,
  CHAMPION_LIST,
  FOUNTAINS,
  INITIAL_TOWERS,
  ITEMS,
  LANE_WAYPOINTS,
  MAP_HALF_SIZE,
  NEXUS_POS,
  SUPERS,
  SUPER_LIST,
  TIMED_MONSTERS,
  isChampionAtBase,
  xpForLevel,
} from '../shared/gameData.ts';
import type {
  AbilitySlot,
  BotDifficulty,
  BotDifficultySetting,
  BotSlotConfig,
  ChampionId,
  ChampionState,
  ClientMessage,
  DragonBuffKind,
  GameEvent,
  GameSnapshot,
  ItemId,
  LaneId,
  LobbyChatMessage,
  LobbyPlayer,
  MinionState,
  MobBuffKind,
  MonsterState,
  ProjectileState,
  RoomLobbyState,
  RoomSummary,
  ServerMessage,
  SuperId,
  Team,
  TowerState,
} from '../shared/types.ts';

interface InternalProjectile extends ProjectileState {
  prevX?: number;
  prevZ?: number;
  vx: number;
  vz: number;
  speed: number;
  ttl: number;
  ownerId: string;
  damage: number;
  splashDamage?: number;
  hitRadius: number;
  aoeRadius: number;
  slowDuration: number;
  slowAmount: number;
  stunDuration: number;
  weaknessDuration?: number;
  weaknessPct?: number;
  pullToOwner?: boolean;
  isBasic?: boolean;
  isBurnEligible?: boolean;
  isFrostEligible?: boolean;
  targetId?: string;
  pierce: boolean;
  hitIds: Set<string>;
}

interface InternalMinion extends MinionState {
  waypointIdx: number;
  attackCd: number;
  ownerId?: string;
  petAd?: number;
  damagedByIds: Set<string>;
}

interface InternalMonster extends MonsterState {
  homeX: number;
  homeZ: number;
  attackCd: number;
  ad: number;
  aggroId: string | null;
}

interface DelayedAction {
  timer: number;
  fn: () => void;
}

interface InternalChampion extends ChampionState {
  moveTarget: { x: number; z: number } | null;
  attackCd: number;
  botDifficulty: BotDifficulty;
  botLane: LaneId;
  botWaypointIdx: number;
  botThinkTimer: number;
  botLaneSwitchCooldown: number;
  recentAttackers: Map<string, number>;
  shieldTimer: number;
  wolfWRank: number;
  slimeWRank: number;
  slimeWHitIds: Set<string>;
  slimeWTarget: { x: number; z: number } | null;
  titanWTimer: number;
  titanWReductionPct: number;
  titanERank: number;
  weaknessPct: number;
  vulnerabilityPct: number;
  slowAmount: number;
  burnDps: number;
  burnTick: number;
  burnAttackerId: string | null;
  blooderETick: number;
  blooderQBonusDmg: number;
  blooderQLifeSteal: number;
  blooderWRank: number;
  blooderERank: number;
  wizardQRank: number;
  frostAttackCount: number;
  superHealTick: number;
}

export interface ClientConnection {
  id: string;
  sessionToken: string;
  name: string;
  roomId: string | null;
  send: (msg: ServerMessage) => void;
  sendRaw: (raw: string, isSnapshot?: boolean) => void;
}

function distSq(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function clampArena(val: number): number {
  return Math.max(-MAP_HALF_SIZE + 4, Math.min(MAP_HALF_SIZE - 4, val));
}

function angleTo(ax: number, az: number, bx: number, bz: number): number {
  return Math.atan2(bx - ax, bz - az);
}

const BOT_NAMES = [
  'KuzeyKurt',
  'GölgeAvcı',
  'DemirYürek',
  'AlevRuh',
  'AyIşığı',
  'FırtınaKral',
  'ZümrütOk',
  'YıldırımBıçak',
  'KızılŞahin',
];

const BOT_BUILD_ORDER: Record<ChampionId, ItemId[]> = {
  wolf: ['broken_sword', 'rage', 'bloody_fist', 'thorn_armor', 'steel_armor', 'health_potion'],
  blooder: ['broken_sword', 'bloody_fist', 'rage', 'heal_armor', 'steel_armor', 'health_potion'],
  slime: ['broken_sword', 'thorn_armor', 'steel_armor', 'bloody_fist', 'vine', 'health_potion'],
  frogy: ['broken_bow', 'frost_hit', 'double_shot', 'heal_armor', 'steel_armor', 'health_potion'],
  titan: ['thorn_armor', 'steel_armor', 'heal_armor', 'vine', 'broken_sword', 'health_potion'],
  wizard: ['broken_bow', 'divine_bow', 'double_shot', 'burn_hit', 'steel_armor', 'health_potion'],
  archer: ['broken_bow', 'divine_bow', 'double_shot', 'burn_hit', 'heal_armor', 'health_potion'],
};

export class GameRoom {
  public readonly roomId: string;
  public readonly roomCode: string;
  public readonly name: string;
  public readonly mode: '3v3';
  public readonly fillWithBots: boolean;
  public blueBotDifficulty: BotDifficultySetting = 'medium';
  public redBotDifficulty: BotDifficultySetting = 'medium';
  public botSlots: Record<Team, BotSlotConfig[]>;
  public status: 'lobby' | 'playing' | 'ended' = 'lobby';
  public lobbyPlayers: LobbyPlayer[] = [];
  private chatMessages: LobbyChatMessage[] = [];

  private connections = new Map<string, ClientConnection>();
  private playerSessions = new Map<string, string>();
  private disconnectedSessions = new Map<
    string,
    { playerId: string; originalName: string; disconnectedAt: number }
  >();
  private champions = new Map<string, InternalChampion>();
  private minions: InternalMinion[] = [];
  private towers: TowerState[] = [];
  private monsters: InternalMonster[] = [];
  private projectiles: InternalProjectile[] = [];
  private pendingEvents: GameEvent[] = [];
  private delayedActions: DelayedAction[] = [];
  private spawnedMonsterIds = new Set<string>();

  private tickCount = 0;
  private matchTime = 0;
  private waveTimer = 15;
  private nextEntitySeq = 1;
  private winner: Team | null = null;
  private endReason: 'nexus' | 'surrender' | undefined = undefined;
  private surrenderEligibleTeams = new Set<Team>();
  private surrenderVotes: Record<Team, Set<string>> = { blue: new Set(), red: new Set() };
  private leftHumansByTeam: Record<Team, Set<string>> = { blue: new Set(), red: new Set() };
  private blueKills = 0;
  private redKills = 0;
  private endedAt = 0;

  constructor(
    roomId: string,
    roomCode: string,
    name: string,
    mode: '3v3',
    fillWithBots: boolean,
    botSettings?: { blueBotDifficulty?: BotDifficultySetting; redBotDifficulty?: BotDifficultySetting },
  ) {
    this.roomId = roomId;
    this.roomCode = roomCode;
    this.name = name;
    this.mode = mode;
    this.fillWithBots = fillWithBots;
    this.blueBotDifficulty = botSettings?.blueBotDifficulty ?? 'medium';
    this.redBotDifficulty = botSettings?.redBotDifficulty ?? 'medium';
    this.botSlots = {
      blue: Array.from({ length: 3 }, () => ({ difficulty: this.blueBotDifficulty, championId: 'random' as const })),
      red: Array.from({ length: 3 }, () => ({ difficulty: this.redBotDifficulty, championId: 'random' as const })),
    };
  }

  public get maxPerTeam(): number {
    return 3;
  }

  public get humanCount(): number {
    return this.lobbyPlayers.filter((p) => !p.isBot).length;
  }

  public hasOpenHumanSlot(): boolean {
    return this.status === 'lobby' && this.humanCount < this.maxPerTeam * 2;
  }

  public isEmpty(): boolean {
    this.pruneExpiredDisconnects();
    return this.connections.size === 0 && this.disconnectedSessions.size === 0;
  }

  public isFinishedLongAgo(): boolean {
    return this.status === 'ended' && Date.now() - this.endedAt > 60_000;
  }

  public getSummary(): RoomSummary {
    return {
      roomId: this.roomId,
      roomCode: this.roomCode,
      name: this.name,
      mode: this.mode,
      playerCount: this.humanCount,
      maxHumans: this.maxPerTeam * 2,
      fillWithBots: this.fillWithBots,
      status: this.status === 'ended' ? 'playing' : this.status,
    };
  }

  public getLobbyState(): RoomLobbyState {
    return {
      roomId: this.roomId,
      roomCode: this.roomCode,
      name: this.name,
      mode: this.mode,
      status: this.status,
      fillWithBots: this.fillWithBots,
      blueBotDifficulty: this.blueBotDifficulty,
      redBotDifficulty: this.redBotDifficulty,
      botSlots: {
        blue: this.botSlots.blue.map((s) => ({ ...s })),
        red: this.botSlots.red.map((s) => ({ ...s })),
      },
      players: this.lobbyPlayers,
      chat: this.chatMessages,
    };
  }

  public addPlayer(
    conn: ClientConnection,
    preferredChamp?: ChampionId,
    preferredSuper?: SuperId,
    preferredTeam?: Team,
  ): boolean {
    if (this.status !== 'lobby') return false;
    const blueCount = this.lobbyPlayers.filter((p) => p.team === 'blue').length;
    const redCount = this.lobbyPlayers.filter((p) => p.team === 'red').length;
    if (blueCount >= this.maxPerTeam && redCount >= this.maxPerTeam) return false;

    let team: Team = blueCount <= redCount ? 'blue' : 'red';
    if (preferredTeam === 'blue' && blueCount < this.maxPerTeam) team = 'blue';
    else if (preferredTeam === 'red' && redCount < this.maxPerTeam) team = 'red';
    const isHost = this.lobbyPlayers.filter((p) => !p.isBot).length === 0;
    const takenChamps = new Set(this.lobbyPlayers.filter((p) => p.team === team).map((p) => p.championId));
    const defaultChamp =
      preferredChamp && CHAMPIONS[preferredChamp]
        ? preferredChamp
        : CHAMPION_LIST.find((c) => !takenChamps.has(c.id))?.id ?? 'wolf';
    const defaultSuper: SuperId = preferredSuper && SUPERS[preferredSuper] ? preferredSuper : 'heal';

    const lp: LobbyPlayer = {
      id: conn.id,
      name: conn.name,
      team,
      championId: defaultChamp,
      superId: defaultSuper,
      ready: isHost,
      isHost,
      isBot: false,
    };
    this.lobbyPlayers.push(lp);
    this.connections.set(conn.id, conn);
    this.playerSessions.set(conn.id, conn.sessionToken);
    conn.roomId = this.roomId;

    conn.send({ type: 'room_joined', lobby: this.getLobbyState(), selfId: conn.id });
    this.broadcastLobby();
    return true;
  }

  public handleDisconnect(playerId: string) {
    this.connections.delete(playerId);
    const sessionToken = this.playerSessions.get(playerId);
    if (!sessionToken || this.status === 'ended') {
      this.removePlayer(playerId);
      return;
    }

    const lp = this.lobbyPlayers.find((p) => p.id === playerId);
    const champ = this.champions.get(playerId);
    const wasHuman = Boolean(champ ? !champ.isBot : lp && !lp.isBot);
    const originalName = champ
      ? champ.name.replace(/\s*\((Bot|Bağlanıyor)\)$/u, '')
      : lp?.name ?? 'Sihirdar';

    this.disconnectedSessions.set(sessionToken, {
      playerId,
      originalName,
      disconnectedAt: Date.now(),
    });

    if (champ && this.status === 'playing') {
      if (wasHuman) {
        this.leftHumansByTeam[champ.team].add(playerId);
        this.surrenderVotes[champ.team].delete(playerId);
        if (!this.surrenderEligibleTeams.has(champ.team)) {
          this.surrenderEligibleTeams.add(champ.team);
          this.emitEvent({
            type: 'announcement',
            text: `${originalName} bağlantısı koptu. ${champ.team === 'blue' ? 'Mavi' : 'Kırmızı'} takım teslim olabilir!`,
            killerTeam: champ.team,
          });
        }
      }
      champ.isBot = true;
      champ.name = `${originalName} (Bağlanıyor)`;
    }
  }

  public reattachPlayer(conn: ClientConnection): boolean {
    const entry = this.disconnectedSessions.get(conn.sessionToken);
    if (!entry) return false;
    if (Date.now() - entry.disconnectedAt > 30_000) {
      this.pruneExpiredDisconnects();
      return false;
    }

    this.disconnectedSessions.delete(conn.sessionToken);
    conn.id = entry.playerId;
    conn.name = entry.originalName;
    conn.roomId = this.roomId;
    this.connections.set(entry.playerId, conn);
    this.playerSessions.set(entry.playerId, conn.sessionToken);

    const champ = this.champions.get(entry.playerId);
    if (champ && this.status === 'playing') {
      champ.isBot = false;
      champ.name = entry.originalName;
      this.leftHumansByTeam[champ.team].delete(entry.playerId);
      if (this.leftHumansByTeam[champ.team].size === 0) {
        this.surrenderEligibleTeams.delete(champ.team);
        this.surrenderVotes[champ.team].clear();
      }
      conn.send({ type: 'match_started', snapshot: this.buildSnapshot(), selfId: entry.playerId });
      return true;
    }

    if (this.status === 'lobby') {
      conn.send({ type: 'room_joined', lobby: this.getLobbyState(), selfId: entry.playerId });
      this.broadcastLobby();
      return true;
    }

    return false;
  }

  public pruneExpiredDisconnects(now = Date.now()) {
    for (const [token, entry] of this.disconnectedSessions.entries()) {
      if (now - entry.disconnectedAt > 30_000) {
        this.disconnectedSessions.delete(token);
        if (this.status === 'lobby') {
          this.removePlayer(entry.playerId);
        } else if (this.status === 'playing') {
          const champ = this.champions.get(entry.playerId);
          if (champ) {
            champ.isBot = true;
            champ.name = `${entry.originalName} (Bot)`;
            this.leftHumansByTeam[champ.team].add(entry.playerId);
            this.surrenderEligibleTeams.add(champ.team);
          }
        }
      }
    }
  }

  public removePlayer(playerId: string) {
    this.connections.delete(playerId);
    const token = this.playerSessions.get(playerId);
    if (token) {
      this.disconnectedSessions.delete(token);
      this.playerSessions.delete(playerId);
    }
    const idx = this.lobbyPlayers.findIndex((p) => p.id === playerId);
    let lpWasHuman = false;
    if (idx !== -1) {
      const wasHost = this.lobbyPlayers[idx].isHost;
      lpWasHuman = !this.lobbyPlayers[idx].isBot;
      this.lobbyPlayers.splice(idx, 1);
      if (wasHost) {
        const nextHuman = this.lobbyPlayers.find((p) => !p.isBot);
        if (nextHuman) {
          nextHuman.isHost = true;
          nextHuman.ready = true;
        }
      }
      if (this.status === 'lobby') {
        this.broadcastLobby();
      }
    }
    const champ = this.champions.get(playerId);
    if (champ && this.status === 'playing') {
      const wasHuman = !champ.isBot || lpWasHuman || this.leftHumansByTeam[champ.team].has(playerId);
      champ.isBot = true;
      const cleanName = champ.name.replace(/\s*\((Bot|Bağlanıyor)\)$/u, '');
      champ.name = `${cleanName} (Bot)`;
      if (wasHuman) {
        this.leftHumansByTeam[champ.team].add(playerId);
        this.surrenderVotes[champ.team].delete(playerId);
        if (!this.surrenderEligibleTeams.has(champ.team)) {
          this.surrenderEligibleTeams.add(champ.team);
          this.emitEvent({
            type: 'announcement',
            text: `${cleanName} maçtan ayrıldı. ${champ.team === 'blue' ? 'Mavi' : 'Kırmızı'} takım teslim olabilir!`,
            killerTeam: champ.team,
          });
        }
      }
    }
  }

  public handleLobbyMessage(playerId: string, msg: ClientMessage) {
    const lp = this.lobbyPlayers.find((p) => p.id === playerId);
    if (!lp || this.status !== 'lobby') return;

    if (msg.type === 'select_champion') {
      if (CHAMPIONS[msg.championId]) {
        lp.championId = msg.championId;
        this.broadcastLobby();
      }
    } else if (msg.type === 'select_super') {
      if (SUPERS[msg.superId]) {
        lp.superId = msg.superId;
        this.broadcastLobby();
      }
    } else if (msg.type === 'switch_team') {
      const targetTeamCount = this.lobbyPlayers.filter((p) => p.team === msg.team).length;
      if (targetTeamCount < this.maxPerTeam) {
        lp.team = msg.team;
        this.broadcastLobby();
      }
    } else if (msg.type === 'set_bot_difficulty') {
      if (!lp.isHost) return;
      const valid = msg.difficulty === 'easy' || msg.difficulty === 'medium' || msg.difficulty === 'hard' || msg.difficulty === 'random';
      if (!valid) return;
      if (msg.scope === 'all' || msg.scope === 'blue') {
        this.blueBotDifficulty = msg.difficulty;
        this.botSlots.blue = this.botSlots.blue.map((s) => ({ ...s, difficulty: msg.difficulty }));
      }
      if (msg.scope === 'all' || msg.scope === 'red') {
        this.redBotDifficulty = msg.difficulty;
        this.botSlots.red = this.botSlots.red.map((s) => ({ ...s, difficulty: msg.difficulty }));
      }
      this.broadcastLobby();
    } else if (msg.type === 'set_bot_slot') {
      if (!lp.isHost) return;
      const slots = this.botSlots[msg.team];
      if (!slots || msg.slotIndex < 0 || msg.slotIndex >= slots.length) return;
      if (
        msg.difficulty &&
        (msg.difficulty === 'easy' || msg.difficulty === 'medium' || msg.difficulty === 'hard' || msg.difficulty === 'random')
      ) {
        slots[msg.slotIndex].difficulty = msg.difficulty;
        const firstDiff = slots[0]?.difficulty ?? msg.difficulty;
        if (slots.every((s) => s.difficulty === firstDiff)) {
          if (msg.team === 'blue') this.blueBotDifficulty = firstDiff;
          else this.redBotDifficulty = firstDiff;
        }
      }
      if (msg.championId && (msg.championId === 'random' || CHAMPIONS[msg.championId])) {
        slots[msg.slotIndex].championId = msg.championId;
      }
      this.broadcastLobby();
    } else if (msg.type === 'toggle_ready') {
      lp.ready = !lp.ready;
      this.broadcastLobby();
    } else if (msg.type === 'lobby_chat') {
      const text = (msg.text || '').trim().slice(0, 140);
      if (!text) return;
      this.chatMessages.push({
        id: `chat_${this.nextEntitySeq++}`,
        senderName: lp.name,
        team: lp.team,
        text,
        timestamp: Date.now(),
      });
      if (this.chatMessages.length > 30) {
        this.chatMessages.shift();
      }
      this.broadcastLobby();
    } else if (msg.type === 'start_match') {
      if (lp.isHost) {
        this.startMatch();
      }
    }
  }

  public startMatch() {
    if (this.status !== 'lobby') return;
    this.status = 'playing';
    this.tickCount = 0;
    this.matchTime = 0;
    this.waveTimer = 15;
    this.winner = null;
    this.endReason = undefined;
    this.surrenderEligibleTeams.clear();
    this.surrenderVotes = { blue: new Set(), red: new Set() };
    this.leftHumansByTeam = { blue: new Set(), red: new Set() };
    this.blueKills = 0;
    this.redKills = 0;
    this.champions.clear();
    this.minions = [];
    this.monsters = [];
    this.projectiles = [];
    this.pendingEvents = [];
    this.delayedActions = [];
    this.spawnedMonsterIds.clear();

    const teams: Team[] = ['blue', 'red'];
    let botSeq = 1;
    const shuffleLanes = (): LaneId[] => {
      const arr: LaneId[] = ['mid', 'top', 'bot'];
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    };
    const teamLanes: Record<Team, LaneId[]> = {
      blue: shuffleLanes(),
      red: shuffleLanes(),
    };

    const resolveDifficulty = (setting: BotDifficultySetting): BotDifficulty => {
      if (setting === 'easy' || setting === 'medium' || setting === 'hard') return setting;
      const pool: BotDifficulty[] = ['easy', 'medium', 'hard'];
      return pool[Math.floor(Math.random() * pool.length)];
    };

    for (const team of teams) {
      const current = this.lobbyPlayers.filter((p) => p.team === team);
      const needed = this.fillWithBots ? Math.max(0, this.maxPerTeam - current.length) : 0;
      const usedChamps = new Set(current.map((p) => p.championId));
      const teamSlots = this.botSlots[team] ?? [];

      for (let i = 0; i < needed; i++) {
        const slotCfg = teamSlots[current.length + i] ?? {
          difficulty: team === 'blue' ? this.blueBotDifficulty : this.redBotDifficulty,
          championId: 'random' as const,
        };
        let pick: ChampionId;
        if (slotCfg.championId !== 'random' && CHAMPIONS[slotCfg.championId]) {
          pick = slotCfg.championId;
        } else {
          const unused = CHAMPION_LIST.filter((c) => !usedChamps.has(c.id));
          const pool = unused.length > 0 ? unused : CHAMPION_LIST;
          pick = pool[Math.floor(Math.random() * pool.length)].id;
        }
        usedChamps.add(pick);
        const botDiff = resolveDifficulty(slotCfg.difficulty);
        const botId = `bot_${team}_${botSeq++}`;
        const botName = BOT_NAMES[(botSeq + i) % BOT_NAMES.length];
        const botSuper = SUPER_LIST[Math.floor(Math.random() * SUPER_LIST.length)].id;
        this.lobbyPlayers.push({
          id: botId,
          name: `${botName} (Bot)`,
          team,
          championId: pick,
          superId: botSuper,
          ready: true,
          isHost: false,
          isBot: true,
          botDifficulty: botDiff,
        });
      }
    }

    const blueCount = { n: 0 };
    const redCount = { n: 0 };
    for (const lp of this.lobbyPlayers) {
      const counter = lp.team === 'blue' ? blueCount : redCount;
      const idx = counter.n++;
      const lane = teamLanes[lp.team][idx % 3];
      const base = FOUNTAINS[lp.team];
      const offsetAngle = (idx * Math.PI * 2) / Math.max(1, this.maxPerTeam);
      const spawnX = base.x + Math.cos(offsetAngle) * 3.5;
      const spawnZ = base.z + Math.sin(offsetAngle) * 3.5;

      const champ = this.createChampion(
        lp.id,
        lp.name,
        lp.isBot,
        lp.botDifficulty ?? 'medium',
        lp.team,
        lp.championId,
        lp.superId || 'heal',
        spawnX,
        spawnZ,
        lane,
      );
      this.champions.set(lp.id, champ);
    }

    this.towers = INITIAL_TOWERS.map((t) => ({
      id: t.id,
      team: t.team,
      kind: t.kind,
      lane: t.lane,
      x: t.x,
      z: t.z,
      hp: t.maxHp,
      maxHp: t.maxHp,
      alive: true,
      targetId: null,
      attackTimer: 0,
    }));

    const snap = this.buildSnapshot();
    this.broadcast({ type: 'match_started', snapshot: snap });
  }

  private createChampion(
    id: string,
    name: string,
    isBot: boolean,
    botDifficulty: BotDifficulty,
    team: Team,
    championId: ChampionId,
    superId: SuperId,
    x: number,
    z: number,
    botLane: LaneId,
  ): InternalChampion {
    const def = CHAMPIONS[championId];
    const champ: InternalChampion = {
      id,
      name,
      isBot,
      botDifficulty,
      team,
      championId,
      x,
      z,
      rotY: team === 'blue' ? Math.PI * 0.25 : -Math.PI * 0.75,
      vx: 0,
      vz: 0,
      hp: def.baseStats.maxHp,
      maxHp: def.baseStats.maxHp,
      shield: 0,
      level: 1,
      xp: 0,
      xpToNext: xpForLevel(1),
      gold: 500,
      kills: 0,
      deaths: 0,
      assists: 0,
      cs: 0,
      ad: def.baseStats.ad,
      armor: def.baseStats.armor,
      moveSpeed: def.baseStats.moveSpeed,
      attackRange: def.baseStats.attackRange,
      attackSpeed: def.baseStats.attackSpeed,
      lifeSteal: 0,
      damageReductionPct: 0,
      thornsPct: 0,
      skillPoints: 1,
      abilityRanks: { Q: 0, W: 0, E: 0, R: 0 },
      abilityCooldowns: { Q: 0, W: 0, E: 0, R: 0 },
      items: [null, null, null, null, null, null],
      itemCounts: [0, 0, 0, 0, 0, 0],
      itemCooldowns: [0, 0, 0, 0, 0, 0],
      alive: true,
      respawnTimer: 0,
      stunTimer: 0,
      slowTimer: 0,
      recalling: false,
      recallTimer: 0,
      dragonBuff: null,
      dragonBuffTimer: 0,
      mobBuffs: [],
      wolfWAuraTimer: 0,
      blooderQReady: false,
      blooderWTimer: 0,
      blooderETimer: 0,
      slimeWTimer: 0,
      titanETimer: 0,
      titanBlockCharges: 0,
      wizardQReady: false,
      wizardWTimer: 0,
      rageTimer: 0,
      weaknessTimer: 0,
      vulnerabilityTimer: 0,
      burnTimer: 0,
      superId,
      superCooldown: 0,
      superHealTimer: 0,
      superMightTimer: 0,
      superShieldTimer: 0,
      superTerrorTimer: 0,
      attackAnimTimer: 0,
      castAnimTimer: 0,
      targetEntityId: null,
      moveTarget: null,
      attackCd: 0,
      botLane,
      botWaypointIdx: team === 'blue' ? 1 : LANE_WAYPOINTS[botLane].length - 2,
      botThinkTimer: 0,
      botLaneSwitchCooldown: 0,
      recentAttackers: new Map(),
      shieldTimer: 0,
      wolfWRank: 1,
      slimeWRank: 1,
      slimeWHitIds: new Set(),
      slimeWTarget: null,
      titanWTimer: 0,
      titanWReductionPct: 0,
      titanERank: 1,
      weaknessPct: 0,
      vulnerabilityPct: 0,
      slowAmount: 0.35,
      burnDps: 0,
      burnTick: 0,
      burnAttackerId: null,
      blooderETick: 0,
      blooderQBonusDmg: 0,
      blooderQLifeSteal: 0,
      blooderWRank: 1,
      blooderERank: 1,
      wizardQRank: 1,
      frostAttackCount: 0,
      superHealTick: 0,
    };
    this.recomputeStats(champ, false);
    return champ;
  }

  private getDamageBuffPct(c: InternalChampion): number {
    let pct = 0;
    if (c.rageTimer > 0) pct += 0.5;
    if (c.superMightTimer > 0) pct += 0.5;
    if (c.superTerrorTimer > 0) pct += 0.1;
    if (c.dragonBuff === 'fire' || c.dragonBuff === 'mega') pct += 0.25;
    if (c.mobBuffs.includes('snake')) pct += 0.08;
    if (c.mobBuffs.includes('dinosaur')) pct += 0.2;
    return pct;
  }

  private recomputeStats(c: InternalChampion, preserveHpRatio = true) {
    const def = CHAMPIONS[c.championId];
    const lvlBonus = c.level - 1;
    const prevMaxHp = c.maxHp || def.baseStats.maxHp;

    // +25% HP per level, +15% AD per level
    const maxHp = def.baseStats.maxHp * (1 + 0.25 * lvlBonus);
    let baseAd = def.baseStats.ad * (1 + 0.15 * lvlBonus);
    let armor = def.baseStats.armor;
    let moveSpeed = def.baseStats.moveSpeed;
    let lifeSteal = 0;
    let damageReductionPct = 0;
    let thornsPct = 0;

    for (const itemId of c.items) {
      if (!itemId) continue;
      const item = ITEMS[itemId];
      if (!item) continue;
      baseAd += item.stats.ad ?? 0;
      armor += item.stats.armor ?? 0;
      lifeSteal += item.stats.lifeSteal ?? 0;
      damageReductionPct += item.stats.damageReductionPct ?? 0;
      thornsPct += item.stats.thornsPct ?? 0;
    }

    // Active champion / item buffs
    if (c.blooderWTimer > 0) {
      lifeSteal += 0.15 + 0.03 * (c.blooderWRank - 1);
    }
    if (c.blooderETimer > 0) {
      thornsPct += 0.35 + 0.05 * (c.blooderERank - 1);
      lifeSteal += 0.2 + 0.02 * (c.blooderERank - 1);
    }
    if (c.titanWTimer > 0) {
      damageReductionPct += c.titanWReductionPct;
    }
    if (c.superShieldTimer > 0) {
      damageReductionPct += 0.5;
    }
    if (c.superTerrorTimer > 0) {
      lifeSteal += 0.4;
    }

    // Dragon & Timed Mob buffs
    if (c.dragonBuff === 'ice' || c.dragonBuff === 'mega') {
      damageReductionPct += 0.25;
    }
    if (c.mobBuffs.includes('frog')) {
      damageReductionPct += 0.05;
    }
    if (c.mobBuffs.includes('bat')) {
      lifeSteal += 0.09;
    }
    if (c.mobBuffs.includes('dinosaur')) {
      lifeSteal += 0.05;
    }

    // Slime W rolls at 2x speed
    if (c.slimeWTimer > 0) {
      moveSpeed *= 2.0;
    }
    // Slow debuff
    if (c.slowTimer > 0) {
      moveSpeed *= Math.max(0.2, 1 - c.slowAmount);
    }

    const dmgBuffPct = this.getDamageBuffPct(c);
    const finalAd = baseAd * Math.max(0.2, 1 + dmgBuffPct);

    c.maxHp = Math.round(maxHp);
    c.ad = Math.max(1, Math.round(finalAd));
    c.armor = Math.round(armor);
    c.moveSpeed = Number(moveSpeed.toFixed(2));
    c.attackSpeed = Number((def.baseStats.attackSpeed * (1 + lvlBonus * 0.015)).toFixed(2));
    // Lifesteal capped at 40% for standard champions, up to 100% for Blooder & Terror super
    const lsCap = c.championId === 'blooder' || c.superTerrorTimer > 0 ? 1.0 : 0.4;
    c.lifeSteal = Math.min(lsCap, lifeSteal);
    c.damageReductionPct = Math.min(0.85, damageReductionPct);
    c.thornsPct = thornsPct;

    if (preserveHpRatio) {
      const hpDiff = c.maxHp - prevMaxHp;
      if (hpDiff > 0) c.hp = Math.min(c.maxHp, c.hp + hpDiff);
    }
    c.hp = Math.min(c.maxHp, Math.max(0, c.hp));
  }

  public handleGameMessage(playerId: string, msg: ClientMessage) {
    if (this.status !== 'playing') return;
    const c = this.champions.get(playerId);
    if (!c) return;

    if (msg.type === 'cmd_surrender') {
      if (c.isBot || !this.surrenderEligibleTeams.has(c.team)) return;
      const team = c.team;
      this.surrenderVotes[team].add(c.id);
      const activeHumanCount = Array.from(this.champions.values()).filter(
        (ch) => ch.team === team && !ch.isBot,
      ).length;
      const needed = Math.max(1, activeHumanCount);

      if (this.surrenderVotes[team].size >= needed) {
        const winnerTeam: Team = team === 'blue' ? 'red' : 'blue';
        const losingNexus = this.towers.find((t) => t.team === team && t.kind === 'nexus');
        this.finishMatch(
          winnerTeam,
          losingNexus,
          'surrender',
          `${team === 'blue' ? 'Mavi' : 'Kırmızı'} Takım Teslim Oldu!`,
        );
        this.broadcast({ type: 'snapshot', snapshot: this.buildSnapshot() }, true);
      } else {
        this.emitEvent({
          type: 'announcement',
          text: `${team === 'blue' ? 'Mavi' : 'Kırmızı'} Takım Teslim Oylaması: ${this.surrenderVotes[team].size}/${needed}`,
          killerTeam: team,
        });
        this.broadcast({ type: 'snapshot', snapshot: this.buildSnapshot() }, true);
      }
      return;
    }

    if (!c.alive) return;

    switch (msg.type) {
      case 'cmd_steer': {
        if (c.championId === 'slime' && c.slimeWTimer > 0) {
          c.slimeWTarget = { x: clampArena(msg.tx), z: clampArena(msg.tz) };
        }
        break;
      }
      case 'cmd_move': {
        c.recalling = false;
        c.targetEntityId = null;
        if (c.championId === 'slime' && c.slimeWTimer > 0) {
          c.slimeWTarget = { x: clampArena(msg.x), z: clampArena(msg.z) };
          break;
        }
        c.moveTarget = { x: clampArena(msg.x), z: clampArena(msg.z) };
        break;
      }
      case 'cmd_attack_move': {
        c.recalling = false;
        const tx = clampArena(msg.x);
        const tz = clampArena(msg.z);
        if (c.championId === 'slime' && c.slimeWTimer > 0) {
          c.targetEntityId = null;
          c.slimeWTarget = { x: tx, z: tz };
          break;
        }

        // If Wizard Q is ready and player left-clicks near an injured ally, heal them!
        if (c.wizardQReady) {
          const ally = this.findNearestAllyNear(c, tx, tz, 6);
          if (ally) {
            this.triggerWizardHeal(c, ally);
            return;
          }
        }

        let nearestId: string | null = null;
        let bestScore = 12.5;
        for (const ch of this.champions.values()) {
          if (ch.team !== c.team && ch.alive) {
            const d = dist(tx, tz, ch.x, ch.z);
            const score = d <= 2.2 ? d : d - 0.35;
            if (d <= 12 && score < bestScore) {
              bestScore = score;
              nearestId = ch.id;
            }
          }
        }
        for (const m of this.minions) {
          if (m.team !== c.team && m.hp > 0) {
            const d = dist(tx, tz, m.x, m.z);
            if (d <= 12 && d < bestScore) {
              bestScore = d;
              nearestId = m.id;
            }
          }
        }
        for (const mon of this.monsters) {
          if (mon.alive) {
            const d = dist(tx, tz, mon.x, mon.z);
            if (d <= 12 && d < bestScore) {
              bestScore = d;
              nearestId = mon.id;
            }
          }
        }
        for (const tow of this.towers) {
          if (tow.team !== c.team && tow.alive && this.canAttackStructure(tow)) {
            const d = dist(tx, tz, tow.x, tow.z);
            if (d <= 12.5 && d < bestScore) {
              bestScore = d;
              nearestId = tow.id;
            }
          }
        }
        if (!nearestId) {
          let fallbackD = Infinity;
          const reach = c.attackRange + 5;
          for (const m of this.minions) {
            if (m.team !== c.team && m.hp > 0 && dist(c.x, c.z, m.x, m.z) <= reach) {
              const d = dist(tx, tz, m.x, m.z);
              if (d < fallbackD) {
                fallbackD = d;
                nearestId = m.id;
              }
            }
          }
          for (const ch of this.champions.values()) {
            if (ch.team !== c.team && ch.alive && dist(c.x, c.z, ch.x, ch.z) <= reach) {
              const d = dist(tx, tz, ch.x, ch.z);
              if (d < fallbackD) {
                fallbackD = d;
                nearestId = ch.id;
              }
            }
          }
          for (const mon of this.monsters) {
            if (mon.alive && dist(c.x, c.z, mon.x, mon.z) <= reach + 1.5) {
              const d = dist(tx, tz, mon.x, mon.z);
              if (d < fallbackD) {
                fallbackD = d;
                nearestId = mon.id;
              }
            }
          }
          for (const tow of this.towers) {
            if (tow.team !== c.team && tow.alive && this.canAttackStructure(tow) && dist(c.x, c.z, tow.x, tow.z) <= reach + 2.5) {
              const d = dist(tx, tz, tow.x, tow.z);
              if (d < fallbackD) {
                fallbackD = d;
                nearestId = tow.id;
              }
            }
          }
        }
        if (nearestId) {
          c.targetEntityId = nearestId;
          c.moveTarget = null;
        }
        break;
      }
      case 'cmd_attack': {
        c.recalling = false;
        if (c.championId === 'slime' && c.slimeWTimer > 0) {
          const target = this.findEntityPos(msg.targetId, c.team);
          if (target) {
            c.slimeWTarget = { x: clampArena(target.x), z: clampArena(target.z) };
          }
          break;
        }
        const tgtChamp = this.champions.get(msg.targetId);
        if (c.wizardQReady && tgtChamp && tgtChamp.team === c.team && tgtChamp.id !== c.id && tgtChamp.alive) {
          this.triggerWizardHeal(c, tgtChamp);
          return;
        }
        c.targetEntityId = msg.targetId;
        c.moveTarget = null;
        break;
      }
      case 'cmd_cast': {
        this.castAbility(c, msg.slot, clampArena(msg.tx), clampArena(msg.tz));
        break;
      }
      case 'cmd_super': {
        this.castSuper(c, clampArena(msg.tx), clampArena(msg.tz));
        break;
      }
      case 'cmd_upgrade': {
        this.upgradeAbility(c, msg.slot);
        break;
      }
      case 'cmd_buy': {
        this.buyItem(c, msg.itemId);
        break;
      }
      case 'cmd_sell': {
        this.sellItem(c, msg.slotIndex);
        break;
      }
      case 'cmd_use_item': {
        this.useActiveItem(c, msg.slotIndex, clampArena(msg.tx), clampArena(msg.tz));
        break;
      }
      case 'cmd_swap_items': {
        this.swapItems(c, msg.fromSlot, msg.toSlot);
        break;
      }
      case 'cmd_recall': {
        if (!c.recalling && c.stunTimer <= 0) {
          c.recalling = true;
          c.recallTimer = 6.0;
          c.moveTarget = null;
          c.targetEntityId = null;
          this.emitEvent({
            type: 'vfx',
            vfxKind: 'recall',
            x: c.x,
            z: c.z,
            color: '#38bdf8',
            radius: 2.6,
            targetPlayerId: c.id,
          });
        }
        break;
      }
    }
  }

  private upgradeAbility(c: InternalChampion, slot: AbilitySlot): boolean {
    if (c.skillPoints <= 0) return false;
    const def = CHAMPIONS[c.championId].abilities[slot];
    const rank = c.abilityRanks[slot];
    if (rank >= def.maxRank) return false;

    // R unlocks/upgrades strictly at levels 6, 12, and 18
    if (slot === 'R') {
      const requiredLevel = rank === 0 ? 6 : rank === 1 ? 12 : 18;
      if (c.level < requiredLevel) return false;
    }

    c.abilityRanks[slot] = rank + 1;
    c.skillPoints -= 1;
    this.emitEvent({ type: 'sfx', sfxKind: 'gold', targetPlayerId: c.id });
    return true;
  }

  private canEquipItem(c: InternalChampion, itemId: ItemId): { ok: boolean; reason?: string } {
    const item = ITEMS[itemId];
    if (!item) return { ok: false };
    const champType = CHAMPIONS[c.championId].attackType;

    if (item.restriction === 'melee' && champType !== 'melee' && champType !== 'hybrid') {
      return { ok: false, reason: 'Bu eşya yalnızca yakın menzilli şampiyonlar içindir.' };
    }
    if (item.restriction === 'ranged' && champType !== 'ranged' && champType !== 'hybrid') {
      return { ok: false, reason: 'Bu eşya yalnızca uzak menzilli şampiyonlar içindir.' };
    }
    if (item.exclusiveWith && c.items.includes(item.exclusiveWith)) {
      return { ok: false, reason: `${item.name}, ${ITEMS[item.exclusiveWith].name} ile birlikte alınamaz.` };
    }
    const maxAllowed = item.maxCount ?? 1;
    const owned = c.items.reduce((acc, x, i) => (x === itemId ? acc + (c.itemCounts[i] || 1) : acc), 0);
    if (owned >= maxAllowed) {
      return { ok: false, reason: `${item.name} en fazla ${maxAllowed} adet taşınabilir.` };
    }
    return { ok: true };
  }

  private buyItem(c: InternalChampion, itemId: ItemId): boolean {
    if (!c.isBot && !isChampionAtBase(c.x, c.z, c.team)) return false;
    const item = ITEMS[itemId];
    if (!item || c.gold < item.cost) return false;
    const check = this.canEquipItem(c, itemId);
    if (!check.ok) return false;

    // Stack Can İksiri into a single slot (max 5x)
    if (itemId === 'health_potion') {
      const stackIdx = c.items.findIndex((id, i) => id === 'health_potion' && (c.itemCounts[i] || 1) < 5);
      if (stackIdx !== -1) {
        c.gold -= item.cost;
        c.itemCounts[stackIdx] = (c.itemCounts[stackIdx] || 1) + 1;
        this.emitEvent({ type: 'sfx', sfxKind: 'gold', targetPlayerId: c.id });
        return true;
      }
    }

    const emptyIdx = c.items.indexOf(null);
    if (emptyIdx === -1) return false;

    c.gold -= item.cost;
    c.items[emptyIdx] = itemId;
    c.itemCounts[emptyIdx] = 1;
    c.itemCooldowns[emptyIdx] = 0;
    this.recomputeStats(c, true);
    this.emitEvent({ type: 'sfx', sfxKind: 'gold', targetPlayerId: c.id });
    return true;
  }

  private sellItem(c: InternalChampion, slotIndex: number): boolean {
    if (!c.isBot && !isChampionAtBase(c.x, c.z, c.team)) return false;
    if (slotIndex < 0 || slotIndex >= 6) return false;
    const itemId = c.items[slotIndex];
    if (!itemId) return false;
    const item = ITEMS[itemId];
    c.gold += Math.round(item.cost * 0.7);
    const count = c.itemCounts[slotIndex] || 1;
    if (count > 1) {
      c.itemCounts[slotIndex] = count - 1;
    } else {
      c.items[slotIndex] = null;
      c.itemCounts[slotIndex] = 0;
      c.itemCooldowns[slotIndex] = 0;
      this.recomputeStats(c, true);
    }
    return true;
  }

  private swapItems(c: InternalChampion, fromSlot: number, toSlot: number): boolean {
    if (fromSlot < 0 || fromSlot >= 6 || toSlot < 0 || toSlot >= 6 || fromSlot === toSlot) return false;
    const tmpItem = c.items[fromSlot];
    const tmpCount = c.itemCounts[fromSlot];
    const tmpCd = c.itemCooldowns[fromSlot];
    c.items[fromSlot] = c.items[toSlot];
    c.itemCounts[fromSlot] = c.itemCounts[toSlot];
    c.itemCooldowns[fromSlot] = c.itemCooldowns[toSlot];
    c.items[toSlot] = tmpItem;
    c.itemCounts[toSlot] = tmpCount;
    c.itemCooldowns[toSlot] = tmpCd;
    return true;
  }

  private useActiveItem(c: InternalChampion, slotIndex: number, tx: number, tz: number): boolean {
    if (slotIndex < 0 || slotIndex >= 6) return false;
    const itemId = c.items[slotIndex];
    if (!itemId) return false;
    const item = ITEMS[itemId];
    if (!item.active || c.itemCooldowns[slotIndex] > 0) return false;

    if (item.active.type === 'potion') {
      const remaining = (c.itemCounts[slotIndex] || 1) - 1;
      if (remaining <= 0) {
        c.items[slotIndex] = null;
        c.itemCounts[slotIndex] = 0;
        c.itemCooldowns[slotIndex] = 0;
      } else {
        c.itemCounts[slotIndex] = remaining;
        c.itemCooldowns[slotIndex] = item.active.cooldown;
      }
      c.castAnimTimer = 0.45;
      const healAmt = Math.round(c.maxHp * 0.07);
      c.hp = Math.min(c.maxHp, c.hp + healAmt);
      this.emitEvent({
        type: 'vfx',
        vfxKind: 'potion',
        x: c.x,
        z: c.z,
        color: '#22c55e',
        radius: 2.5,
        targetPlayerId: c.id,
      });
      this.emitEvent({ type: 'damage', x: c.x, z: c.z, amount: healAmt, isHeal: true });
    } else if (item.active.type === 'axe_strike') {
      const target = this.findNearestEnemyForItem(c, tx, tz, 9.5);
      if (!target) return false;
      c.itemCooldowns[slotIndex] = item.active.cooldown;
      c.rotY = angleTo(c.x, c.z, target.x, target.z);
      c.attackAnimTimer = 0.42;
      this.emitEvent({
        type: 'vfx',
        vfxKind: 'axe_cleave',
        x: c.x,
        z: c.z,
        tx: target.x,
        tz: target.z,
        angle: c.rotY,
        color: '#ea580c',
        radius: 3.4,
        targetPlayerId: c.id,
      });
      const dealt = this.applyHitByEntityKind(c, target.id, target.kind, 105, '#ea580c');
      if (dealt > 0 && c.lifeSteal > 0 && c.alive) {
        const prevHp = c.hp;
        const healAmt = Math.round(dealt * c.lifeSteal);
        if (healAmt > 0) {
          c.hp = Math.min(c.maxHp, c.hp + healAmt);
          const gained = Math.round(c.hp - prevHp);
          if (gained >= 1) {
            this.emitEvent({ type: 'damage', x: c.x, z: c.z, amount: gained, isHeal: true });
          }
        }
      }
    } else if (item.active.type === 'vine_root') {
      const enemyChamp = this.findNearestEnemyChamp(c, tx, tz, 10.5);
      if (!enemyChamp) return false;
      c.itemCooldowns[slotIndex] = item.active.cooldown;
      c.rotY = angleTo(c.x, c.z, enemyChamp.x, enemyChamp.z);
      c.castAnimTimer = 0.35;
      enemyChamp.stunTimer = Math.max(enemyChamp.stunTimer, 2.0);
      enemyChamp.moveTarget = null;
      this.emitEvent({
        type: 'vfx',
        vfxKind: 'vine',
        x: enemyChamp.x,
        z: enemyChamp.z,
        tx: c.x,
        tz: c.z,
        color: '#16a34a',
        radius: 2.6,
        targetPlayerId: c.id,
      });
    } else if (item.active.type === 'rage_buff') {
      c.itemCooldowns[slotIndex] = item.active.cooldown;
      c.castAnimTimer = 0.35;
      c.rageTimer = 3.0;
      this.recomputeStats(c, true);
      this.emitEvent({
        type: 'vfx',
        vfxKind: 'rage',
        x: c.x,
        z: c.z,
        color: '#dc2626',
        radius: 3.4,
        targetPlayerId: c.id,
      });
    }

    c.recalling = false;
    this.emitEvent({ type: 'sfx', sfxKind: 'spell', x: c.x, z: c.z });
    return true;
  }

  private getSpellMultiplier(attacker: InternalChampion, victim?: InternalChampion): number {
    let pct = this.getDamageBuffPct(attacker);
    if (victim && attacker.championId === 'wolf' && attacker.wolfWAuraTimer > 0) {
      if (dist(attacker.x, attacker.z, victim.x, victim.z) <= 6.2) {
        pct += 0.3 + 0.05 * (attacker.wolfWRank - 1);
      }
    }
    let mult = Math.max(0.2, 1 + pct);
    if (attacker.weaknessTimer > 0) {
      mult *= Math.max(0.1, 1 - attacker.weaknessPct);
    }
    return mult;
  }

  private getBasicAttackMultiplier(attacker: InternalChampion, victim?: InternalChampion): number {
    // c.ad already includes Rage/Blooder W/E/Dragons/Mobs; only add Wolf W aura + Frogy Weakness here
    let mult = 1.0;
    if (victim && attacker.championId === 'wolf' && attacker.wolfWAuraTimer > 0) {
      if (dist(attacker.x, attacker.z, victim.x, victim.z) <= 6.2) {
        mult += 0.3 + 0.05 * (attacker.wolfWRank - 1);
      }
    }
    if (attacker.weaknessTimer > 0) {
      mult *= Math.max(0.1, 1 - attacker.weaknessPct);
    }
    return mult;
  }

  private castSuper(c: InternalChampion, tx: number, tz: number): boolean {
    if (!c.alive || c.superCooldown > 0) return false;
    const def = SUPERS[c.superId];
    if (!def) return false;

    if (c.superId === 'heal') {
      c.superCooldown = def.cooldown;
      c.recalling = false;
      c.castAnimTimer = 0.35;
      const instantHeal = Math.round(c.maxHp * 0.5);
      c.hp = Math.min(c.maxHp, c.hp + instantHeal);
      c.superHealTimer = 3.0;
      c.superHealTick = 0;
      this.emitEvent({ type: 'vfx', vfxKind: 'heal', x: c.x, z: c.z, color: def.color, radius: 3.4, targetPlayerId: c.id });
      this.emitEvent({ type: 'damage', x: c.x, z: c.z, amount: instantHeal, isHeal: true });
      this.emitEvent({ type: 'sfx', sfxKind: 'spell', x: c.x, z: c.z });
      return true;
    }

    if (c.superId === 'might') {
      c.superCooldown = def.cooldown;
      c.recalling = false;
      c.castAnimTimer = 0.35;
      c.superMightTimer = 5.0;
      this.recomputeStats(c, true);
      this.emitEvent({ type: 'vfx', vfxKind: 'rage', x: c.x, z: c.z, color: def.color, radius: 3.4, targetPlayerId: c.id });
      this.emitEvent({ type: 'sfx', sfxKind: 'spell', x: c.x, z: c.z });
      return true;
    }

    if (c.superId === 'shield') {
      c.superCooldown = def.cooldown;
      c.recalling = false;
      c.castAnimTimer = 0.35;
      c.superShieldTimer = 4.0;
      this.recomputeStats(c, true);
      this.emitEvent({ type: 'vfx', vfxKind: 'shield', x: c.x, z: c.z, color: def.color, radius: 3.4, targetPlayerId: c.id });
      this.emitEvent({ type: 'sfx', sfxKind: 'spell', x: c.x, z: c.z });
      return true;
    }

    if (c.superId === 'terror') {
      c.superCooldown = def.cooldown;
      c.recalling = false;
      c.castAnimTimer = 0.35;
      c.superTerrorTimer = 3.0;
      this.recomputeStats(c, true);
      this.emitEvent({ type: 'vfx', vfxKind: 'rage', x: c.x, z: c.z, color: def.color, radius: 3.4, targetPlayerId: c.id });
      this.emitEvent({ type: 'sfx', sfxKind: 'spell', x: c.x, z: c.z });
      return true;
    }

    if (c.stunTimer > 0) return false;

    if (c.superId === 'poison') {
      const enemy = this.findNearestEnemyChamp(c, tx, tz, 6.5);
      if (!enemy || (!c.isBot && dist(tx, tz, enemy.x, enemy.z) > 6.5)) return false;
      c.superCooldown = def.cooldown;
      c.recalling = false;
      c.castAnimTimer = 0.35;
      c.rotY = angleTo(c.x, c.z, enemy.x, enemy.z);
      enemy.weaknessTimer = Math.max(enemy.weaknessTimer, 6.0);
      enemy.weaknessPct = Math.max(enemy.weaknessPct, 0.5);
      enemy.slowTimer = Math.max(enemy.slowTimer, 6.0);
      enemy.slowAmount = Math.max(enemy.slowAmount, 0.25);
      this.recomputeStats(enemy, true);
      this.emitEvent({
        type: 'vfx',
        vfxKind: 'beam',
        x: c.x,
        z: c.z,
        tx: enemy.x,
        tz: enemy.z,
        color: def.color,
        radius: 2.6,
      });
      this.emitEvent({ type: 'vfx', vfxKind: 'burst', x: enemy.x, z: enemy.z, color: def.color, radius: 2.8 });
      this.emitEvent({ type: 'sfx', sfxKind: 'spell', x: c.x, z: c.z });
      return true;
    }

    if (c.superId === 'flash') {
      const d = dist(c.x, c.z, tx, tz);
      const maxFlash = 36;
      const nx = d <= maxFlash ? clampArena(tx) : clampArena(c.x + ((tx - c.x) / d) * maxFlash);
      const nz = d <= maxFlash ? clampArena(tz) : clampArena(c.z + ((tz - c.z) / d) * maxFlash);
      const oldX = c.x;
      const oldZ = c.z;
      c.superCooldown = def.cooldown;
      c.recalling = false;
      c.x = nx;
      c.z = nz;
      c.rotY = d > 0.1 ? angleTo(oldX, oldZ, nx, nz) : c.rotY;
      c.moveTarget = null;
      this.emitEvent({
        type: 'vfx',
        vfxKind: 'flash',
        x: oldX,
        z: oldZ,
        tx: nx,
        tz: nz,
        color: def.color,
        radius: 3.0,
        targetPlayerId: c.id,
      });
      this.emitEvent({ type: 'sfx', sfxKind: 'spell', x: nx, z: nz });
      return true;
    }

    if (c.superId === 'execute') {
      let best: InternalChampion | null = null;
      let bestCursorDist = Infinity;
      for (const ch of this.champions.values()) {
        if (ch.team !== c.team && ch.alive && ch.hp <= ch.maxHp * 0.4 && dist(c.x, c.z, ch.x, ch.z) <= 20) {
          const cd = dist(tx, tz, ch.x, ch.z);
          if (cd < bestCursorDist) {
            bestCursorDist = cd;
            best = ch;
          }
        }
      }
      if (!best || (!c.isBot && bestCursorDist > 11)) return false;
      c.superCooldown = def.cooldown;
      c.recalling = false;
      c.castAnimTimer = 0.4;
      c.rotY = angleTo(c.x, c.z, best.x, best.z);
      const lethal = Math.max(1, Math.round(best.hp + best.shield));
      best.titanBlockCharges = 0;
      best.shield = 0;
      best.hp = 0;
      this.emitEvent({
        type: 'vfx',
        vfxKind: 'execute',
        x: c.x,
        z: c.z,
        tx: best.x,
        tz: best.z,
        color: def.color,
        radius: 3.8,
        targetPlayerId: c.id,
      });
      this.emitEvent({ type: 'damage', x: best.x, z: best.z, amount: lethal, color: '#ef4444', isCrit: true });
      this.handleChampionDeath(best, c);
      this.emitEvent({ type: 'sfx', sfxKind: 'spell', x: c.x, z: c.z });
      return true;
    }

    return false;
  }

  private castAbility(c: InternalChampion, slot: AbilitySlot, tx: number, tz: number): boolean {
    if (c.stunTimer > 0) return false;
    const rank = c.abilityRanks[slot];
    if (rank <= 0) return false;
    if (c.abilityCooldowns[slot] > 0) return false;

    const ab = CHAMPIONS[c.championId].abilities[slot];
    c.abilityCooldowns[slot] = ab.cooldown;
    c.recalling = false;
    c.castAnimTimer = 0.35;
    const ang = angleTo(c.x, c.z, tx, tz);
    if (ab.targetType !== 'self') {
      c.rotY = ang;
    }

    this.emitEvent({ type: 'sfx', sfxKind: 'spell', x: c.x, z: c.z });

    // ==================== WOLF ====================
    if (c.championId === 'wolf') {
      if (slot === 'Q') {
        const oldX = c.x;
        const oldZ = c.z;
        const d = Math.min(ab.range, Math.max(1.0, dist(c.x, c.z, tx, tz)));
        const nx = clampArena(c.x + Math.sin(ang) * d);
        const nz = clampArena(c.z + Math.cos(ang) * d);
        c.x = nx;
        c.z = nz;
        c.moveTarget = null;
        this.emitEvent({
          type: 'vfx',
          vfxKind: 'leap',
          leapStyle: 'wolf_q',
          x: oldX,
          z: oldZ,
          tx: nx,
          tz: nz,
          color: ab.color,
          radius: ab.radius,
          targetPlayerId: c.id,
        });
        const dmg = 125 * (1 + 0.3 * (rank - 1));
        this.dealAoESpellDamage(c, c.x, c.z, ab.radius, dmg, ab.color, { armorPenPct: 0.1 });
        return true;
      }
      if (slot === 'W') {
        c.wolfWRank = rank;
        c.wolfWAuraTimer = 6.0;
        this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: c.x, z: c.z, color: ab.color, radius: ab.radius });
        return true;
      }
      if (slot === 'E') {
        const shieldAmt = Math.round(c.maxHp * (0.15 + 0.03 * (rank - 1)));
        c.shield += shieldAmt;
        c.shieldTimer = 6.0;
        this.emitEvent({ type: 'vfx', vfxKind: 'shield', x: c.x, z: c.z, color: ab.color, radius: 3.0 });
        return true;
      }
      if (slot === 'R') {
        const oldX = c.x;
        const oldZ = c.z;
        const d = Math.min(ab.range, Math.max(3, dist(c.x, c.z, tx, tz)));
        const nx = clampArena(c.x + Math.sin(ang) * d);
        const nz = clampArena(c.z + Math.cos(ang) * d);
        c.x = nx;
        c.z = nz;
        c.moveTarget = null;
        this.emitEvent({
          type: 'vfx',
          vfxKind: 'leap',
          leapStyle: 'wolf_r',
          x: oldX,
          z: oldZ,
          tx: nx,
          tz: nz,
          color: ab.color,
          radius: ab.radius,
          targetPlayerId: c.id,
        });
        const lockDur = 1.59 + 0.07 * (rank - 1);
        const hitRatio = 0.9 + 0.06 * (rank - 1);
        const target = this.findNearestEnemyForItem(c, c.x, c.z, ab.radius + 1.5);
        if (target) {
          const enemyChamp = target.kind === 'champ' ? this.champions.get(target.id) : undefined;
          if (enemyChamp) {
            enemyChamp.stunTimer = Math.max(enemyChamp.stunTimer, lockDur);
          }
          // 3 rapid consecutive strikes (interacts properly with Titan R block charges!)
          for (let strike = 0; strike < 3; strike++) {
            this.delayedActions.push({
              timer: 0.16 + strike * 0.2,
              fn: () => {
                if (!c.alive) return;
                c.attackAnimTimer = 0.22;
                const dmg = c.ad * hitRatio * this.getBasicAttackMultiplier(c, enemyChamp);
                this.emitEvent({
                  type: 'vfx',
                  vfxKind: 'slash',
                  x: c.x,
                  z: c.z,
                  tx: target.x,
                  tz: target.z,
                  angle: c.rotY,
                  color: '#ef4444',
                  radius: 2.5,
                  targetPlayerId: c.id,
                });
                this.applyHitByEntityKind(c, target.id, target.kind, dmg, '#ef4444');
              },
            });
          }
        }
        return true;
      }
    }

    // ==================== BLOODER ====================
    if (c.championId === 'blooder') {
      if (slot === 'Q') {
        c.blooderQReady = true;
        c.blooderQBonusDmg = 0.25 + 0.04 * (rank - 1);
        c.blooderQLifeSteal = 0.2 + 0.03 * (rank - 1);
        this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: c.x, z: c.z, color: '#ef4444', radius: 2.2 });
        return true;
      }
      if (slot === 'W') {
        c.blooderWRank = rank;
        c.blooderWTimer = 3.0;
        this.recomputeStats(c, true);
        this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: c.x, z: c.z, color: '#e11d48', radius: 2.8 });
        return true;
      }
      if (slot === 'E') {
        c.blooderERank = rank;
        c.blooderETimer = 4.0;
        c.blooderETick = 0;
        this.recomputeStats(c, true);
        this.emitEvent({ type: 'vfx', vfxKind: 'burst', x: c.x, z: c.z, color: '#be123c', radius: 3.0 });
        return true;
      }
      if (slot === 'R') {
        const oldX = c.x;
        const oldZ = c.z;
        const d = Math.min(ab.range, Math.max(3, dist(c.x, c.z, tx, tz)));
        const nx = clampArena(c.x + Math.sin(ang) * d);
        const nz = clampArena(c.z + Math.cos(ang) * d);
        c.x = nx;
        c.z = nz;
        c.moveTarget = null;
        this.emitEvent({
          type: 'vfx',
          vfxKind: 'leap',
          leapStyle: 'blooder_r',
          x: oldX,
          z: oldZ,
          tx: nx,
          tz: nz,
          color: ab.color,
          radius: ab.radius,
          targetPlayerId: c.id,
        });
        const baseDmg = 506 * (1 + 0.2 * (rank - 1));
        let hitTarget: { id: string; kind: 'champ' | 'minion' | 'monster'; x: number; z: number } | null = null;
        let bestScore = Infinity;
        for (const ch of this.champions.values()) {
          if (ch.team !== c.team && ch.alive) {
            const segD = this.pointToSegmentDist(ch.x, ch.z, oldX, oldZ, nx, nz);
            const endD = dist(nx, nz, ch.x, ch.z);
            if (segD <= 2.6 || endD <= ab.radius + 1.5) {
              const score = Math.min(segD, endD);
              if (score < bestScore) {
                bestScore = score;
                hitTarget = { id: ch.id, kind: 'champ', x: ch.x, z: ch.z };
              }
            }
          }
        }
        if (!hitTarget) {
          hitTarget = this.findNearestEnemyForItem(c, nx, nz, ab.radius + 1.5);
        }
        if (hitTarget) {
          const enemyChamp = hitTarget.kind === 'champ' ? this.champions.get(hitTarget.id) : undefined;
          const dealt = this.applyHitByEntityKind(
            c,
            hitTarget.id,
            hitTarget.kind,
            baseDmg * this.getSpellMultiplier(c, enemyChamp),
            ab.color,
          );
          if (dealt > 0) {
            const totalSteal = Math.min(1.0, 0.21 + c.lifeSteal);
            const healAmt = Math.round(dealt * totalSteal);
            if (healAmt > 0) {
              c.hp = Math.min(c.maxHp, c.hp + healAmt);
              this.emitEvent({ type: 'damage', x: c.x, z: c.z, amount: healAmt, isHeal: true });
            }
          }
        }
        return true;
      }
    }

    // ==================== SLIME ====================
    if (c.championId === 'slime') {
      if (slot === 'Q') {
        // Limit to max 2 active mini-slime pets per Slime
        const ownedPets = this.minions.filter((m) => m.isPet && m.ownerId === c.id);
        if (ownedPets.length >= 2) {
          ownedPets[0].hp = 0;
        }
        const petHp = Math.round(c.maxHp * (0.5 + 0.04 * (rank - 1)));
        const petAd = Math.round(c.ad * (0.4 + 0.04 * (rank - 1)));
        this.minions.push({
          id: `pet_${this.nextEntitySeq++}`,
          team: c.team,
          lane: c.botLane,
          kind: 'slime_pet',
          isPet: true,
          ownerId: c.id,
          petAd,
          x: clampArena(c.x + Math.sin(c.rotY) * 2.0),
          z: clampArena(c.z + Math.cos(c.rotY) * 2.0),
          rotY: c.rotY,
          hp: petHp,
          maxHp: petHp,
          attackAnimTimer: 0,
          waypointIdx: 0,
          attackCd: 0,
          damagedByIds: new Set(),
        });
        this.emitEvent({ type: 'vfx', vfxKind: 'burst', x: c.x, z: c.z, color: ab.color, radius: 2.5 });
        return true;
      }
      if (slot === 'W') {
        c.slimeWRank = rank;
        c.slimeWTimer = 1.5 + 0.25 * (rank - 1);
        c.slimeWHitIds.clear();
        c.recalling = false;
        c.targetEntityId = null;
        c.moveTarget = null;
        c.slimeWTarget = { x: clampArena(tx), z: clampArena(tz) };
        if (dist(c.x, c.z, tx, tz) > 0.15) {
          c.rotY = angleTo(c.x, c.z, tx, tz);
        }
        this.recomputeStats(c, true);
        this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: c.x, z: c.z, color: ab.color, radius: 3.0 });
        return true;
      }
      if (slot === 'E') {
        const dmg = 254 * (1 + 0.24 * (rank - 1)) * this.getSpellMultiplier(c);
        this.spawnProjectile(c, ang, ab.range, 32, dmg, ab.color, 'slime_ball', 1.8, 0, 0, 0, 0);
        return true;
      }
      if (slot === 'R') {
        // Deals %22 (+%5/lvl) of targets' max HP in AoE — MOBS EXCLUDED!
        const pct = 0.22 + 0.05 * (rank - 1);
        this.emitEvent({
          type: 'vfx',
          vfxKind: 'leap',
          leapStyle: 'slime_r',
          x: c.x,
          z: c.z,
          tx: c.x,
          tz: c.z,
          color: ab.color,
          radius: ab.radius,
          targetPlayerId: c.id,
        });
        const rSq = ab.radius * ab.radius;
        for (const enemy of this.champions.values()) {
          if (enemy.team !== c.team && enemy.alive && distSq(c.x, c.z, enemy.x, enemy.z) <= rSq) {
            const raw = enemy.maxHp * pct * this.getSpellMultiplier(c, enemy);
            this.applyDamageToChampion(c, enemy, raw, { color: ab.color });
          }
        }
        for (const m of this.minions) {
          if (m.team !== c.team && m.hp > 0 && distSq(c.x, c.z, m.x, m.z) <= rSq) {
            this.applyDamageToMinion(c, m, m.maxHp * pct);
          }
        }
        return true;
      }
    }

    // ==================== FROGY ====================
    if (c.championId === 'frogy') {
      if (slot === 'Q') {
        const tongueRange = ab.range;
        const slowPct = 0.4 + 0.05 * (rank - 1);
        const dmg = 106 * (1 + 0.1 * (rank - 1)) * this.getSpellMultiplier(c);
        this.spawnProjectile(c, ang, tongueRange, 38, dmg, ab.color, 'tongue', 1.9, 0, 2.0, slowPct, 0, true);
        return true;
      }
      if (slot === 'W') {
        const oldX = c.x;
        const oldZ = c.z;
        const leapRange = ab.range * (1 + 0.17 * (rank - 1));
        const d = Math.min(leapRange, Math.max(2.5, dist(c.x, c.z, tx, tz)));
        const nx = clampArena(c.x + Math.sin(ang) * d);
        const nz = clampArena(c.z + Math.cos(ang) * d);
        c.x = nx;
        c.z = nz;
        c.moveTarget = null;
        this.emitEvent({
          type: 'vfx',
          vfxKind: 'leap',
          leapStyle: 'frogy_w',
          x: oldX,
          z: oldZ,
          tx: nx,
          tz: nz,
          color: ab.color,
          radius: 2.6,
          targetPlayerId: c.id,
        });
        return true;
      }
      if (slot === 'E') {
        const dur = 2.3 + 0.35 * (rank - 1);
        const debuffStrength = 0.25 + 0.03 * (rank - 1);
        const dmg = 202 * (1 + 0.12 * (rank - 1));
        const hitX = clampArena(c.x + Math.sin(ang) * 4.5);
        const hitZ = clampArena(c.z + Math.cos(ang) * 4.5);
        this.emitEvent({ type: 'vfx', vfxKind: 'burst', x: hitX, z: hitZ, color: ab.color, radius: ab.radius });
        for (const enemy of this.champions.values()) {
          if (enemy.team !== c.team && enemy.alive && dist(hitX, hitZ, enemy.x, enemy.z) <= ab.radius + 1.2) {
            enemy.weaknessTimer = dur;
            enemy.weaknessPct = debuffStrength;
            enemy.vulnerabilityTimer = dur;
            enemy.vulnerabilityPct = debuffStrength;
            this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: enemy.x, z: enemy.z, color: '#a3e635', radius: 2.2 });
          }
        }
        this.dealAoESpellDamage(c, hitX, hitZ, ab.radius + 1.2, dmg, ab.color, {});
        return true;
      }
      if (slot === 'R') {
        const oldX = c.x;
        const oldZ = c.z;
        const d = Math.min(ab.range, Math.max(2.0, dist(c.x, c.z, tx, tz)));
        const nx = clampArena(c.x + Math.sin(ang) * d);
        const nz = clampArena(c.z + Math.cos(ang) * d);
        c.x = nx;
        c.z = nz;
        c.moveTarget = null;
        this.emitEvent({
          type: 'vfx',
          vfxKind: 'leap',
          leapStyle: 'frogy_r',
          x: oldX,
          z: oldZ,
          tx: nx,
          tz: nz,
          color: ab.color,
          radius: ab.radius,
          targetPlayerId: c.id,
        });
        const dmg = 404 * (1 + 0.15 * (rank - 1));
        const slowDur = 2.0 + 0.5 * (rank - 1);
        this.dealAoESpellDamage(c, c.x, c.z, ab.radius, dmg, ab.color, { slowDuration: slowDur, slowAmount: 0.2 });
        return true;
      }
    }

    // ==================== TITAN ====================
    if (c.championId === 'titan') {
      if (slot === 'Q') {
        const shieldAmt = Math.round(c.maxHp * (0.15 + 0.03 * (rank - 1)));
        c.shield += shieldAmt;
        c.shieldTimer = 4.0;
        const dmg = 75 * (1 + 0.15 * (rank - 1));
        this.emitEvent({ type: 'vfx', vfxKind: 'shield', x: c.x, z: c.z, color: ab.color, radius: ab.radius });
        this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: c.x, z: c.z, color: ab.color, radius: ab.radius });
        this.dealAoESpellDamage(c, c.x, c.z, ab.radius, dmg, ab.color, {});
        return true;
      }
      if (slot === 'W') {
        const dur = 3.5 + 0.2 * (rank - 1);
        const redPct = 0.2 + 0.02 * (rank - 1);
        for (const ally of this.champions.values()) {
          if (ally.team === c.team && ally.alive && dist(c.x, c.z, ally.x, ally.z) <= ab.radius) {
            ally.titanWTimer = dur;
            ally.titanWReductionPct = redPct;
            this.recomputeStats(ally, true);
            this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: ally.x, z: ally.z, color: ab.color, radius: 2.5 });
          }
        }
        return true;
      }
      if (slot === 'E') {
        const oldX = c.x;
        const oldZ = c.z;
        const d = Math.min(ab.range, Math.max(1.5, dist(c.x, c.z, tx, tz)));
        const nx = clampArena(c.x + Math.sin(ang) * d);
        const nz = clampArena(c.z + Math.cos(ang) * d);
        c.x = nx;
        c.z = nz;
        c.moveTarget = null;
        const dmg = 90 * (1 + 0.15 * (rank - 1));
        const stunDur = 1.1 + 0.1 * (rank - 1);
        this.emitEvent({
          type: 'vfx',
          vfxKind: 'leap',
          leapStyle: 'titan_e',
          x: oldX,
          z: oldZ,
          tx: nx,
          tz: nz,
          color: ab.color,
          radius: ab.radius,
          targetPlayerId: c.id,
        });
        this.dealAoESpellDamage(c, nx, nz, ab.radius, dmg, ab.color, { stunDuration: stunDur });
        return true;
      }
      if (slot === 'R') {
        c.titanBlockCharges = rank >= 3 ? 2 : 1;
        const healAmt = Math.round(c.maxHp * (0.1 + 0.02 * (rank - 1)));
        const prevHp = c.hp;
        c.hp = Math.min(c.maxHp, c.hp + healAmt);
        const gained = Math.round(c.hp - prevHp);
        if (gained >= 1) {
          this.emitEvent({ type: 'damage', x: c.x, z: c.z, amount: gained, isHeal: true });
        }
        this.emitEvent({ type: 'vfx', vfxKind: 'shield', x: c.x, z: c.z, color: ab.color, radius: ab.radius });
        this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: c.x, z: c.z, color: ab.color, radius: ab.radius });
        for (const enemy of this.champions.values()) {
          if (enemy.team !== c.team && enemy.alive && dist(c.x, c.z, enemy.x, enemy.z) <= ab.radius) {
            enemy.slowTimer = Math.max(enemy.slowTimer, 2.0);
            enemy.slowAmount = Math.max(enemy.slowAmount, 0.35);
            this.recomputeStats(enemy, true);
          }
        }
        return true;
      }
    }

    // ==================== WIZARD ====================
    if (c.championId === 'wizard') {
      if (slot === 'Q') {
        c.wizardQRank = rank;
        const ally = this.findNearestAllyNear(c, tx, tz, 6.5);
        if (ally) {
          this.triggerWizardHeal(c, ally);
        } else {
          // Arm next attack to heal an ally when clicked
          c.wizardQReady = true;
          this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: c.x, z: c.z, color: '#4ade80', radius: 2.2 });
        }
        return true;
      }
      if (slot === 'W') {
        c.wizardWTimer = 3.25 + 0.25 * (rank - 1);
        this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: c.x, z: c.z, color: ab.color, radius: 2.6 });
        return true;
      }
      if (slot === 'E') {
        const dmg = 175 * (1 + 0.25 * (rank - 1)) * this.getSpellMultiplier(c);
        this.spawnProjectile(c, ang, ab.range, 32, dmg, ab.color, 'fireball', 1.6, ab.radius, 0, 0, 0);
        return true;
      }
      if (slot === 'R') {
        const dmg = 345 * (1 + 0.33 * (rank - 1));
        const endX = clampArena(c.x + Math.sin(ang) * ab.range);
        const endZ = clampArena(c.z + Math.cos(ang) * ab.range);
        this.emitEvent({
          type: 'vfx',
          vfxKind: 'beam',
          x: c.x,
          z: c.z,
          tx: endX,
          tz: endZ,
          color: ab.color,
          radius: ab.radius,
        });
        this.dealLineSpellDamage(c, c.x, c.z, ang, ab.range, ab.radius, dmg, ab.color);
        return true;
      }
    }

    // ==================== ARCHER ====================
    if (c.championId === 'archer') {
      if (slot === 'Q') {
        const dmg = 125 * (1 + 0.11 * (rank - 1)) * this.getSpellMultiplier(c);
        this.spawnProjectile(c, ang, ab.range, 38, dmg, ab.color, 'arrow', 1.8, 0, 0, 0, 0);
        return true;
      }
      if (slot === 'W') {
        const dmg = 110 * (1 + 0.22 * (rank - 1)) * this.getSpellMultiplier(c);
        this.spawnProjectile(c, ang, ab.range, 40, dmg, ab.color, 'pierce_arrow', 1.8, 0, 0, 0, 0, false, true);
        return true;
      }
      if (slot === 'E') {
        const directDmg = 90 * (1 + 0.15 * (rank - 1)) * this.getSpellMultiplier(c);
        const splashDmg = 45 * (1 + 0.15 * (rank - 1)) * this.getSpellMultiplier(c);
        const projId = `proj_${this.nextEntitySeq++}`;
        this.projectiles.push({
          id: projId,
          team: c.team,
          prevX: c.x,
          prevZ: c.z,
          x: c.x + Math.sin(ang) * 0.35,
          z: c.z + Math.cos(ang) * 0.35,
          tx: c.x + Math.sin(ang) * ab.range,
          tz: c.z + Math.cos(ang) * ab.range,
          vx: Math.sin(ang) * 35,
          vz: Math.cos(ang) * 35,
          speed: 35,
          ttl: (ab.range + 0.6) / 35,
          ownerId: c.id,
          damage: directDmg,
          splashDamage: splashDmg,
          color: ab.color,
          radius: 1.5,
          kind: 'fireball',
          hitRadius: 1.5,
          aoeRadius: ab.radius,
          slowDuration: 0,
          slowAmount: 0,
          stunDuration: 0,
          pierce: false,
          hitIds: new Set(),
        });
        return true;
      }
      if (slot === 'R') {
        const d = Math.min(ab.range, dist(c.x, c.z, tx, tz));
        const ix = clampArena(c.x + Math.sin(ang) * d);
        const iz = clampArena(c.z + Math.cos(ang) * d);
        const dmg = 240 * (1 + 0.3 * (rank - 1));
        this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: ix, z: iz, color: ab.color, radius: ab.radius });
        this.emitEvent({ type: 'vfx', vfxKind: 'sky_arrow', x: ix, z: iz, color: ab.color, radius: ab.radius });
        this.delayedActions.push({
          timer: 0.35,
          fn: () => {
            this.emitEvent({ type: 'vfx', vfxKind: 'meteor', x: ix, z: iz, color: ab.color, radius: ab.radius });
            this.dealAoESpellDamage(c, ix, iz, ab.radius, dmg, ab.color, {});
          },
        });
        return true;
      }
    }

    return true;
  }

  private findNearestAllyNear(c: InternalChampion, tx: number, tz: number, maxCursorDist: number): InternalChampion | null {
    let best: InternalChampion | null = null;
    let bestScore = Infinity;
    for (const ally of this.champions.values()) {
      if (ally.team === c.team && ally.id !== c.id && ally.alive && dist(c.x, c.z, ally.x, ally.z) <= 16) {
        const dCursor = dist(tx, tz, ally.x, ally.z);
        if (dCursor <= maxCursorDist && dCursor < bestScore) {
          bestScore = dCursor;
          best = ally;
        }
      }
    }
    return best;
  }

  private triggerWizardHeal(c: InternalChampion, ally: InternalChampion) {
    c.wizardQReady = false;
    const pct = 0.2 + 0.04 * (c.wizardQRank - 1);
    const healAmt = Math.round(ally.maxHp * pct);
    ally.hp = Math.min(ally.maxHp, ally.hp + healAmt);
    this.emitEvent({ type: 'vfx', vfxKind: 'heal', x: ally.x, z: ally.z, color: '#4ade80', radius: 3.0 });
    this.emitEvent({ type: 'damage', x: ally.x, z: ally.z, amount: healAmt, isHeal: true });
  }

  private findNearestEnemyForItem(
    c: InternalChampion,
    tx: number,
    tz: number,
    maxRange: number,
  ): { id: string; kind: 'champ' | 'minion' | 'monster'; x: number; z: number } | null {
    let best: { id: string; kind: 'champ' | 'minion' | 'monster'; x: number; z: number } | null = null;
    let bestDist = Infinity;

    for (const ch of this.champions.values()) {
      if (ch.team !== c.team && ch.alive && dist(c.x, c.z, ch.x, ch.z) <= maxRange) {
        const d = dist(tx, tz, ch.x, ch.z);
        if (d < bestDist) {
          bestDist = d;
          best = { id: ch.id, kind: 'champ', x: ch.x, z: ch.z };
        }
      }
    }
    if (best) return best;

    for (const m of this.minions) {
      if (m.team !== c.team && m.hp > 0 && dist(c.x, c.z, m.x, m.z) <= maxRange) {
        const d = dist(tx, tz, m.x, m.z);
        if (d < bestDist) {
          bestDist = d;
          best = { id: m.id, kind: 'minion', x: m.x, z: m.z };
        }
      }
    }
    if (best) return best;

    for (const mon of this.monsters) {
      if (mon.alive && dist(c.x, c.z, mon.x, mon.z) <= maxRange) {
        const d = dist(tx, tz, mon.x, mon.z);
        if (d < bestDist) {
          bestDist = d;
          best = { id: mon.id, kind: 'monster', x: mon.x, z: mon.z };
        }
      }
    }
    return best;
  }

  private findNearestEnemyChamp(c: InternalChampion, tx: number, tz: number, maxRange: number): InternalChampion | null {
    let best: InternalChampion | null = null;
    let bestDist = Infinity;
    for (const ch of this.champions.values()) {
      if (ch.team !== c.team && ch.alive && dist(c.x, c.z, ch.x, ch.z) <= maxRange) {
        const d = dist(tx, tz, ch.x, ch.z);
        if (d < bestDist) {
          bestDist = d;
          best = ch;
        }
      }
    }
    return best;
  }

  private spawnProjectile(
    owner: InternalChampion,
    angle: number,
    range: number,
    speed: number,
    damage: number,
    color: string,
    kind: ProjectileState['kind'],
    hitRadius: number,
    aoeRadius: number,
    slowDuration: number,
    slowAmount: number,
    stunDuration: number,
    pullToOwner = false,
    pierce = false,
  ) {
    const id = `proj_${this.nextEntitySeq++}`;
    this.projectiles.push({
      id,
      team: owner.team,
      prevX: owner.x,
      prevZ: owner.z,
      x: owner.x + Math.sin(angle) * 0.35,
      z: owner.z + Math.cos(angle) * 0.35,
      tx: owner.x + Math.sin(angle) * range,
      tz: owner.z + Math.cos(angle) * range,
      vx: Math.sin(angle) * speed,
      vz: Math.cos(angle) * speed,
      speed,
      ttl: (range + 0.6) / speed,
      ownerId: owner.id,
      damage,
      color,
      radius: hitRadius,
      kind,
      hitRadius,
      aoeRadius,
      slowDuration,
      slowAmount,
      stunDuration,
      pullToOwner,
      pierce,
      hitIds: new Set(),
    });
  }

  private dealLineSpellDamage(
    attacker: InternalChampion,
    sx: number,
    sz: number,
    ang: number,
    range: number,
    width: number,
    baseDamage: number,
    color: string,
  ) {
    const dx = Math.sin(ang);
    const dz = Math.cos(ang);
    const check = (ex: number, ez: number, pad: number, onHit: () => void) => {
      const px = ex - sx;
      const pz = ez - sz;
      const proj = px * dx + pz * dz;
      if (proj < -1.2 || proj > range + 1.2) return;
      const perp = Math.abs(px * dz - pz * dx);
      if (perp <= width + pad) onHit();
    };

    for (const enemy of this.champions.values()) {
      if (enemy.team !== attacker.team && enemy.alive) {
        check(enemy.x, enemy.z, 0.5, () => {
          const dmg = baseDamage * this.getSpellMultiplier(attacker, enemy);
          this.applyDamageToChampion(attacker, enemy, dmg, { color });
        });
      }
    }
    const neutralDmg = baseDamage * this.getSpellMultiplier(attacker);
    for (const m of this.minions) {
      if (m.team !== attacker.team && m.hp > 0) {
        check(m.x, m.z, m.kind === 'mega' ? 1.1 : 0.85, () => this.applyDamageToMinion(attacker, m, neutralDmg));
      }
    }
    for (const mon of this.monsters) {
      if (mon.alive) {
        check(mon.x, mon.z, 1.2, () => this.applyDamageToMonster(attacker, mon, neutralDmg));
      }
    }
  }

  private dealAoESpellDamage(
    attacker: InternalChampion,
    cx: number,
    cz: number,
    radius: number,
    baseDamage: number,
    color: string,
    opts: {
      armorPenPct?: number;
      slowDuration?: number;
      slowAmount?: number;
      stunDuration?: number;
      excludeId?: string;
    },
  ) {
    const rSq = radius * radius;
    for (const enemy of this.champions.values()) {
      if (
        enemy.id !== opts.excludeId &&
        enemy.team !== attacker.team &&
        enemy.alive &&
        distSq(cx, cz, enemy.x, enemy.z) <= rSq
      ) {
        if (opts.slowDuration && opts.slowDuration > 0) {
          enemy.slowTimer = Math.max(enemy.slowTimer, opts.slowDuration);
          enemy.slowAmount = Math.max(enemy.slowAmount, opts.slowAmount ?? 0.3);
          this.recomputeStats(enemy, true);
        }
        if (opts.stunDuration && opts.stunDuration > 0) {
          enemy.stunTimer = Math.max(enemy.stunTimer, opts.stunDuration);
        }
        const dmg = baseDamage * this.getSpellMultiplier(attacker, enemy);
        this.applyDamageToChampion(attacker, enemy, dmg, { color, armorPenPct: opts.armorPenPct });
      }
    }
    const neutralDmg = baseDamage * this.getSpellMultiplier(attacker);
    for (const m of this.minions) {
      const mPad = m.kind === 'mega' ? 1.1 : 0.85;
      const mRadSq = (radius + mPad) * (radius + mPad);
      if (m.id !== opts.excludeId && m.team !== attacker.team && m.hp > 0 && distSq(cx, cz, m.x, m.z) <= mRadSq) {
        this.applyDamageToMinion(attacker, m, neutralDmg);
      }
    }
    for (const mon of this.monsters) {
      const monRadSq = (radius + 1.1) * (radius + 1.1);
      if (mon.id !== opts.excludeId && mon.alive && distSq(cx, cz, mon.x, mon.z) <= monRadSq) {
        this.applyDamageToMonster(attacker, mon, neutralDmg);
      }
    }
  }

  public tick(dt: number) {
    if (this.status !== 'playing') return;

    this.pruneExpiredDisconnects();
    this.tickCount++;
    this.matchTime += dt;

    // 0. Process delayed actions (e.g. Wolf R 3-hit combo, Archer R skyfall)
    for (let i = this.delayedActions.length - 1; i >= 0; i--) {
      this.delayedActions[i].timer -= dt;
      if (this.delayedActions[i].timer <= 0) {
        const fn = this.delayedActions[i].fn;
        this.delayedActions.splice(i, 1);
        fn();
      }
    }

    // 1. Timed Dragons & Timed Jungle Mobs
    this.checkTimedSpawns();

    // 2. Minion waves every 18 seconds
    this.waveTimer += dt;
    if (this.waveTimer >= 18) {
      this.waveTimer = 0;
      this.spawnMinionWave();
    }

    // 3. Update champions
    for (const c of this.champions.values()) {
      this.updateChampion(c, dt);
    }

    // 4. Update bots AI
    for (const c of this.champions.values()) {
      if (c.isBot && c.alive) {
        this.updateBotAI(c, dt);
      }
    }

    // 5. Update minions & pets
    this.updateMinions(dt);

    // 6. Update towers
    this.updateTowers(dt);

    // 7. Update jungle monsters
    this.updateMonsters(dt);

    // 8. Update projectiles
    this.updateProjectiles(dt);

    // 9. Broadcast snapshot (serialize once per room tick)
    const snapshot = this.buildSnapshot();
    this.broadcast({ type: 'snapshot', snapshot }, true);
  }

  private checkTimedSpawns() {
    for (const spec of TIMED_MONSTERS) {
      if (this.matchTime >= spec.spawnTimeSec && !this.spawnedMonsterIds.has(spec.id)) {
        this.spawnedMonsterIds.add(spec.id);

        if (spec.isDragon) {
          // Despawn previous unkilled dragon (active player dragon buffs stay for full 5m)
          this.monsters = this.monsters.filter((m) => !m.isDragon);
        }

        this.monsters.push({
          id: spec.id,
          kind: spec.kind,
          name: spec.name,
          isDragon: spec.isDragon,
          x: spec.x,
          z: spec.z,
          homeX: spec.x,
          homeZ: spec.z,
          rotY: 0,
          hp: spec.maxHp,
          maxHp: spec.maxHp,
          alive: true,
          respawnTimer: 0,
          attackCd: 0,
          ad: spec.ad,
          aggroId: null,
        });

        this.emitEvent({
          type: 'vfx',
          vfxKind: 'meteor',
          x: spec.x,
          z: spec.z,
          color: spec.isDragon ? '#f97316' : '#a3e635',
          radius: 6.0,
        });
        this.emitEvent({
          type: 'announcement',
          text: `${spec.name} Arenada Doğdu! (${spec.buffSummary})`,
        });
      }
    }
  }

  private spawnMinionWave() {
    const lanes: LaneId[] = ['top', 'mid', 'bot'];
    const teams: Team[] = ['blue', 'red'];

    for (const team of teams) {
      for (const lane of lanes) {
        const wps = LANE_WAYPOINTS[lane];
        const startWp = team === 'blue' ? wps[0] : wps[wps.length - 1];
        const nextWp = team === 'blue' ? wps[1] : wps[wps.length - 2];
        const ang = angleTo(startWp.x, startWp.z, nextWp.x, nextWp.z);

        const destroyedEnemyLaneTowers = this.towers.filter(
          (t) =>
            t.team !== team &&
            t.lane === lane &&
            (t.kind === 'outer' || t.kind === 'inner') &&
            !t.alive,
        ).length;

        const frontKinds: ('melee' | 'caster' | 'mega')[] = ['melee', 'melee', 'melee'];
        const backKinds: ('melee' | 'caster' | 'mega')[] =
          destroyedEnemyLaneTowers >= 2
            ? ['caster', 'caster', 'mega', 'caster']
            : destroyedEnemyLaneTowers === 1
              ? ['caster', 'caster', 'caster']
              : ['caster', 'caster'];

        const spawnRow = (rowKinds: ('melee' | 'caster' | 'mega')[], forwardOffset: number) => {
          rowKinds.forEach((kind, idx) => {
            const lateralOffset = (idx - (rowKinds.length - 1) / 2) * 2.05;
            const hp =
              kind === 'mega'
                ? 1250 + Math.floor(this.matchTime * 1.4)
                : kind === 'melee'
                  ? 280 + Math.floor(this.matchTime * 0.5)
                  : 185 + Math.floor(this.matchTime * 0.35);
            this.minions.push({
              id: `min_${this.nextEntitySeq++}`,
              team,
              lane,
              kind,
              x: clampArena(startWp.x + Math.sin(ang) * forwardOffset + Math.cos(ang) * lateralOffset),
              z: clampArena(startWp.z + Math.cos(ang) * forwardOffset - Math.sin(ang) * lateralOffset),
              rotY: ang,
              hp,
              maxHp: hp,
              attackAnimTimer: 0,
              waypointIdx: team === 'blue' ? 1 : wps.length - 2,
              attackCd: 0,
              damagedByIds: new Set(),
            });
          });
        };

        spawnRow(frontKinds, 1.45);
        spawnRow(backKinds, -1.25);
      }
    }
  }

  private updateChampion(c: InternalChampion, dt: number) {
    if (!c.alive) {
      c.respawnTimer -= dt;
      if (c.respawnTimer <= 0) {
        const base = FOUNTAINS[c.team];
        c.alive = true;
        c.x = base.x + (Math.random() - 0.5) * 4;
        c.z = base.z + (Math.random() - 0.5) * 4;
        c.hp = c.maxHp;
        c.shield = 0;
        c.stunTimer = 0;
        c.slowTimer = 0;
        c.burnTimer = 0;
        c.weaknessTimer = 0;
        c.vulnerabilityTimer = 0;
        c.superHealTimer = 0;
        c.superMightTimer = 0;
        c.superShieldTimer = 0;
        c.superTerrorTimer = 0;
        c.superHealTick = 0;
        c.moveTarget = null;
        c.targetEntityId = null;
        if (c.isBot) {
          const humanLanes = new Set<LaneId>();
          const otherBotLanes = new Set<LaneId>();
          for (const ally of this.champions.values()) {
            if (ally.team === c.team && ally.id !== c.id) {
              if (!ally.isBot && ally.alive) {
                const dl = this.detectChampionLane(ally);
                if (dl) humanLanes.add(dl);
              } else if (ally.isBot) {
                otherBotLanes.add(ally.botLane);
              }
            }
          }
          const freeLanes = (['mid', 'top', 'bot'] as LaneId[]).filter(
            (l) => !humanLanes.has(l) && !otherBotLanes.has(l),
          );
          if (freeLanes.length > 0 && (otherBotLanes.has(c.botLane) || humanLanes.has(c.botLane) || Math.random() < 0.5)) {
            c.botLane = freeLanes[Math.floor(Math.random() * freeLanes.length)];
          }
          this.resetBotWaypointForLane(c);
        }
        this.recomputeStats(c, true);
      }
      return;
    }

    let needRecompute = false;
    const slots: AbilitySlot[] = ['Q', 'W', 'E', 'R'];
    for (const s of slots) {
      if (c.abilityCooldowns[s] > 0) c.abilityCooldowns[s] = Math.max(0, c.abilityCooldowns[s] - dt);
    }
    for (let i = 0; i < 6; i++) {
      if (c.itemCooldowns[i] > 0) c.itemCooldowns[i] = Math.max(0, c.itemCooldowns[i] - dt);
    }
    if (c.superCooldown > 0) c.superCooldown = Math.max(0, c.superCooldown - dt);
    if (c.superHealTimer > 0) {
      c.superHealTimer = Math.max(0, c.superHealTimer - dt);
      c.superHealTick += dt;
      if (c.superHealTick >= 1.0) {
        c.superHealTick -= 1.0;
        const tickHeal = Math.round(c.maxHp * 0.03);
        c.hp = Math.min(c.maxHp, c.hp + tickHeal);
        this.emitEvent({ type: 'damage', x: c.x, z: c.z, amount: tickHeal, isHeal: true });
      }
    }
    if (c.superMightTimer > 0) {
      c.superMightTimer = Math.max(0, c.superMightTimer - dt);
      if (c.superMightTimer <= 0) needRecompute = true;
    }
    if (c.superShieldTimer > 0) {
      c.superShieldTimer = Math.max(0, c.superShieldTimer - dt);
      if (c.superShieldTimer <= 0) needRecompute = true;
    }
    if (c.superTerrorTimer > 0) {
      c.superTerrorTimer = Math.max(0, c.superTerrorTimer - dt);
      if (c.superTerrorTimer <= 0) needRecompute = true;
    }
    if (c.botLaneSwitchCooldown > 0) c.botLaneSwitchCooldown = Math.max(0, c.botLaneSwitchCooldown - dt);
    if (c.attackCd > 0) c.attackCd = Math.max(0, c.attackCd - dt);
    if (c.attackAnimTimer > 0) c.attackAnimTimer = Math.max(0, c.attackAnimTimer - dt);
    if (c.castAnimTimer > 0) c.castAnimTimer = Math.max(0, c.castAnimTimer - dt);
    if (c.stunTimer > 0) c.stunTimer = Math.max(0, c.stunTimer - dt);
    if (c.weaknessTimer > 0) c.weaknessTimer = Math.max(0, c.weaknessTimer - dt);
    if (c.vulnerabilityTimer > 0) c.vulnerabilityTimer = Math.max(0, c.vulnerabilityTimer - dt);

    if (c.dragonBuffTimer > 0) {
      c.dragonBuffTimer = Math.max(0, c.dragonBuffTimer - dt);
      if (c.dragonBuffTimer <= 0 && c.dragonBuff !== null) {
        c.dragonBuff = null;
        needRecompute = true;
      }
    }

    if (c.shieldTimer > 0) {
      c.shieldTimer -= dt;
      if (c.shieldTimer <= 0) c.shield = 0;
    }
    if (c.wolfWAuraTimer > 0) c.wolfWAuraTimer = Math.max(0, c.wolfWAuraTimer - dt);
    if (c.wizardWTimer > 0) c.wizardWTimer = Math.max(0, c.wizardWTimer - dt);

    if (c.blooderWTimer > 0) {
      c.blooderWTimer = Math.max(0, c.blooderWTimer - dt);
      if (c.blooderWTimer <= 0) needRecompute = true;
    }
    if (c.blooderETimer > 0) {
      c.blooderETimer = Math.max(0, c.blooderETimer - dt);
      if (c.blooderETimer <= 0) needRecompute = true;
    }
    if (c.slimeWTimer > 0) {
      c.slimeWTimer = Math.max(0, c.slimeWTimer - dt);
      // Roll collision damage + 40% slow
      const slowDur = 3.0 + 0.25 * (c.slimeWRank - 1);
      const rollDmg = 70 * (1 + 0.27 * (c.slimeWRank - 1));
      for (const enemy of this.champions.values()) {
        if (enemy.team !== c.team && enemy.alive && !c.slimeWHitIds.has(enemy.id) && dist(c.x, c.z, enemy.x, enemy.z) <= 2.75) {
          c.slimeWHitIds.add(enemy.id);
          enemy.slowTimer = Math.max(enemy.slowTimer, slowDur);
          enemy.slowAmount = Math.max(enemy.slowAmount, 0.4);
          this.recomputeStats(enemy, true);
          this.applyDamageToChampion(c, enemy, rollDmg * this.getSpellMultiplier(c, enemy), { color: '#22c55e' });
          this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: enemy.x, z: enemy.z, color: '#22c55e', radius: 2.2 });
        }
      }
      for (const m of this.minions) {
        if (m.team !== c.team && m.hp > 0 && !c.slimeWHitIds.has(m.id) && dist(c.x, c.z, m.x, m.z) <= 3.1) {
          c.slimeWHitIds.add(m.id);
          this.applyDamageToMinion(c, m, rollDmg * this.getSpellMultiplier(c));
          this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: m.x, z: m.z, color: '#22c55e', radius: 1.8 });
        }
      }
      for (const mon of this.monsters) {
        if (mon.alive && !c.slimeWHitIds.has(mon.id) && dist(c.x, c.z, mon.x, mon.z) <= 3.0) {
          c.slimeWHitIds.add(mon.id);
          this.applyDamageToMonster(c, mon, rollDmg * this.getSpellMultiplier(c));
        }
      }
      if (c.slimeWTimer <= 0) {
        needRecompute = true;
        c.slimeWTarget = null;
      }
    }
    if (c.titanWTimer > 0) {
      c.titanWTimer = Math.max(0, c.titanWTimer - dt);
      if (c.titanWTimer <= 0) needRecompute = true;
    }
    if (c.titanETimer > 0) {
      c.titanETimer = 0;
    }
    if (c.rageTimer > 0) {
      c.rageTimer = Math.max(0, c.rageTimer - dt);
      if (c.rageTimer <= 0) needRecompute = true;
    }
    if (c.slowTimer > 0) {
      c.slowTimer = Math.max(0, c.slowTimer - dt);
      if (c.slowTimer <= 0) needRecompute = true;
    }
    if (c.burnTimer > 0) {
      c.burnTimer = Math.max(0, c.burnTimer - dt);
      c.burnTick += dt;
      if (c.burnTick >= 0.5) {
        c.burnTick -= 0.5;
        const att = c.burnAttackerId ? this.champions.get(c.burnAttackerId) ?? null : null;
        this.applyDamageToChampion(att, c, c.burnDps * 0.5, { color: '#f97316' });
        if (!c.alive) return;
      }
    }
    if (needRecompute) {
      this.recomputeStats(c, true);
    }

    // Passive gold & regen
    c.gold += 3.5 * dt;
    const def = CHAMPIONS[c.championId];
    let hpRegen = def.baseStats.hpRegen;
    const fountain = FOUNTAINS[c.team];
    if (dist(c.x, c.z, fountain.x, fountain.z) <= 12) {
      hpRegen += c.maxHp * 0.12;
    }
    c.hp = Math.min(c.maxHp, c.hp + hpRegen * dt);

    // Recall channel
    if (c.recalling) {
      c.recallTimer -= dt;
      if (c.recallTimer <= 0) {
        c.recalling = false;
        c.x = fountain.x;
        c.z = fountain.z;
        c.moveTarget = null;
        this.emitEvent({ type: 'vfx', vfxKind: 'ring', x: c.x, z: c.z, color: '#38bdf8', radius: 3.5 });
        this.emitEvent({ type: 'sfx', sfxKind: 'recall', targetPlayerId: c.id });
      }
      return;
    }

    if (c.stunTimer > 0) {
      c.vx = 0;
      c.vz = 0;
      return;
    }

    // Slime W continuous roll steering towards mouse direction without needing clicks
    if (c.championId === 'slime' && c.slimeWTimer > 0) {
      c.recalling = false;
      c.targetEntityId = null;
      c.moveTarget = null;
      if (c.slimeWTarget) {
        const d = dist(c.x, c.z, c.slimeWTarget.x, c.slimeWTarget.z);
        if (d > 0.2) {
          c.rotY = angleTo(c.x, c.z, c.slimeWTarget.x, c.slimeWTarget.z);
        }
      }
      const step = c.moveSpeed * dt;
      c.vx = Math.sin(c.rotY) * c.moveSpeed;
      c.vz = Math.cos(c.rotY) * c.moveSpeed;
      c.x = clampArena(c.x + Math.sin(c.rotY) * step);
      c.z = clampArena(c.z + Math.cos(c.rotY) * step);
      return;
    }

    // Combat target chase & basic attack
    if (c.targetEntityId) {
      const target = this.findEntityPos(c.targetEntityId, c.team);
      if (!target) {
        c.targetEntityId = null;
      } else {
        const d = dist(c.x, c.z, target.x, target.z);
        if (d <= c.attackRange + target.radius) {
          c.vx = 0;
          c.vz = 0;
          c.rotY = angleTo(c.x, c.z, target.x, target.z);
          if (c.attackCd <= 0) {
            this.performBasicAttack(c, target);
          }
        } else {
          this.moveToward(c, target.x, target.z, dt);
        }
        return;
      }
    }

    if (c.moveTarget) {
      const d = dist(c.x, c.z, c.moveTarget.x, c.moveTarget.z);
      if (d <= 0.45) {
        c.moveTarget = null;
        c.vx = 0;
        c.vz = 0;
      } else {
        this.moveToward(c, c.moveTarget.x, c.moveTarget.z, dt);
      }
    } else {
      c.vx = 0;
      c.vz = 0;
    }
  }

  private moveToward(c: InternalChampion, tx: number, tz: number, dt: number) {
    const ang = angleTo(c.x, c.z, tx, tz);
    const step = Math.min(c.moveSpeed * dt, dist(c.x, c.z, tx, tz));
    c.vx = Math.sin(ang) * c.moveSpeed;
    c.vz = Math.cos(ang) * c.moveSpeed;
    c.rotY = ang;
    c.x = clampArena(c.x + Math.sin(ang) * step);
    c.z = clampArena(c.z + Math.cos(ang) * step);
  }

  private performBasicAttack(
    c: InternalChampion,
    target: { id: string; kind: 'champ' | 'minion' | 'tower' | 'monster'; x: number; z: number },
  ) {
    c.attackCd = 1 / Math.max(0.4, c.attackSpeed);
    c.attackAnimTimer = 0.28;
    const def = CHAMPIONS[c.championId];

    const enemyChamp = target.kind === 'champ' ? this.champions.get(target.id) : undefined;
    let dmg = c.ad * this.getBasicAttackMultiplier(c, enemyChamp);
    let extraLifeSteal = 0;

    if (c.blooderQReady && target.kind !== 'tower') {
      c.blooderQReady = false;
      dmg *= 1 + c.blooderQBonusDmg;
      extraLifeSteal = c.blooderQLifeSteal;
      this.emitEvent({ type: 'vfx', vfxKind: 'burst', x: target.x, z: target.z, color: '#f43f5e', radius: 2.0 });
    }

    const hasDoubleShotItem = c.items.includes('double_shot');
    const hasFrost = c.items.includes('frost_hit');
    const hasBurn = c.items.includes('burn_hit');
    c.frostAttackCount += 1;
    const applyFrost = hasFrost && c.frostAttackCount % 2 === 0;

    if (def.attackType === 'ranged' || def.attackType === 'hybrid') {
      const shotCount = c.wizardWTimer > 0 ? 2 : 1;
      const projKind: ProjectileState['kind'] =
        c.championId === 'archer' ? 'arrow' : c.championId === 'frogy' ? 'tongue' : 'orb';
      this.emitEvent({
        type: 'vfx',
        vfxKind: 'burst',
        x: c.x + Math.sin(c.rotY) * 1.1,
        z: c.z + Math.cos(c.rotY) * 1.1,
        color: def.accentColor,
        radius: 0.95,
      });

      const spawnBasicBolt = (boltDmg: number, boltColor: string, boltRadius: number, boltHitRadius: number, speed: number, frost: boolean) => {
        const liveTgt = this.findProjectileTarget(target.id, c.team);
        const tx = liveTgt ? liveTgt.x : target.x;
        const tz = liveTgt ? liveTgt.z : target.z;
        const ang = angleTo(c.x, c.z, tx, tz);
        this.projectiles.push({
          id: `proj_${this.nextEntitySeq++}`,
          team: c.team,
          prevX: c.x,
          prevZ: c.z,
          x: c.x + Math.sin(ang) * 0.35,
          z: c.z + Math.cos(ang) * 0.35,
          tx,
          tz,
          vx: Math.sin(ang) * speed,
          vz: Math.cos(ang) * speed,
          speed,
          ttl: 1.5,
          ownerId: c.id,
          damage: boltDmg,
          color: boltColor,
          radius: boltRadius,
          kind: projKind,
          hitRadius: boltHitRadius,
          aoeRadius: 0,
          slowDuration: frost ? 1.0 : 0,
          slowAmount: frost ? 0.5 : 0,
          stunDuration: 0,
          isBasic: true,
          isBurnEligible: hasBurn,
          isFrostEligible: frost,
          targetId: target.id,
          pierce: false,
          hitIds: new Set(),
        });
      };

      spawnBasicBolt(dmg, def.accentColor, 0.9, 1.05, 35, applyFrost);

      for (let s = 1; s < shotCount; s++) {
        this.delayedActions.push({
          timer: s * 0.1,
          fn: () => {
            if (!c.alive) return;
            spawnBasicBolt(dmg, def.accentColor, 0.9, 1.05, 35, applyFrost);
          },
        });
      }

      if (hasDoubleShotItem) {
        this.delayedActions.push({
          timer: 0.14,
          fn: () => {
            if (!c.alive) return;
            spawnBasicBolt(dmg * 0.5, '#7dd3fc', 0.6, 0.95, 36, false);
          },
        });
      }
    } else {
      this.applyBasicDamageById(c, target.id, dmg, extraLifeSteal, applyFrost, hasBurn);
      this.emitEvent({
        type: 'vfx',
        vfxKind: 'slash',
        x: c.x,
        z: c.z,
        tx: target.x,
        tz: target.z,
        angle: c.rotY,
        color: def.accentColor,
        radius: 2.35,
        targetPlayerId: c.id,
      });
    }
  }

  private findEntityPos(
    entityId: string,
    attackerTeam: Team,
  ): { id: string; kind: 'champ' | 'minion' | 'tower' | 'monster'; x: number; z: number; radius: number } | null {
    const enemyChamp = this.champions.get(entityId);
    if (enemyChamp && enemyChamp.alive && enemyChamp.team !== attackerTeam) {
      return { id: enemyChamp.id, kind: 'champ', x: enemyChamp.x, z: enemyChamp.z, radius: 1.0 };
    }
    const min = this.minions.find((m) => m.id === entityId && m.hp > 0 && m.team !== attackerTeam);
    if (min) return { id: min.id, kind: 'minion', x: min.x, z: min.z, radius: min.kind === 'mega' ? 1.15 : 0.8 };
    const tow = this.towers.find((t) => t.id === entityId && t.alive && t.team !== attackerTeam);
    if (tow && this.canAttackStructure(tow)) {
      return { id: tow.id, kind: 'tower', x: tow.x, z: tow.z, radius: tow.kind === 'nexus' ? 3.5 : 2.2 };
    }
    const mon = this.monsters.find((m) => m.id === entityId && m.alive);
    if (mon) return { id: mon.id, kind: 'monster', x: mon.x, z: mon.z, radius: 1.8 };
    return null;
  }

  private canAttackStructure(t: TowerState): boolean {
    if (t.kind === 'outer') return true;
    const teamTowers = this.towers.filter((x) => x.team === t.team);
    if (t.kind === 'inner') {
      return teamTowers.some((x) => x.kind === 'outer' && x.lane === t.lane && !x.alive);
    }
    if (t.kind === 'nexus_guard') {
      return teamTowers.some((x) => x.kind === 'inner' && !x.alive);
    }
    if (t.kind === 'nexus') {
      return teamTowers.some((x) => x.kind === 'nexus_guard' && !x.alive);
    }
    return true;
  }

  private applyHitByEntityKind(
    attacker: InternalChampion,
    targetId: string,
    kind: 'champ' | 'minion' | 'tower' | 'monster',
    rawDmg: number,
    color: string,
  ): number {
    if (kind === 'champ') {
      const ch = this.champions.get(targetId);
      if (ch && ch.alive) return this.applyDamageToChampion(attacker, ch, rawDmg, { color });
    } else if (kind === 'minion') {
      const m = this.minions.find((x) => x.id === targetId && x.hp > 0);
      if (m) {
        this.applyDamageToMinion(attacker, m, rawDmg);
        return Math.round(rawDmg);
      }
    } else if (kind === 'monster') {
      const mon = this.monsters.find((x) => x.id === targetId && x.alive);
      if (mon) {
        this.applyDamageToMonster(attacker, mon, rawDmg);
        return Math.round(rawDmg);
      }
    } else if (kind === 'tower') {
      const tow = this.towers.find((x) => x.id === targetId && x.alive);
      if (tow && this.canAttackStructure(tow)) {
        this.applyDamageToTower(attacker, tow, rawDmg * 0.85);
        return Math.round(rawDmg * 0.85);
      }
    }
    return 0;
  }

  private applyBasicDamageById(
    attacker: InternalChampion,
    targetId: string,
    rawDmg: number,
    extraLifeSteal = 0,
    applyFrost = false,
    applyBurn = false,
  ) {
    const lsCap = attacker.championId === 'blooder' || attacker.superTerrorTimer > 0 ? 1.0 : 0.4;
    const totalLifeSteal = Math.min(lsCap, attacker.lifeSteal + extraLifeSteal);
    const pveFactor = attacker.championId === 'blooder' || extraLifeSteal > 0 ? 1.0 : 0.6;

    const healAttacker = (amount: number) => {
      if (amount <= 0 || !attacker.alive) return;
      const prevHp = attacker.hp;
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + amount);
      const gained = Math.round(attacker.hp - prevHp);
      if (gained >= 1) {
        this.emitEvent({ type: 'damage', x: attacker.x, z: attacker.z, amount: gained, isHeal: true });
      }
    };

    const enemyChamp = this.champions.get(targetId);
    if (enemyChamp && enemyChamp.alive && enemyChamp.team !== attacker.team) {
      if (applyFrost) {
        enemyChamp.slowTimer = Math.max(enemyChamp.slowTimer, 1.0);
        enemyChamp.slowAmount = Math.max(enemyChamp.slowAmount, 0.5);
        this.recomputeStats(enemyChamp, true);
      }
      const dealt = this.applyDamageToChampion(attacker, enemyChamp, rawDmg, { color: '#f8fafc' });
      if (applyBurn && dealt > 0 && enemyChamp.alive) {
        enemyChamp.burnTimer = 2.0;
        enemyChamp.burnTick = 0;
        enemyChamp.burnDps = (dealt * 0.5) / 2.0;
        enemyChamp.burnAttackerId = attacker.id;
      }
      if (totalLifeSteal > 0 && dealt > 0) {
        healAttacker(Math.round(dealt * totalLifeSteal));
      }
      return;
    }
    const min = this.minions.find((m) => m.id === targetId && m.hp > 0);
    if (min) {
      this.applyDamageToMinion(attacker, min, rawDmg);
      if (totalLifeSteal > 0) {
        healAttacker(Math.round(rawDmg * totalLifeSteal * pveFactor));
      }
      return;
    }
    const tow = this.towers.find((t) => t.id === targetId && t.alive);
    if (tow && this.canAttackStructure(tow)) {
      this.applyDamageToTower(attacker, tow, rawDmg * 0.85);
      return;
    }
    const mon = this.monsters.find((m) => m.id === targetId && m.alive);
    if (mon) {
      this.applyDamageToMonster(attacker, mon, rawDmg);
      if (totalLifeSteal > 0) {
        healAttacker(Math.round(rawDmg * totalLifeSteal * pveFactor));
      }
    }
  }

  private applyDamageToChampion(
    attacker: InternalChampion | null,
    victim: InternalChampion,
    rawDmg: number,
    opts?: { armorPenPct?: number; color?: string; isThorns?: boolean },
  ): number {
    if (!victim.alive) return 0;

    // Titan R complete block charge check
    if (victim.titanBlockCharges > 0) {
      victim.titanBlockCharges -= 1;
      this.emitEvent({ type: 'vfx', vfxKind: 'shield', x: victim.x, z: victim.z, color: '#fef08a', radius: 2.4 });
      this.emitEvent({ type: 'damage', x: victim.x, z: victim.z, amount: 0, color: '#fef08a' });
      return 0;
    }

    // Flat armor subtraction + Blooder W armor penetration
    let totalArmorPen = opts?.armorPenPct ?? 0;
    if (attacker && attacker.championId === 'blooder' && attacker.blooderWTimer > 0 && !opts?.isThorns) {
      totalArmorPen = Math.min(1, totalArmorPen + 0.4 + 0.05 * (attacker.blooderWRank - 1));
    }
    const effectiveArmor = victim.armor * (1 - totalArmorPen);
    const afterArmor = Math.max(1, rawDmg - effectiveArmor);
    const dmgMult = Math.max(
      0.1,
      1 - victim.damageReductionPct + (victim.vulnerabilityTimer > 0 ? victim.vulnerabilityPct : 0),
    );
    const finalDmg = Math.max(1, Math.round(afterArmor * dmgMult));

    victim.recalling = false;
    if (attacker) {
      victim.recentAttackers.set(attacker.id, this.matchTime);
    }

    let remaining = finalDmg;
    if (victim.shield > 0) {
      const absorbed = Math.min(victim.shield, remaining);
      victim.shield -= absorbed;
      remaining -= absorbed;
    }
    victim.hp = Math.max(0, victim.hp - remaining);

    this.emitEvent({
      type: 'damage',
      x: victim.x,
      z: victim.z,
      amount: finalDmg,
      color: opts?.color ?? '#f8fafc',
    });

    // Thorns reflection (Dikenli Zırh +20%, Titan E +10%)
    if (attacker && attacker.alive && victim.thornsPct > 0 && !opts?.isThorns) {
      const thornsDmg = Math.max(1, Math.round(finalDmg * victim.thornsPct));
      this.applyDamageToChampion(victim, attacker, thornsDmg, { color: '#c084fc', isThorns: true });
    }

    if (victim.hp <= 0) {
      this.handleChampionDeath(victim, attacker);
    }
    return finalDmg;
  }

  private handleChampionDeath(victim: InternalChampion, killer: InternalChampion | null) {
    victim.alive = false;
    victim.deaths += 1;
    victim.respawnTimer = 6 + victim.level * 1.2;
    victim.moveTarget = null;
    victim.targetEntityId = null;

    if (victim.team === 'blue') this.redKills++;
    else this.blueKills++;

    if (killer && killer.id !== victim.id) {
      killer.kills += 1;
      killer.gold += 300;
      this.grantXp(killer, 140 + victim.level * 22);
    }

    for (const [attId, ts] of victim.recentAttackers.entries()) {
      if (killer && attId === killer.id) continue;
      if (this.matchTime - ts <= 10) {
        const assister = this.champions.get(attId);
        if (assister && assister.team !== victim.team) {
          assister.assists += 1;
          assister.gold += 120;
          this.grantXp(assister, 70);
        }
      }
    }
    victim.recentAttackers.clear();

    this.emitEvent({
      type: 'kill',
      killerName: killer ? killer.name : victim.team === 'blue' ? 'Kırmızı Kule' : 'Mavi Kule',
      victimName: victim.name,
      killerTeam: killer ? killer.team : victim.team === 'blue' ? 'red' : 'blue',
      x: victim.x,
      z: victim.z,
    });
    this.emitEvent({ type: 'sfx', sfxKind: 'kill' });
  }

  private grantXp(c: InternalChampion, amount: number) {
    if (c.level >= 18) return;
    const diffMult = c.isBot ? (c.botDifficulty === 'hard' ? 1.18 : c.botDifficulty === 'easy' ? 0.82 : 1.0) : 1.0;
    c.xp += amount * diffMult;
    while (c.level < 18 && c.xp >= c.xpToNext) {
      c.xp -= c.xpToNext;
      c.level += 1;
      c.skillPoints += 1;
      c.xpToNext = xpForLevel(c.level);
      this.recomputeStats(c, true);
      this.emitEvent({ type: 'vfx', vfxKind: 'levelup', x: c.x, z: c.z, color: '#fde047', radius: 2.8 });
      this.emitEvent({ type: 'sfx', sfxKind: 'levelup', targetPlayerId: c.id });
    }
  }

  private applyDamageToMinion(attacker: InternalChampion | null, min: InternalMinion, dmg: number) {
    if (min.hp <= 0) return;
    const finalDmg = Math.max(1, Math.round(dmg));
    if (attacker && attacker.team !== min.team) {
      min.damagedByIds.add(attacker.id);
    }
    min.hp = Math.max(0, min.hp - finalDmg);
    if (attacker && !attacker.isBot) {
      this.emitEvent({ type: 'damage', x: min.x, z: min.z, amount: finalDmg });
    }
    if (min.hp <= 0) {
      const killGold = min.kind === 'mega' ? 75 : 35;
      const killXp = min.kind === 'mega' ? 95 : 52;
      const assistGold = min.kind === 'mega' ? 45 : 25;
      const nearGold = min.kind === 'mega' ? 20 : 10;
      const nearXp = min.kind === 'mega' ? 50 : 32;

      const rewardedIds = new Set<string>();
      if (attacker) {
        attacker.cs += 1;
        attacker.gold += killGold;
        this.grantXp(attacker, killXp);
        rewardedIds.add(attacker.id);
      }
      for (const damagerId of min.damagedByIds) {
        if (rewardedIds.has(damagerId)) continue;
        const damager = this.champions.get(damagerId);
        if (damager && damager.team !== min.team) {
          if (!attacker) damager.cs += 1;
          damager.gold += attacker ? assistGold : killGold;
          this.grantXp(damager, killXp);
          rewardedIds.add(damagerId);
        }
      }
      for (const ally of this.champions.values()) {
        if (ally.team !== min.team && !rewardedIds.has(ally.id) && ally.alive && dist(ally.x, ally.z, min.x, min.z) <= 22) {
          ally.gold += nearGold;
          this.grantXp(ally, nearXp);
        }
      }
    }
  }

  private finishMatch(
    winnerTeam: Team,
    losingNexus: TowerState | undefined,
    reason: 'nexus' | 'surrender',
    announcementText: string,
  ) {
    if (this.status === 'ended') return;
    this.status = 'ended';
    this.winner = winnerTeam;
    this.endReason = reason;
    this.endedAt = Date.now();
    if (losingNexus) {
      losingNexus.hp = 0;
      losingNexus.alive = false;
      this.emitEvent({
        type: 'vfx',
        vfxKind: 'nexus_explosion',
        x: losingNexus.x,
        z: losingNexus.z,
        color: losingNexus.team === 'blue' ? '#38bdf8' : '#f43f5e',
        radius: 14,
      });
    }
    this.emitEvent({ type: 'sfx', sfxKind: 'nexus_boom' });
    this.emitEvent({
      type: 'announcement',
      text: announcementText,
      killerTeam: winnerTeam,
    });
  }

  private applyDamageToTower(attacker: InternalChampion | null, tow: TowerState, dmg: number) {
    if (!tow.alive) return;
    const finalDmg = Math.max(1, Math.round(dmg));
    tow.hp = Math.max(0, tow.hp - finalDmg);
    if (attacker && !attacker.isBot) {
      this.emitEvent({ type: 'damage', x: tow.x, z: tow.z, amount: finalDmg, color: '#fbbf24' });
    }
    if (tow.hp <= 0) {
      tow.alive = false;
      const winnerTeam: Team = tow.team === 'blue' ? 'red' : 'blue';
      for (const c of this.champions.values()) {
        if (c.team === winnerTeam) {
          c.gold += 250;
          this.grantXp(c, 120);
        }
      }

      if (tow.kind === 'nexus') {
        this.finishMatch(
          winnerTeam,
          tow,
          'nexus',
          winnerTeam === 'blue' ? 'MAVİ TAKIM ZAFER KAZANDI!' : 'KIRMIZI TAKIM ZAFER KAZANDI!',
        );
      } else {
        this.emitEvent({ type: 'vfx', vfxKind: 'meteor', x: tow.x, z: tow.z, color: '#fbbf24', radius: 6.5 });
        this.emitEvent({ type: 'sfx', sfxKind: 'tower' });
        this.emitEvent({
          type: 'announcement',
          text: `${tow.team === 'blue' ? 'Mavi' : 'Kırmızı'} Kule Yıkıldı!`,
          killerTeam: winnerTeam,
        });
      }
    }
  }

  private applyDamageToMonster(attacker: InternalChampion, mon: InternalMonster, dmg: number) {
    if (!mon.alive) return;
    const finalDmg = Math.max(1, Math.round(dmg));
    mon.hp = Math.max(0, mon.hp - finalDmg);
    mon.aggroId = attacker.id;
    this.emitEvent({ type: 'damage', x: mon.x, z: mon.z, amount: finalDmg });

    if (mon.hp <= 0) {
      mon.alive = false;
      mon.aggroId = null;
      this.emitEvent({ type: 'vfx', vfxKind: 'burst', x: mon.x, z: mon.z, color: '#f59e0b', radius: 4.5 });

      const killerTeamName = attacker.team === 'blue' ? 'Mavi Takım' : 'Kırmızı Takım';

      if (mon.kind === 'fire_dragon' || mon.kind === 'ice_dragon' || mon.kind === 'mega_dragon') {
        const buffKind: DragonBuffKind =
          mon.kind === 'fire_dragon' ? 'fire' : mon.kind === 'ice_dragon' ? 'ice' : 'mega';
        for (const c of this.champions.values()) {
          if (c.team === attacker.team) {
            c.dragonBuff = buffKind;
            c.dragonBuffTimer = 300;
            c.gold += 220;
            this.grantXp(c, 180);
            this.recomputeStats(c, true);
          }
        }
        this.emitEvent({
          type: 'announcement',
          text: `${killerTeamName} ${mon.name}’ni Katletti! (5 Dk Güçlendirme)`,
          killerTeam: attacker.team,
        });
      } else {
        const mobBuff = mon.kind as MobBuffKind;
        for (const c of this.champions.values()) {
          if (c.team === attacker.team) {
            if (!c.mobBuffs.includes(mobBuff)) {
              c.mobBuffs.push(mobBuff);
            }
            c.gold += 180;
            this.grantXp(c, 150);
            this.recomputeStats(c, true);
          }
        }
        this.emitEvent({
          type: 'announcement',
          text: `${killerTeamName} ${mon.name}’yı Katletti! (Kalıcı Güçlendirme)`,
          killerTeam: attacker.team,
        });
      }
    }
  }

  private updateMinions(dt: number) {
    this.minions = this.minions.filter((m) => m.hp > 0);

    for (const m of this.minions) {
      if (m.attackCd > 0) m.attackCd = Math.max(0, m.attackCd - dt);
      if (m.attackAnimTimer > 0) m.attackAnimTimer = Math.max(0, m.attackAnimTimer - dt);

      const range = m.isPet ? 3.0 : m.kind === 'caster' ? 8.5 : m.kind === 'mega' ? 3.2 : 2.6;
      const sight = m.isPet ? 20 : 13;
      const petOwner = m.ownerId ? this.champions.get(m.ownerId) ?? null : null;

      let target: { id: string; kind: 'minion' | 'tower' | 'champ' | 'monster'; x: number; z: number; radius: number } | null = null;
      let bestDist = Infinity;

      if (m.isPet) {
        // Autonomous Mini Slime pet: attacks nearby enemies even if owner is stunned, rolling, dead, or not attacking
        let bestScore = Infinity;

        for (const ch of this.champions.values()) {
          if (ch.team !== m.team && ch.alive) {
            const d = dist(m.x, m.z, ch.x, ch.z);
            if (d < sight) {
              const score = petOwner?.targetEntityId === ch.id ? d - 6.0 : d - 3.5;
              if (score < bestScore) {
                bestScore = score;
                bestDist = d;
                target = { id: ch.id, kind: 'champ', x: ch.x, z: ch.z, radius: 1.0 };
              }
            }
          }
        }

        for (const other of this.minions) {
          if (other.team !== m.team && other.hp > 0) {
            const d = dist(m.x, m.z, other.x, other.z);
            if (d < sight) {
              const score = petOwner?.targetEntityId === other.id ? d - 4.0 : d;
              if (score < bestScore) {
                bestScore = score;
                bestDist = d;
                target = { id: other.id, kind: 'minion', x: other.x, z: other.z, radius: 0.6 };
              }
            }
          }
        }

        for (const mon of this.monsters) {
          if (mon.alive) {
            const d = dist(m.x, m.z, mon.x, mon.z);
            const engaged = mon.aggroId !== null || petOwner?.targetEntityId === mon.id || d <= 8.0;
            if (d < 13 && engaged) {
              const score = petOwner?.targetEntityId === mon.id ? d - 3.0 : d + 1.5;
              if (score < bestScore) {
                bestScore = score;
                bestDist = d;
                target = { id: mon.id, kind: 'monster', x: mon.x, z: mon.z, radius: 1.8 };
              }
            }
          }
        }

        if (!target) {
          for (const tow of this.towers) {
            if (tow.team !== m.team && tow.alive && this.canAttackStructure(tow)) {
              const d = dist(m.x, m.z, tow.x, tow.z);
              if (d < sight + 2 && d < bestDist) {
                bestDist = d;
                target = { id: tow.id, kind: 'tower', x: tow.x, z: tow.z, radius: 2.5 };
              }
            }
          }
        }
      } else {
        for (const other of this.minions) {
          if (other.team !== m.team && other.hp > 0) {
            const d = dist(m.x, m.z, other.x, other.z);
            if (d < sight && d < bestDist) {
              bestDist = d;
              target = { id: other.id, kind: 'minion', x: other.x, z: other.z, radius: 0.6 };
            }
          }
        }

        if (!target) {
          for (const ch of this.champions.values()) {
            if (ch.team !== m.team && ch.alive) {
              const d = dist(m.x, m.z, ch.x, ch.z);
              if (d < 10 && d < bestDist) {
                bestDist = d;
                target = { id: ch.id, kind: 'champ', x: ch.x, z: ch.z, radius: 1.0 };
              }
            }
          }
        }

        if (!target) {
          for (const tow of this.towers) {
            if (tow.team !== m.team && tow.alive && this.canAttackStructure(tow)) {
              const d = dist(m.x, m.z, tow.x, tow.z);
              if (d < sight + 2 && d < bestDist) {
                bestDist = d;
                target = { id: tow.id, kind: 'tower', x: tow.x, z: tow.z, radius: 2.5 };
              }
            }
          }
        }
      }

      if (target) {
        m.rotY = angleTo(m.x, m.z, target.x, target.z);
        if (bestDist <= range + target.radius) {
          if (m.attackCd <= 0) {
            m.attackCd = m.isPet ? 0.95 : 1.2;
            m.attackAnimTimer = 0.25;
            const dmg = m.isPet ? m.petAd ?? 20 : m.kind === 'caster' ? 20 : m.kind === 'mega' ? 42 : 15;
            if (target.kind === 'minion') {
              const other = this.minions.find((x) => x.id === target!.id);
              if (other) {
                this.applyDamageToMinion(petOwner, other, dmg);
              }
            } else if (target.kind === 'tower') {
              const tow = this.towers.find((x) => x.id === target!.id);
              if (tow) this.applyDamageToTower(petOwner, tow, dmg * 0.7);
            } else if (target.kind === 'champ') {
              const ch = this.champions.get(target.id);
              if (ch) this.applyDamageToChampion(petOwner, ch, dmg, { color: m.isPet ? '#4ade80' : '#cbd5e1' });
            } else if (target.kind === 'monster' && petOwner) {
              const mon = this.monsters.find((x) => x.id === target!.id);
              if (mon) this.applyDamageToMonster(petOwner, mon, dmg);
            }
          }
        } else {
          const ang = m.rotY;
          const speed = m.isPet ? 11.8 : 7.4;
          m.x = clampArena(m.x + Math.sin(ang) * speed * dt);
          m.z = clampArena(m.z + Math.cos(ang) * speed * dt);
        }
      } else if (m.isPet && petOwner && petOwner.alive) {
        const dOwner = dist(m.x, m.z, petOwner.x, petOwner.z);
        if (dOwner > 3.2) {
          const ang = angleTo(m.x, m.z, petOwner.x, petOwner.z);
          m.rotY = ang;
          m.x = clampArena(m.x + Math.sin(ang) * 11.8 * dt);
          m.z = clampArena(m.z + Math.cos(ang) * 11.8 * dt);
        }
      } else {
        const wps = LANE_WAYPOINTS[m.lane];
        const wp = wps[m.waypointIdx];
        if (wp) {
          const d = dist(m.x, m.z, wp.x, wp.z);
          if (d < 3.0) {
            if (m.team === 'blue' && m.waypointIdx < wps.length - 1) m.waypointIdx++;
            if (m.team === 'red' && m.waypointIdx > 0) m.waypointIdx--;
          } else {
            const ang = angleTo(m.x, m.z, wp.x, wp.z);
            m.rotY = ang;
            const speed = m.isPet ? 11.8 : 7.4;
            m.x = clampArena(m.x + Math.sin(ang) * speed * dt);
            m.z = clampArena(m.z + Math.cos(ang) * speed * dt);
          }
        }
      }
    }

    // Minion-to-minion collision separation (2 passes, handles exact overlaps safely)
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < this.minions.length; i++) {
        const a = this.minions[i];
        if (a.hp <= 0) continue;
        for (let j = i + 1; j < this.minions.length; j++) {
          const b = this.minions[j];
          if (b.hp <= 0) continue;
          const minDist = a.kind === 'mega' || b.kind === 'mega' ? 2.1 : 1.55;
          const dx = a.x - b.x;
          const dz = a.z - b.z;
          const d = Math.hypot(dx, dz);
          if (d < minDist) {
            const overlap = (minDist - d) * 0.5;
            const ang = d > 0.001 ? Math.atan2(dx, dz) : ((i * 1.618 + j * 0.754) % (Math.PI * 2));
            const sx = Math.sin(ang) * overlap;
            const sz = Math.cos(ang) * overlap;
            a.x = clampArena(a.x + sx);
            a.z = clampArena(a.z + sz);
            b.x = clampArena(b.x - sx);
            b.z = clampArena(b.z - sz);
          }
        }
      }
    }
  }

  private updateTowers(dt: number) {
    for (const tow of this.towers) {
      if (!tow.alive || tow.kind === 'nexus') continue;
      if (tow.attackTimer > 0) tow.attackTimer = Math.max(0, tow.attackTimer - dt);

      const range = 14.5;
      let target: { id: string; kind: 'minion' | 'champ'; x: number; z: number } | null = null;
      let bestDist = Infinity;

      for (const min of this.minions) {
        if (min.team !== tow.team && min.hp > 0) {
          const d = dist(tow.x, tow.z, min.x, min.z);
          if (d <= range && d < bestDist) {
            bestDist = d;
            target = { id: min.id, kind: 'minion', x: min.x, z: min.z };
          }
        }
      }

      if (!target) {
        for (const ch of this.champions.values()) {
          if (ch.team !== tow.team && ch.alive) {
            const d = dist(tow.x, tow.z, ch.x, ch.z);
            if (d <= range && d < bestDist) {
              bestDist = d;
              target = { id: ch.id, kind: 'champ', x: ch.x, z: ch.z };
            }
          }
        }
      }

      tow.targetId = target ? target.id : null;
      if (target && tow.attackTimer <= 0) {
        tow.attackTimer = 1.35;
        const ang = angleTo(tow.x, tow.z, target.x, target.z);
        this.projectiles.push({
          id: `proj_${this.nextEntitySeq++}`,
          team: tow.team,
          x: tow.x,
          z: tow.z,
          tx: target.x,
          tz: target.z,
          vx: Math.sin(ang) * 28,
          vz: Math.cos(ang) * 28,
          speed: 28,
          ttl: 1.5,
          ownerId: tow.id,
          damage: target.kind === 'minion' ? 135 : 145,
          color: tow.team === 'blue' ? '#38bdf8' : '#f43f5e',
          radius: 1.2,
          kind: 'tower_shot',
          hitRadius: 1.2,
          aoeRadius: 0,
          slowDuration: 0,
          slowAmount: 0,
          stunDuration: 0,
          targetId: target.id,
          pierce: false,
          hitIds: new Set(),
        });
      }
    }
  }

  private updateMonsters(dt: number) {
    for (const mon of this.monsters) {
      if (!mon.alive) continue;
      if (mon.attackCd > 0) mon.attackCd = Math.max(0, mon.attackCd - dt);

      if (mon.aggroId) {
        const target = this.champions.get(mon.aggroId);
        if (!target || !target.alive || dist(mon.homeX, mon.homeZ, target.x, target.z) > 16) {
          mon.aggroId = null;
        } else {
          const d = dist(mon.x, mon.z, target.x, target.z);
          mon.rotY = angleTo(mon.x, mon.z, target.x, target.z);
          if (d <= 4.0) {
            if (mon.attackCd <= 0) {
              mon.attackCd = 1.4;
              this.applyDamageToChampion(null, target, mon.ad, { color: '#f59e0b' });
            }
          } else {
            const speed = 7.0;
            mon.x += Math.sin(mon.rotY) * speed * dt;
            mon.z += Math.cos(mon.rotY) * speed * dt;
          }
        }
      } else {
        const dHome = dist(mon.x, mon.z, mon.homeX, mon.homeZ);
        if (dHome > 0.5) {
          const ang = angleTo(mon.x, mon.z, mon.homeX, mon.homeZ);
          mon.rotY = ang;
          mon.x += Math.sin(ang) * 8 * dt;
          mon.z += Math.cos(ang) * 8 * dt;
        }
        mon.hp = Math.min(mon.maxHp, mon.hp + mon.maxHp * 0.05 * dt);
      }
    }
  }

  private updateProjectiles(dt: number) {
    const alive: InternalProjectile[] = [];
    for (const p of this.projectiles) {
      p.ttl -= dt;
      if (p.ttl <= 0) continue;

      if (p.targetId) {
        const tgt = this.findProjectileTarget(p.targetId, p.team);
        if (!tgt) continue;
        const ang = angleTo(p.x, p.z, tgt.x, tgt.z);
        p.vx = Math.sin(ang) * p.speed;
        p.vz = Math.cos(ang) * p.speed;
        p.tx = tgt.x;
        p.tz = tgt.z;
      }

      const prevX = p.prevX ?? p.x;
      const prevZ = p.prevZ ?? p.z;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.prevX = p.x;
      p.prevZ = p.z;

      let consumed = false;
      const ownerChamp = this.champions.get(p.ownerId) ?? null;

      if (p.targetId) {
        const tgt = this.findProjectileTarget(p.targetId, p.team);
        const hitDist = tgt ? this.pointToSegmentDist(tgt.x, tgt.z, prevX, prevZ, p.x, p.z) : Infinity;
        const reach =
          tgt?.kind === 'tower'
            ? p.hitRadius + 2.2
            : tgt?.kind === 'monster'
              ? p.hitRadius + 1.8
              : tgt?.kind === 'minion'
                ? p.hitRadius + 1.45
                : p.hitRadius + 1.0;
        if (tgt && hitDist <= reach) {
          if (tgt.kind === 'champ') {
            const ch = this.champions.get(tgt.id);
            if (ch) {
              if (p.isFrostEligible) {
                ch.slowTimer = Math.max(ch.slowTimer, 1.0);
                ch.slowAmount = Math.max(ch.slowAmount, 0.5);
                this.recomputeStats(ch, true);
                this.emitEvent({ type: 'vfx', vfxKind: 'frost', x: ch.x, z: ch.z, color: '#7dd3fc', radius: 2.2 });
              }
              const dealt = this.applyDamageToChampion(ownerChamp, ch, p.damage, { color: p.color });
              if (p.isBurnEligible && ownerChamp && dealt > 0 && ch.alive) {
                ch.burnTimer = 2.0;
                ch.burnTick = 0;
                ch.burnDps = (dealt * 0.5) / 2.0;
                ch.burnAttackerId = ownerChamp.id;
                this.emitEvent({ type: 'vfx', vfxKind: 'burn', x: ch.x, z: ch.z, color: '#f97316', radius: 2.0 });
              }
              if (ownerChamp && ownerChamp.lifeSteal > 0 && dealt > 0 && p.isBasic) {
                ownerChamp.hp = Math.min(ownerChamp.maxHp, ownerChamp.hp + Math.round(dealt * ownerChamp.lifeSteal));
              }
            }
          } else if (tgt.kind === 'minion') {
            const m = this.minions.find((x) => x.id === tgt.id);
            if (m) {
              this.applyDamageToMinion(ownerChamp, m, p.damage);
              if (ownerChamp && ownerChamp.lifeSteal > 0 && p.isBasic) {
                ownerChamp.hp = Math.min(ownerChamp.maxHp, ownerChamp.hp + p.damage * ownerChamp.lifeSteal * 0.6);
              }
            }
          } else if (tgt.kind === 'tower' && ownerChamp) {
            const tow = this.towers.find((x) => x.id === tgt.id);
            if (tow) this.applyDamageToTower(ownerChamp, tow, p.damage * 0.85);
          } else if (tgt.kind === 'monster' && ownerChamp) {
            const mon = this.monsters.find((x) => x.id === tgt.id);
            if (mon) this.applyDamageToMonster(ownerChamp, mon, p.damage);
          }
          consumed = true;
        }
      } else {
        for (const ch of this.champions.values()) {
          if (
            ch.team !== p.team &&
            ch.alive &&
            !p.hitIds.has(ch.id) &&
            this.pointToSegmentDist(ch.x, ch.z, prevX, prevZ, p.x, p.z) <= p.hitRadius + 1.05
          ) {
            p.hitIds.add(ch.id);
            if (p.pullToOwner && ownerChamp && ownerChamp.alive) {
              const pullAng = angleTo(ownerChamp.x, ownerChamp.z, ch.x, ch.z);
              this.emitEvent({
                type: 'vfx',
                vfxKind: 'tongue',
                x: ownerChamp.x,
                z: ownerChamp.z,
                tx: ch.x,
                tz: ch.z,
                color: '#f472b6',
                radius: 1.5,
              });
              ch.x = clampArena(ownerChamp.x + Math.sin(pullAng) * 2.2);
              ch.z = clampArena(ownerChamp.z + Math.cos(pullAng) * 2.2);
              ch.moveTarget = null;
            }
            if (p.slowDuration > 0) {
              ch.slowTimer = Math.max(ch.slowTimer, p.slowDuration);
              ch.slowAmount = Math.max(ch.slowAmount, p.slowAmount || 0.25);
              this.recomputeStats(ch, true);
            }
            if (p.stunDuration > 0) {
              ch.stunTimer = Math.max(ch.stunTimer, p.stunDuration);
            }
            if (p.aoeRadius > 0 && ownerChamp) {
              this.emitEvent({ type: 'vfx', vfxKind: 'burst', x: p.x, z: p.z, color: p.color, radius: p.aoeRadius });
              this.applyDamageToChampion(ownerChamp, ch, p.damage, { color: p.color });
              const splash = p.splashDamage ?? p.damage;
              this.dealAoESpellDamage(ownerChamp, p.x, p.z, p.aoeRadius, splash, p.color, {
                slowDuration: p.slowDuration,
                slowAmount: p.slowAmount,
                stunDuration: p.stunDuration,
                excludeId: ch.id,
              });
            } else {
              this.applyDamageToChampion(ownerChamp, ch, p.damage, { color: p.color });
            }
            if (!p.pierce) {
              consumed = true;
              break;
            }
          }
        }

        if (!consumed) {
          for (const m of this.minions) {
            const mHitReach = p.hitRadius + (m.kind === 'mega' ? 1.45 : 1.15);
            if (
              m.team !== p.team &&
              m.hp > 0 &&
              !p.hitIds.has(m.id) &&
              this.pointToSegmentDist(m.x, m.z, prevX, prevZ, p.x, p.z) <= mHitReach
            ) {
              p.hitIds.add(m.id);
              if (ownerChamp) this.applyDamageToMinion(ownerChamp, m, p.damage);
              if (p.aoeRadius > 0 && ownerChamp) {
                this.emitEvent({ type: 'vfx', vfxKind: 'burst', x: p.x, z: p.z, color: p.color, radius: p.aoeRadius });
                this.dealAoESpellDamage(ownerChamp, p.x, p.z, p.aoeRadius, p.splashDamage ?? p.damage, p.color, {
                  excludeId: m.id,
                });
              }
              if (!p.pierce) {
                consumed = true;
                break;
              }
            }
          }
        }

        if (!consumed && ownerChamp) {
          for (const mon of this.monsters) {
            if (
              mon.alive &&
              !p.hitIds.has(mon.id) &&
              this.pointToSegmentDist(mon.x, mon.z, prevX, prevZ, p.x, p.z) <= p.hitRadius + 1.6
            ) {
              p.hitIds.add(mon.id);
              this.applyDamageToMonster(ownerChamp, mon, p.damage);
              if (!p.pierce) {
                consumed = true;
                break;
              }
            }
          }
        }
      }

      if (!consumed) {
        alive.push(p);
      }
    }
    this.projectiles = alive;
  }

  private findProjectileTarget(
    id: string,
    projTeam: Team,
  ): { id: string; kind: 'champ' | 'minion' | 'tower' | 'monster'; x: number; z: number } | null {
    const ch = this.champions.get(id);
    if (ch && ch.alive && ch.team !== projTeam) return { id: ch.id, kind: 'champ', x: ch.x, z: ch.z };
    const m = this.minions.find((x) => x.id === id && x.hp > 0 && x.team !== projTeam);
    if (m) return { id: m.id, kind: 'minion', x: m.x, z: m.z };
    const tow = this.towers.find((x) => x.id === id && x.alive && x.team !== projTeam);
    if (tow) return { id: tow.id, kind: 'tower', x: tow.x, z: tow.z };
    const mon = this.monsters.find((x) => x.id === id && x.alive);
    if (mon) return { id: mon.id, kind: 'monster', x: mon.x, z: mon.z };
    return null;
  }

  private pointToSegmentDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
    const vx = bx - ax;
    const vz = bz - az;
    const lenSq = vx * vx + vz * vz;
    if (lenSq < 0.001) return dist(px, pz, ax, az);
    const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
    return dist(px, pz, ax + t * vx, az + t * vz);
  }

  private detectChampionLane(c: InternalChampion): LaneId | null {
    const fountain = FOUNTAINS[c.team];
    if (dist(c.x, c.z, fountain.x, fountain.z) < 26) return null;
    let bestLane: LaneId | null = null;
    let bestDist = 17;
    for (const lane of ['mid', 'top', 'bot'] as const) {
      const wps = LANE_WAYPOINTS[lane];
      for (let i = 0; i < wps.length - 1; i++) {
        const d = this.pointToSegmentDist(c.x, c.z, wps[i].x, wps[i].z, wps[i + 1].x, wps[i + 1].z);
        if (d < bestDist) {
          bestDist = d;
          bestLane = lane;
        }
      }
    }
    return bestLane;
  }

  private resetBotWaypointForLane(bot: InternalChampion) {
    const wps = LANE_WAYPOINTS[bot.botLane];
    const fountain = FOUNTAINS[bot.team];
    const botProgress = dist(bot.x, bot.z, fountain.x, fountain.z);
    if (botProgress < 24) {
      bot.botWaypointIdx = bot.team === 'blue' ? 1 : wps.length - 2;
      return;
    }
    let bestIdx = bot.team === 'blue' ? 1 : wps.length - 2;
    let bestDiff = Infinity;
    for (let i = 1; i < wps.length - 1; i++) {
      const wpProgress = dist(wps[i].x, wps[i].z, fountain.x, fountain.z);
      const diff = Math.abs(wpProgress - botProgress);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    bot.botWaypointIdx = bestIdx;
  }

  private findNearestSafeTower(team: Team, x: number, z: number): { x: number; z: number } {
    const fountain = FOUNTAINS[team];
    let best: { x: number; z: number } = { x: fountain.x, z: fountain.z };
    let bestScore = dist(x, z, fountain.x, fountain.z) * 0.92;
    for (const tow of this.towers) {
      if (tow.team !== team || !tow.alive) continue;
      const d = dist(x, z, tow.x, tow.z);
      if (d < bestScore) {
        bestScore = d;
        best = { x: tow.x, z: tow.z };
      }
    }
    return best;
  }

  private updateBotAI(bot: InternalChampion, dt: number) {
    bot.botThinkTimer -= dt;
    if (bot.botThinkTimer > 0) return;
    const diff: BotDifficulty = bot.botDifficulty ?? 'medium';
    const isEasy = diff === 'easy';
    const isHard = diff === 'hard';
    bot.botThinkTimer = isHard
      ? 0.11 + Math.random() * 0.05
      : isEasy
        ? 0.4 + Math.random() * 0.22
        : 0.21 + Math.random() * 0.11;

    const fountain = FOUNTAINS[bot.team];
    const safeTower = this.findNearestSafeTower(bot.team, bot.x, bot.z);
    const dirToSafeX = safeTower.x - bot.x;
    const dirToSafeZ = safeTower.z - bot.z;
    const safeDist = Math.max(1, Math.hypot(dirToSafeX, dirToSafeZ));
    const safeDirX = dirToSafeX / safeDist;
    const safeDirZ = dirToSafeZ / safeDist;
    const retreatDestX = safeDist <= 6 ? fountain.x : safeTower.x;
    const retreatDestZ = safeDist <= 6 ? fountain.z : safeTower.z;
    const nearOwnFountain = dist(bot.x, bot.z, fountain.x, fountain.z) < 25;

    // 1. Upgrade skills (Kötü bots level skills suboptimally; Orta/İyi prioritize R > Q > E > W)
    while (bot.skillPoints > 0) {
      const upgraded = isEasy
        ? this.upgradeAbility(bot, 'Q') ||
          this.upgradeAbility(bot, 'W') ||
          this.upgradeAbility(bot, 'E') ||
          this.upgradeAbility(bot, 'R')
        : this.upgradeAbility(bot, 'R') ||
          this.upgradeAbility(bot, 'Q') ||
          this.upgradeAbility(bot, 'E') ||
          this.upgradeAbility(bot, 'W');
      if (!upgraded) break;
    }

    // 2. Item purchasing (Kötü caps at 3 items; Orta/İyi buy full build)
    const build = BOT_BUILD_ORDER[bot.championId];
    const ownedCount = bot.items.filter((x) => x !== null).length;
    if (!isEasy || (ownedCount < 3 && (nearOwnFountain || Math.random() < 0.35))) {
      for (const itemId of build) {
        if (!bot.items.includes(itemId) && bot.gold >= ITEMS[itemId].cost) {
          if (this.buyItem(bot, itemId)) break;
        }
      }
    }

    // Check nearby enemy & allied champions for tactical awareness
    const threatRange = nearOwnFountain ? 14 : isEasy ? 15.5 : isHard ? 23 : 19.5;
    let bestEnemy: InternalChampion | null = null;
    let bestEnemyScore = Infinity;
    let bestEnemyDist = Infinity;
    let nearestAnyEnemyDist = Infinity;
    let nearbyEnemyCount = 0;
    let nearbyAllyCount = 1;

    for (const ch of this.champions.values()) {
      if (!ch.alive || ch.id === bot.id) continue;
      const d = dist(bot.x, bot.z, ch.x, ch.z);
      if (ch.team !== bot.team) {
        if (d < nearestAnyEnemyDist) nearestAnyEnemyDist = d;
        if (d <= 15) nearbyEnemyCount++;
        if (d <= threatRange) {
          const hpR = ch.hp / Math.max(1, ch.maxHp);
          const score = isEasy ? d : d - (1 - hpR) * (isHard ? 16 : 11);
          if (score < bestEnemyScore) {
            bestEnemyScore = score;
            bestEnemy = ch;
            bestEnemyDist = d;
          }
        }
      } else if (d <= 14.5) {
        nearbyAllyCount++;
      }
    }

    // Cancel Recall immediately if ANY enemy approaches (never sit helpless at low HP)
    if (bot.recalling) {
      if (nearestAnyEnemyDist < 15.5) {
        bot.recalling = false;
      } else {
        return;
      }
    }

    // Use health potion proactively in fights
    const potionThresh = isHard ? 0.76 : isEasy ? 0.38 : 0.68;
    if (bot.hp < bot.maxHp * potionThresh && (!isEasy || Math.random() < 0.5)) {
      for (let i = 0; i < 6; i++) {
        if (bot.items[i] === 'health_potion' && bot.itemCooldowns[i] <= 0) {
          this.useActiveItem(bot, i, bot.x, bot.z);
          break;
        }
      }
    }

    // 3. Only switch lanes for human teammates when NOT actively dueling or pushing near a tower
    if (!bestEnemy) {
      const humanOccupiedLanes = new Set<LaneId>();
      const otherBotLanes = new Set<LaneId>();
      let duplicateLaneClaimedEarlier = false;
      for (const ally of this.champions.values()) {
        if (ally.team !== bot.team || ally.id === bot.id) continue;
        if (!ally.isBot && ally.alive) {
          const hl = this.detectChampionLane(ally);
          if (hl) humanOccupiedLanes.add(hl);
        } else if (ally.isBot) {
          otherBotLanes.add(ally.botLane);
          if (ally.botLane === bot.botLane && ally.id < bot.id) {
            duplicateLaneClaimedEarlier = true;
          }
        }
      }
      const mustSwitchForHuman = humanOccupiedLanes.has(bot.botLane) && bot.botLaneSwitchCooldown <= 0;
      const mustSwitchForDuplicate = duplicateLaneClaimedEarlier;
      if (mustSwitchForHuman || mustSwitchForDuplicate) {
        const allLanes: LaneId[] = ['mid', 'top', 'bot'];
        const freeLanes = allLanes.filter((l) => l !== bot.botLane && !humanOccupiedLanes.has(l) && !otherBotLanes.has(l));
        const nonOtherBotLanes = allLanes.filter((l) => l !== bot.botLane && !otherBotLanes.has(l));
        const nonHumanLanes = allLanes.filter((l) => l !== bot.botLane && !humanOccupiedLanes.has(l));
        const pool =
          freeLanes.length > 0
            ? freeLanes
            : nonOtherBotLanes.length > 0
              ? nonOtherBotLanes
              : nonHumanLanes.length > 0
                ? nonHumanLanes
                : allLanes.filter((l) => l !== bot.botLane);
        if (pool.length > 0) {
          bot.botLane = pool[Math.floor(Math.random() * pool.length)];
          bot.botLaneSwitchCooldown = 12;
          this.resetBotWaypointForLane(bot);
          if (bot.targetEntityId && !this.champions.has(bot.targetEntityId)) {
            bot.targetEntityId = null;
          }
        }
      }
    }

    // 4. Human-like fight-or-flight assessment (don't blindly flee on first low-HP tick)
    const hpRatio = bot.hp / Math.max(1, bot.maxHp);
    const effHpRatio = (bot.hp + bot.shield) / Math.max(1, bot.maxHp);
    const enemyHpRatio = bestEnemy ? bestEnemy.hp / Math.max(1, bestEnemy.maxHp) : 1;
    const outnumbered = nearbyEnemyCount >= nearbyAllyCount + 1;
    const enemyKillable = Boolean(
      bestEnemy && enemyHpRatio <= 0.35 && bot.hp + bot.shield >= bestEnemy.hp * 0.45,
    );
    const canSustainInFight =
      ((bot.superId === 'heal' || bot.superId === 'shield') && bot.superCooldown <= 0) ||
      (bot.championId === 'blooder' &&
        ((bot.abilityRanks.W > 0 && bot.abilityCooldowns.W <= 0) ||
          (bot.abilityRanks.E > 0 && bot.abilityCooldowns.E <= 0) ||
          (bot.abilityRanks.R > 0 && bot.abilityCooldowns.R <= 0))) ||
      (bot.championId === 'wolf' && bot.abilityRanks.E > 0 && bot.abilityCooldowns.E <= 0) ||
      (bot.championId === 'titan' &&
        ((bot.abilityRanks.Q > 0 && bot.abilityCooldowns.Q <= 0) ||
          (bot.abilityRanks.R > 0 && bot.abilityCooldowns.R <= 0)));
    const winnableDuel = Boolean(
      bestEnemy &&
        !outnumbered &&
        (enemyKillable || effHpRatio >= enemyHpRatio - 0.14 || (canSustainInFight && effHpRatio >= 0.14)),
    );

    // If recovering at own fountain, wait until healed >= 75% unless base is under attack
    if (dist(bot.x, bot.z, fountain.x, fountain.z) <= 13 && hpRatio < 0.75 && !bestEnemy) {
      bot.targetEntityId = null;
      bot.moveTarget = { x: fountain.x, z: fountain.z };
      return;
    }

    // 5. Enemy tower safety: step just outside tower range unless minions tank or tower/kill is finishable
    const towerDangerRange = isEasy ? 12.2 : 14.5;
    for (const tow of this.towers) {
      if (tow.team !== bot.team && tow.alive && dist(bot.x, bot.z, tow.x, tow.z) < towerDangerRange) {
        const alliedMinionNearTower = this.minions.some(
          (m) => m.team === bot.team && m.hp > 0 && dist(m.x, m.z, tow.x, tow.z) < 14,
        );
        const canFinishTower = tow.hp <= tow.maxHp * 0.16 && hpRatio > 0.35 && !bestEnemy;
        const canSecureKill = !isEasy && enemyKillable && hpRatio > 0.28;
        if (!alliedMinionNearTower && !canFinishTower && !canSecureKill) {
          const dx = retreatDestX - tow.x;
          const dz = retreatDestZ - tow.z;
          const len = Math.max(1, Math.hypot(dx, dz));
          bot.targetEntityId = null;
          bot.moveTarget = {
            x: clampArena(tow.x + (dx / len) * 17.5),
            z: clampArena(tow.z + (dz / len) * 17.5),
          };
          return;
        }
      }
    }

    // 6. Safe Recall only when truly out of danger
    if (nearestAnyEnemyDist > 22 && !bestEnemy && hpRatio < (isEasy ? 0.25 : 0.24) && !nearOwnFountain) {
      bot.targetEntityId = null;
      bot.moveTarget = null;
      bot.recalling = true;
      bot.recallTimer = 6.0;
      return;
    }

    // 7. Fighting retreat (only disengage when losing & unable to turn the fight, using peel/CC & safe towers)
    const lowHpRetreat = isEasy ? 0.14 : isHard ? 0.16 : 0.15;
    const outnumberedRetreat = isEasy ? 0.25 : isHard ? 0.28 : 0.26;
    const shouldRetreat =
      !nearOwnFountain &&
      !enemyKillable &&
      !winnableDuel &&
      ((effHpRatio < lowHpRetreat && !canSustainInFight) ||
        (outnumbered && effHpRatio < outnumberedRetreat && !canSustainInFight));

    if (shouldRetreat) {
      if (!isEasy && bot.superCooldown <= 0) {
        if (bot.superId === 'flash' && bestEnemy && bestEnemyDist <= 10.5) {
          this.castSuper(bot, clampArena(bot.x + safeDirX * 26), clampArena(bot.z + safeDirZ * 26));
        } else if (bot.superId === 'heal' || bot.superId === 'shield') {
          this.castSuper(bot, bot.x, bot.z);
        }
      }

      // Human-like peel / defensive spells while backing up instead of walking away silently
      if (!isEasy && bestEnemy && bestEnemyDist <= 13) {
        const abs = CHAMPIONS[bot.championId].abilities;
        if (bot.championId === 'slime') {
          if (bot.slimeWTimer > 0) {
            bot.slimeWTarget = { x: retreatDestX, z: retreatDestZ };
          } else if (bot.abilityRanks.W > 0 && bot.abilityCooldowns.W <= 0) {
            this.castAbility(bot, 'W', retreatDestX, retreatDestZ);
          } else if (bot.abilityRanks.E > 0 && bot.abilityCooldowns.E <= 0 && bestEnemyDist <= abs.E.range) {
            this.castAbility(bot, 'E', bestEnemy.x, bestEnemy.z);
          }
        } else if (bot.championId === 'frogy') {
          if (bot.abilityRanks.E > 0 && bot.abilityCooldowns.E <= 0 && bestEnemyDist <= abs.E.range) {
            this.castAbility(bot, 'E', bestEnemy.x, bestEnemy.z);
          } else if (bot.abilityRanks.Q > 0 && bot.abilityCooldowns.Q <= 0 && bestEnemyDist <= abs.Q.range) {
            this.castAbility(bot, 'Q', bestEnemy.x, bestEnemy.z);
          } else if (bot.abilityRanks.W > 0 && bot.abilityCooldowns.W <= 0) {
            this.castAbility(bot, 'W', clampArena(bot.x + safeDirX * 14), clampArena(bot.z + safeDirZ * 14));
          }
        } else if (bot.championId === 'wizard') {
          if (bot.abilityRanks.E > 0 && bot.abilityCooldowns.E <= 0 && bestEnemyDist <= abs.E.range) {
            this.castAbility(bot, 'E', bestEnemy.x, bestEnemy.z);
          }
        } else if (bot.championId === 'archer') {
          if (bot.abilityRanks.E > 0 && bot.abilityCooldowns.E <= 0 && bestEnemyDist <= abs.E.range) {
            this.castAbility(bot, 'E', bestEnemy.x, bestEnemy.z);
          }
        } else if (bot.championId === 'titan') {
          if (bot.abilityRanks.Q > 0 && bot.abilityCooldowns.Q <= 0) {
            this.castAbility(bot, 'Q', bot.x, bot.z);
          }
        } else if (bot.championId === 'blooder') {
          if (bot.abilityRanks.E > 0 && bot.abilityCooldowns.E <= 0) {
            this.castAbility(bot, 'E', bot.x, bot.z);
          }
        }
      }

      // If safe under own tower and not pursued right on top, stop running further back
      const safeUnderOwnTower = safeDist <= 7.5 && (!bestEnemy || bestEnemyDist > 9.5);
      bot.targetEntityId = null;
      bot.moveTarget = safeUnderOwnTower
        ? { x: safeTower.x, z: safeTower.z }
        : {
            x: clampArena(bot.x + safeDirX * Math.min(18, safeDist)),
            z: clampArena(bot.z + safeDirZ * Math.min(18, safeDist)),
          };
      return;
    }

    // 9. Wizard Q heal check for injured teammate
    if (bot.championId === 'wizard' && bot.abilityRanks.Q > 0 && bot.abilityCooldowns.Q <= 0) {
      for (const ally of this.champions.values()) {
        if (
          ally.team === bot.team &&
          ally.id !== bot.id &&
          ally.alive &&
          ally.hp < ally.maxHp * 0.74 &&
          dist(bot.x, bot.z, ally.x, ally.z) <= 13.5
        ) {
          this.castAbility(bot, 'Q', ally.x, ally.z);
          return;
        }
      }
    }

    // 10. Super ability usage in combat
    const allowSuper = !isEasy || Math.random() < 0.25;
    if (allowSuper && bot.superCooldown <= 0) {
      if (bot.superId === 'heal' && hpRatio < (isHard ? 0.48 : 0.4) && (bestEnemy || hpRatio < 0.35)) {
        this.castSuper(bot, bot.x, bot.z);
      } else if (bot.superId === 'shield' && hpRatio < (isHard ? 0.68 : 0.56) && bestEnemy && bestEnemyDist <= 10.5) {
        this.castSuper(bot, bot.x, bot.z);
      } else if ((bot.superId === 'might' || bot.superId === 'terror') && bestEnemy && bestEnemyDist <= 10.5) {
        this.castSuper(bot, bot.x, bot.z);
      } else if (bot.superId === 'poison' && bestEnemy && bestEnemyDist <= 6.8) {
        this.castSuper(bot, bestEnemy.x, bestEnemy.z);
      } else if (bot.superId === 'execute' && bestEnemy && bestEnemyDist <= 20 && enemyHpRatio <= 0.4) {
        this.castSuper(bot, bestEnemy.x, bestEnemy.z);
      } else if (
        isHard &&
        bot.superId === 'flash' &&
        bestEnemy &&
        bestEnemyDist > 11 &&
        bestEnemyDist <= 23 &&
        enemyHpRatio <= 0.25 &&
        hpRatio > 0.45
      ) {
        this.castSuper(bot, bestEnemy.x, bestEnemy.z);
      }
    }

    // 11. Champion combat: actives, spell combos, velocity-leading, human orb-walk kiting & melee pursuit
    if (bestEnemy) {
      if (!isEasy && bestEnemyDist <= 11) {
        for (let i = 0; i < 6; i++) {
          const it = bot.items[i];
          if (!it || it === 'health_potion' || bot.itemCooldowns[i] > 0) continue;
          if (ITEMS[it].active) {
            this.useActiveItem(bot, i, bestEnemy.x, bestEnemy.z);
          }
        }
      }

      const aimX = isHard
        ? clampArena(bestEnemy.x + bestEnemy.vx * 0.25)
        : isEasy
          ? clampArena(bestEnemy.x + (Math.random() - 0.5) * 3.4)
          : clampArena(bestEnemy.x + bestEnemy.vx * 0.1 + (Math.random() - 0.5) * 1.1);
      const aimZ = isHard
        ? clampArena(bestEnemy.z + bestEnemy.vz * 0.25)
        : isEasy
          ? clampArena(bestEnemy.z + (Math.random() - 0.5) * 3.4)
          : clampArena(bestEnemy.z + bestEnemy.vz * 0.1 + (Math.random() - 0.5) * 1.1);

      const abs = CHAMPIONS[bot.championId].abilities;
      const canCast = (slot: AbilitySlot, maxRange: number) =>
        bot.abilityRanks[slot] > 0 && bot.abilityCooldowns[slot] <= 0 && bestEnemyDist <= maxRange;

      const allowSpellCast = !isEasy || Math.random() < 0.62;
      if (allowSpellCast) {
        if (bot.championId === 'wolf') {
          if (canCast('E', 10) && hpRatio < 0.88) this.castAbility(bot, 'E', bot.x, bot.z);
          else if (canCast('W', 6.5)) this.castAbility(bot, 'W', bot.x, bot.z);
          else if ((!isEasy || Math.random() < 0.4) && canCast('R', abs.R.range) && enemyHpRatio < 0.88) {
            this.castAbility(bot, 'R', aimX, aimZ);
          } else if (canCast('Q', abs.Q.range)) this.castAbility(bot, 'Q', aimX, aimZ);
        } else if (bot.championId === 'blooder') {
          if (canCast('W', 7.8)) this.castAbility(bot, 'W', bot.x, bot.z);
          else if (canCast('E', 7.8)) this.castAbility(bot, 'E', bot.x, bot.z);
          else if (canCast('Q', 7.2)) this.castAbility(bot, 'Q', aimX, aimZ);
          else if ((!isEasy || Math.random() < 0.45) && canCast('R', abs.R.range) && (enemyHpRatio < 0.72 || hpRatio < 0.6)) {
            this.castAbility(bot, 'R', aimX, aimZ);
          }
        } else if (bot.championId === 'slime') {
          if (bot.slimeWTimer > 0) {
            bot.slimeWTarget = { x: aimX, z: aimZ };
          }
          if (canCast('Q', 12)) this.castAbility(bot, 'Q', bot.x, bot.z);
          else if ((!isEasy || Math.random() < 0.45) && canCast('R', abs.R.radius)) this.castAbility(bot, 'R', bot.x, bot.z);
          else if (canCast('E', abs.E.range)) this.castAbility(bot, 'E', aimX, aimZ);
          else if (bot.slimeWTimer <= 0 && canCast('W', 13) && bestEnemyDist > 3.5) {
            this.castAbility(bot, 'W', aimX, aimZ);
          }
        } else if (bot.championId === 'frogy') {
          if (canCast('Q', abs.Q.range)) this.castAbility(bot, 'Q', aimX, aimZ);
          else if (canCast('E', abs.E.range)) this.castAbility(bot, 'E', aimX, aimZ);
          else if ((!isEasy || Math.random() < 0.4) && canCast('R', abs.R.range) && enemyHpRatio < 0.88) {
            this.castAbility(bot, 'R', aimX, aimZ);
          } else if (canCast('W', abs.W.range) && bestEnemyDist > 6.0 && hpRatio > 0.38) {
            this.castAbility(bot, 'W', aimX, aimZ);
          }
        } else if (bot.championId === 'titan') {
          if (canCast('E', abs.E.range)) this.castAbility(bot, 'E', aimX, aimZ);
          else if (canCast('Q', 4.8)) this.castAbility(bot, 'Q', bot.x, bot.z);
          else if (canCast('W', 7.5)) this.castAbility(bot, 'W', bot.x, bot.z);
          else if ((!isEasy || Math.random() < 0.4) && canCast('R', 6.5) && (hpRatio < 0.68 || outnumbered)) {
            this.castAbility(bot, 'R', bot.x, bot.z);
          }
        } else if (bot.championId === 'wizard') {
          if (canCast('W', 14)) this.castAbility(bot, 'W', aimX, aimZ);
          else if ((!isEasy || Math.random() < 0.4) && canCast('R', abs.R.range) && enemyHpRatio < 0.88) {
            this.castAbility(bot, 'R', aimX, aimZ);
          } else if (canCast('E', abs.E.range)) this.castAbility(bot, 'E', aimX, aimZ);
        } else if (bot.championId === 'archer') {
          if ((!isEasy || Math.random() < 0.4) && canCast('R', abs.R.range) && enemyHpRatio < 0.88) {
            this.castAbility(bot, 'R', aimX, aimZ);
          } else if (canCast('E', abs.E.range)) this.castAbility(bot, 'E', aimX, aimZ);
          else if (canCast('W', abs.W.range)) this.castAbility(bot, 'W', aimX, aimZ);
          else if (canCast('Q', abs.Q.range)) this.castAbility(bot, 'Q', aimX, aimZ);
        }
      }

      // Human-like orb-walking / kiting / lateral weave between auto attacks
      const isRanged = bot.attackRange > 6.5;
      const dxE = bot.x - bestEnemy.x;
      const dzE = bot.z - bestEnemy.z;
      const dLen = Math.max(1, Math.hypot(dxE, dzE));
      const awayX = dxE / dLen;
      const awayZ = dzE / dLen;
      const strafeSign = (Math.floor(this.matchTime * 0.9) + bot.id.charCodeAt(bot.id.length - 1)) % 2 === 0 ? 1 : -1;
      const strafeX = -awayZ * strafeSign;
      const strafeZ = awayX * strafeSign;

      if (!isEasy && isRanged && bot.attackCd > 0.14) {
        if (bestEnemyDist < bot.attackRange * (isHard ? 0.78 : 0.62)) {
          bot.targetEntityId = null;
          bot.moveTarget = {
            x: clampArena(bot.x + (awayX * 0.65 + safeDirX * 0.35 + strafeX * 0.25) * (isHard ? 5.8 : 4.8)),
            z: clampArena(bot.z + (awayZ * 0.65 + safeDirZ * 0.35 + strafeZ * 0.25) * (isHard ? 5.8 : 4.8)),
          };
          return;
        }
        if (isHard && bestEnemyDist <= bot.attackRange + 0.8) {
          bot.targetEntityId = null;
          bot.moveTarget = {
            x: clampArena(bot.x + strafeX * 2.8),
            z: clampArena(bot.z + strafeZ * 2.8),
          };
          return;
        }
      }

      if (!isEasy && !isRanged && bestEnemyDist > bot.attackRange + 1.2 && (Math.abs(bestEnemy.vx) > 1 || Math.abs(bestEnemy.vz) > 1)) {
        bot.targetEntityId = null;
        bot.moveTarget = {
          x: clampArena(bestEnemy.x + bestEnemy.vx * 0.28),
          z: clampArena(bestEnemy.z + bestEnemy.vz * 0.28),
        };
        return;
      }

      bot.targetEntityId = bestEnemy.id;
      return;
    }

    // 12. Human-like Skirmish Assist: help nearby allies fighting enemy champions (Orta & İyi)
    if (!isEasy && hpRatio > 0.45 && !nearOwnFountain) {
      const assistRadius = isHard ? 29 : 22;
      let fightEnemy: InternalChampion | null = null;
      let fightDist = Infinity;
      for (const ally of this.champions.values()) {
        if (ally.team !== bot.team || ally.id === bot.id || !ally.alive) continue;
        if (dist(bot.x, bot.z, ally.x, ally.z) > assistRadius) continue;
        for (const en of this.champions.values()) {
          if (en.team !== bot.team && en.alive && dist(ally.x, ally.z, en.x, en.z) <= 13) {
            const dEn = dist(bot.x, bot.z, en.x, en.z);
            if (dEn < fightDist) {
              fightDist = dEn;
              fightEnemy = en;
            }
          }
        }
      }
      if (fightEnemy) {
        bot.targetEntityId = fightEnemy.id;
        return;
      }
    }

    // 13. Lane farming (with last-hit priority) & structure pushing
    if (!nearOwnFountain) {
      let bestMinion: InternalMinion | null = null;
      let bestMinionScore = Infinity;
      let nearbyEnemyMinions = 0;
      for (const m of this.minions) {
        if (m.team !== bot.team && m.hp > 0 && (m.lane === bot.botLane || m.isPet || dist(bot.x, bot.z, m.x, m.z) < 12)) {
          const d = dist(bot.x, bot.z, m.x, m.z);
          if (d < 10) nearbyEnemyMinions++;
          if (d < 16) {
            const lastHittable = !isEasy && m.hp <= bot.ad * 1.45;
            const score = lastHittable ? d - 12 : d + (m.hp / Math.max(1, m.maxHp)) * (isHard ? 5 : 2);
            if (score < bestMinionScore) {
              bestMinionScore = score;
              bestMinion = m;
            }
          }
        }
      }
      if (bestMinion) {
        bot.targetEntityId = bestMinion.id;
        if (!isEasy && nearbyEnemyMinions >= 3 && bot.abilityRanks.Q > 0 && bot.abilityCooldowns.Q <= 0 && bot.championId !== 'wizard') {
          this.castAbility(bot, 'Q', bestMinion.x, bestMinion.z);
        }
        return;
      }

      for (const tow of this.towers) {
        if (tow.team !== bot.team && tow.alive && (tow.lane === bot.botLane || tow.lane === 'base') && this.canAttackStructure(tow)) {
          const d = dist(bot.x, bot.z, tow.x, tow.z);
          const alliedMinionNear = this.minions.some(
            (m) => m.team === bot.team && m.hp > 0 && dist(m.x, m.z, tow.x, tow.z) < 13,
          );
          if (d < 17 && (alliedMinionNear || tow.kind === 'nexus' || tow.hp <= tow.maxHp * 0.16)) {
            bot.targetEntityId = tow.id;
            return;
          }
        }
      }

      // Opportunistic nearby jungle monster & dragon assist (Orta & İyi)
      if (!isEasy && hpRatio > (isHard ? 0.52 : 0.62)) {
        for (const mon of this.monsters) {
          if (!mon.alive) continue;
          const dMon = dist(bot.x, bot.z, mon.x, mon.z);
          const allyFightingMon = Array.from(this.champions.values()).some(
            (ally) => ally.team === bot.team && ally.id !== bot.id && ally.alive && dist(ally.x, ally.z, mon.x, mon.z) <= 13,
          );
          if ((!mon.isDragon && dMon <= 15) || (allyFightingMon && dMon <= 24)) {
            bot.targetEntityId = mon.id;
            return;
          }
        }
      }
    }

    // 14. Advance smoothly along assigned lane waypoints
    const wps = LANE_WAYPOINTS[bot.botLane];
    let wp = wps[bot.botWaypointIdx];
    if (wp && dist(bot.x, bot.z, wp.x, wp.z) < 6.5) {
      if (bot.team === 'blue' && bot.botWaypointIdx < wps.length - 1) {
        bot.botWaypointIdx += 1;
      } else if (bot.team === 'red' && bot.botWaypointIdx > 0) {
        bot.botWaypointIdx -= 1;
      }
      wp = wps[bot.botWaypointIdx];
    }
    const chosenWp = wp ?? (bot.team === 'blue' ? wps[wps.length - 1] : wps[0]);
    bot.targetEntityId = null;
    bot.moveTarget = { x: chosenWp.x, z: chosenWp.z };
  }

  private emitEvent(ev: Omit<GameEvent, 'id'>) {
    this.pendingEvents.push({
      id: `ev_${this.nextEntitySeq++}`,
      ...ev,
    });
  }

  private buildSnapshot(): GameSnapshot {
    const champs: ChampionState[] = Array.from(this.champions.values()).map((c) => ({
      id: c.id,
      name: c.name,
      isBot: c.isBot,
      botDifficulty: c.isBot ? c.botDifficulty : undefined,
      team: c.team,
      championId: c.championId,
      x: Number(c.x.toFixed(2)),
      z: Number(c.z.toFixed(2)),
      rotY: Number(c.rotY.toFixed(3)),
      vx: Number(c.vx.toFixed(2)),
      vz: Number(c.vz.toFixed(2)),
      hp: Math.round(c.hp),
      maxHp: c.maxHp,
      shield: Math.round(c.shield),
      level: c.level,
      xp: Math.round(c.xp),
      xpToNext: c.xpToNext,
      gold: Math.floor(c.gold),
      kills: c.kills,
      deaths: c.deaths,
      assists: c.assists,
      cs: c.cs,
      ad: c.ad,
      armor: c.armor,
      moveSpeed: c.moveSpeed,
      attackRange: c.attackRange,
      attackSpeed: c.attackSpeed,
      lifeSteal: c.lifeSteal,
      damageReductionPct: c.damageReductionPct,
      thornsPct: c.thornsPct,
      skillPoints: c.skillPoints,
      abilityRanks: { ...c.abilityRanks },
      abilityCooldowns: {
        Q: Number(c.abilityCooldowns.Q.toFixed(1)),
        W: Number(c.abilityCooldowns.W.toFixed(1)),
        E: Number(c.abilityCooldowns.E.toFixed(1)),
        R: Number(c.abilityCooldowns.R.toFixed(1)),
      },
      items: [...c.items],
      itemCounts: [...c.itemCounts],
      itemCooldowns: c.itemCooldowns.map((v) => Number(v.toFixed(1))),
      alive: c.alive,
      respawnTimer: Number(c.respawnTimer.toFixed(1)),
      stunTimer: Number(c.stunTimer.toFixed(1)),
      slowTimer: Number(c.slowTimer.toFixed(1)),
      recalling: c.recalling,
      recallTimer: Number(c.recallTimer.toFixed(1)),
      dragonBuff: c.dragonBuff,
      dragonBuffTimer: Math.max(0, Math.ceil(c.dragonBuffTimer)),
      mobBuffs: [...c.mobBuffs],
      wolfWAuraTimer: Number(c.wolfWAuraTimer.toFixed(1)),
      blooderQReady: c.blooderQReady,
      blooderWTimer: Number(c.blooderWTimer.toFixed(1)),
      blooderETimer: Number(c.blooderETimer.toFixed(1)),
      slimeWTimer: Number(c.slimeWTimer.toFixed(1)),
      titanETimer: Number(c.titanETimer.toFixed(1)),
      titanBlockCharges: c.titanBlockCharges,
      wizardQReady: c.wizardQReady,
      wizardWTimer: Number(c.wizardWTimer.toFixed(1)),
      rageTimer: Number(c.rageTimer.toFixed(1)),
      weaknessTimer: Number(c.weaknessTimer.toFixed(1)),
      vulnerabilityTimer: Number(c.vulnerabilityTimer.toFixed(1)),
      burnTimer: Number(c.burnTimer.toFixed(1)),
      superId: c.superId,
      superCooldown: Number(c.superCooldown.toFixed(1)),
      superHealTimer: Number(c.superHealTimer.toFixed(1)),
      superMightTimer: Number(c.superMightTimer.toFixed(1)),
      superShieldTimer: Number(c.superShieldTimer.toFixed(1)),
      superTerrorTimer: Number(c.superTerrorTimer.toFixed(1)),
      attackAnimTimer: Number(c.attackAnimTimer.toFixed(2)),
      castAnimTimer: Number(c.castAnimTimer.toFixed(2)),
      targetEntityId: c.targetEntityId,
    }));

    const nextTimed = TIMED_MONSTERS.find((m) => !this.spawnedMonsterIds.has(m.id));
    const nextSpawnInfo = nextTimed
      ? {
          name: nextTimed.name,
          remainingSec: Math.max(0, Math.ceil(nextTimed.spawnTimeSec - this.matchTime)),
          isDragon: nextTimed.isDragon,
        }
      : null;

    const events = this.pendingEvents;
    this.pendingEvents = [];

    return {
      tick: this.tickCount,
      matchTime: Number(this.matchTime.toFixed(1)),
      status: this.status,
      winner: this.winner,
      endReason: this.endReason,
      surrenderEligibleTeams: Array.from(this.surrenderEligibleTeams),
      surrenderVotes: {
        blue: Array.from(this.surrenderVotes.blue),
        red: Array.from(this.surrenderVotes.red),
      },
      surrenderHumansCount: {
        blue: Array.from(this.champions.values()).filter((ch) => ch.team === 'blue' && !ch.isBot).length,
        red: Array.from(this.champions.values()).filter((ch) => ch.team === 'red' && !ch.isBot).length,
      },
      blueKills: this.blueKills,
      redKills: this.redKills,
      nextSpawnInfo,
      champions: champs,
      minions: this.minions.map((m) => ({
        id: m.id,
        team: m.team,
        lane: m.lane,
        kind: m.kind,
        isPet: m.isPet,
        x: Number(m.x.toFixed(2)),
        z: Number(m.z.toFixed(2)),
        rotY: Number(m.rotY.toFixed(2)),
        hp: Math.round(m.hp),
        maxHp: m.maxHp,
        attackAnimTimer: Number(m.attackAnimTimer.toFixed(2)),
      })),
      towers: this.towers.map((t) => ({ ...t })),
      monsters: this.monsters.map((m) => ({
        id: m.id,
        kind: m.kind,
        name: m.name,
        isDragon: m.isDragon,
        x: Number(m.x.toFixed(2)),
        z: Number(m.z.toFixed(2)),
        rotY: Number(m.rotY.toFixed(2)),
        hp: Math.round(m.hp),
        maxHp: m.maxHp,
        alive: m.alive,
        respawnTimer: Number(m.respawnTimer.toFixed(1)),
      })),
      projectiles: this.projectiles.map((p) => ({
        id: p.id,
        team: p.team,
        x: Number(p.x.toFixed(2)),
        z: Number(p.z.toFixed(2)),
        tx: Number(p.tx.toFixed(2)),
        tz: Number(p.tz.toFixed(2)),
        color: p.color,
        radius: p.radius,
        kind: p.kind,
      })),
      events,
    };
  }

  private broadcastLobby() {
    const lobby = this.getLobbyState();
    this.broadcast({ type: 'lobby_update', lobby });
  }

  private broadcast(msg: ServerMessage, isSnapshot = false) {
    const raw = JSON.stringify(msg);
    for (const conn of this.connections.values()) {
      conn.sendRaw(raw, isSnapshot);
    }
  }
}

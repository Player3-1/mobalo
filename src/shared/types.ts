export type Team = 'blue' | 'red';
export type TeamPreference = Team | 'random';
export type BotDifficulty = 'easy' | 'medium' | 'hard';
export type BotDifficultySetting = BotDifficulty | 'random';
export type LaneId = 'top' | 'mid' | 'bot';
export type AbilitySlot = 'Q' | 'W' | 'E' | 'R';
export type SuperId = 'heal' | 'might' | 'shield' | 'terror' | 'poison' | 'flash' | 'execute';

export interface SuperDefinition {
  id: SuperId;
  name: string;
  description: string;
  cooldown: number;
  color: string;
  targetType: 'self' | 'enemy' | 'point';
}

export type ChampionId =
  | 'wolf'
  | 'blooder'
  | 'slime'
  | 'frogy'
  | 'titan'
  | 'wizard'
  | 'archer';

export type ItemId =
  | 'broken_sword'
  | 'axe'
  | 'bloody_fist'
  | 'vine'
  | 'rage'
  | 'broken_bow'
  | 'divine_bow'
  | 'double_shot'
  | 'frost_hit'
  | 'burn_hit'
  | 'health_potion'
  | 'thorn_armor'
  | 'heal_armor'
  | 'steel_armor';

export type MonsterKind =
  | 'frog'
  | 'snake'
  | 'bat'
  | 'dinosaur'
  | 'fire_dragon'
  | 'ice_dragon'
  | 'mega_dragon';

export type DragonBuffKind = 'fire' | 'ice' | 'mega';
export type MobBuffKind = 'frog' | 'snake' | 'bat' | 'dinosaur';

export interface AbilityDefinition {
  slot: AbilitySlot;
  name: string;
  description: string;
  targetType: 'direction' | 'point' | 'self' | 'ally';
  range: number;
  radius: number;
  cooldown: number;
  effectTag: 'damage' | 'dash' | 'shield' | 'heal' | 'stun' | 'slow' | 'buff' | 'summon' | 'debuff';
  color: string;
  maxRank: number;
}

export interface ChampionDefinition {
  id: ChampionId;
  name: string;
  title: string;
  role: string;
  attackType: 'melee' | 'ranged' | 'hybrid';
  difficulty: 'Kolay' | 'Orta' | 'Zor';
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  baseStats: {
    maxHp: number;
    ad: number;
    armor: number;
    moveSpeed: number;
    attackRange: number;
    attackSpeed: number; // attacks per second
    hpRegen: number;
  };
  abilities: Record<AbilitySlot, AbilityDefinition>;
}

export interface ItemDefinition {
  id: ItemId;
  name: string;
  category: 'Yakın Menzil' | 'Uzak Menzil' | 'Herkese Açık';
  restriction: 'melee' | 'ranged' | 'all';
  cost: number;
  summary: string;
  color: string;
  exclusiveWith?: ItemId;
  maxCount?: number;
  stats: {
    ad?: number;
    armor?: number;
    lifeSteal?: number; // 0.10 = +10%
    damageReductionPct?: number; // 0.20 = 20%
    thornsPct?: number; // 0.20 = 20%
    doubleShot?: boolean;
    frostEveryTwo?: boolean;
    burnPct?: number; // 0.50 = 50% of hit damage over 2s
  };
  active?: {
    name: string;
    description: string;
    cooldown: number;
    type: 'potion' | 'axe_strike' | 'vine_root' | 'rage_buff';
  };
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface ChampionState {
  id: string;
  name: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  team: Team;
  championId: ChampionId;
  x: number;
  z: number;
  rotY: number;
  vx: number;
  vz: number;
  hp: number;
  maxHp: number;
  shield: number;
  level: number;
  xp: number;
  xpToNext: number;
  gold: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  ad: number;
  armor: number;
  moveSpeed: number;
  attackRange: number;
  attackSpeed: number;
  lifeSteal: number;
  damageReductionPct: number;
  thornsPct: number;
  skillPoints: number;
  abilityRanks: Record<AbilitySlot, number>;
  abilityCooldowns: Record<AbilitySlot, number>;
  items: (ItemId | null)[]; // 6 slots
  itemCounts: number[]; // stack count per slot (health_potion up to 5x)
  itemCooldowns: number[]; // 6 slots
  alive: boolean;
  respawnTimer: number;
  stunTimer: number;
  slowTimer: number;
  recalling: boolean;
  recallTimer: number;
  dragonBuff: DragonBuffKind | null;
  dragonBuffTimer: number;
  mobBuffs: MobBuffKind[];
  wolfWAuraTimer: number;
  blooderQReady: boolean;
  blooderWTimer: number;
  blooderETimer: number;
  slimeWTimer: number;
  titanETimer: number;
  titanBlockCharges: number;
  wizardQReady: boolean;
  wizardWTimer: number;
  rageTimer: number;
  weaknessTimer: number;
  vulnerabilityTimer: number;
  burnTimer: number;
  superId: SuperId;
  superCooldown: number;
  superHealTimer: number;
  superMightTimer: number;
  superShieldTimer: number;
  superTerrorTimer: number;
  attackAnimTimer: number;
  castAnimTimer: number;
  targetEntityId: string | null;
}

export interface MinionState {
  id: string;
  team: Team;
  lane: LaneId;
  kind: 'melee' | 'caster' | 'mega' | 'slime_pet';
  isPet?: boolean;
  x: number;
  z: number;
  rotY: number;
  hp: number;
  maxHp: number;
  attackAnimTimer: number;
}

export interface TowerState {
  id: string;
  team: Team;
  kind: 'outer' | 'inner' | 'nexus_guard' | 'nexus';
  lane: LaneId | 'base';
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  targetId: string | null;
  attackTimer: number;
}

export interface MonsterState {
  id: string;
  kind: MonsterKind;
  name: string;
  isDragon: boolean;
  x: number;
  z: number;
  rotY: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
}

export interface ProjectileState {
  id: string;
  team: Team;
  x: number;
  z: number;
  tx: number;
  tz: number;
  color: string;
  radius: number;
  kind: 'arrow' | 'orb' | 'fireball' | 'pierce_arrow' | 'tower_shot' | 'slime_ball' | 'tongue' | 'heal_orb';
}

export interface GameEvent {
  id: string;
  type: 'vfx' | 'damage' | 'kill' | 'levelup' | 'announcement' | 'sfx';
  x?: number;
  z?: number;
  tx?: number;
  tz?: number;
  color?: string;
  radius?: number;
  vfxKind?:
    | 'ring'
    | 'slash'
    | 'axe_cleave'
    | 'burst'
    | 'heal'
    | 'potion'
    | 'vine'
    | 'rage'
    | 'meteor'
    | 'beam'
    | 'dash'
    | 'recall'
    | 'levelup'
    | 'shield'
    | 'tongue'
    | 'sky_arrow'
    | 'slime_jump'
    | 'frost'
    | 'burn'
    | 'flash'
    | 'execute'
    | 'leap'
    | 'nexus_explosion';
  leapStyle?: 'wolf_q' | 'wolf_r' | 'blooder_r' | 'frogy_w' | 'frogy_r' | 'slime_r' | 'titan_e';
  angle?: number;
  text?: string;
  amount?: number;
  isCrit?: boolean;
  isHeal?: boolean;
  killerName?: string;
  victimName?: string;
  killerTeam?: Team;
  sfxKind?: 'hit' | 'spell' | 'levelup' | 'gold' | 'kill' | 'tower' | 'recall' | 'nexus_boom';
  targetPlayerId?: string;
}

export interface GameSnapshot {
  tick: number;
  matchTime: number;
  status: 'lobby' | 'playing' | 'ended';
  winner: Team | null;
  endReason?: 'nexus' | 'surrender';
  surrenderEligibleTeams?: Team[];
  surrenderVotes?: Record<Team, string[]>;
  surrenderHumansCount?: Record<Team, number>;
  blueKills: number;
  redKills: number;
  nextSpawnInfo: { name: string; remainingSec: number; isDragon: boolean } | null;
  champions: ChampionState[];
  minions: MinionState[];
  towers: TowerState[];
  monsters: MonsterState[];
  projectiles: ProjectileState[];
  events: GameEvent[];
}

export interface LobbyPlayer {
  id: string;
  name: string;
  team: Team;
  championId: ChampionId;
  superId: SuperId;
  ready: boolean;
  isHost: boolean;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
}

export interface BotSlotConfig {
  difficulty: BotDifficultySetting;
  championId: ChampionId | 'random';
}

export interface LobbyChatMessage {
  id: string;
  senderName: string;
  team: Team;
  text: string;
  timestamp: number;
}

export interface RoomSummary {
  roomId: string;
  roomCode: string;
  name: string;
  mode: '3v3';
  playerCount: number;
  maxHumans: number;
  fillWithBots: boolean;
  status: 'lobby' | 'playing';
}

export interface RoomLobbyState {
  roomId: string;
  roomCode: string;
  name: string;
  mode: '3v3';
  status: 'lobby' | 'playing' | 'ended';
  fillWithBots: boolean;
  blueBotDifficulty: BotDifficultySetting;
  redBotDifficulty: BotDifficultySetting;
  botSlots: Record<Team, BotSlotConfig[]>;
  players: LobbyPlayer[];
  chat: LobbyChatMessage[];
}

export type ClientMessage =
  | { type: 'auth'; sessionToken: string; playerName?: string }
  | { type: 'ping'; t: number }
  | { type: 'list_rooms' }
  | { type: 'quick_match'; playerName: string; championId?: ChampionId; superId?: SuperId }
  | {
      type: 'create_room';
      playerName: string;
      roomName: string;
      mode: '3v3';
      fillWithBots: boolean;
      quickBotStart?: boolean;
      championId?: ChampionId;
      superId?: SuperId;
      teamPreference?: TeamPreference;
      allyBotDifficulty?: BotDifficultySetting;
      enemyBotDifficulty?: BotDifficultySetting;
      botDifficulty?: BotDifficultySetting;
    }
  | { type: 'join_room'; roomId: string; playerName: string; championId?: ChampionId; superId?: SuperId }
  | { type: 'leave_room' }
  | { type: 'lobby_chat'; text: string }
  | { type: 'select_champion'; championId: ChampionId }
  | { type: 'select_super'; superId: SuperId }
  | { type: 'switch_team'; team: Team }
  | { type: 'set_bot_difficulty'; scope: 'all' | Team; difficulty: BotDifficultySetting }
  | { type: 'set_bot_slot'; team: Team; slotIndex: number; difficulty?: BotDifficultySetting; championId?: ChampionId | 'random' }
  | { type: 'toggle_ready' }
  | { type: 'start_match' }
  | { type: 'cmd_move'; x: number; z: number }
  | { type: 'cmd_attack_move'; x: number; z: number }
  | { type: 'cmd_attack'; targetId: string }
  | { type: 'cmd_cast'; slot: AbilitySlot; tx: number; tz: number }
  | { type: 'cmd_super'; tx: number; tz: number }
  | { type: 'cmd_upgrade'; slot: AbilitySlot }
  | { type: 'cmd_buy'; itemId: ItemId }
  | { type: 'cmd_sell'; slotIndex: number }
  | { type: 'cmd_swap_items'; fromSlot: number; toSlot: number }
  | { type: 'cmd_use_item'; slotIndex: number; tx: number; tz: number }
  | { type: 'cmd_recall' }
  | { type: 'cmd_steer'; tx: number; tz: number }
  | { type: 'cmd_surrender' };

export type ServerMessage =
  | { type: 'welcome'; playerId: string; rooms: RoomSummary[]; restored?: boolean }
  | { type: 'pong'; t: number }
  | { type: 'rooms_list'; rooms: RoomSummary[] }
  | { type: 'room_joined'; lobby: RoomLobbyState; selfId: string }
  | { type: 'lobby_update'; lobby: RoomLobbyState }
  | { type: 'match_started'; snapshot: GameSnapshot; selfId?: string }
  | { type: 'snapshot'; snapshot: GameSnapshot }
  | { type: 'room_closed'; message: string }
  | { type: 'error'; message: string };

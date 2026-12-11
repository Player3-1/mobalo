import Peer, { type DataConnection } from 'peerjs';
import { GameRoom, type ClientConnection } from '../server/gameEngine.ts';
import type { ChampionId, ClientMessage, RoomSummary, ServerMessage, SuperId, Team } from '../shared/types.ts';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'mobalo-room-';
const BC_CHANNEL = 'mobalo_vercel_rooms_v1';
const QUICK_MATCH_CODES = ['QM01', 'QM02', 'QM03', 'QM04'] as const;

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 4,
};

function generateCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

function parseIncoming<T>(raw: unknown): T | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object') {
    return raw as T;
  }
  return null;
}

export class VercelHybridTransport {
  private onMessage: (msg: ServerMessage) => void;
  private onStatusChange: (connected: boolean) => void;

  private selfId = `p_local_${Math.random().toString(36).slice(2, 8)}`;
  private sessionToken = `tok_${Math.random().toString(36).slice(2, 10)}`;
  private playerName = 'Sihirdar';

  private hostRoom: GameRoom | null = null;
  private tickInterval = 0;
  private hostPeer: Peer | null = null;
  private remoteConns = new Map<string, { dataConn: DataConnection; clientConn: ClientConnection }>();

  private guestPeer: Peer | null = null;
  private guestDataConn: DataConnection | null = null;
  private joinAttemptSeq = 0;
  private intentionalGuestClose = false;

  private bc: BroadcastChannel | null = null;
  private discoveredRooms = new Map<string, { summary: RoomSummary; expiresAt: number }>();
  private bcHeartbeat = 0;
  private disposed = false;

  constructor(
    onMessage: (msg: ServerMessage) => void,
    onStatusChange: (connected: boolean) => void,
  ) {
    this.onMessage = onMessage;
    this.onStatusChange = onStatusChange;

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.bc = new BroadcastChannel(BC_CHANNEL);
        this.bc.onmessage = (ev) => {
          const data = ev.data as
            | { type: 'room_announce'; summary: RoomSummary }
            | { type: 'room_close'; roomId: string };
          if (!data) return;
          if (data.type === 'room_announce' && data.summary) {
            this.discoveredRooms.set(data.summary.roomId, {
              summary: data.summary,
              expiresAt: Date.now() + 5000,
            });
          } else if (data.type === 'room_close') {
            this.discoveredRooms.delete(data.roomId);
          }
        };
      } catch {
        this.bc = null;
      }
    }

    this.bcHeartbeat = window.setInterval(() => {
      if (this.hostRoom && this.hostRoom.status === 'lobby' && this.bc) {
        this.bc.postMessage({ type: 'room_announce', summary: this.hostRoom.getSummary() });
      }
      const now = Date.now();
      for (const [id, item] of this.discoveredRooms.entries()) {
        if (item.expiresAt < now) this.discoveredRooms.delete(id);
      }
    }, 1800);

    queueMicrotask(() => {
      if (this.disposed) return;
      this.onStatusChange(true);
      this.onMessage({
        type: 'welcome',
        playerId: this.selfId,
        rooms: this.getVisibleRooms(),
      });
    });
  }

  private getVisibleRooms(): RoomSummary[] {
    const list: RoomSummary[] = [];
    const now = Date.now();
    if (this.hostRoom && this.hostRoom.status === 'lobby') {
      list.push(this.hostRoom.getSummary());
    }
    for (const item of this.discoveredRooms.values()) {
      if (item.expiresAt >= now && item.summary.roomId !== this.hostRoom?.roomId && item.summary.status === 'lobby') {
        list.push(item.summary);
      }
    }
    return list;
  }

  private extractRoomCode(roomIdOrCode: string): string {
    const cached = this.discoveredRooms.get(roomIdOrCode)?.summary.roomCode;
    if (cached) return cached.toUpperCase();
    const normalized = roomIdOrCode.trim().toUpperCase();
    const codeMatch = normalized.match(/^ODA_([A-Z0-9]+)_/);
    return codeMatch ? codeMatch[1] : normalized;
  }

  private createLocalHostConn(): ClientConnection {
    const deliver = (msg: ServerMessage) => {
      this.onMessage(msg);
    };
    return {
      id: this.selfId,
      sessionToken: this.sessionToken,
      name: this.playerName,
      roomId: null,
      send: deliver,
      sendRaw: (raw: string) => {
        try {
          deliver(JSON.parse(raw) as ServerMessage);
        } catch {
          // ignore
        }
      },
    };
  }

  private startHostTickLoop() {
    window.clearInterval(this.tickInterval);
    this.tickInterval = window.setInterval(() => {
      if (this.hostRoom && this.hostRoom.status === 'playing') {
        this.hostRoom.tick(33 / 1000);
      }
    }, 33);
  }

  private openHostPeer(roomCode: string, onUnavailableId?: () => void) {
    this.closeHostPeer();
    try {
      const peer = new Peer(`${PEER_PREFIX}${roomCode}`, { config: ICE_CONFIG });
      this.hostPeer = peer;

      peer.on('connection', (dataConn) => {
        const remoteId = `p_peer_${Math.random().toString(36).slice(2, 8)}`;
        let dcOpen = Boolean(dataConn.open);
        const pendingQueue: string[] = [];

        const flushPending = () => {
          if (!dcOpen || !dataConn.open) return;
          while (pendingQueue.length > 0) {
            const payload = pendingQueue.shift();
            if (payload !== undefined) {
              try {
                dataConn.send(payload);
              } catch {
                break;
              }
            }
          }
        };

        const clientConn: ClientConnection = {
          id: remoteId,
          sessionToken: remoteId,
          name: 'Misafir',
          roomId: null,
          send: (msg: ServerMessage) => {
            clientConn.sendRaw(JSON.stringify(msg), msg.type === 'snapshot');
          },
          sendRaw: (raw: string, isSnapshot = false) => {
            if (!dcOpen || !dataConn.open) {
              if (!isSnapshot && pendingQueue.length < 40) {
                pendingQueue.push(raw);
              }
              return;
            }
            if (isSnapshot && dataConn.dataChannel && dataConn.dataChannel.bufferedAmount > 48 * 1024) {
              return;
            }
            try {
              dataConn.send(raw);
            } catch {
              // ignore transient send failure
            }
          },
        };
        this.remoteConns.set(remoteId, { dataConn, clientConn });

        dataConn.on('open', () => {
          dcOpen = true;
          flushPending();
        });

        dataConn.on('data', (raw) => {
          const msg = parseIncoming<ClientMessage>(raw);
          if (!msg || !this.hostRoom) return;

          if (msg.type === 'ping') {
            clientConn.send({ type: 'pong', t: msg.t });
            return;
          }
          if (msg.type === 'auth') {
            if (msg.sessionToken) clientConn.sessionToken = msg.sessionToken;
            if (msg.playerName) clientConn.name = msg.playerName.trim().slice(0, 18) || clientConn.name;
            return;
          }
          if (msg.type === 'join_room') {
            clientConn.name = (msg.playerName || 'Sihirdar').trim().slice(0, 18) || 'Sihirdar';
            const ok = this.hostRoom.addPlayer(clientConn, msg.championId, msg.superId);
            if (!ok) {
              clientConn.send({ type: 'error', message: 'Oda dolu veya maç zaten başlamış.' });
            } else if (this.bc && this.hostRoom.status === 'lobby') {
              this.bc.postMessage({ type: 'room_announce', summary: this.hostRoom.getSummary() });
            }
            return;
          }
          if (msg.type === 'leave_room') {
            this.hostRoom.removePlayer(clientConn.id);
            this.remoteConns.delete(remoteId);
            try {
              dataConn.close();
            } catch {
              // ignore
            }
            return;
          }

          if (
            msg.type === 'select_champion' ||
            msg.type === 'select_super' ||
            msg.type === 'switch_team' ||
            msg.type === 'set_bot_difficulty' ||
            msg.type === 'set_bot_slot' ||
            msg.type === 'toggle_ready' ||
            msg.type === 'lobby_chat' ||
            msg.type === 'start_match'
          ) {
            this.hostRoom.handleLobbyMessage(clientConn.id, msg);
            if (msg.type === 'start_match' && this.bc) {
              this.bc.postMessage({ type: 'room_close', roomId: this.hostRoom.roomId });
            }
          } else {
            this.hostRoom.handleGameMessage(clientConn.id, msg);
          }
        });

        const cleanupRemote = () => {
          dcOpen = false;
          this.remoteConns.delete(remoteId);
          if (this.hostRoom) {
            if (this.hostRoom.status === 'playing') {
              this.hostRoom.handleDisconnect(clientConn.id);
            } else {
              this.hostRoom.removePlayer(clientConn.id);
            }
          }
        };

        dataConn.on('close', cleanupRemote);
        dataConn.on('error', cleanupRemote);
      });

      peer.on('disconnected', () => {
        if (this.hostPeer === peer && !peer.destroyed) {
          try {
            peer.reconnect();
          } catch {
            // ignore
          }
        }
      });

      peer.on('error', (err: { type?: string }) => {
        if (this.hostPeer !== peer) return;
        if (err?.type === 'unavailable-id') {
          if (onUnavailableId) {
            onUnavailableId();
          } else {
            this.onMessage({
              type: 'error',
              message: 'Oda kodu çakıştı. Lütfen yeniden oda oluşturun.',
            });
          }
        } else if (err?.type === 'network' || err?.type === 'server-error' || err?.type === 'socket-error') {
          this.onMessage({
            type: 'error',
            message: 'P2P eşleştirme sunucusuna ulaşılamadı. İnternetinizi kontrol edin.',
          });
        }
      });
    } catch {
      this.onMessage({
        type: 'error',
        message: 'P2P oda bağlantısı başlatılamadı.',
      });
    }
  }

  private closeHostPeer() {
    for (const { dataConn } of this.remoteConns.values()) {
      try {
        dataConn.close();
      } catch {
        // ignore
      }
    }
    this.remoteConns.clear();
    if (this.hostPeer) {
      try {
        this.hostPeer.destroy();
      } catch {
        // ignore
      }
      this.hostPeer = null;
    }
  }

  private closeGuestPeer(graceful = true) {
    this.intentionalGuestClose = graceful;
    const oldConn = this.guestDataConn;
    const oldPeer = this.guestPeer;
    this.guestDataConn = null;
    this.guestPeer = null;

    if (oldConn || oldPeer) {
      window.setTimeout(() => {
        try {
          oldConn?.close();
        } catch {
          // ignore
        }
        try {
          oldPeer?.destroy();
        } catch {
          // ignore
        }
      }, graceful ? 140 : 0);
    }
  }

  private cleanupRoom() {
    window.clearInterval(this.tickInterval);
    this.tickInterval = 0;
    if (this.hostRoom && this.bc) {
      this.bc.postMessage({ type: 'room_close', roomId: this.hostRoom.roomId });
    }
    this.hostRoom = null;
    this.closeHostPeer();
    this.closeGuestPeer(true);
  }

  private tryJoinRoomP2P(
    targetCode: string,
    championId: ChampionId | undefined,
    superId: SuperId | undefined,
    timeoutMs: number,
    attemptSeq: number,
  ): Promise<{ ok: true } | { ok: false; reason: 'unavailable' | 'rejected' | 'timeout' | 'error'; message: string }> {
    return new Promise((resolve) => {
      try {
        const peer = new Peer({ config: ICE_CONFIG });
        this.guestPeer = peer;
        this.intentionalGuestClose = false;
        let settled = false;
        let joinedLobby = false;

        const finishFail = (
          reason: 'unavailable' | 'rejected' | 'timeout' | 'error',
          message: string,
        ) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timeout);
          if (this.guestPeer === peer) {
            this.closeGuestPeer(false);
          } else {
            try {
              peer.destroy();
            } catch {
              // ignore
            }
          }
          resolve({ ok: false, reason, message });
        };

        const timeout = window.setTimeout(() => {
          finishFail(
            'timeout',
            'Odaya bağlanılamadı. Oda kodunu kontrol edin veya kurucunun odasının açık olduğundan emin olun.',
          );
        }, timeoutMs);

        peer.on('open', () => {
          if (settled || attemptSeq !== this.joinAttemptSeq || this.disposed) {
            finishFail('error', '');
            return;
          }
          const conn = peer.connect(`${PEER_PREFIX}${targetCode}`, {
            reliable: true,
            serialization: 'json',
          });
          this.guestDataConn = conn;

          conn.on('open', () => {
            if (settled || attemptSeq !== this.joinAttemptSeq) return;
            conn.send({
              type: 'join_room',
              roomId: targetCode,
              playerName: this.playerName,
              championId,
              superId,
            } satisfies ClientMessage);
          });

          conn.on('data', (raw) => {
            if (attemptSeq !== this.joinAttemptSeq || this.disposed) return;
            const serverMsg = parseIncoming<ServerMessage>(raw);
            if (!serverMsg) return;

            if (!settled) {
              if (serverMsg.type === 'room_joined') {
                settled = true;
                joinedLobby = true;
                window.clearTimeout(timeout);
                this.onMessage(serverMsg);
                resolve({ ok: true });
                return;
              }
              if (serverMsg.type === 'error') {
                finishFail('rejected', serverMsg.message);
                return;
              }
            }

            this.onMessage(serverMsg);
          });

          conn.on('close', () => {
            if (this.intentionalGuestClose || this.disposed) return;
            this.guestDataConn = null;
            if (!settled) {
              finishFail('error', 'Oda kurucusu ile bağlantı kurulamadı.');
            } else if (joinedLobby) {
              this.closeGuestPeer(true);
              this.onMessage({
                type: 'room_closed',
                message: 'Oda kurucusu ile bağlantı kesildi.',
              });
            }
          });

          conn.on('error', () => {
            if (this.intentionalGuestClose || this.disposed) return;
            if (!settled) {
              finishFail('error', 'Odaya WebRTC P2P bağlantısı kurulamadı.');
            }
          });
        });

        peer.on('error', (err: { type?: string }) => {
          if (this.intentionalGuestClose || this.disposed) return;
          const t = err?.type;
          if (t === 'peer-unavailable') {
            finishFail('unavailable', 'Oda bulunamadı. Oda kodunu kontrol edin.');
          } else if (
            t === 'network' ||
            t === 'server-error' ||
            t === 'socket-error' ||
            t === 'socket-closed' ||
            t === 'webrtc' ||
            t === 'browser-incompatible' ||
            t === 'invalid-id'
          ) {
            finishFail('error', 'P2P eşleştirme bağlantısı kurulamadı. Lütfen tekrar deneyin.');
          }
        });
      } catch {
        resolve({ ok: false, reason: 'error', message: 'P2P oda bağlantısı başlatılamadı.' });
      }
    });
  }

  private hostNewRoom(opts: {
    roomCode: string;
    roomName: string;
    fillWithBots: boolean;
    hostTeam: Team;
    blueBotDifficulty: ClientMessage extends never ? never : NonNullable<Extract<ClientMessage, { type: 'create_room' }>['botDifficulty']>;
    redBotDifficulty: NonNullable<Extract<ClientMessage, { type: 'create_room' }>['botDifficulty']>;
    championId?: ChampionId;
    superId?: SuperId;
    quickBotStart?: boolean;
  }) {
    const roomId = `oda_${opts.roomCode}_${Math.random().toString(36).slice(2, 6)}`;
    this.hostRoom = new GameRoom(roomId, opts.roomCode, opts.roomName, '3v3', opts.fillWithBots, {
      blueBotDifficulty: opts.blueBotDifficulty,
      redBotDifficulty: opts.redBotDifficulty,
    });
    const hostConn = this.createLocalHostConn();
    this.hostRoom.addPlayer(hostConn, opts.championId, opts.superId, opts.hostTeam);

    if (opts.quickBotStart) {
      this.hostRoom.startMatch();
      this.startHostTickLoop();
      return;
    }

    this.openHostPeer(opts.roomCode, () => {
      // Rare roomCode collision on PeerJS signaling -> rebind peer cleanly with fresh code
      if (!this.hostRoom) return;
      const fresh = generateCode();
      this.openHostPeer(fresh);
    });
    if (this.bc) {
      this.bc.postMessage({ type: 'room_announce', summary: this.hostRoom.getSummary() });
    }
    this.startHostTickLoop();
  }

  private async runQuickMatch(msg: Extract<ClientMessage, { type: 'quick_match' }>, attemptSeq: number) {
    // 1. Check same-browser BroadcastChannel rooms first
    const now = Date.now();
    for (const item of this.discoveredRooms.values()) {
      if (
        item.expiresAt >= now &&
        item.summary.status === 'lobby' &&
        item.summary.playerCount < item.summary.maxHumans
      ) {
        const res = await this.tryJoinRoomP2P(
          item.summary.roomCode,
          msg.championId,
          msg.superId,
          3500,
          attemptSeq,
        );
        if (attemptSeq !== this.joinAttemptSeq || this.disposed) return;
        if (res.ok) return;
      }
    }

    // 2. Probe shared global PeerJS quick-match slots across devices
    for (const qmCode of QUICK_MATCH_CODES) {
      if (attemptSeq !== this.joinAttemptSeq || this.disposed) return;
      const res = await this.tryJoinRoomP2P(qmCode, msg.championId, msg.superId, 2600, attemptSeq);
      if (attemptSeq !== this.joinAttemptSeq || this.disposed) return;
      if (res.ok) return;
      if (res.reason === 'unavailable') {
        const hostTeam: Team = Math.random() < 0.5 ? 'blue' : 'red';
        this.hostNewRoom({
          roomCode: qmCode,
          roomName: `${this.playerName} Çok Oyunculu`,
          fillWithBots: true,
          hostTeam,
          blueBotDifficulty: 'medium',
          redBotDifficulty: 'medium',
          championId: msg.championId,
          superId: msg.superId,
        });
        return;
      }
      // If rejected (room full or already started) or timed out, continue to next slot
    }

    if (attemptSeq !== this.joinAttemptSeq || this.disposed) return;
    const hostTeam: Team = Math.random() < 0.5 ? 'blue' : 'red';
    this.hostNewRoom({
      roomCode: generateCode(),
      roomName: `${this.playerName} Çok Oyunculu`,
      fillWithBots: true,
      hostTeam,
      blueBotDifficulty: 'medium',
      redBotDifficulty: 'medium',
      championId: msg.championId,
      superId: msg.superId,
    });
  }

  public send(msg: ClientMessage) {
    if (msg.type === 'auth') {
      if (msg.sessionToken) this.sessionToken = msg.sessionToken;
      if (msg.playerName) this.playerName = msg.playerName.trim().slice(0, 18) || this.playerName;
      if (this.guestDataConn?.open) {
        this.guestDataConn.send(msg);
      }
      return;
    }

    if (msg.type === 'ping') {
      if (this.guestDataConn?.open) {
        this.guestDataConn.send(msg);
      } else {
        this.onMessage({ type: 'pong', t: msg.t });
      }
      return;
    }

    if (msg.type === 'list_rooms') {
      this.onMessage({ type: 'rooms_list', rooms: this.getVisibleRooms() });
      return;
    }

    if (msg.type === 'leave_room') {
      this.joinAttemptSeq += 1;
      if (this.guestDataConn?.open) {
        try {
          this.guestDataConn.send(msg);
        } catch {
          // ignore
        }
      }
      this.cleanupRoom();
      this.onMessage({ type: 'rooms_list', rooms: this.getVisibleRooms() });
      return;
    }

    if (msg.type === 'quick_match') {
      this.joinAttemptSeq += 1;
      const attemptSeq = this.joinAttemptSeq;
      this.cleanupRoom();
      this.playerName = (msg.playerName || 'Sihirdar').trim().slice(0, 18) || 'Sihirdar';
      void this.runQuickMatch(msg, attemptSeq);
      return;
    }

    if (msg.type === 'create_room') {
      this.joinAttemptSeq += 1;
      this.cleanupRoom();
      this.playerName = (msg.playerName || 'Sihirdar').trim().slice(0, 18) || 'Sihirdar';
      const roomCode = generateCode();
      const roomName = (msg.roomName || `${this.playerName} Arenası`).trim().slice(0, 28);
      const hostTeam: Team =
        msg.teamPreference === 'blue' || msg.teamPreference === 'red'
          ? msg.teamPreference
          : Math.random() < 0.5
            ? 'blue'
            : 'red';
      const fallbackDiff = msg.botDifficulty ?? 'medium';
      const allyDiff = msg.allyBotDifficulty ?? fallbackDiff;
      const enemyDiff = msg.enemyBotDifficulty ?? fallbackDiff;
      const blueDiff = hostTeam === 'blue' ? allyDiff : enemyDiff;
      const redDiff = hostTeam === 'red' ? allyDiff : enemyDiff;

      this.hostNewRoom({
        roomCode,
        roomName,
        fillWithBots: msg.fillWithBots,
        hostTeam,
        blueBotDifficulty: blueDiff,
        redBotDifficulty: redDiff,
        championId: msg.championId,
        superId: msg.superId,
        quickBotStart: msg.quickBotStart,
      });
      return;
    }

    if (msg.type === 'join_room') {
      const targetCode = this.extractRoomCode(msg.roomId);
      if (!targetCode) {
        this.onMessage({ type: 'error', message: 'Lütfen geçerli bir oda kodu girin.' });
        return;
      }
      this.joinAttemptSeq += 1;
      const attemptSeq = this.joinAttemptSeq;
      this.cleanupRoom();
      this.playerName = (msg.playerName || 'Sihirdar').trim().slice(0, 18) || 'Sihirdar';

      void this.tryJoinRoomP2P(targetCode, msg.championId, msg.superId, 13_500, attemptSeq).then((res) => {
        if (attemptSeq !== this.joinAttemptSeq || this.disposed) return;
        if (!res.ok && res.message) {
          this.onMessage({ type: 'error', message: res.message });
        }
      });
      return;
    }

    // Active guest forwards messages over WebRTC DataChannel
    if (this.guestDataConn?.open) {
      this.guestDataConn.send(msg);
      return;
    }

    // Active host forwards messages to local GameRoom
    if (this.hostRoom) {
      if (
        msg.type === 'select_champion' ||
        msg.type === 'select_super' ||
        msg.type === 'switch_team' ||
        msg.type === 'set_bot_difficulty' ||
        msg.type === 'set_bot_slot' ||
        msg.type === 'toggle_ready' ||
        msg.type === 'lobby_chat' ||
        msg.type === 'start_match'
      ) {
        this.hostRoom.handleLobbyMessage(this.selfId, msg);
        if (msg.type === 'start_match' && this.bc) {
          this.bc.postMessage({ type: 'room_close', roomId: this.hostRoom.roomId });
        }
      } else {
        this.hostRoom.handleGameMessage(this.selfId, msg);
      }
    }
  }

  public dispose() {
    this.disposed = true;
    this.joinAttemptSeq += 1;
    window.clearInterval(this.bcHeartbeat);
    this.cleanupRoom();
    if (this.bc) {
      try {
        this.bc.close();
      } catch {
        // ignore
      }
      this.bc = null;
    }
  }
}

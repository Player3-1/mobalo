import Peer, { type DataConnection } from 'peerjs';
import { GameRoom, type ClientConnection } from '../server/gameEngine.ts';
import type { ClientMessage, RoomSummary, ServerMessage, Team } from '../shared/types.ts';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'mobalo-room-';
const BC_CHANNEL = 'mobalo_vercel_rooms_v1';

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

function generateCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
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

  private bc: BroadcastChannel | null = null;
  private discoveredRooms = new Map<string, { summary: RoomSummary; expiresAt: number }>();
  private bcHeartbeat = 0;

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

    // Notify ready on next microtask so React listeners are attached
    queueMicrotask(() => {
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

  private openHostPeer(roomCode: string) {
    this.closeHostPeer();
    try {
      const peer = new Peer(`${PEER_PREFIX}${roomCode}`, { config: ICE_CONFIG });
      this.hostPeer = peer;

      peer.on('connection', (dataConn) => {
        const remoteId = `p_peer_${Math.random().toString(36).slice(2, 8)}`;
        const clientConn: ClientConnection = {
          id: remoteId,
          sessionToken: remoteId,
          name: 'Misafir',
          roomId: null,
          send: (msg: ServerMessage) => {
            if (dataConn.open) {
              dataConn.send(JSON.stringify(msg));
            }
          },
          sendRaw: (raw: string, isSnapshot = false) => {
            if (!dataConn.open) return;
            if (isSnapshot && dataConn.dataChannel && dataConn.dataChannel.bufferedAmount > 48 * 1024) {
              return;
            }
            dataConn.send(raw);
          },
        };
        this.remoteConns.set(remoteId, { dataConn, clientConn });

        dataConn.on('data', (raw) => {
          const msg = (typeof raw === 'string' ? JSON.parse(raw) : raw) as ClientMessage;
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
          } else {
            this.hostRoom.handleGameMessage(clientConn.id, msg);
          }
        });

        dataConn.on('close', () => {
          this.remoteConns.delete(remoteId);
          if (this.hostRoom) {
            if (this.hostRoom.status === 'playing') {
              this.hostRoom.handleDisconnect(clientConn.id);
            } else {
              this.hostRoom.removePlayer(clientConn.id);
            }
          }
        });
      });

      peer.on('error', () => {
        // Signaling unavailable or code collision — local / bot mode continues smoothly
      });
    } catch {
      // Ignore P2P init failures so Bot Arena still runs cleanly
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

  private closeGuestPeer() {
    if (this.guestDataConn) {
      try {
        this.guestDataConn.close();
      } catch {
        // ignore
      }
      this.guestDataConn = null;
    }
    if (this.guestPeer) {
      try {
        this.guestPeer.destroy();
      } catch {
        // ignore
      }
      this.guestPeer = null;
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
    this.closeGuestPeer();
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

    if (msg.type === 'create_room' || msg.type === 'quick_match') {
      this.cleanupRoom();
      this.playerName = (msg.playerName || 'Sihirdar').trim().slice(0, 18) || 'Sihirdar';
      const roomCode = generateCode();
      const roomId = `oda_${roomCode}_${Math.random().toString(36).slice(2, 6)}`;

      const isQuickMatch = msg.type === 'quick_match';
      const roomName = isQuickMatch
        ? `${this.playerName} Çok Oyunculu`
        : (msg.roomName || `${this.playerName} Arenası`).trim().slice(0, 28);
      const fillWithBots = isQuickMatch ? true : msg.fillWithBots;

      let hostTeam: Team = Math.random() < 0.5 ? 'blue' : 'red';
      let blueBotDifficulty = 'medium' as const;
      let redBotDifficulty = 'medium' as const;

      if (!isQuickMatch) {
        hostTeam =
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

        this.hostRoom = new GameRoom(roomId, roomCode, roomName, '3v3', fillWithBots, {
          blueBotDifficulty: blueDiff,
          redBotDifficulty: redDiff,
        });
      } else {
        this.hostRoom = new GameRoom(roomId, roomCode, roomName, '3v3', true, {
          blueBotDifficulty,
          redBotDifficulty,
        });
      }

      const hostConn = this.createLocalHostConn();
      this.hostRoom.addPlayer(hostConn, msg.championId, msg.superId, hostTeam);

      if (!isQuickMatch && msg.quickBotStart) {
        this.hostRoom.startMatch();
        this.startHostTickLoop();
      } else {
        this.openHostPeer(roomCode);
        if (this.bc) {
          this.bc.postMessage({ type: 'room_announce', summary: this.hostRoom.getSummary() });
        }
        this.startHostTickLoop();
      }
      return;
    }

    if (msg.type === 'join_room') {
      const normalized = msg.roomId.trim().toUpperCase();
      if (!normalized) {
        this.onMessage({ type: 'error', message: 'Lütfen geçerli bir oda kodu girin.' });
        return;
      }
      this.cleanupRoom();
      this.playerName = (msg.playerName || 'Sihirdar').trim().slice(0, 18) || 'Sihirdar';

      // Extract 6-char room code if user clicked a full roomId like oda_ABC123_xyz
      const codeMatch = normalized.match(/^ODA_([A-Z0-9]{6})_/);
      const targetCode = codeMatch ? codeMatch[1] : normalized;

      try {
        const peer = new Peer({ config: ICE_CONFIG });
        this.guestPeer = peer;
        let settled = false;

        const timeout = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            this.closeGuestPeer();
            this.onMessage({
              type: 'error',
              message: 'Odaya bağlanılamadı. Oda kodunu kontrol edin veya kurucunun odasının açık olduğundan emin olun.',
            });
          }
        }, 8500);

        peer.on('open', () => {
          const conn = peer.connect(`${PEER_PREFIX}${targetCode}`, { reliable: true });
          this.guestDataConn = conn;

          conn.on('open', () => {
            settled = true;
            window.clearTimeout(timeout);
            conn.send({
              type: 'join_room',
              roomId: targetCode,
              playerName: this.playerName,
              championId: msg.championId,
              superId: msg.superId,
            } satisfies ClientMessage);
          });

          conn.on('data', (raw) => {
            const serverMsg = (typeof raw === 'string' ? JSON.parse(raw) : raw) as ServerMessage;
            if (serverMsg) {
              this.onMessage(serverMsg);
            }
          });

          conn.on('close', () => {
            if (!settled) {
              settled = true;
              window.clearTimeout(timeout);
            }
            this.guestDataConn = null;
            this.onMessage({ type: 'error', message: 'Oda kurucusu ile bağlantı kesildi.' });
          });

          conn.on('error', () => {
            if (!settled) {
              settled = true;
              window.clearTimeout(timeout);
              this.closeGuestPeer();
              this.onMessage({ type: 'error', message: 'Odaya WebRTC P2P bağlantısı kurulamadı.' });
            }
          });
        });

        peer.on('error', () => {
          if (!settled) {
            settled = true;
            window.clearTimeout(timeout);
            this.closeGuestPeer();
            this.onMessage({ type: 'error', message: 'Oda bulunamadı. Oda kodunu kontrol edin.' });
          }
        });
      } catch {
        this.onMessage({ type: 'error', message: 'P2P oda bağlantısı başlatılamadı.' });
      }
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
      } else {
        this.hostRoom.handleGameMessage(this.selfId, msg);
      }
    }
  }

  public dispose() {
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

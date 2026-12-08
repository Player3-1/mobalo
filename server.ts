import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import { GameRoom } from './src/server/gameEngine.ts';
import type { ClientConnection } from './src/server/gameEngine.ts';
import type { ClientMessage, RoomSummary, ServerMessage, Team } from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.NODE_ENV === 'production' ? Number(process.env.PORT) || 3000 : 3000;
const rooms = new Map<string, GameRoom>();
const clients = new Map<string, ClientConnection>();
let playerSeq = 1;
let roomSeq = 1;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    let taken = false;
    for (const r of rooms.values()) {
      if (r.roomCode === code) {
        taken = true;
        break;
      }
    }
    if (!taken) return code;
  }
  return `M${String(roomSeq).padStart(5, '0')}`;
}

function findRoomByIdOrCode(idOrCode: string): GameRoom | undefined {
  const direct = rooms.get(idOrCode);
  if (direct) return direct;
  const normalized = idOrCode.trim().toUpperCase();
  if (!normalized) return undefined;
  for (const room of rooms.values()) {
    if (room.roomCode === normalized) return room;
  }
  return undefined;
}

function listPublicRooms(): RoomSummary[] {
  const list: RoomSummary[] = [];
  for (const room of rooms.values()) {
    if (room.status === 'lobby') {
      list.push(room.getSummary());
    }
  }
  return list;
}

function broadcastRoomsList() {
  const summary = listPublicRooms();
  const raw = JSON.stringify({ type: 'rooms_list', rooms: summary } satisfies ServerMessage);
  for (const client of clients.values()) {
    if (!client.roomId) {
      client.sendRaw(raw, false);
    }
  }
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size, players: clients.size });
  });

  const wss = new WebSocketServer({
    server,
    path: '/ws',
    perMessageDeflate: false,
    maxPayload: 64 * 1024,
  });

  const aliveSockets = new WeakMap<WebSocket, boolean>();

  // Protocol-level WebSocket heartbeat to keep Cloud Run / proxy tunnels alive and prune dead sockets
  setInterval(() => {
    for (const ws of wss.clients) {
      if (aliveSockets.get(ws) === false) {
        ws.terminate();
        continue;
      }
      aliveSockets.set(ws, false);
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    }
  }, 8_000);

  wss.on('connection', (ws: WebSocket, req) => {
    // Disable Nagle's algorithm for immediate, stutter-free packet delivery
    (req.socket as { setNoDelay?: (noDelay: boolean) => void })?.setNoDelay?.(true);
    aliveSockets.set(ws, true);
    ws.on('pong', () => {
      aliveSockets.set(ws, true);
    });

    const initialId = `p_${playerSeq++}`;
    const conn: ClientConnection = {
      id: initialId,
      sessionToken: initialId,
      name: `Sihirdar ${playerSeq - 1}`,
      roomId: null,
      sendRaw: (raw: string, isSnapshot = false) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        // Backpressure guard: drop intermediate snapshot frames if socket send buffer backs up
        if (isSnapshot && ws.bufferedAmount > 48 * 1024) return;
        ws.send(raw);
      },
      send: (msg: ServerMessage) => {
        conn.sendRaw(JSON.stringify(msg), msg.type === 'snapshot');
      },
    };
    clients.set(conn.id, conn);

    conn.send({
      type: 'welcome',
      playerId: conn.id,
      rooms: listPublicRooms(),
    });

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientMessage;
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        conn.send({ type: 'pong', t: msg.t });
        return;
      }

      if (msg.type === 'auth') {
        const cleanToken = typeof msg.sessionToken === 'string' ? msg.sessionToken.trim().slice(0, 64) : '';
        if (cleanToken) {
          conn.sessionToken = cleanToken;
        }
        if (msg.playerName) {
          conn.name = msg.playerName.trim().slice(0, 18) || conn.name;
        }
        // Check if this session has a disconnected seat in an active room
        for (const room of rooms.values()) {
          const oldId = conn.id;
          if (room.reattachPlayer(conn)) {
            if (oldId !== conn.id) {
              clients.delete(oldId);
              clients.set(conn.id, conn);
            }
            conn.send({
              type: 'welcome',
              playerId: conn.id,
              rooms: listPublicRooms(),
              restored: true,
            });
            broadcastRoomsList();
            return;
          }
        }
        return;
      }

      if (msg.type === 'list_rooms') {
        conn.send({ type: 'rooms_list', rooms: listPublicRooms() });
        return;
      }

      if (msg.type === 'quick_match') {
        if (conn.roomId) {
          rooms.get(conn.roomId)?.removePlayer(conn.id);
          conn.roomId = null;
        }
        conn.name = (msg.playerName || 'Sihirdar').trim().slice(0, 18) || 'Sihirdar';

        // Prefer an open multiplayer lobby that already has players waiting
        const openRooms = Array.from(rooms.values())
          .filter((r) => r.hasOpenHumanSlot())
          .sort((a, b) => b.humanCount - a.humanCount);

        const existing = openRooms[0];
        if (existing && existing.addPlayer(conn, msg.championId, msg.superId)) {
          broadcastRoomsList();
          return;
        }

        const roomId = `oda_${roomSeq++}_${Math.random().toString(36).slice(2, 6)}`;
        const roomCode = generateRoomCode();
        const room = new GameRoom(roomId, roomCode, `${conn.name} Çok Oyunculu`, '3v3', true);
        rooms.set(roomId, room);
        room.addPlayer(conn, msg.championId, msg.superId);
        broadcastRoomsList();
        return;
      }

      if (msg.type === 'create_room') {
        if (conn.roomId) {
          rooms.get(conn.roomId)?.removePlayer(conn.id);
          conn.roomId = null;
        }
        conn.name = (msg.playerName || 'Sihirdar').trim().slice(0, 18) || 'Sihirdar';
        const roomId = `oda_${roomSeq++}_${Math.random().toString(36).slice(2, 6)}`;
        const roomCode = generateRoomCode();
        const roomName = (msg.roomName || `${conn.name} Arenası`).trim().slice(0, 28);
        const hostTeam: Team =
          msg.teamPreference === 'blue' || msg.teamPreference === 'red'
            ? msg.teamPreference
            : Math.random() < 0.5
              ? 'blue'
              : 'red';
        const fallbackDiff = msg.botDifficulty ?? 'medium';
        const allyDiff = msg.allyBotDifficulty ?? fallbackDiff;
        const enemyDiff = msg.enemyBotDifficulty ?? fallbackDiff;
        const blueBotDifficulty = hostTeam === 'blue' ? allyDiff : enemyDiff;
        const redBotDifficulty = hostTeam === 'red' ? allyDiff : enemyDiff;

        const room = new GameRoom(roomId, roomCode, roomName, '3v3', msg.fillWithBots, {
          blueBotDifficulty,
          redBotDifficulty,
        });
        rooms.set(roomId, room);
        room.addPlayer(conn, msg.championId, msg.superId, hostTeam);

        if (msg.quickBotStart) {
          room.startMatch();
        }
        broadcastRoomsList();
        return;
      }

      if (msg.type === 'join_room') {
        const targetRoom = findRoomByIdOrCode(msg.roomId);
        if (!targetRoom) {
          conn.send({ type: 'error', message: 'Oda bulunamadı. Oda kodunu kontrol et.' });
          return;
        }
        if (conn.roomId) {
          rooms.get(conn.roomId)?.removePlayer(conn.id);
          conn.roomId = null;
        }
        conn.name = (msg.playerName || 'Sihirdar').trim().slice(0, 18) || 'Sihirdar';
        const joined = targetRoom.addPlayer(conn, msg.championId, msg.superId);
        if (!joined) {
          conn.send({ type: 'error', message: 'Oda dolu veya maç zaten başlamış.' });
          return;
        }
        broadcastRoomsList();
        return;
      }

      if (msg.type === 'leave_room') {
        if (conn.roomId) {
          const roomId = conn.roomId;
          conn.roomId = null;
          const room = rooms.get(roomId);
          room?.removePlayer(conn.id);
          if (room && room.isEmpty()) {
            rooms.delete(room.roomId);
          }
          broadcastRoomsList();
        } else {
          conn.send({ type: 'rooms_list', rooms: listPublicRooms() });
        }
        return;
      }

      if (!conn.roomId) return;
      const room = rooms.get(conn.roomId);
      if (!room) return;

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
        room.handleLobbyMessage(conn.id, msg);
        if (msg.type === 'start_match') {
          broadcastRoomsList();
        }
      } else {
        room.handleGameMessage(conn.id, msg);
      }
    });

    ws.on('close', () => {
      clients.delete(conn.id);
      if (conn.roomId) {
        const room = rooms.get(conn.roomId);
        if (room) {
          room.handleDisconnect(conn.id);
          if (room.isEmpty()) {
            rooms.delete(room.roomId);
          }
        }
      }
      broadcastRoomsList();
    });
  });

  // Authoritative 30Hz simulation loop for smooth movement and combat
  const TICK_MS = 33;
  setInterval(() => {
    for (const [id, room] of rooms.entries()) {
      if (room.status === 'playing') {
        room.tick(TICK_MS / 1000);
      }
      if (room.isEmpty() || room.isFinishedLongAgo()) {
        rooms.delete(id);
      }
    }
  }, TICK_MS);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Mobalo server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

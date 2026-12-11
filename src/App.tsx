import { useCallback, useEffect, useRef, useState } from 'react';
import { GameView } from './components/GameView.tsx';
import { LobbyScreen } from './components/LobbyScreen.tsx';
import { VercelHybridTransport } from './game/vercelTransport.ts';
import type {
  BotDifficultySetting,
  ChampionId,
  ClientMessage,
  GameSnapshot,
  RoomLobbyState,
  RoomSummary,
  ServerMessage,
  SuperId,
  Team,
  TeamPreference,
} from './shared/types.ts';

function getSessionToken(): string {
  try {
    const key = 'mobalo_session_token';
    let token = window.sessionStorage.getItem(key);
    if (!token) {
      token = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      window.sessionStorage.setItem(key, token);
    }
    return token;
  } catch {
    return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function getCustomWsUrl(): string | null {
  const custom = (import.meta.env.VITE_WS_URL as string | undefined)?.trim();
  if (!custom) return null;
  let url = custom.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
  if (!/\/ws($|\?)/i.test(url)) {
    url = `${url.replace(/\/+$/, '')}/ws`;
  }
  return url;
}

function isVercelWithoutCustomWs(): boolean {
  if (getCustomWsUrl()) return false;
  const host = window.location.hostname.toLowerCase();
  return host.endsWith('.vercel.app');
}

function getWebSocketUrl(): string {
  const custom = getCustomWsUrl();
  if (custom) return custom;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export default function App() {
  const wsRef = useRef<WebSocket | null>(null);
  const hybridRef = useRef<VercelHybridTransport | null>(null);
  const [connected, setConnected] = useState(false);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [selfId, setSelfId] = useState('');
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [currentLobby, setCurrentLobby] = useState<RoomLobbyState | null>(null);
  const [initialSnapshot, setInitialSnapshot] = useState<GameSnapshot | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const inMatchRef = useRef(false);
  const snapshotListenersRef = useRef(new Set<(snap: GameSnapshot) => void>());
  const sessionTokenRef = useRef<string>(getSessionToken());
  const pendingRoomInviteRef = useRef<string | null>(
    new URLSearchParams(window.location.search).get('room'),
  );
  const playerNameRef = useRef<string>('Sihirdar');

  const subscribeSnapshot = useCallback((listener: (snap: GameSnapshot) => void) => {
    snapshotListenersRef.current.add(listener);
    return () => {
      snapshotListenersRef.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    let reconnectTimer = 0;
    let pingTimer = 0;
    let attempt = 0;
    let wsEverOpened = false;

    const handleServerMessage = (msg: ServerMessage) => {
      if (!alive) return;
      switch (msg.type) {
        case 'pong': {
          const rtt = Math.max(1, Math.round(performance.now() - msg.t));
          setPingMs(rtt);
          break;
        }
        case 'welcome':
          setSelfId(msg.playerId);
          setRooms(msg.rooms);
          if (!msg.restored && pendingRoomInviteRef.current) {
            const roomTarget = pendingRoomInviteRef.current;
            pendingRoomInviteRef.current = null;
            const joinMsg: ClientMessage = {
              type: 'join_room',
              roomId: roomTarget,
              playerName: playerNameRef.current,
            };
            if (hybridRef.current) {
              hybridRef.current.send(joinMsg);
            } else if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
              wsRef.current.send(JSON.stringify(joinMsg));
            }
          }
          break;
        case 'rooms_list':
          setRooms(msg.rooms);
          break;
        case 'room_joined':
          setSelfId(msg.selfId);
          setCurrentLobby(msg.lobby);
          inMatchRef.current = false;
          setInitialSnapshot(null);
          setErrorMsg(null);
          break;
        case 'lobby_update':
          setCurrentLobby(msg.lobby);
          break;
        case 'match_started':
          if (msg.selfId) {
            setSelfId(msg.selfId);
          }
          if (!inMatchRef.current) {
            inMatchRef.current = true;
            setInitialSnapshot(msg.snapshot);
          } else {
            snapshotListenersRef.current.forEach((fn) => fn(msg.snapshot));
          }
          break;
        case 'snapshot':
          if (inMatchRef.current) {
            snapshotListenersRef.current.forEach((fn) => fn(msg.snapshot));
          }
          break;
        case 'room_closed':
          inMatchRef.current = false;
          setInitialSnapshot(null);
          setCurrentLobby(null);
          setErrorMsg(msg.message);
          break;
        case 'error':
          setErrorMsg(msg.message);
          break;
      }
    };

    const startHybridFallback = () => {
      if (!alive || hybridRef.current) return;
      wsRef.current = null;
      const hybrid = new VercelHybridTransport(
        (msg) => handleServerMessage(msg),
        (isConnected) => {
          if (alive) setConnected(isConnected);
        },
      );
      hybridRef.current = hybrid;
      hybrid.send({ type: 'ping', t: performance.now() });
      window.clearInterval(pingTimer);
      pingTimer = window.setInterval(() => {
        hybrid.send({ type: 'ping', t: performance.now() });
      }, 4000);
    };

    const sendPing = (ws: WebSocket) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping', t: performance.now() } satisfies ClientMessage));
      }
    };

    const connect = () => {
      if (!alive || hybridRef.current) return;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;

      if (isVercelWithoutCustomWs()) {
        startHybridFallback();
        return;
      }

      const ws = new WebSocket(getWebSocketUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        if (!alive) return;
        wsEverOpened = true;
        attempt = 0;
        setConnected(true);
        setErrorMsg(null);

        ws.send(
          JSON.stringify({
            type: 'auth',
            sessionToken: sessionTokenRef.current,
            playerName: playerNameRef.current,
          } satisfies ClientMessage),
        );
        sendPing(ws);

        window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => sendPing(ws), 4000);
      };

      ws.onmessage = (evt) => {
        if (!alive) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(evt.data)) as ServerMessage;
        } catch {
          return;
        }
        handleServerMessage(msg);
      };

      ws.onclose = () => {
        if (!alive) return;
        setConnected(false);
        window.clearInterval(pingTimer);
        if (!wsEverOpened) {
          if (getCustomWsUrl()) {
            attempt += 1;
            const delay = Math.min(2500, 350 * Math.pow(1.6, attempt));
            window.clearTimeout(reconnectTimer);
            reconnectTimer = window.setTimeout(connect, delay);
            return;
          }
          // Check if a real Node/Express WebSocket backend exists before falling back to P2P
          const ctrl = new AbortController();
          const probeTimeout = window.setTimeout(() => ctrl.abort(), 1600);
          fetch('/api/health', { signal: ctrl.signal, cache: 'no-store' })
            .then(async (res) => {
              const ct = res.headers.get('content-type') || '';
              if (res.ok && ct.includes('application/json')) {
                const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
                if (data?.ok) return true;
              }
              return false;
            })
            .catch(() => false)
            .then((hasServer) => {
              window.clearTimeout(probeTimeout);
              if (!alive) return;
              if (hasServer) {
                attempt += 1;
                const delay = Math.min(2500, 350 * Math.pow(1.6, attempt));
                window.clearTimeout(reconnectTimer);
                reconnectTimer = window.setTimeout(connect, delay);
              } else {
                startHybridFallback();
              }
            });
          return;
        }
        attempt += 1;
        const delay = Math.min(2500, 350 * Math.pow(1.6, attempt));
        window.clearTimeout(reconnectTimer);
        reconnectTimer = window.setTimeout(connect, delay);
      };
    };

    const handleOnline = () => {
      if (hybridRef.current) return;
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        window.clearTimeout(reconnectTimer);
        connect();
      }
    };

    connect();
    window.addEventListener('online', handleOnline);
    return () => {
      alive = false;
      window.removeEventListener('online', handleOnline);
      window.clearTimeout(reconnectTimer);
      window.clearInterval(pingTimer);
      wsRef.current?.close();
      hybridRef.current?.dispose();
      hybridRef.current = null;
    };
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    if (hybridRef.current) {
      hybridRef.current.send(msg);
      return;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const handleExitMatch = useCallback(() => {
    inMatchRef.current = false;
    setInitialSnapshot(null);
    setCurrentLobby(null);
    send({ type: 'leave_room' });
    send({ type: 'list_rooms' });
  }, [send]);

  if (initialSnapshot) {
    return (
      <GameView
        initialSnapshot={initialSnapshot}
        subscribeSnapshot={subscribeSnapshot}
        selfId={selfId}
        connected={connected}
        pingMs={pingMs}
        send={send}
        onExitMatch={handleExitMatch}
      />
    );
  }

  return (
    <LobbyScreen
      connected={connected}
      pingMs={pingMs}
      selfId={selfId}
      rooms={rooms}
      currentLobby={currentLobby}
      errorMsg={errorMsg}
      onRefreshRooms={() => send({ type: 'list_rooms' })}
      onQuickBotStart={(
        playerName,
        mode,
        championId: ChampionId,
        superId: SuperId,
        teamPreference: TeamPreference,
        allyBotDifficulty: BotDifficultySetting,
        enemyBotDifficulty: BotDifficultySetting,
      ) => {
        playerNameRef.current = playerName;
        send({
          type: 'create_room',
          playerName,
          roomName: `${playerName} Bot Arenası`,
          mode,
          fillWithBots: true,
          quickBotStart: true,
          championId,
          superId,
          teamPreference,
          allyBotDifficulty,
          enemyBotDifficulty,
        });
      }}
      onQuickMultiplayerMatch={(playerName, championId: ChampionId, superId: SuperId) => {
        playerNameRef.current = playerName;
        send({
          type: 'quick_match',
          playerName,
          championId,
          superId,
        });
      }}
      onCreateMultiplayerRoom={(
        playerName,
        roomName,
        mode,
        fillWithBots,
        championId: ChampionId,
        superId: SuperId,
        botDifficulty: BotDifficultySetting,
      ) => {
        playerNameRef.current = playerName;
        send({
          type: 'create_room',
          playerName,
          roomName,
          mode,
          fillWithBots,
          quickBotStart: false,
          championId,
          superId,
          botDifficulty,
        });
      }}
      onJoinRoom={(roomId, playerName, championId: ChampionId, superId: SuperId) => {
        playerNameRef.current = playerName;
        send({ type: 'join_room', roomId, playerName, championId, superId });
      }}
      onLeaveRoom={() => {
        send({ type: 'leave_room' });
        setCurrentLobby(null);
        send({ type: 'list_rooms' });
      }}
      onSelectChampion={(championId: ChampionId) => send({ type: 'select_champion', championId })}
      onSelectSuper={(superId: SuperId) => send({ type: 'select_super', superId })}
      onSwitchTeam={(team: Team) => send({ type: 'switch_team', team })}
      onSetBotDifficulty={(scope: 'all' | Team, difficulty: BotDifficultySetting) =>
        send({ type: 'set_bot_difficulty', scope, difficulty })
      }
      onSetBotSlot={(
        team: Team,
        slotIndex: number,
        opts: { difficulty?: BotDifficultySetting; championId?: ChampionId | 'random' },
      ) =>
        send({
          type: 'set_bot_slot',
          team,
          slotIndex,
          difficulty: opts.difficulty,
          championId: opts.championId,
        })
      }
      onToggleReady={() => send({ type: 'toggle_ready' })}
      onStartMatch={() => send({ type: 'start_match' })}
      onSendLobbyChat={(text: string) => send({ type: 'lobby_chat', text })}
    />
  );
}

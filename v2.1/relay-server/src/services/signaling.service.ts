import { WebSocket, RawData } from 'ws';
import { authService, TokenPayload } from './auth.service';
import { sessionService } from './session.service';
import { sfuService } from './sfu.service';

export interface ClientInfo {
  ws: WebSocket;
  userId: string;
  nickname: string;
  role: 'user' | 'agent';
  roomId?: string; // sessionId when in a room
  joinedAt: number;
}

interface SignalingMessage {
  type: string;
  payload: any;
  sessionId?: string;
  timestamp?: number;
}

type MessageHandler = (client: ClientInfo, msg: SignalingMessage) => void | Promise<void>;

export class SignalingService {
  private clients = new Map<WebSocket, ClientInfo>();
  private rooms = new Map<string, Set<WebSocket>>(); // sessionId -> set of clients
  private handlers = new Map<string, MessageHandler>();
  private heartbeatInterval: NodeJS.Timeout | null = null;
  private lastPong = new Map<WebSocket, number>();

  constructor() {
    this.registerBuiltinHandlers();
    this.startHeartbeat();
  }

  private registerBuiltinHandlers() {
    this.on('auth', (client, msg) => {
      // Auth is handled during connection setup, but allow re-auth
      try {
        const payload = authService.verifyToken(msg.payload.token);
        client.userId = payload.userId;
        client.nickname = payload.nickname;
        client.role = payload.role;
        this.send(client, { type: 'auth-ok', payload: { userId: client.userId, nickname: client.nickname } });
      } catch {
        this.send(client, { type: 'auth-error', payload: { error: 'Invalid token' } });
      }
    });

    this.on('session-join', async (client, msg) => {
      const { inviteCode } = msg.payload || {};
      if (!inviteCode) {
        this.send(client, { type: 'error', payload: { error: 'inviteCode required' } });
        return;
      }
      const session = await sessionService.getByInviteCode(inviteCode);
      if (!session) {
        this.send(client, { type: 'error', payload: { error: 'Session not found' } });
        return;
      }
      if (session.status !== 'live') {
        this.send(client, { type: 'error', payload: { error: 'Session is not live' } });
        return;
      }
      // Enforce max_viewers
      const room = this.rooms.get(session.id);
      const currentViewers = room ? room.size : 0;
      if (currentViewers >= session.max_viewers) {
        this.send(client, { type: 'error', payload: { error: 'Session is full' } });
        return;
      }
      this.joinRoom(client, session.id);
      this.send(client, { type: 'session-joined', payload: { sessionId: session.id, title: session.title } });
      // Notify others in room
      this.broadcast(session.id, {
        type: 'viewer-joined',
        payload: { viewerId: client.userId, nickname: client.nickname },
      }, client);
    });

    this.on('session-leave', (client, msg) => {
      const sessionId = msg.sessionId || client.roomId;
      if (sessionId) {
        this.leaveRoom(client);
        this.broadcast(sessionId, {
          type: 'viewer-left',
          payload: { viewerId: client.userId, nickname: client.nickname },
        });
      }
    });

    // Relay input from viewer to agent
    this.on('input', (client, msg) => {
      if (!client.roomId) return;
      if (client.role !== 'user') return; // only viewers send input
      this.broadcastToRole(client.roomId, 'agent', {
        type: 'input',
        payload: msg.payload,
        sessionId: client.roomId,
        timestamp: Date.now(),
      });
    });

    this.on('input-batch', (client, msg) => {
      if (!client.roomId) return;
      if (client.role !== 'user') return;
      this.broadcastToRole(client.roomId, 'agent', {
        type: 'input-batch',
        payload: msg.payload,
        sessionId: client.roomId,
        timestamp: Date.now(),
      });
    });

    // WebRTC signaling relay
    this.on('rtc-offer', (client, msg) => this.handleRtcSignal(client, msg));
    this.on('rtc-answer', (client, msg) => this.handleRtcSignal(client, msg));
    this.on('ice-candidate', (client, msg) => this.handleRtcSignal(client, msg));

    // Agent-specific
    this.on('session-create', async (client, msg) => {
      if (client.role !== 'agent') return;
      const { title, maxViewers } = msg.payload || {};
      const session = await sessionService.create(client.userId, title, maxViewers || 10);
      this.send(client, { type: 'session-created', payload: { sessionId: session.id, inviteCode: session.invite_code } });
    });

    this.on('session-start', async (client, msg) => {
      if (client.role !== 'agent') return;
      const sessionId = msg.sessionId || msg.payload?.sessionId;
      if (!sessionId) return;
      const session = await sessionService.updateStatus(sessionId, client.userId, 'live');
      this.joinRoom(client, sessionId);
      this.send(client, { type: 'session-started', payload: { sessionId: session.id, inviteCode: session.invite_code } });
    });

    this.on('session-end', async (client, msg) => {
      if (client.role !== 'agent') return;
      const sessionId = msg.sessionId || msg.payload?.sessionId;
      if (!sessionId) return;
      await sessionService.updateStatus(sessionId, client.userId, 'ended');
      this.send(client, { type: 'session-ended', payload: { sessionId } });
      // Notify viewers
      this.broadcast(sessionId, { type: 'session-ended', payload: { sessionId } });
      // Cleanup SFU resources for this session
      sfuService.closeSession(sessionId);
      // Disconnect all from room
      this.clearRoom(sessionId);
    });
  }

  private handleRtcSignal(client: ClientInfo, msg: SignalingMessage) {
    const sessionId = msg.sessionId || client.roomId;
    if (!sessionId) return;

    if (client.role === 'agent') {
      // Agent's SDP goes to all viewers
      this.broadcastToRole(sessionId, 'user', msg);
    } else {
      // Viewer's SDP goes to agent
      this.broadcastToRole(sessionId, 'agent', { ...msg, payload: { ...msg.payload, viewerId: client.userId } });
    }
  }

  on(type: string, handler: MessageHandler) {
    this.handlers.set(type, handler);
  }

  handleConnection(ws: WebSocket) {
    let clientInfo: ClientInfo | null = null;
    let authTimeout = setTimeout(() => {
      if (!clientInfo) {
        ws.close(4001, 'Authentication timeout');
      }
    }, 10000);

    ws.on('message', async (data: RawData) => {
      try {
        const msg: SignalingMessage = JSON.parse(data.toString());
        msg.timestamp = msg.timestamp || Date.now();

        // First message MUST be auth
        if (!clientInfo) {
          if (msg.type !== 'auth') {
            ws.close(4002, 'First message must be auth');
            return;
          }
          try {
            const payload = authService.verifyToken(msg.payload.token);
            clientInfo = {
              ws,
              userId: payload.userId,
              nickname: payload.nickname,
              role: payload.role,
              joinedAt: Date.now(),
            };
            this.clients.set(ws, clientInfo);
            clearTimeout(authTimeout);
            this.send(clientInfo, { type: 'auth-ok', payload: { userId: clientInfo.userId, nickname: clientInfo.nickname } });
            console.log(`[WS] ${payload.role} ${payload.nickname} (${payload.userId}) connected`);
            return;
          } catch {
            ws.close(4003, 'Invalid token');
            return;
          }
        }

        // Route to handler
        const handler = this.handlers.get(msg.type);
        if (handler) {
          await handler(clientInfo, msg);
        } else {
          this.send(clientInfo, { type: 'error', payload: { error: `Unknown message type: ${msg.type}` } });
        }
      } catch (err) {
        console.error('[WS] Parse error:', err);
      }
    });

    ws.on('close', () => {
      if (clientInfo) {
        // Leave room if in one
        if (clientInfo.roomId) {
          this.broadcast(clientInfo.roomId, {
            type: 'viewer-left',
            payload: { viewerId: clientInfo.userId, nickname: clientInfo.nickname },
          });
          this.leaveRoom(clientInfo);
        }
        this.clients.delete(ws);
        console.log(`[WS] ${clientInfo.role} ${clientInfo.nickname} disconnected`);
      }
      clearTimeout(authTimeout);
    });

    ws.on('error', (err) => {
      console.error('[WS] Error:', err);
    });

    ws.on('pong', () => {
      this.lastPong.set(ws, Date.now());
    });
  }

  private joinRoom(client: ClientInfo, sessionId: string) {
    client.roomId = sessionId;
    if (!this.rooms.has(sessionId)) {
      this.rooms.set(sessionId, new Set());
    }
    this.rooms.get(sessionId)!.add(client.ws);
  }

  private leaveRoom(client: ClientInfo) {
    if (client.roomId && this.rooms.has(client.roomId)) {
      this.rooms.get(client.roomId)!.delete(client.ws);
      if (this.rooms.get(client.roomId)!.size === 0) {
        this.rooms.delete(client.roomId);
      }
    }
    client.roomId = undefined;
  }

  private clearRoom(sessionId: string) {
    const clients = this.rooms.get(sessionId);
    if (clients) {
      for (const ws of clients) {
        const client = this.clients.get(ws);
        if (client) {
          client.roomId = undefined;
        }
        this.clients.delete(ws);
        ws.close(4000, 'Session ended');
      }
      this.rooms.delete(sessionId);
    }
  }

  private broadcast(sessionId: string, msg: object, exclude?: ClientInfo) {
    const room = this.rooms.get(sessionId);
    if (!room) return;
    const data = JSON.stringify(msg);
    for (const ws of room) {
      if (exclude && ws === exclude.ws) continue;
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    }
  }

  private broadcastToRole(sessionId: string, role: 'user' | 'agent', msg: object) {
    const room = this.rooms.get(sessionId);
    if (!room) return;
    const data = JSON.stringify(msg);
    for (const ws of room) {
      const client = this.clients.get(ws);
      if (client && client.role === role && ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    }
  }

  send(client: ClientInfo, msg: object) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(JSON.stringify(msg));
    }
  }

  private startHeartbeat() {
    this.heartbeatInterval = setInterval(() => {
      const now = Date.now();
      for (const [ws, client] of this.clients) {
        if (ws.readyState !== WebSocket.OPEN) {
          this.clients.delete(ws);
          this.lastPong.delete(ws);
          continue;
        }
        const lastPong = this.lastPong.get(ws) || now;
        if (now - lastPong > 90000) {
          // Client hasn't responded to pings for 90s, disconnect
          console.log(`[WS] ${client.nickname} timed out (no pong)`);
          this.clients.delete(ws);
          this.lastPong.delete(ws);
          ws.terminate();
        } else {
          ws.ping();
        }
      }
    }, 30000);
  }

  shutdown() {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
    }
    for (const [ws] of this.clients) {
      ws.close(4001, 'Server shutting down');
    }
    this.clients.clear();
    this.rooms.clear();
    this.lastPong.clear();
  }
}

export const signalingService = new SignalingService();

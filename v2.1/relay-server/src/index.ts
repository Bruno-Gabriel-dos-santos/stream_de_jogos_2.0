import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import http from 'http';
import path from 'path';
import { WebSocketServer } from 'ws';
import { config } from './config';
import { pool } from './db/pool';
import authRoutes from './routes/auth.routes';
import sessionRoutes from './routes/session.routes';
import { signalingService } from './services/signaling.service';
import { sfuService } from './services/sfu.service';

async function main() {
  // Test DB connection
  try {
    const client = await pool.connect();
    console.log('[DB] PostgreSQL connected');
    client.release();
  } catch (err) {
    console.error('[DB] Failed to connect to PostgreSQL:', err);
    process.exit(1);
  }

  // Initialize mediasoup
  try {
    await sfuService.initialize();
    console.log('[SFU] mediasoup initialized');
    if (!config.mediasoup.announcedIp || config.mediasoup.announcedIp === '127.0.0.1') {
      console.warn('[SFU] WARNING: MEDIASOUP_ANNOUNCED_IP is not set or is loopback. Remote clients will not be able to connect via WebRTC.');
      console.warn('[SFU] Set MEDIASOUP_ANNOUNCED_IP to your server\'s public IP address.');
    }
  } catch (err) {
    console.error('[SFU] Failed to initialize mediasoup:', err);
    process.exit(1);
  }

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Rate limiting
  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, please try again later' },
  });
  const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many registration attempts, please try again later' },
  });

  // API routes (rate limiters applied within route definitions)
  app.use('/api', authRoutes(registerLimiter, authLimiter));
  app.use('/api/sessions', sessionRoutes);

  // SFU RTP capabilities (needed by clients)
  app.get('/api/sfu/capabilities', (_req, res) => {
    try {
      res.json({ rtpCapabilities: sfuService.getRouterRtpCapabilities() });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Health check
  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ status: 'ok', uptime: process.uptime() });
    } catch {
      res.status(503).json({ status: 'degraded' });
    }
  });

  // Serve static SPA
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
  });

  const server = http.createServer(app);

  // WebSocket server setup
  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws) => {
    signalingService.handleConnection(ws);
  });

  // Graceful shutdown
  const shutdown = async () => {
    console.log('\nShutting down...');
    signalingService.shutdown();
    await sfuService.shutdown();
    await pool.end();
    server.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  server.listen(config.port, () => {
    console.log(`[Relay] Server listening on port ${config.port}`);
    console.log(`[Relay] WebSocket path: /ws`);
    console.log(`[Relay] API: http://localhost:${config.port}/api`);
  });
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});

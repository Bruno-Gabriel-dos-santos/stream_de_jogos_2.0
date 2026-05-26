# Game Streaming v2.1

Browser-based game streaming with WebRTC, RLE video compression, and Opus audio.

## Architecture

```
[PC do Jogo - Server Agent]          [Viewer - Browser / App Nativo]
         |                                      |
         |  WebRTC DataChannel (video RLE)      |  WebRTC DataChannel (video RLE)
         |  WebRTC Audio Track (Opus)           |  WebRTC Audio Track (Opus)
         |  WebSocket (signaling+input)         |  WebSocket (signaling+input)
         |                                      |
         +----------> [Relay Server] <----------+
                     (Node.js + mediasoup)
                          |
                     [PostgreSQL]
```

## Quick Start

### 1. Start PostgreSQL + Relay Server

```bash
cp .env.example .env
# Edit .env with secure passwords
docker-compose up -d
```

### 2. Run Database Migrations

```bash
cd relay-server
npm install
npm run migrate
```

### 3. Register Users

The relay serves a web UI at `http://localhost:3000`.

- Open the browser, register an account
- Register a 2nd account for the agent (or use the same one)

### 4. Start the Server Agent

```bash
cd server-agent
cargo run -- agent.toml
```

`agent.toml`:
```toml
relay_url = "http://localhost:3000"
agent_token = "<JWT from /api/login>"

[capture]
fps = 30
display_index = 0

[audio]
enabled = true

[compression]
enabled = true
threads = 3
```

### 5. View the Stream

Open `http://localhost:3000` in a browser, login, and enter the invite code from the agent's session.

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/register` | Register user |
| POST | `/api/login` | Login, returns JWT |
| POST | `/api/refresh` | Refresh JWT |
| GET | `/api/me` | Current user info |
| GET | `/api/sessions` | List own sessions |
| POST | `/api/sessions` | Create session |
| GET | `/api/sessions/live` | List live sessions |
| GET | `/api/sessions/invite/:code` | Lookup by invite code |
| PATCH | `/api/sessions/:id/status` | Update session status |
| DELETE | `/api/sessions/:id` | Delete session |
| GET | `/api/sfu/capabilities` | mediasoup RTP capabilities |
| GET | `/api/health` | Health check |

## WebSocket Protocol

Connect to `ws://host:3000/ws`. First message must be:

```json
{ "type": "auth", "payload": { "token": "<JWT>" } }
```

See `v2.1/relay-server/src/services/signaling.service.ts` for all message types.

## License

MIT

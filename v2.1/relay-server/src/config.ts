import dotenv from 'dotenv';
dotenv.config();

export const config = {
  port: parseInt(process.env.RELAY_PORT || '3000', 10),

  postgres: {
    host: process.env.POSTGRES_HOST || 'localhost',
    port: parseInt(process.env.POSTGRES_PORT || '5432', 10),
    database: process.env.POSTGRES_DB || 'game_streaming',
    user: process.env.POSTGRES_USER || 'streaming',
    password: process.env.POSTGRES_PASSWORD || 'change_me_in_production',
  },

  jwt: {
    secret: process.env.JWT_SECRET || 'change_me_in_production_jwt_secret_key_min_32_chars',
    expiresIn: process.env.JWT_EXPIRES_IN || '24h',
  },

  mediasoup: {
    listenIp: process.env.MEDIASOUP_LISTEN_IP || '0.0.0.0',
    announcedIp: process.env.MEDIASOUP_ANNOUNCED_IP || '',
    rtcMinPort: parseInt(process.env.MEDIASOUP_MIN_PORT || '40000', 10),
    rtcMaxPort: parseInt(process.env.MEDIASOUP_MAX_PORT || '49999', 10),
    initialAvailableOutgoingBitrate: parseInt(process.env.MEDIASOUP_BITRATE || '1000000', 10),
  },

  turn: {
    enabled: process.env.TURN_ENABLED === 'true',
    url: process.env.TURN_URL || '',
    username: process.env.TURN_USERNAME || '',
    password: process.env.TURN_PASSWORD || '',
  },
};

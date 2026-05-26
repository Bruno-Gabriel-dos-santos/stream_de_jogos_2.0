-- 002_sessions.sql
CREATE TABLE IF NOT EXISTS streaming_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES users(id),
    title VARCHAR(255),
    status VARCHAR(20) DEFAULT 'idle',
    max_viewers INTEGER DEFAULT 10,
    invite_code VARCHAR(32) UNIQUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    started_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sessions_owner ON streaming_sessions(owner_id);
CREATE INDEX IF NOT EXISTS idx_sessions_invite ON streaming_sessions(invite_code);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON streaming_sessions(status);

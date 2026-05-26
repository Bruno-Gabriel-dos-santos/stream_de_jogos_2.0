-- 003_invites.sql
CREATE TABLE IF NOT EXISTS session_invites (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES streaming_sessions(id) ON DELETE CASCADE,
    invited_by UUID NOT NULL REFERENCES users(id),
    email VARCHAR(255),
    token VARCHAR(128) UNIQUE NOT NULL,
    used_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invites_session ON session_invites(session_id);
CREATE INDEX IF NOT EXISTS idx_invites_token ON session_invites(token);

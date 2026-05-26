import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';
import { query } from '../db/pool';

export interface StreamingSession {
  id: string;
  owner_id: string;
  title: string | null;
  status: 'idle' | 'live' | 'ended';
  max_viewers: number;
  invite_code: string | null;
  created_at: Date;
  started_at: Date | null;
  ended_at: Date | null;
}

export class SessionService {
  private generateInviteCode(): string {
    return crypto.randomBytes(12).toString('base64url').slice(0, 16);
  }

  async create(ownerId: string, title?: string, maxViewers: number = 10): Promise<StreamingSession> {
    const inviteCode = this.generateInviteCode();
    const { rows } = await query(
      `INSERT INTO streaming_sessions (owner_id, title, max_viewers, invite_code)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [ownerId, title || null, maxViewers, inviteCode]
    );
    return rows[0];
  }

  async getById(sessionId: string): Promise<StreamingSession | null> {
    const { rows } = await query(
      'SELECT * FROM streaming_sessions WHERE id = $1',
      [sessionId]
    );
    return rows.length > 0 ? rows[0] : null;
  }

  async getByInviteCode(inviteCode: string): Promise<StreamingSession | null> {
    const { rows } = await query(
      'SELECT * FROM streaming_sessions WHERE invite_code = $1',
      [inviteCode]
    );
    return rows.length > 0 ? rows[0] : null;
  }

  async listByOwner(ownerId: string): Promise<StreamingSession[]> {
    const { rows } = await query(
      'SELECT * FROM streaming_sessions WHERE owner_id = $1 ORDER BY created_at DESC',
      [ownerId]
    );
    return rows;
  }

  async listLive(): Promise<StreamingSession[]> {
    const { rows } = await query(
      "SELECT * FROM streaming_sessions WHERE status = 'live' ORDER BY started_at DESC"
    );
    return rows;
  }

  async updateStatus(sessionId: string, ownerId: string, status: 'idle' | 'live' | 'ended'): Promise<StreamingSession> {
    let query: string;
    const params: any[] = [sessionId, ownerId];

    if (status === 'live') {
      query = `UPDATE streaming_sessions
               SET status = 'live', started_at = NOW(), ended_at = NULL
               WHERE id = $1 AND owner_id = $2
               RETURNING *`;
    } else if (status === 'ended') {
      query = `UPDATE streaming_sessions
               SET status = 'ended', ended_at = NOW()
               WHERE id = $1 AND owner_id = $2
               RETURNING *`;
    } else {
      query = `UPDATE streaming_sessions
               SET status = 'idle', started_at = NULL, ended_at = NULL
               WHERE id = $1 AND owner_id = $2
               RETURNING *`;
    }

    const { rows } = await query;
    if (rows.length === 0) {
      throw new Error('Session not found or not authorized');
    }
    return rows[0];
  }

  async delete(sessionId: string, ownerId: string): Promise<void> {
    const result = await query(
      'DELETE FROM streaming_sessions WHERE id = $1 AND owner_id = $2',
      [sessionId, ownerId]
    );
    if (result.rowCount === 0) {
      throw new Error('Session not found or not authorized');
    }
  }

  async regenerateInviteCode(sessionId: string, ownerId: string): Promise<string> {
    const newCode = this.generateInviteCode();
    const { rows } = await query(
      'UPDATE streaming_sessions SET invite_code = $1 WHERE id = $2 AND owner_id = $3 RETURNING invite_code',
      [newCode, sessionId, ownerId]
    );
    if (rows.length === 0) {
      throw new Error('Session not found or not authorized');
    }
    return newCode;
  }
}

export const sessionService = new SessionService();

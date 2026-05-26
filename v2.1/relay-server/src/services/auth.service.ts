import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { query } from '../db/pool';
import { config } from '../config';

export interface User {
  id: string;
  email: string;
  nickname: string;
  created_at: Date;
  last_login: Date | null;
}

export interface TokenPayload {
  userId: string;
  nickname: string;
  role: 'user' | 'agent';
}

export class AuthService {
  async register(email: string, nickname: string, password: string): Promise<{ user: User; token: string }> {
    const existing = await query(
      'SELECT id FROM users WHERE email = $1 OR nickname = $2',
      [email, nickname]
    );
    if (existing.rows.length > 0) {
      throw new Error('Email or nickname already in use');
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const { rows } = await query(
      'INSERT INTO users (email, nickname, password_hash) VALUES ($1, $2, $3) RETURNING id, email, nickname, created_at, last_login, is_agent',
      [email, nickname, passwordHash]
    );

    const user = rows[0];
    const token = this.generateToken(user.id, user.nickname, 'user');
    return { user, token };
  }

  async login(emailOrNick: string, password: string, role: 'user' | 'agent' = 'user'): Promise<{ user: User; token: string }> {
    const { rows } = await query(
      'SELECT id, email, nickname, password_hash, is_agent, created_at, last_login FROM users WHERE email = $1 OR nickname = $1',
      [emailOrNick]
    );
    if (rows.length === 0) {
      throw new Error('Invalid credentials');
    }

    const user = rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      throw new Error('Invalid credentials');
    }

    // Only users with is_agent=true can login as agent
    if (role === 'agent' && !user.is_agent) {
      throw new Error('Not authorized as agent');
    }

    // Update last login
    await query('UPDATE users SET last_login = NOW() WHERE id = $1', [user.id]);

    const token = this.generateToken(user.id, user.nickname, role);
    return {
      user: { id: user.id, email: user.email, nickname: user.nickname, created_at: user.created_at, last_login: user.last_login },
      token,
    };
  }

  async loginAsAgent(emailOrNick: string, password: string): Promise<{ user: User; token: string }> {
    return this.login(emailOrNick, password, 'agent');
  }

  generateToken(userId: string, nickname: string, role: 'user' | 'agent'): string {
    const payload: TokenPayload = { userId, nickname, role };
    return jwt.sign(payload, config.jwt.secret, { expiresIn: config.jwt.expiresIn } as jwt.SignOptions);
  }

  verifyToken(token: string): TokenPayload {
    return jwt.verify(token, config.jwt.secret) as TokenPayload;
  }

  async getUserById(userId: string): Promise<User | null> {
    const { rows } = await query(
      'SELECT id, email, nickname, created_at, last_login FROM users WHERE id = $1',
      [userId]
    );
    return rows.length > 0 ? rows[0] : null;
  }
}

export const authService = new AuthService();

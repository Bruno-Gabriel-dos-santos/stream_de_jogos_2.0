import { Router, Request, Response } from 'express';
import { authService } from '../services/auth.service';
import { authMiddleware } from '../middleware/auth.middleware';
import type { RateLimitRequestHandler } from 'express-rate-limit';

export default function authRoutes(registerLimiter: RateLimitRequestHandler, authLimiter: RateLimitRequestHandler): Router {
  const router = Router();

  // POST /api/register
  router.post('/register', registerLimiter, async (req: Request, res: Response) => {
    try {
      const { email, nickname, password } = req.body;
      if (!email || !nickname || !password) {
        return res.status(400).json({ error: 'email, nickname, and password are required' });
      }
      if (!email.includes('@')) {
        return res.status(400).json({ error: 'Invalid email format' });
      }
      if (!isPasswordStrong(password)) {
        return res.status(400).json({ error: 'Password must be at least 8 characters with uppercase, lowercase, number, and symbol' });
      }
      const result = await authService.register(email, nickname, password);
      res.status(201).json(result);
    } catch (err: any) {
      const status = err.message === 'Email or nickname already in use' ? 409 : 500;
      const message = status === 409 ? err.message : 'Internal server error';
      if (status === 500) console.error('Register error:', err);
      res.status(status).json({ error: message });
    }
  });

  // POST /api/login
  router.post('/login', authLimiter, async (req: Request, res: Response) => {
    try {
      const { emailOrNick, password } = req.body;
      if (!emailOrNick || !password) {
        return res.status(400).json({ error: 'emailOrNick and password are required' });
      }
      const result = await authService.login(emailOrNick, password, 'user');
      res.json(result);
    } catch (err: any) {
      res.status(401).json({ error: err.message });
    }
  });

  // POST /api/login-agent — login with agent privileges (requires is_agent=true)
  router.post('/login-agent', authLimiter, async (req: Request, res: Response) => {
    try {
      const { emailOrNick, password } = req.body;
      if (!emailOrNick || !password) {
        return res.status(400).json({ error: 'emailOrNick and password are required' });
      }
      const result = await authService.loginAsAgent(emailOrNick, password);
      res.json(result);
    } catch (err: any) {
      res.status(401).json({ error: err.message });
    }
  });

  // POST /api/refresh — get a new token (requires valid token)
  router.post('/refresh', authMiddleware, async (req: Request, res: Response) => {
    try {
      const user = await authService.getUserById(req.user!.userId);
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }
      const token = authService.generateToken(user.id, user.nickname, req.user!.role);
      res.json({ token });
    } catch (err: any) {
      console.error('Refresh error:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  // GET /api/me — current user info
  router.get('/me', authMiddleware, async (req: Request, res: Response) => {
    try {
      const user = await authService.getUserById(req.user!.userId);
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }
      res.json({ user });
    } catch (err: any) {
      console.error('Me error:', err);
      res.status(500).json({ error: 'Internal server error' });
    }
  });

  return router;
}

function isPasswordStrong(password: string): boolean {
  if (password.length < 8) return false;
  if (!/[A-Z]/.test(password)) return false;
  if (!/[a-z]/.test(password)) return false;
  if (!/[0-9]/.test(password)) return false;
  if (!/[^A-Za-z0-9]/.test(password)) return false;
  const commonPasswords = [
    'password', 'password123', '12345678', 'qwerty123', 'admin123',
    'letmein123', 'welcome1', 'monkey123', 'abc123456', 'changeme1',
  ];
  if (commonPasswords.includes(password.toLowerCase())) return false;
  return true;
}

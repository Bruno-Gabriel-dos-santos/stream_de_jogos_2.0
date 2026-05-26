import { Request, Response, NextFunction } from 'express';
import { authService, TokenPayload } from '../services/auth.service';

declare global {
  namespace Express {
    interface Request {
      user?: TokenPayload;
    }
  }
}

export function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid authorization header' });
  }

  const token = authHeader.slice(7);
  try {
    const payload = authService.verifyToken(token);
    req.user = payload;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function agentOnlyMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.user || req.user.role !== 'agent') {
    return res.status(403).json({ error: 'Agent role required' });
  }
  next();
}

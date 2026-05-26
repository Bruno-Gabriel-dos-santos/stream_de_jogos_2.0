import { Router, Request, Response } from 'express';
import { sessionService } from '../services/session.service';
import { authMiddleware, agentOnlyMiddleware } from '../middleware/auth.middleware';

const router = Router();
router.use(authMiddleware);

// GET /api/sessions — list my sessions
router.get('/', async (req: Request, res: Response) => {
  try {
    const sessions = await sessionService.listByOwner(req.user!.userId);
    res.json({ sessions });
  } catch (err: any) {
    console.error('List sessions error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/sessions/live — list all live sessions
router.get('/live', async (_req: Request, res: Response) => {
  try {
    const sessions = await sessionService.listLive();
    res.json({ sessions });
  } catch (err: any) {
    console.error('List live sessions error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/sessions — create (agent only)
router.post('/', agentOnlyMiddleware, async (req: Request, res: Response) => {
  try {
    let { title, maxViewers } = req.body;
    if (title && title.length > 200) {
      return res.status(400).json({ error: 'Title must be 200 characters or less' });
    }
    if (title) {
      title = title.replace(/<[^>]*>/g, ''); // strip HTML tags
    }
    if (maxViewers && (!Number.isInteger(maxViewers) || maxViewers < 1 || maxViewers > 100)) {
      return res.status(400).json({ error: 'maxViewers must be between 1 and 100' });
    }
    const session = await sessionService.create(req.user!.userId, title, maxViewers || 10);
    res.status(201).json({ session });
  } catch (err: any) {
    console.error('Create session error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/sessions/:id
router.get('/:id', async (req: Request, res: Response) => {
  try {
    const session = await sessionService.getById(req.params.id);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }
    if (session.owner_id !== req.user!.userId) {
      return res.status(403).json({ error: 'Not authorized' });
    }
    res.json({ session });
  } catch (err: any) {
    console.error('Get session error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/sessions/invite/:code — lookup by invite code
router.get('/invite/:code', async (req: Request, res: Response) => {
  try {
    const session = await sessionService.getByInviteCode(req.params.code);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }
    res.json({ session: { id: session.id, title: session.title, status: session.status } });
  } catch (err: any) {
    console.error('Invite lookup error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/sessions/:id/status (agent only)
router.patch('/:id/status', agentOnlyMiddleware, async (req: Request, res: Response) => {
  try {
    const { status } = req.body;
    if (!['idle', 'live', 'ended'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    const session = await sessionService.updateStatus(req.params.id, req.user!.userId, status);
    res.json({ session });
  } catch (err: any) {
    const status = err.message === 'Session not found or not authorized' ? 404 : 500;
    const message = status === 404 ? err.message : 'Internal server error';
    if (status === 500) console.error('Update status error:', err);
    res.status(status).json({ error: message });
  }
});

// DELETE /api/sessions/:id (agent only)
router.delete('/:id', agentOnlyMiddleware, async (req: Request, res: Response) => {
  try {
    await sessionService.delete(req.params.id, req.user!.userId);
    res.json({ success: true });
  } catch (err: any) {
    const status = err.message === 'Session not found or not authorized' ? 404 : 500;
    const message = status === 404 ? err.message : 'Internal server error';
    if (status === 500) console.error('Delete session error:', err);
    res.status(status).json({ error: message });
  }
});

// POST /api/sessions/:id/regenerate-invite (agent only)
router.post('/:id/regenerate-invite', agentOnlyMiddleware, async (req: Request, res: Response) => {
  try {
    const inviteCode = await sessionService.regenerateInviteCode(req.params.id, req.user!.userId);
    res.json({ inviteCode });
  } catch (err: any) {
    const status = err.message === 'Session not found or not authorized' ? 404 : 500;
    const message = status === 404 ? err.message : 'Internal server error';
    if (status === 500) console.error('Regenerate invite error:', err);
    res.status(status).json({ error: message });
  }
});

export default router;

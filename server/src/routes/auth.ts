import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db/connection.js';
import { authenticate, signAuthToken, toAuthUser, type AuthedRequest } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { logAudit } from '../services/auditService.js';
import type { UserRecord } from '../types/index.js';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post('/login', authRateLimiter, (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password are required' });
    return;
  }

  const db = getDb();
  const userRow = db
    .prepare('SELECT * FROM users WHERE email = ? AND active = 1')
    .get(parsed.data.email.trim().toLowerCase()) as UserRecord | undefined;

  if (!userRow || !bcrypt.compareSync(parsed.data.password, userRow.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  const user = toAuthUser(userRow);
  const token = signAuthToken(user);

  logAudit(db, {
    actorId: user.id,
    actorRole: user.role,
    action: 'USER_LOGIN',
    entityType: 'user',
    entityId: user.id,
    after: { email: user.email, role: user.role },
    ipAddress: req.ip,
    userAgent: req.get('user-agent') || undefined,
  });

  res.json({ token, user });
});

router.get('/me', authenticate, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

router.post('/refresh', authenticate, (req: AuthedRequest, res) => {
  const token = signAuthToken(req.user!);
  res.json({ token, user: req.user });
});

router.get('/demo-accounts', (_req, res) => {
  const db = getDb();
  const accounts = db
    .prepare(
      `SELECT id, email, name, role, state, city FROM users
       WHERE id IN ('exec-1','l1-west-north','l1-south','l2-mh-pune','l2-ka-blr','agent-pune-1','agent-blr-1','agent-mumbai-1')
       ORDER BY CASE role
         WHEN 'EXECUTIVE' THEN 1
         WHEN 'L1_MANAGER' THEN 2
         WHEN 'L2_MANAGER' THEN 3
         ELSE 4 END`
    )
    .all();
  res.json({ accounts });
});

export default router;

import type Database from 'better-sqlite3';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { getDb } from '../db/connection.js';
import { logAudit } from '../services/auditService.js';
import type { AuthUser, UserRecord, UserRole } from '../types/index.js';

export interface AuthedRequest extends Request {
  user?: AuthUser;
  rawBody?: string;
}

export function toAuthUser(row: UserRecord): AuthUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    managerId: row.manager_id,
    state: row.state,
    city: row.city,
    pincodes: JSON.parse(row.pincodes_json || '[]'),
    regionStates: JSON.parse(row.region_states_json || '[]'),
    capacity: row.capacity,
  };
}

export function signAuthToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
    },
    config.jwtSecret,
    { expiresIn: '24h' }
  );
}

export function authenticate(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  const queryToken = typeof req.query.token === 'string' ? req.query.token : null;
  const rawToken =
    header && header.startsWith('Bearer ') ? header.slice(7).trim() : queryToken;

  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const payload = jwt.verify(rawToken, config.jwtSecret) as { sub: string };
    const db = getDb();
    const userRow = db
      .prepare('SELECT * FROM users WHERE id = ? AND active = 1')
      .get(payload.sub) as UserRecord | undefined;

    if (!userRow) {
      res.status(401).json({ error: 'Invalid or inactive user session' });
      return;
    }

    req.user = toAuthUser(userRow);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Access denied for role ${req.user.role}. Required: ${allowedRoles.join(', ')}`,
      });
      return;
    }
    next();
  };
}

/**
 * Generates server-side SQL WHERE clause + params enforcing least-privilege data scope.
 */
export function buildCaseScopeSql(
  user: AuthUser,
  tableAlias = 'c'
): { sql: string; params: unknown[] } {
  const prefix = tableAlias ? `${tableAlias}.` : '';
  if (user.role === 'EXECUTIVE') {
    return { sql: '1=1', params: [] };
  }
  if (user.role === 'L1_MANAGER') {
    const states = user.regionStates.length > 0 ? user.regionStates : user.state ? [user.state] : [];
    if (states.length === 0) return { sql: '1=0', params: [] };
    const placeholders = states.map(() => '?').join(',');
    return { sql: `${prefix}state IN (${placeholders})`, params: states };
  }
  if (user.role === 'L2_MANAGER') {
    return {
      sql: `${prefix}assigned_agent_id IN (SELECT id FROM users WHERE manager_id = ?)`,
      params: [user.id],
    };
  }
  // AGENT
  return {
    sql: `${prefix}assigned_agent_id = ?`,
    params: [user.id],
  };
}

export function isCaseInScope(
  db: Database.Database,
  user: AuthUser,
  caseId: string
): boolean {
  const scope = buildCaseScopeSql(user, 'c');
  const row = db
    .prepare(`SELECT c.id FROM cases c WHERE c.id = ? AND (${scope.sql})`)
    .get(caseId, ...scope.params);
  return Boolean(row);
}

export function assertCaseInScope(
  db: Database.Database,
  req: AuthedRequest,
  res: Response,
  caseId: string
): boolean {
  const user = req.user!;
  const exists = db.prepare('SELECT id FROM cases WHERE id = ?').get(caseId);
  if (!exists) {
    res.status(404).json({ error: 'Case not found' });
    return false;
  }
  if (!isCaseInScope(db, user, caseId)) {
    logAudit(db, {
      actorId: user.id,
      actorRole: user.role,
      action: 'UNAUTHORIZED_CASE_ACCESS',
      entityType: 'case',
      entityId: caseId,
      after: { blockedRole: user.role, endpoint: req.originalUrl },
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || undefined,
    });
    res.status(403).json({
      error: 'Forbidden: case is outside your assigned scope',
    });
    return false;
  }
  return true;
}

import { getDb } from '../db/connection.js';
/**
 * Enforces idempotency via the `X-Idempotency-Key` header.
 * Safe for offline PWA queued actions replaying over flaky networks.
 */
export function withIdempotency(req, res, next) {
    const key = req.get('X-Idempotency-Key')?.trim();
    if (!key) {
        next();
        return;
    }
    const db = getDb();
    const existing = db
        .prepare('SELECT status_code, response_json FROM idempotency_keys WHERE key = ?')
        .get(key);
    if (existing) {
        const parsed = JSON.parse(existing.response_json);
        res.status(existing.status_code).json({
            ...parsed,
            deduplicated: true,
            idempotencyKey: key,
        });
        return;
    }
    const origJson = res.json.bind(res);
    res.json = ((body) => {
        if (res.statusCode < 500) {
            try {
                db.prepare(`INSERT OR IGNORE INTO idempotency_keys (key, actor_id, endpoint, status_code, response_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`).run(key, req.user?.id || 'anonymous', req.originalUrl, res.statusCode, JSON.stringify(body), new Date().toISOString());
            }
            catch {
                // ignore race
            }
        }
        return origJson(body);
    });
    next();
}

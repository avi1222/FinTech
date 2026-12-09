import cors from 'cors';
import express from 'express';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from './config.js';
import { getDb } from './db/connection.js';
import { runMigrations } from './db/migrations.js';
import { seedDatabase } from './db/seed.js';
import { runDemoSelfCheck } from './services/selfCheckService.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import allocationRoutes from './routes/allocation.js';
import auditRoutes from './routes/audit.js';
import authRoutes from './routes/auth.js';
import casesRoutes from './routes/cases.js';
import complianceRoutes from './routes/compliance.js';
import dashboardRoutes from './routes/dashboard.js';
import demoRoutes from './routes/demo.js';
import intakeRoutes from './routes/intake.js';
import leaderboardRoutes from './routes/leaderboard.js';
import modelRoutes from './routes/model.js';
import notesRoutes from './routes/notes.js';
import nudgesRoutes from './routes/nudges.js';
import paymentsRoutes from './routes/payments.js';
import portalRoutes from './routes/portal.js';
import promisesRoutes from './routes/promises.js';
import publicRoutes from './routes/public.js';
import scaleRoutes from './routes/scale.js';
import sentimentRoutes from './routes/sentiment.js';
import settingsRoutes from './routes/settings.js';
import syncRoutes from './routes/sync.js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export function createApp() {
    const db = getDb();
    runMigrations(db);
    seedDatabase(db);
    const app = express();
    app.set('trust proxy', 1);
    app.use(helmet({
        referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: ["'self'", "'unsafe-inline'"],
                styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
                styleSrcElem: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
                imgSrc: [
                    "'self'",
                    'data:',
                    'blob:',
                    'https://*.basemaps.cartocdn.com',
                    'https://*.tile.openstreetmap.org',
                    'https://server.arcgisonline.com',
                ],
                connectSrc: [
                    "'self'",
                    'https://*.basemaps.cartocdn.com',
                    'https://*.tile.openstreetmap.org',
                    'https://server.arcgisonline.com',
                ],
                fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
                objectSrc: ["'none'"],
                upgradeInsecureRequests: null,
            },
        },
    }));
    const allowedOrigins = new Set([
        config.clientOrigin,
        config.publicBaseUrl,
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        'http://localhost:4000',
        'http://127.0.0.1:4000',
    ].filter(Boolean));
    app.use(cors({
        origin: (origin, callback) => {
            if (!origin || allowedOrigins.has(origin) || origin.endsWith('.onrender.com')) {
                callback(null, true);
            }
            else {
                callback(null, false);
            }
        },
        credentials: true,
    }));
    // Capture rawBody for strict HMAC webhook signature verification
    app.use(express.json({
        limit: '5mb',
        verify: (req, _res, buf) => {
            req.rawBody = buf.toString('utf8');
        },
    }));
    app.use('/api', apiRateLimiter);
    const healthHandler = (_req, res) => {
        try {
            const counts = db
                .prepare(`SELECT
            (SELECT COUNT(*) FROM cases) as totalCases,
            (SELECT COUNT(*) FROM audit_logs) as auditEntries,
            (SELECT COUNT(*) FROM users WHERE role = 'AGENT' AND active = 1) as activeAgents`)
                .get();
            res.json({
                status: 'ok',
                dbOk: true,
                version: '1.0.0',
                uptimeSec: Math.round(process.uptime()),
                service: 'RecoverIQ API',
                tagline: 'One case. One trail. Full visibility.',
                ...counts,
            });
        }
        catch {
            res.status(503).json({ status: 'degraded', dbOk: false });
        }
    };
    app.get('/api/health', healthHandler);
    app.get('/health', healthHandler);
    app.use('/api/public', publicRoutes);
    app.use('/api/portal', portalRoutes);
    app.use('/api/scale', scaleRoutes);
    app.use('/api/auth', authRoutes);
    app.use('/api/cases', casesRoutes);
    app.use('/api/intake', intakeRoutes);
    app.use('/api/settings', settingsRoutes);
    app.use('/api/allocation', allocationRoutes);
    app.use('/api/sync', syncRoutes);
    app.use('/api', paymentsRoutes);
    app.use('/api', promisesRoutes);
    app.use('/api/demo', demoRoutes);
    app.use('/api/nudges', nudgesRoutes);
    app.use('/api/compliance', complianceRoutes);
    app.use('/api/audit', auditRoutes);
    app.use('/api', notesRoutes);
    app.use('/api/sentiment', sentimentRoutes);
    app.use('/api', dashboardRoutes);
    app.use('/api/leaderboard', leaderboardRoutes);
    app.use('/api/model', modelRoutes);
    // Serve built client in production mode if available
    const clientDist = path.resolve(__dirname, '../../client/dist');
    if (fs.existsSync(clientDist)) {
        app.use(express.static(clientDist));
        app.get(/^(?!\/api).*/, (_req, res) => {
            res.sendFile(path.join(clientDist, 'index.html'));
        });
    }
    // Global error handler — never leak stack traces to clients
    app.use((err, _req, res, _next) => {
        console.error('[RecoverIQ Error]', err.message);
        res.status(err.status || 500).json({
            error: err.status && err.status < 500 ? err.message : 'Internal server error',
        });
    });
    return app;
}
const isMain = process.argv[1] && process.argv[1].endsWith('index.ts') ||
    (process.argv[1] && process.argv[1].endsWith('index.js'));
if (isMain) {
    const app = createApp();
    app.listen(config.port, () => {
        console.log(`[RecoverIQ] API server listening on port ${config.port}`);
        if (config.nodeEnv !== 'production') {
            const report = runDemoSelfCheck(getDb());
            console.log(`[RecoverIQ Self-Check] ${report.passedCount}/${report.totalCount} checks passed in ${report.totalDurationMs} ms`);
        }
        if (config.keepAliveUrl) {
            setInterval(() => {
                fetch(config.keepAliveUrl).catch(() => undefined);
            }, 10 * 60_000);
        }
    });
}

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
import promisesRoutes from './routes/promises.js';
import sentimentRoutes from './routes/sentiment.js';
import settingsRoutes from './routes/settings.js';
import syncRoutes from './routes/sync.js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export function createApp() {
    const db = getDb();
    runMigrations(db);
    seedDatabase(db);
    const app = express();
    app.use(helmet({
        contentSecurityPolicy: false,
    }));
    app.use(cors({
        origin: [config.clientOrigin, 'http://localhost:5173', 'http://localhost:4173'],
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
    app.get('/api/health', (_req, res) => {
        const counts = db.prepare('SELECT COUNT(*) as totalCases FROM cases').get();
        res.json({
            status: 'ok',
            service: 'RecoverIQ API',
            tagline: 'One case. One trail. Full visibility.',
            totalCases: counts.totalCases,
        });
    });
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
    return app;
}
const isMain = process.argv[1] && process.argv[1].endsWith('index.ts') ||
    (process.argv[1] && process.argv[1].endsWith('index.js'));
if (isMain) {
    const app = createApp();
    app.listen(config.port, () => {
        console.log(`[RecoverIQ] API server listening on http://localhost:${config.port}`);
    });
}

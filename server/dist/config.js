import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
export const config = {
    port: Number(process.env.PORT || 4000),
    nodeEnv: process.env.NODE_ENV || 'development',
    dbPath: process.env.DB_PATH
        ? path.resolve(process.env.DB_PATH)
        : path.resolve(__dirname, '../data/recoveriq.db'),
    jwtSecret: process.env.JWT_SECRET || 'recoveriq-dev-jwt-secret-change-in-production-32chars',
    encryptionKeyHex: process.env.ENCRYPTION_KEY ||
        '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    gatewayWebhookSecret: process.env.GATEWAY_WEBHOOK_SECRET || 'recoveriq-razorpay-mock-webhook-secret',
    paymentLinkSecret: process.env.PAYMENT_LINK_SECRET || 'recoveriq-payment-link-hmac-secret',
    clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
    publicBaseUrl: (process.env.PUBLIC_BASE_URL || process.env.PUBLIC_URL || '').replace(/\/$/, ''),
    keepAliveUrl: process.env.KEEP_ALIVE_URL || '',
    llmApiUrl: process.env.LLM_API_URL || '',
    llmApiKey: process.env.LLM_API_KEY || '',
    llmModel: process.env.LLM_MODEL || '',
};

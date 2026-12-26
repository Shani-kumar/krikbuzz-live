import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  jwtSecret: process.env.JWT_SECRET || 'krikbuzz-live-dev-secret-change-me',
  adminEmail: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
  adminPassword: process.env.ADMIN_PASSWORD || 'admin1234',
  databaseUrl: process.env.DATABASE_URL || '',
  usePgMem: process.env.USE_PG_MEM === 'true' || !process.env.DATABASE_URL || process.env.NODE_ENV === 'test',
  redisUrl: process.env.REDIS_URL || '',
  groqApiKey: process.env.GROQ_API_KEY || '',
  corsOrigin: process.env.CORS_ORIGIN || '',
  simulatorIntervalMs: Math.min(3000, Math.max(500, Number(process.env.SIMULATOR_INTERVAL_MS || 2500))),
};

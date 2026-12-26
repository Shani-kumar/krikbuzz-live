import http from 'http';
import { createApp } from './app.js';
import { config } from './config.js';
import { migrateAndSeed } from './db/migrate.js';
import { wsHub } from './services/wsHub.js';
import { simulator } from './services/simulator.js';

async function start() {
  await migrateAndSeed();
  await wsHub.initRedis();

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attachToServer(server);

  server.listen(config.port, () => {
    console.log(`Krikbuzz Live server running on http://localhost:${config.port}`);
    console.log(
      config.groqApiKey
        ? '[AI] Groq (llama-3.1-8b-instant) enabled'
        : '[AI] GROQ_API_KEY not set — using deterministic grounded fallback'
    );
    // Always-live demo match simulator (>= 1 ball every 3s, looping forever)
    simulator.startLoop('demo', config.simulatorIntervalMs);
  });

  const shutdown = async () => {
    simulator.stopAll();
    await wsHub.close();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('unhandledRejection', (err) => {
    console.error('[Process] Unhandled rejection:', err);
  });
  process.on('uncaughtException', (err) => {
    console.error('[Process] Uncaught exception:', err);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

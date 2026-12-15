import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createApp } from './app.js';
import { waitForDatabase, pool } from './config/db.js';
import { env, validateMailConfig, validateRequiredStartupEnv } from './config/env.js';
import { getMigrationStatus } from './services/migrationStatus.js';
import { mailService } from './services/mailService.js';

export const app = createApp();
export const httpServer = createServer(app);

let isBootstrapped = false;

export async function bootstrap(): Promise<void> {
  if (isBootstrapped || httpServer.listening) {
    return;
  }
  isBootstrapped = true;

  const enforceStrict = env.NODE_ENV !== 'test' || process.env.STRICT_STARTUP_CHECKS === 'true';

  if (enforceStrict) {
    const envCheck = validateRequiredStartupEnv(process.env, env.NODE_ENV);
    if (!envCheck.valid) {
      const parts: string[] = [];
      if (envCheck.missing.length > 0) {
        console.error(`[STARTUP CHECK FAILED] Missing environment variables: ${envCheck.missing.join(', ')}`);
        parts.push(`missing: ${envCheck.missing.join(', ')}`);
      }
      if (envCheck.invalid.length > 0) {
        console.error(`[STARTUP CHECK FAILED] Invalid/default environment variables: ${envCheck.invalid.join(', ')}`);
        parts.push(`invalid/default: ${envCheck.invalid.join(', ')}`);
      }
      isBootstrapped = false;
      throw new Error(
        `[FATAL] Startup configuration check failed (${parts.join('; ')}). Check your .env file before starting the API.`
      );
    }
  }

  // Validate mail environment settings on startup
  validateMailConfig(env);
  await mailService.verifyOnStartup();

  // Wait for database with exponential backoff up to 60s
  const health = await waitForDatabase({ maxWaitMs: env.NODE_ENV === 'test' ? 15000 : 60000, initialDelayMs: 500 });
  if (!health.connected) {
    const msg = `MySQL unreachable at ${env.DB_HOST}:${env.DB_PORT} (${env.DB_NAME}). Start the MySQL service (services.msc > MySQL84) or check .env`;
    console.error(`[STARTUP CHECK FAILED] ${msg}`);
    if (enforceStrict) {
      isBootstrapped = false;
      throw new Error(`[FATAL] ${msg}`);
    }
  } else {
    console.log(
      `\x1b[32m[ProctorIQ Database Ready]\x1b[0m Connected to MySQL at ${env.DB_HOST}:${env.DB_PORT}/${env.DB_NAME} (MySQL v${health.version}, Triggers: ${health.triggersCount}, Procedures: ${health.proceduresCount})`
    );

    if (enforceStrict) {
      const migStatus = await getMigrationStatus();
      if (migStatus.status === 'pending') {
        console.error(`[STARTUP CHECK FAILED] Pending migrations: ${migStatus.pendingMigrations.join(', ')}`);
        isBootstrapped = false;
        throw new Error(
          `[FATAL] Pending database migrations (${migStatus.pendingMigrations.join(', ')}). Run "npm run db:migrate" before starting the API.`
        );
      }
    }
  }

  return new Promise<void>((resolve, reject) => {
    httpServer.listen(env.PORT, '0.0.0.0', () => {
      console.log(`[ProctorIQ] API server listening on http://0.0.0.0:${env.PORT}`);
      console.log(`[ProctorIQ] Swagger docs available at http://localhost:${env.PORT}/api/docs`);
      resolve();
    });
    httpServer.once('error', (err) => {
      isBootstrapped = false;
      reject(err);
    });
  });
}

function shutdown(signal: string): void {
  console.log(`[ProctorIQ] Received ${signal}. Closing server gracefully...`);
  httpServer.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// Only auto-start if invoked directly as the process entrypoint (not when imported)
const isEntryFile =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();

if (isEntryFile) {
  bootstrap().catch((err) => {
    console.error('[ProctorIQ] Fatal startup error:', err);
    process.exit(1);
  });
}

import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RowDataPacket } from 'mysql2/promise';
import { queryRows } from '../config/db.js';
import { env } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface MigrationStatusResult {
  status: 'up_to_date' | 'pending' | 'unknown';
  appliedCount: number;
  totalCount: number;
  pendingMigrations: string[];
  error?: string;
}

function resolveMigrationsDir(): string | null {
  const candidates = [
    path.resolve(process.cwd(), env.DB_MIGRATIONS_DIR),
    path.resolve(process.cwd(), '..', env.DB_MIGRATIONS_DIR),
    path.resolve(__dirname, '../../../db/migrations'),
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  return null;
}

export async function getMigrationStatus(): Promise<MigrationStatusResult> {
  const migrationsDir = resolveMigrationsDir();
  if (!migrationsDir) {
    return {
      status: 'unknown',
      appliedCount: 0,
      totalCount: 0,
      pendingMigrations: [],
      error: 'Migrations directory not found',
    };
  }

  const allFiles = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  try {
    const rows = await queryRows<Array<RowDataPacket & { version: string }>>(
      'SELECT version FROM schema_migrations'
    );
    const appliedSet = new Set(rows.map((r) => r.version));
    const pendingMigrations = allFiles.filter((f) => !appliedSet.has(f));

    return {
      status: pendingMigrations.length === 0 ? 'up_to_date' : 'pending',
      appliedCount: allFiles.length - pendingMigrations.length,
      totalCount: allFiles.length,
      pendingMigrations,
    };
  } catch (err: unknown) {
    const e = err as { code?: string; message?: string };
    if (e?.code === 'ER_NO_SUCH_TABLE') {
      return {
        status: 'pending',
        appliedCount: 0,
        totalCount: allFiles.length,
        pendingMigrations: allFiles,
        error: 'schema_migrations table does not exist',
      };
    }
    return {
      status: 'unknown',
      appliedCount: 0,
      totalCount: allFiles.length,
      pendingMigrations: [],
      error: e?.message ?? 'Failed to inspect schema_migrations',
    };
  }
}

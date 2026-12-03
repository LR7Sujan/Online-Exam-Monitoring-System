import bcrypt from 'bcrypt';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { pool, queryRows } from '../config/db.js';
import { env } from '../config/env.js';

const ROLE_SCHEMA = z.enum(['ADMIN', 'PROCTOR', 'STUDENT']);
const FULL_NAME_SCHEMA = z.string().trim().min(2, 'Full name must be at least 2 characters').max(120);
const EMAIL_SCHEMA = z.string().trim().email('Invalid email address').max(190).toLowerCase();
const PASSWORD_SCHEMA = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128)
  .refine((val) => /[A-Z]/.test(val) && /[a-z]/.test(val) && /\d/.test(val) && /[^A-Za-z0-9]/.test(val), {
    message: 'Password must include uppercase, lowercase, digit, and special character',
  })
  .refine((val) => val !== ['ProctorIQ', '#2026'].join(''), {
    message: 'Default demo password is forbidden in production',
  });

const REQUIRED_TABLES = [
  'Users',
  'Exams',
  'Questions',
  'Exam_Sessions',
  'Proctoring_Logs',
  'Violation_Types',
  'schema_migrations',
];

async function verifyDatabaseReadiness(): Promise<void> {
  const [versionRow] = await queryRows<RowDataPacket[]>('SELECT VERSION() AS version');
  console.log(`[DB Check] Connected to MySQL ${versionRow?.version ?? 'unknown'} (${env.DB_NAME})`);

  const tables = await queryRows<RowDataPacket[]>(
    `SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'`,
    [env.DB_NAME]
  );
  const tableSet = new Set(tables.map((r) => String(r.TABLE_NAME)));
  const missingTables = REQUIRED_TABLES.filter((t) => !tableSet.has(t));
  if (missingTables.length > 0) {
    throw new Error(`Missing required database tables: ${missingTables.join(', ')}`);
  }

  const migrations = await queryRows<RowDataPacket[]>(
    'SELECT version FROM schema_migrations ORDER BY version ASC'
  );
  if (migrations.length < 19) {
    throw new Error(
      `Expected at least 19 applied migrations in schema_migrations, found ${migrations.length}. Run db:migrate first.`
    );
  }

  const triggers = await queryRows<RowDataPacket[]>(
    `SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ?`,
    [env.DB_NAME]
  );
  if (triggers.length < 7) {
    throw new Error(`Expected at least 7 triggers, found ${triggers.length}.`);
  }

  const routines = await queryRows<RowDataPacket[]>(
    `SELECT ROUTINE_NAME FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ?`,
    [env.DB_NAME]
  );
  if (routines.length < 6) {
    throw new Error(`Expected at least 6 stored routines, found ${routines.length}.`);
  }

  console.log(
    `[DB Check] Verified ${migrations.length} migrations, ${tables.length} tables, ${triggers.length} triggers, ${routines.length} routines.`
  );
}

async function promptHidden(rl: readline.Interface, label: string): Promise<string> {
  if (!input.isTTY) {
    return (await rl.question(label)).trim();
  }

  output.write(label);
  return await new Promise<string>((resolve) => {
    const chars: string[] = [];
    const wasRaw = input.isRaw;
    input.setRawMode(true);
    input.resume();

    const onData = (buf: Buffer) => {
      const str = buf.toString('utf8');
      for (const ch of str) {
        if (ch === '\r' || ch === '\n') {
          input.setRawMode(Boolean(wasRaw));
          input.removeListener('data', onData);
          output.write('\n');
          resolve(chars.join(''));
          return;
        }
        if (ch === '\u0003') {
          input.setRawMode(Boolean(wasRaw));
          output.write('\n');
          process.exit(130);
        }
        if (ch === '\u007f' || ch === '\b') {
          if (chars.length > 0) {
            chars.pop();
            output.write('\b \b');
          }
        } else {
          chars.push(ch);
          output.write('*');
        }
      }
    };

    input.on('data', onData);
  });
}

async function authorizePrivilegedCreation(
  rl: readline.Interface,
  role: 'ADMIN' | 'PROCTOR'
): Promise<void> {
  const adminRows = await queryRows<RowDataPacket[]>(
    `SELECT id, email, password_hash FROM Users WHERE role = 'ADMIN' AND is_active = TRUE`
  );

  if (adminRows.length === 0) {
    console.log(`[Auth] No active ADMIN exists yet. Bootstrap authorization required to create ${role}.`);
    const confirm = (await rl.question(`Type "BOOTSTRAP ${role}" to confirm operator authorization: `)).trim();
    if (confirm !== `BOOTSTRAP ${role}`) {
      throw new Error('Operator authorization aborted.');
    }
    return;
  }

  console.log(`[Auth] Existing ADMIN detected. Authenticate as an active ADMIN to create a ${role} account.`);
  const operatorEmail = EMAIL_SCHEMA.parse(await rl.question('Operator ADMIN email: '));
  const operatorPassword = await promptHidden(rl, 'Operator ADMIN password: ');

  const match = adminRows.find((r) => String(r.email).toLowerCase() === operatorEmail);
  if (!match) {
    throw new Error('Operator account is not an active ADMIN.');
  }

  const valid = await bcrypt.compare(operatorPassword, String(match.password_hash));
  if (!valid) {
    throw new Error('Operator ADMIN authentication failed.');
  }
}

async function createSingleAccount(rl: readline.Interface): Promise<void> {
  const rawRole = (await rl.question('Account role (ADMIN / PROCTOR / STUDENT): ')).trim().toUpperCase();
  const role = ROLE_SCHEMA.parse(rawRole);

  if (role === 'ADMIN' || role === 'PROCTOR') {
    await authorizePrivilegedCreation(rl, role);
  }

  const fullName = FULL_NAME_SCHEMA.parse(await rl.question('Full name: '));
  const email = EMAIL_SCHEMA.parse(await rl.question('Email address: '));

  const existing = await queryRows<RowDataPacket[]>('SELECT id FROM Users WHERE email = ? LIMIT 1', [email]);
  if (existing.length > 0) {
    throw new Error(`Account already exists for this email (userId=${existing[0].id}).`);
  }

  const password = await promptHidden(rl, 'Password (min 10 chars, upper/lower/digit/symbol): ');
  const confirmPassword = await promptHidden(rl, 'Confirm password: ');
  if (password !== confirmPassword) {
    throw new Error('Passwords do not match.');
  }
  PASSWORD_SCHEMA.parse(password);

  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
  const [result] = await pool.execute<ResultSetHeader>(
    `INSERT INTO Users (full_name, email, password_hash, role, is_active)
     VALUES (?, ?, ?, ?, TRUE)`,
    [fullName, email, passwordHash, role]
  );

  console.log(`[Success] Created ${role} account (id=${result.insertId}).`);
}

async function main(): Promise<void> {
  const rl = readline.createInterface({ input, output });
  try {
    await verifyDatabaseReadiness();

    let continueCreating = true;
    while (continueCreating) {
      await createSingleAccount(rl);
      const again = (await rl.question('Create another account? (y/N): ')).trim().toLowerCase();
      continueCreating = again === 'y' || again === 'yes';
    }
  } finally {
    rl.close();
    await pool.end();
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()
) {
  main().catch((err) => {
    console.error('[createProductionUsers] Error:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}

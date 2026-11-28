import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, '.local-pg', 'data');

function loadEnv() {
  const envPath = path.join(rootDir, '.env');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    let val = trimmed.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnv();

const dbUrl = new URL(
  process.env.DATABASE_URL ||
    'postgresql://postgres:cybernaut_local_dev@localhost:5433/cybernaut_minutos?schema=public',
);

const port = Number(dbUrl.port || 5433);
const user = decodeURIComponent(dbUrl.username || 'postgres');
const password = decodeURIComponent(dbUrl.password || 'cybernaut_local_dev');
const dbName = dbUrl.pathname.replace(/^\//, '') || 'cybernaut_minutos';

fs.mkdirSync(path.dirname(dataDir), { recursive: true });

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user,
  password,
  port,
  persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

async function main() {
  const alreadyInitialized = fs.existsSync(path.join(dataDir, 'PG_VERSION'));
  if (!alreadyInitialized) {
    console.log(`[local-postgres] Initializing PostgreSQL cluster at ${dataDir}...`);
    await pg.initialise();
  }

  console.log(`[local-postgres] Starting PostgreSQL on port ${port}...`);
  await pg.start();

  try {
    await pg.createDatabase(dbName);
    console.log(`[local-postgres] Created database "${dbName}".`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('already exists')) {
      console.log(`[local-postgres] Database "${dbName}" already exists.`);
    } else {
      throw err;
    }
  }

  console.log(`[local-postgres] PostgreSQL ready at postgresql://${user}:***@localhost:${port}/${dbName}`);

  const shutdown = async () => {
    console.log('[local-postgres] Stopping PostgreSQL...');
    await pg.stop();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[local-postgres] Failed:', err);
  process.exit(1);
});

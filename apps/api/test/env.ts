import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const rootEnv = new URL('../../../.env', import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

// Tests empty their database, so they only ever use one whose name ends in _test.
const testUrl = (name: 'DATABASE_URL' | 'MIGRATE_DATABASE_URL') => {
  const url = new URL(process.env[`TEST_${name}`] ?? process.env[name] ?? '');
  if (!url.pathname.endsWith('_test')) url.pathname += '_test';
  return url.toString();
};
process.env.DATABASE_URL = testUrl('DATABASE_URL');
process.env.MIGRATE_DATABASE_URL = testUrl('MIGRATE_DATABASE_URL');
process.env.DATA_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.WEB_ORIGIN = 'http://localhost:3000';
process.env.STORAGE_DIR = join(tmpdir(), 'family-registry-test-files');

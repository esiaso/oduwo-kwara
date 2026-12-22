import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in the .env file (see .env.example)`);
  return value;
}

export function loadEnv() {
  const dataKey = Buffer.from(required('DATA_KEY'), 'base64');
  if (dataKey.length !== 32) {
    throw new Error('DATA_KEY must be 32 random bytes in base64. Create one with: openssl rand -base64 32');
  }
  const webOrigin = new URL(required('WEB_ORIGIN')).origin;
  return {
    databaseUrl: required('DATABASE_URL'),
    dataKey,
    webOrigin,
    secureCookies: webOrigin.startsWith('https://'),
    port: Number(process.env.API_PORT ?? 4000),
    host: process.env.API_HOST ?? '127.0.0.1',
    // Always the same folder, wherever the API is started from. The backup script looks there too.
    storageDir: resolve(PROJECT_ROOT, process.env.STORAGE_DIR ?? 'data/files'),
  };
}

export type Env = ReturnType<typeof loadEnv>;
export const ENV = Symbol('ENV');

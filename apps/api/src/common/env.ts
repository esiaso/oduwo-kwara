import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in the .env file (see .env.example)`);
  return value;
}

function both<T>(a: string | undefined, b: string | undefined, make: (a: string, b: string) => T): T | null {
  return a && b ? make(a, b) : null;
}

/** All four or nothing: without the last two, the system never learns that a message was not delivered. */
function whatsAppEnv() {
  const { WHATSAPP_PHONE_ID: phoneId, WHATSAPP_TOKEN: token, WHATSAPP_APP_SECRET: appSecret, WHATSAPP_VERIFY_TOKEN: verifyToken } = process.env;
  if (!phoneId || !token || !appSecret || !verifyToken) return null;
  return { phoneId, token, appSecret, verifyToken, url: process.env.WHATSAPP_URL || 'https://graph.facebook.com/v24.0' };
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
    // Without these, messages are only written down in the outbox.
    email: both(process.env.SMTP_URL, process.env.MAIL_FROM, (smtpUrl, from) => ({ smtpUrl, from })),
    sms: both(process.env.SMS_USERNAME, process.env.SMS_API_KEY, (username, apiKey) => ({
      username,
      apiKey,
      senderId: process.env.SMS_SENDER_ID || null,
      url: process.env.SMS_URL || 'https://api.africastalking.com/version1/messaging',
    })),
    whatsApp: whatsAppEnv(),
    // Always the same folder, wherever the API is started from. The backup script looks there too.
    storageDir: resolve(PROJECT_ROOT, process.env.STORAGE_DIR ?? 'data/files'),
  };
}

export type Env = ReturnType<typeof loadEnv>;
export const ENV = Symbol('ENV');

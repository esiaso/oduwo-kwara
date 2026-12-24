import { loadEnv } from '../common/env.js';
import { TEMPLATE_LANGUAGE, WHATSAPP_TEMPLATES } from '../messages/whatsapp-templates.js';

// Asks WhatsApp to approve the texts of the reminders. Safe to run again.
const [accountId] = process.argv.slice(2);
const { whatsApp, webOrigin } = loadEnv();
if (!accountId || !/^\d+$/.test(accountId) || !whatsApp) {
  console.error('Fill in the WHATSAPP_ settings in .env, then give the WhatsApp Business Account ID, which is a number.');
  process.exit(1);
}
if (!webOrigin.startsWith('https://')) {
  console.error('WEB_ORIGIN must be the public https:// address first, because every message has a button that opens it.');
  process.exit(1);
}

for (const [name, { text, example }] of Object.entries(WHATSAPP_TEMPLATES)) {
  const response = await fetch(`${whatsApp.url}/${accountId}/message_templates`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${whatsApp.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      language: TEMPLATE_LANGUAGE,
      category: 'UTILITY',
      components: [
        { type: 'BODY', text, example: { body_text: [example] } },
        {
          type: 'BUTTONS',
          buttons: [{ type: 'URL', text: 'Stop these messages', url: `${webOrigin}/stop/{{1}}`, example: [`${webOrigin}/stop/example`] }],
        },
      ],
    }),
  });
  const reply = (await response.json().catch(() => ({}))) as {
    status?: string;
    error?: { message?: string; error_user_msg?: string };
  };
  if (!response.ok) process.exitCode = 1;
  console.log(`${name}: ${response.ok ? reply.status : (reply.error?.error_user_msg ?? reply.error?.message ?? response.status)}`);
}

import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { type AddressInfo, createServer as createSocketServer, type Server as SocketServer } from 'node:net';
import type { MessageChoices, MessagePage } from '@family/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addDays, formatDate, today } from '../src/common/dates.js';
import { MessagesService } from '../src/messages/messages.service.js';
import { asOwner, type Client, register, TestApp } from './helpers.js';

let t: TestApp;
let clerk: Client;
let admin: Client;
let treasurer: Client;
let member: Client;
const id: Record<string, string> = {};
const day = (offset: number) => formatDate(addDays(today(), offset));
const thisYear = today().getUTCFullYear();

const run = (now?: Date) => t.app.get(MessagesService).run(now);
const outbox = async (query = ''): Promise<MessagePage> => (await admin.get(`/api/messages?page=1${query}`).expect(200)).body;
const names = (page: MessagePage) => page.items.map((item) => item.person.fullName).sort();
const setting = (key: string, value: unknown) => admin.put(`/api/settings/${key}`).send({ value }).expect(200);
// The API itself may not delete messages.
const clearOutbox = () => asOwner('DELETE FROM notifications');
const contact = (personId: string, phone: string | null, email: string | null = null) =>
  t.prisma.person.update({ where: { id: personId }, data: { phone, email } });

async function start() {
  t = await TestApp.start();
  await t.addUser('clerk@test.example', ['CLERK']);
  await t.addUser('admin@test.example', ['ADMIN']);
  await t.addUser('treasurer@test.example', ['TREASURER']);
  clerk = await t.signIn('clerk@test.example');
  admin = await t.signIn('admin@test.example');
  treasurer = await t.signIn('treasurer@test.example');
  const birthday = day(0).slice(5) === '02-29' ? '02-28' : day(0).slice(5);
  id.father = await register(clerk, 'Father Person', { born: `1970-${birthday}`, founder: true, member: true });
  id.mother = await register(clerk, 'Mother Person', { gender: 'FEMALE', born: '1975-02-03', spouse: id.father });
  id.child = await register(clerk, 'Child Person', { born: `2016-${birthday}`, parents: [id.father, id.mother], member: true, consentBy: id.father });
  id.aunt = await register(clerk, 'Aunt Person', { gender: 'FEMALE', born: '1995-02-03', parents: [id.father], member: true });
  await contact(id.father, '+999700000001', 'father@test.example');
  await contact(id.mother, '+999700000002');
  await contact(id.child, '+999700000003');
  await contact(id.aunt, null, 'aunt@test.example');
  await t.addUser('member@test.example', ['MEMBER'], id.father);
  member = await t.signIn('member@test.example');
}

describe('reminders before any service is connected', () => {
  beforeAll(start);
  afterAll(() => t.stop());

  it('wish adult members a happy birthday, once', async () => {
    await setting('messages.schoolUpdate', 'OFF');
    await run();
    const page = await outbox();
    expect(page).toMatchObject({ total: 1, isConnected: { WHATSAPP: false, SMS: false, EMAIL: false } });
    expect(page.items[0]).toMatchObject({ kind: 'BIRTHDAY', status: 'TEST', channel: 'SMS', sentTo: '+999700000001', person: { fullName: 'Father Person' } });
    await Promise.all([run(), run()]);
    expect((await outbox()).total).toBe(1);
  });

  it('ask a parent for a child’s school record, never the child', async () => {
    await setting('messages.schoolUpdate', 'ON');
    await run();
    const page = await outbox('&kind=SCHOOL_UPDATE');
    expect(names(page)).not.toContain('Child Person');
    expect(names(page)).toContain('Father Person');
    expect(page.items.find((item) => item.person.id === id.father)!.text).toContain(`which school and class Child is in for ${thisYear}`);
    await run(new Date(Date.now() + 5 * 86_400_000));
    expect((await outbox('&kind=SCHOOL_UPDATE')).total).toBe(page.total);
  });

  it('remind members of what they owe', async () => {
    await setting('contributions.yearlyAmount', 100_000);
    await setting('contributions.educationAmount', 50_000);
    await treasurer.post('/api/contributions/years').send({ year: thisYear }).expect(201);
    await t.prisma.charge.updateMany({ data: { dueOn: addDays(today(), 3) } });
    await run();
    const soon = await outbox('&kind=CONTRIBUTION');
    expect(names(soon)).toEqual(['Aunt Person', 'Father Person']);
    expect(soon.items[0]!.text).toContain('KES 1,500');
    expect(soon.items.find((item) => item.person.id === id.aunt)!.channel).toBe('EMAIL');
    expect(soon.items.find((item) => item.person.id === id.father)!.channel).toBe('WHATSAPP');
  });

  it('follow meetings: before them, when they move, and when they are cancelled', async () => {
    const body = { kind: 'MEETING', title: 'Family meeting', date: day(1), time: '10:00', place: 'Home' };
    const { id: event } = (await clerk.post('/api/events').send(body).expect(201)).body;
    await clerk.post('/api/events').send({ ...body, title: 'Much later', date: day(20) }).expect(201);
    await run();
    expect(names(await outbox('&kind=MEETING'))).toEqual(['Aunt Person', 'Father Person']);
    expect((await outbox('&kind=MEETING')).items[0]!.text).toContain('at 10:00, Home');
    await clerk.put(`/api/events/${event}`).send({ ...body, time: '14:00' }).expect(200);
    await run();
    expect((await outbox('&kind=MEETING')).total).toBe(4);
    await clerk.post(`/api/events/${event}/cancel`).send({ reason: 'Rain' }).expect(204);
    const page = await outbox('&kind=MEETING');
    expect(page.total).toBe(6);
    expect(page.items[0]!.text).toContain('has been cancelled');
  });

  it('stop when someone opts out, from their account or from the link in a message', async () => {
    const link = (await outbox()).items.find((item) => item.person.id === id.father && item.channel !== 'WHATSAPP')!.text.match(/\/stop\/(\S+)/)![1];
    await member.put('/api/messages/choices').send({ off: [{ kind: 'BIRTHDAY', channel: 'SMS' }] }).expect(204);
    const shown: MessageChoices = (await member.get(`/api/messages/choices/link/${link}`).set('Cookie', '').expect(200)).body;
    expect(shown).toEqual({ name: 'Father', phone: '••• 001', email: 'f•••@test.example', off: [{ kind: 'BIRTHDAY', channel: 'SMS' }] });
    await clearOutbox();
    await run();
    // An email address is still allowed, so that is used instead.
    expect((await outbox('&kind=BIRTHDAY')).items).toMatchObject([{ channel: 'EMAIL' }]);

    const off = ['BIRTHDAY', 'CONTRIBUTION', 'SCHOOL_UPDATE', 'MEETING'].flatMap((kind) => ['WHATSAPP', 'SMS', 'EMAIL'].map((channel) => ({ kind, channel })));
    await member.put(`/api/messages/choices/link/${link}`).set('Cookie', '').send({ off }).expect(204);
    await clearOutbox();
    await run();
    expect(names(await outbox())).not.toContain('Father Person');
    await admin.get('/api/messages/choices/link/not-a-real-link').expect(404);
    await member.put('/api/messages/choices').send({ off: [] }).expect(204);
  });

  it('are private to administrators and clerks', async () => {
    await member.get('/api/messages?page=1').expect(403);
    await clerk.post('/api/messages/run').expect(403);
    await treasurer.get(`/api/messages/choices/person/${id.father}`).expect(403);
    await treasurer.get('/api/messages/choices').expect(409);
  });

  it('leave out people whose consent was withdrawn, whose membership lapsed, or who died', async () => {
    const birthdays = async () => {
      await clearOutbox();
      await run();
      return (await outbox('&kind=BIRTHDAY')).total;
    };
    expect(await birthdays()).toBe(1);
    await t.prisma.consent.updateMany({ where: { personId: id.father }, data: { withdrawnOn: today() } });
    expect(await birthdays()).toBe(0);
    await t.prisma.consent.updateMany({ where: { personId: id.father }, data: { withdrawnOn: null } });
    await clerk.post(`/api/people/${id.father}/membership/status`).send({ status: 'SUSPENDED', effectiveOn: day(0), reason: 'Test' }).expect(204);
    expect(await birthdays()).toBe(0);
    await clerk.post(`/api/people/${id.father}/membership/status`).send({ status: 'ACTIVE', effectiveOn: day(0), reason: 'Test' }).expect(204);
    expect(await birthdays()).toBe(1);
    await clerk.put(`/api/people/${id.father}/death`).send({ deathDate: day(0) }).expect(204);
    expect(await birthdays()).toBe(0);
  });
});

describe('sending', () => {
  let smsServer: Server;
  let mailServer: SocketServer;
  let answer: { status: number; body: object };
  const texts: { key?: string; form: URLSearchParams }[] = [];
  const mails: string[] = [];
  const accepted = { status: 201, body: { SMSMessageData: { Message: 'Sent', Recipients: [{ statusCode: 101, status: 'Success' }] } } };

  beforeAll(async () => {
    smsServer = createServer((req, res) => {
      let body = '';
      req.on('data', (part) => (body += part));
      req.on('end', () => {
        texts.push({ key: req.headers.apikey as string, form: new URLSearchParams(body) });
        res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer.body));
      });
    });
    // Just enough of a mail server to accept a message.
    mailServer = createSocketServer((socket) => {
      let mail: string | null = null;
      socket.write('220 test\r\n');
      socket.on('error', () => undefined);
      socket.on('data', (data) => {
        const text = data.toString();
        if (mail !== null) {
          mail += text;
          if (!mail.endsWith('\r\n.\r\n')) return;
          mails.push(mail);
          mail = null;
          socket.write('250 ok\r\n');
        } else if (/^DATA/i.test(text)) {
          mail = '';
          socket.write('354 go\r\n');
        } else if (/^QUIT/i.test(text)) socket.end('221 bye\r\n');
        else socket.write('250 ok\r\n');
      });
    });
    await Promise.all([smsServer, mailServer].map((server) => new Promise<void>((done) => server.listen(0, '127.0.0.1', done))));
    process.env.SMS_URL = `http://127.0.0.1:${(smsServer.address() as AddressInfo).port}/`;
    process.env.SMS_USERNAME = 'family';
    process.env.SMS_API_KEY = 'test-key';
    process.env.SMTP_URL = `smtp://127.0.0.1:${(mailServer.address() as AddressInfo).port}`;
    process.env.MAIL_FROM = 'Family <family@test.example>';
    answer = accepted;
    await start();
    await setting('messages.schoolUpdate', 'OFF');
  });
  afterAll(async () => {
    await t.stop();
    for (const name of ['SMS_URL', 'SMS_USERNAME', 'SMS_API_KEY', 'SMTP_URL', 'MAIL_FROM']) delete process.env[name];
    smsServer.close();
    mailServer.close();
  });

  it('delivers by SMS and by email, once', async () => {
    await clerk.post('/api/events').send({ kind: 'MEETING', title: 'Family meeting', date: day(1), time: '10:00' }).expect(201);
    await setting('messages.birthday', 'OFF');
    await Promise.all([run(), run()]);
    await run();
    expect(texts).toHaveLength(1);
    expect(texts[0]!.key).toBe('test-key');
    expect(Object.fromEntries(texts[0]!.form)).toMatchObject({ username: 'family', to: '+999700000001', message: expect.stringContaining('Family meeting') });
    expect(mails).toHaveLength(1);
    expect(mails[0]).toContain('To: aunt@test.example');
    expect((await outbox()).items.map((item) => item.status)).toEqual(['SENT', 'SENT']);
  });

  it('tries three times when the service is down, then gives up', async () => {
    await setting('messages.birthday', 'ON');
    answer = { status: 503, body: {} };
    const state = async () => (await outbox('&kind=BIRTHDAY')).items[0]!;
    await run();
    expect((await state()).status).toBe('QUEUED');
    await run();
    await run();
    expect(await state()).toMatchObject({ status: 'FAILED', error: 'The SMS service refused it (503)' });
    const tried = texts.length;
    await run();
    expect(texts).toHaveLength(tried);
  });

  it('does not repeat a message that was refused for good', async () => {
    await clearOutbox();
    answer = { status: 201, body: { SMSMessageData: { Message: 'x', Recipients: [{ statusCode: 403, status: 'InvalidPhoneNumber' }] } } };
    await run();
    expect((await outbox('&kind=BIRTHDAY')).items[0]).toMatchObject({ status: 'FAILED', error: 'The SMS was not sent: InvalidPhoneNumber' });
  });

  it('checks again just before sending', async () => {
    await clearOutbox();
    answer = { status: 503, body: {} };
    await run();
    answer = accepted;
    const tried = texts.length;
    await clerk.put(`/api/people/${id.father}/death`).send({ deathDate: day(0) }).expect(204);
    await run();
    expect(texts).toHaveLength(tried);
    expect((await outbox('&kind=BIRTHDAY')).items[0]).toMatchObject({ status: 'FAILED', error: 'This person no longer receives messages' });
  });
});

describe('WhatsApp', () => {
  let service: Server;
  let refusal: { status: number; code: number } | null = null;
  const calls: { path: string; key?: string; body: any }[] = [];
  const texts: string[] = [];
  const variables = {
    WHATSAPP_PHONE_ID: '555',
    WHATSAPP_TOKEN: 'test-token',
    WHATSAPP_APP_SECRET: 'test-secret',
    WHATSAPP_VERIFY_TOKEN: 'test-verify',
    SMS_USERNAME: 'family',
    SMS_API_KEY: 'test-key',
  };

  beforeAll(async () => {
    service = createServer((req, res) => {
      let body = '';
      req.on('data', (part) => (body += part));
      req.on('end', () => {
        const reply = (status: number, content: object) =>
          res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(content));
        if (req.url === '/sms') {
          texts.push(new URLSearchParams(body).get('message')!);
          return reply(201, { SMSMessageData: { Recipients: [{ statusCode: 101, status: 'Success' }] } });
        }
        calls.push({ path: req.url!, key: req.headers.authorization, body: JSON.parse(body) });
        if (refusal) return reply(refusal.status, { error: { code: refusal.code, message: 'Refused' } });
        reply(200, { messages: [{ id: 'wamid.1', message_status: 'accepted' }] });
      });
    });
    await new Promise<void>((done) => service.listen(0, '127.0.0.1', done));
    const address = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
    Object.assign(process.env, variables, { WHATSAPP_URL: address, SMS_URL: `${address}/sms` });
    await start();
    await setting('messages.schoolUpdate', 'OFF');
    await setting('messages.birthday', 'OFF');
    await contact(id.aunt!, null);
  });
  afterAll(async () => {
    await t.stop();
    for (const name of [...Object.keys(variables), 'WHATSAPP_URL', 'SMS_URL']) delete process.env[name];
    service.close();
  });

  const again = async (refuse: typeof refusal = null) => {
    refusal = refuse;
    await clearOutbox();
    calls.length = texts.length = 0;
    await run();
  };
  const reported = (errors: object[], secret = 'test-secret', status = 'failed') => {
    const body = JSON.stringify({
      entry: [{ changes: [{ value: { statuses: [{ status, biz_opaque_callback_data: calls[0]!.body.biz_opaque_callback_data, errors }] } }] }],
    });
    return admin
      .post('/api/messages/whatsapp')
      .set('Cookie', '')
      .unset('X-Requested-With')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`)
      .send(body);
  };
  const state = async () => (await outbox()).items.map((item) => [item.channel, item.status]).sort();

  it('carries event reminders in the approved wording', async () => {
    await clerk.post('/api/events').send({ kind: 'MEETING', title: 'Family meeting', date: day(1), time: '10:00', place: 'Home' }).expect(201);
    await again();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ path: '/555/messages', key: 'Bearer test-token' });
    const { to, template } = calls[0]!.body;
    expect(to).toBe('999700000001');
    expect(template.name).toBe('family_event_reminder');
    expect(template.components[0].parameters.map((entry: any) => entry.text)).toEqual([
      'Our Family',
      'Family meeting',
      expect.stringContaining('at 10:00, Home'),
    ]);
    expect(template.components[1].parameters[0].text).toMatch(/^[\w-]{12}$/);
    expect(texts).toEqual([]);
    expect(await state()).toEqual([['WHATSAPP', 'SENT']]);
  });

  it('carries payment reminders, and leaves birthdays to SMS', async () => {
    await setting('contributions.yearlyAmount', 100_000);
    await treasurer.post('/api/contributions/years').send({ year: thisYear }).expect(201);
    await setting('messages.meeting', 'OFF');
    await setting('messages.birthday', 'ON');
    await t.prisma.charge.updateMany({ data: { dueOn: addDays(today(), 3) } });
    await again();
    expect(calls.map((call) => call.body.template.name)).toEqual(['family_payment_due']);
    expect(texts).toEqual([expect.stringContaining('Happy birthday')]);
    await setting('messages.birthday', 'OFF');
    await t.prisma.charge.updateMany({ data: { dueOn: addDays(today(), -3) } });
    await again();
    expect(calls.map((call) => call.body.template.name)).toEqual(['family_payment_late']);
    expect(calls[0]!.body.template.components[0].parameters[1].text).toBe('KES 1,000.00');
  });

  it('is replaced by an SMS when it is refused, or reported later as not delivered', async () => {
    await again({ status: 400, code: 131026 });
    expect(await state()).toEqual([['SMS', 'SENT'], ['WHATSAPP', 'FAILED']]);
    expect(texts).toEqual([expect.stringMatching(/is overdue.*Stop: http/)]);

    await again();
    await reported([{ code: 131026, title: 'Undeliverable' }], 'wrong-secret').expect(403);
    await reported([], 'test-secret', 'delivered').expect(200);
    expect(await state()).toEqual([['WHATSAPP', 'SENT']]);
    await reported([{ code: 131026, title: 'Undeliverable' }]).expect(200);
    await reported([{ code: 131026, title: 'Undeliverable' }]).expect(200);
    expect(texts).toEqual([]);
    await run();
    await run();
    expect(texts).toHaveLength(1);
    expect(await state()).toEqual([['SMS', 'SENT'], ['WHATSAPP', 'FAILED']]);
  });

  it('is tried again when WhatsApp is busy, before an SMS is used', async () => {
    await again({ status: 400, code: 130429 });
    expect(await state()).toEqual([['WHATSAPP', 'QUEUED']]);
    await run();
    await run();
    expect(calls).toHaveLength(3);
    expect(await state()).toEqual([['SMS', 'SENT'], ['WHATSAPP', 'FAILED']]);
  });

  it('can be sent together with an SMS, and each can be turned off', async () => {
    await setting('messages.channel', 'WHATSAPP_AND_SMS');
    await again();
    expect([calls.length, texts.length]).toEqual([1, 1]);
    await member.put('/api/messages/choices').send({ off: [{ kind: 'CONTRIBUTION', channel: 'SMS' }] }).expect(204);
    await again();
    expect([calls.length, texts.length]).toEqual([1, 0]);
    await setting('messages.channel', 'WHATSAPP_FIRST');
    await again({ status: 400, code: 131026 });
    expect(await state()).toEqual([['WHATSAPP', 'FAILED']]);
  });

  it('confirms its address only with the right word', async () => {
    const ask = (token: string) => admin.get(`/api/messages/whatsapp?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=12345`).set('Cookie', '');
    expect((await ask('test-verify').expect(200)).text).toBe('12345');
    await ask('wrong').expect(403);
  });
});

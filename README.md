# Family registry

A private register of the family: people, marriages, membership, the family tree, contributions, appeals,
expenses, school records, bursaries, welfare, events, reminders and reports. All four phases of the Family Registry,
Contributions and Welfare System.

| Folder | What it is |
|---|---|
| `apps/api` | NestJS API. Holds every rule, permission and calculation. |
| `apps/web` | Next.js screens. Talks only to the API, never to the database. |
| `packages/shared` | Types used by both |
| `scripts` | Backup and restore |

## Try it with Docker

You need [Docker Desktop](https://www.docker.com/products/docker-desktop/).

1. Copy the settings file: `cp .env.example .env`
2. Open `.env` and change the two database passwords. Use only letters and numbers.
   Fill in `DATA_KEY` and `BACKUP_PASSWORD`, each with the output of `openssl rand -base64 32`.
3. Start everything: `docker compose up --build -d`. The first time takes several minutes.
4. Add the invented sample family: `docker compose exec api node dist/seed/seed.js`
5. Open http://localhost:3000 and sign in.

| Sign in as | Role |
|---|---|
| `admin@example.com` | Administrator (asks you to set up an authenticator app) |
| `clerk@example.com` | Clerk |
| `treasurer@example.com` | Treasurer (also needs an authenticator app) |
| `committee@example.com`, `committee2@…`, `committee3@…` | Committee and member. Spending needs two of them. |
| `member@example.com` | Ordinary member, a married daughter with children |
| `auditor@example.com` | Auditor |

Every sample password is `sample-password`. **Never enter real people while these logins exist.**

To stop: `docker compose down`. To also erase all the data: `docker compose down --volumes`.

## Update from an earlier phase

1. Take a backup first if there is anything you want to keep: `scripts/backup.sh`
2. `docker compose up --build -d`. The new tables are added to your existing database, and nothing is lost.
3. If you are trying it out with the sample family from Phase 2 or 3, run the command in step 4 above again.
   It adds only what is missing, such as sample welfare cases and events, to the family that is already there.

The sample from Phase 1 has no payments, so it cannot be added to. Start again with `docker compose down --volumes`,
then steps 3 and 4 above. **This erases everything in the system.**

## Start with real records

Use a fresh, empty system: no sample family.

1. Put `NODE_ENV=production` in `.env`. This refuses sample data and hides the API documentation.
2. Start it, then create the first administrator:
   `docker compose exec api node dist/cli/create-admin.js you@family.org "Your Name"`
3. Open the link it prints, choose a password and set up your authenticator app.
4. Under **Users and roles**, add the clerk. Under **Family settings**, enter the family's name and amounts.
5. Add the treasurer and at least three committee members, and link each login to that person's own record.
   Without the link, the system cannot tell who is related to whom and stops them from approving payments to relatives.
6. As the treasurer, record what each fund holds now under **Money, Other income**, then open the year under
   **Money, Contributions**. No one owes anything until a year is opened.
7. As the clerk, add the schools under **School records, Schools and levels**, then update each student for the year.
   A student with a school record is excused from that year's contributions.
8. Choose how reminders are sent. See "Reminders by WhatsApp, SMS and email" below.

If an administrator is locked out, the same command gives them a new link.

This set-up can be opened only from the computer it runs on. To let relatives open it on their phones, see
[Put the system on a server](docs/server.md). Never open these ports to the internet without it.

## Run it without Docker

You need Node.js 22 and PostgreSQL 16.

```sh
# Once, as the PostgreSQL administrator. Use the passwords from your .env file.
psql -c "CREATE ROLE family_owner LOGIN PASSWORD 'change-owner-password'"
psql -c "CREATE ROLE family_app LOGIN PASSWORD 'change-app-password'"
createdb --owner=family_owner family
createdb --owner=family_owner family_test

cp .env.example .env    # then edit it
npm install
npm run build
npm run db:migrate
npm run db:seed         # optional: the sample family

npm run dev:api         # in one window
npm run dev:web         # in another
```

`family_app` is the account the API uses. It cannot change or delete the activity log.

API documentation: http://localhost:4000/api/docs

## How money is kept correct

- Amounts are whole cents. Fund balances are always the sum of the entries, never a typed number.
- Payments, income and paid expenses cannot be edited or deleted. A mistake is cancelled by an opposite entry that a second person approves.
- The database itself refuses a payment that is not fully shared out, an approval by the person who asked, spending
  without enough approvals, and spending more than a fund holds.
- The system records payments. It does not send or collect money.

## How bursaries are decided

- The student must be an active member when applying, at approval and at payment.
- Nobody can review an application they entered, or one for themselves, their child, husband or wife.
- An award is final when enough committee members approve the same amount. The number is in **Family settings**.
- A treasurer who approved a bursary cannot pay it. Every payment needs proof, and the total can never pass the award.
- What the family writes about its situation is read only by clerks, the committee, administrators and auditors. The scores are hidden from
  the family and the clerks.

## Who sees welfare records

- Cases, needs and notes are read by administrators, clerks and the case's contact person. The activity log says that
  something changed, but never what was written.
- Only active members can get support. This is checked when a case is opened, whenever support is recorded, and when money
  for a member is asked for, approved and paid. If the membership lapses, support stops and the history is kept.
- The skills directory lists only adults who agreed. They choose whether to show their contacts.

## Reminders by WhatsApp, SMS and email

Until you connect a service, reminders only appear under **More, Messages** and nobody receives them.
Fill in any of these in `.env`, then run `docker compose up -d`:

- **Email:** `SMTP_URL` and `MAIL_FROM`, from any email account that offers SMTP.
- **SMS:** `SMS_USERNAME` and `SMS_API_KEY` from an [Africa's Talking](https://africastalking.com) account.
  Each SMS costs money. `SMS_SENDER_ID` is optional, and has to be registered with them first.
- **WhatsApp:** contributions and events only. It takes longer to connect, because WhatsApp approves each text.
  See [Send reminders by WhatsApp](docs/whatsapp.md).

The system looks for reminders every hour from 8 in the morning to 6 in the evening, Kenyan time. It writes about:

| Reminder | Who gets it |
|---|---|
| Birthday | The member, on the day |
| Contributions | Members who owe, 7 days before the due date, then once a month while it is late |
| School update | The student, or a child's parents, once a month and at most three times a year |
| Meeting or event | All members, from 2 days before it, and again if it moves or is cancelled |

Children, people who have died, and people with no consent on record never get any. Turn each kind on or off, change
the days, and choose between WhatsApp, SMS and email under **Family settings, Messages**. Each person chooses what they
receive under **My account**, or from the link in every message. That link uses `WEB_ORIGIN`, so it works on other people's phones only once the system has
a public address. Do not connect a service before then.

To use another SMS company, write a sender for it in `apps/api/src/messages/senders.ts`.

## Tests

The tests empty their database each time, so they use only one whose name ends in `_test`.

```sh
MIGRATE_DATABASE_URL=postgresql://family_owner:change-owner-password@localhost:5432/family_test npm run db:migrate
npm test
```

## Backups

`scripts/backup.sh` saves the database and photos into one encrypted file in `backups/`, and keeps the newest 30.
On Windows, run the scripts in WSL.

To run it every night at 2:00, add this line with `crontab -e`:

```
0 2 * * * cd /path/to/this/folder && scripts/backup.sh >> backups/backup.log 2>&1
```

Copy the files to another place, such as an external drive. Keep `BACKUP_PASSWORD` and `DATA_KEY` somewhere
safe and separate. Without the first a backup cannot be opened, and without the second ID numbers
and two-factor sign-in cannot be read.

To restore: `scripts/restore.sh backups/family-2026-12-22-020000.backup`, then `docker compose restart api`.
It checks the file before replacing anything. Practise once before you rely on it.

## Changing the words on the screens

All text is listed in `apps/web/src/locales/en.json`, which `npm run text:extract` rebuilds.
Kiswahili translations go in `sw.json`.

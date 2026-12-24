# Put the system on a server

For a server with its own web address, so that relatives can open the system on their phones.
Allow about an hour. You need:

- **A server** with Ubuntu 24.04, 4 GB of memory and 40 GB of disk. Choose one in Kenya to keep health and children's
  details in the country.
- **A web address**, such as `family.example.com`. In its DNS settings, add an A record that points to the server's IP address.
- **Legal advice or an answer from the [Data Protection Commissioner](https://www.odpc.go.ke)** on whether the family has to register.

## Set it up

1. Sign in to the server: `ssh root@THE-IP-ADDRESS`
2. Let only sign-in and web traffic through, and install security updates by themselves:
   `ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw enable`, then `apt update && apt install -y git unattended-upgrades`
3. Install Docker from [its own instructions for Ubuntu](https://docs.docker.com/engine/install/ubuntu/).
4. Get the code:
   `git clone -b claude/project-thread-nxh1kb https://github.com/esiaso/oduwo-kwara.git && cd oduwo-kwara`
5. Copy the settings file: `cp .env.example .env && chmod 600 .env`. Open it with `nano .env`, then:
   - Change both database passwords. Use only letters and numbers.
   - Fill in `DATA_KEY` and `BACKUP_PASSWORD`, each with a new `openssl rand -base64 32`. Do not reuse the ones on your
     own computer. Keep a copy of both somewhere safe, away from the server.
   - Add these two lines, with your own address:

     ```
     DOMAIN=family.example.com
     COMPOSE_FILE=docker-compose.yml:docker-compose.server.yml
     ```
6. Start it: `docker compose up --build -d`. The HTTPS certificate is fetched by itself.
7. Open your address and check that the sign-in page has a padlock.
8. Create the first administrator, then follow "Start with real records" in the README from step 3:
   `docker compose exec api node dist/cli/create-admin.js you@family.org "Your Name"`

9. Connect SMS, email or WhatsApp for reminders. See the README, and [Send reminders by WhatsApp](whatsapp.md).

Sample data is refused here, so the sample logins can never exist on this server.

## Every night

Run `crontab -e` and add:

```
0 2 * * * cd /root/oduwo-kwara && scripts/backup.sh >> backups/backup.log 2>&1
```

A backup on the same server does not help if the server is lost. Once a week, copy them to your own computer:
`scp "root@THE-IP-ADDRESS:oduwo-kwara/backups/family-*.backup" ~/family-backups/`

## Update to a new version

`scripts/backup.sh && git pull && docker compose up --build -d`

## Move to another server

Set up the new one with the same `DATA_KEY` and `BACKUP_PASSWORD`, copy the newest backup to its `backups` folder, then run
`scripts/restore.sh backups/THE-FILE` and `docker compose restart api`.

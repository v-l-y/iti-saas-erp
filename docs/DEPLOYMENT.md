# Deployment (VPS)

Target: one Ubuntu 24.04 VPS (2 vCPU, 4 GB RAM, 80 GB SSD is enough to start), running the API,
workers, MySQL 8 and Nginx. Move MySQL to a managed service or a second server as customers grow.
Choose a data centre in India: the data is about Indian trainees, and the screens respond faster.
Keep the office computer for development and trials only.

## 0. The short way

Point the domain (an `A` record) at the server, sign in to the server, and run:
```bash
curl -fsSLO https://raw.githubusercontent.com/v-l-y/iti-saas-erp/main/deploy/install.sh
sudo bash install.sh app.yourdomain.in you@yourdomain.in
```
It does sections 1 to 6 below, makes its own passwords, prints what is left to do, and can be run again.
What it cannot do for you: your platform login, the mail provider, and the second place for backups.
Later updates: `sudo bash /srv/iti/app/deploy/update.sh` (section 7). The sections below explain each part.

## 1. Server preparation

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y nginx mysql-server-8.0 ufw git
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
sudo adduser --system --group --home /srv/iti erp
```

Set the server time zone to UTC so MySQL and the API's UTC timestamps agree:
`sudo timedatectl set-timezone UTC`.

## 2. MySQL

```bash
sudo mysql_secure_installation
sudo mysql -e "CREATE USER 'erp'@'localhost' IDENTIFIED BY '<strong password>';
               GRANT ALL ON iti_erp.* TO 'erp'@'localhost';"
```
The app connects through the local socket (`DATABASE_SOCKET`). This matters: MySQL 8's default
`caching_sha2_password` refuses a new user's first TCP login without TLS, so `127.0.0.1` would fail
until the user has logged in once over a socket. The socket also never leaves the machine.

Credentials for backups (`/srv/iti/.my.cnf`, mode 600, owned by `erp`):
```ini
[client]
user=erp
password=<strong password>
socket=/var/run/mysqld/mysqld.sock
```
In `/etc/mysql/mysql.conf.d/mysqld.cnf` keep `bind-address = 127.0.0.1` and set
`default-time-zone = '+00:00'`, `innodb_buffer_pool_size = 1G`.

## 3. Application

```bash
sudo -u erp git clone https://github.com/v-l-y/iti-saas-erp /srv/iti/app
cd /srv/iti/app/backend
sudo -u erp npm ci
sudo -u erp cp .env.example .env    # then edit
sudo -u erp npm run build
sudo -u erp npm run db:setup        # first install only: schema, seeds (roles, states, Bihar districts and
                                    # reservation, a TRIAL plan) and the official DGT masters; refuses a database that has tables
sudo -u erp env PLATFORM_ADMIN_PASSWORD='<password>' npm run create-platform-admin -- --email ops@yourdomain.in
cd /srv/iti/app/frontend
sudo -u erp npm ci
sudo -u erp npm run build           # web app in frontend/dist, served by Nginx below
```

Production `.env`:
```
NODE_ENV=production
HOST=127.0.0.1                     # only Nginx on this server talks to the API
PORT=3000
DATABASE_URL=mysql://erp:<password>@localhost/iti_erp
DATABASE_SOCKET=/var/run/mysqld/mysqld.sock
CORS_ORIGINS=https://app.yourdomain.in
SESSION_TTL_HOURS=12
FILE_SIGNING_SECRET=<32+ random characters, e.g. from: openssl rand -hex 32>
MFA_SECRET_KEY=<another one; keep a copy outside the server: without it nobody with two-step sign-in can sign in>
PUBLIC_APP_URL=https://app.yourdomain.in
UPLOAD_DIR=/srv/iti/uploads         # outside the code folder
BACKUP_DIR=/srv/iti/backups
BACKUP_REMOTE=offsite:iti           # section 6
SMTP_URL=smtp://user:password@smtp.example.in:587
MAIL_FROM=no-reply@yourdomain.in
TRUST_PROXY=loopback               # Nginx on the same server; set its address if it runs elsewhere
```

### Virus scan of uploads (optional)

ClamAV needs about 1.5 GB of memory of its own, so take a server with 8 GB for it.
```bash
sudo apt install -y clamav-daemon && sudo systemctl enable --now clamav-freshclam clamav-daemon
# backend/.env:  CLAMAV_ADDRESS=/var/run/clamav/clamd.ctl
```
While the scanner does not answer, uploads are refused; everything else goes on.

### Reference data

Platform administrators keep trades, subjects, sessions, intakes, exam cycles, plans, normative fees and
reservation percentages under **Masters** in the web app. Enter your real plans there (the seed adds only a 30-day TRIAL plan)
and the normative fee once Bihar DET confirms it.

The official DGT masters (`database/masters/`) hold 165 CTS trades with their exam subjects, sessions 2025-26 and 2026-27
with their intakes, and the exams of July and December 2026. `npm run db:setup` loads them; into a database that exists,
`npm run db:masters` adds what is missing and changes nothing else. Enter the dates of every later DGT order in Masters.
Rows that come from the seeds and have no editor (`state_trade_eligibility`, `horizontal_quotas`) are changed with SQL.

### Trial with dummy data

On a computer for trying things out (never on the server; it refuses `NODE_ENV=production`), `npm run demo` in `backend/`
adds one made-up ITI to an installation with the DGT masters: "DEMO ITI, Patna (dummy data)" with units, about 90 trainees and
applicants, fees, attendance, marks, results, certificates and compliance records. It prints the sign-ins and their password
(or takes `DEMO_PASSWORD`). Every person has the surname Demo, and no mobile number or mail address can reach anyone.
Its dates belong to December 2026. A real installation simply never runs it; to get rid of it, make a new database.

### Invitations

In production the API never returns an invitation token; the message worker sends the link. Set
`SMTP_URL` (or `SMS_WEBHOOK_URL`) first. Without a provider see [RUNBOOK.md](RUNBOOK.md) section 5.

## 4. Service

`deploy/iti-api.service` runs the API. `deploy/iti-worker.service` sends messages, updates subscriptions and
applies the PRN cut-off. The app reads `backend/.env` itself.
```bash
sudo cp /srv/iti/app/deploy/iti-*.service /srv/iti/app/deploy/iti-*.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now iti-api
sudo systemctl enable --now iti-worker    # only after SMTP_URL or SMS_WEBHOOK_URL is set, see Invitations above
```

## 5. Nginx and HTTPS

`deploy/nginx.conf` serves the web app and passes `/api/` to the API.
```bash
sudo sed 's/DOMAIN/app.yourdomain.in/' /srv/iti/app/deploy/nginx.conf | sudo tee /etc/nginx/sites-available/iti
sudo ln -s /etc/nginx/sites-available/iti /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d app.yourdomain.in
```

## 6. Backups

`npm run backup` writes the database to `BACKUP_DIR` and copies new documents to `BACKUP_DIR/uploads`. It
keeps `BACKUP_KEEP_DAYS` (30) days of database files and exits with an error if anything failed.
`npm run backup:check` proves the newest backup: it restores it into `iti_erp_restore_check`, compares it
with the live database, and drops it again. Allow that once:
`GRANT ALL ON iti_erp_restore_check.* TO 'erp'@'localhost';`

On the server two timers do this: `iti-backup.timer` daily at 02:30 IST, and `iti-backup-check.timer` on
Sundays at 03:30 IST.
```bash
sudo systemctl enable --now iti-backup.timer iti-backup-check.timer
sudo systemctl start iti-backup iti-backup-check       # try both now
systemctl list-timers 'iti-*'; systemctl --failed; journalctl -u iti-backup -u iti-backup-check -n 30
```

On a Windows computer with XAMPP, add `MYSQL_BIN_DIR=C:\xampp\mysql\bin` to `.env` and schedule it once:
```bat
schtasks /Create /SC DAILY /ST 20:00 /TN "ITI ERP backup" /TR "cmd /c cd /d C:\xampp\htdocs\iti-saas-erp\backend && npm run -s backup >> backups\backup.log 2>&1"
```

A backup on the same machine is lost with the machine. `deploy/backup.sh` copies each backup to a second
place when `BACKUP_REMOTE` is set; until then it prints a warning. Use storage of another provider, and
encrypt it, because the backup holds personal data:
```bash
sudo -u erp -H rclone config    # 1. a remote for the storage; 2. a remote "offsite" of type "crypt" on top of it
# backend/.env:  BACKUP_REMOTE=offsite:iti
sudo systemctl start iti-backup && journalctl -u iti-backup -n 5     # "Copied to offsite:iti"
```
Keep the two crypt passwords outside the server: without them the copy cannot be read. Files are only added
there, so set a rule at the storage provider that removes old database files.

## 7. Updates

```bash
sudo bash /srv/iti/app/deploy/update.sh
```
It takes a backup, gets the newest `main`, builds, restarts and checks the API. If the update changes the
database it stops before touching anything and lists the files; after reading them, add `--with-migrations`.

By hand: schema changes ship as migration scripts in `database/migrations/` (see [../CONTRIBUTING.md](../CONTRIBUTING.md)).
Take a backup, stop the API, and run `npm run db:migrate` in `backend/`: it applies the missing files in order.
It stops at a file whose header asks for a check of the existing rows; run those queries, then apply that file by hand:
`mysql --defaults-extra-file=/srv/iti/.my.cnf iti_erp < database/migrations/NNNN_....sql`.

## 8. Monitoring

- `GET /api/health` every minute from an uptime monitor.
- `journalctl -u iti-api -f` for logs (passwords and tokens are redacted).
- Alert on disk above 80%, MySQL down, failed backups, `notification_outbox` rows stuck in `FAILED`.

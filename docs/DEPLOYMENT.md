# Deployment (VPS)

Target: one Ubuntu 24.04 VPS (2 vCPU, 4 GB RAM, 80 GB SSD is enough to start), running the API,
workers, MySQL 8 and Nginx. Move MySQL to a managed service or a second server as customers grow.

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
sudo -u erp npm run db:setup        # first install only: schema + seeds (roles, states, Bihar districts
                                    # and reservation, a TRIAL plan); refuses a database that has tables
sudo -u erp env PLATFORM_ADMIN_PASSWORD='<password>' npm run create-platform-admin -- --email ops@yourdomain.in
cd /srv/iti/app/frontend
sudo -u erp npm ci
sudo -u erp npm run build           # web app in frontend/dist, served by Nginx below
```

Production `.env`:
```
NODE_ENV=production
PORT=3000
DATABASE_URL=mysql://erp:<password>@localhost/iti_erp
DATABASE_SOCKET=/var/run/mysqld/mysqld.sock
CORS_ORIGINS=https://app.yourdomain.in
SESSION_TTL_HOURS=12
FILE_SIGNING_SECRET=<32+ random characters, e.g. from: openssl rand -hex 32>
PUBLIC_APP_URL=https://app.yourdomain.in
UPLOAD_DIR=/srv/iti/uploads         # outside the code folder
BACKUP_DIR=/srv/iti/backups
SMTP_URL=smtp://user:password@smtp.example.in:587
MAIL_FROM=no-reply@yourdomain.in
TRUST_PROXY=loopback               # Nginx on the same server; set its address if it runs elsewhere
```

### Reference data

Platform administrators keep trades, subjects, sessions, intakes, exam cycles, plans and normative fees
under **Masters** in the web app. Enter your real plans there (the seed adds only a 30-day TRIAL plan),
the intake dates from each DGT calendar order, and the normative fee once Bihar DET confirms it.
Rows that come from the seeds and have no editor yet (`state_reservation_rules`,
`state_trade_eligibility`, `horizontal_quotas`) are changed with SQL.

### Invitations

In production the API never returns an invitation token; the message worker sends the link. Set
`SMTP_URL` (or `SMS_WEBHOOK_URL`) first. Without a provider see [RUNBOOK.md](RUNBOOK.md) section 5.

## 4. Service

`/etc/systemd/system/iti-api.service`:
```ini
[Unit]
Description=ITI ERP API
After=network.target mysql.service

[Service]
User=erp
WorkingDirectory=/srv/iti/app/backend
EnvironmentFile=/srv/iti/app/backend/.env
ExecStart=/usr/bin/node dist/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
```
`/etc/systemd/system/iti-worker.service` is the same with `Description=ITI ERP worker` and
`ExecStart=/usr/bin/node dist/cli/worker.js`. It sends messages, updates subscriptions and applies the PRN cut-off.
```bash
sudo systemctl daemon-reload && sudo systemctl enable --now iti-api iti-worker
```

## 5. Nginx and HTTPS

`/etc/nginx/sites-available/iti`:
```nginx
server {
  server_name app.yourdomain.in;
  root /srv/iti/app/frontend/dist;          # web app build output
  add_header Content-Security-Policy "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" always;
  add_header X-Frame-Options "DENY" always;
  add_header X-Content-Type-Options "nosniff" always;
  add_header Referrer-Policy "no-referrer" always;
  add_header Strict-Transport-Security "max-age=31536000" always;   # after HTTPS works
  location / { try_files $uri /index.html; }
  location /api/ {
    proxy_pass http://127.0.0.1:3000/;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 10m;
  }
}
```
```bash
sudo ln -s /etc/nginx/sites-available/iti /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d app.yourdomain.in
```

## 6. Backups

`npm run backup` writes the database to `BACKUP_DIR` and copies new documents to `BACKUP_DIR/uploads`. It
keeps `BACKUP_KEEP_DAYS` (30) days of database files and exits with an error if anything failed.
`npm run backup:check` proves the newest backup: it restores it into `iti_erp_restore_check`, compares it
with the live database, and drops it again. Allow that once:
`GRANT ALL ON iti_erp_restore_check.* TO 'erp'@'localhost';`

On the server:
```bash
# /etc/cron.d/iti-backup  (daily 02:30 IST = 21:00 UTC; check on Sundays 03:30 IST)
0 21 * * * erp cd /srv/iti/app/backend && npm run -s backup >> /srv/iti/backup.log 2>&1
0 22 * * 6 erp cd /srv/iti/app/backend && npm run -s backup:check >> /srv/iti/backup.log 2>&1
```

On a Windows computer with XAMPP, add `MYSQL_BIN_DIR=C:\xampp\mysql\bin` to `.env` and schedule it once:
```bat
schtasks /Create /SC DAILY /ST 20:00 /TN "ITI ERP backup" /TR "cmd /c cd /d C:\xampp\htdocs\iti-saas-erp\backend && npm run -s backup >> backups\backup.log 2>&1"
```

A backup on the same machine is lost with the machine: copy `BACKUP_DIR` daily to another place (another
region or provider, or an external disk). It holds personal data, so keep that copy encrypted.

## 7. Updates

```bash
cd /srv/iti/app && sudo -u erp git pull
cd backend && sudo -u erp npm ci && sudo -u erp npm run build && sudo systemctl restart iti-api iti-worker
```
Schema changes ship as migration scripts in `database/migrations/` (see [../CONTRIBUTING.md](../CONTRIBUTING.md)).
Take a backup, stop the API, and run `npm run db:migrate` in `backend/`: it applies the missing files in order.
It stops at a file whose header asks for a check of the existing rows; run those queries, then apply that file by hand:
`mysql --defaults-extra-file=/srv/iti/.my.cnf iti_erp < database/migrations/NNNN_....sql`.

## 8. Monitoring

- `GET /api/health` every minute from an uptime monitor.
- `journalctl -u iti-api -f` for logs (passwords and tokens are redacted).
- Alert on disk above 80%, MySQL down, failed backups, `notification_outbox` rows stuck in `FAILED`.

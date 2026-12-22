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
TRUST_PROXY=loopback               # Nginx on the same server; set its address if it runs elsewhere
```

### Reference data still entered by SQL

Trades, trade subjects, academic sessions and exam cycles are maintained by platform administrators
in the web app (and through the corresponding `/platform/...` APIs), with validation and audit
logging. These masters still have no platform API or screen (planned, see ROADMAP), so insert them
with SQL as the platform operator:

- `plans` — your real prices and limits (the seed adds only a 30-day TRIAL plan)
- `academic_intakes` — from the DGT calendar order for each session; editing an intake with a
  source-order date history is not built yet
- `normative_fee_yearly` — once Bihar DET confirms the yearly amounts

Other regulatory lookup rows that come from the seeds (for example `state_reservation_rules`,
`state_trade_eligibility` and `horizontal_quotas`) also have no editor yet and remain SQL-managed.

### First organization: delivering the invitation

In production the API does not return invitation tokens; they wait in `notification_outbox` for the
message worker, which is not built yet. Until it is, give the first administrator their link by hand:
```sql
SELECT recipient, JSON_UNQUOTE(JSON_EXTRACT(payload, '$.token')) AS token
FROM notification_outbox WHERE template_code = 'STAFF_INVITATION' AND status = 'PENDING';
```
The administrator opens `https://app.yourdomain.in/accept-invitation?token=<token>` and sets a password. Mark the row `SENT` afterwards. Treat these tokens like passwords; they expire after 72 hours.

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
```bash
sudo systemctl daemon-reload && sudo systemctl enable --now iti-api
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

Daily logical backup kept 30 days, copied off the server:
```bash
# /etc/cron.d/iti-backup  (runs 02:30 IST = 21:00 UTC)
0 21 * * * erp mysqldump --defaults-extra-file=/srv/iti/.my.cnf --single-transaction --no-tablespaces --routines --set-gtid-purged=OFF iti_erp | gzip > /srv/iti/backups/iti_erp_$(date +\%F).sql.gz && find /srv/iti/backups -name '*.sql.gz' -mtime +30 -delete
```
`--no-tablespaces` is needed because the `erp` user has no PROCESS privilege (MySQL 8 otherwise
prints an access-denied error every night). To restore: create an empty database and
`zcat file.sql.gz | mysql <database>`.

Copy `/srv/iti/backups` to off-site storage (another region or provider) daily, and test a restore
every month into a scratch database.

## 7. Updates

```bash
cd /srv/iti/app && sudo -u erp git pull
cd backend && sudo -u erp npm ci && sudo -u erp npm run build && sudo systemctl restart iti-api
```
Schema changes ship as migration scripts in `database/migrations/` (see [../CONTRIBUTING.md](../CONTRIBUTING.md)).
Take a backup, check `SELECT name FROM schema_migrations`, run the queries in the migration's header
comment to find rows that would break, then apply each new file in order:
`mysql --defaults-extra-file=/srv/iti/.my.cnf iti_erp < database/migrations/NNNN_....sql`.

## 8. Monitoring

- `GET /api/health` every minute from an uptime monitor.
- `journalctl -u iti-api -f` for logs (passwords and tokens are redacted).
- Alert on disk above 80%, MySQL down, failed backups, `notification_outbox` rows stuck in `FAILED`.

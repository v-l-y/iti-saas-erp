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

Set the server time zone to UTC (the app stores UTC and shows IST in the UI):
`sudo timedatectl set-timezone UTC`.

## 2. MySQL

```bash
sudo mysql_secure_installation
sudo mysql -e "CREATE USER 'erp'@'localhost' IDENTIFIED BY '<strong password>';
               GRANT ALL ON iti_erp.* TO 'erp'@'localhost';"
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
sudo -u erp npm run db:setup        # first install only
sudo -u erp env PLATFORM_ADMIN_PASSWORD='<password>' npm run create-platform-admin -- --email ops@yourdomain.in
```

Production `.env`:
```
NODE_ENV=production
PORT=3000
DATABASE_URL=mysql://erp:<password>@127.0.0.1:3306/iti_erp
CORS_ORIGINS=https://app.yourdomain.in
SESSION_TTL_HOURS=12
```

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
  root /srv/iti/app/frontend/dist;          # Phase 1B build output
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
0 21 * * * erp mysqldump --single-transaction --routines --set-gtid-purged=OFF iti_erp | gzip > /srv/iti/backups/iti_erp_$(date +\%F).sql.gz && find /srv/iti/backups -name '*.sql.gz' -mtime +30 -delete
```
Copy `/srv/iti/backups` to off-site storage (another region or provider) daily, and test a restore
every month into a scratch database.

## 7. Updates

```bash
cd /srv/iti/app && sudo -u erp git pull
cd backend && sudo -u erp npm ci && sudo -u erp npm run build && sudo systemctl restart iti-api
```
Schema changes ship as migration scripts (see [../CONTRIBUTING.md](../CONTRIBUTING.md)); take a backup before applying one.

## 8. Monitoring

- `GET /api/health` every minute from an uptime monitor.
- `journalctl -u iti-api -f` for logs (passwords and tokens are redacted).
- Alert on disk above 80%, MySQL down, failed backups, `notification_outbox` rows stuck in `FAILED`.

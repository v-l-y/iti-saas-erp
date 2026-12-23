#!/usr/bin/env bash
# Set up the ERP on a fresh Ubuntu 24.04 server. Point the domain at the server first.
#   sudo bash install.sh app.yourdomain.in you@yourdomain.in
# Safe to run again: it keeps the existing .env, database and Nginx site.
set -euo pipefail
# MySQL ignores a settings file that everyone may write.
umask 022
DOMAIN=${1:-}
EMAIL=${2:-}
REPO=${REPO:-https://github.com/v-l-y/iti-saas-erp}
HOME_DIR=/srv/iti
APP=$HOME_DIR/app

[[ $DOMAIN =~ ^[a-z0-9.-]+\.[a-z]+$ && $EMAIL == *@*.* ]] || { echo "Usage: sudo bash install.sh app.yourdomain.in you@yourdomain.in"; exit 2; }
[ "$(id -u)" = 0 ] || { echo "Run it with sudo."; exit 2; }
grep -q 'VERSION_ID="24.04"' /etc/os-release || { echo "This script is for Ubuntu 24.04."; exit 2; }
step() { printf '\n== %s\n' "$*"; }
as_erp() { sudo -u erp -H "$@"; }
# npm sometimes gives up on a slow network; the second try takes from its cache what is already there.
build() { as_erp npm ci --no-fund --no-audit || as_erp npm ci --no-fund --no-audit; as_erp npm run build; }

step "Packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq nginx mysql-server-8.0 ufw git curl openssl rclone certbot python3-certbot-nginx unattended-upgrades
if ! node --version 2>/dev/null | grep -q '^v22\.'; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -yq nodejs
fi
timedatectl set-timezone UTC
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

step "Account and code"
id erp >/dev/null 2>&1 || adduser --system --group --home $HOME_DIR erp
install -d -o erp -g erp -m 755 $HOME_DIR
install -d -o erp -g erp -m 700 $HOME_DIR/uploads $HOME_DIR/backups
[ -d $APP/.git ] || as_erp git clone "$REPO" $APP

step "Database and settings"
cat > /etc/mysql/mysql.conf.d/zz-iti.cnf <<'CNF'
[mysqld]
bind-address = 127.0.0.1
default-time-zone = '+00:00'
innodb_buffer_pool_size = 1G
CNF
systemctl restart mysql
if [ ! -f $APP/backend/.env ]; then
  password=$(openssl rand -hex 24)
  mysql <<SQL
CREATE USER IF NOT EXISTS 'erp'@'localhost';
ALTER USER 'erp'@'localhost' IDENTIFIED BY '$password';
GRANT ALL ON iti_erp.* TO 'erp'@'localhost';
GRANT ALL ON iti_erp_restore_check.* TO 'erp'@'localhost';
SQL
  install -o erp -g erp -m 600 /dev/null $HOME_DIR/.my.cnf
  printf '[client]\nuser=erp\npassword=%s\nsocket=/var/run/mysqld/mysqld.sock\n' "$password" > $HOME_DIR/.my.cnf
  install -o erp -g erp -m 600 /dev/null $APP/backend/.env.new
  cat > $APP/backend/.env.new <<ENV
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
DATABASE_URL=mysql://erp:$password@localhost/iti_erp
DATABASE_SOCKET=/var/run/mysqld/mysqld.sock
CORS_ORIGINS=https://$DOMAIN
PUBLIC_APP_URL=https://$DOMAIN
FILE_SIGNING_SECRET=$(openssl rand -hex 32)
MFA_SECRET_KEY=$(openssl rand -hex 32)
UPLOAD_DIR=$HOME_DIR/uploads
BACKUP_DIR=$HOME_DIR/backups
TRUST_PROXY=loopback
# E-mail for invitations. Fill both, then: sudo systemctl enable --now iti-worker
# SMTP_URL=smtp://user:password@smtp.example.in:587
# MAIL_FROM=no-reply@$DOMAIN
# Second copy of the backup, an rclone path (see docs/DEPLOYMENT.md section 6)
# BACKUP_REMOTE=offsite:iti
ENV
  # Last, so that a run that stops half-way starts this step again.
  mv $APP/backend/.env.new $APP/backend/.env
fi

step "Build"
(cd $APP/backend && build)
(cd $APP/frontend && build)
tables=$(mysql -N -e "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'iti_erp'")
if [ "$tables" = 0 ]; then (cd $APP/backend && as_erp npm run db:setup); fi

step "Services and daily backup"
cp $APP/deploy/iti-*.service $APP/deploy/iti-*.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now iti-api iti-backup.timer iti-backup-check.timer
systemctl restart iti-api
# Without a mail provider the worker would use up its attempts and drop the invitation links.
if grep -qE '^(SMTP_URL|SMS_WEBHOOK_URL)=.' $APP/backend/.env; then systemctl enable --now iti-worker; fi

step "Web server and HTTPS"
if [ ! -f /etc/nginx/sites-available/iti ]; then sed "s/DOMAIN/$DOMAIN/" $APP/deploy/nginx.conf > /etc/nginx/sites-available/iti; fi
ln -sf /etc/nginx/sites-available/iti /etc/nginx/sites-enabled/iti
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable -q nginx
systemctl reload-or-restart nginx
https=ok
certbot --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos --no-eff-email --redirect -n || https=failed

step "Check"
healthy=no
for _ in $(seq 1 15); do
  if curl -fsS http://127.0.0.1:3000/health; then healthy=yes; break; fi
  sleep 2
done
echo
[ $healthy = yes ] || { echo "The API does not answer. See: journalctl -u iti-api -n 50"; exit 1; }
[ $https = ok ] || echo "HTTPS is NOT ready: point $DOMAIN to this server, then run this script again. Do not sign in before that."
cat <<NEXT

Installed. Next:
1. Your own login (type a password when asked):
   read -rsp 'Password: ' P; cd $APP/backend && sudo -u erp env PLATFORM_ADMIN_PASSWORD="\$P" npm run create-platform-admin -- --email $EMAIL
2. E-mail for invitations: SMTP_URL in $APP/backend/.env, then: systemctl enable --now iti-worker
3. A second copy of the backup in another place: BACKUP_REMOTE, see docs/DEPLOYMENT.md section 6
4. Try the backup now: systemctl start iti-backup iti-backup-check; journalctl -u iti-backup -u iti-backup-check -n 30
5. Copy $APP/backend/.env to a safe place outside this server. After a restore on another server nobody with
   two-step sign-in can sign in without its MFA_SECRET_KEY.
NEXT

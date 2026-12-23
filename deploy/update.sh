#!/usr/bin/env bash
# Update the server to the newest main: backup, code, database changes, build, restart.
#   sudo bash /srv/iti/app/deploy/update.sh
# When the update changes the database it stops before touching anything and names the files. Read the
# header of each one, then run it again with --with-migrations.
set -Eeuo pipefail
umask 022
APP=/srv/iti/app
[ "$(id -u)" = 0 ] || { echo "Run it with sudo."; exit 2; }
as_erp() { sudo -u erp -H "$@"; }
# npm sometimes gives up on a slow network; the second try takes from its cache what is already there.
build() { as_erp npm ci --no-fund --no-audit || as_erp npm ci --no-fund --no-audit; as_erp npm run build; }
# Everything is inside a function, because the pull replaces this file while it runs.
main() {
  cd $APP
  as_erp git fetch -q origin main
  local before pending=()
  before=$(git -c safe.directory=$APP rev-parse HEAD)
  local applied files
  applied=$(as_erp mysql --defaults-extra-file=/srv/iti/.my.cnf -N -e 'SELECT name FROM schema_migrations' iti_erp)
  files=$(as_erp git ls-tree --name-only origin/main database/migrations/)
  for f in $files; do
    [[ $f == *.sql ]] || continue
    grep -qxF "$(basename "$f" .sql)" <<<"$applied" || pending+=("$f")
  done
  if [ ${#pending[@]} -gt 0 ] && [ "${1:-}" != --with-migrations ]; then
    echo "This update changes the database:"; printf '  %s\n' "${pending[@]}"
    echo "Nothing was changed. Read each file, then run: sudo bash $APP/deploy/update.sh --with-migrations"
    exit 3
  fi
  trap 'echo "UPDATE FAILED. The earlier version was $before. See docs/RUNBOOK.md section 7."' ERR
  as_erp bash $APP/deploy/backup.sh
  as_erp git merge -q --ff-only origin/main
  (cd backend && build)
  (cd frontend && build)
  local worker=no
  systemctl is-active -q iti-worker && worker=yes
  if [ ${#pending[@]} -gt 0 ]; then
    systemctl stop iti-api iti-worker
    for f in "${pending[@]}"; do
      echo "Applying $f"
      as_erp mysql --defaults-extra-file=/srv/iti/.my.cnf --default-character-set=utf8mb4 iti_erp < "$APP/$f"
    done
  fi
  cp deploy/iti-*.service deploy/iti-*.timer /etc/systemd/system/
  systemctl daemon-reload
  systemctl restart iti-api
  if [ $worker = yes ]; then systemctl restart iti-worker; fi
  for _ in $(seq 1 15); do
    if curl -fsS http://127.0.0.1:3000/health; then echo; echo "Updated: $(as_erp git log --oneline -1)"; exit 0; fi
    sleep 2
  done
  echo "The API does not answer. See: journalctl -u iti-api -n 50"
  false
}
main "$@"

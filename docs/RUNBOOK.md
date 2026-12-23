# Operations runbook

What to do when something goes wrong in production. Commands assume the layout in
[DEPLOYMENT.md](DEPLOYMENT.md): app in `/srv/iti/app`, service `iti-api`, database `iti_erp`, MySQL
credentials in `/srv/iti/.my.cnf`. Run `ops` commands from `/srv/iti/app/backend` as the `erp` user.

```bash
alias erpsql='mysql --defaults-extra-file=/srv/iti/.my.cnf iti_erp'
alias ops='sudo -u erp npm run -s ops --'
```

Every `ops` command writes an `audit_logs` row (`action` starting with `OPS_`). Never edit posted
financial rows (payments, receipts, ledger) with SQL: corrections go through adjustments, reversals
or refunds in the app.

## 1. Quick health check

```bash
curl -s https://app.yourdomain.in/api/health        # {"status":"ok"}
systemctl status iti-api --no-pager
journalctl -u iti-api --since "15 min ago" --no-pager | tail -50
df -h / && free -m
```
```sql
-- Messages waiting or failing
SELECT status, COUNT(*) FROM notification_outbox GROUP BY status;
-- Live sessions and logins in the last hour
SELECT COUNT(*) AS live_sessions FROM auth_sessions WHERE revoked_at IS NULL AND expires_at > UTC_TIMESTAMP();
SELECT succeeded, COUNT(*) FROM login_attempts WHERE attempted_at > UTC_TIMESTAMP() - INTERVAL 1 HOUR GROUP BY succeeded;
```

## 2. API down or returning 500

1. `systemctl status iti-api` — if stopped: `sudo systemctl restart iti-api`, then check health.
2. Read the error: `journalctl -u iti-api -n 200 --no-pager`. Each request has an id; a 500 is logged
   with its stack trace.
3. `/api/health` failing while the service runs means the database is unreachable → section 3.
4. Started after a deploy → section 7 (roll back).
5. Disk full (`df -h`) → clear old logs (`journalctl --vacuum-time=7d`), move old backups off the
   server, then restart.

## 3. Database down or slow

```bash
sudo systemctl status mysql
sudo journalctl -u mysql -n 100 --no-pager
sudo tail -100 /var/log/mysql/error.log
```
- Not running: `sudo systemctl start mysql`; if it will not start, check disk space and the error
  log before anything else. Do not delete files under `/var/lib/mysql`.
- Slow: look at what is running and for lock waits.
```sql
SELECT id, user, time, state, LEFT(info, 120) AS query FROM information_schema.processlist
WHERE command <> 'Sleep' ORDER BY time DESC;
SELECT table_name, ROUND((data_length + index_length) / 1048576) AS mb
FROM information_schema.tables WHERE table_schema = 'iti_erp' ORDER BY mb DESC LIMIT 10;
```
`KILL <id>` only a query you can identify as a stuck report or export, never a fee posting.

## 4. User cannot sign in

| Symptom | Action |
|---|---|
| "Too many failed attempts" (429) | `ops unlock-login --login user@example.in` (or wait 15 minutes). Many failures from many addresses can mean an attack: check `login_attempts` first |
| Forgot password | They use **Forgot password?** on the sign-in page (needs `SMTP_URL` or `SMS_WEBHOOK_URL`). Without it: confirm identity out of band (phone call to the principal / org admin), then `OPS_NEW_PASSWORD='…' ops reset-password --login user@example.in`; tell them the password by phone and ask them to change it with that link later. Signs out their sessions. |
| Lost phone with two-step sign-in | Be sure who is asking (call the number you know, not the one that called), then `ops disable-mfa --login user@example.in`. They turn it on again under **My account** |
| "Not a member" (403) | Their membership was revoked or never accepted: check below; a manager re-invites from the app (`POST /orgs/:orgId/invitations`). |
| Invitation expired (410) | Re-invite; invitations last 72 hours. |

```sql
-- Who is this user and where can they work?
SELECT u.id, u.name, u.email, u.mobile, u.status, u.last_login_at FROM users u
WHERE u.email = 'user@example.in' OR u.mobile = 'user@example.in';
SELECT m.id, o.code AS org, i.official_name AS institute, r.code AS role, m.status
FROM memberships m JOIN organizations o ON o.id = m.organization_id JOIN roles r ON r.id = m.role_id
LEFT JOIN institutes i ON i.id = m.institute_id
JOIN users u ON u.id = m.user_id WHERE u.email = 'user@example.in';
```

## 5. Invitation not received

The worker (`systemctl status iti-worker`) sends invitations. It needs `SMTP_URL` or `SMS_WEBHOOK_URL`. See why one failed:
```sql
SELECT id, recipient, status, attempts, last_error FROM notification_outbox ORDER BY id DESC LIMIT 20;
```
After the last failed attempt the token is removed: correct the cause and send a new invitation from the
Staff page. While no provider is connected, keep the worker stopped and hand over the link yourself:
```sql
SELECT id, recipient, created_at, JSON_UNQUOTE(JSON_EXTRACT(payload, '$.token')) AS token
FROM notification_outbox
WHERE template_code = 'STAFF_INVITATION' AND status = 'PENDING' ORDER BY id DESC LIMIT 20;
-- after handing the link over by phone or e-mail:
UPDATE notification_outbox SET status = 'SENT', sent_at = UTC_TIMESTAMP() WHERE id = 0; -- put the row id
```
Treat the token as a password.

## 6. Someone changed data by mistake

1. Find the change in the audit trail (who, when, before and after):
```sql
SELECT a.created_at, u.name AS by_user, a.action, a.entity_type, a.entity_id, a.old_data, a.new_data
FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
WHERE a.organization_id = 2 AND a.entity_type = 'institute' AND a.entity_id = 1
ORDER BY a.id DESC LIMIT 20;
```
2. Master data (institute, shift, trade unit, organization profile): put the old values back through
   the app (PATCH), so the correction is audited too.
3. Financial data: never update rows. Use a reversal, adjustment or refund with a reason; the
   Principal approves.
4. Data deleted or overwritten in bulk → restore into a scratch database (section 8) and copy back
   only the affected rows, after a second person reviews the SQL.

## 7. Bad deploy — roll back

```bash
cd /srv/iti/app && sudo -u erp git log --oneline -5
sudo -u erp git checkout <previous-good-commit>
cd backend && sudo -u erp npm ci && sudo -u erp npm run build
cd ../frontend && sudo -u erp npm ci && sudo -u erp npm run build
sudo systemctl restart iti-api && sudo systemctl try-restart iti-worker
sudo -u erp git checkout main                 # later, before the next update
```
Migrations are forward-only. If the bad release applied a migration that the old code cannot work
with, restore the backup taken just before the deploy (section 8) instead of rolling the schema back
by hand.

## 8. Restore from backup

1. Pick the file: `ls -lh /srv/iti/backups/`.
2. Check it. This loads the file into the scratch database `iti_erp_restore_check`, compares it with the
   live one, looks for every document, and drops the scratch database again:
```bash
cd /srv/iti/app/backend
sudo -u erp npm run -s backup:check                                   # newest file
sudo -u erp npm run -s backup:check -- /srv/iti/backups/<file>.sql.gz # a chosen file
```
3. Full restore (all changes after the backup are lost — announce downtime): stop the API and the worker,
   take a fresh backup of the current state, drop and recreate `iti_erp`, load the file, copy
   `backups/uploads` back to `UPLOAD_DIR`, start both services:
```bash
sudo systemctl stop iti-api iti-worker && sudo -u erp npm run -s backup
erpsql -e "DROP DATABASE iti_erp; CREATE DATABASE iti_erp CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
sudo zcat /srv/iti/backups/<file>.sql.gz | sudo mysql --defaults-extra-file=/srv/iti/.my.cnf --default-character-set=utf8mb4 iti_erp
sudo -u erp cp -Rn /srv/iti/backups/uploads/. /srv/iti/uploads/
sudo systemctl start iti-api iti-worker
```
4. Record what was restored and why in your incident note.

## 9. Suspend or reactivate a customer

On screen: **All organizations → Status**. On the server:

```bash
ops set-org-status --org shiksha-society --status SUSPENDED --reason "Invoice INV-0012 unpaid"
ops set-org-status --org shiksha-society --status ACTIVE
```
A SUSPENDED or CANCELLED organization can still sign in and read, but every change is refused
(`ORGANIZATION_READ_ONLY`). Their data is kept.

## 10. Security incident (leaked password or token, suspicious activity)

1. Contain: `ops revoke-sessions --login <user>` for one account, or `ops revoke-sessions --all`.
   Reset the affected passwords (section 4).
2. If database credentials may have leaked: change the MySQL password for `erp`, update `.env` and
   `/srv/iti/.my.cnf`, restart the API.
3. Preserve evidence before cleaning up: copy `journalctl -u iti-api` output, `audit_logs` and
   `login_attempts` for the period.
```sql
SELECT login_identifier, ip_address, succeeded, failure_reason, attempted_at FROM login_attempts
WHERE attempted_at > UTC_TIMESTAMP() - INTERVAL 1 DAY ORDER BY id DESC LIMIT 200;
SELECT created_at, user_id, action, entity_type, entity_id, ip_address FROM audit_logs
WHERE created_at > UTC_TIMESTAMP() - INTERVAL 1 DAY ORDER BY id DESC LIMIT 200;
```
4. Report. Assess whose personal data was exposed and get legal advice the same day; the sources are in
   [SECURITY.md](SECURITY.md). Times run from when you notice the incident:
   - CERT-In: within 6 hours (`incident@cert-in.org.in`, form on cert-in.org.in).
   - Data Protection Board and every affected person: without delay, in plain words: what happened, what it can lead
     to, what you did, what they should do, whom to call.
   - The ITIs whose data it is: at the same time. The trainees are theirs.
5. Write an incident note: timeline, cause, data affected, fix, follow-ups.

## 11. HTTPS certificate

Certbot renews automatically; check with `sudo certbot certificates` and test with
`sudo certbot renew --dry-run`. If expired: `sudo certbot renew && sudo systemctl reload nginx`.

## 12. Routine checks

| When | Check |
|---|---|
| Daily | Health endpoint, backup file created and copied off-site, `notification_outbox` FAILED rows |
| Weekly | Disk and database size, failed-login spikes, `journalctl` errors |
| Monthly | Test restore into a scratch database; `npm audit` for the backend; OS updates; the worker prunes old sign-in records itself (`LOG_RETENTION_DAYS`) |
| Each new circular (DGT/SIDH/State) | Update values and `docs/REGULATORY_COMPLIANCE.md` (see CONTRIBUTING) |

# BorealForest API: temporary `/api/view.php` block

This is a prepared runbook only. It has not been applied to the VPS.

The local replacements are `api/contacts.php` and
`api/pinterface_requests.php`. Both preserve the response envelope
(`success`, `data`), require the PHP session and `contacts.read`, and reject
scoped accounts because the legacy `users` rows have no reliable centre
attribution. `contacts.php` selects only `id`, `nom`, `email`, `tel`, and `msg`.
`pinterface_requests.php` uses a fixed allowlist for request-screen fields
and requires the core fields to exist; only optional `local`, `sexe`, and `act`
may be returned as `NULL`. It never returns unreviewed fields such as
credentials. Their dependencies
(`legacy_history_read.php`, `auth_guard.php`, and the database connector) must
be validated as a compatible set in staging; do not copy these files alone
into production.

Angular call sites found locally:

- `ServiceService.getUsers()` calls `view.php` but currently has no component
  caller.
- `ServiceService.getpinterface()` is called from Patients, Prise de
  rendez-vous, Paramètres, Matériel, Notifications, and Rendez-vous.
- `getUsers()` now targets `api/contacts.php`; `getpinterface()` now targets
  `api/pinterface_requests.php`. Both send session credentials.

Run the local no-session HTTP smoke test with:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/test-protected-view-replacements.ps1
```

The VPS access-log totals provided for 20–21 November 2026 show five HTTP 200
requests and one HTTP 405. This confirms that clients still hit the legacy
route, but not which clients. Do not block it until the production frontend
and any integrations have been migrated and the old-route count reaches zero
over an agreed observation window.

## Scope and impact

The exact-match Nginx location returns HTTP 403 for every method to exactly
`/api/view.php` (query strings do not change location matching). Nginx selects
an exact `location =` before prefix or regular-expression locations, so the
generic PHP handler and the CRM `/api/crm/*.php` Basic Auth location are not
changed. The endpoint will be unavailable to every client until an authenticated
replacement is deployed. Confirm its callers first; this may interrupt the
current administrative screen or another integration. No database or patient
record is changed by this block.

## Read-only preflight on the VPS

Inspect the active server block and PHP/CORS routing without printing full
configuration files:

```bash
sudo nginx -T 2>/dev/null | grep -nEi 'server_name|listen .*80|listen .*443|location .*api|fastcgi_pass|add_header .*Access-Control|access_log'
```

Check whether there were callers in the available Nginx access logs. This
prints only date and request counts by status, not client IPs, query strings,
or response bodies. Adjust the log path if the active vhost uses another file:

```bash
sudo zcat -f /var/log/nginx/access.log* 2>/dev/null | awk '$7 ~ /^\/api\/view\.php([?]|$)/ { split($4, d, ":"); counts[d[1] " HTTP-" $9]++ } END { for (k in counts) print k, counts[k] }'
```

Also inspect Cloudflare analytics/logs for this exact path and cache status.
If the route has been cached, purge only `/api/view.php` after containment; do
not export or attach response bodies.

## Approval-gated application

After callers and interruption risk are accepted, first make a protected
backup of the vhost. The backup is placed under `/var/backups/borealforest`,
outside Nginx's enabled configuration directories:

```bash
set -eu
VHOST=/etc/nginx/sites-available/boreal
sudo install -d -m 700 -o root -g root /var/backups/borealforest
BACKUP="/var/backups/borealforest/boreal.$(date -u +%Y%m%dT%H%M%SZ)"
sudo test -f "$VHOST"
sudo cp -a "$VHOST" "$BACKUP"
sudo sha256sum "$VHOST" "$BACKUP"
printf 'Record this rollback path: %s\n' "$BACKUP"
```

Before blocking the old route, deploy and validate a compatible authenticated
`contacts.php` route in staging, then migrate the frontend. Test the replacement
without a cookie; it must return HTTP 401. The body is discarded by this
command:

```bash
curl -sS -o /dev/null -w 'contacts.php HTTP %{http_code}\n' \
  https://server.oxyboreal.com/api/contacts.php
curl -sS -o /dev/null -w 'pinterface_requests.php HTTP %{http_code}\n' \
  https://server.oxyboreal.com/api/pinterface_requests.php
```

Both requests must return 401. Do not continue if either result is different.
A successful authenticated check
must be performed separately in a browser or client holding an authorized
session; do not print the response body. Confirm the envelope is still
`success` plus `data` without revealing record values.

Edit only `/etc/nginx/sites-available/boreal` and add the following as a
sibling inside the `server {}` block for `server.oxyboreal.com`, before the
generic PHP location. Do not nest it inside another `location`:

```nginx
location = /api/view.php {
    return 403;
}
```

Validate before applying, then use a graceful reload (not a restart):

```bash
sudo nginx -t
sudo systemctl reload nginx
```

## Post-change checks (no response bodies)

```bash
curl -sS -o /dev/null -w 'view.php HTTP %{http_code}\n' https://server.oxyboreal.com/api/view.php
curl -sS -D - -o /dev/null -H 'Origin: https://www.oxyboreal.com' https://server.oxyboreal.com/api/view.php
```

The first check must report 403. Review the response headers for cache
behavior; do not print or save the JSON body. Recheck the CRM through an
authorized browser/client and confirm its Basic Auth challenge remains. Test
one known non-sensitive API health route only after identifying it from the
active vhost; do not substitute a patient or financial endpoint.

Recheck aggregated access-log counts for `/api/view.php` after the change.
The expected status is 403 and the PHP-FPM access count for that script should
stop. A Cloudflare cache hit must not continue returning a prior response;
inspect `CF-Cache-Status` and purge only this path if necessary.

## Rollback

If `nginx -t` fails, do not reload. Restore the recorded backup path:

```bash
BACKUP=/var/backups/borealforest/boreal.<RECORDED-UTC-TIMESTAMP>
sudo cp -a "$BACKUP" /etc/nginx/sites-available/boreal
sudo nginx -t
sudo systemctl reload nginx
```

If the reload succeeded but validation fails, run the same restore and reload
sequence immediately. The exact-match block affects only `/api/view.php`.

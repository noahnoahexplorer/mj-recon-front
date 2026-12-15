# Deploying MJ Desk

Production runs on a shared VPS next to other projects, so everything here is built to stay out of
their way: the app image is built on a PC (no build load on the server), only the five Supabase
services MJ Desk uses are started, nothing listens publicly except through nginx, and the nginx site
is a separate file.

| Part | Where on the server | Listens on |
|---|---|---|
| Web app (`Dockerfile`) | container `mj-desk-web`, `/opt/mj-desk/compose.app.yml` + `app.env` | 127.0.0.1:3100 |
| Supabase: db, auth, rest, realtime, api-gw | official `supabase/docker` in `/opt/mj-desk/supabase` + `deploy/supabase/docker-compose.override.yml` | gateway 127.0.0.1:8100, database 127.0.0.1:54322 |
| nginx site | `/etc/nginx/sites-available/mj-desk` (`deploy/nginx-mj-desk.conf`) | 80 / 443 for the MJ host name only |
| TLS | Let's Encrypt via certbot (webroot `/var/www/mj-desk-acme`), renews itself | |
| Backups | `/opt/mj-desk/backup.sh`, daily from `/etc/cron.d/mj-desk-backup`, 14 days in `/opt/mj-desk/backups` | |

The browser uses one origin: `/auth/v1`, `/rest/v1` and `/realtime/v1` go to the Supabase gateway,
everything else to the app.

## Secrets

- `/opt/mj-desk/supabase/.env` (chmod 600): database password, JWT secret, anon and service-role
  keys and the other Supabase secrets, generated fresh for this server. Never reuse the local
  defaults.
- `/opt/mj-desk/app.env` (chmod 600): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
  (the anon key), `SUPABASE_SECRET_KEY` (the service-role key), `ANTHROPIC_API_KEY`, `SETUP_CODE`.

## Update the app

`NEXT_PUBLIC_*` values are baked in at build time, so build with the server's values:

```bash
docker build --platform linux/amd64 -t mj-desk:latest \
  --build-arg NEXT_PUBLIC_SUPABASE_URL=https://<host> \
  --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<anon key from the server's app.env> .
docker save mj-desk:latest | gzip | ssh <server> 'gunzip | sudo docker load'
ssh <server> 'sudo docker compose -f /opt/mj-desk/compose.app.yml up -d'
```

`/opt/mj-desk` is root-only, so a `cd` into it fails for the login user: give the compose file's full
path. Before loading a new image, keep the running one for a rollback
(`sudo docker tag mj-desk:latest mj-desk:prev-<date>`); to go back, tag it `latest` again and run the
`up -d` line. Only `mj-desk-web` restarts; the site is down for a few seconds.

## New database migrations

Open a tunnel and push (never `db reset` on the server):

```bash
ssh -N -L 55432:127.0.0.1:54322 <server> &
npx supabase db push --db-url "postgresql://postgres:<POSTGRES_PASSWORD>@127.0.0.1:55432/postgres"
```

`20261215000001` was applied without the tunnel or the password instead: the file was piped into
`sudo docker exec -i supabase-db psql -U postgres -d postgres` in one transaction that also added its row
to `supabase_migrations.schema_migrations` (version, name, statements), so `db push` sees it as applied.

## Supabase services

```bash
cd /opt/mj-desk/supabase
docker compose up -d db auth rest realtime api-gw   # always name the five; never a bare `up`
docker compose ps
```

A bare `docker compose up -d` would also start Studio, storage, edge functions and the pooler,
which MJ Desk does not use (and the pooler would publish port 5432).

## Restore a backup

```bash
gunzip -c /opt/mj-desk/backups/mjdesk-<stamp>.sql.gz | docker exec -i supabase-db psql -U supabase_admin -d postgres
```

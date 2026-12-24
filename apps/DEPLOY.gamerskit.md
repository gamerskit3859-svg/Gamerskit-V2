# GamersKit — VPS Deployment Guide

## Architecture on the server

```
internet → (your reverse proxy / TLS)
               ├─ :4202 → gamerskit-api  (Express, container port 4000)
               └─ :4200 → gamerskit-web  (Next.js, container port 3000)
```

Images are built and pushed from your own machine; the VPS only pulls them.
MongoDB Atlas is external (GamersKit's cluster, plus ChotoPaa's own cluster
for the ChotoPaa read API) — no database container is needed.

---

## Prerequisites (one-time setup on the VPS)

```bash
# Docker Engine + Compose plugin
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # log out and back in after this
```

---

## Deploy an update

### 1. Build and push the images (local machine, from `apps/`)

```bash
docker build -t nasi07/gamerskit-api:latest ./api
docker build \
  --build-arg NEXT_PUBLIC_API_URL=https://gamerskitbd.com \
  --build-arg NEXT_PUBLIC_SITE_URL=https://gamerskitbd.com \
  --build-arg NEXT_PUBLIC_GOOGLE_CLIENT_ID=... \
  --build-arg NEXT_PUBLIC_GOOGLE_REDIRECT_URI=https://gamerskitbd.com/auth/google/callback \
  --build-arg NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=... \
  --build-arg NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET=... \
  -t nasi07/gamerskit-web:latest ./web
docker push nasi07/gamerskit-api:latest
docker push nasi07/gamerskit-web:latest
```

> `NEXT_PUBLIC_*` values are baked into the web image at build time — setting
> them in `.env.gamerskit` on the VPS does **not** change the browser bundle.
> Pass every one you use as a `--build-arg` (see `web/Dockerfile`).

### 2. Update `.env.gamerskit` on the VPS

Compare it with `.env.gamerskit.example` and add any new variables. Core:

| Variable                         | What to put                                           |
| -------------------------------- | ----------------------------------------------------- |
| `MONGODB_URI`                    | GamersKit Atlas connection string                     |
| `JWT_SECRET`                     | `openssl rand -hex 32`                                |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Bootstrap admin account                               |
| `CORS_ORIGIN`                    | `https://gamerskitbd.com,https://www.gamerskitbd.com` |

Admin AI assistant — while the key is blank, `/api/admin/ai` returns `503`:

| Variable            | What to put                          |
| ------------------- | ------------------------------------ |
| `ANTHROPIC_API_KEY` | Key from console.anthropic.com       |
| `AI_MODEL`          | Model id (default `claude-sonnet-5`) |

ChotoPaa read API (`/api/chotopaa/v1`) — while `CHOTOPAA_MONGODB_URI` is blank,
those routes return `503`; GamersKit itself is unaffected:

| Variable                     | What to put                                              |
| ---------------------------- | -------------------------------------------------------- |
| `CHOTOPAA_MONGODB_URI`       | ChotoPaa's Atlas cluster, user with only the `read` role |
| `CHOTOPAA_DB_NAME`           | `chotopaa`                                               |
| `CHOTOPAA_CORS_ORIGINS`      | `https://chotopaa.com,https://www.chotopaa.com`          |
| `CHOTOPAA_STOCK_ENFORCEMENT` | Same as `STOCK_ENFORCEMENT` on ChotoPaa's backend        |
| `CHOTOPAA_BKASH_NUMBER`      | Same as `BKASH_NUMBER` on ChotoPaa's backend             |
| `CHOTOPAA_CACHE_TTL_SECONDS` | `60`                                                     |
| `CHOTOPAA_PURGE_SECRET`      | Same as `READ_API_PURGE_SECRET` on ChotoPaa's backend    |

Demo video uploads (`/api/v1/gooblique/demo-videos`) — all five required, else `503`:
`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`.

`.env.gamerskit` holds live secrets — keep it only on the server.

### 3. Pull and restart (VPS)

```bash
cd /opt/gamerskit/apps
docker compose -f docker-compose.gamerskit.yml pull
docker compose -f docker-compose.gamerskit.yml up -d
docker image prune -f
```

Tags are `:latest`, so `up -d` without `pull` keeps the old containers running.
Env-file changes alone need only `up -d` (Compose recreates the containers).

### 4. Verify

```bash
docker compose -f docker-compose.gamerskit.yml ps
curl http://localhost:4202/health                     # → { "ok": true, ... }
curl -I http://localhost:4200                         # site loads
curl http://localhost:4202/api/chotopaa/v1/settings   # 200 (503 = ChotoPaa DB not configured)
docker compose -f docker-compose.gamerskit.yml logs --tail=50 api
```

---

## Simplifying the command (optional)

If you only need the GamersKit stack on this server, rename the files:

```bash
cp .env.gamerskit .env
mv docker-compose.gamerskit.yml docker-compose.yml
# then just:
docker compose build && docker compose up -d
```

---

## Useful operations

| Task                    | Command                                                  |
| ----------------------- | -------------------------------------------------------- |
| View live logs          | `docker compose -f docker-compose.gamerskit.yml logs -f` |
| Tail a single service   | `... logs -f web` or `... logs -f api`                   |
| Restart a service       | `... restart api`                                        |
| Pull updates + redeploy | `... pull && ... up -d`                                  |
| Stop everything         | `... down`                                               |

---

## Firewall

```bash
# ufw (Ubuntu/Debian)
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

Also open port 80/443 in your VPS provider's security-group panel if applicable.

---

## HTTPS with Let's Encrypt

**Approach A — Certbot on the host (simplest)**

```bash
sudo apt install certbot python3-certbot-nginx
sudo certbot --nginx -d gamerskitbd.com -d www.gamerskitbd.com
```

Then change `HOST_PORT=443` in `.env.gamerskit` and update `nginx/gamerskit.conf`
to listen on 443 with the cert paths Let's Encrypt generates.

**Approach B — Traefik (Docker-native, recommended for multiple apps)**

Replace the `proxy` service with Traefik, add container labels, and let it manage
ACME automatically. This is cleaner if you run multiple services on the same host.

Either way: point a DNS A record at your VPS IP and wait for propagation before
running Certbot.

---

## Notes on things to do manually on the server

1. **Rotate secrets** — change `ADMIN_PASSWORD` and `JWT_SECRET` from any defaults before first start.
2. **Atlas whitelist** — add your VPS IP to the IP access list of **both** Atlas clusters (GamersKit's and ChotoPaa's).
3. **Rebuild on domain change** — `NEXT_PUBLIC_API_URL` is baked at build time. If you change the domain, run `docker compose build` again.
4. **Image rebuilds** — code changes reach the VPS only through a new image: build + push locally, then `pull` + `up -d` on the server.
5. **CORS** — `CORS_ORIGIN` covers GamersKit's site; ChotoPaa's routes use `CHOTOPAA_CORS_ORIGINS` instead.
6. **Proxy timeouts** — the admin AI assistant can take up to ~50s per answer. Whatever proxy sits in front of `:4202` must allow at least 60s for `/api/admin/ai` (see `nginx/gamerskit.conf`).

## Steadfast automatic updates

Steadfast can tell the shop when a parcel moves. To switch it on after a deploy:

1. Sign in to the live admin and open **Courier**.
2. Copy the callback URL and the auth token into the webhook settings of the
   Steadfast panel (or send them to Steadfast support).
3. The page shows "Working" after the first message arrives.

The token is worked out from `JWT_SECRET`, so changing that secret means pasting
the new token into Steadfast. Set `STEADFAST_WEBHOOK_TOKEN` to choose your own.

## Claude connector

Lets an admin ask about the shop, and make changes in it, from a Claude chat. It
needs no settings on `gamerskitbd.com`: after deploying, check that both answer:

```bash
curl -s https://gamerskitbd.com/.well-known/oauth-protected-resource/api/connector/mcp
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://gamerskitbd.com/api/connector/mcp   # 401
```

Then open **Admin → Claude**, copy the address and add it in Claude as a custom
connector. Only an admin can allow it, it can be disconnected on the same page,
and every change made from a chat is listed there.

On another domain, set these in `.env.gamerskit`:

```bash
CONNECTOR_SITE_URL=https://shop.example.com   # where people open the shop
CONNECTOR_API_URL=https://shop.example.com    # where /api/ answers from outside
```

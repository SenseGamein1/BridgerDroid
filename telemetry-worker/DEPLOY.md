# Self-Hosting BridgerBase (`telemetry-worker`)

Deploy your own **$0/month** BridgerBase community hub, zero-PII daily counter, and instant alert router on Cloudflare Workers + D1 SQLite:

```powershell
cd telemetry-worker
npm install
npx wrangler login
npx wrangler d1 create bridgerdroid-hub
# Paste the returned database_id into wrangler.toml
npx wrangler d1 migrations apply bridgerdroid-hub --remote

# Configure secrets (never commit these!)
npx wrangler secret put ADMIN_SECRET
npx wrangler secret put METRICS_WEBHOOK_SECRET
npx wrangler secret put WA_PHONE        # e.g. 9198XXXXXXXX (optional)
npx wrangler secret put CALLMEBOT_KEY   # CallMeBot API key (optional)
npx wrangler secret put NTFY_TOPIC      # secret ntfy.sh topic (optional)

npx wrangler deploy
```

Set `METRICS_WEBHOOK_URL` (`https://<your-worker>.workers.dev/v1/metrics/github`) and `METRICS_WEBHOOK_SECRET` in GitHub Repository Secrets so `.github/workflows/metrics-snapshot.yml` pushes real daily installer download counts automatically.

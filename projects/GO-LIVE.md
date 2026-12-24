# Putting the projects page online

The page is served with the rest of the site. The API runs as a Cloudflare Worker, and
everything is saved in a private R2 bucket. Run the commands from the repo folder.

Wrangler is pinned because newer versions need Node 22.

## 1. Bucket

1. Log in: `npx wrangler@4.86.0 login`
2. Make the bucket: `npx wrangler@4.86.0 r2 bucket create projects`

Leave public access **off**. Don't reuse `alphabetsheaven`, which anyone can read.

## 2. Let the site use the bucket

`projects/wrangler.toml` and `projects/cors.json` already allow `www.alphabetsheaven.com` (and the
address without `www.`, which redirects there). If the site ever moves, change both.

```bash
npx wrangler@4.86.0 r2 bucket cors set projects --file projects/cors.json
```

Or paste this in the dashboard, under the bucket's **Settings → CORS Policy**:

```json
[
  {
    "AllowedOrigins": [
      "https://www.alphabetsheaven.com",
      "https://alphabetsheaven.com"
    ],
    "AllowedMethods": [
      "GET",
      "HEAD",
      "PUT"
    ],
    "AllowedHeaders": [
      "*"
    ],
    "ExposeHeaders": [
      "ETag",
      "Content-Length"
    ],
    "MaxAgeSeconds": 86400
  }
]
```

## 3. Key

In the Cloudflare dashboard: **R2 → Manage API tokens → Create API token**, with
**Object Read & Write**, for **only** the `projects` bucket. Keep the page open: it shows
the Access Key ID, the Secret Access Key and an address that starts with your account ID.

## 4. Worker

```bash
npx wrangler@4.86.0 deploy -c projects/wrangler.toml
npx wrangler@4.86.0 secret put R2_ACCOUNT_ID -c projects/wrangler.toml
npx wrangler@4.86.0 secret put R2_ACCESS_KEY_ID -c projects/wrangler.toml
npx wrangler@4.86.0 secret put R2_SECRET_ACCESS_KEY -c projects/wrangler.toml
```

`deploy` prints the Worker's address. Put it in the `projects-api` line near the top of
`releases/projects.html`, with `/api/` at the end. Commit, then deploy the site as usual.

## 5. Let this computer manage online bands

This asks for the same key and saves it in rclone's settings (zsh):

```bash
read "ACCOUNT?Account ID: "; read "KEY?Access Key ID: "; read -s "SECRET?Secret Access Key: "
rclone config create bandroom s3 provider=Cloudflare region=auto no_check_bucket=true \
  endpoint="https://$ACCOUNT.r2.cloudflarestorage.com" \
  access_key_id="$KEY" secret_access_key="$SECRET" > /dev/null; unset SECRET
```

## 6. Try it, then copy the real band

```bash
export SITE_URL=https://www.alphabetsheaven.com/releases
node projects/cli.mjs new "Test" --online        # prints a link: upload, play and comment, also on a phone
node projects/cli.mjs list                       # find the band's id
node projects/cli.mjs publish <band-id>          # copies it up; the code in its link stays the same
```

After publishing, only use the online link. Changes on this computer don't sync, and
`publish` refuses to run twice for the same band so it can't undo anyone's work.

## Afterwards

- **Backup:** `rclone copy bandroom:projects ~/projects-backup`
- **Link leaked?** `node projects/cli.mjs reset-link <band-id> --online`
- **Something's wrong?** `npx wrangler@4.86.0 tail -c projects/wrangler.toml` shows errors live.
- **Space:** uploads stop at 25 GB per band, deleted files included (`MAX_BAND_GB` in
  `projects/wrangler.toml`, then deploy again).
- **Free Worker plan:** a request can read at most 50 things, so a band's front page stops
  loading at roughly 45 tracks and projects together. The paid plan lifts that.

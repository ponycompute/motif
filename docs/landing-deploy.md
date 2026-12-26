# Deploying the landing page

https://motif.dievas.ai is the Cloudflare Worker `motif-landing`, serving the static build of `apps/landing`.

`.github/workflows/landing.yml` builds and deploys it whenever a change to the landing page, the editor or the packages reaches `main` (the page runs the real editor at `/try/`). To deploy again without a change, run **Deploy landing page** from the Actions tab on `main`.

## Repository secrets

Set these under **Settings → Secrets and variables → Actions**.

| Secret                  | Value                                                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | An API token made from Cloudflare's **Edit Cloudflare Workers** template, limited to the account that owns the Worker and the `dievas.ai` zone |
| `CLOUDFLARE_ACCOUNT_ID` | The ID of that account                                                                                                                         |

If one is missing, the deploy fails with its name and the live page stays as it was.

## By hand

`bun run --cwd apps/landing deploy` builds and deploys from your machine, after `bunx wrangler login`.

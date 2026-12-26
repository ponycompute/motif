# Deploying the landing page

https://motif.dievas.ai is the Cloudflare Worker `motif-landing`, serving the static build of `apps/landing`.

Cloudflare deploys it: the Worker is connected to this repository, and a push to `main` builds and publishes the page. The page runs the real editor at `/try/`, so a change to `apps/editor` or `packages` can change it too.

## Build settings

In the Cloudflare dashboard, under **Workers & Pages → motif-landing → Settings → Builds**:

- Production branch: `main`
- Root directory: empty. Dependencies are installed from the workspace's `bun.lock`, which is at the top of the repository.
- Build command: `bun run landing:build`
- Deploy command: `cd apps/landing && bunx wrangler deploy`
- Preview builds: off. The default preview command runs at the top of the repository, where there is no Wrangler configuration.

## By hand

`bun run --cwd apps/landing deploy` builds and deploys from your machine, after `bunx wrangler login`.

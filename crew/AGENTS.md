# Crew AGENTS.md

## Where to edit

studio is our copy of artcraft-services (upstream: storytold/artcraft-services). In studio,
only edit `crew/` (this folder, the studio site's Worker) and the ModelEarth submodules in it
that the site serves at the root (listed in `crew/site-folders.json`).

Leave the rest of studio unchanged, including `automation/`, `support/`, the Rust backend,
the frontend, `script/` and the root config, so upstream changes merge cleanly. Read them as
needed (the webapp's styles, `automation/paths.yaml`), but make changes for the site in
`crew/` instead, such as webapp styles in `crew/css/studio.css` and page scripts in
`crew/src/site.ts`. The one exception is root `.gitmodules`, which changes only when a crew
submodule is added or removed, kept in alphabetical order.

## The studio site

One Cloudflare Worker serves all three on http://localhost:4201, and when deployed at
https://studio.model.earth:

| Path              | What it serves                                                           |
|-------------------|--------------------------------------------------------------------------|
| `/crew/`          | Crew pages: bids on GitHub issues, Stripe Connect payments and tips      |
| `/projects/`      | The projects hub (`crew/projects` submodule), with Bid and Payment links |
| `/localsite/`     | localsite (`crew/localsite` submodule), which the hub loads              |
| `/engine/`        | ModelEarth `engine` (`crew/engine` submodule)                            |
| `/keys/`          | ModelEarth `keys` (`crew/keys` submodule)                                |
| `/profile/`       | ModelEarth `profile` (`crew/profile` submodule)                          |
| `/project/`       | ModelEarth `project` (`crew/project` submodule)                          |
| `/realitystream/` | ModelEarth `realitystream` (`crew/realitystream` submodule)              |
| `/support/site/`  | Site config that localsite reads (`support/site` in studio)              |
| everything else   | The ArtCraft webapp                                                      |

Locally the Worker forwards webapp paths to the webapp's Vite dev server on 4202.
The Worker adds localsite's header and `crew/css/studio.css` to pages instead of editing the
webapp's files; see "Added to every page" in `crew/README.md`.
Deployed, the webapp is the built app copied into `crew/site`.

Env files stay outside the repo. `automation/paths.yaml` (not committed, created from
`automation/paths.example.yaml`) says where they are:

- `crew_env_file:` the crew settings (see `crew/.env.example`), including
  `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` for deploys
- `backend_env_file:` the ArtCraft API's local settings (see `crew/.env.backend.example`)
- `cloudflare_env_file:` optional, another env file to take those two Cloudflare keys from,
  such as the one CloudRoot uses for cloud.model.earth

Name only these keys in docs and code, never the folders they point to, since each
machine's `paths.yaml` can differ.

## Deploy

From the crew folder, `npm run deploy` publishes https://studio.model.earth. It creates the D1
database on the first run, applies its migrations, builds the webapp, assembles `crew/site`,
uploads the crew settings as Worker secrets (not `CREW_DEV_LOGIN` or the Stripe sandbox keys),
and attaches the custom domain. `npm run check` is read-only and lists what a deploy still needs.
A deploy publishes the live site, so confirm with the user before running it.
Details are in `crew/README.md`.

## Start commands

"Start Artcraft", "Start Studio" and "Start Crew" all start the combined site on 4201.
"Start Artcraft Backend" starts the API on 12345, only when requested.
Run each in the background, and wait until its port responds before opening a Brave tab.

### Studio 4201

1. In the studio folder, start the webapp dev server on 4202:

   ./automation/webapp-dev.sh

   It runs the same preflight as script/website/unix_frontend_webapp_dev.sh, then installs with
   `npm ci` (automation/frontend-install.sh) so frontend/package-lock.json stays unchanged,
   with `VITE_USE_LOCAL_API=true` so API calls go to the local backend on 12345.
   The first run takes a few minutes.

2. In the studio/crew folder, start the site on 4201:

   npm run dev

   It applies the local D1 migrations, then serves http://localhost:4201 with the crew pages at
   /crew/ and the hub at /projects/hub/. Run `npm install` there first if node_modules is missing,
   and `git submodule update --init crew/projects crew/localsite` from the studio folder if
   those folders are empty.

Open http://localhost:4201/ (webapp), http://localhost:4201/crew/ and
http://localhost:4201/projects/hub/. Don't also run script/website/unix_frontend_webapp_dev.sh,
which takes port 4201 for the webapp alone.

The marketing website (Next.js, port 3000) starts only when requested, with
./script/website/unix_frontend_website_dev.sh from the studio folder.

### Artcraft Backend 12345

Starts storyteller-web from the studio folder. Its local services must be running first:

- MySQL 8.4 (3306) and Redis (6379): `brew services start mysql@8.4` and `brew services start redis`
- Elasticsearch 8.19.25 (9200): `~/opt/elasticsearch-8.19.25/bin/elasticsearch -d -p ~/opt/elasticsearch-8.19.25/es.pid`
- SeaweedFS S3 storage (8333, plus 9333, 9340, 18888 and 12535): `nohup ~/opt/seaweedfs/start.sh > ~/opt/seaweedfs/weed.log 2>&1 &`

Then in the studio/crew folder, run:

node scripts/backend.mjs

Its keys and bucket settings are in the env file at `backend_env_file:` in
`automation/paths.yaml`, outside the repo (see `crew/.env.backend.example`). Don't look for or
keep them in the studio folder. `node scripts/backend.mjs --check` lists settings that are unset, by
name only. To set or change the path, run `node scripts/backend.mjs --env-file <path>` once.
The first run compiles the server, which takes several minutes.
Database migrations: `diesel migration run` (diesel is in ~/.cargo/bin).

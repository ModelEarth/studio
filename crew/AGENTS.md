# Crew AGENTS.md

## Where to edit

studio is our copy of artcraft-services (upstream: storytold/artcraft-services). In studio,
only edit `crew/` (this folder, the studio site's Worker), `automation/`, `support/` and the ModelEarth submodules in it that the site serves at the root (listed in `crew/site-folders.json`).

Leave the rest of studio unchanged, including the Rust backend,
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

## Pull

- **"pull"** or **"pull all"**: pull studio and every initialized submodule (listed in root `.gitmodules`: the ModelEarth repos in `crew/`).
- **"pull [name]"**: pull only that repo.

The script's first line, `git pull --ff-only`, pulls studio from `origin` (ModelEarth/studio). It doesn't merge `upstream` (storytold/artcraft-services); do that only when asked.

That updates the submodule commits studio records, but not the files checked out in each submodule, so the loop after it updates each submodule separately on its default branch (origin's HEAD on GitHub, usually `main`). Run from the studio folder; the loop uses `bash -c` since zsh doesn't split unquoted variables:

```bash
git pull --ff-only
bash -c '
for p in $(git config -f .gitmodules --get-regexp "^submodule\..*\.path$" | awk "{print \$2}"); do
  [ -e "$p/.git" ] || { echo "$p: not initialized"; continue; }
  [ -z "$(git -C "$p" status --porcelain)" ] || { echo "$p: uncommitted changes, skipped"; continue; }
  start=$(git -C "$p" rev-parse --short HEAD)
  git -C "$p" fetch -q origin || { echo "$p: fetch failed"; continue; }
  git -C "$p" remote set-head origin -a >/dev/null 2>&1
  def=$(git -C "$p" symbolic-ref --short -q refs/remotes/origin/HEAD); def=${def#origin/}; def=${def:-main}
  branch=$(git -C "$p" symbolic-ref --short -q HEAD)
  if [ -z "$branch" ]; then
    git -C "$p" merge-base --is-ancestor HEAD origin/$def || { echo "$p: detached HEAD has commits not on origin/$def, skipped"; continue; }
    git -C "$p" checkout -q $def
  elif [ "$branch" != "$def" ]; then
    echo "$p: on branch $branch, skipped"; continue
  fi
  git -C "$p" merge --ff-only -q origin/$def || { echo "$p: cannot fast-forward"; continue; }
  end=$(git -C "$p" rev-parse --short HEAD)
  [ "$start" != "$end" ] && echo "$p: $start -> $end ($(git -C "$p" rev-list --count $start..$end) commits)"
done
true'
git status --short
```

- Report each submodule that moved, using the commit checked out before the pull and the one after, as the script prints. Don't compare the local branch before and after: it's often older than the detached commit that was checked out.
- Report anything skipped or failed, and ask before resolving it. For a skipped detached HEAD or a failed fast-forward, merge rather than reset, so no local commits are lost.
- Afterwards, `git status` shows ` M crew/<submodule>` for each submodule now newer than the commit studio records. Don't commit those pointer updates unless asked.
- **Repository not found** on a fetch or pull usually means the wrong `gh` account is active. Run `gh auth status`, switch with `gh auth switch --user <account>` to the account for that repo's owner (ModelEarth for studio and its submodules), and retry.

## Deploy

From the crew folder, `npm run deploy` publishes https://studio.model.earth. It creates the D1
database on the first run, applies its migrations, builds the webapp, assembles `crew/site`,
uploads the crew settings as Worker secrets (not `CREW_DEV_LOGIN` or the Stripe sandbox keys),
and attaches the custom domain. `npm run check` is read-only and lists what a deploy still needs.
A deploy publishes the live site, so confirm with the user before running it.
Details are in `crew/README.md`.

### Rust backend on an Anthropic-hosted container

"Deploy to Claude" or "deploy the backend": from the automation folder, `npm run claude:check`
(read-only), then `npm run claude:deploy`. It starts a Claude Managed Agents session in a Linux
container hosted by Anthropic that clones studio from GitHub, builds `storyteller-web` and runs it
on 12345 inside the container (no public URL). It reads `ANTHROPIC_API_KEY` and `GITHUB_TOKEN`
from the env files in `automation/paths.yaml`. Each session costs money (capped by `--budget`), so
confirm with the user before running a deploy. Details are in `automation/README.md`.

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

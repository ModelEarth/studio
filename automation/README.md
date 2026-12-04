# Automation

Local helper scripts for the crew site. See `crew/AGENTS.md` for the start steps.

| File                  | What it does                                                                |
|-----------------------|-----------------------------------------------------------------------------|
| `paths.example.yaml`  | Default locations of env files kept outside the repo                        |
| `paths.yaml`          | Your locations (not committed), created from the example on first use       |
| `env-file.mjs`        | Finds an env file from `paths.yaml`, same rules as CloudRoot's              |
| `webapp-dev.sh`       | ArtCraft webapp dev server on 4202, behind the crew site on 4201            |
| `frontend-install.sh` | `npm ci` in frontend when its lockfile changed; never rewrites the lockfile |
| `claude-deploy.mjs`   | Deploys the Rust backend to a Linux container hosted by Anthropic           |
| `claude-deploy/`      | The deploy agent's instructions (`system.md`), task and grading rubric      |

`crew_env_file:` points to the crew env file outside the repo, and the optional
`cloudflare_env_file:` to another env file with `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID`. Give crew a different file once with `npm run dev -- --env-file <path>` in `crew`,
and `paths.yaml` remembers it.

## Deploy to an Anthropic-hosted container

`claude-deploy.mjs` uses Claude Managed Agents: Anthropic runs a Linux container for each deploy
session, clones studio from GitHub into `/workspace/studio`, and an agent there installs the Rust
toolchain, builds `storyteller-web` in release mode, starts MySQL and Redis, applies the
migrations and starts the API on port 12345. A grader checks the result against
`claude-deploy/rubric.md` and sends the agent back to fix gaps, up to three times.

Run from this folder (`npm install` once):

```bash
npm run claude:check
```

```bash
npm run claude:deploy
```

| Command                                                   | What it does                                                                     |
|-----------------------------------------------------------|----------------------------------------------------------------------------------|
| `npm run claude:check`                                    | Read-only: which keys were found, API and repo access, saved IDs                 |
| `npm run claude:setup`                                    | Creates the environment and agent, or updates them when their definitions change |
| `npm run claude:deploy`                                   | Starts a deploy session for `main` and streams it (runs setup first)             |
| `node claude-deploy.mjs --branch <name>`                  | Deploys another branch (`--commit <sha>` for one commit)                         |
| `node claude-deploy.mjs --budget 10`                      | Spend cap for the session in USD (default 5); it pauses at the cap               |
| `node claude-deploy.mjs --resume [id] --message "..."`    | Sends a follow-up to the last (or given) deploy session                          |

Keys, by name, from the env files in `paths.yaml` (first file that sets the key wins):

- `ANTHROPIC_API_KEY`: from `anthropic_env_file:` (optional), then `crew_env_file:`, then `cloudflare_env_file:`.
- `GITHUB_TOKEN`: from `crew_env_file:`, then the other two. studio is public, so the session clones
  without a token when none is set or GitHub rejects it. The token never enters the container:
  Anthropic's git proxy adds it.
- `ANTHROPIC_WORKSPACE_ID` (optional): makes the printed Console links open the right workspace
  when the API key isn't in the Default workspace.

No other key is sent. The API runs with placeholder values for the keys in
`crew/.env.backend.example`, so pages that call AI providers, Stripe or email won't work there.

Each run prints a Console link for watching the session live, and saves what the agent wrote to
`/mnt/session/outputs/` (`deploy-report.md`, `storyteller-web.log`) to `claude-runs/<session id>/`.
`claude-deploy.json` keeps the environment and agent IDs. Both stay out of git.

What to know before relying on it:

- The container isn't reachable from the internet: there's no public URL or open port. The
  deploy proves the backend builds and starts on Linux, and the session can be asked to run
  more (`--resume`). For https://studio.model.earth, use `npm run deploy` in `crew`.
- The container belongs to the session. Processes may not survive long idle periods; a new
  deploy starts from a fresh clone.
- Managed Agents is a beta API. A session bills Claude Opus 5.5 tokens plus container runtime,
  and its history stays in the Console until deleted. A release build of the workspace takes
  a while, so the first deploy may reach the $5 default cap; it then pauses with its work saved,
  and raising the cap in the Console lets it finish. Cost estimates are in `crew/host.md`.
- Change what the agent does by editing the files in `claude-deploy/`. The next run updates the
  agent to a new version; sessions already running keep the old one.

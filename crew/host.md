# Hosting the Rust backend: Claude vs. Grok Bot

What it costs to build and run studio's Rust API (`storyteller-web`) on an Anthropic-hosted Linux
container, compared with xAI's Grok Bot and the xAI API. Prices were checked on 2026-12-04; see
Sources at the end.

## The cap isn't a fee

`npm run claude:deploy` (in `automation`, see `automation/README.md`) sets a **spending cap** of $5 per
deploy session (`--budget 5`, lowered from $15). Nothing is charged up front, and a session that finishes early bills
only what it used. Claude Managed Agents has no setup or init fee. It bills two things:

| Line item       | Rate                                                          |
|-----------------|---------------------------------------------------------------|
| Session runtime | $0.08 per hour, only while the session is `running`           |
| Model tokens    | The model's normal API price (below); idle time costs nothing |

| Model (Claude)    | Input / MTok | Cached input / MTok | Output / MTok |
|-------------------|--------------|---------------------|---------------|
| Claude Opus 5.5   | $4.00        | $0.20               | $20.00        |
| Claude Sonnet 5.5 | $2.00        | $0.10               | $10.00        |
| Claude Haiku 5.5  | $0.10        | $0.01               | $0.50         |

Anthropic's own worked example, a one-hour Opus 5.5 session with 50k input and 15k output tokens,
comes to **$0.58**.

### What one studio deploy should cost

No deploy has run yet, so these figures are estimates. The first real run will print its cost
(`Cost so far:`) and show it in the Console.

| Part                                        | Estimate                    | Cost (Opus 5.5)    |
|---------------------------------------------|-----------------------------|--------------------|
| Runtime: release build, services, checks    | 1 to 2 hours                | $0.08 to $0.16     |
| Input tokens, mostly cached build logs      | 1M to 3M (about 80% cached) | $1.00 to $3.00     |
| Output tokens: commands and the report      | 30k to 100k                 | $0.60 to $2.00     |
| Grader passes (up to 3, part of the tokens) | included above              | included above     |
| **Total per deploy**                        |                             | **about $2 to $5** |

The same run on Claude Sonnet 5.5 would cost about half that. Most of the spend is tokens for
reading build output, not the container: runtime is about $0.08 to $0.16 of each deploy.

### Ways to spend less

- Keep the cap low. The default is $5 (`--budget 5`). At the cap the session pauses with its work
  saved, and raising the cap (`--budget 10`, or in the Console) lets it finish. It never overspends.
- Use Sonnet 5.5 instead of Opus 5.5 (`MODEL` in `automation/claude-deploy.mjs`): about half the token cost.
- One grader pass instead of up to three (`MAX_ITERATIONS`): fewer repeat checks.
- Redeploy in the same session with `--resume`. The toolchain and build cache are already
  there, so a rebuild reads far less output than a fresh one.

## Grok Bot (xAI)

Grok Bot is xAI's always-on agent, in beta since August 2026. Each user gets one persistent cloud
computer, with a browser, files and a terminal, that all their Bots share.

| Plan (The X Subscription) | Monthly | Includes Grok Bot | Usage                  |
|---------------------------|---------|-------------------|------------------------|
| Plus                      | $8      | No                |                        |
| Premium                   | $30     | Yes               | Weekly pool (4x Plus)  |
| Super                     | $100    | Yes               | Weekly pool (15x Plus) |
| Ultra                     | $200    | Yes               | Weekly pool (50x Plus) |

Older SuperGrok and Cursor Pro plans also include it. Past the weekly pool, prepaid credit or
on-demand usage covers more; xAI doesn't publish that rate. The monthly prices come from
third-party pricing pages: xAI's own Grok Bot docs list the plans without prices.

What that means for studio:

- **No API.** Grok Bot is driven from its app, Slack or X Chat. xAI documents no API for starting
  a Bot, so a script can't use `XAI_API_KEY` (or any key in our env files) to deploy with it the
  way `claude-deploy.mjs` uses `ANTHROPIC_API_KEY`. Each deploy would mean asking a Bot by hand.
- **Unknown machine.** xAI doesn't publish the cloud computer's OS, CPU, memory, disk, or whether it
  can keep a server running or expose a port. A release build of this Rust workspace needs a lot
  of memory and disk, so that has to be tested before relying on it.
- **Shared.** All of your Bots share one computer and one usage pool with Grok and Cursor, so a long
  Rust build uses the same allowance as everything else.
- **Fixed cost.** $30 a month whether you deploy or not. That beats Claude only with more than
  roughly 6 to 15 deploys a month (at $2 to $5 each), and only if the build fits in the weekly pool.

## xAI API

The xAI API has no container or hosting product. Its `code_execution` tool runs Python in a sandbox
at $5 per 1,000 calls. It can't install a Rust toolchain, build this workspace or keep a server
running. Its tokens are cheaper than Claude Opus 5.5 (Grok 4.7: $2.00 input, $0.50 cached, $6.00
output per million), but there's nowhere on xAI's API to run the build.

## Side by side

| Question                                  | Claude Managed Agents                 | Grok Bot                                 | xAI API      |
|-------------------------------------------|---------------------------------------|------------------------------------------|--------------|
| Up-front or monthly fee                   | None                                  | $30/month (Premium) or more              | None         |
| Cost per deploy                           | About $2 to $5 (Opus), less on Sonnet | Inside the weekly pool                   | Not possible |
| Linux machine that can build Rust         | Yes, a container per session          | Probably; specs not published            | No           |
| Scripted with keys from our env files     | Yes (`ANTHROPIC_API_KEY`)             | No API                                   | No hosting   |
| Spending cap per run                      | Yes (`--budget`)                      | Monthly on-demand limit                  | n/a          |
| Keeps the server running between sessions | No                                    | Persistent computer; servers unconfirmed | No           |
| Public URL for the API                    | No                                    | Not documented                           | No           |

Neither one hosts the API publicly. To serve `storyteller-web` on the internet around the clock, an
ordinary Linux server or a container host is the right tool. Claude or Grok can then be used only
to build and check each release.

## Recommendation

Keep Claude Managed Agents for scripted deploys, now capped at $5. A deploy should cost a few
dollars, and the cap only limits a run that goes wrong. Grok Bot pays off only for many
manual deploys a month, and it can't be automated from this repo.

## Sources

- [Claude pricing: Managed Agents, models](https://platform.claude.com/docs/en/about-claude/pricing)
- [xAI API pricing](https://docs.grok.com/developers/pricing)
- [Grok Bot FAQ (xAI)](https://docs.grok.com/grok-bot/faq)
- [Introducing Grok Bot (xAI)](https://x.ai/news/introducing-grok-bot)
- [Grok pricing, plans and country prices, Dec 2026 (CostGoat)](https://costgoat.com/pricing/grok)
- [Grok Premium pricing 2026 (AIonX)](https://aionx.co/ai-comparisons/grok-premium-pricing/)

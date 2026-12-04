// Deploys studio's Rust backend to a Linux container hosted by Anthropic (Claude Managed Agents).
//
// node claude-deploy.mjs --check                 read-only: keys, API access, repo access, saved IDs
// node claude-deploy.mjs --setup                 create or update the environment and agent
// node claude-deploy.mjs [options]               deploy: start a session that builds and runs the backend
// node claude-deploy.mjs --resume [session_id] --message "..."   send a follow-up to a deploy session
//
// Options: --branch <name> (default main), --commit <sha>, --repo <github url>, --budget <USD> (default 15)
//
// Keys come from the env files named in paths.yaml, never from the repo:
// ANTHROPIC_API_KEY from anthropic_env_file:, crew_env_file: or cloudflare_env_file: (first one set),
// GITHUB_TOKEN from crew_env_file:, anthropic_env_file: or cloudflare_env_file:.
// ANTHROPIC_WORKSPACE_ID (optional) makes the Console links point at a workspace other than Default.
// IDs and run results stay in this folder: claude-deploy.json and claude-runs/ (not committed).

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import Anthropic from "@anthropic-ai/sdk";
import { AUTOMATION_DIR, fail, readEnv, readPathSetting } from "./env-file.mjs";

const DEFINITIONS_DIR = join(AUTOMATION_DIR, "claude-deploy");
const STATE_FILE = join(AUTOMATION_DIR, "claude-deploy.json");
const RUNS_DIR = join(AUTOMATION_DIR, "claude-runs");
const DEFAULT_REPO = "https://github.com/ModelEarth/studio";
const MOUNT_PATH = "/workspace/studio";
const MODEL = { id: "claude-opus-5-5", effort: "high" };
const DEFAULT_BUDGET_USD = 15;
const MAX_ITERATIONS = 3;
const KEY_SOURCES = {
  ANTHROPIC_API_KEY: ["anthropic_env_file", "crew_env_file", "cloudflare_env_file"],
  ANTHROPIC_WORKSPACE_ID: ["anthropic_env_file", "crew_env_file", "cloudflare_env_file"],
  GITHUB_TOKEN: ["crew_env_file", "anthropic_env_file", "cloudflare_env_file"],
};

const ENVIRONMENT = {
  name: "studio-deploy",
  description: "Linux container that builds and runs the studio Rust backend (storyteller-web).",
  config: {
    type: "cloud",
    networking: {
      type: "limited",
      allow_package_managers: true,
      allow_mcp_servers: false,
      allowed_hosts: [
        "sh.rustup.rs",
        "static.rust-lang.org",
        "crates.io",
        "index.crates.io",
        "static.crates.io",
        "github.com",
        "codeload.github.com",
        "objects.githubusercontent.com",
        "archive.ubuntu.com",
        "security.ubuntu.com",
        "deb.debian.org",
      ],
    },
    packages: {
      type: "packages",
      apt: [
        "build-essential",
        "cmake",
        "curl",
        "ffmpeg",
        "fontconfig",
        "git",
        "libclang-dev",
        "libfontconfig1-dev",
        "libssl-dev",
        "pkg-config",
      ],
    },
  },
};

const AGENT = {
  name: "Studio deploy",
  description: "Builds studio's Rust backend in a cloud container and leaves storyteller-web running on 12345.",
  model: MODEL,
  system: readDefinition("system.md"),
  tools: [
    {
      type: "agent_toolset_20260401",
      default_config: { enabled: true, permission_policy: { type: "auto" } },
      configs: [
        { name: "web_fetch", enabled: false },
        { name: "web_search", enabled: false },
      ],
    },
  ],
};

const args = parseArgs(process.argv.slice(2));

try {
  if (args.check) await check();
  else if (args.setup) await setup(client());
  else if (args.resume !== undefined) await resume();
  else await deploy();
} catch (err) {
  if (err instanceof Anthropic.APIError) fail(`Anthropic API ${err.status ?? ""}: ${err.message}`);
  throw err;
}

async function check() {
  let ok = true;
  const anthropic = findKey("ANTHROPIC_API_KEY");
  console.log(`ANTHROPIC_API_KEY: ${anthropic.value ? `set (from ${anthropic.source})` : "not set"}`);
  if (anthropic.value) {
    try {
      await client().beta.environments.list({ limit: 1 });
      console.log("  Managed Agents API: reachable with this key");
    } catch (err) {
      ok = false;
      console.log(`  Managed Agents API: ${err.status ?? ""} ${err.message}`);
    }
  } else ok = false;

  const repo = repoParts(args.repo);
  const github = await githubAccess(repo);
  console.log(`GITHUB_TOKEN: ${github.summary}`);
  if (!github.cloneable) ok = false;

  const state = readState();
  console.log(`Environment: ${state.environment_id ?? "not created yet (--setup or a deploy creates it)"}`);
  console.log(`Agent: ${state.agent_id ? `${state.agent_id} v${state.agent_version}` : "not created yet"}`);
  if (state.environment_id && definitionHash(ENVIRONMENT) !== state.environment_hash) console.log("  Environment definition changed: the next deploy updates it.");
  if (state.agent_id && definitionHash(AGENT) !== state.agent_hash) console.log("  Agent definition changed: the next deploy updates it.");
  if (state.last_session_id) console.log(`Last session: ${state.last_session_id}`);
  console.log(ok ? "Ready to deploy." : "Not ready: fix the items above.");
  process.exitCode = ok ? 0 : 1;
}

async function setup(anthropic) {
  const state = readState();

  const environmentHash = definitionHash(ENVIRONMENT);
  const environment = await usable(() => anthropic.beta.environments.retrieve(state.environment_id), state.environment_id);
  if (!environment) {
    const created = await anthropic.beta.environments.create(ENVIRONMENT);
    Object.assign(state, { environment_id: created.id, environment_hash: environmentHash });
    console.log(`Created environment ${created.id}`);
  } else if (state.environment_hash !== environmentHash) {
    await anthropic.beta.environments.update(environment.id, ENVIRONMENT);
    state.environment_hash = environmentHash;
    console.log(`Updated environment ${environment.id}`);
  }

  const agentHash = definitionHash(AGENT);
  const agent = await usable(() => anthropic.beta.agents.retrieve(state.agent_id), state.agent_id);
  if (!agent) {
    const created = await anthropic.beta.agents.create(AGENT);
    Object.assign(state, { agent_id: created.id, agent_version: created.version, agent_hash: agentHash });
    console.log(`Created agent ${created.id} v${created.version}`);
  } else if (state.agent_hash !== agentHash) {
    const updated = await anthropic.beta.agents.update(agent.id, { ...AGENT, version: agent.version });
    Object.assign(state, { agent_version: updated.version, agent_hash: agentHash });
    console.log(`Updated agent ${agent.id} to v${updated.version}`);
  } else {
    state.agent_version = agent.version;
  }

  writeState(state);
  console.log(`Environment ${state.environment_id}, agent ${state.agent_id} v${state.agent_version}`);
  return state;
}

async function deploy() {
  const anthropic = client();
  const state = await setup(anthropic);
  const repo = repoParts(args.repo);
  const github = await githubAccess(repo);
  console.log(`GITHUB_TOKEN: ${github.summary}`);
  if (!github.cloneable) fail(`can't clone ${repo.url}.`);

  const budgetUsd = Number(args.budget ?? DEFAULT_BUDGET_USD);
  if (!(budgetUsd > 0)) fail("--budget needs a dollar amount above 0.");
  const checkout = args.commit ? { type: "commit", sha: args.commit } : { type: "branch", name: args.branch ?? "main" };
  const label = args.commit ? args.commit.slice(0, 12) : checkout.name;

  const session = await anthropic.beta.sessions.create({
    agent: { type: "agent", id: state.agent_id, version: state.agent_version },
    environment_id: state.environment_id,
    title: `Deploy ${repo.owner}/${repo.name} ${label}`,
    metadata: { repo: `${repo.owner}/${repo.name}`, ref: label },
    budget: { type: "limit", max_list_cost: { amount: String(Math.round(budgetUsd * 100)), currency: "USD" } },
    resources: [
      {
        type: "github_repository",
        url: repo.url,
        mount_path: MOUNT_PATH,
        checkout,
        ...(github.useToken ? { authorization_token: github.token } : {}),
      },
    ],
    initial_events: [
      {
        type: "user.define_outcome",
        description: readDefinition("task.md"),
        rubric: { type: "text", content: readDefinition("rubric.md") },
        max_iterations: MAX_ITERATIONS,
      },
    ],
  });

  state.last_session_id = session.id;
  writeState(state);
  console.log(`Session ${session.id} (${session.status}), budget $${budgetUsd}`);
  console.log(`Watch it: ${consoleLink(session.id)}`);
  await follow(anthropic, session.id);
}

async function resume() {
  const anthropic = client();
  const sessionId = args.resume || readState().last_session_id;
  if (!sessionId) fail("no session to resume: pass --resume <session_id>.");
  if (!args.message) fail('--resume needs --message "..." with what to do next.');
  console.log(`Session ${sessionId}: ${consoleLink(sessionId)}`);
  await anthropic.beta.sessions.events.send(sessionId, {
    events: [{ type: "user.message", content: [{ type: "text", text: args.message }] }],
  });
  await follow(anthropic, sessionId);
}

// Streams the session until it stops, reconnecting with the event history so nothing is missed,
// then saves the files the agent wrote to /mnt/session/outputs/.
async function follow(anthropic, sessionId) {
  const seen = new Set();
  const confirmed = new Set();
  let finalIdle;
  for (let attempt = 0; attempt < 6 && !finalIdle; attempt++) {
    try {
      const stream = await anthropic.beta.sessions.events.stream(sessionId);
      const history = [];
      for await (const event of anthropic.beta.sessions.events.list(sessionId)) history.push(event);
      for (const event of history) if (event.type === "user.tool_confirmation") confirmed.add(event.tool_use_id);
      const pending = history.filter((event) => !seen.has(event.id));
      for (const event of pending) {
        seen.add(event.id);
        await handle(anthropic, sessionId, event, confirmed);
      }
      finalIdle = pending.findLast((event) => isFinal(event));
      if (finalIdle && !stillStopped(history, finalIdle)) finalIdle = undefined;
      if (finalIdle) break;
      for await (const event of stream) {
        if (!seen.has(event.id)) {
          seen.add(event.id);
          await handle(anthropic, sessionId, event, confirmed);
        }
        if (isFinal(event)) {
          finalIdle = event;
          break;
        }
      }
    } catch (err) {
      if (err instanceof Anthropic.APIError && err.status && err.status < 500 && err.status !== 408 && err.status !== 429) throw err;
      console.log(`\n[stream dropped: ${err.message}; reconnecting]`);
      await sleep(2000 * (attempt + 1));
    }
  }
  if (!finalIdle) fail(`lost the event stream. The session keeps running: ${consoleLink(sessionId)}`);

  const session = await anthropic.beta.sessions.retrieve(sessionId);
  console.log(`\nSession ${session.status}: ${stopText(finalIdle)}`);
  for (const evaluation of session.outcome_evaluations ?? []) console.log(`Outcome ${evaluation.outcome_id}: ${evaluation.result}`);
  if (session.usage?.list_cost) console.log(`Cost so far: $${(Number(session.usage.list_cost.amount) / 100).toFixed(2)}`);
  if (finalIdle.stop_reason?.type === "budget_reached") console.log("Stopped at its budget. Raise it in the Console to let it finish.");
  await saveOutputs(anthropic, sessionId);
  console.log(`Follow up: node claude-deploy.mjs --resume ${sessionId} --message "..."`);
}

async function handle(anthropic, sessionId, event, confirmed) {
  switch (event.type) {
    case "agent.message":
      for (const block of event.content) if (block.type === "text") process.stdout.write(`\n${block.text}\n`);
      break;
    case "agent.tool_use":
    case "agent.mcp_tool_use":
      console.log(`  > ${event.name}: ${summarize(event.input)}`);
      if (event.evaluated_permission === "ask" && !confirmed.has(event.id)) await confirm(anthropic, sessionId, event, confirmed);
      break;
    case "user.tool_confirmation":
      confirmed.add(event.tool_use_id);
      break;
    case "span.outcome_evaluation_end":
      console.log(`\n[grader, iteration ${event.iteration + 1}: ${event.result}] ${event.explanation ?? ""}`);
      break;
    case "session.error":
      console.log(`\n[session error] ${JSON.stringify(event.error ?? event)}`);
      break;
    case "session.status_rescheduled":
      console.log("\n[session rescheduling after a retryable error]");
      break;
  }
}

// A call the server couldn't judge under the auto policy waits for a person. In a terminal this
// asks; anywhere else it's denied.
async function confirm(anthropic, sessionId, event, confirmed) {
  confirmed.add(event.id);
  let allow = false;
  if (process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    allow = /^y(es)?$/i.test((await rl.question(`  Allow this ${event.name} call? [y/N] `)).trim());
    rl.close();
  }
  await anthropic.beta.sessions.events.send(sessionId, {
    events: [
      allow
        ? { type: "user.tool_confirmation", tool_use_id: event.id, result: "allow" }
        : { type: "user.tool_confirmation", tool_use_id: event.id, result: "deny", deny_message: "Not approved by the person running the deploy. Find another way or report it." },
    ],
  });
  console.log(`  ${allow ? "allowed" : "denied"}`);
}

async function saveOutputs(anthropic, sessionId) {
  const dir = join(RUNS_DIR, sessionId);
  for (let attempt = 0; attempt < 4; attempt++) {
    const files = [];
    for await (const file of anthropic.beta.files.list({ scope_id: sessionId, betas: ["managed-agents-2026-04-01"] })) files.push(file);
    if (files.length) {
      mkdirSync(dir, { recursive: true });
      for (const file of files) {
        const response = await anthropic.beta.files.download(file.id);
        writeFileSync(join(dir, file.filename), Buffer.from(await response.arrayBuffer()));
        console.log(`Saved ${join("claude-runs", sessionId, file.filename)}`);
      }
      return;
    }
    await sleep(2000);
  }
  console.log("The session wrote no output files yet.");
}

function isFinal(event) {
  if (event.type === "session.status_terminated") return true;
  return event.type === "session.status_idle" && event.stop_reason?.type !== "requires_action";
}

// From history, a final idle only counts if no newer work started after it (a resumed session).
function stillStopped(history, idle) {
  const after = history.slice(history.indexOf(idle) + 1);
  return !after.some((event) => event.type === "session.status_running" || event.type?.startsWith("user."));
}

function stopText(event) {
  if (event.type === "session.status_terminated") return "terminated";
  return event.stop_reason?.type ?? "idle";
}

function summarize(input) {
  const text = typeof input?.command === "string" ? input.command : JSON.stringify(input ?? {});
  const line = text.split("\n")[0];
  return line.length > 160 ? `${line.slice(0, 157)}...` : line;
}

async function githubAccess(repo) {
  const github = findKey("GITHUB_TOKEN");
  const api = `https://api.github.com/repos/${repo.owner}/${repo.name}`;
  const headers = { Accept: "application/vnd.github+json", "User-Agent": "studio-automation" };
  const anonymous = await fetch(api, { headers }).then((r) => r.status).catch(() => 0);
  if (!github.value) {
    return anonymous === 200
      ? { cloneable: true, useToken: false, summary: `not set; ${repo.owner}/${repo.name} is public, so the session clones it without a token` }
      : { cloneable: false, useToken: false, summary: `not set, and ${repo.owner}/${repo.name} isn't public` };
  }
  const status = await fetch(api, { headers: { ...headers, Authorization: `Bearer ${github.value}` } }).then((r) => r.status).catch(() => 0);
  if (status === 200) return { cloneable: true, useToken: true, token: github.value, summary: `set (from ${github.source}), can read ${repo.owner}/${repo.name}` };
  if (anonymous === 200) {
    return { cloneable: true, useToken: false, summary: `set (from ${github.source}) but GitHub answered ${status}, so it's not used; ${repo.owner}/${repo.name} is public and is cloned without it. Replace the token to push or read private repos.` };
  }
  return { cloneable: false, useToken: false, summary: `set (from ${github.source}) but GitHub answered ${status} for ${repo.owner}/${repo.name}` };
}

function client() {
  const key = findKey("ANTHROPIC_API_KEY");
  if (!key.value) fail(`ANTHROPIC_API_KEY isn't set in the env files at ${KEY_SOURCES.ANTHROPIC_API_KEY.join(", ")} in paths.yaml.`);
  return new Anthropic({ apiKey: key.value });
}

// The first env file (by paths.yaml key) that sets the key wins; the shell environment is the fallback.
function findKey(key) {
  for (const pathKey of KEY_SOURCES[key]) {
    const setting = readPathSetting(pathKey);
    if (!setting) continue;
    const file = isAbsolute(setting) ? setting : resolve(AUTOMATION_DIR, setting);
    if (!existsSync(file)) continue;
    const value = readEnv(file, key);
    if (value) return { value, source: `${pathKey}:` };
  }
  if (process.env[key]) return { value: process.env[key], source: "the shell environment" };
  return { value: "" };
}

async function usable(retrieve, id) {
  if (!id) return null;
  try {
    const resource = await retrieve();
    return resource.archived_at ? null : resource;
  } catch (err) {
    if (err instanceof Anthropic.NotFoundError) return null;
    throw err;
  }
}

function consoleLink(sessionId) {
  const workspace = findKey("ANTHROPIC_WORKSPACE_ID").value || "default";
  return `https://platform.claude.com/workspaces/${workspace}/sessions/${sessionId}`;
}

function repoParts(url = DEFAULT_REPO) {
  const match = url.match(/github\.com[/:]([^/]+)\/([^/.]+?)(\.git)?\/?$/);
  if (!match) fail(`${url} isn't a GitHub repository URL.`);
  return { owner: match[1], name: match[2], url: `https://github.com/${match[1]}/${match[2]}` };
}

function readDefinition(name) {
  return readFileSync(join(DEFINITIONS_DIR, name), "utf8").trim();
}

function definitionHash(definition) {
  return createHash("sha256").update(JSON.stringify(definition)).digest("hex").slice(0, 16);
}

function readState() {
  return existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : {};
}

function writeState(state) {
  writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
}

function parseArgs(argv) {
  const options = {};
  const valued = new Set(["branch", "commit", "repo", "budget", "message"]);
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, "");
    if (name === "check" || name === "setup") options[name] = true;
    else if (name === "resume") options.resume = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "";
    else if (valued.has(name)) {
      if (argv[i + 1] === undefined) fail(`--${name} needs a value.`);
      options[name] = argv[++i];
    } else fail(`unknown option ${argv[i]}. See the top of claude-deploy.mjs.`);
  }
  return options;
}

function sleep(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

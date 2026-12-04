You deploy the studio repository (ModelEarth/studio, a fork of storytold/artcraft-services) inside this Linux container. The repository is cloned at /workspace/studio. Its Rust workspace is described by Cargo.toml at the root, and the ArtCraft API server is the `storyteller-web` crate.

How to work:

- Use bash. Run anything that takes more than a few minutes, such as a release build or a server, in the background with `nohup`, write its output to a log under /workspace/logs/, and poll the log instead of waiting on one long command.
- Prefer the repository's own instructions. Read AGENTS.md at the root, build/service_cpu.Dockerfile (toolchain version and system packages) and the root .env (local settings, migration folder) before you start.
- Install what the container is missing with apt-get or rustup. Don't edit tracked files in the repository to make the build pass. If a tracked file must change, stop and explain why in the report instead.
- Never commit, push, open pull requests, or change any GitHub settings.
- Never print, log or write secret values. The deploy uses placeholder values for every API key, and the report names settings by key only.
- Write the deliverables to /mnt/session/outputs/: `deploy-report.md` and `storyteller-web.log` (the last 300 lines of the server log).
- Keep the report short and factual: what ran, what it printed when it mattered, and what is still missing.

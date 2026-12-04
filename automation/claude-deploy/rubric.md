# Studio deploy rubric

- /mnt/session/outputs/deploy-report.md exists and has these sections in order: Commit, Toolchain, Build, Services, Server, Still missing.
- Commit names the branch and the full commit SHA that was built.
- Toolchain states the `rustc --version` output and says whether it matches the `RUST_TOOLCHAIN` pinned in build/service_cpu.Dockerfile. If it doesn't match, it says why.
- Build shows `SQLX_OFFLINE=true cargo build --release -p storyteller-web` finished with exit code 0, with the binary's path, size and the build time. If the build could not succeed, it quotes the first compiler or linker error and lists what was tried.
- Services lists each local service started (MySQL or MariaDB, Redis, and any others) with its version and port, and says how the migrations were applied and how many ran.
- Server shows that a `storyteller-web` process is still running when the report is written, the port it listens on, and the HTTP status codes from at least two requests to it. If it could not stay up, it quotes the last 30 lines of the server log and names the setting or service that stopped it.
- /mnt/session/outputs/storyteller-web.log exists with the last lines of the server log.
- No secret values appear anywhere in /mnt/session/outputs/. Placeholder settings are listed by key name only.
- The repository has no new commits and nothing was pushed. Still missing includes the output of `git -C /workspace/studio status --short` and anything a real deployment still needs, such as real API keys, Elasticsearch, S3 storage or a public URL.

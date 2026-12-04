Deploy the studio Rust backend in this container and leave the ArtCraft API (`storyteller-web`) running on port 12345.

1. Record the checked-out branch and commit (`git -C /workspace/studio rev-parse HEAD`).
2. Install the Rust toolchain that build/service_cpu.Dockerfile pins (its `RUST_TOOLCHAIN` argument) with rustup, plus the system packages that Dockerfile installs for the build, if any are missing.
3. Build the server: `SQLX_OFFLINE=true cargo build --release -p storyteller-web` from /workspace/studio. Run it in the background with a log, since it takes a long time. If it fails, read the first error, fix the environment (a missing system library, toolchain or setting) and build again.
4. Start the local services the server needs: MySQL 8 (MariaDB if MySQL isn't installable) and Redis. Create the database that the root .env's `DATABASE_URL` names, with that user and password, and apply the SQL migrations from the folder that `MIGRATION_DIRECTORY` names (diesel CLI or the `up.sql` files in order with the mysql client, whichever is quicker).
5. Start the release binary from /workspace/studio in the background, with `SQLX_OFFLINE=true`, the root .env loaded, and a placeholder value such as `unused` for every key listed in crew/.env.backend.example. Elasticsearch and S3 storage are optional: if the server refuses to start without one, try the lightest fix (for example a local single-node instance), and if that isn't possible, report exactly which setting or service blocks startup.
6. Check that the server answers: `curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:12345/` and one API path you find in the server's routes. Leave the server running.
7. Write /mnt/session/outputs/deploy-report.md and /mnt/session/outputs/storyteller-web.log as the rubric describes.

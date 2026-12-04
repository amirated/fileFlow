# FileFlow

Upload images, resize or convert them, and download the results. V1 covers image resizing and
format conversion (JPEG, PNG, WebP, AVIF).

The architecture and milestone plan live in the project's plan document. This repository is built
milestone by milestone; see [docs/local-dev.md](docs/local-dev.md) to run it.

## Layout

| Path                 | What it is                                                           |
| -------------------- | -------------------------------------------------------------------- |
| `apps/api`           | Public Fastify API (Cloud Run `fileflow-api`)                        |
| `apps/worker`        | Private image worker called by Cloud Tasks (`fileflow-image-worker`) |
| `packages/platform`  | Shared runtime pieces: config loading, logging, HTTP server defaults |
| `docker-compose.yml` | Local Postgres and a Cloud Storage emulator                          |

## Common commands

```sh
npm ci            # install
npm run check     # typecheck + lint + format check
npm test          # unit tests
npm run test:integration # Postgres tests (docker compose up -d postgres first)
npm run db:migrate # apply migrations to DATABASE_URL
npm run build     # compile every package to dist/
npm run dev:api   # API on :8080 with reload
npm run dev:worker # worker on :8081 with reload
```

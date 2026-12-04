# Local development

## Prerequisites

- Node.js 22.12 or newer (`nvm use` reads `.nvmrc`)
- npm 10 or newer (ships with Node)
- Docker Desktop, for Postgres and the Cloud Storage emulator (needed from Milestone 2)

## First run

```sh
npm ci
cp .env.example .env
npm run check
npm test
```

## Running the services

```sh
docker compose up -d      # Postgres on :5432, Cloud Storage emulator on :4443
npm run dev:api           # http://localhost:8080/healthz
npm run dev:worker        # http://localhost:8081/healthz
```

Both services reload on save. In development they import the other workspace packages straight
from TypeScript source (the `@fileflow/source` export condition), so no build step is needed.
`npm run build` compiles everything to `dist/`, which is what production runs.

## Configuration

Each service validates its environment at startup and exits listing every missing or invalid
setting. `.env` at the repository root is loaded automatically in development if it exists.
Settings shared by all services:

| Variable     | Default       | Notes                                             |
| ------------ | ------------- | ------------------------------------------------- |
| `NODE_ENV`   | `development` | `development`, `test` or `production`             |
| `PORT`       | `8080`        | The worker's dev script defaults to `8081`        |
| `HOST`       | `0.0.0.0`     |                                                   |
| `LOG_LEVEL`  | `info`        | pino levels, or `silent`                          |
| `K_REVISION` | `local`       | Set by Cloud Run; reported by `/healthz` and logs |

## Logs

Logs are one JSON object per line with `severity`, `message`, `service` and `requestId`, the
format Cloud Logging reads natively. Pipe through `npx pino-pretty` locally if you prefer.

## Request IDs

Every response carries `x-request-id`. A well-formed incoming `x-request-id` is reused, so one ID
follows a request across services; anything else is replaced with a fresh UUID.

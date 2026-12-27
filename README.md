# TaskFlow Next.js Frontend

Standalone Next.js App Router frontend for the [TaskFlow](https://github.com/stefanf81/taskflow-enterprise) barbershop booking platform. It provides 1:1 feature parity with the Angular web client and connects to the existing Spring Boot backend via a same-origin `/api/*` proxy (including live SSE streaming).

## Architecture

- **Framework**: Next.js 16 (App Router, React 19, TypeScript strict, Tailwind CSS v4, `output: 'standalone'`)
- **Same-origin API & SSE Proxy**:
  - `src/app/api/v1/appointments/events/route.ts` streams admin SSE events directly from `${BACKEND_URL}/api/v1/appointments/events` with buffering disabled.
  - `src/app/api/[...path]/route.ts` proxies all other `/api/*` requests to `${BACKEND_URL}` while preserving multiple `Set-Cookie` headers (`access_token`, refresh token, `taskflow_session`, `XSRF-TOKEN`).
  - In production behind an Ingress/reverse proxy, `/api/*` may optionally be routed directly to the Spring Boot service without any frontend code changes.
- **Vendored Contracts**:
  - `packages/domain` (`@taskflow/domain`), `packages/schemas` (`@taskflow/schemas`), `packages/theme` (`@taskflow/theme`), and `contracts/openapi.json` are vendored read-only from `stefanf81/taskflow-enterprise` at the commit recorded in `contracts/UPSTREAM_COMMIT`.
  - Sync from a local upstream checkout with:
    ```bash
    TASKFLOW_UPSTREAM_DIR=/path/to/taskflow-enterprise npm run contract:sync
    npm run theme:build && npm run test:all
    ```

## Quick Start (Local Development)

1. Start the Spring Boot backend (default `http://127.0.0.1:8080`), e.g. `./gradlew bootRun` in `taskflow-enterprise`.
2. Copy `.env.example` to `.env.local` if you want to override `BACKEND_URL`.
3. Install dependencies and run the dev server:
   ```bash
   npm ci
   npm run dev
   ```
   Open `http://127.0.0.1:3000`. Default dev admin credentials are `admin` / `admin-password`.

## Commands

```bash
npm run dev             # Next.js dev server on http://127.0.0.1:3000
npm run lint            # Theme contrast check + ESLint + TypeScript + Prettier
npm run test:all        # Domain + theme + app Vitest unit & contract parity suites
npm run build           # Production standalone build
npm run e2e             # Playwright E2E + axe-core WCAG AA + CSP tests
npm run contract:check  # Verify vendored contract integrity
npm run theme:build     # Regenerate src/theme/tokens.generated.css from tokens.json
npm run verify:all      # Full local verification (contracts, lint, tests, build)
```

## Docker

- **Connect to a locally running backend** (`http://localhost:8080`):
  ```bash
  docker compose up --build
  ```
- **Self-contained full stack** (pulls `ghcr.io/stefanf81/taskflow-backend:latest` + Postgres + Redis):
  ```bash
  BACKEND_URL=http://backend:8080 docker compose --profile full-stack up --build
  ```
- **Production image** (no `HEALTHCHECK`, non-root user, read-only rootfs compatible):
  ```bash
  docker build --target prod -t ghcr.io/stefanf81/taskflow-nextjs:latest .
  ```

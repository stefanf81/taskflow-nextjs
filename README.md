# TaskFlow Next.js Frontend

Standalone Next.js App Router frontend for the [TaskFlow](https://github.com/stefanf81/taskflow-enterprise) barbershop booking platform. Connects to the existing Spring Boot backend via a same-origin `/api/*` proxy (including live SSE streaming).

## Architecture

- **Framework**: Next.js 16 (App Router, React 19, TypeScript strict, Tailwind CSS v4, `output: 'standalone'`)
- **Same-origin API & SSE Proxy**:
  - `src/app/api/v1/appointments/events/route.ts` streams admin SSE events directly from `${BACKEND_URL}/api/v1/appointments/events` with buffering disabled.
  - `src/app/api/[...path]/route.ts` proxies all other `/api/*` requests to `${BACKEND_URL}`, strips spoofed client forwarding headers unless `TRUST_PROXY=true`, normalizes same-origin `Origin` headers (while forwarding cross-origin `Origin` headers intact for Spring CORS enforcement), enforces a 64 KiB body limit, and preserves multiple `Set-Cookie` headers (`access_token`, refresh token, `taskflow_session`, `XSRF-TOKEN`).
  - In production behind an Ingress/reverse proxy, `/api/*` may optionally be routed directly to the Spring Boot service without any frontend code changes.
- **Security Headers & Nonce CSP**:
  - `src/proxy.ts` emits a per-request cryptographic nonce CSP (`script-src 'self' 'nonce-…' 'strict-dynamic'`, `style-src 'self' 'nonce-…'`, no `'unsafe-inline'`) and `Cache-Control: no-store` on `/admin/*` and `/customer/*`.
- **Privacy-First Client Telemetry**:
  - Disabled by default; set `NEXT_PUBLIC_TELEMETRY_SAMPLE_RATE` in `(0, 1]` to send anonymous Web Vitals (`FCP`, `LCP`, `CLS`) and error counts to `/api/v1/telemetry` without URLs, cookies, or PII.
- **Vendored Contracts**:
  - `packages/domain` (`@taskflow/domain`), `packages/schemas` (`@taskflow/schemas`), `packages/theme` (`@taskflow/theme`), and `contracts/openapi.json` are vendored read-only from `stefanf81/taskflow-enterprise` at the commit recorded in `contracts/UPSTREAM_COMMIT` and SHA-256 verified against `contracts/CHECKSUMS.json`.
  - Sync from a local upstream checkout with:
    ```bash
    TASKFLOW_UPSTREAM_DIR=/path/to/taskflow-enterprise npm run contract:sync
    npm run theme:build && npm run test:all
    ```

## Quick Start (Local Development)

1. Start the Spring Boot backend (default `http://127.0.0.1:8080`), e.g. `./gradlew bootRun` in `taskflow-enterprise`.
2. Copy `.env.example` to `.env.local` if you need to override `BACKEND_URL`, `NEXT_PUBLIC_SITE_URL`, or `TRUST_PROXY`.
3. Install dependencies and start the dev server:
   ```bash
   npm ci
   npm run dev
   ```
4. Open `http://localhost:3000`.

## Full-Stack Docker Compose (Disposable Local Dev)

```bash
# Next.js container pointing at a locally running Spring Boot backend
docker compose up --build

# Self-contained PostgreSQL + Redis + Spring Boot + Next.js stack (local dev defaults only)
BACKEND_URL=http://backend:8080 docker compose --profile full-stack up --build
```

## Verification Commands

```bash
npm run contract:check   # Verify vendored contract integrity & SHA-256 checksums
npm run lint             # Theme sync + contrast, ESLint, tsc, Prettier check
npm run test:all         # Domain, theme, schema parity, unit & React component tests
npm run build            # Production Next.js standalone build
npm run e2e              # Playwright E2E, strict CSP & WCAG 2.1 AA checks
npm run verify:all       # contract:check + lint + test:all + build
```

## Release Publication

Container images are published manually via `.github/workflows/pushdockerimage.yml` (`workflow_dispatch`):

1. Validates the release tag and runs `npm run verify:all`.
2. Builds the multi-arch `prod` target (`linux/amd64`, `linux/arm64`) and pushes only to a temporary `:<tag>-scan` staging tag.
3. Scans the exact pushed digest with Trivy (`CRITICAL,HIGH`, `ignore-unfixed: true`, hard gate).
4. Attests provenance and promotes that exact verified digest to `:<tag>` (and `:latest` only for scanned builds from `main`).

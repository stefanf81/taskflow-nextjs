# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

FROM --platform=$BUILDPLATFORM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS deps
WORKDIR /app

COPY package.json package-lock.json .npmrc ./
COPY packages/domain/package.json packages/domain/package.json
COPY packages/schemas/package.json packages/schemas/package.json
COPY packages/theme/package.json packages/theme/package.json

RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund

FROM deps AS builder
ENV NEXT_TELEMETRY_DISABLED=1

COPY . .

# Strip unused sharp/libvips native binaries traced by Next.js (`images.unoptimized: true`);
# avoids ~19 MB of dead C/C++ CVE surface and wrong-arch x64 binaries in arm64 images.
RUN --mount=type=cache,target=/app/.next/cache \
    npm run contract:check && npm run build \
 && rm -rf /app/.next/standalone/node_modules/sharp \
           /app/.next/standalone/node_modules/@img

# Shared hardened runtime stage: Google Distroless Node.js 26 (no shell, no package manager,
# no npm/corepack/yarn). Application files stay root-owned (read-only to UID 65532).
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661 AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000

COPY --link --from=builder /app/public ./public
COPY --link --from=builder /app/.next/standalone ./
COPY --link --from=builder /app/.next/static ./.next/static

USER 65532:65532
EXPOSE 3000
CMD ["server.js"]

# Production target: no HEALTHCHECK (Kubernetes probes handle liveness/readiness)
FROM runtime AS prod

# Local target: inherits prod runtime and adds exec-form HEALTHCHECK for docker compose
FROM runtime AS local
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:3000/api/health',{signal:AbortSignal.timeout(2500)}).then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

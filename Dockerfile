# syntax=docker/dockerfile:1

# One image for the backend: the API and the ingestion worker.
#   docker build -t chat-w-pdf-server .
# By default both run in one Node process, which suits small free hosts. To run them
# as separate services, override the command:
#   node apps/api/src/main.ts      (API only)
#   node apps/worker/src/main.ts   (worker only)
# Node runs the TypeScript sources directly, so there is no compile step. Node won't
# strip types from files inside node_modules, so the image keeps the monorepo layout,
# where @chat-w-pdf/shared is a link to packages/shared rather than a copy.

ARG NODE_IMAGE=node:24.23.0-trixie-slim

FROM ${NODE_IMAGE} AS deps
# Corepack installs the pnpm version pinned in package.json.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
# Production dependencies of both apps and the workspace packages they use.
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod \
      --filter "@chat-w-pdf/api..." --filter "@chat-w-pdf/worker..."

FROM ${NODE_IMAGE}
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/packages/shared/node_modules packages/shared/node_modules
COPY --from=deps /app/apps/api/node_modules apps/api/node_modules
COPY --from=deps /app/apps/worker/node_modules apps/worker/node_modules
COPY package.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/shared/src packages/shared/src
COPY apps/api/package.json apps/api/
COPY apps/api/src apps/api/src
COPY apps/worker/package.json apps/worker/
COPY apps/worker/src apps/worker/src

# The commit the image was built from, reported by /health. Set last so that changing
# it doesn't invalidate the cached layers above.
ARG APP_VERSION=dev
ENV APP_VERSION=${APP_VERSION}

USER node
# Configuration comes from environment variables set by the host, not a .env file.
# --import starts the worker before the API, in the same process; each one shuts down
# cleanly on SIGTERM.
CMD ["node", "--import", "./apps/worker/src/main.ts", "apps/api/src/main.ts"]

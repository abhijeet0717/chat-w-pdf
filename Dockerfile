# syntax=docker/dockerfile:1

# Image for the API or the worker, chosen with the APP build argument:
#   docker build --build-arg APP=api -t chat-w-pdf-api .
#   docker build --build-arg APP=worker -t chat-w-pdf-worker .
# Node runs the TypeScript sources directly, so there is no compile step. Node won't
# strip types from files inside node_modules, so the image keeps the monorepo layout,
# where @chat-w-pdf/shared is a link to packages/shared rather than a copy.

ARG NODE_IMAGE=node:24.23.0-trixie-slim

FROM ${NODE_IMAGE} AS deps
ARG APP
# Corepack installs the pnpm version pinned in package.json.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/${APP}/package.json apps/${APP}/
# Production dependencies of the app and the workspace packages it uses.
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@chat-w-pdf/${APP}..."

FROM ${NODE_IMAGE}
ARG APP
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/packages/shared/node_modules packages/shared/node_modules
COPY --from=deps /app/apps/${APP}/node_modules apps/${APP}/node_modules
COPY package.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/shared/src packages/shared/src
COPY apps/${APP}/package.json apps/${APP}/
COPY apps/${APP}/src apps/${APP}/src

USER node
WORKDIR /app/apps/${APP}
# Configuration comes from environment variables set by the host, not a .env file.
CMD ["node", "src/main.ts"]

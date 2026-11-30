# chat-w-pdf

Upload PDF documents and ask questions about them. Answers are generated from the
document's own content using retrieval-augmented generation (RAG), with citations
back to the source pages.

> **Status:** being rebuilt from an earlier prototype. The original code lives in
> [Chat-w-pdf-v0](https://github.com/abhijeet0717/Chat-w-pdf-v0).

## Architecture

```
┌────────────┐   upload / chat   ┌───────────┐   enqueue   ┌──────────┐
│  apps/web  │ ────────────────▶ │ apps/api  │ ──────────▶ │  Valkey  │
│  Next.js   │ ◀──── stream ──── │           │             │ (BullMQ) │
└────────────┘                   └─────┬─────┘             └────┬─────┘
                                       │ search                 │ jobs
                                       ▼                        ▼
                                 ┌───────────┐  embeddings ┌────────────┐
                                 │  Qdrant   │ ◀────────── │ apps/worker│
                                 └───────────┘             └────────────┘
```

| Part             | Tech                                      |
| ---------------- | ----------------------------------------- |
| Frontend         | Next.js, React, Tailwind, shadcn/ui       |
| Auth             | Clerk                                     |
| API              | Node.js, Express, TypeScript              |
| Ingestion worker | BullMQ, LangChain (PDF loading, chunking) |
| Queue            | Valkey                                    |
| Vector store     | Qdrant                                    |
| LLM / embeddings | OpenAI                                    |
| Monorepo         | pnpm workspaces                           |

## Repository layout

```
apps/
  web/        Next.js frontend
  api/        HTTP API
  worker/     PDF ingestion worker
packages/
  shared/     Shared types, schemas and config
```

## Getting started

Requirements: Node.js 24+, pnpm (via Corepack) and Docker.

```bash
corepack enable        # makes the pinned pnpm version available
pnpm install
```

Setup instructions for each app will be added as the apps land.

## Development

| Command             | What it does                   |
| ------------------- | ------------------------------ |
| `pnpm lint`         | Lint the repo with ESLint      |
| `pnpm format`       | Format all files with Prettier |
| `pnpm format:check` | Check formatting (used in CI)  |
| `pnpm typecheck`    | Typecheck all packages         |
| `pnpm test`         | Run all tests                  |

Branches are named `feat/…`, `fix/…`, `chore/…` or `docs/…` and merged into `main`
through a pull request. Commit messages follow
[Conventional Commits](https://www.conventionalcommits.org/).

## Roadmap

- [ ] **Phase 0: Foundation.** Monorepo, TypeScript, linting, formatting, CI
- [ ] **Phase 1: Core pipeline.** Validated config, uploads, chunking, ingestion status, streaming chat
- [ ] **Phase 2: Auth and multi-user.** Verified Clerk sessions, per-user document isolation
- [ ] **Phase 3: User experience.** Chat UI, page citations, document list, upload progress
- [ ] **Phase 4: Production readiness.** Tests, Dockerfiles, deployment, answer-quality evals

## License

[MIT](LICENSE)

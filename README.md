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
└────────────┘                   └─┬───────┬─┘             └────┬─────┘
                         store PDF │       │ search             │ jobs
                    ┌──────────────┘       ▼                    ▼
                    ▼                ┌───────────┐  store ┌────────────┐
             ┌─────────────┐         │  Qdrant   │ ◀──────│ apps/worker│
             │ PDF storage │         └───────────┘        └─────┬──────┘
             │ (S3 / R2)   │                                    │
             └─────────────┘                                    │
                    ▲                   read PDF                │
                    └───────────────────────────────────────────┘
```

| Part             | Tech                                |
| ---------------- | ----------------------------------- |
| Frontend         | Next.js, React, Tailwind, shadcn/ui |
| Auth             | Clerk                               |
| API              | Node.js, Express, TypeScript        |
| Ingestion worker | BullMQ, unpdf (PDF text extraction) |
| Queue, doc index | Valkey                              |
| PDF storage      | S3-compatible (RustFS locally)      |
| Vector store     | Qdrant                              |
| LLM / embeddings | Google Gemini                       |
| Monorepo         | pnpm workspaces                     |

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

1. Install dependencies. Corepack provides the pnpm version pinned in `package.json`.

   ```bash
   corepack enable
   pnpm install
   ```

2. Create your local config. `.env` is gitignored.

   ```bash
   cp .env.example .env
   ```

   Then fill in:
   - `GEMINI_API_KEY` from <https://aistudio.google.com/apikey>.
   - `CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`: create an application at
     <https://dashboard.clerk.com> (the free plan is enough) and copy both keys from
     **Configure → API keys**. The API and the web app read the same two keys.

3. Start Valkey, Qdrant and RustFS (S3-compatible storage for the PDFs). All listen on
   `localhost` only, and `--wait` returns once they are healthy. RustFS creates the
   `chat-w-pdf` bucket on first start; the `S3_*` values in `.env.example` match it.

   ```bash
   docker compose up -d --wait
   ```

   The Qdrant dashboard is at <http://localhost:6333/dashboard>.

| Task                              | Command                  |
| --------------------------------- | ------------------------ |
| Stop services (keep data)         | `docker compose down`    |
| Stop services and delete all data | `docker compose down -v` |
| Follow service logs               | `docker compose logs -f` |

In production, PDFs go to any S3-compatible service instead of RustFS, such as
Cloudflare R2 or AWS S3: set the `S3_*` variables as described in `.env.example`. The
API and worker can then run on different machines.

### API

```bash
pnpm --filter @chat-w-pdf/api dev
```

Runs on <http://localhost:8000> and restarts on file changes. Configuration comes from the
root `.env`; the API exits with a list of problems if any value is invalid. Requires
`GEMINI_API_KEY`, because questions are embedded and answered with Gemini, and the two
Clerk keys.

Every `/documents` endpoint requires a signed-in user: send the Clerk session token as
`Authorization: Bearer <token>`, otherwise the response is `401`. Each document belongs
to the user who uploaded it, and other users get `404` for it, as if it didn't exist.
Only tokens issued to the web app (`CORS_ORIGIN`) are accepted.

| Endpoint                           | Description                                                                                                                 |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                      | `200` when Valkey, Qdrant and storage are reachable, otherwise `503` naming the failing service                             |
| `POST /documents`                  | Upload a PDF as multipart field `file`; returns `202` with a `documentId` and queues it for ingestion                       |
| `GET /documents`                   | The signed-in user's documents, newest first (up to 100), each with its name, upload time and processing status             |
| `GET /documents/:documentId`       | File name and processing status: `queued`, `processing`, `ready` (with chunk and page counts) or `failed` (with the reason) |
| `DELETE /documents/:documentId`    | Delete a document with its stored chunks, file and job; `204`, or `409` while it is still being processed                   |
| `POST /documents/:documentId/chat` | Ask a question about a `ready` document; streams the answer as server-sent events                                           |

To call the API with curl, sign in to the web app, run
`await Clerk.session.getToken()` in the browser console and use the result within a
minute, before it expires:

```bash
TOKEN=<paste the token>
curl -H "Authorization: Bearer $TOKEN" -F "file=@report.pdf" http://localhost:8000/documents
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/documents
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/documents/<documentId>
curl -X DELETE -H "Authorization: Bearer $TOKEN" http://localhost:8000/documents/<documentId>
curl -N http://localhost:8000/documents/<documentId>/chat \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"question": "What are the main findings?"}'
```

#### Chat

The question is embedded, the most similar chunks of the document are retrieved from
Qdrant, and Gemini (`GEMINI_CHAT_MODEL`) answers from those excerpts only, citing pages
like `(p. 12)`. The request body is:

```json
{
  "question": "Which year had the highest revenue?",
  "history": [
    { "role": "user", "text": "How did revenue change?" },
    { "role": "assistant", "text": "It grew 12% (p. 3)." }
  ]
}
```

`history` is optional: earlier messages, oldest first, so follow-up questions have
context. The response is a stream of events:

| Event     | Data                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------- |
| `sources` | `{ "sources": [{ "page", "chunkIndex", "score", "text" }] }`, the excerpts used, best match first |
| `delta`   | `{ "text": "…" }`, the next part of the answer                                                    |
| `done`    | `{}`, the answer is complete                                                                      |
| `error`   | `{ "error": "…" }`, the answer failed part-way                                                    |

Errors before the stream starts are regular JSON responses: `400` invalid request, `401`
not signed in, `404` unknown or unprocessed document, `429` Gemini rate limit, `503` Gemini overloaded (after
two quick retries), `504` Gemini stopped responding (no answer within 30 seconds), `502`
other Gemini errors such as an invalid key or model.

### Worker

```bash
pnpm --filter @chat-w-pdf/worker dev
```

Processes uploaded PDFs from the queue: reads the PDF from object storage, extracts the text of each page, splits it into
overlapping chunks, embeds them with Gemini and stores them in Qdrant with their page
numbers. Requires `GEMINI_API_KEY` in `.env`. The Qdrant collection is created on first use.

Jobs are retried for temporary failures (rate limits, network errors) and fail
immediately for permanent ones (unreadable PDF, no text layer, invalid API key).
Scanned PDFs without a text layer are not supported yet.

### Web app

```bash
pnpm --filter @chat-w-pdf/web dev
```

Open <http://localhost:3000> with the API and worker running, and sign in (or create an
account) through Clerk. Upload a PDF, watch it being processed, then ask questions. Answers stream in, and their page citations open
the excerpts they were based on. Your earlier documents are listed under the upload area, where you can also delete them.

The app calls the API at `http://localhost:8000`. To use another address, set
`NEXT_PUBLIC_API_URL` when starting it, and add the app's address to the API's
`CORS_ORIGIN`. The Clerk keys come from the root `.env`; nothing else in it is read by
the web app. The conversation is kept in the browser tab only, so reloading the page
starts a new one.

### Docker images

The API and the worker run in production as Docker images, built from the one
`Dockerfile` with the `APP` build argument:

```bash
docker build --build-arg APP=api -t chat-w-pdf-api .
docker build --build-arg APP=worker -t chat-w-pdf-worker .
```

The images run the TypeScript sources with Node directly, contain only production
dependencies and run as a non-root user. They read their configuration from
environment variables, never from a `.env` file. To try them against the services from
`docker-compose.yml`, pass the settings and point them at the host:

```bash
docker run --rm --env-file .env -e VALKEY_URL=redis://host.docker.internal:6379 \
  -e QDRANT_URL=http://host.docker.internal:6333 -e S3_ENDPOINT=http://host.docker.internal:9000 \
  -p 8000:8000 chat-w-pdf-api
```

CI builds both images on every pull request and checks that they start.

## Development

| Command             | What it does                   |
| ------------------- | ------------------------------ |
| `pnpm lint`         | Lint the repo with ESLint      |
| `pnpm format`       | Format all files with Prettier |
| `pnpm format:check` | Check formatting (used in CI)  |
| `pnpm typecheck`    | Typecheck all packages         |
| `pnpm test`         | Run all tests                  |
| `pnpm build`        | Build the web app (used in CI) |

Branches are named `feat/…`, `fix/…`, `chore/…` or `docs/…` and merged into `main`
through a pull request. Commit messages follow
[Conventional Commits](https://www.conventionalcommits.org/).

## Roadmap

- [x] **Phase 0: Foundation.** Monorepo, TypeScript, linting, formatting, CI
- [x] **Phase 1: Core pipeline.** Validated config, uploads, chunking, ingestion status, streaming chat
- [x] **Phase 2: Auth and multi-user.** Verified Clerk sessions, per-user document isolation
- [x] **Phase 3: User experience.** Chat UI, page citations, document list, upload progress
- [ ] **Phase 4: Production readiness.** Tests, Dockerfiles, deployment, answer-quality evals

## License

[MIT](LICENSE)

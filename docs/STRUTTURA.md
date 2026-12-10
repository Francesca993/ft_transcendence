# Repository structure

This document describes the repository's directories and their responsibilities. For operational commands, see the [Development Guide](DEVELOPMENT_GUIDE.md).

Three services run at runtime:

- `gateway` (Nginx)
- `backend` (NestJS)
- `db` (PostgreSQL)

There are also three one-shot jobs: `migrate` applies Prisma migrations, while `avatar-init` and `attachment-init` prepare volume permissions. The frontend is built into the gateway image, without a separate service.

## Root

- `certs/` — Local HTTPS certificate and its signing authority, created by `scripts/gen-cert.sh` and mounted in the gateway; only `.gitkeep` is tracked.
- `nginx/` — Gateway and only exposed service: terminates TLS, serves the Angular build, and forwards `/api` and `/socket.io` (WebSocket upgrade) to the backend.
  - `templates/` — Nginx configuration templates (`*.template`), rendered with `envsubst` at startup.
  - `docker-entrypoint.d/` — Scripts run before Nginx at startup; includes the fallback self-signed certificate setup when `certs/` is empty.
- `frontend/` — Angular SPA.
- `backend/` — NestJS REST API and WebSocket gateway; the only database access point, through Prisma.
- `scripts/` — Scripts supporting single-command startup and stack verification (for example, generating `.env` with random secrets).
- `docs/` — Development documentation and reference material; it is not ignored by Git.
- `.github/workflows/` — GitHub Actions workflows for CI checks.
- `scripts/toolchain/` — Toolchain versions and installation script.

Root files:

- `README.md` (in English, as required by the subject)
- `compose.yaml` — Application stack and persistent volumes.
- `compose.test.yaml` — Docker configuration for E2E tests.
- `.env.example` — Local configuration template.
- `.gitignore` — Exclusions for secrets, dependencies, builds, and local files.
- `FT_TRANSCENDENCE_PANORAMICA.md`, `checlist_funzioni.md` — Overview notes and checklist.
- `oauth_migration_preview.sql` — OAuth migration SQL preview file.

## frontend/

`src/` contains `main.ts`, `index.html`, and global styles;
`src/app/` is the application root (providers in `app.config.ts`, root routes in `app.routes.ts`, and the root component) and contains the following directories.

- `public/` — Static assets copied into the build (favicon, default avatar).
  - `i18n/` — JSON dictionaries for each language (en, it, es), loaded at runtime.
- `src/app/core/` — Singleton services and application infrastructure, instantiated once at startup.
  - `api/` — HTTP clients, TypeScript models maintained in `models.ts`, date utilities, and error mapping to translatable codes.
  - `auth/` — Session state, authentication and guest access guards, permission checks, and HTTP interceptor. The JWT is stored in `sessionStorage` and sent as a Bearer token; there is no refresh flow.
  - `realtime/` — Shared Socket.IO connection, joining/leaving rooms, presence, and reconnection with state resynchronization.
  - `i18n/` — Transloco configuration, language selector, and `<html lang>` synchronization.
  - `layout/` — Application shell: header, navigation, and footer with Privacy Policy and Terms of Service links.
- `src/app/shared/` — Reusable elements without domain logic.
  - `ui/` — Presentation components (buttons, modals, form fields, avatars).
  - `pipes/` — Pure formatting pipes.
- `src/app/features/` — Functional areas with pages, components, and services; routes are defined in `app.routes.ts`.
  - `auth/` — Login, registration, and OAuth callback.
  - `profile/` — Personal profile, data editing, avatar, and language.
  - `friends/` — Friend requests, friend list, and online status.
  - `organizations/` — List and details, member and role management.
  - `projects/` — Listing and managing an organization's projects.
  - `board/` — Kanban board: columns, drag and drop, task details with comments and attachments, and real-time updates.
  - `notifications/` — Notification center.
  - `search/` — Search with filters, sorting, and pagination.
  - `analytics/` — User activity dashboard and charts.
  - `data-tools/` — Data export and import.
  - `legal/` — Privacy Policy and Terms of Service.

## backend/

- `prisma/` — Data model and migrations.
  - `schema/` — Prisma schema split by domain (one file per area).
  - `migrations/` — Tracked SQL migrations, applied by the `migrate` job.
- `assets/avatars/` — Default avatar distributed with the backend.
- `api.json` — Tracked OpenAPI specification.
- `prisma.config.ts` — Prisma configuration.
- `src/` — Application code; NestJS modules group controllers, services, and DTOs as needed. `main.ts` starts the server, `configure-app.ts` configures the application, and `openapi.ts` generates the API specification.
  - Infrastructure:
    - `prisma/` — `PrismaService`: database connection and client lifecycle.
    - `common/` — Shared elements.
      - `dto/` — Shared DTOs (pagination, error format).
      - `filters/` — Exception filters: map exceptions to responses with a stable `code`.
      - `pipes/` — Validation and transformation pipes.
      - `domain-errors.ts`, `prisma-errors.ts`, `transforms.ts` — Errors used across modules, Prisma error code detection, and DTO transformations.
    - `events/` — Typed domain event catalog and internal bus. Services emit after commit; notifications, realtime, and analytics consume events. Analytics and notifications receive all events through `onAny`.
    - `health/` — `/api/health` endpoint (liveness and database ping) for the Docker health check.
  - Domain modules:
    - `auth/` — Registration, login with JWT access tokens, and OAuth 2.0 (`oauth/`, with Google and 42 providers); `JwtAuthGuard` (with `JwtSecurityModule`) and the `@CurrentUser()` decorator (authenticated user's ID).
    - `users/` — Profile, avatar, public profile, and preferences (language).
    - `friends/` — Friendship relationships (requests, acceptance, removal).
    - `organizations/` — Organization CRUD, adding and removing members, and changing roles.
    - `permissions/` — Role/action matrix, `OrgPermissionGuard`, and the `@OrgPermission(action)` decorator: the role is looked up in the organization identified by `:orgId` in the path.
    - `projects/` — Project CRUD.
    - `tasks/` — Task CRUD, assignment, status, ordering (`position`), and `version` for optimistic locking.
    - `comments/` — Task comments.
    - `files/` — Task attachments: upload, download, preview, and deletion; type, size, and magic byte validation; volume storage accessible only through the backend. Avatars remain in `users/`.
    - `search/` — Advanced search with filters, sorting, and pagination.
    - `notifications/` — Notification persistence and delivery based on domain events.
    - `realtime/` — Socket.IO gateway: handshake authentication with the access token (`auth.token`), rooms per user, organization (following memberships), and board (opened by the client with `board:join`), domain event forwarding, and online presence. Other modules use it through `RealtimeService`.
    - `analytics/` — ActivityLog (action log, written for each domain event) and aggregate statistics. After each row, notifies the organization with `activity.recorded` through `RealtimeService`.
    - `data-tools/` — JSON/CSV export and validated import using bulk operations.
- `test/` — API end-to-end tests, some unit tests, and shared support in `support/`. Other unit tests sit alongside the code in `src/`.

## docs/

- [DEVELOPMENT_GUIDE.md](DEVELOPMENT_GUIDE.md) — Operational guide in English: startup, HTTPS certificate, database, tests, and Git.
- `STRUTTURA.md` — This document.
- `BACKLOG.md`, `MODULES.md`, `REGISTRATION.md` — Backlog, module notes, and registration notes.
- `general/` — Reference PDFs and a subject summary document.

## Rules

### API contract

- `backend/api.json` is the single source of the contract between frontend and backend: generated by NestJS (Swagger) through a backend script and tracked in Git. Every endpoint change updates this file in the same PR, making the contract change visible in the diff.
- Frontend clients and models in `src/app/core/api/` are maintained manually: the build does not generate types from the specification.
- `scripts/ci.sh backend` regenerates OpenAPI and checks that it matches `backend/api.json`.
- Organization resources live under `/api/organizations/:orgId/...` (members, projects, tasks, and comments within tasks). This lets the guard identify the organization from the path and each query filter by it (membership check). Paths such as `/api/tasks/:id`, which do not identify the resource's organization, are not used.

### Dependency organization

- In the frontend, `core/` holds shared services, `shared/` reusable components and pipes, and `features/` application features. The composition roots `app.config.ts` and `app.routes.ts` configure providers and navigation.
- In the backend, `app.module.ts` composes the modules. Modules share exported providers and use the bus in `events/` for notifications, statistics, and real-time updates.
- No dedicated directory boundary check is configured. Backend lint uses Oxlint; frontend checks run builds and tests.

### README and documentation

`README.md` links to the [Development Guide](DEVELOPMENT_GUIDE.md). The HTTPS certificate step points to [Local HTTPS certificate setup](DEVELOPMENT_GUIDE.md#local-https-certificate-setup). When renaming a guide or translating a heading, update the corresponding links and anchors as well.

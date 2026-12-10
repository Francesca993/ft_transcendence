# Development Guide — ft_transcendence

This guide collects the commands used to configure, start, verify, and update the project.

**Run commands from the `ft_transcendence` repository root unless otherwise specified.**

## 1. Environment setup

### First startup with a single command

```bash
bash scripts/start.sh -d
```

From a clean clone, this creates `.env` if missing (using `scripts/gen-env.sh`) and the HTTPS certificate (using `scripts/gen-cert.sh`), builds the images, and starts the stack in the background. Without `-d`, it stays in the foreground and displays logs. Additional arguments are passed to `docker compose up`.

Bash, Docker with Compose, and OpenSSL are required. The application is available at [https://localhost](https://localhost). If `.env` sets `HTTPS_PORT` to a value other than `443`, add the port to the address.

### Local HTTPS certificate setup

The certificate is signed by a local certificate authority created on demand, whose key is deleted immediately afterward. If `certutil` (the `libnss3-tools` package) is available, `gen-cert.sh` registers the authority for the user's Firefox, Chrome, Chromium, and derived browsers (restart any open browsers); otherwise, manually import `certs/ca.crt` into the certificate authorities. Files are stored in `certs/` and must not be committed. When starting with `docker compose` without the script, the gateway uses a self-signed certificate and the browser displays a warning.

### Generate the `.env` file

```bash
bash scripts/gen-env.sh
```

Creates `.env` from `.env.example`, generating random passwords and secrets for the values handled by the script.

- If `.env` already exists, it is not overwritten.
- The file contains sensitive information and must not be added to Git.
- After new environment variables are introduced, manually check that they are also present in your `.env`.

## 2. Starting and managing containers

### Rebuild an already configured stack

```bash
docker compose up --build -d
```

Builds the Docker images and starts the stack in the background, applying the Prisma migrations configured to run at startup.

Use this command after preparing `.env` and the HTTPS certificate, when code, configuration, or dependency changes require a new build.

### Check containers

```bash
docker compose ps -a
```

Displays service status. The `migrate` container must exit with code `0` after applying migrations.

### View logs

```bash
docker compose logs backend
docker compose logs migrate
```

The first command displays NestJS backend logs; the second displays Prisma migration logs.

### Stop the stack

```bash
docker compose down
```

Stops and removes containers while preserving database, avatar, and attachment volumes.

**Warning:** `docker compose down -v` also deletes volumes, including those containing persistent data. Do not use it without a specific reason.

## 3. Database and Prisma

### Regenerate Prisma Client

From the `backend` directory:

```bash
DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" \
npx prisma generate
```

Regenerates the TypeScript client from Prisma models. It does not create tables or modify the database.

Generation already runs during the Docker build and backend CI checks.

### Create a migration

After changing the schema in `backend/prisma/schema/`, run from the root:

```bash
docker compose build migrate
```

Then:

```bash
docker compose run --rm \
  --volume "$PWD/backend/prisma:/app/prisma" \
  migrate npx prisma migrate dev --name change_name --create-only
```

Generates the SQL file for the new migration without applying the newly created migration. It may apply any earlier pending migrations.

Always review the generated SQL before proceeding.

To apply migrations through the stack:

```bash
docker compose up --build -d
```

Commit schema changes together with new migrations. Do not modify migrations that have already been shared and applied.

## 4. JWT authentication

### Available endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/register` | User registration |
| POST | `/api/auth/login` | Login and JWT access token generation |
| GET | `/api/users/me` | Authenticated user's profile and organizations |

Login returns a JWT access token in the response body. The frontend stores it in `sessionStorage` to restore the session after reloading the same tab. Logout removes the token and user state from the browser.

Protected requests must include:

```http
Authorization: Bearer <access_token>
```

The token is verified by `JwtAuthGuard`. A missing, invalid, or expired token produces an HTTP `401 Unauthorized` response.

### Use the guard in other NestJS modules

The shared `JwtSecurityModule` configures `JwtService` and exports `JwtAuthGuard`.

Import `JwtSecurityModule` into the `imports` array of the NestJS module that needs the guard.

In the controller, import `JwtAuthGuard` and apply it to protected routes:

```typescript
@UseGuards(JwtAuthGuard)
```

After token verification, the authenticated user's ID is available in:

```typescript
request.user.userId
```

The shared request type is located at:

```text
backend/src/auth/types/authenticated-request.type.ts
```

**Important:** `JwtAuthGuard` verifies the user's identity, not their resource permissions. For organization resources (organizations, projects, tasks), permissions are enforced with `@OrgPermission`: see section 8.

### OAuth login

Google and 42 login use a single-use code. The frontend callback page exchanges it with the backend for an access token, which is stored in the same browser session. OAuth variables and default callback URLs are listed in [`.env.example`](../.env.example). Configure the provider with the same callback URL specified in `.env`.

## 5. Tests and checks

### E2E tests with isolated PostgreSQL

```bash
bash scripts/test-registration.sh
```

Starts a temporary PostgreSQL database, applies migrations, and runs HTTP E2E tests using Vitest and Supertest.

The script retains the name `test-registration.sh` and runs the entire backend E2E suite. Among other flows, the suite covers authentication, OAuth, profiles, friendships, and organization isolation.

Test containers and data are removed afterward. The development database is not used.

Equivalent command:

```bash
bash scripts/ci.sh registration
```

### Check the backend

```bash
bash scripts/ci.sh backend
```

Runs dependency installation, Prisma Client generation, TypeScript checks, build, OpenAPI generation/verification, lint, and unit tests.

### Check the frontend

```bash
bash scripts/ci.sh frontend
```

Installs dependencies, compiles Angular, and runs frontend tests.

### Verify stack startup

```bash
bash scripts/ci.sh stack
```

Starts a separate Docker stack and checks backend and frontend responses. It does not use the regular development containers.

### Run all checks

```bash
bash scripts/ci.sh all
```

Runs backend, frontend, stack, and E2E checks.

### Run backend unit tests only

From the `backend` directory:

```bash
npm test
```

Runs `*.spec.ts` tests, excluding `*.e2e-spec.ts` E2E tests.

### Avatars: contract and tests

`User.avatarUrl` is required and defaults to `default.png`. Migration
`20261113092518_default_user_avatar` updates previous null values before
enforcing the constraint. The value is a filename, not a full URL.

`POST /api/users/me/avatar` requires JWT, accepts PNG/JPEG up to 2 MiB, and saves
a 256 × 256 PNG with a UUID v4 filename. An invalid upload preserves the previous
reference and files. If the database update fails, the new file is removed;
the shared default remains intact. A successful replacement removes the
previous custom avatar.

`GET /api/users/:id/avatar` is public and does not require JWT. `UsersService` finds
the filename in the database and `AvatarService` opens the stream: the default comes from
`DEFAULT_AVATAR_PATH` (fallback `./assets/avatars/default.png`), and custom avatars
from `AVATAR_UPLOAD_DIR` (fallback `./uploads/avatars`). Only
`default.png` or UUID v4 filenames with the `.png` extension are allowed. Responses: 200 with `image/png`, 400 for an invalid filename, and 404 for a missing user or file.

Integration tests are in [`backend/test/avatar.e2e-spec.ts`](../backend/test/avatar.e2e-spec.ts). To run the targeted unit test from the `backend` directory:

```bash
npm test -- test/avatar.service.spec.ts
```

To run E2E tests, use the Docker runner described in this section.

## 6. OpenAPI

From the repository root, with backend dependencies installed and Prisma Client generated:

```bash
npm --prefix backend run api:generate
```

Regenerates `backend/api.json` from NestJS controllers and DTOs.

Run the command when endpoints, parameters, responses, or Swagger documentation change.

`api.json` is tracked in Git and represents the API contract shared with the frontend.

After generation, review the changes:

```bash
git diff -- backend/api.json
```

The backend CI check verifies that the generated document matches the tracked file.

## 7. Git and pull requests

### Update `main`

```bash
git switch main
git pull --ff-only origin main
```

Switches to the main branch and downloads updates without automatically creating a merge commit.

First check that you have no local changes to preserve.

### Create a working branch

```bash
git switch -c branch-name
```

Creates a new branch from the current commit.

### Review changes

```bash
git status
git diff --stat
```

Displays modified files and a summary of differences not yet staged in Git.

### Create a commit

```bash
git add path/to/file
git commit -m "type(scope): description"
```

Stages the selected files and creates a commit with a descriptive message.

### Publish a new branch

```bash
git push -u origin branch-name
```

Publishes the branch and configures its remote tracking relationship.

### Open the PR and merge

From the working branch, with all changes already committed:

```bash
bash scripts/merge_branch.sh "Pull request title"
```

The project script:

1. Publishes the branch.
2. Creates or reuses the pull request.
3. Waits for GitHub CI checks.
4. Asks for confirmation before merging.
5. After merging, returns to `main` and updates it.

Requires GitHub CLI (`gh`) to be installed and authenticated.

**Do not merge without reviewing changes, tests, and documentation.**

## 8. Permissions in organization routes

Organization resources live under `/api/organizations/:orgId/...`. After `JwtAuthGuard`, `OrgPermissionGuard` looks up the user's role in that organization and compares it with the matrix (`backend/src/permissions/permissions.matrix.ts`):

- non-members receive `404` (`ORGANIZATION_NOT_FOUND`), preventing disclosure of whether an organization exists;
- members whose role is insufficient receive `403` (`INSUFFICIENT_ROLE`).

Apply it with a decorator on each route:

```typescript
@Controller('organizations/:orgId/projects')
@UseGuards(JwtAuthGuard)
export class ProjectsController {
  @Delete(':projectId')
  @OrgPermission('project:delete')
  remove(@CurrentUser() userId: string, @Param('orgId') orgId: string, @Param('projectId') projectId: string) {
    return this.projects.remove(userId, orgId, projectId);
  }
}
```

- The controller's module must import `JwtSecurityModule` and `PrismaModule`.
- A route using the guard without `@OrgPermission(...)` returns `500`: this is a configuration error, not a missing permission.
- `@CurrentUser()` (in `backend/src/auth/decorators/`) returns the authenticated user's ID.
- The service does not decide who can do what: it always looks up the resource together with its organization (`where: { id, orgId }`), so a resource belonging to another organization appears as "not found".
- Two rules depend on the resource, not just the role. For comment deletion, the route uses `comment:delete-own` (moderators and members), then `CommentsService.remove` allows the author or anyone with `comment:delete` (moderators). Attachments work the same way, using `attachment:delete-own` and `attachment:delete`. A guest can download and preview files, but cannot upload or delete them.

### Attachments

`/api/organizations/:orgId/projects/:projectId/tasks/:taskId/attachments`

- `GET` lists attachments, oldest first.
- `POST` accepts multipart data with a `file` field. PNG, JPEG, GIF, WebP, or PDF, up to 10 MiB and at most 20 per task. The type is determined from magic bytes followed by decoding (images) or checking the `%%EOF` trailer (PDF), rather than the extension or submitted `Content-Type`. The displayed filename extension follows the detected type.
- `GET :attachmentId/content` returns the original bytes. Without a query, it is a preview (`Content-Disposition: inline`); `?download=true` forces a download. The response includes `nosniff` and `Content-Security-Policy: sandbox`.
- `DELETE :attachmentId` removes the file and row. Deleting a task, project, or organization also removes those tasks' files from disk after the commit. Empty directories are removed.

The file is stored at `ATTACHMENT_UPLOAD_DIR/<orgId>/<projectId>/<taskId>/<attachmentId>`. The path is not a column: the ID is the filename on disk. Bytes pass through `.incoming` and are moved to their final location only after the row is created. At startup, a file in `.incoming` with a row is finalized, one without a row is deleted, and a final file without a row is deleted.

## 9. Domain events and activity log

Services that modify data emit an event **after** a successful write, using `EventBus.emit(name, payload)` (`backend/src/events/`). The catalog is in `domain-events.ts`: add new events there with their typed payloads.

- To listen for a single event, use `bus.on('task.moved', ...)`; to listen for all events, use `bus.onAny(...)`.
- A failing handler is logged and does not fail the request. Events are held in memory and are not replayed: if the process stops immediately after the write, the event is lost.
- The `analytics` module writes an `ActivityLog` row for each event: who (`userId`), where (`orgId`), which action on which entity type (`action`, `entityType`, `entityId`), and extra event data in `details` (for example, the source and destination columns of a `task.moved` event). New events enter the log without changes. Statistics are retrieved with `GET /api/organizations/:orgId/analytics/activity` (`from` inclusive and `to` exclusive, with the `timeZone` time zone). They count log rows, so a new count type must be added to `analytics.service.ts`. `activities` counts all actions. Tasks and comments are counted only while they exist. A task counts as in progress or completed if it is currently in that column, once, on the date it last entered that column (a task created directly in that column does not count): moving it back and forth does not increase the numbers, and reopening or deleting it also changes counts for past periods.
- The `realtime` gateway forwards events to connected clients, each in the organization or board room (section 10).
- The log has no foreign key constraint to the organization (rows remain after deletion) and only loses its user reference if the user is deleted.
- `notifyUserIds`, when present, lists accounts to notify after their associated row no longer exists (deleted organization, deleted task, deleted comment author, or attachment uploader). It is not stored in the log: it is a list of accounts.

### Notifications

`NotificationsService` listens to all events and saves a row for the people involved, never for the person who performed the action.

- Adding or removing a member notifies that person. Assigning a task notifies the assignee. A comment, attachment, or move notifies the task assignee. Updating a task notifies the assignee; if the assignee changes, the update notification goes to the previous assignee and the assignment notification to the new one.
- Creating, renaming, or deleting a project, and renaming the organization, notifies other members. Deleting the organization still notifies them because their IDs were read before deletion.
- Creating a task or organization does not generate a dedicated notification. For tasks, the notification is tied to assignment. When an organization is created, its creator is the only member.
- Sending, accepting, canceling, rejecting, and removing a friendship generate notifications for the other user involved.

`GET /api/notifications` is the authenticated user's inbox, newest first, with `page` and `pageSize`. `unread=true` keeps only unread notifications. `PATCH /api/notifications/:id` with `{ "read": true | false }` updates the row's read status; another user's notification returns `NOTIFICATION_NOT_FOUND`. Rows remain after organization deletion. Deleting the account removes them. `entityId` identifies the event's subject: the task for a task event (`taskId` remains empty), the project for a project event, or the comment or attachment when `taskId` is also present.

On creation, the server sends `notification.created` to that user's tabs, and `notification.updated` when read status changes. These are not domain events.

## 10. Real time (Socket.IO)

The gateway is in `backend/src/realtime/` and is reachable at `/socket.io/`, through nginx like the rest of the APIs.

### Connection

The frontend connects with the access token and waits for `ready` before relying on the connection:

```typescript
const socket = io({ auth: { token }, transports: ['websocket'] });
socket.on('ready', () => { /* connection ready: reload displayed data and reopen the board */ });
socket.on('unauthorized', () => { /* missing or invalid token, or deleted account */ });
socket.on('too_many_connections', () => { /* more than 10 connections open for the same user */ });
```

- The server closes the connection when the token expires, and the client reconnects with a new token.
- The server does not replay events missed while the client was disconnected. After every `ready`, the client reloads its displayed data over HTTP.

### Rooms

- **Organizations:** the server places the connection in rooms for all the user's organizations and updates membership automatically when the user is added, removed, or creates an organization.
- **Boards:** the client opens and closes them. The response arrives as an acknowledgment:

```typescript
const reply = await socket.emitWithAck('board:join', { projectId });
// { ok: true } or { ok: false, code }
await socket.emitWithAck('board:leave', { projectId });
```

| `code` | When |
|---|---|
| `NOT_READY` | The message arrived before `ready` |
| `INVALID_PAYLOAD` | `projectId` is missing or is not a UUID |
| `PROJECT_NOT_FOUND` | The project does not exist or the user is not a member of its organization (the same response in both cases) |
| `TOO_MANY_BOARDS` | The connection already has 5 boards open |

After reconnection, organization rooms are restored automatically; boards must be reopened.

Board viewers receive `board.viewers` whenever someone opens or closes the board, disconnects, or is removed from the organization:

```typescript
socket.on('board.viewers', ({ orgId, projectId, viewers }) => {
  // viewers: { id, displayName }[], sorted by name then ID, one entry per user even with multiple tabs
});
```

A user who has just opened the board also receives it, before the acknowledgment. It is not a domain event: it does not enter the activity log and is not replayed after reconnection. On `ready`, reopening the board returns the updated list. If the project or organization is deleted, its event arrives and the board no longer exists.

### Events

Organization and board events are defined in `backend/src/events/domain-events.ts`. Their content is the payload emitted by the service. For the events in the table, `actorId` identifies who performed the action and `orgId` identifies the organization.

| Events | Room | Other fields |
|---|---|---|
| `organization.created`, `organization.updated`, `organization.deleted` | organization | `entityId` |
| `member.added`, `member.removed` | organization | `userId` |
| `project.created`, `project.updated`, `project.deleted` | organization | `entityId` |
| `task.created`, `task.updated`, `task.deleted` | board | `projectId`, `entityId` |
| `task.assigned` | board | `projectId`, `entityId`, `assigneeId` |
| `task.moved` | board | `projectId`, `entityId`, `from`, `to` |
| `comment.created`, `comment.updated`, `comment.deleted` | board | `projectId`, `taskId`, `entityId` |
| `attachment.created`, `attachment.deleted` | board | `projectId`, `taskId`, `entityId` |

A user removed from an organization still receives `member.removed`, then receives nothing further from that organization or its boards.

`notification.created` and `notification.updated` reach the recipient's tabs. Friendship events (`friend.requested`, `friend.accepted`, `friend.cancelled`, `friend.rejected`, and `friend.removed`) let the frontend update the friend list and requests. `friend.presence` updates the online status of confirmed friends.

`activity.recorded` reaches the organization room after the `analytics` module writes an action row and carries only `orgId`: it signals that statistics should be fetched again, rather than describing what happened. The dashboard fetches them at most once per second. A role change is not a domain event, so it does not trigger this message.

### From the backend

Use `RealtimeService`, exported by `RealtimeModule`:

- `isOnline(userId)` and `onlineAmong(userIds)` report who is connected;
- `emitToUser(userId, event, data)` sends a message to all that user's tabs;
- `emitToOrg(orgId, event, data)` sends it to all connected members, including guests;
- `onPresenceChange((userId, online) => ...)` reports when a user connects or fully disconnects;
- `disconnectUser(userId)` closes all a user's connections; `UsersService.deleteUser` calls it as soon as the account is deleted, and a new connection using that token is rejected because the user no longer exists. For HTTP requests, the token remains valid until expiration (15 minutes).

A user is online while at least one of their tabs is connected, and for another 5 seconds after the last tab closes, so a page reload does not mark them offline and then online again.

Presence and rooms are held in memory: they work with a single backend process, as in our Compose setup.

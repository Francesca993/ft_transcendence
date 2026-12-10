*This project has been created as part of the 42 curriculum by fmontini, apintauro, lottavi, lluciani.*

# ft_transcendence

## Description

ft_transcendence is a collaborative web application that allows teams
to organize their projects and track work progress.

Projects are grouped into organizations. Within each project,
team members can create tasks, assign them, and discuss them in
comments. The board groups tasks by status, so the team can see
what needs to be done, what is in progress, and what has been completed.

---

## Team

| 42 Login | Role | Responsibilities |
| --- | --- | --- |
| `fmontini` | Project Manager / Scrum Master, Developer | Work coordination and progress tracking. Backend development for authentication, profiles and avatars, user search, and friendships. Integration of friendship notifications and development of the Friends page. |
| `apintauro` | Technical Lead / Architect, Developer | Architecture, infrastructure, and frontend/backend integration. Development of APIs for organizations, permissions, projects, and tasks, real-time collaboration, and the statistics dashboard. |
| `lottavi` | Developer | Development of organization and project screens, member management, and permission checks in the interface. Frontend OAuth login integration, import/export screen, and legal pages. |
| `lluciani` | Product Owner, Developer | Product prioritization and preparation of the initial backlog, the list of features to develop. Frontend development for registration, login, and profiles, the board, task details with comments and attachments, and the translation foundation. |

---

## Work organization
We collected the features to develop in a backlog, recording each feature’s priority and work area: frontend, backend, or infrastructure. We used a checklist to track progress and GitHub issues to detail some tasks.

We worked on dedicated branches for individual changes and integrated our work into main through pull requests. GitHub Actions ran automated checks on pull requests. We also prepared a script to open or reuse a pull request, wait for checks, and merge after confirmation.

We used WhatsApp to discuss the division of work and decisions involving multiple people.

---

## Technology stack

| Area | Technology | Why we use it |
| --- | --- | --- |
| Frontend | **Angular and TypeScript** | Angular organizes the interface into reusable components and handles navigation between screens. TypeScript helps identify data type errors during development, for example in backend response models. |
| Backend | **NestJS and TypeScript** | NestJS organizes APIs into modules by area, such as authentication, organizations, and tasks. Within each module, controllers receive requests and services handle application logic. |
| Database | **PostgreSQL and Prisma** | PostgreSQL represents relationships between users, organizations, projects, and tasks and protects them with database constraints. Prisma provides the backend with a typed client for reading and writing data and manages migrations, which change the schema over time. |
| Real time | **Socket.IO** | The server sends updates to connected clients, for example when a task changes on the board, so users see changes without reloading the page. |
| Startup and access | **Docker Compose and Nginx** | Docker Compose starts the services together and applies migrations. Nginx is the HTTPS entry point: it serves the Angular interface and forwards API requests and Socket.IO connections to the backend. |
| Interface and translations | **Angular Material and Transloco** | Angular Material provides reusable components to keep the interface consistent. Transloco manages text in Italian, English, and Spanish. |
| API documentation | **Swagger / OpenAPI** | The backend generates an API description, saved in the repository as `backend/api.json`. The frontend can consult it to determine which data to send and which responses to expect. |

---

## Database schema

The application uses **PostgreSQL**. The schema is defined with **Prisma** and
split into files by functional area. The diagram shows how users
participate in organizations and how work is divided into projects and tasks.

```mermaid
erDiagram
    direction TB
    User ||--o{ Membership : "has"
    Organization ||--o{ Membership : "includes"
    Organization ||--o{ Project : "contains"
    Project ||--o{ Task : "contains"
    Task ||--o{ Comment : "collects"
    Task ||--o{ Attachment : "has"
```

Each `Membership` links a user to an organization and records their role
in that organization. For example, a person can be a `MODERATOR` in
one organization and a `GUEST` in another. The `userId` and `orgId` pair is the
composite primary key, so each user has at most one membership row
per organization.

### Main models and fields

The types shown are those declared in Prisma. The `?` symbol indicates
that a field is optional. Types such as `OrgRole` and `TaskStatus` are
enumerations, which define sets of allowed values.

| Model | Main fields and Prisma types | Purpose and relationships |
| --- | --- | --- |
| `User` | `id String`, `email String`, `displayName String`, `passwordHash String?`, `systemRole SystemRole` | Represents an account. The email is unique. `systemRole` indicates the application-level role. |
| `Organization` | `id String`, `name String` | Groups members and projects. |
| `Membership` | `userId String`, `orgId String`, `role OrgRole`, `joinedAt DateTime` | Links `User` and `Organization` and stores the member’s role. |
| `Project` | `id String`, `orgId String`, `name String`, `description String?` | Belongs to an organization and can contain multiple tasks. |
| `Task` | `id String`, `projectId String`, `title String`, `status TaskStatus`, `assigneeId String?`, `dueDate DateTime?`, `position Int`, `version Int` | Belongs to a project. It can be assigned to a user and has a status of `TODO`, `IN_PROGRESS`, or `DONE`. `position` records its order on the board. |
| `Comment` | `id String`, `taskId String`, `authorId String?`, `text String`, `createdAt DateTime` | Records a comment on a task and a reference to its author, if present. |
| `Attachment` | `id String`, `taskId String`, `uploaderId String?`, `fileName String`, `mimeType String`, `size Int` | Stores metadata for a file attached to a task and a reference to its uploader, if present. The file is stored on disk. |
| `Friendship` | `id String`, `requesterId String`, `recipientId String`, `status FriendshipStatus` | Links two users as requester and recipient. The status is `PENDING` or `ACCEPTED`. |
| `Notification` | `id String`, `userId String`, `actorId String?`, `event String`, `readAt DateTime?` | Records a notification for a user, who triggered the event when available, and when it was read. |
| `ActivityLog` | `id String`, `userId String?`, `subjectId String?`, `orgId String?`, `action String`, `entityType String`, `details Json?`, `createdAt DateTime` | Records actions used for statistics. It can reference the user who acted and the user involved. |
| `OAuthAccount` | `id String`, `userId String`, `provider OAuthProvider`, `providerId String` | Links a user to a Google or 42 account. The `provider` and `providerId` pair is unique. |
| `OAuthState` | `id String`, `stateHash String`, `operation OAuthOperation`, `userId String?`, `expiresAt DateTime` | Stores temporary OAuth flow state and distinguishes login from linking an external account. |
| `OAuthLoginCode` | `id String`, `codeHash String`, `browserHash String`, `userId String`, `expiresAt DateTime` | Stores data for the temporary code used to complete OAuth login. |

### Constraints and data deletion

- **Friendships.** PostgreSQL prevents users from sending requests to themselves
  and prevents duplicate rows for the same pair of users, even
  when requester and recipient are reversed.
- **Tasks.** Deleting a task cascades to its associated comment
  and attachment rows. If a comment author’s account is deleted,
  the comment remains and `authorId` is set to `NULL`.
- **History.** In `Notification` and `ActivityLog`, `orgId` is retained
  without a foreign key to `Organization`. This preserves
  notifications and logs even after the organization is deleted.

Relationship and constraint details are available in the
[Prisma models](backend/prisma/schema) and
[SQL migrations](backend/prisma/migrations).


## Features

| Feature | Description | Contributions |
| --- | --- | --- |
| Registration and login | Email and password registration, login, session management in the interface, and logout. | `fmontini` — backend. `lluciani` — frontend. |
| Google and 42 login | OAuth login and linking an external account to a profile. | `fmontini` — backend implementation. `lottavi` — frontend login flow integration. |
| Profile and avatar | Profile editing, avatar uploads, and account deletion. | `fmontini` — backend. `lluciani` — profile page. `apintauro` — closing real-time connections when an account is deleted. |
| User search and friendships | Search by display name or email, sending, accepting, rejecting, and canceling requests, removing friends, and viewing their online status. | `fmontini` — APIs, Friends page, and friend presence integration. |
| Organizations, members, and permissions | Organization and member management. Moderator, member, and guest roles determine the operations allowed within each organization. | `apintauro` — APIs and server permission checks. `lottavi` — screens, member management, and interface checks. |
| Projects and board | Management of projects and their tasks. Tasks can be assigned, ordered, and moved between board columns using drag and drop. | `apintauro` — project and task APIs. `lottavi` — project management screens. `lluciani` — board and drag and drop. |
| Task details and comments | Viewing and editing task details, managing deadlines, and discussing tasks through comments. | `apintauro` — task and comment APIs. `lluciani` — details screen. |
| Attachments | Uploading, previewing, downloading, and removing files associated with tasks. The interface displays upload progress. | `apintauro` — backend file management and permissions. `lluciani` — attachment interface. |
| Real-time collaboration | The board and task details receive updates without reloading the page. The board also shows who is viewing it. | `apintauro` — Socket.IO connection management and frontend integration. |
| Notifications | Notification center with an unread indicator and read status management. The system includes friendship notifications. | `apintauro` — backend notification system. `fmontini` — friendship notifications. `lluciani` — indicator and notification center. |
| Advanced task search | Task search with filters, sorting, and pagination. | `apintauro` — API and search screen. |
| Activity statistics | Dashboard showing an organization’s activity based on actions recorded by the backend. | `apintauro` — activity log, API, and dashboard. |
| Import and export | Importing and exporting projects and their tasks in JSON or CSV format. | `apintauro` — APIs and file handling. `lottavi` — import/export screen. |
| Multilingual interface | Interface available in Italian, English, and Spanish, with the language preference saved in the profile. | `lluciani` — initial translation setup and profile selector. `fmontini` — backend preference storage. |
| Privacy and terms of service | Dedicated privacy policy and terms of service pages, accessible before login. | `lluciani` — initial structure and routes. `lottavi` — content and screens. |

## Modules and scoring

The modules were chosen to build a collaborative management application where
teams can organize work, manage access, and see updates while
using the same board.

| Subject module | Type | Points | Rationale and implementation | Contributions |
| --- | --- | ---: | --- | --- |
| Frontend and backend frameworks (§IV.1, p. 12) | Major | 2 | Angular organizes the interface into components and screens. NestJS structures APIs by functional area. | `lluciani`, `lottavi`, `fmontini`, `apintauro` |
| Real-time features with WebSocket or equivalent technology (§IV.1, p. 12) | Major | 2 | Socket.IO maintains communication between browser and server. Connections are grouped by user, organization, and board, so each update reaches the relevant clients. | `apintauro` — infrastructure and integration. `fmontini` — friend presence. |
| User management and authentication (§IV.3, p. 14) | Major | 2 | Users access their personal area, update their profile and avatar, add friends, and view their online status. The app provides a default avatar. | `fmontini` — backend, friendships, and Friends page. `lluciani` — login and profile screens. |
| Advanced permission system (§IV.3, p. 14) | Major | 2 | The backend enforces moderator, member, and guest permissions. The interface displays the actions available to each role. The global user management required by the module remains to be completed. | `apintauro` — backend checks. `lottavi` — interface checks and role management. |
| Organization system (§IV.3, p. 14) | Major | 2 | Organizations separate the projects and work of different groups. Authorized users can create, edit, and delete organizations and add or remove members. | `apintauro` — backend. `lottavi` — frontend. |
| Database ORM (§IV.1, p. 12) | Minor | 1 | Prisma defines models, generates the client used by the backend to access PostgreSQL, and manages schema migrations. | `fmontini` — initial setup and user and friendship models. `apintauro` — management application models and related migrations. |
| Notification system (§IV.1, p. 12) | Minor | 1 | The notification center alerts users to management and friendship events and retains read status. Coverage of create, update, and delete operations needs to be verified. | `apintauro` — backend. `fmontini` — friendship notifications. `lluciani` — notification center and indicator. |
| Real-time collaboration (§IV.1, p. 12) | Minor | 1 | Two users can work on the same board and see task and comment updates. The board also indicates who is viewing it. | `lluciani` — board and task details. `apintauro` — synchronization between users. |
| Advanced search (§IV.1, p. 13) | Minor | 1 | Search helps users find tasks across organizations with filters, sorting, and pagination. | `apintauro` — API and interface. |
| File upload and management (§IV.1, p. 13) | Minor | 1 | Users can add documents and images to tasks, view upload progress, open a preview when available, and remove files. The backend checks access and file validity. Browser-side validation needs to be verified. | `apintauro` — backend. `lluciani` — attachment interface. |
| Support for at least three languages (§IV.2, p. 13) | Minor | 1 | The interface offers Italian, English, and Spanish. Users can change language and save their preference in their profile. | `lluciani` — translation system and selector. `fmontini` — preference storage. |
| OAuth 2.0 authentication (§IV.3, p. 14) | Minor | 1 | Users can log in with a Google or 42 account. | `fmontini` — backend. `lottavi` — frontend integration. |
| User activity statistics (§IV.3, p. 14) | Minor | 1 | A dashboard shows an organization’s activity based on actions recorded by the backend. | `apintauro` — activity log, API, and dashboard. |
| Data import and export (§IV.8, p. 19) | Minor | 1 | Projects and their tasks can be exported and imported in JSON or CSV. Incoming data is validated before saving. | `apintauro` — APIs and validation. `lottavi` — interface. |

**Theoretical total for the selected modules:** 5 Major × 2 + 9 Minor × 1 = **19 points**.\
**Threshold required by the subject:** **14 points**.


## Individual contributions

### `fmontini` — Francesca

- Developed backend registration and authentication, Google and 42 login,
  profile and avatar management, and user search.
- Implemented friend requests, related notifications, the Friends page,
  and online status integration between friends.
- Wrote automated tests for authentication, profile, and friendship flows.

One challenge was handling the transition from the OAuth provider
to the application. The backend issues a single-use code at the end of the flow:
the frontend exchanges it for the application token, keeping the token out
of the redirect URL.

### `apintauro` — Antonio

- Set up the initial application structure, Docker Compose startup,
  the Nginx gateway, GitHub Actions checks, and OpenAPI specification generation.
- Developed APIs for organizations, permissions, projects, tasks,
  comments, search, attachments, and data import and export.
- Implemented real-time synchronization, the backend notification system,
  and the statistics dashboard.

One challenge was sending updates to the relevant clients.
He organized Socket.IO connections into groups by user,
organization, and board, allowing the server to forward each event
to the relevant people.

### `lottavi` — Leonardo

- Developed organization and project screens, member management,
  and the interface actions available according to each role.
- Integrated Google and 42 login into the frontend and built
  the data import/export screen.
- Developed the privacy policy and terms of service pages.

One challenge was handling the return from the OAuth provider in the browser.
He built the screen that receives the code, completes login
through the backend, and displays a message if the user cancels
authorization or the request fails.

### `lluciani` — Luigi

- Developed the initial frontend structure, registration, login, and
  profile screens, and translation configuration for Italian,
  English, and Spanish.
- Built the board with drag and drop, task details with deadlines
  and comments, and the attachment interface.
- Developed the notification center and unread indicator.

One challenge was providing feedback during attachment uploads.
He connected the progress bar to HTTP request events
and added messages for files that are not allowed, too large, or rejected
during upload.

## Instructions

### Prerequisites

- Docker running and Docker Compose available through `docker compose`.
  The project toolchain configuration specifies Docker 29 and Compose 5
  as the minimum versions.
- Bash and OpenSSL, used to prepare the configuration and HTTPS certificate.
- Git to clone the repository.

Node.js, npm, and PostgreSQL are provided by the containers for standard startup.

### Startup

1. Clone the repository and enter its directory.

   ```bash
   git clone https://github.com/Francesca993/ft_transcendence.git
   cd ft_transcendence
   ```

2. Start the application from the repository root.

   ```bash
   bash scripts/start.sh -d
   ```

   The script creates `.env` from `.env.example` if it is missing, generates local secrets,
   and prepares the HTTPS certificate. Docker Compose builds the images,
   starts PostgreSQL, applies Prisma migrations, and starts the application.
   The `-d` option keeps the services running in the background.

3. Open [https://localhost](https://localhost) in your browser and create an account
   on the registration page. If you changed `HTTPS_PORT` in `.env`,
   add the port to the address. If the browser reports that the local
   certificate authority is not trusted, follow the HTTPS certificate procedure
   in the [Local HTTPS certificate setup](docs/DEVELOPMENT_GUIDE.md#local-https-certificate-setup).

### Configuring Google and 42 login

To try Google or 42 login, fill in the `.env` variables
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` or
`FORTYTWO_CLIENT_ID` and `FORTYTWO_CLIENT_SECRET`, depending on the provider
you want to use. In the provider’s dashboard, register the exact callback URL
configured in `.env`. The default URLs are:

- Google: `https://localhost/api/auth/oauth/google/callback`
- 42: `https://localhost/api/auth/oauth/42/callback`

After updating `.env`, run `bash scripts/start.sh -d` again.
Email and password login is available without configuring OAuth.
Keep real credentials in your local `.env` file.

### Service status and shutdown

```bash
docker compose ps -a
docker compose logs backend
docker compose down
```

The first command shows service status, including migrations that have already
finished. The second shows backend logs. The third stops
the application and preserves data in Docker volumes.

## Resources

- [Angular](https://angular.dev/) — components, navigation, and form management.
- [NestJS](https://docs.nestjs.com/) — modules, controllers, validation, and authentication.
- [Prisma ORM](https://www.prisma.io/docs/orm) and
  [PostgreSQL](https://www.postgresql.org/docs/) — models, relationships, and migrations.
- [Socket.IO](https://socket.io/docs/v4/) — connections and real-time updates.
- [Docker Compose](https://docs.docker.com/compose/) — service startup and configuration.
- [Development Guide](docs/DEVELOPMENT_GUIDE.md) and
  [project OpenAPI specification](backend/api.json) — internal instructions and
  API structure.



### Use of artificial intelligence

We used artificial intelligence to support development through
debugging, code review, automated test preparation,
and research into technical information and sources. It also helped us
evaluate possible solutions and reason about how to write or improve
parts of the code. The team evaluated the suggestions and decided
which ones to integrate into the project.

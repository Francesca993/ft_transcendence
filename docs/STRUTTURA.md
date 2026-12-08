# Struttura del repository

Documento usato per descrivere la responsabilità di ogni cartella e le regole per l'uso.

A runtime girano tre servizi:

- `gateway` (Nginx)
- `backend` (NestJS)
- `db` (PostgreSQL)

Più il job one-shot `migrate`, che applica le migrazioni Prisma all'avvio.

## Radice

- `certs/` — Certificato HTTPS locale e autorità che lo firma, creati da `scripts/gen-cert.sh` e montati nel gateway; versionato solo `.gitkeep`.
- `nginx/` — Gateway, unico servizio esposto: termina TLS, serve la build di Angular e inoltra `/api` e `/socket.io` (upgrade WebSocket) al backend.
  - `templates/` — Template di configurazione Nginx (`*.template`), renderizzati con `envsubst` all'avvio.
  - `docker-entrypoint.d/` — Script eseguiti all'avvio prima di Nginx; qui il certificato self-signed di riserva, quando `certs/` è vuota.
- `frontend/` — SPA Angular.
- `backend/` — API REST e gateway WebSocket NestJS; unico accesso al database, tramite Prisma.
- `scripts/` — Script di supporto all'avvio con un solo comando e alla verifica dello stack (es. generazione di `.env` con secrets casuali).
- `docs/` — Materiale interno (subject, bozze, questo documento). (da non versionare)

File in radice:

- `README.md` (in inglese, richiesto dal subject)
- `compose.yaml` (orchestrazione)
- `.env.example` (da creare)
- `.gitignore`

## frontend/

`src/` contiene `main.ts`, `index.html` e gli stili globali;
`src/app/` è la radice applicativa (provider in `app.config.ts`, rotte root in `app.routes.ts`, componente radice) e ospita le cartelle seguenti.

- `public/` — Asset statici copiati nella build (favicon, avatar di default).
  - `i18n/` — Dizionari JSON per lingua (en, it e una terza), caricati a runtime.
- `src/app/core/` — Servizi singleton e infrastruttura applicativa, istanziati una sola volta all'avvio.
  - `api/` — Client HTTP tipizzato (tipi generati da `backend/api.json`) e mappatura degli errori in codici traducibili.
  - `auth/` — Stato di sessione, guard di rotta (autenticazione, ruolo) e interceptor per 401/refresh. I token viaggiano in cookie `HttpOnly`: il frontend non li legge né li memorizza.
  - `realtime/` — Connessione Socket.IO condivisa, ingresso/uscita dalle stanze, presenza, riconnessione con risincronizzazione dello stato.
  - `i18n/` — Configurazione Transloco, selettore di lingua, sincronizzazione di `<html lang>`.
  - `layout/` — Shell applicativa: header, navigazione, footer con i link a Privacy Policy e Terms of Service.
- `src/app/shared/` — Elementi riusabili privi di logica di dominio.
  - `ui/` — Componenti di presentazione (pulsanti, modali, campi form, avatar).
  - `pipes/` — Pipe di formattazione pure.
  - `directives/` — Direttive riusabili (gestione del focus, accessibilità).
- `src/app/features/` — Un'area funzionale per cartella, caricata in lazy loading, con rotte, pagine, componenti e stato locale propri.
  - `auth/` — Login, registrazione, callback OAuth.
  - `profile/` — Profilo proprio e pubblico, modifica dati, avatar, lingua.
  - `friends/` — Richieste di amicizia, elenco amici, stato online.
  - `organizations/` — Elenco e dettaglio, gestione di membri e ruoli.
  - `projects/` — Elenco e gestione dei progetti di un'organizzazione.
  - `board/` — Board kanban: colonne, drag & drop, dettaglio task con commenti e allegati, aggiornamenti in tempo reale.
  - `notifications/` — Centro notifiche.
  - `search/` — Ricerca con filtri, ordinamento e paginazione.
  - `analytics/` — Dashboard dell'attività utente e grafici.
  - `data-tools/` — Export e import dei dati.
  - `admin/` — Gestione utenti e ruoli di sistema (solo ADMIN).
  - `legal/` — Privacy Policy e Terms of Service.

## backend/

- `prisma/` — Modello dati e migrazioni.
  - `schema/` — Schema Prisma suddiviso per dominio (un file per area).
  - `migrations/` — Migrazioni SQL versionate, applicate dal job `migrate`.
- `src/` — Codice applicativo. Ogni cartella, escluso `common/`, è un modulo NestJS (`*.module.ts`, controller, service, `dto/`).
  - Infrastruttura:
    - `prisma/` — `PrismaService`: connessione al database e ciclo di vita del client.
    - `common/` — Elementi condivisi.
      - `decorators/` — Decorator personalizzati non legati a un solo modulo (per ora nessuno).
      - `dto/` — DTO condivisi (paginazione, formato di errore).
      - `filters/` — Exception filter: mappano le eccezioni in risposte con `code` stabile.
      - `pipes/` — Pipe di validazione e trasformazione.
      - `domain-errors.ts`, `prisma-errors.ts`, `transforms.ts` — Errori usati da più moduli, riconoscimento dei codici di errore Prisma, trasformazioni dei DTO.
    - `events/` — Catalogo tipizzato degli eventi di dominio e bus interno. I servizi emettono dopo il commit; notifiche, realtime e analytics li consumano. Analytics e le notifiche li ricevono tutti con `onAny`.
    - `health/` — Endpoint `/api/health` (liveness e ping al DB) per l'healthcheck Docker.
  - Moduli di dominio:
    - `auth/` — Registrazione, login, sessione via cookie JWT, refresh con rotazione, OAuth 2.0; `JwtAuthGuard` (con `JwtSecurityModule`) e decorator `@CurrentUser()` (id dell'utente autenticato).
    - `users/` — Profilo, avatar, profilo pubblico, preferenze (lingua).
    - `friends/` — Relazioni di amicizia (richiesta, accettazione, rimozione).
    - `admin/` — CRUD utenti e ruolo di sistema; riservato agli ADMIN.
    - `organizations/` — CRUD organizzazioni, membri, inviti.
    - `permissions/` — Matrice ruolo / azioni, `OrgPermissionGuard` e decorator `@OrgPermission(azione)`: il ruolo si cerca nell'organizzazione indicata da `:orgId` nel percorso.
    - `projects/` — CRUD progetti.
    - `tasks/` — CRUD task, assegnazione, stato, ordinamento (`position`) e `version` per l'optimistic locking.
    - `comments/` — Commenti sui task.
    - `files/` — Allegati dei task: upload, download, anteprima ed eliminazione; validazione di tipo, dimensione e magic bytes; storage su volume, accesso solo tramite backend. L'avatar resta in `users/`.
    - `search/` — Ricerca avanzata con filtri, ordinamento e paginazione.
    - `notifications/` — Persistenza e consegna delle notifiche a partire dagli eventi di dominio.
    - `realtime/` — Gateway Socket.IO: autenticazione dell'handshake con il token di accesso (`auth.token`), stanze per utente, per organizzazione (seguono le membership) e per board (aperte dal client con `board:join`), inoltro degli eventi di dominio, presenza online. Gli altri moduli lo usano tramite `RealtimeService`.
    - `analytics/` — ActivityLog (registro delle azioni, scritto a ogni evento di dominio) e statistiche aggregate. Dopo ogni riga avvisa l'organizzazione con `activity.recorded` tramite `RealtimeService`.
    - `data-tools/` — Export JSON/CSV e import validato con operazioni bulk.
- `test/` — Test end-to-end dell'API.

## Regole

### Contratto API

- `backend/api.json` è l'unica fonte del contratto tra frontend e backend: generato da NestJS (Swagger) con uno script del backend e versionato. Ogni modifica agli endpoint cambia questo file nella stessa PR, così la variazione del contratto è una diff.
- Il frontend ne genera i tipi in `src/app/core/api/` a ogni build. Sono file generati: non si modificano a mano e non si versionano (il percorso va aggiunto al `.gitignore`).
- La corrispondenza tra `api.json` e il codice è verificata in automatico (controllo da definire).
- Le risorse di un'organizzazione stanno sotto `/api/organizations/:orgId/...` (membri, progetti, task e, dentro i task, i commenti). Così il guard conosce l'organizzazione dal percorso e ogni query può filtrare per essa (controllo di appartenenza). Non si usano percorsi come `/api/tasks/:id`, che non dicono a quale organizzazione appartiene la risorsa. Dove il PDF di architettura dice altro, vale questa regola (vedi `SCOSTAMENTI_DAL_PDF.md`).

### Dipendenze tra cartelle

- Frontend:
  - `features/` può importare da `core/` e `shared/`;
  - `core/` solo da `shared/`;
  - `shared/` né da `core/` né da `features/`;
  - una feature non importa mai da un'altra feature.
- Backend: un modulo ne usa un altro solo tramite i provider che questo esporta (`exports`) o tramite gli eventi di `events/`, mai tramite i suoi file interni.
- Eccezione: le radici di composizione (`src/app/app.config.ts` e `src/app/app.routes.ts` nel frontend, `src/app.module.ts` nel backend) assemblano moduli e feature.
- Il rispetto delle regole è verificato dal lint (strumento da scegliere).

### README

- Il `README.md` non può referenziare file in `docs/` (ignorata da Git).

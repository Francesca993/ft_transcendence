# Guida allo sviluppo — ft_transcendence

Questa guida raccoglie i comandi utilizzati per configurare, avviare, verificare e aggiornare il progetto.

**Eseguire i comandi dalla radice del repository `ft_transcendence`, salvo diversa indicazione.**

## 1. Preparazione dell'ambiente

### Primo avvio con un solo comando

```bash
bash scripts/start.sh -d
```

Da un clone pulito crea `.env` se manca (con `scripts/gen-env.sh`) e il certificato HTTPS (con `scripts/gen-cert.sh`), costruisce le immagini e avvia lo stack in background. Senza `-d` resta in primo piano e mostra i log. Gli argomenti in più vanno a `docker compose up`.

Servono Docker con Compose e `openssl`. Applicazione: `https://localhost`. Gli stessi passaggi, uno alla volta, sono nelle sezioni seguenti.

Il certificato è firmato da un'autorità locale creata sul momento, la cui chiave viene cancellata subito dopo. Se c'è `certutil` (pacchetto `libnss3-tools`), `gen-cert.sh` la registra per Firefox, Chrome, Chromium e i browser derivati dell'utente (basta riavviare quelli aperti); altrimenti si importa a mano `certs/ca.crt` tra le autorità. I file stanno in `certs/` e non vanno versionati. Avviando con `docker compose` senza lo script, il gateway usa un certificato autofirmato e il browser mostra l'avviso.

### Generare il file `.env`

```bash
bash scripts/gen-env.sh
```

Crea `.env` a partire da `.env.example`, generando password e segreti casuali per i valori previsti dallo script.

- Se `.env` esiste già, non viene sovrascritto.
- Il file contiene informazioni riservate e non deve essere aggiunto a Git.
- Dopo l'introduzione di nuove variabili d'ambiente, verificare manualmente che siano presenti anche nel proprio `.env`.

## 2. Avvio e gestione dei container

### Avviare il progetto

```bash
docker compose up --build -d
```

Costruisce le immagini Docker e avvia lo stack in background, applicando le migrazioni Prisma previste all'avvio.

Da utilizzare al primo avvio e quando cambiano codice, configurazioni o dipendenze che richiedono una nuova build.

Applicazione: `https://localhost`.

### Verificare i container

```bash
docker compose ps -a
```

Mostra lo stato dei servizi. Il container `migrate` deve terminare con codice `0` dopo l'applicazione delle migrazioni.

### Consultare i log

```bash
docker compose logs backend
docker compose logs migrate
```

Il primo comando mostra i log del backend NestJS; il secondo quelli delle migrazioni Prisma.

### Fermare lo stack

```bash
docker compose down
```

Ferma e rimuove i container mantenendo i dati persistenti del database.

**Attenzione:** `docker compose down -v` elimina anche i volumi, compresi quelli contenenti i dati persistenti. Non utilizzarlo senza una ragione precisa.

## 3. Database e Prisma

### Rigenerare il Prisma Client

Dalla cartella `backend`:

```bash
DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" \
npx prisma generate
```

Rigenera il client TypeScript dai modelli Prisma. Non crea tabelle e non modifica il database.

La generazione viene già eseguita durante la build Docker e nei controlli CI del backend.

### Creare una migrazione

Dopo aver modificato lo schema in `backend/prisma/schema/`, dalla radice:

```bash
docker compose build migrate
```

Quindi:

```bash
docker compose run --rm \
  --volume "$PWD/backend/prisma:/app/prisma" \
  migrate npx prisma migrate dev --name nome_modifica --create-only
```

Genera il file SQL della nuova migrazione senza applicare quella appena creata. Potrebbe applicare eventuali migrazioni precedenti ancora pendenti.

Controllare sempre il SQL generato prima di procedere.

Per applicare le migrazioni attraverso lo stack:

```bash
docker compose up --build -d
```

Versionare insieme le modifiche allo schema e le nuove migrazioni. Non modificare migrazioni già condivise e applicate.

## 4. Autenticazione JWT

### Endpoint disponibili

| Metodo | Endpoint | Funzione |
|---|---|---|
| POST | `/api/auth/register` | Registrazione utente |
| POST | `/api/auth/login` | Login e generazione access token JWT |
| GET | `/api/users/me` | Profilo autenticato e organizzazioni dell'utente |

Attualmente il login restituisce un access token JWT nel corpo della risposta.

Le richieste protette devono includere:

```http
Authorization: Bearer <access_token>
```

Il token viene verificato da `JwtAuthGuard`. Un token mancante, non valido o scaduto produce una risposta HTTP `401 Unauthorized`.

### Utilizzare il Guard negli altri moduli NestJS

Il modulo condiviso `JwtSecurityModule` configura `JwtService` ed esporta `JwtAuthGuard`.

Importare `JwtSecurityModule` nell'array `imports` del modulo NestJS che deve utilizzare il Guard.

Nel controller importare `JwtAuthGuard` e applicarlo alle route protette:

```typescript
@UseGuards(JwtAuthGuard)
```

Dopo la verifica del token, l'ID dell'utente autenticato è disponibile in:

```typescript
request.user.userId
```

Il tipo condiviso della richiesta si trova in:

```text
backend/src/auth/types/authenticated-request.type.ts
```

**Importante:** `JwtAuthGuard` verifica l'identità dell'utente, non i suoi permessi sulle risorse. Per le risorse di un'organizzazione (organizzazioni, progetti, task) i permessi si applicano con `@OrgPermission`: vedi la sezione 8.

Sessioni persistenti, refresh token, cookie HttpOnly e logout non fanno ancora parte di questo flusso implementato.

## 5. Test e controlli

### Test E2E con PostgreSQL isolato

```bash
bash scripts/test-registration.sh
```

Avvia un database PostgreSQL temporaneo, applica le migrazioni ed esegue i test HTTP E2E tramite Vitest e Supertest.

I test attuali verificano registrazione, login, JWT, profilo autenticato, Membership, isolamento delle organizzazioni e upload/download degli avatar.

Al termine vengono rimossi i container e i dati di test. Il database di sviluppo non viene utilizzato.

Comando equivalente:

```bash
bash scripts/ci.sh registration
```

### Controllare il backend

```bash
bash scripts/ci.sh backend
```

Esegue installazione dipendenze, generazione Prisma Client, controllo TypeScript, build, generazione/verifica OpenAPI, lint e test unitari.

### Controllare il frontend

```bash
bash scripts/ci.sh frontend
```

Installa le dipendenze, compila Angular ed esegue i test frontend.

### Verificare l'avvio dello stack

```bash
bash scripts/ci.sh stack
```

Avvia uno stack Docker separato e controlla le risposte di backend e frontend. Non utilizza i container dello sviluppo ordinario.

### Eseguire tutti i controlli

```bash
bash scripts/ci.sh all
```

Esegue backend, frontend, stack e test E2E.

### Eseguire solo i test unitari backend

Dalla cartella `backend`:

```bash
npm test
```

Esegue i test `*.spec.ts`, senza includere quelli E2E `*.e2e-spec.ts`.

### Avatar: contratto e copertura (13 novembre 2026)

`User.avatarUrl` è obbligatorio e ha default `default.png`. La migrazione
`20261113092518_default_user_avatar` aggiorna i precedenti valori null prima di
imporre il vincolo. Il valore è un filename, non un URL completo.

`POST /api/users/me/avatar` richiede JWT; accetta PNG/JPEG fino a 2 MiB e salva
un PNG 256 × 256 con nome UUID v4. Un upload non valido conserva il riferimento
e i file precedenti. Se l'aggiornamento del database fallisce, il nuovo file
viene rimosso; il default condiviso resta intatto. La sostituzione riuscita
rimuove il precedente avatar personalizzato.

`GET /api/users/:id/avatar` è pubblica, senza JWT. `UsersService` trova il
filename nel database e `AvatarService` apre lo stream: il default proviene da
`DEFAULT_AVATAR_PATH` (fallback `./assets/avatars/default.png`), i personalizzati
da `AVATAR_UPLOAD_DIR` (fallback `./uploads/avatars`). Sono ammessi soltanto
`default.png` o UUID v4 con estensione `.png`. Risposte: 200 `image/png`, 400
per filename non conforme, 404 per utente o file assente.

La suite `backend/test/avatar.e2e-spec.ts` usa PostgreSQL dedicato con nome
terminante in `_test`, utenti con prefisso casuale e due directory temporanee:
una per gli upload e una con una copia del PNG predefinito del repository.
Ripristina le variabili d'ambiente e rimuove solo le proprie risorse.
I test confrontano l'intero corpo binario HTTP con il file atteso e controllano
con Sharp formato e dimensioni del PNG convertito da JPEG. Coprono anche GET
senza JWT, filename con traversal, file mancante e rifiuto dell'upload iniziale.
I test unitari verificano inoltre la conservazione del default sia dopo upload
riuscito sia dopo errore del database e il rifiuto di filename non conformi.
Le aspettative di registrazione e profilo sono aggiornate al default non nullo.

Verifica locale dalla cartella `backend`:

```bash
npm test -- test/avatar.service.spec.ts
npm test
npx tsc --noEmit -p tsconfig.json
```

Per gli E2E usare il runner Docker sopra; in alternativa occorrono
`TEST_DATABASE_URL` verso un database dedicato già migrato e
`JWT_ACCESS_SECRET` configurato. Non eseguire reset sul database di sviluppo.

Esito del 13 novembre 2026:

- `npm test -- test/avatar.service.spec.ts`: 24/24 test superati.
- `npm test`: 107/107 test unitari superati (10 file).
- `bash scripts/test-registration.sh` dalla radice: 107/107 E2E superati
  (5 file, inclusi 15 test avatar). Applicate tutte le sette migrazioni soltanto
  al PostgreSQL temporaneo `registration_test`; container e rete rimossi.
- Lint sui tre file di test modificati (`npx oxlint --type-aware test/avatar.service.spec.ts test/avatar.e2e-spec.ts test/auth.e2e-spec.ts`): superato.
- `git diff --check`: superato.
- `npx tsc --noEmit -p tsconfig.json`: superato dopo rigenerazione del client
  Prisma locale. Il primo tentativo segnalava `activityLog` e
  `ActivityLogUncheckedCreateInput` assenti dal client generato non aggiornato.
  Eseguito `DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" npx prisma generate`,
  che genera codice senza connettersi al database.

Nessun test fallito, nessun bug applicativo rilevato e nessun controllo richiesto
rimasto bloccato. L'intervento modifica test e documentazione, senza nuove
dipendenze, modifiche applicative, allo schema, alle credenziali o a Compose.
La modifica locale preesistente ad `avatar.service.ts` (rimozione di un import
inutilizzato) è stata preservata. Non sono stati eseguiti commit o push.

## 6. OpenAPI

Dalla cartella `backend`:

```bash
npm run api:generate
```

Rigenera `backend/api.json` a partire dai controller e dai DTO NestJS.

Eseguire il comando quando cambiano endpoint, parametri, risposte o documentazione Swagger.

`api.json` è versionato e rappresenta il contratto API condiviso con il frontend.

Dopo la generazione, verificare le modifiche:

```bash
git diff -- backend/api.json
```

Il controllo CI del backend verifica che il documento generato sia coerente con il file versionato.

## 7. Git e pull request

### Aggiornare `main`

```bash
git switch main
git pull --ff-only origin main
```

Passa alla branch principale e scarica gli aggiornamenti senza creare automaticamente un merge commit.

Verificare prima di non avere modifiche locali da conservare.

### Creare una branch di lavoro

```bash
git switch -c nome-branch
```

Crea una nuova branch a partire dal commit corrente.

### Verificare le modifiche

```bash
git status
git diff --stat
```

Mostra i file modificati e un riepilogo delle differenze non ancora aggiunte all'indice Git.

### Creare un commit

```bash
git add percorso/file
git commit -m "tipo(area): descrizione"
```

Aggiunge i file selezionati e crea un commit con un messaggio descrittivo.

### Pubblicare una nuova branch

```bash
git push -u origin nome-branch
```

Pubblica la branch e configura il collegamento con il repository remoto.

### Aprire la PR e procedere al merge

Dalla branch di lavoro, con tutte le modifiche già committate:

```bash
bash scripts/merge_branch.sh "Titolo della pull request"
```

Lo script di progetto:

1. Pubblica la branch.
2. Crea o riutilizza la pull request.
3. Attende i controlli CI su GitHub.
4. Chiede conferma prima di eseguire il merge.
5. Dopo il merge, torna su `main` e lo aggiorna.

Richiede GitHub CLI (`gh`) installata e autenticata.

**Non eseguire il merge senza aver verificato modifiche, test e documentazione.**

## 8. Permessi nelle route di un'organizzazione

Le risorse di un'organizzazione stanno sotto `/api/organizations/:orgId/...`. Dopo `JwtAuthGuard`, il guard `OrgPermissionGuard` cerca il ruolo dell'utente in quell'organizzazione e lo confronta con la matrice (`backend/src/permissions/permissions.matrix.ts`):

- chi non è membro riceve `404` (`ORGANIZATION_NOT_FOUND`), così non si scopre se un'organizzazione esiste;
- chi è membro ma ha un ruolo che non basta riceve `403` (`INSUFFICIENT_ROLE`).

Si applica con un decorator per route:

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

- Il modulo del controller deve importare `JwtSecurityModule` e `PrismaModule`.
- Una route che usa il guard senza `@OrgPermission(...)` risponde `500`: è un errore di configurazione, non un permesso mancante.
- `@CurrentUser()` (in `backend/src/auth/decorators/`) restituisce l'id dell'utente autenticato.
- Il servizio non decide chi può fare cosa: cerca sempre la risorsa insieme alla sua organizzazione (`where: { id, orgId }`), quindi una risorsa di un'altra organizzazione risulta "non trovata".
- Due regole dipendono dalla risorsa, non solo dal ruolo. Eliminare un commento: la rotta usa `comment:delete-own` (moderatori e membri) e poi `CommentsService.remove` lascia passare l'autore oppure chi ha `comment:delete` (i moderatori). Stessa cosa per un allegato, con `attachment:delete-own` e `attachment:delete`. Un ospite può scaricare e vedere l'anteprima, non caricare né eliminare.

### Allegati

`/api/organizations/:orgId/projects/:projectId/tasks/:taskId/attachments`

- `GET` elenco, dal più vecchio.
- `POST` multipart, campo `file`. PNG, JPEG, GIF, WebP o PDF, fino a 10 MiB e al massimo 20 per task. Il tipo si decide dai magic bytes e poi da una decodifica (immagine) o dal trailer `%%EOF` (PDF), non dall'estensione né dal `Content-Type` inviato. L'estensione del nome mostrato segue il tipo rilevato.
- `GET :attachmentId/content` restituisce i byte originali. Senza query è un'anteprima (`Content-Disposition: inline`); `?download=true` forza il download. La risposta porta `nosniff` e `Content-Security-Policy: sandbox`.
- `DELETE :attachmentId` toglie il file e la riga. Eliminare il task, il progetto o l'organizzazione toglie anche i file di quei task dal disco, dopo il commit. Le directory rimaste vuote vengono tolte.

Il file sta in `ATTACHMENT_UPLOAD_DIR/<orgId>/<projectId>/<taskId>/<attachmentId>`. Il percorso non è una colonna: l'id è il nome sul disco. I byte passano da `.incoming` e vengono spostati lì solo dopo la riga. All'avvio un file in `.incoming` con riga viene completato, uno senza riga viene cancellato, e un file finale senza riga viene cancellato.

## 9. Eventi di dominio e registro delle attività

I servizi che modificano dati emettono un evento **dopo** la scrittura riuscita, con `EventBus.emit(nome, payload)` (`backend/src/events/`). Il catalogo è in `domain-events.ts`: un evento nuovo si aggiunge lì, con il suo payload tipizzato.

- Chi vuole un solo evento usa `bus.on('task.moved', ...)`; chi li vuole tutti usa `bus.onAny(...)`.
- Un handler che fallisce viene scritto nel log e non fa fallire la richiesta. Gli eventi sono in memoria e non vengono ripetuti: se il processo si ferma subito dopo la scrittura, l'evento si perde.
- Il modulo `analytics` scrive una riga di `ActivityLog` per ogni evento: chi (`userId`), dove (`orgId`), che azione su che tipo di entità (`action`, `entityType`, `entityId`) e i dati extra dell'evento in `details` (per esempio la colonna di partenza e di arrivo di un `task.moved`). Un evento nuovo entra nel registro senza modifiche. Le statistiche si leggono con `GET /api/organizations/:orgId/analytics/activity` (periodo `from` incluso e `to` escluso, fuso orario `timeZone`), contano le righe del registro, quindi un nuovo tipo di conteggio va aggiunto in `analytics.service.ts`. `activities` conta tutte le azioni. Task e commenti contano solo finché esistono. Un task conta come in corso o completato se ora è in quella colonna, una volta sola, alla data del suo ultimo arrivo lì (uno creato direttamente in quella colonna non conta): spostarlo avanti e indietro non aumenta i numeri, e riaprirlo o eliminarlo cambia anche quelli di un periodo passato.
- Il gateway `realtime` li inoltra ai client collegati, ognuno nella stanza dell'organizzazione o della board (sezione 10).
- Il registro non ha vincoli verso l'organizzazione (le righe restano dopo che è stata eliminata) e perde solo il riferimento all'utente se l'utente viene eliminato.
- `notifyUserIds`, quando c'è, è la lista di account da avvisare dopo che la loro riga non c'è più (organizzazione eliminata, task eliminato, autore di un commento cancellato, chi aveva caricato un allegato). Non finisce nel registro: è una lista di account.

### Notifiche

`NotificationsService` ascolta tutti gli eventi e salva una riga per chi è coinvolto, mai per chi ha compiuto l'azione.

- Aggiungere o togliere un membro avvisa quella persona. Assegnare un task avvisa l'assegnatario. Un commento, un allegato o uno spostamento avvisano l'assegnatario del task. Modificare un task avvisa l'assegnatario; se l'assegnatario cambia, la notifica di modifica va a chi c'era prima e quella di assegnazione a chi arriva.
- Creare, rinominare o eliminare un progetto, e rinominare l'organizzazione, avvisa gli altri membri. Eliminare l'organizzazione li avvisa lo stesso, perché gli id sono stati letti prima della cancellazione.
- Creare un task o un'organizzazione non avvisa nessuno di per sé: nel primo caso conta l'assegnazione, nel secondo l'unico membro è chi l'ha creata.

`GET /api/notifications` è l'inbox di chi è autenticato, dalla più recente, con `page` e `pageSize`. `unread=true` tiene solo quelle non lette. `PATCH /api/notifications/:id` con `{ "read": true | false }` segna la riga; quella di un altro è `NOTIFICATION_NOT_FOUND`. Le righe restano dopo l'organizzazione. Cancellare l'account le toglie. `entityId` è la cosa dell'evento: il task per un evento di task (`taskId` resta vuoto), il progetto per un evento di progetto, il commento o l'allegato quando c'è anche `taskId`.

Alla creazione il server manda `notification.created` alle schede di quell'utente, e `notification.updated` quando cambia il letto. Non sono eventi di dominio.

## 10. Tempo reale (Socket.IO)

Il gateway è in `backend/src/realtime/` ed è raggiungibile su `/socket.io/`, attraverso nginx come il resto delle API.

### Connessione

Dal frontend ci si collega con il token di accesso e si aspetta `ready` prima di contare sulla connessione:

```typescript
const socket = io({ auth: { token }, transports: ['websocket'] });
socket.on('ready', () => { /* connessione pronta: ricaricare i dati mostrati e riaprire la board */ });
socket.on('unauthorized', () => { /* token mancante, non valido o account cancellato */ });
socket.on('too_many_connections', () => { /* più di 10 connessioni aperte dallo stesso utente */ });
```

- Il server chiude la connessione quando il token scade e il client si ricollega con un token nuovo.
- Il server non ripete gli eventi persi mentre il client era scollegato. Dopo ogni `ready` il client ricarica via HTTP quello che mostra.

### Stanze

- **Organizzazioni:** il server mette la connessione nelle stanze di tutte le organizzazioni dell'utente, e la sposta da solo quando l'utente viene aggiunto o tolto, o quando crea un'organizzazione.
- **Board:** il client le apre e le chiude. La risposta arriva come ack:

```typescript
const reply = await socket.emitWithAck('board:join', { projectId });
// { ok: true } oppure { ok: false, code }
await socket.emitWithAck('board:leave', { projectId });
```

| `code` | Quando |
|---|---|
| `NOT_READY` | Il messaggio è arrivato prima di `ready` |
| `INVALID_PAYLOAD` | Manca `projectId` o non è un UUID |
| `PROJECT_NOT_FOUND` | Il progetto non esiste o l'utente non è membro della sua organizzazione (stessa risposta nei due casi) |
| `TOO_MANY_BOARDS` | La connessione ha già 5 board aperte |

Dopo una riconnessione le organizzazioni tornano da sole, le board vanno riaperte.

Chi è sulla board riceve `board.viewers` ogni volta che qualcuno la apre, la chiude, si scollega o viene tolto dall'organizzazione:

```typescript
socket.on('board.viewers', ({ orgId, projectId, viewers }) => {
  // viewers: { id, displayName }[], ordinati per nome e poi per id, una voce per utente anche con più schede
});
```

Lo riceve anche chi ha appena aperto la board, prima dell'ack. Non è un evento di dominio: non entra nel registro attività e non viene ripetuto dopo una riconnessione. Alla `ready` si riapre la board e arriva la lista aggiornata. Se il progetto o l'organizzazione vengono eliminati arriva il loro evento e la board non c'è più.

### Eventi

Il nome dell'evento è quello del catalogo in `src/events/domain-events.ts`, il contenuto è il payload così come lo emette il servizio. Tutti hanno `actorId` (chi ha agito, utile per ignorare le proprie azioni) e `orgId`.

| Eventi | Stanza | Altri campi |
|---|---|---|
| `organization.created`, `organization.updated`, `organization.deleted` | organizzazione | `entityId` |
| `member.added`, `member.removed` | organizzazione | `userId` |
| `project.created`, `project.updated`, `project.deleted` | organizzazione | `entityId` |
| `task.created`, `task.updated`, `task.deleted` | board | `projectId`, `entityId` |
| `task.assigned` | board | `projectId`, `entityId`, `assigneeId` |
| `task.moved` | board | `projectId`, `entityId`, `from`, `to` |
| `comment.created`, `comment.updated`, `comment.deleted` | board | `projectId`, `taskId`, `entityId` |
| `attachment.created`, `attachment.deleted` | board | `projectId`, `taskId`, `entityId` |

Chi viene tolto da un'organizzazione riceve ancora `member.removed` e poi più nulla da quell'organizzazione e dalle sue board.

`notification.created` e `notification.updated` non passano da queste stanze: arrivano solo alle schede di chi ha la notifica.

`activity.recorded` arriva alla stanza dell'organizzazione dopo che il modulo `analytics` ha scritto la riga di un'azione, e porta solo `orgId`: dice di rileggere le statistiche, non cosa è successo. La dashboard rilegge al più una volta al secondo. Un cambio di ruolo non è un evento di dominio, quindi non lo manda.

### Dal backend

Si usa `RealtimeService`, esportato da `RealtimeModule`:

- `isOnline(userId)` e `onlineAmong(userIds)` dicono chi è collegato;
- `emitToUser(userId, evento, dati)` manda un messaggio a tutte le schede di quell'utente;
- `emitToOrg(orgId, evento, dati)` lo manda a tutti i membri collegati, ospiti compresi;
- `onPresenceChange((userId, online) => ...)` avvisa quando un utente si collega o si scollega del tutto;
- `disconnectUser(userId)` chiude tutte le connessioni di un utente; `UsersService.deleteUser` lo chiama appena l'account è stato eliminato, e un nuovo collegamento con quel token viene rifiutato perché l'utente non esiste più. Per le richieste HTTP il token resta valido fino alla scadenza (15 minuti).

Un utente è online finché almeno una delle sue schede è collegata, e per altri 5 secondi dopo la chiusura dell'ultima, così un ricaricamento della pagina non lo segna offline e di nuovo online.

Presenza e stanze sono tenute in memoria: valgono con un solo processo del backend, come nel nostro Compose.

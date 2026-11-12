# Guida allo sviluppo — ft_transcendence

Questa guida raccoglie i comandi utilizzati per configurare, avviare, verificare e aggiornare il progetto.

**Eseguire i comandi dalla radice del repository `ft_transcendence`, salvo diversa indicazione.**

## 1. Preparazione dell'ambiente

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

Applicazione: `https://localhost` (certificato locale autofirmato).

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

I test attuali verificano registrazione, login, JWT, profilo autenticato, Membership e isolamento delle organizzazioni.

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

## 9. Eventi di dominio e registro delle attività

I servizi che modificano dati emettono un evento **dopo** la scrittura riuscita, con `EventBus.emit(nome, payload)` (`backend/src/events/`). Il catalogo è in `domain-events.ts`: un evento nuovo si aggiunge lì, con il suo payload tipizzato.

- Chi vuole un solo evento usa `bus.on('task.moved', ...)`; chi li vuole tutti usa `bus.onAny(...)`.
- Un handler che fallisce viene scritto nel log e non fa fallire la richiesta. Gli eventi sono in memoria e non vengono ripetuti: se il processo si ferma subito dopo la scrittura, l'evento si perde.
- Il modulo `analytics` scrive una riga di `ActivityLog` per ogni evento: chi (`userId`), dove (`orgId`), che azione su che tipo di entità (`action`, `entityType`, `entityId`) e i dati extra dell'evento in `details` (per esempio la colonna di partenza e di arrivo di un `task.moved`). Un evento nuovo entra nel registro senza modifiche.
- Il registro non ha vincoli verso l'organizzazione (le righe restano dopo che è stata eliminata) e perde solo il riferimento all'utente se l'utente viene eliminato.

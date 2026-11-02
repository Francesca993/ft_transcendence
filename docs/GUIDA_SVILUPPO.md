# Comandi utili

Eseguire i comandi dalla radice del progetto, salvo dove indicato diversamente.

## Creare il file .env — primo avvio

```bash
bash scripts/gen-env.sh
```

Crea `.env` a partire da `.env.example` e genera valori casuali per le password
e i segreti lasciati vuoti (`_PASSWORD=` e `_SECRET=`).
Se `.env` esiste già, non lo modifica e non aggiunge nuove variabili.
Il file `.env` non va committato né condiviso.

## Avviare il progetto

```bash
docker compose up --build -d
```

Costruisce le immagini e avvia il progetto in background. Prima avvia PostgreSQL,
poi applica le migrazioni mancanti e infine avvia backend e gateway.
Usarlo anche dopo aver ricevuto nuove migrazioni.
Con la configurazione predefinita, l'app è su `https://localhost` con certificato
locale autofirmato.

## Vedere lo stato dei container

```bash
docker compose ps -a
```

Mostra anche i container terminati. È normale che `migrate` sia terminato:
deve applicare le migrazioni e poi uscire con codice `0`.

## Leggere i log

```bash
docker compose logs migrate
```

Mostra se le migrazioni sono state applicate o perché sono fallite.

```bash
docker compose logs backend
```

Mostra i messaggi di avvio e gli errori del backend.

## Fermare il progetto mantenendo i dati

```bash
docker compose down
```

Ferma e rimuove i container e la rete. Mantiene i volumi e i dati del database.
Aggiungere `-v` eliminerebbe anche i volumi.

## Creare una nuova migrazione

Dopo aver modificato lo schema in `backend/prisma/schema/`, eseguire nell'ordine:

```bash
docker compose build migrate
```

Aggiorna l'immagine degli strumenti Prisma con lo schema appena modificato.

```bash
docker compose run --rm \
  --volume "$PWD/backend/prisma:/app/prisma" \
  migrate npx prisma migrate dev --name descrizione_modifica --create-only
```

Sostituire `descrizione_modifica` con un nome significativo, per esempio
`add_user_language`. Genera un nuovo `migration.sql` in
`backend/prisma/migrations/`, conservandolo sul computer grazie alla cartella
condivisa. Non applica la nuova migrazione; può applicare precedenti migrazioni
ancora pendenti. Il database locale di sviluppo viene avviato se necessario.

Controllare il file SQL prima di applicarlo, soprattutto se elimina o modifica
colonne. Se Prisma propone di azzerare il database, verificare prima la causa.

```bash
docker compose up --build -d
```

Include la nuova migrazione nell'immagine e la applica al database.

Condividere tramite Git sia lo schema sia la nuova migrazione. Non riscrivere
migrazioni già condivise e applicate. I colleghi devono solo aggiornare il codice
e avviare lo stack con `--build`, senza ricreare la migrazione.

## Aggiornare il client Prisma nell'editor

Dalla cartella `backend`, con le dipendenze già installate:

```bash
DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" \
  npx prisma generate
```

Rigenera il codice TypeScript usato per accedere ai modelli. Non crea tabelle
e non applica migrazioni. La URL fittizia serve solo a caricare la configurazione.
Docker e lo script CI backend eseguono già la generazione prima di compilare.

## Controllare il backend

```bash
bash scripts/ci.sh backend
```

Installa le dipendenze, genera il client Prisma ed esegue controllo TypeScript,
compilazione, lint e test unitari. Richiede Node.js e npm nelle versioni indicate
in `scripts/toolchain/toolchain.versions`.

## Controllare il frontend

```bash
bash scripts/ci.sh frontend
```

Installa le dipendenze, compila Angular ed esegue i test. Richiede Node.js e npm
nelle versioni previste dal progetto.

## Controllare l'avvio dello stack

```bash
bash scripts/ci.sh stack
```

Avvia uno stack Docker separato chiamato `ci` sulla porta HTTPS `8443` e controlla
che backend e frontend rispondano. Alla fine elimina container e volumi di
quello stack di test, senza eliminare i dati dello stack di sviluppo.

## Eseguire i test completi della registrazione

```bash
bash scripts/test-registration.sh
```

Usa `compose.test.yaml` per avviare un database temporaneo separato, applicare le
migrazioni ed eseguire le prove HTTP di registrazione. Controlla salvataggio,
lettura, hash della password, email duplicate e rifiuto dei dati non validi.
Alla fine elimina i container e i dati di test.

Lo stesso controllo è disponibile con:

```bash
bash scripts/ci.sh registration
```

## Eseguire tutti i controlli

```bash
bash scripts/ci.sh all
```

Esegue in sequenza i controlli di backend, frontend, stack e registrazione.
Richiede Docker, Node.js e npm.

## Eseguire solo i test unitari

Dalla cartella `backend`:

```bash
npm test
```

Esegue i file `*.spec.ts`, incluso `register.dto.spec.ts`. Il test del DTO
controlla i dati in memoria e non usa il database. Questo comando non esegue i
test HTTP `*.e2e-spec.ts` della registrazione.

## Aprire la pull request e portare il branch su main

Dal branch di lavoro, dopo aver committato tutte le modifiche:

```bash
bash scripts/merge_branch.sh "Titolo della pull request"
```

Lo script di Antonio pubblica il branch, apre o riutilizza la pull request,
aspetta i controlli GitHub e, se passano, chiede conferma prima del merge.
Dopo il merge torna su `main` e lo aggiorna. Richiede GitHub CLI (`gh`)
installata e autenticata.

I controlli automatici su GitHub si chiamano CI e sono configurati in
`.github/workflows/ci.yml`. Partono sulle pull request e sui push a `main`.

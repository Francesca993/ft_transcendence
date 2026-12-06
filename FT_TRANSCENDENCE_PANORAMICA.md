# ft_transcendence — Panoramica ufficiale dello stato del progetto

**Aggiornamento: 17 novembre 2026.** Prodotto concordato: gestionale collaborativo di organizzazioni, progetti e task, con board Kanban. Questa panoramica descrive il lavoro previsto e le evidenze disponibili; non certifica il superamento della valutazione.

La base backend è presente per utenti, organizzazioni, progetti e task. Il frontend offre la shell pubblica e, su GitHub, la registrazione. Il percorso gestionale completo non è ancora dimostrato. Le priorità sono accesso e sessione, schermate gestionali, collaborazione tra utenti, pagine legali e README.

## Come leggere e aggiornare il documento

- **Completato:** funzionalità interamente realizzata e verificata, con evidenza ripetibile.
- **Parziale:** esiste un'implementazione, ma mancano parti, integrazione o verifica conclusiva.
- **Da fare:** non è stata individuata un'implementazione della funzionalità.
- **Da verificare:** le evidenze non permettono di concludere, oppure le fonti divergono.

Le checklist indicano risultati da raggiungere, non singoli interventi tecnici. Una casella resta aperta finché il criterio di conclusione non è verificato. Per aggiornare uno stato, aggiungere l'evidenza (commit/PR e verifica), i contributori effettivi e solo le assegnazioni esplicite.


## Panoramica delle 12 aree

| Area | Stato delle funzionalità | Contributori del lavoro presente | Responsabilità futura esplicita |
|---|---|---|---|
| Infrastruttura e database | Parziale; avvio pulito e verifiche complessive da verificare | Antonio; Francesca993 per Prisma e avatar | Antonio: Swagger/OpenAPI; resto non assegnato nelle fonti |
| Autenticazione e utenti | API parziali; sessioni, amici e OAuth da fare; registrazione FE presente su GitHub | Francesca993; luys93 per registrazione FE | Francesca: Auth/Users nel perimetro Issue #6 |
| Interfaccia e navigazione | Shell e lingue parziali; pagine legali da fare nei contenuti | luys/luys93; Antonio per bootstrap? | Non individuata |
| Organizzazioni e permessi | API parziali; interfaccia e gestione admin da fare | Antonio  | Antonio: organizzazioni, Membership e permessi |
| Progetti e task | API parziali; board e commenti da fare | Antonio | Antonio: progetti, task e commenti |
| Collaborazione in tempo reale | Gateway con autenticazione, presenza e chi guarda la board; FE da fare | Antonio | Antonio: gateway e broadcast |
| Notifiche | Backend fatto: inbox salvata e segnata letta; badge e centro da fare | Antonio | Frontend: badge e centro notifiche |
| Ricerca avanzata | Parziale; API di ricerca per organizzazione presente, pagina da fare | Antonio | Non individuata |
| File allegati | Avatar parziale; allegati ai task fatti nel backend, manca il frontend | Francesca993 per l'avatar, Antonio per gli allegati | Frontend: anteprima, avanzamento, eliminazione |
| Analytics | Registro attività e API dei dati aggregati presenti; dashboard da fare | Antonio | Non individuata |
| Importazione ed esportazione | Parziale; API di export e import presenti, schermata da fare | Antonio | Non individuata |
| Documentazione e valutazione | Documenti interni presenti; README da fare; ruoli/team da verificare | Francesca993, Antonio, luys | Non individuata per il completamento documentale |

## Infrastruttura e database

**Previsto e requisito:** applicazione web con frontend, backend e database, container e avvio con un comando, HTTPS per ogni accesso esterno al backend, segreti esclusi da Git con `.env.example`, schema relazionale chiaro e uso simultaneo da più utenti (**obbligatori**, §III). Angular/NestJS contribuiscono al **Major framework**; Prisma al **Minor ORM**. CI e OpenAPI sono scelte progettuali, senza punti autonomi tra i moduli scelti.

**Già svolto — parziale:** Compose configura PostgreSQL, backend e gateway Nginx, con job di migrazione e inizializzazione del volume avatar. Nginx serve la build Angular e termina TLS; non c'è un container frontend separato a runtime. Presenti schema Prisma suddiviso per dominio, migrazioni, healthcheck, `.env.example`, regole Git per i segreti, workflow CI e generazione/controllo di `backend/api.json`.

- [x] Verificare il primo avvio da ambiente pulito con il comando documentato e migrazioni applicate, senza preparazioni manuali non dichiarate. Verificato il 22 novembre con `scripts/start.sh` da un clone pulito: migrazioni applicate, HTTPS attivo e funzioni provate attraverso il gateway.
- [x] Verificare persistenza, isolamento dei dati e azioni simultanee di più utenti, includendo le scritture concorrenti. Verificato il 22 novembre: i dati restano dopo il riavvio dello stack e del database (prova manuale); l'isolamento di ogni route del contratto e il lavoro simultaneo di sei utenti sono nei test `backend/test/isolation.e2e-spec.ts` e `backend/test/concurrency.e2e-spec.ts`.
- [ ] Verificare HTTPS su tutti gli ingressi esterni e la configurazione effettiva dei segreti; registrare l'esito dei controlli CI sul riferimento consegnato. Verificati il 22 novembre: solo la 443 è pubblicata, il TLS ammette la 1.2 e la 1.3, nessun file `.env` è tracciato o nelle immagini e nello storico non ci sono valori di segreti. Resta da registrare la CI sul riferimento consegnato.

**Conclusa quando:** da clone e database vuoti il comando documentato avvia l'app via HTTPS, i dati persistono e due utenti lavorano senza perdita o accesso improprio ai dati.

## Autenticazione e utenti

**Previsto e requisito:** registrazione e login sicuri con email/password (**obbligatorio**); profilo modificabile, pagina profilo, avatar predefinito/personalizzato, amici e stato online (**Major Standard user management and authentication**). OAuth è un **Minor** separato. Profili pubblici, richieste di amicizia, logout, refresh e cancellazione del proprio account sono previsti dal backlog; cookie HttpOnly e rotazione sono scelte progettuali, non prescrizioni testuali del subject.

**Già svolto — parziale:** registrazione backend con validazione e password salate tramite scrypt; login con JWT restituito come `accessToken` nel JSON e guard Bearer; lettura/modifica del proprio profilo e della lingua; API avatar e cancellazione account. Quest'ultima protegge il caso dell'ultimo moderatore e prevede pulizia avatar. Presenti test API, senza esecuzione in questa revisione. La PR #26 di luys93 aggiunge form di registrazione, chiamata API, validazione ed errori tradotti; il reindirizzamento finale punta a `/login`, pagina ancora assente nelle rotte esaminate.

**Da fare:** sessioni persistenti, refresh/rotazione e logout; login e profilo FE; profili pubblici, amici e presenza online; OAuth con collegamento dell'account previsto dal backlog. Nessun modello attuale per sessioni, amicizie o account OAuth. La cancellazione account richiede ancora flusso FE e verifica completa.


- [ ] Concludere il percorso registrazione → login → profilo → rinnovo sessione → logout, verificando validazione FE/BE e richieste non autorizzate.
- [ ] Rendere utilizzabili profili, avatar e cancellazione account dal browser, con gestione del caso ultimo moderatore.
- [ ] Concludere profili pubblici, richieste/lista/rimozione amici e stato online.
- [ ] Concludere OAuth con provider scelto dal team e collegamento sicuro a un account esistente.

**Conclusa quando:** due utenti completano i flussi previsti dal browser; il logout revoca la sessione, i profili rispettano i permessi e amicizie/presenza e OAuth funzionano. Il login di base può soddisfare l'obbligo senza rendere completo il Major utenti.

## Interfaccia e navigazione

**Previsto e requisito:** UI chiara, responsive e accessibile, soluzione di styling, validazione dei form e compatibilità con Chrome stabile senza warning/errori JavaScript (**obbligatori**). Tre traduzioni complete e selettore (**Minor lingue**). Navigazione autenticata e preferenza lingua nel profilo sono scelte del progetto. Privacy e Termini accessibili con contenuti pertinenti sono **obbligatori**.

**Già svolto — parziale:** shell con header/footer, skip link, home, 404, Angular Material, Transloco e selettore italiano/inglese/spagnolo; lingua salvata in localStorage e aggiornamento di `html lang`. Backend già predisposto per `preferredLanguage`, senza sincronizzazione FE verificata. Rotte legali presenti, ma i contenuti locali sono soltanto “privacy works!” e “terms works!”. Registrazione descritta nell'area utenti.


- [ ] Concludere navigazione autenticata e viste previste, con percorsi coerenti e gestione degli errori.
- [ ] Pubblicare contenuti reali e pertinenti di Privacy Policy e Terms of Service, raggiungibili dal footer.
- [ ] Coprire tutti i testi visibili con traduzioni complete in italiano, inglese e spagnolo e collegare la lingua al profilo.
- [ ] Verificare tutte le pagine su mobile/tablet/desktop, da tastiera e in Chrome stabile, senza warning/errori JavaScript e con validazione FE/BE dei form.

**Conclusa quando:** tutti i percorsi previsti sono utilizzabili e accessibili, anche da tastiera e su schermi piccoli, le tre lingue coprono l'interfaccia e le pagine legali non contengono segnaposto.

## Organizzazioni e permessi

**Previsto e requisito:** creazione, visualizzazione, modifica ed eliminazione organizzazioni; aggiunta/rimozione membri e azioni interne almeno create/read/update (**Major An organization system**). Gestione ruoli, viste/azioni differenziate e visualizzazione/modifica/eliminazione utenti (**Major Advanced permissions system**). Isolamento tra organizzazioni è una scelta progettuale essenziale al corretto accesso ai dati. Inviti: extra già nel backlog, non condizione aggiunta per i punti.

**Già svolto — parziale:** modelli Organization/Membership, CRUD e API membri, guard, matrice permessi e query limitate all'organizzazione. Ruoli organizzativi MODERATOR/MEMBER/GUEST separati da ADMIN/USER di sistema; creazione con moderatore e protezione dell'ultimo moderatore. Presenti test. Il solo ruolo ADMIN e la matrice non costituiscono un pannello amministrativo: API e UI admin utenti non risultano implementate.

- [ ] Concludere le schermate per organizzazioni, membri e cambio ruoli, applicando le stesse restrizioni delle API.
- [ ] Concludere gestione admin per vedere, modificare ed eliminare utenti e verificare viste/azioni per ruolo.
- [x] Verificare con utenti di organizzazioni diverse accessi negati, ruoli diversi per la stessa persona e protezione dell'ultimo moderatore. Verificato il 22 novembre nei test: ogni route sotto un'organizzazione nega a un moderatore di un'altra, una persona con ruoli diversi in due organizzazioni è trattata per ciascuna e due moderatori che si tolgono o si declassano insieme lasciano sempre un moderatore.
- [ ] Tenere gli inviti come extra del backlog, separati dai criteri necessari dei due Major.

**Conclusa quando:** ogni ruolo svolge dal browser soltanto le azioni consentite; un admin gestisce gli utenti e nessun utente accede ai dati di organizzazioni estranee.

## Progetti e task

**Previsto e requisito:** progetti, task con descrizione/scadenza/assegnatario, board per stato, drag & drop e riordino, dettaglio e commenti (**scelte progettuali** che realizzano le azioni interne del Major organizzazioni e la collaborazione). Gestione corretta della concorrenza: **obbligatorio multiutente**.

**Già svolto — parziale:** modelli e API CRUD progetti/task, assegnazione a membri dell'organizzazione, ordinamento e spostamento; `version` e risposta di conflitto impediscono la sovrascrittura di una versione superata, con transazioni e lock per creazione/spostamento. Presenti test API. Mancano board, drag & drop e dettaglio FE; i commenti sono nominati nella matrice/eventi, ma non hanno modello, controller o servizio implementati.

**Contributore:** Antonio (`8f64652`, `30e7f13`, `f45ad78`, `9f5cdfd`). **Futuro:** Antonio per progetti, task e commenti, secondo Issue #6; nessuna assegnazione FE dedotta.

- [ ] Concludere gestione progetti e board con creazione/modifica/eliminazione, assegnazione, scadenze, dettaglio e riordino persistente.
- [ ] Concludere commenti con persistenza, permessi e interfaccia.
- [ ] Mostrare il conflitto all'utente e recuperare lo stato aggiornato; verificare modifiche/spostamenti simultanei senza perdita di dati.

**Conclusa quando:** due utenti gestiscono una board completa, ritrovano ordine e dati dopo il ricaricamento e ricevono un esito comprensibile in caso di conflitto.

## Collaborazione in tempo reale

**Previsto e requisito:** aggiornamenti tra client, gestione connessione/disconnessione e broadcast efficiente (**Major WebSocket**, presente solo nella selezione da 19 punti); lavoro condiviso sulla board (**Minor collaborazione**). Presenza e risincronizzazione alla riconnessione sono previste dal backlog. Aggiornamenti in tempo reale, quando applicabili, rientrano anche nell'obbligo multiutente.

**Già svolto:** bus interno e catalogo eventi per organizzazioni/progetti/task/membri, inclusi assegnazione e spostamento; predisposizione proxy `/socket.io`. Gateway Socket.IO presente: connessione con il token, chiusura alla scadenza, presenza con più schede e margine sul ricaricamento, messaggi a un utente, stanze di organizzazione e di board, inoltro di tutti gli eventi di dominio a chi ne fa parte. Il frontend tiene una socket con il token, riapre la board a ogni `ready` e applica spostamenti e snapshot ricevuti; ricarica l'elenco alla riconnessione e quando un evento non contiene dati sufficienti o la board è ancora in caricamento. Mostra chi sta guardando (`board.viewers`). Commenti e notifiche in pagina non sono ancora collegati.

**Contributore della base:** Antonio (`81ae708`, `3edbe39`). **Futuro:** non assegnato esplicitamente.

- [ ] Concludere trasporto autenticato, accesso alle stanze autorizzato e broadcast alle sole persone interessate.
- [ ] Sincronizzare board e commenti tra utenti, presenza inclusa, recuperando lo stato dopo una disconnessione.

**Conclusa quando:** due browser autorizzati vedono subito le modifiche reciproche, un terzo estraneo non le riceve e una riconnessione recupera lo stato corretto. Distinguere la dimostrazione del trasporto Major da quella della collaborazione Minor.

## Notifiche

**Previsto e requisito:** sistema completo per tutte le azioni di creazione, modifica ed eliminazione (**Minor notifiche**); persistenza, destinatari pertinenti, badge aggiornato in tempo reale e centro con stato letto/non letto secondo backlog.

**Già svolto — backend:** per ogni creazione, modifica o eliminazione che riguarda qualcuno (non chi l'ha fatta) resta una riga nell'inbox, anche dopo il ricaricamento. Si elencano e si segnano lette o non lette. La creazione arriva anche sulla socket di quell'utente. **Da fare:** badge e centro notifiche nel frontend.

- [ ] Badge aggiornato in tempo reale e centro notifiche nel frontend.

**Conclusa quando:** per ogni tipo di creazione/modifica/eliminazione rilevante il destinatario corretto riceve una notifica consultabile anche dopo ricaricamento; altri utenti non la vedono.

## Ricerca avanzata

**Previsto e requisito:** testo, filtri, ordinamento e paginazione (**Minor ricerca**); filtri su stato, assegnatario, progetto e scadenza, parametri condivisibili nell'URL secondo backlog.

**Già svolto:** `GET /api/organizations/:orgId/search/tasks` cerca i task di una organizzazione per parole nel titolo o nella descrizione, con filtri su stato, assegnatario, progetto e intervallo di scadenza, ordinamento (creazione, scadenza, titolo) e paginazione. La ricerca è per organizzazione, non su tutte quelle dell'utente. La pagina mette gli stessi filtri, l'ordinamento, la pagina e l'organizzazione nei query param. **Contributore:** Antonio.

- [x] Concludere ricerca API e pagina con i filtri previsti, ordinamento, paginazione e stato nell'URL, entro le organizzazioni accessibili.

**Conclusa quando:** un link riproduce la ricerca e i risultati cambiano correttamente con testo, filtri, ordine e pagina, senza mostrare dati non autorizzati.

## File allegati

**Previsto e requisito:** più tipi di file, validazione client/server di tipo/dimensione/formato, storage con controllo accessi, anteprime ove applicabili, avanzamento upload ed eliminazione (**Minor file**). Allegati ai task con controllo dei magic bytes e download riservato ai membri sono scelte concordate. Avatar contribuisce anche al Major utenti.

**Già svolto — avatar:** upload PNG/JPEG fino a 2 MiB, verifica firma e decodifica immagine, conversione PNG, nomi casuali, volume persistente, sostituzione del vecchio file, recupero e avatar predefinito; GET avatar pubblico. **Allegati task — backend fatto:** PNG, JPEG, GIF, WebP e PDF fino a 10 MiB e 20 per task; le immagini devono decodificarsi, il PDF deve avere il trailer, l'estensione del nome segue il tipo rilevato; download e anteprima solo per i membri; cancellazione del file e della riga anche quando spariscono task, progetto o organizzazione. Manca il frontend (avanzamento, anteprima, eliminazione).

**Contributrice avatar:** Francesca (`8a5a198`, `cb993e9`, `ac4b6f9`, `01b18bb`). **Allegati:** Antonio.

- [ ] Concludere sul frontend avanzamento, anteprime immagini/PDF ed eliminazione.

**Conclusa quando:** un membro carica, visualizza, scarica ed elimina i tipi previsti; file invalidi e utenti estranei vengono rifiutati. La visibilità pubblica degli avatar va distinta dalla riservatezza degli allegati.

## Analytics

**Previsto e requisito:** attività utente e dashboard di approfondimento (**Minor User activity analytics and insights dashboard**); aggregati per giorno, utente e organizzazione e grafici task creati/chiusi nel tempo/per persona secondo backlog. Non è selezionato il Major Advanced analytics dashboard.

**Già svolto — parziale:** modello ActivityLog, migrazione e consumer degli eventi di dominio; conserva anche gli eventi di eliminazione organizzazione e di un account cancellato non conserva l'id, né come autore né come persona di cui parla la riga. Il catalogo non dimostra una registrazione di ogni azione utenti/auth. `GET /api/organizations/:orgId/analytics/activity` restituisce, per un periodo e un fuso orario, i totali, i conteggi per giorno (anche i giorni senza attività) e per persona di azioni, task creati, task chiusi (passaggi a DONE da un'altra colonna) e commenti; è per moderatori e membri. Manca la dashboard. La registrazione avviene dopo l'azione: va verificata la copertura e la coerenza dei dati, anche in caso di errore del consumer.

**Contributore:** Antonio (`3edbe39`). **Futuro:** nessuna assegnazione esplicita trovata.

- [ ] Verificare la copertura delle attività necessarie alle statistiche concordate, inclusi task creati e passaggi a concluso.
- [ ] Concludere aggregati e dashboard con grafici per periodo, persona e organizzazione, rispettando i permessi.

**Conclusa quando:** azioni note di più utenti producono dati e grafici verificabili, coerenti con il registro e visibili solo a chi è autorizzato.

## Importazione ed esportazione

**Previsto e requisito:** esportazione in più formati, importazione validata e operazioni bulk (**Minor Data export and import functionality**). Per il progetto: progetti e task in JSON/CSV, anche da file, entro gli accessi dell'utente.

**Già svolto — parziale:** `GET /api/organizations/:orgId/export` scarica progetti e task in JSON o CSV; `POST /api/organizations/:orgId/import` li ricrea da un file, validando ogni riga come l'API, tutto o niente, fino a 100 progetti e 1000 task. Manca la schermata. **Contributore:** Antonio.

- [ ] Concludere export JSON/CSV e import anche massivo con validazione, permessi e gestione chiara dei dati non validi.

**Conclusa quando:** un insieme di progetti/task viene esportato nei due formati e reimportato correttamente; record invalidi e accessi estranei sono rifiutati senza corrompere i dati.

## Documentazione e valutazione

**Previsto e requisito:** README in inglese, ruoli PO/PM/Tech Lead/Developer, contributi e comprensione condivisa, cronologia Git significativa e lavoro distribuito (**obbligatori**, §II, §III e §VI). Il subject indica team di **4–5 persone**: tre autori di codice individuati non dimostrano da soli una composizione conforme.

**Già svolto — parziale:** backlog, moduli, struttura, guida sviluppo, PDF architetturale e contratto API. **Da fare:** README attualmente vuoto. **Da verificare:** composizione del team e ruoli. La panoramica precedente riportava Francesca PM/Scrum Master, Antonio Tech Lead, Luys PO e tutti Developer: è un'indicazione interna da confermare, non un'assegnazione ricavata dai commit. `STRUTTURA.md` contiene note superate (`.env.example` da creare e docs non versionata), mentre il file esiste e i documenti Markdown sono tracciati.

- [ ] Scrivere il README in inglese con prima riga in corsivo richiesta dal subject e login 42 reali; Description con nome/scopo/funzionalità, Instructions con prerequisiti/versioni/configurazione/avvio e Resources con riferimenti e uso dell'AI.
- [ ] Includere Team Information, Project Management (organizzazione, strumenti e comunicazione), Technical Stack con motivazioni, Database Schema con relazioni/campi/tipi, Features List, Modules con calcolo e implementazione, Individual Contributions con responsabilità e difficoltà affrontate.
- [ ] Confermare team e ruoli, verificare distribuzione del lavoro e preparare dimostrazioni dei moduli e spiegazione del progetto da parte di tutti.

**Conclusa quando:** un esterno avvia il progetto seguendo il README e ricostruisce scelte, schema, funzioni, punti e contributi; tutti i membri sanno spiegare e dimostrare il lavoro consegnato. Il subject ammette rappresentazione visiva **o descrizione** dello schema: il diagramma è una scelta del backlog.

## Moduli selezionati e punti

Nomi riportati dal subject v21.2, ricomponendo le sole interruzioni di riga. Major = 2 punti; Minor = 1. Servono almeno **14 punti**; moduli incompleti valgono **0** e il bonus massimo è 5 punti oltre i 14 (§IV e §VII). Le dipendenze del subject non impongono un gioco o una chat per questi moduli: non vengono aggiunti al perimetro. Il Major “Allow users to interact with other users” non è selezionato; amici e profilo richiesti dal Major utenti non implicano selezionare anche la chat.

| Nome esatto del subject | Tipo | Punti pianificati | Funzionalità necessarie e stato attuale |
|---|---|---:|---|
| Use a framework for both the frontend and backend. | Major | 2 | Angular e NestJS presenti e usati. **Da verificare** con avvio/build del riferimento consegnato; implementazione riscontrata. |
| Implement real-time features using WebSockets or similar technology. | Major | 2 | Aggiornamenti tra client, connessione/disconnessione gestite, broadcast efficiente. Backend e connessione FE presenti: la board sposta la card sull'evento e mostra chi la sta guardando. Commenti e notifiche in pagina non sono ancora collegati. Aggiunta rispetto ai 17 punti. |
| Use an ORM for the database. | Minor | 1 | Prisma utilizzato da servizi, schema e migrazioni. **Da verificare** con migrazione e lettura/scrittura sul riferimento consegnato; implementazione riscontrata. |
| A complete notification system for all creation, update, and deletion actions. | Minor | 1 | Copertura completa delle azioni CRUD tramite sistema notifiche. **Da fare**; cronologia, badge e letto/non letto sono il completamento concordato. |
| Real-time collaborative features (shared workspaces, live editing, collaborative drawing, etc.). | Minor | 1 | Lavoro condiviso concretamente sincronizzato sulla board. Gli spostamenti e le modifiche dei task arrivano sulla board senza ricaricare. I commenti non hanno ancora il pannello. |
| Implement advanced search functionality with filters, sorting, and pagination. | Minor | 1 | Ricerca con filtri, ordinamento e paginazione. API per organizzazione e pagina con filtri, ordinamento, paginazione e stato nell'URL. |
| File upload and management system. | Minor | 1 | Più tipi, validazione FE/BE, storage protetto, anteprime, avanzamento e cancellazione. **Parziale**: backend avatar e allegati ai task presenti; mancano avanzamento, anteprime ed eliminazione nel frontend. |
| Support for multiple languages (at least 3 languages). | Minor | 1 | Sistema i18n, tre traduzioni complete, selettore e tutti i testi traducibili. **Parziale**: it/en/es configurati; copertura finale non dimostrata. |
| Standard user management and authentication. | Major | 2 | Profilo modificabile e pagina profilo, upload/default avatar, amici e stato online. **Parziale**: API profilo/avatar e auth presenti; UI utenti e amici/presenza mancanti. |
| Implement remote authentication with OAuth 2.0 (Google, GitHub, 42, etc.). | Minor | 1 | Accesso OAuth remoto funzionante. **Da fare**; provider da confermare, collegamento account concordato nel backlog. |
| Advanced permissions system: | Major | 2 | Visualizzare/modificare/eliminare utenti, gestione ruoli, viste e azioni secondo ruolo. **Parziale**: guard e matrice organizzativi presenti; gestione admin e viste FE mancanti. |
| An organization system: | Major | 2 | CRUD organizzazioni, aggiunta/rimozione utenti, visualizzazione e azioni interne almeno create/read/update. **Parziale**: backend presente, FE e dimostrazione completa mancanti. |
| User activity analytics and insights dashboard. | Minor | 1 | Analisi attività utente e dashboard. **Parziale**: registro e API aggregate presenti; dashboard assente. |
| Data export and import functionality. | Minor | 1 | Export in più formati, import validato, operazioni bulk. **Parziale**: API presenti, schermata da fare. |

**Punteggio pianificato:** immagine originale `docs/general/moduli_selezionati.jpeg`: 4 Major + 9 Minor = **17**. `docs/MODULES.md`: 5 Major + 9 Minor = **19**, includendo il Major tempo reale. Entrambe le fonti sono riportate senza adottarne una autonomamente.

**Punteggio effettivamente dimostrabile:** dalla lettura sono documentabili le implementazioni framework (**2**) e ORM (**1**), quindi **3 punti candidati alla dimostrazione**, ancora da verificare in esecuzione. Per gli altri moduli, incompleti, **0 punti dimostrati**. Questa revisione non ha certificato punti con una dimostrazione eseguita; i 17/19 punti non sono punti acquisiti e non risulta ancora dimostrata la soglia dei 14.

Le condizioni spesso trascurate sono ora esplicite nelle checklist: CRUD admin e viste per ruolo; amici con stato online e pagina profilo; tutte le azioni CRUD nelle notifiche; broadcast e riconnessione; tutti i testi nelle tre lingue; gestione documenti oltre agli avatar; progresso/anteprime/cancellazione file; import bulk validato. Non contare separatamente i Minor frontend/backend oltre al Major framework già selezionato.

## Decisioni e conferme aperte

- **17 oppure 19 punti:** confermare se includere formalmente il Major WebSocket; non modificato `MODULES.md`.
- **Sessione:** chiarire se il Bearer attuale è una fase intermedia verso i cookie HttpOnly previsti da `STRUTTURA.md`/backlog. Refresh, rotazione e logout restano da realizzare; nessuna modifica architetturale effettuata.
- **OAuth:** scegliere il provider (42/GitHub/Google nelle fonti) e confermare il collegamento all'account esistente. Nessuna assegnazione inventata.
- **Lingue:** il backlog lascia la terza lingua aperta, ma il codice usa già spagnolo; confermare l'allineamento dei documenti a questa implementazione.
- **Permessi:** confermare la matrice effettiva rispetto al backlog: la cancellazione dei progetti nel codice è riservata ai moderatori, mentre il backlog la prevede anche per il membro. Non è stata cambiata la regola.
- **Riferimento di consegna e architettura documentata:** allineare in seguito il riferimento locale/remoto e documentare le decisioni successive al PDF. Nel codice: frontend statico nel gateway; rotte sotto `/organizations/:orgId/...`; ADMIN di sistema separato dai ruoli organizzativi; `version` per i conflitti; scrypt anziché argon2/bcrypt del progetto iniziale. La disponibilità pubblica degli avatar differisce dalla regola generica sui file del PDF e va distinta dagli allegati protetti.

## Fonti e limiti

Consultati: `docs/general/transcendence.pdf` (**subject v21.2**, fonte prioritaria: §II, §III, §IV.1–3, §IV.8, §VI–VIII); `docs/general/architettura.pdf`; immagine `docs/general/moduli_selezionati.jpeg`; `docs/MODULES.md`, `docs/BACKLOG.md`, `docs/STRUTTURA.md`; README; codice frontend/backend, schema Prisma, configurazioni Compose/Nginx e CI, script e test presenti; cronologia Git locale; ricerca GitHub di PR e Issue, metadati #25/#26 e patch #26. I numeri di pagina delle sezioni del subject sono quelli stampati nel documento, inferiori di uno all'indice fisico del PDF.

**Non disponibile:** `docs/SCOSTAMENTI_DAL_PDF.md`, citato da `STRUTTURA.md` ma assente nel checkout. Il file richiesto come `trascendence.pdf` è stato individuato con nome `docs/general/transcendence.pdf`; contiene la versione 21.2. Il documento da aggiornare esiste localmente come `FT_TRANSCENDENCE_PANORAMICA.md`: mantenuto questo nome, senza creare un duplicato minuscolo.

**Non verificati:** esiti correnti di CI/test, avvio da zero, browser, comportamento end-to-end, stato di eventuali branch non esaminati, comunicazioni o assegnazioni esterne alle fonti consultate. Le ricerche GitHub non certificano l'assenza di altri lavori o decisioni. Nessuna funzionalità è stata dichiarata completata basandosi soltanto su un titolo di PR o un merge.

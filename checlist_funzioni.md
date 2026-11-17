# ft_transcendence — Checklist per funzionalità

**Aggiornamento:** 17 novembre 2026  
**Obiettivo:** gestionale collaborativo di organizzazioni, progetti e task, con board Kanban.  
**Fonti:** subject v21.2, `architettura.pdf`, `docs/BACKLOG.md`, `docs/MODULES.md`, `docs/STRUTTURA.md`, codice, Issue e commit del repository; revisione contenuta in `Markdown incollato.md`.

## 1. Infrastruttura e database
**Contributi:** Antonio (infrastruttura, CI, API), Francesca (Prisma iniziale, integrazione DB).  
**Requisiti:** obbligatori (§III.2–III.3, pp. 8–9); Major framework **2 pt**, Minor ORM **1 pt**.

- [x] Creare i progetti Angular e NestJS.
- [x] Configurare Docker Compose, backend, PostgreSQL e Nginx con HTTPS.
- [x] Configurare Prisma, gli schemi dati e le migrazioni.
- [x] Preparare `.env.example`, gestione dei segreti e controlli CI.
- [x] Generare e versionare il contratto API OpenAPI/Swagger.
- [ ] Verificare avvio completo da clone pulito con un solo comando.
- [ ] Verificare HTTPS, migrazioni, persistenza e CI sul codice da consegnare.
- [ ] Verificare due o più utenti contemporanei senza perdita o accesso improprio ai dati.

## 2. Registrazione, login e sessione
**Contributi:** Francesca (backend), Luys (pagina registrazione). **Responsabilità Auth/Users:** Francesca (Issue #6).  
**Requisiti:** registrazione e login sicuri obbligatori (§III.3, p. 9); sessione con refresh/cookie scelta progettuale.

- [x] Registrazione backend con validazione e password cifrata tramite hash scrypt.
- [x] Login backend con JWT e protezione delle route.
- [x] Pagina Angular di registrazione con validazione e chiamata API.
- [ ] Verificare dal browser il percorso di registrazione completo.
- [ ] Creare la pagina di login Angular e collegarla all'API.
- [ ] Implementare gestione sessione, refresh token, rotazione e logout secondo la soluzione concordata.
- [ ] Verificare errori, scadenza dei token, logout e comportamento delle pagine protette.

## 3. Profilo, avatar, amicizie e OAuth
**Contributi:** Francesca (profilo/avatar backend). **Frontend e nuove funzionalità:** da assegnare.  
**Moduli:** Major gestione utenti **2 pt**; Minor OAuth **1 pt** (§IV.3, p. 14).

- [x] API per leggere e modificare il proprio profilo.
- [x] Upload, recupero e avatar predefinito nel backend.
- [x] Endpoint backend di cancellazione account individuato nella revisione locale (verificare integrazione nel ramo consegnato).
- [ ] Creare la pagina profilo, modifica dati, avatar e cancellazione account nel frontend.
- [ ] Creare il profilo visibile agli altri utenti.
- [ ] Implementare richieste di amicizia, elenco e rimozione amici.
- [ ] Mostrare lo stato online degli amici.
- [ ] Scegliere e implementare un provider OAuth (GitHub, 42 o altro concordato).
- [ ] Verificare i requisiti completi del Major utenti e del Minor OAuth con due account.

## 4. Interfaccia generale e lingue
**Contributi:** Luys (frontend). **Lavori futuri:** da assegnare.  
**Requisiti:** UI responsive/accessibile e Chrome senza errori obbligatori (§III.2–III.3, pp. 8–9); Minor 3 lingue **1 pt** (§IV.2, p. 13).

- [x] Configurare Angular Material, tema grafico e layout di base.
- [x] Creare header, footer, homepage, pagina 404 e skip link.
- [x] Predisporre Transloco e selettore italiano/inglese/spagnolo.
- [ ] Completare navigazione per utenti autenticati e pagine gestionali.
- [ ] Tradurre **tutti** i testi visibili in tutte e tre le lingue.
- [ ] Collegare e verificare la preferenza lingua salvata nel profilo.
- [ ] Provare interfaccia su mobile, tablet, desktop e navigazione da tastiera.
- [ ] Verificare Chrome stabile senza errori o warning JavaScript.

## 5. Organizzazioni e membri
**Contributi:** Antonio (backend). **Frontend:** da assegnare.  
**Modulo:** Major organizzazioni **2 pt** (§IV.3, p. 14).

- [x] Creare modelli database Organization e Membership.
- [x] Realizzare API per creare, elencare, modificare ed eliminare organizzazioni.
- [x] Realizzare API per aggiungere, rimuovere e gestire i ruoli dei membri.
- [ ] Creare pagine Angular per elenco e gestione organizzazioni.
- [ ] Creare interfaccia per membri e ruoli.
- [ ] Verificare tutto da browser con più utenti e organizzazioni.
- [ ] Valutare gli inviti alle organizzazioni (extra del backlog, non requisito autonomo del Major).

## 6. Permessi e amministrazione
**Contributi:** Antonio (matrice e guard backend). **Gestione admin / frontend:** da assegnare.  
**Modulo:** Major permessi avanzati **2 pt** (§IV.3, p. 14).

- [x] Distinguere ruoli di sistema e ruoli nelle organizzazioni.
- [x] Implementare matrice dei permessi e controlli sulle route.
- [x] Limitare l'accesso ai dati in base all'organizzazione.
- [ ] Implementare gestione amministrativa utenti: vedere, modificare ed eliminare utenti.
- [ ] Differenziare viste e azioni nel frontend secondo i ruoli.
- [ ] Verificare gli accessi consentiti e negati con account di ruoli diversi.
- [ ] Confermare con il team la regola di eliminazione progetti (backlog e codice divergono).

## 7. Progetti, task e board Kanban
**Contributi:** Antonio (backend). **Frontend:** da assegnare.  
**Requisiti:** funzionalità centrale scelta dal team; gestione corretta delle azioni simultanee obbligatoria (§III.2, p. 8).

- [x] Creare modelli e API CRUD per progetti.
- [x] Creare modelli e API CRUD per task, scadenze e assegnatari.
- [x] Implementare spostamento/ordinamento task e controllo versione nel backend.
- [ ] Creare le pagine progetti e la board a colonne.
- [ ] Implementare drag & drop e ordine persistente nel frontend.
- [ ] Creare pannello di dettaglio task e form di modifica.
- [ ] Implementare commenti sui task (backend e frontend).
- [ ] Mostrare e gestire i conflitti quando due utenti modificano lo stesso task.
- [ ] Verificare l'intero percorso con due utenti e ricaricamento pagina.

## 8. Collaborazione in tempo reale
**Contributi:** Antonio (eventi interni); **Socket.IO/Frontend:** da assegnare.  
**Moduli:** Minor collaborazione **1 pt**; Major WebSocket **2 pt** *solo se confermato dal team* (§IV.1, p. 12).

- [x] Creare bus degli eventi interni nel backend.
- [x] Predisporre il proxy per `/socket.io`.
- [ ] Configurare Socket.IO con autenticazione e stanze autorizzate.
- [ ] Inviare gli aggiornamenti dei task ai browser collegati.
- [ ] Aggiornare la board senza refresh manuale.
- [ ] Gestire disconnessione, riconnessione e recupero dello stato.
- [ ] Verificare sincronizzazione e isolamento tra utenti autorizzati e non autorizzati.

## 9. Notifiche
**Responsabile:** da assegnare.  
**Modulo:** Minor notifiche **1 pt** (§IV.1, p. 12).

- [ ] Salvare notifiche per le azioni di creazione, modifica ed eliminazione previste.
- [ ] Creare API per elenco e lettura delle notifiche.
- [ ] Creare centro notifiche e badge nel frontend.
- [ ] Aggiornare le notifiche in tempo reale.
- [ ] Verificare destinatari, persistenza e stato letto/non letto.

## 10. Ricerca avanzata
**Responsabile:** da assegnare.  
**Modulo:** Minor ricerca **1 pt** (§IV.1, p. 13).

- [ ] Implementare ricerca API per testo e filtri.
- [ ] Aggiungere ordinamento e paginazione dei risultati.
- [ ] Creare pagina di ricerca e filtri Angular.
- [ ] Verificare permessi, filtri combinati e pagine dei risultati.

## 11. File e allegati ai task
**Contributi:** Francesca (infrastruttura avatar); **allegati task:** da assegnare.  
**Modulo:** Minor file **1 pt** (§IV.1, p. 13).

- [x] Implementare upload e gestione degli avatar (parte riutilizzabile come esperienza tecnica).
- [ ] Aggiungere allegati a task nel database e nel backend.
- [ ] Consentire upload di immagini e documenti con validazione client/server.
- [ ] Proteggere download e accesso ai file in base ai permessi.
- [ ] Aggiungere anteprima, progresso caricamento ed eliminazione.
- [ ] Verificare file invalidi, utenti non autorizzati e cancellazione.

## 12. Analytics e statistiche
**Contributi:** Antonio (registro attività); **dashboard:** da assegnare.  
**Modulo:** Minor analytics utenti **1 pt** (§IV.3, p. 14).

- [x] Creare ActivityLog e collegarlo agli eventi di dominio.
- [ ] Verificare che vengano registrate le azioni necessarie alle statistiche.
- [ ] Creare API con dati aggregati per utente, organizzazione e periodo.
- [ ] Realizzare dashboard Angular con grafici.
- [ ] Verificare correttezza dei dati e permessi di visualizzazione.

## 13. Importazione ed esportazione
**Responsabile:** da assegnare.  
**Modulo:** Minor import/export **1 pt** (§IV.8, p. 19).

- [ ] Esportare progetti e task in JSON e CSV.
- [ ] Importare progetti e task con validazione.
- [ ] Supportare operazioni multiple (bulk).
- [ ] Creare l'interfaccia di importazione ed esportazione.
- [ ] Verificare file errati, dati duplicati e permessi.

## 14. Pagine legali, README e valutazione
**Contributi ai documenti:** tutto il team. **Responsabile completamento:** da concordare.  
**Requisiti:** obbligatori (§II, pp. 4–6; §III.2, p. 8; §VI, pp. 27–29).

- [x] Assegnare i ruoli organizzativi: Francesca PM/Scrum Master; Antonio Tech Lead; Luys Product Owner; tutti Developer (da formalizzare nel README).
- [x] Preparare backlog, proposta di architettura e lista dei moduli.
- [ ] Completare **Privacy Policy** con contenuti reali e pertinenti.
- [ ] Completare **Terms of Service** con contenuti reali e pertinenti.
- [ ] Scrivere il README in inglese con tutte le sezioni del capitolo VI.
- [ ] Inserire nel README ruoli, contributi, funzionalità, moduli, punti e istruzioni di avvio.
- [ ] Documentare schema database aggiornato e relazioni (diagramma **o** descrizione, come previsto dal subject).
- [ ] Allineare le decisioni architetturali documentate alla situazione attuale del codice.
- [ ] Trovare/confermare il quarto membro: il subject richiede un team di 4–5 persone.
- [ ] Provare l'applicazione completa e tutti i moduli che intendete presentare.
- [ ] Preparare spiegazioni tecniche e simulazioni di modifiche durante la valutazione.

---

## Decisioni brevi da prendere insieme

- [ ] **Punteggio obiettivo:** confermare **17 punti** (selezione originaria) oppure **19 punti** (con Major WebSocket aggiuntivo in `docs/MODULES.md`). Entrambi superano la soglia minima di **14**, ma ogni modulo incompleto vale zero.
- [ ] **Quarto membro:** confermare chi entra nel team e aggiornare ruoli e login 42.
- [ ] **Assegnazioni future:** decidere chi cura frontend gestionale, Socket.IO, notifiche, ricerca, allegati, dashboard, import/export e README.
- [ ] **OAuth:** scegliere il provider.
- [ ] **Permessi:** risolvere la differenza fra backlog e implementazione per l'eliminazione dei progetti.

**Nota finale:** il codice implementato va ricontrollato con i test prima di considerare una funzionalità *completata e validata*. Il presente documento è una checklist di lavoro, non il conteggio dei punti ottenuti.

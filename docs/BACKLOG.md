# Product backlog


Priorità:

- **P0** obbligatorio (mandatory part): se manca, il progetto viene rifiutato
- **P1** moduli Major
- **P2** moduli Minor
- **P3** extra / bonus


Area: FE = Frontend, BE = Backend, INFRA = Infrastruttura.

---

## E0 - Infrastruttura

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E0-1 | Il progetto si avvia con un solo comando (`bash scripts/start.sh`, che crea `.env` e certificato se mancano e poi lancia `docker compose up --build`) | INFRA | P0 | Fatto |
| E0-2 | Il sito è servito solo in HTTPS | INFRA | P0 | Fatto |
| E0-3 | Le credenziali stanno in `.env` (ignorato da git) con `.env.example` versionato | INFRA | P0 | Fatto |
| E0-4 | Schema DB con Prisma e migrazioni applicate all'avvio | BE | P0 | Fatto |
| E0-5 | Tutti i form validati sia nel frontend sia nel backend | BE/FE | P0 | In corso |
| E0-6 | Nessun errore o warning nella console di Chrome | FE | P0 | In corso |
| E0-7 | Più utenti possono essere collegati e lavorare nello stesso momento | BE/FE | P0 | Fatto |
| E0-8 | Sessione con JWT in cookie HttpOnly e refresh automatico (oggi il token sta in `sessionStorage` e dura 15 minuti) | BE/FE | P3 | Da fare |
| E0-9 | Git deve mostrare commit di tutti i membri con messaggi chiari e lavoro ben distribuito | INFRA | P0 | In corso |

## E1 - Utenti e autenticazione

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E1-1 | Come visitatore voglio registrarmi con email e password | BE/FE | P0 | Fatto |
| E1-2 | Come utente voglio fare login e logout | BE/FE | P0 | Fatto |
| E1-3 | Come utente voglio modificare i dati del mio profilo | BE/FE | P1 | Fatto |
| E1-4 | Come utente voglio caricare un avatar (avatar di default se non lo metto) | BE/FE | P1 | Fatto |
| E1-5 | Come utente voglio vedere il profilo pubblico di un altro utente | BE/FE | P3 | Da fare |
| E1-6 | Come utente voglio mandare, accettare o rifiutare richieste di amicizia ed eliminare un amico | BE/FE | P1 | Fatto |
| E1-7 | Come utente voglio vedere se i miei amici sono online | BE/FE | P1 | Fatto |
| E1-8 | Come utente voglio collegare il mio account 42 al mio profilo (il backend non collega da solo per email: serve il pulsante nel profilo) | BE/FE | P3 | In corso |
| E1-9 | Come utente voglio poter accedere con il mio account 42 o Google | BE/FE | P2 | Fatto |



## E2 - Organizzazioni e permessi

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E2-1 | Come utente voglio creare un'organizzazione (diventandone moderatore, cioè l'amministratore) | BE/FE | P1 | Fatto |
| E2-2 | Come moderatore voglio modificare ed eliminare la mia organizzazione | BE/FE | P1 | Fatto |
| E2-3 | Come moderatore voglio aggiungere persone all'organizzazione e toglierle | BE/FE | P1 | Fatto |
| E2-4 | Come moderatore voglio cambiare il ruolo di un membro (moderatore, membro, ospite) | BE/FE | P1 | Fatto |
| E2-5 | Uno stesso utente può essere moderatore in un'organizzazione e ospite in un'altra. | BE | P1 | Fatto |
| E2-6 | Ogni query filtra per le organizzazioni dell'utente (non si vedono dati di altre organizzazioni) | BE | P1 | Fatto |
| E2-7 | Pulsanti e voci di menu nascosti in base al ruolo  | FE | P1 | Fatto |
| E2-8 | Come admin di sistema voglio vedere, modificare ed eliminare gli utenti | BE/FE | P1 | Da fare |
| E2-9 | Inviti all'organizzazione | BE/FE | P3 | Da fare |
| E2-10| Definire i ruoli e le azioni che possono compiere : moderatori, membri, ospiti (più il ruolo di sistema ADMIN o USER sull'utente) | BE | P1 | Fatto |

## E3 - Progetti e task 

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E3-1 | Come membro voglio creare e rinominare progetti nella mia organizzazione (eliminarli solo come moderatore) | BE/FE | P1 | Fatto |
| E3-2 | Come membro voglio poter creare un task (titolo, descrizione, scadenza, assegnatario) | BE/FE | P1 | Fatto |
| E3-3 | Come membro voglio vedere la board dei task con le colonne per stato | FE | P1 | Fatto |
| E3-4 | Come membro voglio spostare i task tra colonne e riordinarli con drag & drop | BE/FE | P1 | Fatto |
| E3-5 | Dettaglio del task in una pagina dedicata | FE | P1 | Fatto |
| E3-6 | Poter aggiungere commenti ai task | BE/FE | P1 | Fatto |
| E3-7 | Se salvo un task e questo task nel frattempo viene modificato da un altro utente , vedo un messaggio e la sua versione aggiornata | FE/BE | P0 | Fatto |

## E4 - Tempo reale 

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E4-1 | Se un altro utente sposta o modifica un task lo vedo subito senza ricaricare | BE/FE | P1 | Fatto |
| E4-2 | Alla riconnessione ricarico lo stato della board | FE | P1 | Fatto |
| E4-3 | Indicatore di chi sta guardando la board in questo momento | BE/FE | P2 | Fatto |

## E5 - Notifiche (Minor)

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E5-1 | Notifica salvata per ogni creazione/modifica/eliminazione che mi riguarda | BE | P2 | In corso |
| E5-2 | Badge con il numero di notifiche da leggere e va aggiornato in tempo reale | FE | P2 | Fatto |
| E5-3 | Centro notifiche con lista, che segna come letta/non letta | FE | P2 | Fatto |

## E6 - Ricerca (Minor)

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E6-1 | Endpoint di ricerca task con testo, filtri (stato, assegnatario, progetto, scadenza), ordinamento e paginazione | BE | P2 | Fatto |
| E6-2 | Pagina ricerca con filtri, ordinamento, paginazione e stato nei query param (link condivisibile) | FE | P2 | Fatto |

## E7 - File (Minor)

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E7-1 | Upload allegati sui task con controllo di tipo, peso e magic bytes | BE | P2 | Fatto |
| E7-2 | Download solo per chi è membro dell'org | BE | P2 | Fatto |
| E7-3 | Upload con barra di avanzamento e controllo tipo/peso prima di inviare | FE | P2 | Fatto |
| E7-4 | Anteprima immagini e PDF, eliminazione allegato | FE | P2 | Fatto |

## E8 - Lingue (Minor)

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E8-1 | Selettore lingua nel header | FE | P2 | Fatto |
| E8-2 | Lingua principale salvata nel profilo utente | BE/FE | P2 | Fatto |
| E8-3 | Tutta l'interfaccia deve essere tradotta in tre lingue : italiano, inglese e spagnolo | FE | P2 | Fatto |

## E9 - Analytics (Minor)

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E9-1 | Registro attività utente | BE | P2 | Fatto |
| E9-2 | Endpoint con dati aggregati (per giorno, per utente, per org) | BE | P2 | Fatto |
| E9-3 | Dashboard con grafici: task creati/chiusi nel tempo, per persona | FE | P2 | Fatto |

## E10 - Export / import (Minor)

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E10-1 | Export di progetti e task in formato JSON e CSV | BE/FE | P2 | Fatto |
| E10-2 | Import di progetti e task anche da file | BE/FE | P2 | Fatto |

## E11 - Pagine obbligatorie e accessibilità

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E11-1 | Header e footer presenti su tutte le pagine, con link, Privacy e Termini | FE/DOC | P0 | Fatto |
| E11-2 | Pagina Privacy Policy con contenuti veri (quali dati teniamo, cookie, file, cancellazione account) | FE/DOC | P0 | Fatto |
| E11-3 | Pagina Terms of Service | FE/DOC | P0 | Fatto |
| E11-4 | Layout responsive (mobile, tablet, desktop). Il sito si usa da tastiera. | FE | P0 | In corso |
| E11-5 | Eliminazione del proprio account | BE/FE | P0 | Fatto |

## E12 - README (P0)

| ID | Storia | Area | Prio | Stato |
|---|---|---|---|---|
| E12-1 | README in inglese con tutte le sezioni del cap. VI (prima riga in corsivo con i login, Description, Instructions, Resources con uso dell'AI, Team, Project Management, Stack, Schema DB, Features, Modules, Contributi) | DOC | P0 | In corso |
| E12-2 | Schema del DB (diagramma) per il README | DOC | P0 | Fatto |

---

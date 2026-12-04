# Piano: schede personaggio, schede NPC/mostri, combattimento a turni

Stato: **Fasi A-F implementate** (14-16/11/2026; D, E, F ancora da provare nel browser). **Fase G** (azioni dei mostri dal DM, §11) implementata il 18/11/2026, da provare nel browser. Decisioni prese: vedi §1. Scritto il 14/11/2026 a valle di mappe tattiche, modalità giocatore (telefono), vista tavolo (proiettore), nebbia esplorata e misura delle distanze.

Ordine concordato:
1. Scheda del giocatore.
2. Schede di NPC e mostri.
3. Battaglie a turni.

---

## 1. Decisioni prese (14/11/2026)

| # | Tema | Decisione |
|---|---|---|
| 1 | Edizione | **D&D 2024**, riferimento **SRD 5.2** (CC-BY-4.0, da citare). Il modulo regole implementa solo il 2024. |
| 2 | Dadi | **Entrambi**: pulsante "Tira" (generato dal server, registro condiviso) e "Ho tirato __" per i dadi fisici. |
| 3 | Modifiche alla scheda | Il **giocatore** modifica liberamente la propria scheda e il **DM** può modificarla a sua volta. Nessuna approvazione né blocco: ogni modifica finisce in un registro (chi, cosa, quando). |
| 4 | PF dei mostri sul proiettore | **Solo lo stato descrittivo** (Illeso / Ferito / Gravemente ferito / A terra), mai i numeri. I PF del gruppo sono visibili. |
| 5 | Movimento in combattimento | **Solo nel proprio turno**, entro la velocità (in caselle, diagonale = 1), validato dal server. Il DM può sempre muovere tutto. |

### Cosa implica il 2024 (SRD 5.2) per la scheda
- **Specie** al posto di "razza". Gli **aumenti delle caratteristiche** vengono dal **background**, che dà anche un **talento d'origine**.
- **Maestrie delle armi** (Weapon Mastery): proprietà per arma (es. Rovesciare, Indebolire), legate alla classe.
- **Indebolimento** (Exhaustion) a 6 livelli: −2 per livello ai tiri di d20 e −1,5 m (5 ft) di velocità per livello.
- **Ispirazione eroica** al posto dell'ispirazione.
- Gli incantesimi usano la caratteristica della classe; gli slot seguono la tabella del multiclasse del 2024.
- I blocchi statistiche dei mostri hanno il formato 2024: iniziativa nel blocco, tiri salvezza nella tabella delle caratteristiche, GS con PE e bonus di competenza.

---

## 2. Principi architetturali

1. **Colonne SQL + JSONB.** La scheda completa è un documento JSONB versionato (`sheet`, con `schema_version`). Il combattimento però deve leggere e scrivere alcuni campi in modo **atomico** e interrogabile, quindi PF attuali, PF massimi, PF temporanei, CA, velocità, bonus d'iniziativa e condizioni diventano **colonne vere**. Le modifiche ai PF si fanno con SQL atomico (`hp_current = greatest(0, hp_current - $1)`), mai con "leggi, modifica, riscrivi": DM e giocatore possono agire nello stesso momento.
2. **Salvare solo gli input, calcolare il resto.** Modificatori, bonus di competenza, tiri salvezza, abilità, percezione passiva, CD e bonus d'attacco degli incantesimi si calcolano in un modulo puro, `lib/rules/dnd5e/`, come `lib/maps/geometry.ts`: niente React né DB, quindi testabile. Ogni valore calcolato si può sovrascrivere a mano, perché le eccezioni homebrew esistono sempre.
3. **Permessi come per le mappe.** I giocatori non passano dal QueryBuilder, che filtra per proprietario: usano un accesso dedicato in `lib/live/access.ts`. Al telefono arriva solo la **propria** scheda completa. Degli alleati arrivano nome, ritratto e stato dei PF. Le statistiche dei mostri non arrivano mai.
4. **Tempo reale riusando il bus esistente** (`lib/live/bus.ts`), con nuovi tipi di evento: `sheet`, `roll`, `combat`.
5. **Contenuti SRD in bundle.** Mostri, incantesimi ed equipaggiamento SRD vanno inclusi come JSON versionato nel repo (`data/srd/…`), con la citazione della licenza CC-BY-4.0, invece di chiamare API esterne a runtime. L'app gira in rete locale: deve funzionare anche senza internet. Prima di importarli va verificato che ogni voce sia davvero SRD (es. Beholder e Mind Flayer **non** lo sono).
6. **Test.** Oggi si usano script ad hoc. Si aggiunge **Vitest** per il modulo regole, i dadi e la logica del combattimento, che sono le parti più facili da sbagliare.

---

## 3. Fase A — Scheda del personaggio

### Dati
- `characters` aggiunge:
  - `sheet jsonb`: scheda completa, versionata;
  - colonne per il combattimento: `hp_current`, `hp_max`, `hp_temp`, `armor_class`, `speed` (in caselle), `initiative_bonus`, `conditions text[]`, `exhaustion smallint` (0-6), `heroic_inspiration boolean`, `death_saves jsonb`.
- Contenuto di `sheet`:
  - caratteristiche (6 punteggi), classi e livelli (multiclasse), specie, background (con aumenti delle caratteristiche e talento d'origine), talenti;
  - competenze (abilità, tiri salvezza, armi, armature, strumenti, lingue), maestrie delle armi;
  - attacchi (nome, caratteristica, competenza, danni, tipo);
  - incantesimi: caratteristica, slot per livello (massimi e usati), elenco preparati/conosciuti;
  - risorse con usi (es. Ispirazione bardica, Ki), che si ripristinano con riposo breve o lungo;
  - inventario (oggetti liberi o collegati agli `items` della campagna), monete;
  - tratti e privilegi (testo), note.
- `character_log`: registro delle modifiche e dei riposi (id, character_id, user_id, tipo, differenza, data).
- `rolls`: registro dei tiri (id, campaign_id, user_id, character_id, formula, risultato, dettaglio dei dadi, motivo, visibilità `public|dm`, data).

### Logica
- `lib/rules/dnd5e/`:
  - caratteristiche → modificatori;
  - bonus di competenza dal livello totale;
  - abilità, tiri salvezza, percezione passiva;
  - CD e bonus d'attacco degli incantesimi;
  - slot incantesimo (tabella del multiclasse);
  - riposo breve e lungo (cosa ripristinano);
  - stati dei PF (danni ai PF temporanei prima, 0 PF → tiri salvezza contro la morte);
  - indebolimento 2024 (−2 per livello ai tiri di d20, −1,5 m/5 ft di velocità per livello).
- `lib/dice/`:
  - parser di formule (`1d20+5`, `2d6+1d8+3`, `4d6kh3`), vantaggio e svantaggio;
  - generatore casuale crittografico sul server.

### UI
- **Telefono (priorità):** la "Scheda personaggio" diventa un pannello a schede ottimizzato per il touch: Riepilogo · Abilità · Attacchi · Incantesimi · Inventario · Note.
  - In alto, sempre visibili: PF con pulsanti rapidi −/+ (danni o cure), CA, velocità, iniziativa.
  - Un tocco su un'abilità o un attacco tira il dado (oppure apre "ho tirato __").
  - Risultato in un riquadro grande, con vibrazione.
- **DM (desktop):** nuova sezione nella pagina del personaggio, con layout a due colonne e la stessa logica. Il DM può modificare la scheda come il giocatore; le modifiche si vedono in tempo reale da entrambe le parti.
- **Proiettore (facoltativo):** gli ultimi tiri pubblici scorrono in un angolo.
- **Creazione guidata (dopo):** procedura di creazione e salita di livello, per ora fuori ambito. All'inizio la scheda si compila a mano, con i calcoli automatici.

### Verifica
- Test Vitest delle regole contro schede note: un PG di 5° livello con valori calcolati a mano.
- Test end-to-end:
  - un giocatore modifica i PF e il DM lo vede in tempo reale;
  - un giocatore non può leggere né modificare la scheda di un altro (403).

### Com'è stata implementata (14/11/2026)
- **DB:** `db/migrations/0008_character_sheets.sql` (colonne di combattimento, `sheet`, `character_log`, `rolls`). Le colonne `race`/`class`/`level` restano e vengono sincronizzate dalla scheda a ogni salvataggio; `initiative_bonus` è calcolato dalla scheda.
- **Regole:** `lib/rules/dnd5e/` (core, classi SRD, slot 2024, schema zod della scheda, calcoli, PF/morte, riposi, patch). Attribuzione CC-BY in `lib/rules/dnd5e/LICENSE.md`.
- **Dadi:** `lib/dice/` (parser, kh/kl/dh/dl, vantaggio, critici, tiro manuale); RNG crittografico in `lib/dice/server.ts`.
- **Server:** `lib/sheets/server.ts` → `mutateCharacter`: ogni modifica blocca la riga (`select … for update`) in una transazione, applica la funzione pura, ricalcola le colonne derivate, scrive il registro e pubblica `sheet` sul bus. Stesso risultato dell'SQL atomico (niente modifiche perse), ma con la logica testata in un solo posto. Le modifiche ravvicinate (2 min) dello stesso utente alla scheda si uniscono in una voce del registro.
- **Modifiche puntuali:** il client invia operazioni `set`/`unset`/`add`/`remove` su percorsi (le voci delle liste per id), mai la scheda intera: DM e giocatore possono modificare campi diversi insieme.
- **Azioni:** `lib/sheets/actions.ts` (scheda, PF, riposi, dadi vita, tiri contro la morte, tiri). Accesso: `characterAccess` in `lib/live/access.ts` (DM proprietario o giocatore collegato).
- **Live:** `GET /api/live/[campaignId]/sheet?character=<id>` (scheda completa) e `?view=table` (solo DM: PF del gruppo e tiri pubblici). Helper SSE in `lib/live/sse.ts`.
- **UI:** `components/sheet/` condivisa; telefono a tutto schermo in tema scuro (`.theme-dark`) da `/play`; DM nella scheda "Scheda" della pagina personaggio; proiettore con gli ultimi tiri pubblici in basso a sinistra (`app/table/[campaignId]/table-rolls.tsx`).
- **Test:** `lib/rules/dnd5e/dnd5e.test.ts`, `lib/dice/dice.test.ts` (`npm test`). E2E con Chrome headless: 403 sulla scheda altrui, 401 senza sessione, PF dal telefono visti dal DM in tempo reale e viceversa, tiro registrato, registro modifiche, sincronizzazione delle colonne legacy.

---

## 4. Fase B — Schede di NPC e mostri

### Concetti
- **Mostro / modello** (es. "Goblin"): blocco statistiche riutilizzabile, nel **bestiario della campagna** (importato dalla SRD o homebrew).
- **NPC**: persona con una storia (esiste già). Può avere un **blocco statistiche** proprio, oppure basarsi su un modello ("Guardia" con un nome).
- **Istanza in mappa**: ogni token ha i **propri PF**. Tre goblin = un solo modello, tre barre dei PF.

### Dati
- `monsters`: campaign_id, nome, `statblock jsonb`, fonte (`srd`|`homebrew`), GS/PE.
- `statblock` contiene:
  - taglia, tipo, allineamento, CA, PF (valore medio e formula dei dadi), velocità;
  - caratteristiche, tiri salvezza, abilità;
  - vulnerabilità, resistenze e immunità, sensi, lingue, GS;
  - tratti, azioni, azioni bonus, reazioni, azioni leggendarie.
- `npcs` aggiunge: `statblock jsonb` (facoltativo) e `monster_id` (facoltativo, il modello di base).
- `map_tokens` aggiunge:
  - `monster_id`;
  - `hp_current`, `hp_max`, `hp_temp`, `conditions`: istanza per i token di mostri e NPC. I PG usano invece le colonne del personaggio, così mappa e scheda restano allineate.
- `encounter_monsters`: encounter_id, monster_id, quantità. Il campo `enemies` in testo libero degli incontri attuali resta come nota.

### UI
- **Componente blocco statistiche** nel layout classico 5e, con tiri cliccabili (attacchi, danni, tiri salvezza).
- **Pagina Bestiario** (nuova sezione di campagna): ricerca, filtri per GS e tipo, importa dalla SRD, duplica e modifica.
- **Editor della mappa:** quando si seleziona un token di mostro o NPC, il pannello mostra il blocco statistiche compatto, i PF dell'istanza e le condizioni. "Aggiungi token" permette di scegliere un mostro dal bestiario, con quantità e PF a valore medio o tirati.
- **Assistente AI (facoltativo, dopo):** genera un blocco statistiche homebrew partendo da una descrizione, usando l'assistente già presente.

### Verifica
- Import della SRD: conteggio delle voci e test su un campione (Goblin: CA 15, PF 7 (2d6), …).
- Test end-to-end: le statistiche dei mostri non compaiono mai negli stati SSE dei giocatori.

### Com'è stata implementata (14/11/2026)
- **DB:** `db/migrations/0009_monsters.sql`: `monsters` (con `srd_key`, e `cr`/`xp`/`creature_type`/`size` copiati dal blocco per filtri e ordinamento), `npcs.statblock`/`monster_id`, `map_tokens.monster_id`/`hp_current`/`hp_max`/`hp_temp`/`conditions`, `encounter_monsters` (con `campaign_id`, per il filtro per proprietario del QueryBuilder).
- **Regole:** `lib/rules/dnd5e/statblock.ts` (schema zod del blocco 2024, tabella GS → PE e competenza, calcoli, taglie e tipi in italiano) e `statblock-text.ts` (tiri nel testo: "Attack Roll: +4", "+12 to hit", "5 (1d6 + 2)", dadi nudi, CD; funziona anche con testo italiano).
- **Dati SRD:** `data/srd/monsters.json`, **331 voci** del documento `srd-2024` di Open5e, generate con `scripts/build-srd-monsters.mjs` (istruzioni nel file). Correzioni: taglia dal dado vita (Open5e dà "small" alle creature Minuscole e agli umanoidi "Medium or Small"), nota CA rimossa, 3 usi leggendari. **Il testo resta in inglese** come nella SRD; etichette, tipi, taglie e allineamenti sono in italiano. Licenza in `data/srd/LICENSE.md` e in fondo alla pagina Bestiario. Letto dal disco una sola volta (`lib/monsters/srd.ts`), niente rete.
- **Bestiario** (`/campaigns/[id]/bestiary`, nuova voce di menu): schede "Campagna" e "Catalogo SRD 5.2" con ricerca, filtri per tipo e GS, anteprima e "Aggiungi". Pagina del mostro con blocco statistiche (tiri cliccabili, segreti per default), modifica con anteprima dal vivo e salvataggio automatico, duplica, elimina. Modificare una voce SRD la rende homebrew (l'originale si può riaggiungere).
- **NPC:** pannello "Statistiche" nella pagina dell'NPC: modello dal bestiario oppure blocco proprio (copia del modello o vuoto), che ha la precedenza.
- **Mappa:** "Aggiungi token" propone anche Bestiario e Catalogo SRD (importa al volo), con quantità (1-20), PF medi o tirati e "nascosti". I token prendono taglia e scurovisione dal blocco, si numerano ("Goblin 1, 2, 3") ed evitano le caselle occupate. Pannello del token: PF dell'istanza (danni con PF temporanei, cure, temp, massimi), condizioni, blocco compatto con i tiri. PF modificati con transazione e `select … for update` (`lib/monsters/server.ts`). Barre PF sui token nell'editor del DM (anche per i PG, dalla scheda).
- **Live:** `PublicToken.status` = stato descrittivo (Illeso / Ferito / Gravemente ferito / A terra), disegnato come pallino o token barrato su telefoni e proiettore; mai numeri né statistiche. Un evento `sheet` aggiorna lo stato del token del PG.
- **Incontri:** sezione "Mostri" in ogni combattimento (sessione o quest) con quantità e PE totali; il badge PE usa la somma dei mostri se il campo PE è vuoto.
- **Test:** `lib/rules/dnd5e/statblock.test.ts`, `lib/monsters/srd.test.ts` (331 voci, niente Beholder/Mind Flayer, Goblin Warrior CA 15 PF 10 (3d6) GS 1/4, drago adulto rosso). Nota: nella SRD 5.2 il "Goblin" del piano è il **Goblin Warrior**. E2E (Chrome headless, 35 controlli): catalogo, anteprima, import, tiro segreto non inviato al giocatore, modifica → homebrew, modello dell'NPC, 3 goblin + drago dalla SRD sulla mappa, danni a una sola istanza, condizioni, stati SSE di giocatore e proiettore senza statistiche, stato del PG da evento `sheet`, mostri nell'incontro.
- **Rimandato:** generazione AI di blocchi homebrew; traduzione italiana del testo SRD; "piazza l'incontro sulla mappa" (con la fase C).

---

## 5. Fase C — Battaglie a turni

### Dati
- `combats`: id, campaign_id, map_id, encounter_id (facoltativo), stato (`setup|active|ended`), round, indice del turno attuale, date.
- `combatants`:
  - id, combat_id, token_id (facoltativo), character_id/npc_id/monster_id;
  - nome, iniziativa, ordine a parità di iniziativa;
  - nascosto (non ancora rivelato ai giocatori), sconfitto;
  - risorse del turno: movimento usato (caselle), azione, azione bonus, reazione;
  - concentrazione.
  - I PF stanno su personaggio o token, come nella fase B: una sola fonte di verità.
- `combat_log`: eventi (danni, cure, condizioni, inizio e fine turno, tiri collegati).

### Flusso
1. **Preparazione:** il DM avvia il combattimento dalla mappa in gioco, oppure da un incontro pianificato, che piazza i mostri. Sceglie i partecipanti tra i token presenti.
2. **Iniziativa:** il DM tira per i mostri, raggruppati per tipo se si vuole. I giocatori tirano dal telefono (notifica "Tira l'iniziativa") o inseriscono il risultato del dado fisico. Il DM può correggere.
3. **Turni:**
   - **Proiettore:** barra dell'ordine d'iniziativa con il turno attuale evidenziato, PF del gruppo e stato descrittivo dei mostri.
   - **Telefono del giocatore di turno:** avviso "È il tuo turno" con vibrazione, movimento rimasto, caselle azione/bonus/reazione, pulsante **Fine turno**.
   - **DM:** pannello di tracciamento nell'editor con:
     - "Turno successivo" e annulla;
     - danni o cure a più bersagli (con resistenze);
     - condizioni con durata in round;
     - "Sconfitto" (token a terra o nascosto);
     - aggiungere o rimuovere partecipanti a combattimento in corso.
4. **Regole di movimento (validate dal server):**
   - nel proprio turno: entro la velocità meno il movimento già usato. Il costo è in caselle, regola 5e con diagonale = 1, e si riusa `cellsFromToken` / `movementBlocked`;
   - fuori dal proprio turno: movimento rifiutato;
   - il DM può sempre muovere tutto.
5. **Fine:** riepilogo con PE totali (dagli incontri), log e chiusura. I PF restano sulle schede.

### Live
- Evento `combat` sul bus.
- Stati SSE estesi:
  - giocatore: ordine d'iniziativa (solo i partecipanti rivelati), turno attuale, le proprie risorse;
  - tavolo: ordine e stati;
  - DM: tutto.

### Verifica
- Unit test: ordinamento dell'iniziativa con parità, avanzamento di turno e round, costo del movimento, durata delle condizioni, danni con PF temporanei e resistenze.
- Test nel browser (Chrome headless, come per le frecce):
  - il giocatore non può muoversi fuori turno;
  - "Fine turno" passa al successivo;
  - il proiettore mostra la barra dell'iniziativa.

### Decisioni della fase C (14/11/2026)
- Combattimento **solo su mappa** (niente teatro della mente).
- Iniziativa dei mostri **per tipo, separabile**: un tiro e un turno per gruppo; il DM può separarli.
- Movimento in **linea retta per spostamento** (diagonale = 1); se un muro blocca la linea, si gira l'angolo in più tratti. Il DM può azzerare il movimento usato.
- Le condizioni con durata **scadono alla fine del turno del bersaglio** (−1 round a ogni suo fine turno).

### Com'è stata implementata (14/11/2026)
- **DB:** `db/migrations/0010_combat.sql`: `combats` (al massimo uno aperto per mappa, `current_turn` = chiave del turno, `version`), `combatants` (`turn_key` condivisa dai gruppi, iniziativa, `tiebreak`, velocità, risorse del turno, concentrazione, `condition_timers`), `combat_log` (con `public`). Le condizioni restano su token/personaggio; sul partecipante solo le durate.
- **Regole pure:** `lib/combat/rules.ts` (ordine e turni con salto degli sconfitti, scambio a parità, costo del movimento, budget con Scatto e condizioni che azzerano la velocità, moltiplicatori di danno dal testo del blocco in inglese o italiano, CD della concentrazione, durate). Test: `lib/combat/combat.test.ts`.
- **Server:** `lib/combat/server.ts` → `mutateCombat` (transazione, `for update`, controllo di versione contro i doppi "Turno successivo", registro, eventi `combat`/`sheet`/`tokens`), `advanceTurn`, `chargeMovement` (usato da `movePlayerToken` e, solo informativo, dagli spostamenti del DM sul mostro di turno). Un mostro che scende a 0 PF diventa "sconfitto" (`mutateTokenHp`).
- **Azioni:** DM in `app/(app)/campaigns/[campaignId]/maps/combat-actions.ts`; giocatore in `app/play/combat-actions.ts` (iniziativa con dado digitale o fisico, Fine turno, azione/bonus/reazione/Scatto).
- **Live:** nessun canale nuovo. Lo stato `combat` viaggia sul canale `/api/live/[campaignId]` esistente, così ogni schermo resta su una sola connessione: con HTTP/1.1 i browser ne aprono al massimo 6 per host. Giocatore e proiettore ricevono solo i partecipanti rivelati, PF numerici solo del gruppo, mai CA, difese o blocchi.
- **UI:** scheda "Scontro" nell'editor della mappa (`combat-panel.tsx`): preparazione (token, "piazza i mostri dell'incontro", raggruppamento), iniziativa, ordine con correzioni, risorse del turno, danni/cure a più bersagli con ½/×2/0, condizioni con durata, concentrazione, nascondi/rivela, sconfitto, registro, fine con PE. Telefono: barra d'iniziativa, "Tira l'iniziativa", "È il tuo turno!" (vibrazione, movimento rimasto in caselle e metri, Fine turno). Proiettore: barra d'iniziativa in alto. Alone verde sui token di turno ovunque.
- **E2E** (Chrome headless, 42 controlli): permessi, iniziativa dal telefono con dado fisico, gruppo con un solo tiro, correzione manuale, nessuna statistica nei dati del giocatore, movimento entro la velocità e rifiuto oltre, Scatto, Fine turno, rifiuto fuori turno, resistenza al fuoco, sconfitto a 0 PF, "Prono" che scade, risorse azzerate, doppio clic che avanza di un solo turno, riepilogo PE.
- **Limiti noti:** "Turno precedente" sposta solo il puntatore (non ripristina le durate già scalate né le risorse). Niente terreno difficile né percorso automatico. I PG non hanno resistenze nella scheda: il moltiplicatore si sceglie a mano.

---

## 6. Fuori ambito (per dopo)
- Creazione guidata del personaggio e salita di livello.
- Automazione completa delle condizioni.
- Sagome delle aree d'effetto sulla mappa (cono, sfera, linea) con calcolo dei bersagli.
- Luci dinamiche.
- Azioni di tana.
- Integrazione degli oggetti magici con la scheda.

## 7. Rischi
- **Perimetro:** automatizzare tutta la 5e è enorme. L'obiettivo è una scheda **assistita** (calcoli e tiri), non un motore di regole completo.
- **Licenza:** solo contenuti SRD; il resto lo inserisce il DM come homebrew.
- **Concorrenza** su PF e turni: SQL atomico, più un controllo di versione su `combats` per evitare doppi "turno successivo".
- **Telefoni sulla rete locale:** `http` senza HTTPS limita il blocco dello schermo e gli appunti; valutare HTTPS locale (es. certificato mkcert dietro un reverse proxy).

---

## 8. Fase D — Attacchi dal telefono

Il giocatore sceglie un attacco della scheda e un bersaglio in gittata e tira; il DM conferma e il risultato si applica da solo.

### Decisioni (15/11/2026)
1. **Con conferma del DM.** L'attacco resta "in attesa" finché il DM non sceglie Colpito / Mancato / Annulla. I giocatori **non vedono i danni inflitti ai nemici** (né la CA): al giocatore arriva solo "Colpito" o "Mancato". Danni e PF dei PG restano pubblici come oggi.
2. **Attacco Extra:** campo "attacchi per Azione" nella scheda (1-4). Il primo attacco consuma l'Azione, i successivi la stessa Azione finché ne restano.
3. **Vantaggio/svantaggio:** scelta manuale; unico automatismo lo svantaggio a gittata lunga (vantaggio + svantaggio = tiro normale).
4. **Bersagli:** qualunque partecipante visibile, non nascosto e non sconfitto; conferma se è un alleato.
5. **Solo in combattimento attivo**, nel proprio turno.

### Dati
- Attacco nella scheda: `kind` (mischia/distanza), `reach` (m, mischia), `rangeNormal`/`rangeLong` (m, distanza). Le gittate in testo libero ("24/96 m") vengono convertite alla lettura. Scheda: `attacksPerAction`.
- `combatants.attacks_used` (azzerato a inizio turno).
- `combat_attacks`: attaccante, bersaglio, round, nome dell'attacco, modalità, gittata lunga, tiro per colpire (totale e naturale), CA del bersaglio, esito suggerito, critico, formula e totale dei danni, tipo, moltiplicatore suggerito, stato (`pending|hit|miss|cancelled`), danni applicati.

### Regole
- Distanza tra pedine in caselle (diagonale = 1) misurata tra i bordi: adiacenti = 1 casella. Metri = caselle × scala (piedi convertiti a 0,3 m).
- Mischia: entro la portata (default 1,5 m). Distanza: entro la gittata normale; fino alla lunga con svantaggio.
- Bersaglio visibile alla pedina dell'attaccante (stessa visione della mappa del giocatore).
- 20 naturale: critico (dadi di danno raddoppiati) e colpisce; 1 naturale: manca.
- Danni tirati insieme all'attacco (app o dadi fisici); il tiro dei danni è segreto (solo DM).

### Flusso
- **Telefono:** "Il tuo turno" → **Attacca** → scegli attacco → scegli bersaglio (fuori gittata disattivati, con distanza) → modalità e tiro (app o dado fisico) → "In attesa del DM" → "Colpito!"/"Mancato".
- **DM (scheda Scontro):** riquadro "Attacchi da confermare" con tiro contro CA, esito suggerito, danni con resistenze già applicate (modificabili) → Colpito / Mancato / Annulla (Annulla restituisce l'attacco).
- **Registro:** pubblico "X colpisce/manca Y" (numeri solo se il bersaglio è un PG); i dettagli restano al DM.

### Fuori ambito
Copertura, attacchi di opportunità, effetti automatici delle maestrie, incantesimi con tiro salvezza, attacchi dei mostri dal DM, selezione del bersaglio toccando la mappa.

---

## 9. Fase E — Aree d'effetto

Incantesimi e attacchi ad area con tiro salvezza (Palla di Fuoco, soffi, azioni dei mostri), piazzati sulla mappa.

### Decisioni (15/11/2026)
1. **Fonti:** incantesimi **e** attacchi della scheda (es. Soffio del Dragonide), con gli stessi campi.
2. **TS dei PG colpiti:** dal **telefono** (app o dado fisico); il DM può tirarli al loro posto.
3. **Chi è dentro:** **regola della griglia** — una casella è nell'area se coperta almeno per metà; una creatura è colpita se lo è almeno una delle sue caselle. I muri che bloccano il movimento fermano l'effetto.
4. **Aree dei mostri dal DM** incluse, precompilate dal blocco SRD ("Dexterity Saving Throw: DC 18, … Line. Failure: 54 (12d8) Acid damage").
5. **Slot** scalati al lancio (anche a livello superiore, poi slot del patto); "Annulla" del DM li restituisce.

### Com'è implementata
- **Scheda:** `area` (forma, dimensione, larghezza, gittata, TS, CD incantesimi / 8+comp.+car. / fissa, danni, tipo, metà o niente, Azione o Azione bonus, dadi per livello superiore, crescita dei trucchetti) su incantesimi e attacchi.
- **Regole pure:** `lib/combat/area.ts` (forme, caselle coperte, pedine colpite, danni con TS e resistenze, lettura delle azioni SRD), test in `area.test.ts`. Disegno: `lib/maps/render-area.ts`.
- **DB:** migrazione `0012_combat_areas.sql` (`combat_areas` con la forma piazzata, `combat_area_targets` con TS e moltiplicatore).
- **Server:** `lib/combat/area-server.ts` → `createArea` ricalcola forma, gittata, visibilità e bersagli dal solo punto toccato; i TS di mostri e NPC si tirano subito dal blocco. Azioni: `castArea`, `rollMySave` (giocatore); `dmCastArea`, `dmRollAreaSaves`, `resolveArea` (DM).
- **Telefono:** Attacca → "Aree e incantesimi" → slot e dadi → piazzamento sulla mappa con anteprima (caselle e creature stimate) → Lancia. Le richieste di TS compaiono in alto. Giocatori e proiettore vedono la sagoma, mai bersagli o danni dei nemici.
- **DM:** pulsante fiamma nello Scontro → area con chi la crea, azione dal blocco, anteprima che segue il mouse e clic per fissarla. "Aree da confermare": TS di ognuno (modificabili), difese, danni per bersaglio, "Tira i TS mancanti", Applica / Annulla.

- **Scelta dei bersagli (15/11/2026):** al piazzamento, telefono e DM vedono le creature nell'area come pulsanti, tutti selezionati; un tocco ne risparmia una (Scolpire Incantesimi, alleati…). Al server arriva `exclude` (id delle pedine), applicato dopo il calcolo dei bersagli: si può solo togliere, mai aggiungere. I risparmiati finiscono nel registro privato del DM.

### Limiti noti
Coni e linee partono sempre da chi li crea; sfere e cilindri hanno l'origine sulle intersezioni della griglia. Niente effetti persistenti (Nube Maleodorante resta da gestire a mano), né condizioni applicate dall'area.

---

## 10. Fase F — Compendio incantesimi e incantesimi a bersaglio

Due richieste: (a) scegliere gli incantesimi da un elenco invece di scriverli a mano; (b) lanciare in combattimento anche gli incantesimi che colpiscono uno o più bersagli scelti (Dardo Incantato, Raggio Rovente, Fiamma Sacra, Blocca Persone), non solo le aree.

### Fonte dei dati
- Open5e `srd-2024/Spell.json`: **339 incantesimi SRD 5.2** (CC-BY-4.0) con livello, scuola, classi, tempo di lancio, gittata, componenti, durata, concentrazione, rituale, descrizione e "a livelli superiori".
- Il Manuale del Giocatore 2024 ne ha circa 390: i ~50 fuori dalla SRD non si possono distribuire (§7 Licenza) e restano homebrew.
- I campi meccanici di Open5e sono inaffidabili (Benedizione segnata come "tiro per colpire", Dardo Incantato senza dadi per livello). Lo script `scripts/build-srd-spells.mjs` genera `data/srd/spells.json` e applica un file di correzioni scritto a mano (`scripts/srd-spell-mechanics.json`) per i ~90 incantesimi con effetti di combattimento.

### Scheda
- Nuovo campo `srd` (chiave del compendio) sulla voce incantesimo: nome, livello, concentrazione, rituale e descrizione vengono dal compendio. La voce resta modificabile.
- Nuovo campo `effect` accanto ad `area`:
  - `attack`: tiro per colpire con incantesimo (mischia/distanza, gittata), danni, numero di raggi (Raggio Rovente 3, Deflagrazione Occulta 1/2/3/4 per livello), raggi o dadi in più per slot superiore.
  - `save`: TS di uno o più bersagli scelti (Fiamma Sacra 1, Blocca Persone +1 per slot), danni con metà/niente, condizione se fallisce.
  - `auto`: colpisce senza tiro (Dardo Incantato: 3 dardi + 1 per slot, da distribuire tra i bersagli).
  - `heal`: cura uno o più alleati (Cura Ferite, Parola Guaritrice).
- Selettore "Dal compendio": ricerca per nome (italiano e inglese), filtri per livello e classe, preselezionati sulle classi del personaggio.

### Combattimento
- Telefono: Attacca → "Incantesimi" → slot → bersagli (in gittata e visibili, come la Fase D; per dardi e raggi si sceglie quanti per bersaglio) → tiri.
- `attack` riusa `combat_attacks` (un attacco per raggio, raggruppati da un `cast_id`); `save`/`auto`/`heal` riusano `combat_areas` con `geometry` nulla e bersagli scelti a mano. La conferma del DM resta la stessa.
- Slot scalati al lancio e restituiti da "Annulla"; un incantesimo a concentrazione imposta la concentrazione del lanciatore.

### Decisioni (16/11/2026)
1. **Fonte:** SRD 5.2 (339 incantesimi) + **libreria della campagna** per quelli non SRD: il DM li crea una volta, i giocatori li scelgono dal compendio.
2. **Lingua:** nomi in italiano (ricerca anche in inglese), descrizioni in inglese.
3. **Più raggi:** ogni raggio ha il suo tiro e il suo bersaglio; il DM li conferma uno per uno. Anche Dardo Incantato passa dalla conferma del DM.
4. **Effetti:** condizione automatica a chi fallisce il TS (o a chi viene colpito), concentrazione impostata al lancio, cure sugli alleati. Le buff (Benedizione, Marchio del Cacciatore) restano a mano.
5. **Incantesimi già inseriti a mano:** restano come sono, senza collegamento al compendio.

### Com'è implementata
- **Dati:** `scripts/build-srd-spells.mjs` + `scripts/srd-spells-it.mjs` (nomi italiani e correzioni delle meccaniche) → `data/srd/spells.json`. 77 incantesimi hanno meccaniche: 31 ad area, 19 attacchi, 21 TS a bersagli, 1 colpo sicuro, 5 cure. Test in `lib/spells/spells.test.ts`.
- **Scheda:** `SpellSchema` ha `effect` (attacco / TS / colpo sicuro / cura, con raggi o bersagli, crescita per slot e per livello dei trucchetti, + modificatore, condizione), `ref` ("srd:…" o "camp:…") e `info`. Anche `AreaSpec` ha `condition`. Pulsante "Dal compendio" nella sezione Incantesimi (filtri per livello e classe, descrizione caricata solo quando serve); editor "In combattimento" per scegliere la meccanica a mano.
- **Libreria:** pagina Incantesimi della campagna (`/campaigns/[id]/spells`), tabella `campaign_spells` (migrazione `0013_spells.sql`), copia modificabile di una voce SRD.
- **Combattimento:** regole pure in `lib/combat/spell.ts`. Azione `castSpell` del giocatore: gli attacchi diventano righe di `combat_attacks` (una per raggio, stesso `cast_id`, con costo, slot e condizione); TS, colpo sicuro e cura diventano `combat_areas` senza sagoma (`kind` save/auto/heal), con danni o cure tirati per bersaglio. Il DM conferma nei riquadri già esistenti; "Annulla" restituisce Azione e slot (per i raggi, quando sono annullati tutti).

### Limiti noti
Reazioni fuori dal proprio turno (Rimprovero Infernale, Scudo) e incantesimi dei mostri lanciati dal DM restano a mano. Effetti persistenti (Guardiani Spirituali, Arma Spirituale nei turni successivi, Freccia Acida a fine turno) non sono automatici. Danni con due tipi (Colpo Infuocato, Tempesta di Ghiaccio) usano un tipo solo. Globo Cromatico e Scoppio Stregonesco hanno il tipo di danno da scegliere: va impostato nella scheda.

---

## 11. Fase G — Azioni dei mostri dal DM

Oggi i giocatori hanno il flusso completo (attacchi, aree, incantesimi a bersaglio); il DM, per i mostri, ha solo le **aree** e i tiri cliccabili del blocco, poi applica i danni a mano. Obiettivo: nel turno di un mostro, il DM sceglie un'azione dal blocco, sceglie il bersaglio e in un passo tira, confronta con la CA e applica danni e condizioni.

### Cosa c'è nella SRD (331 mostri, 965 azioni/azioni bonus/leggendarie)
- **423 attacchi** con "Melee/Ranged Attack Roll: +X, reach/range …", spesso con un secondo danno ("plus 5 (2d4) Fire damage"); **90** applicano una condizione al colpo ("the target has the Grappled condition (escape DC 13)").
- **43 TS a bersaglio singolo** ("Constitution Saving Throw: DC 13, one creature it can see"), più le aree già gestite dalla Fase E.
- **178 Multiattacco**, **87 Ricarica** ("Recharge 5–6"), **25 usi al giorno**, **30 mostri leggendari** (di solito 3 usi a round).
- **48 incantatori**: 99 nomi di incantesimi nelle liste "At Will / X/Day", **98 presenti nel compendio** della Fase F (per `nameEn`).

### Proposta
1. **Lettura delle azioni** (`lib/rules/dnd5e/statblock-actions.ts`, puro e testato): da ogni voce del blocco ricava `attack` (mischia/distanza, bonus, portata, gittata normale/lunga, parti di danno `[{formula, tipo}]`, condizione al colpo), `save` (caratteristica, CD, danni, metà/niente, condizione), `area` (già c'è `parseAreaAction`), `multiattack` (es. "three Rend attacks" → `[{Rend ×3}]`, "two attacks, using Mace or Radiant Flame" → 2 a scelta), `spellcasting` (CD, bonus, elenco per frequenza collegato al compendio). Le voci non riconosciute restano testo con i tiri cliccabili di oggi.
2. **Pannello "Azioni" del mostro di turno** nella scheda Scontro: elenco delle azioni leggibili, raggruppate (Azioni, Azioni bonus, Reazioni, Leggendarie, Incantesimi), con usi rimasti e stato della ricarica.
3. **Attacco**: scegli azione → bersaglio (distanza e "fuori portata" come per i giocatori, ma solo come avviso: il DM può forzare) → vantaggio/svantaggio → **anteprima** con tiro, CA, esito suggerito, danni per parte con resistenze/immunità del bersaglio → Applica (modificabile prima). Critico raddoppia i dadi. Si salva in `combat_attacks` già `hit`/`miss`, così registro e "Annulla" restano uguali.
4. **TS a bersaglio**: riusa `createTargetedEffect` (Fase F): i PG tirano dal telefono, NPC/mostri subito; il DM applica dal riquadro "Aree da confermare" che c'è già.
5. **Incantesimi dei mostri**: dal blocco "Spellcasting" si apre l'incantesimo del compendio con le meccaniche della Fase F (attacco a raggi, TS, area, cura) usando **CD e bonus del blocco** al posto della scheda; gli usi "X/Day" sostituiscono gli slot.
6. **Risorse**: nuova migrazione `0014_monster_actions.sql` → `combatants.action_uses jsonb` (`{ "fire-breath": {"recharge": false}, "spellcasting:fireball": {"used": 1}, … }`) e `legendary_used smallint`. Ricarica tirata **in automatico a inizio turno** del mostro (riga nel registro del DM); leggendarie ripristinate a inizio turno; usi/giorno per combattimento (con azzeramento manuale).
7. **Due tipi di danno**: le parti si applicano separatamente con le difese di ciascun tipo (chiude anche il limite "Colpo Infuocato" della Fase F, lato mostri).

### Fuori ambito (proposto)
Attacchi di opportunità e reazioni automatiche; effetti persistenti; rider condizionati ("if the attack roll had Advantage") che restano testo con il tiro cliccabile; tana; IA che sceglie le mosse del mostro.

### Decisioni (16/11/2026)
1. **Un passo:** anteprima con i tiri, modificabile, poi Applica.
2. **Registro pubblico** senza il numero del tiro per colpire ("Goblin 2 colpisce Aria (Scimitar): 7 danni"); tiri nascosti di default, con "tira in pubblico".
3. **Risorse tracciate:** Ricarica (d6 automatico a inizio turno), usi X/Giorno, azioni leggendarie; tutte correggibili a mano.
4. **Multiattacco:** guida non vincolante (passi da spuntare).
5. **Reazioni dei PG (Scudo):** a voce; il DM cambia l'esito nell'anteprima.

### Com'è implementata (18/11/2026)
- **Lettura pura:** `lib/combat/monster.ts` → `readMonsterKit` (voci con attacco, TS, area, incantesimi lanciati, usi; Spellcasting con CD/bonus o calcolati 8+comp.+car.; guida del Multiattacco), `spendFor`/`spendProblem` (usi e leggendarie), `monsterSpellPlan` (incantesimo del compendio con CD e bonus del blocco, livello "(level N version)", trucchetti con GS come livello), `resolveMove` (voce → attacco / TS / colpo sicuro / cura / area / nessuna meccanica). Test: `lib/combat/monster.test.ts` (anche su tutta la SRD: ≥420 attacchi, >95% con danni, >90% dei Multiattacchi scomposti).
- **DB:** `0014_monster_actions.sql` → `combatants.action_uses` (jsonb), `combatants.legendary_used`, `combat_areas.spend` (uso da restituire se annullata).
- **Server:** `lib/combat/monster-server.ts` (`moveOf`, `spend`, `refundSpend`, `spendMonsterArea`); `lib/combat/dm-server.ts` raccoglie permessi, `guard`, `changeHp`, `refundSlot` (prima in `combat-actions.ts`). Inizio turno (`resetTurnResources`): azzera le leggendarie e tira la Ricarica (riga privata nel registro). `dmCombatState` aggiunge `monsterSpells` (libreria della campagna, poi SRD, per nome inglese).
- **Azioni:** `maps/monster-actions.ts` → `dmRollMonsterAttack` (tiri, distanza, "fuori portata"/gittata lunga, difese per parte di danno; nessuna modifica), `dmApplyMonsterAttack` (usi, righe `combat_attacks` già `hit`/`miss`, PF, condizioni, CD della concentrazione), `dmMonsterEffect` (TS/colpo sicuro/cura nel riquadro "da confermare" esistente), `dmUseMonsterAction` ("Usa"), `dmSetMonsterUses` (correzioni). `dmCastArea` accetta `via`/`spell`/`condition`; `resolveArea` → Annulla restituisce l'uso.
- **UI:** `maps/[mapId]/monster-panel.tsx` sotto le risorse del mostro di turno (e nei dettagli degli altri mostri, con reazioni e leggendarie in cima): leggendarie con −/+, Multiattacco a passi, voci per tipo di azione con usi (clic = ripristina), testo espandibile, incantesimi (anche quelli lanciati da una voce, con scelta se più d'uno). Le aree aprono lo strumento area già esistente, precompilato.
- **Verifica:** tsc, eslint, 109 unit test; lettura dello stato reale (Bandit Captain) senza fughe nello stato pubblico. **Non ancora provata nel browser.**

### Limiti noti
TS e testo homebrew in italiano non vengono letti (resta "Usa" e i tiri cliccabili). Aree senza danni (es. Presenza Terrificante) restano a "Usa". Danni con due tipi in un TS a bersaglio usano il primo tipo. Le aree scelte dal menu "Dal blocco statistiche" dello strumento area non scalano gli usi (lo fa il pulsante "Area" del pannello Azioni). Niente "annulla" per un attacco già applicato: si correggono PF e usi a mano.

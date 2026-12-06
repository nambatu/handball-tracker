# Aufgabenliste

Gepflegt von Julian und vom taeglichen Bau-Agenten. Stand 13.11.2026.

**Regeln fuer den Agenten:** jeden Tag genau EINE Aufgabe, die oberste offene
`[ ]` ohne Markierung `(Julian)`. Vor dem Start auf `[~]` setzen, nach dem
Testen auf `[x]` mit Datum und Branch. Was groesser ist als eine Sitzung,
wird zuerst in Teilaufgaben zerlegt (das ist dann die Aufgabe des Tages).
Eigene Ideen kommen unter "Ideen (ungeprueft)", nie direkt nach oben.

Legende: `[ ]` offen · `[~]` in Arbeit · `[x]` erledigt · `(Julian)` braucht
Julian (Zugang, Entscheidung, Geraet) · Groesse S/M/L.

## 1. Nebenansichten vereinheitlichen (Julian: "haesslich und ueberladen")

Gemeinsamer Aufbau fuer alle: Vollbild-Ansicht, Kopfzeile mit Zurueck, Titel
und hoechstens einer Aktion; Karten und Bausteine aus `style.css` Abschnitt
20/21; keine Inline-Styles, keine Emojis, keine `confirm/prompt/alert`.
Jede Ansicht bekommt Pruefungen im Layouttest (alle zehn Groessen).

- [x] 13.11.2026 (Branch claude/dazzling-heisenberg-t6asr4) 1.1 Baukasten:
      `UI.Vollbild.oeffne/schliesse` (Kopfzeile Zurueck + Titel + eine Aktion,
      scrollender Inhalt, CSS am Ende von `style.css`) und
      `UI.bestaetigen({titel,text,okText,gefahr})` (Versprechen, ersetzt
      `confirm`). Verlauf nutzt es; Pruefungen im Layouttest (Zustand f).
      Der Verlauf zeigt Aktionsnamen ohne Emoji (`ohneEmoji`). (M)
- [x] 13.11.2026 (Branch claude/dazzling-heisenberg-m8exuq) 1.2 Kader als
      Vollbild: Karten "Spieler", "Gespeicherte Mannschaften", "Spiel"; Spieler
      anlegen/bearbeiten/loeschen im Blatt (Foto-Upload dort), Mannschaft
      speichern/laden/ueberschreiben/loeschen ueber Blaetter, keine
      `confirm`, keine Inline-Stile, keine Emojis. Layouttest Zustand g
      (alle zehn Groessen). Nicht automatisch getestet: "Kader ersetzen"
      (geht nur ohne erfasste Aktionen) und Foto-Upload. (M)
- [x] 15.11.2026 (Branch claude/dazzling-heisenberg-eomgdx) 1.3 Archiv als
      Vollbild: je Spiel eine Karte (Name, Paarung, Datum, Aktionen); Antippen
      oeffnet ein Blatt mit Bericht, CSV, Umbenennen, Loeschen. Umbenennen ueber
      Namensblatt, Loeschen ueber Bestaetigungsblatt, kein `prompt/confirm`.
      Layouttest Zustand h (alle zehn Groessen). Nicht umgesetzt: das Ergebnis
      (Tore) auf der Karte, siehe 1.3b. (S)
- [x] 04.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 1.3b Archiv-Karte mit Endergebnis (z. B. 24:21): braucht eine neue
      Migration `0004` (Sicht `archives_list` um Tore je Mannschaft erweitern;
      Tore zaehlen aus `data->aktionen` mit `typ` WurfTor, Seite wie in
      `stats.js`). (S) (Julian: Migration freigeben)
- [x] 17.11.2026 (Branch claude/dazzling-heisenberg-odyc40) 1.3c Nach
      "Bericht ansehen" aus dem Archiv fuehrt Schliessen des Berichts zurueck
      in die Archivliste (auch wenn das Laden fehlschlaegt). Layouttest
      Zustand h prueft das. (S)
- [x] 22.11.2026 (Branch claude/dazzling-heisenberg-vkfxkm) 1.4 Statistik als
      Vollbild mit Karten: Team gesamt, je Feldspieler und Torwart eine Karte
      (Tore/Paraden gross, Zahlen im Raster), "Alle Aktionen im Detail" je
      Spieler nur mit dem, was vorkam. Keine Tabelle mehr, "CSV" als einzige
      Aktion. Layouttest Zustand f2 (alle zehn Groessen). (M)
- [x] 02.12.2026 (Branch claude/dazzling-heisenberg-kkm4wq) 1.5 Spielbericht
      als Vollbild: Kopfzeile Zurueck + Titel + eine Aktion "Drucken";
      Druckansicht unveraendert. Am Handy scrollen breite Tabellen in sich,
      Kennzahl-Kacheln breiter. Der CSV-Knopf ist hier entfallen (CSV gibt es
      in Statistik und Archiv). Layouttest Zustand f3 (alle zehn Groessen).
      Nicht automatisch getestet: der echte Druck / PDF-Export. (M)
- [x] 03.12.2026 (Branch claude/dazzling-heisenberg-wb561g) 1.6 Ticker-
      Einstellungen als Vollbild: oben nur Ticker an/aus, WhatsApp-Gruppe und
      "Was wird getickert?"; KI-Analyse und Standardtexte (mit Vorschau) hinter
      "Erweitert". Aktion "Speichern" in der Kopfzeile, Haken-Zeilen 44 px hoch.
      Layouttest Zustand f4 (alle zehn Groessen, mit Attrappe fuer den Server).
      Der Eigene-Spruch-je-Spieler bleibt im Spieler-Blatt (Kader). Nicht
      getestet: echter Ticker-Server (kommt mit 4.x). (M)
- [x] 04.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 1.7 Letzte `confirm/prompt/alert` entfernen (`app.js` Abmelden mit
      ungesicherten Daten, Rest in `ui.js`/`stats.js`). (S)

## 2. Spiel und Feld

Nachbesserungen vom 04.12.2026 (bei der Pruefung von 1.6 und 2.0):
Nachtrag bei genau Halbzeitlaenge zaehlt zur 2. Halbzeit; der alte Ticker
auf dem Pi tickert nachgetragene Aktionen nicht; Abmelden mit ungesicherten
Daten fragt im App-Blatt statt mit Browser-Dialogen.

- [x] 03.12.2026 (Branch claude/dazzling-heisenberg-kkm4wq) 2.0 Aktionen
      nachtragen: im Verlauf Knopf "Nachtragen" -> Spielzeit (mm:ss), Spieler,
      Aktion (und Unteraktion) waehlen; die Aktion wird nach Spielzeit
      einsortiert (Verlauf sortiert jetzt nach Spielzeit), geht auch nach dem
      Abpfiff, mit "Rueckgaengig". Layouttest Zustand f-nachtrag. Bewusst
      weggelassen: Assist (nachtraeglich ueber Antippen im Verlauf setzbar) und
      Wirkung von Zeitstrafe/Karte auf die Sperre am Feld (nur Statistik).
      Torwart beim Nachtrag = der aktuell im Tor stehende. (M)
- [x] 05.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 2.1 Auszeiten mit
      ins Archiv und in den Spielbericht: `endGame` schickt `auszeiten` mit,
      `api.js` legt sie im Archiv ab; Bericht hat den Abschnitt "Auszeiten"
      (Zeit, Mannschaft, Halbzeit) und Striche im Spielstandverlauf. Alte
      Archive ohne das Feld bleiben lesbar. Der alte Pi-Server (`server.js`)
      speichert das Feld nicht. (S)
- [x] 05.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 2.2 Aufraeumen:
      `UI.vergissUhrWahl` samt Aufrufen in `start.js`/`timer.js` entfernt (der
      Spielwechsel raeumt ueber `verlasseSpiel` auf), veraltete Kommentare
      zur Feedback-Logik angepasst. (S)
- [x] 05.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 2.3 Rueckmeldung
      beim Erfassen: 30 ms Vibration und 400 ms Aufleuchten des Spielerkreises
      (bei reduzierter Bewegung ohne Animation); Schalter "Vibration beim
      Erfassen" auf der Startseite (`ht_vibration`, Standard an). (S)
- [x] 05.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 2.4 Torwartwechsel
      in einem Tipp: Bank-Torwart bekommt im Aktions-Sheet "Ins Tor stellen"
      (Tausch, Gesperrte kommen nicht hinein); "Torwart fehlt" ist antippbar und
      oeffnet die Auswahl (Torhueter zuerst, dann die Bank). Ziehen und Tippen
      nutzen dieselbe Regel `Store.stelleInsTor`. Im Pause-Zustand gibt es das
      Sheet nicht (Spieler lassen sich dort nicht waehlen); dort bleibt Ziehen. (S)
- [x] 05.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 2.5 Offline-Start
      automatisch geprueft (`offlineTest` in `test/layout/feld.layout.js`, mit
      Service Worker): Tor erfassen, Netz aus, zweimal neu laden -> Spiel mit
      Tor da, danach online ein zweites Tor beim Server. Mit laufender Uhr
      fragt der Browser beim Neuladen nach (ungesicherter Stand, die Uhr
      schreibt jede Sekunde); der Test haelt die Uhr an. (S)

## 3. Betrieb und Sicherheit

- [x] 05.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 3.1 Vertragstests legen eigene Wegwerfkonten an und loeschen sie
      danach (Migration 0005 `konto_loeschen`, `test/konten.mjs`, Starter
      `scripts/testlauf.mjs`; 2 Registrierungen je Lauf). Noch offen: die alten
      Testkonten test_a, test_b, Probe-Konto, Import-Probe von Hand entfernen
      (`select public.konto_loeschen()` geht nur fuer das eigene Konto - im
      SQL-Editor stattdessen `delete from auth.users where id in (...)`). (M)
- [x] 05.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 3.2 Datensicherung: `.github/workflows/sicherung.yml` +
      `scripts/sicherung.mjs`, nachts als verschluesseltes Artefakt (30 Tage,
      Repo ist oeffentlich). Gegen eine Attrappe getestet, nicht gegen das echte
      Projekt. (Julian: Secret `SUPABASE_SERVICE_ROLE_KEY` noch eintragen, siehe
      `docs/BETRIEB.md`) (M)
- [x] 05.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 3.3 `.github/workflows/tests.yml`: Vertragstests, Update-Test des
      Service Workers und Layouttest bei jedem Push nach main, alles mit
      Wegwerfkonten, keine Secrets noetig (`scripts/testkonto.mjs`). Die Action
      selbst ist noch nie auf GitHub gelaufen. (M)
- [x] 04.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 3.4 Supabase-Hinweise
      abgearbeitet (Migration 0006). Offen: "Leaked password protection" im
      Dashboard einschalten (Julian, evtl. nur im bezahlten Plan).
- [x] 05.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 3.6 `test/layout/sw-update.layout.js`: v1 laden, v2 ausliefern, EIN
      Neuladen zeigt v2-CSS und v2-JS, danach offline noch v2. Faellt mit dem
      alten `ignoreSearch`-Verhalten durch (geprueft). (S)
- [x] 05.12.2026 (Branch claude/beautiful-hopper-w6ixqf) 3.5 Teil von `scripts/sicherung.mjs` (nur mit `AVATARE_AUFRAEUMEN=ja`,
      im Workflow gesetzt): unverwiesene Avatare aelter als 7 Tage werden nach der
      Sicherung geloescht. Nur gegen die Attrappe getestet. (S)

## 4. Ticker auf Supabase (HANDOVER.md Schritte 4 und 5)

- [x] 04.12.2026 4.1 Plan in Teilaufgaben (Ergebnis unten, 4.1a-4.1g).
- [ ] 4.1a Migration: Tabellen `ticker_config` (je Benutzer, JSON wie
      ticker.json), `ticker_merk` (je Benutzer: gesehene Aktions-/Marken-ids),
      `ticker_outbox` (id, `seq bigint` aus einer SEQUENCE die nie zurueck-
      springt, chat_id, text, erstellt_am, quittiert_am). RLS: Benutzer lesen
      und schreiben nur ihre config; merk und outbox nur ueber Funktionen.
      Startwert der Sequenz ueber dem letzten seq des Pi waehlen. (S)
- [x] 06.12.2026 (Branch claude/dazzling-heisenberg-b7jeu9) 4.1b in Teilaufgaben
      zerlegt (nur Planung, kein Code). Urspruenglich: Edge Function `ticker`,
      die nach jedem push_state die Regeln laufen laesst und in die Outbox
      schreibt. Vorbedingung fuer b2/b3: 4.1a (Migration 0007, Branch
      claude/dazzling-heisenberg-y863hn) ist gemerged UND von Julian angewendet.
  - [ ] 4.1b1 Regeln als Modul ohne Node-Abhaengigkeiten: `lib/ticker.js` ist
        reine Logik (kein `fs`); als ES-Modul nach
        `supabase/functions/_shared/ticker_regeln.mjs` bringen, am besten per
        Skript `scripts/teile_ticker.mjs`, das aus `lib/ticker.js` erzeugt, damit
        es nur EINE Quelle gibt (Test: erzeugte Datei = eingecheckte Datei).
        Test laedt die Kopie und prueft dieselben Beispiele wie `lib/`. (S)
  - [ ] 4.1b2 Lauf ohne Dateien: die Entscheidungslogik aus `lib/tickerlauf.js`
        `lauf()` (max. 120 s alt, nachgetragene nie, Marken-id mit spielId, Undo
        nimmt Wartendes zurueck) als reine Funktion `lauf({config, merk, state,
        jetzt})` -> `{neueEintraege, merkNeu}` nach `_shared/ticker_lauf.mjs`;
        Lesen/Schreiben von config und merk uebernimmt der Aufrufer. Tests mit
        den bestehenden Faellen. (M)
  - [ ] 4.1b3 Edge Function `ticker`: laedt config + merk (service_role), ruft
        4.1b2, schreibt die Outbox (Doppler ueber `idempotency_key`), speichert
        merk. Aufruf aus `api.js` nach erfolgreichem push_state, Fehler werden
        nur geloggt. Test mit Attrappe fuer die Datenbank. (M) (Julian: Funktion
        veroeffentlichen freigeben)
- [ ] 4.1c Tests fuer 4.1b mit den bestehenden Faellen aus lib/ (Deno-Tests
      oder Node gegen die geteilte Datei). (M)
- [ ] 4.1d Ticker-Einstellungen in der App auf Supabase: GET/PUT config und
      Vorschau (Vorschau laeuft im Browser mit derselben Regeldatei). (S)
- [ ] 4.1e Spielablauf-Marken als Ticker-Ereignisse: Anpfiff, Halbzeit,
      Anpfiff 2. Halbzeit, Abpfiff, Auszeit (mit Mannschaft) - neue Ereignisse
      und Standardtexte in lib/ticker.js, abschaltbar. (S)
- [ ] 4.1f Abholung fuer das Gateway: Edge Function `outbox` mit dem alten
      Vertrag (`since`, `wait` bis 25 s, `ack`), Token als Secret
      `TICKER_TOKEN`; Eintraege aelter als 5 min verfallen. (M)
      (Julian: Secret eintragen)
- [ ] 4.1g KI-Analyse zum Abpfiff in der Edge Function (`GEMINI_API_KEY` als
      Secret), als zweite Nachricht. (S) (Julian: Secret eintragen)
- [ ] 4.2 Gateway (`nambatu/wa-gateway`) auf die neue Quelle umstellen,
      gespeicherte Position zuruecksetzen, Testnachricht in eine Testgruppe.
      (L) (Julian: Pi, Testgruppe)

## Nur Julian

- [x] 04.12.2026 (Julian) Spieldaten vom Pi uebernommen: `scripts/supabase_import.md`.
- [ ] (Julian) CNAME `tracker.langschwerts.de` → `nambatu.github.io` beim
      Domain-Admin anfragen; danach Datei `public/CNAME`.
- [ ] (Julian) Ein echtes Spiel mit der neuen App tracken, danach ngrok und
      `handball-tracker` auf dem Pi abschalten (`pm2 delete ... && pm2 save`).
- [ ] (Julian) Auf dem eigenen Handy testen: Ziehen von der Bank, Auszeit-
      Countdown bei gesperrtem Bildschirm, iPhone-Notch.

## Ideen (ungeprueft, erst nach Ruecksprache mit Julian nach oben)

- (aus 1.6) Die Ereignis-Namen aus `lib/ticker.js` (z. B. "Gegentor") sind
  schon lesbar, die Attrappe im Test nicht.

- (aus 1.2) Der Test legt Mannschaften "Tagesbau-Probe ..." an und loescht sie
  wieder; bleibt ein Lauf mittendrin haengen, bleiben sie im Testkonto stehen.
  Gehoert zu 3.1 (Wegwerfkonten).
- (aus 1.2) Eigener Ticker-Spruch je Spieler steckt jetzt im Spieler-Blatt;
  bei 1.6 pruefen, ob er besser zu den Ticker-Einstellungen gehoert.

- (aus 1.3c) Layouttest und Vertragstests nicht gleichzeitig starten: parallel schlugen Vertragstests fehl, einzeln alle gruen.
- Spielbericht als Bild/PDF direkt per Teilen-Knopf (`navigator.share`) in
  WhatsApp schicken.
- Heller Modus mit hohem Kontrast fuer helle Hallen.
- Zweites Geraet als reine Anzeige (Spielstand und Uhr gross, z. B. Tablet
  auf der Bank).
- Torwart-Statistik je Wurfposition (Paraden-Quote links/rechts/7m).
- Saison-Statistik ueber alle archivierten Spiele je Spieler.
- App-Symbol und Startbildschirm an die neuen Farben anpassen.
- handball.net-Scraper ueber das Gateway (HANDOVER.md offene Entscheidung 4).

## Erledigt

- [x] 13.11. Umzug auf GitHub Pages + Supabase (Konten, Spielstand, Archive,
      Mannschaften, Avatare), Konten vom Pi uebernommen.
- [x] 13.11. Redesign: Startseite, Feldansicht als einzige Spielansicht,
      Layouttest fuer zehn Bildschirmgroessen.
- [x] 13.11. Spielablauf mit einer Haupttaste, Auszeit, 2-Minuten sperren
      Spieler und Feldplatz, Erfassen nur bei laufender Uhr.
- [x] 13.11. Passwort-Hashes aus der Git-Historie entfernt.

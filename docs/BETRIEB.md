# Betrieb: Tests und Sicherung (fuer Julian)

Zwei Automatiken laufen auf GitHub, ohne dass du etwas tun musst. Du siehst sie
im Repository unter dem Reiter **Actions**.

## Was die zwei Automatiken tun

**Tests** (`Tests`): laeuft bei jedem Push nach `main` und auf Knopfdruck
("Run workflow"). Sie probiert die App und die Datenbank automatisch aus
(Konten, Spielstand, Archive, Layout am Handy, Update der App). Dafuer legt sie
sich Wegwerfkonten an und loescht sie am Ende wieder. Ein gruener Haken heisst:
alles in Ordnung. Ein rotes Kreuz heisst: bitte nachsehen, bevor du die App
im Spiel nutzt. Zwei Laeufe kurz hintereinander koennen am
Registrierungslimit scheitern (5 Konten je Stunde) - dann eine Stunde warten
und neu starten.

**Sicherung** (`Sicherung`): laeuft jede Nacht gegen 02:17 Uhr UTC und auf
Knopfdruck. Sie speichert alle Konten, Spielstaende, Archive, Mannschaften und
Avatar-Bilder als verschluesselte Datei, 30 Tage lang. Danach loescht sie
Avatar-Bilder, die nirgends mehr verwendet werden und aelter als 7 Tage sind
(spart Speicherplatz).

## Das EINE Geheimnis, das du eintragen musst

Ohne dieses Geheimnis bricht die Sicherung mit einer deutschen Fehlermeldung ab.

1. Supabase-Dashboard oeffnen -> Project Settings -> API Keys -> den Schluessel
   `service_role` ("secret") kopieren. **Nie** in den Chat, in eine Datei oder
   ins Repo schreiben - er umgeht alle Schutzregeln.
2. `https://github.com/nambatu/handball-tracker/settings/secrets/actions`
   oeffnen -> **New repository secret**.
3. Name: `SUPABASE_SERVICE_ROLE_KEY`, Wert: der kopierte Schluessel -> Speichern.
4. Zum Ausprobieren: Actions -> Sicherung -> **Run workflow**.

Die Tests brauchen kein Geheimnis.

## Eine Sicherung herunterladen

1. Repository -> **Actions** -> links **Sicherung** -> einen Lauf anklicken.
2. Ganz unten bei **Artifacts** auf `sicherung-<Datum>` klicken (Zip-Datei).
3. Zip entpacken: darin liegt `sicherung-<Datum>.tar.gz.enc`.
4. Entschluesseln (Terminal; der Schluessel ist derselbe wie oben, **ohne** ihn in
   eine Datei zu schreiben - er wird nur abgefragt):

   ```bash
   read -rs SCHLUESSEL && export SCHLUESSEL
   openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:SCHLUESSEL \
     -in sicherung-<Datum>.tar.gz.enc | tar -xz
   ```

   Es entsteht der Ordner `sicherung/` mit `profiles.json`, `states.json`,
   `archives.json`, `teams.json` und dem Ordner `avatare/`.

Warum verschluesselt: das Repository ist oeffentlich, und jeder angemeldete
GitHub-Nutzer koennte unverschluesselte Artefakte herunterladen. Wird der
Service-Schluessel in Supabase erneuert, passen aeltere Sicherungen nur noch
zum alten Schluessel - den dann bitte aufheben.

## Notfall: eine Tabelle aus der Sicherung zurueckspielen

Beispiel Archive. Im Supabase-Dashboard -> SQL Editor. Die Datei
`sicherung/archives.json` ganz oeffnen, den Inhalt zwischen die beiden
`$json$` kopieren (er beginnt mit `[` und endet mit `]`):

```sql
insert into public.archives (user_id, filename, label, data, created_at)
select r.user_id, r.filename, r.label, r.data, r.created_at
from jsonb_populate_recordset(null::public.archives, $json$ ...INHALT...$json$::jsonb) r
on conflict (user_id, filename) do nothing;
```

`on conflict ... do nothing` fasst vorhandene Zeilen nicht an; es werden nur
fehlende ergaenzt. Fuer `states`, `teams` und `profiles` gilt dasselbe mit
dem passenden Tabellennamen und dem passenden Schluessel (`user_id`, bei
`teams` zusaetzlich `id`). Das Konto selbst (Anmeldung) liegt in
`auth.users` und ist **nicht** in der Sicherung: war ein Konto geloescht, muss
es neu registriert werden, danach passt man `user_id` in der Datei an.
Vorher im Zweifel Claude fragen - ein Fehler hier ueberschreibt echte Daten.

#!/usr/bin/env node
// Wegwerfkonto fuer den Layouttest auf GitHub Actions anlegen und wieder loeschen.
//
//   node scripts/testkonto.mjs anlegen   legt ein Konto an und schreibt
//       HT_TEST_USER_B / HT_TEST_PASS_B in die Datei $GITHUB_ENV (gilt dann fuer
//       alle folgenden Schritte). Ohne $GITHUB_ENV werden die Zeilen nur ausgegeben
//       (zum Kopieren auf dem eigenen Rechner).
//   node scripts/testkonto.mjs loeschen  loescht das Konto aus HT_TEST_USER_B /
//       HT_TEST_PASS_B (rpc/konto_loeschen). Tut nichts, wenn die Variablen fehlen
//       (dann ging das Anlegen schon schief) - und scheitert nie, damit der
//       Aufraeum-Schritt den Lauf nicht zusaetzlich rot macht.
//
// Das Passwort wird vor jeder Ausgabe mit "::add-mask::" maskiert, damit es nicht
// im Protokoll steht. Es steht nirgends in einer Datei im Repo.

import { appendFileSync } from 'node:fs';
import { registrieren, loeschen } from '../test/konten.mjs';

const befehl = process.argv[2];

if (befehl === 'anlegen') {
    const k = await registrieren('b');
    console.log('::add-mask::' + k.pass);
    const zeilen = 'HT_TEST_USER_B=' + k.user + '\nHT_TEST_PASS_B=' + k.pass + '\n';
    if (process.env.GITHUB_ENV) {
        appendFileSync(process.env.GITHUB_ENV, zeilen);
        console.log('Wegwerfkonto angelegt: ' + k.user);
    } else {
        process.stdout.write(zeilen);
    }
} else if (befehl === 'loeschen') {
    const u = process.env.HT_TEST_USER_B;
    const p = process.env.HT_TEST_PASS_B;
    if (!u || !p) {
        console.log('Kein Wegwerfkonto vorhanden, nichts zu loeschen.');
    } else {
        const ok = await loeschen(u, p);
        console.log(ok ? 'Wegwerfkonto geloescht: ' + u : 'Wegwerfkonto NICHT geloescht: ' + u + ' (bitte von Hand entfernen)');
    }
} else {
    console.error('Aufruf: node scripts/testkonto.mjs anlegen|loeschen');
    process.exit(2);
}

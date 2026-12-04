#!/usr/bin/env node
// Startet die Vertragstests (test/*.test.mjs).
//
// Warum ein eigener Starter: `node --test` startet jede Testdatei als eigenen
// Prozess. Legte jede Datei ihre Wegwerfkonten selbst an, brauchte ein Lauf
// 6 Registrierungen - erlaubt sind aber nur 5 je Stunde und Adresse. Darum
// legt dieser Starter die zwei Konten EINMAL an, gibt sie den Testdateien
// ueber die Umgebung und loescht sie am Ende (auch bei Fehlern und Strg+C).
//
// Sind HT_TEST_USER_A/B (+ Passwoerter) gesetzt, laeuft alles wie frueher mit
// diesen festen Konten; es wird nichts angelegt oder geloescht.

import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { registrieren, loeschen } from '../test/konten.mjs';

const E = process.env;
const testDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'test');
const dateien = readdirSync(testDir).filter(function (n) { return n.endsWith('.test.mjs'); }).sort()
    .map(function (n) { return join(testDir, n); });

const fest = ['HT_TEST_USER_A', 'HT_TEST_PASS_A', 'HT_TEST_USER_B', 'HT_TEST_PASS_B']
    .every(function (n) { return !!E[n]; });

let a = null, b = null;
let beendet = false;
async function aufraeumen() {
    if (beendet) return;
    beendet = true;
    if (a) await loeschen(a.user, a.pass);
    if (b) await loeschen(b.user, b.pass);
}

const env = Object.assign({}, E);
if (!fest) {
    a = await registrieren('a');
    try { b = await registrieren('b'); } catch (e) { await aufraeumen(); throw e; }
    Object.assign(env, {
        HT_TEST_USER_A: a.user, HT_TEST_PASS_A: a.pass,
        HT_TEST_USER_B: b.user, HT_TEST_PASS_B: b.pass,
        HT_TEST_WEGWERF: '1'
    });
    console.log('Wegwerfkonten angelegt: ' + a.user + ', ' + b.user);
}

// Strg+C: Kind laeuft in derselben Prozessgruppe und bekommt das Signal auch;
// wir raeumen auf und beenden uns danach.
['SIGINT', 'SIGTERM'].forEach(function (sig) {
    process.on(sig, function () { aufraeumen().finally(function () { process.exit(130); }); });
});

const kind = spawn(process.execPath, ['--test', '--test-concurrency=1'].concat(dateien), { env: env, stdio: 'inherit' });
const code = await new Promise(function (fertig) {
    kind.on('exit', function (c, sig) { fertig(c === null ? 1 : c); });
});
await aufraeumen();
if (!fest) console.log('Wegwerfkonten geloescht.');
process.exit(code);

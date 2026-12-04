// Gemeinsame Hilfen fuer die Vertragstests gegen das echte Supabase-Backend.
//
// Zwei Betriebsarten:
//   1. Feste Testkonten: HT_TEST_USER_A, HT_TEST_PASS_A, HT_TEST_USER_B,
//      HT_TEST_PASS_B sind gesetzt -> genau wie frueher, nichts wird angelegt.
//   2. Wegwerfkonten (ohne diese Variablen): zwei frische Konten
//      "vt_<zufall>_a/_b" ueber die offene Registrierung, am Ende per
//      rpc/konto_loeschen wieder geloescht. Das sind genau 2 Aufrufe der
//      Registrierung (Limit: 5 je Stunde und Adresse).
//      `npm test` legt die Konten EINMAL fuer alle Dateien an
//      (scripts/testlauf.mjs, setzt HT_TEST_WEGWERF=1); startet man eine
//      Datei allein, legt dieses Modul sie selbst an und raeumt auf.
//
// HT_SUPABASE_URL / HT_SUPABASE_KEY sind optional (Vorgabe: die oeffentlichen Werte).
// Aufruf z.B.: node --test --test-concurrency=1 test/*.test.mjs

import { after } from 'node:test';
import { URL_BASIS, KEY, DOMAIN, registrieren, loeschen } from './konten.mjs';

export { URL_BASIS, KEY, DOMAIN };

const E = process.env;
const ZUGANG = ['HT_TEST_USER_A', 'HT_TEST_PASS_A', 'HT_TEST_USER_B', 'HT_TEST_PASS_B']
    .every(function (n) { return !!E[n]; });
// Setzt der Starter (scripts/testlauf.mjs), wenn die Zugaenge in der Umgebung
// seine frisch angelegten Wegwerfkonten sind und KEINE festen Testkonten.
const VOM_STARTER = ZUGANG && E.HT_TEST_WEGWERF === '1';
const FEST = ZUGANG && !VOM_STARTER;

// Wegwerfmodus: Konten kommen vom Starter (npm test) oder werden hier angelegt.
// Der Wert entscheidet auch, ob der Registrierungstest laufen darf (siehe Test).
export const WEGWERF = !FEST;

let konten;
if (ZUGANG) {
    // Feste Testkonten ODER die Wegwerfkonten des Starters (der sie auch loescht).
    konten = {
        A: { user: E.HT_TEST_USER_A, pass: E.HT_TEST_PASS_A },
        B: { user: E.HT_TEST_USER_B, pass: E.HT_TEST_PASS_B }
    };
} else {
    // Datei einzeln gestartet: zwei frische Konten anlegen (2 Registrierungsaufrufe).
    const a = await registrieren('a');
    const b = await registrieren('b');
    konten = { A: a, B: b };
    // Globales Aufraeumen: laeuft am Ende dieser Testdatei.
    after(async function () {
        await loeschen(a.user, a.pass);
        await loeschen(b.user, b.pass);
    });
}

// Nur wenn wirklich Zugangsdaten fehlen, ueberspringen (kommt nur noch bei
// kaputter Einrichtung vor; die Wegwerfkonten fuellen sie sonst).
export const SKIP = false;

// true, wenn die Konten in DIESEM Lauf frisch angelegt wurden. Dann ist die
// Registrierung schon 2x benutzt, ein dritter Aufruf waere unnoetiges Risiko.
export const FRISCHE_KONTEN = WEGWERF;

// Fetch mit Zeitlimit, damit ein haengendes Backend den Lauf nicht blockiert.
async function holen(url, opts) {
    return fetch(url, Object.assign({ signal: AbortSignal.timeout(60000) }, opts));
}

export async function anmelden(user, pass) {
    const r = await holen(URL_BASIS + '/auth/v1/token?grant_type=password', {
        method: 'POST',
        headers: { apikey: KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: user + DOMAIN, password: pass })
    });
    const j = await r.json();
    if (!r.ok || !j.access_token) {
        throw new Error('Anmeldung fehlgeschlagen (' + r.status + '): ' + (j.msg || j.error_description || JSON.stringify(j)));
    }
    return { token: j.access_token, userId: j.user.id, user: user };
}

export const anmeldenA = function () { return anmelden(konten.A.user, konten.A.pass); };
export const anmeldenB = function () { return anmelden(konten.B.user, konten.B.pass); };

// Zugangsdaten von Konto B fuer Tests, die es bewusst loeschen (nur Wegwerfmodus).
export const zugangB = function () { return konten.B; };

// Allgemeiner Aufruf. sitzung = null -> nur apikey (anonym).
// body: Objekt (wird als JSON gesendet) ODER {roh: Buffer/String} fuer Dateien.
// Rueckgabe: { status, json, text, headers }
export async function api(sitzung, method, pfad, body, extraHeaders) {
    const h = { apikey: KEY };
    if (sitzung) h.Authorization = 'Bearer ' + sitzung.token;
    let payload;
    if (body && body.roh !== undefined) {
        payload = body.roh;
    } else if (body !== undefined) {
        h['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
    }
    Object.assign(h, extraHeaders || {});
    const r = await holen(URL_BASIS + pfad, { method: method, headers: h, body: payload });
    const text = await r.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch (e) { /* kein JSON */ }
    return { status: r.status, json: json, text: text, headers: r.headers };
}

export const getState = function (s) { return api(s, 'POST', '/rest/v1/rpc/get_state', {}); };
export const pushState = function (s, st) { return api(s, 'POST', '/rest/v1/rpc/push_state', { p_state: st }); };

// Den Spielstand ueber die API leeren. Eine Zeile in "states" laesst sich ueber
// die API nicht loeschen (bewusst: nur push_state darf schreiben). Wir setzen
// deshalb einen leeren Stand mit rev 0. rev 0 wird immer angenommen (wie im
// alten server.js), danach koennen Tests wieder bei kleinen revs anfangen.
export async function standLeeren(s) {
    const r = await pushState(s, { rev: 0, spieler: [], aktionen: [] });
    if (r.status !== 200 || !r.json || r.json.ok !== true) {
        throw new Error('Spielstand zuruecksetzen fehlgeschlagen: ' + r.status + ' ' + r.text);
    }
}

// Konto zuruecksetzen: Stand leeren, alle Mannschaften und Archive loeschen.
// (Avatare lassen sich per API nicht loeschen: es gibt keine Loesch-Policy.)
export async function leerung(s) {
    await standLeeren(s);
    const t = await api(s, 'DELETE', '/rest/v1/teams?user_id=eq.' + s.userId);
    if (t.status >= 300) throw new Error('Teams loeschen: ' + t.status + ' ' + t.text);
    const a = await api(s, 'DELETE', '/rest/v1/archives?user_id=eq.' + s.userId);
    if (a.status >= 300) throw new Error('Archive loeschen: ' + a.status + ' ' + a.text);
}

// Eindeutiges Suffix je Lauf.
export const LAUF = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ---------------------------------------------------------------
// Zusammenfuehrung wie im Browser.
// Kopie des Ablaufs von merge() in public/js/sync.js (Spieler und Aktionen
// ueber die id vereinigen, rev = Maximum + 1). Vereinfacht auf die Teile, die
// der Vertragstest braucht: Aktionen werden hier ueber "id" erkannt.
// Wenn sich merge() dort aendert, muss diese Kopie nicht mitziehen - sie
// soll nur zeigen, dass ein echter Zwei-Geraete-Ablauf durchgeht.
// ---------------------------------------------------------------
export function zusammenfuehren(lokal, fern) {
    const juenger = (fern.updatedAt || 0) >= (lokal.updatedAt || 0) ? fern : lokal;
    const aelter = juenger === fern ? lokal : fern;

    const spieler = [];
    const stelle = new Map();
    [aelter, juenger].forEach(function (q) {
        (q.spieler || []).forEach(function (p) {
            const k = String(p.id);
            if (stelle.has(k)) spieler[stelle.get(k)] = p;
            else { stelle.set(k, spieler.length); spieler.push(p); }
        });
    });

    const aktionen = (fern.aktionen || []).slice();
    const gesehen = new Set(aktionen.map(function (a) { return String(a.id); }));
    (lokal.aktionen || []).forEach(function (a) {
        if (!gesehen.has(String(a.id))) { gesehen.add(String(a.id)); aktionen.push(a); }
    });
    aktionen.sort(function (a, b) { return (a.timestamp || 0) - (b.timestamp || 0); });

    return Object.assign({}, juenger, {
        spieler: spieler,
        aktionen: aktionen,
        rev: Math.max(lokal.rev || 0, fern.rev || 0) + 1,
        updatedAt: Date.now()
    });
}

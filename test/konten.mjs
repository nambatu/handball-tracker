// Wegwerfkonten fuer Tests: anlegen ueber die offene Registrierung, am Ende
// ueber rpc/konto_loeschen (Migration 0005) wieder entfernen.
//
// Warum eigene Konten: die Tests leeren Spielstand, Mannschaften und Archive.
// Mit festen Testkonten blieb nach einem abgebrochenen Lauf Muell zurueck und
// jeder, der die Tests starten will (auch die Automatik auf GitHub), brauchte
// Zugangsdaten. Wegwerfkonten brauchen nichts ausser dem oeffentlichen Schluessel.
//
// Passwoerter stehen nur im Arbeitsspeicher bzw. in Umgebungsvariablen von
// Kindprozessen - nie in einer Datei.

import { randomBytes } from 'node:crypto';

const E = process.env;

// Die Werte sind oeffentlich (stehen auch in public/js/config.js): der
// "publishable key" ist fuer Browser gedacht, die Rechte regelt RLS.
export const URL_BASIS = (E.HT_SUPABASE_URL || 'https://pbkasfptpfzmkhhsyzgr.supabase.co').replace(/\/+$/, '');
export const KEY = E.HT_SUPABASE_KEY || 'sb_publishable_n9hw3qTLudjjwB-koEarvQ_wPB1dCoh';
export const DOMAIN = '@tracker.langschwerts.de';

async function holen(url, opts) {
    return fetch(url, Object.assign({ signal: AbortSignal.timeout(60000) }, opts));
}

// Zufaellige Namen/Passwoerter. Benutzername nur [a-z0-9_-] (Regel der Registrierung).
export function zufallsName(endung) {
    return 'vt_' + randomBytes(5).toString('hex') + '_' + endung;
}
export function zufallsPasswort() {
    return randomBytes(18).toString('base64url').slice(0, 24); // 24 Zeichen, Limit der Registrierung ist 72
}

// Legt EIN Konto an. Genau ein Aufruf der Registrierung: sie erlaubt nur 5
// je Stunde und Adresse. Bei 429 wird NICHT erneut versucht.
export async function registrieren(endung) {
    const user = zufallsName(endung);
    const pass = zufallsPasswort();
    const r = await holen(URL_BASIS + '/functions/v1/register', {
        method: 'POST',
        headers: { apikey: KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: user, password: pass })
    });
    const text = await r.text();
    if (!r.ok) {
        throw new Error('Wegwerfkonto anlegen fehlgeschlagen (' + r.status + '): ' + text +
            (r.status === 429 ? ' - Registrierungslimit (5 je Stunde und Adresse), spaeter erneut starten.' : ''));
    }
    return { user: user, pass: pass };
}

// Anmelden; liefert den Token. Wirft bei Fehler (Status in der Meldung).
export async function anmeldenToken(user, pass) {
    const r = await holen(URL_BASIS + '/auth/v1/token?grant_type=password', {
        method: 'POST',
        headers: { apikey: KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: user + DOMAIN, password: pass })
    });
    const j = await r.json().catch(function () { return {}; });
    if (!r.ok || !j.access_token) {
        const f = new Error('Anmeldung fehlgeschlagen (' + r.status + '): ' + (j.msg || j.error_description || JSON.stringify(j)));
        f.status = r.status;
        throw f;
    }
    return j.access_token;
}

// Loescht ein Konto samt Daten. Gibt true zurueck, wenn es weg ist. Ein
// Konto, das es schon nicht mehr gibt (Anmeldung 400), zaehlt als erledigt.
// Fehler werden gemeldet, aber nicht geworfen: Aufraeumen darf den Lauf nie
// zusaetzlich scheitern lassen.
export async function loeschen(user, pass) {
    try {
        const token = await anmeldenToken(user, pass);
        const r = await holen(URL_BASIS + '/rest/v1/rpc/konto_loeschen', {
            method: 'POST',
            headers: { apikey: KEY, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            body: '{}'
        });
        if (r.ok) return true;
        console.warn('[Testkonten] Loeschen von ' + user + ' fehlgeschlagen: ' + r.status + ' ' + (await r.text()));
    } catch (e) {
        if (e.status === 400) return true; // gibt es nicht mehr
        console.warn('[Testkonten] Loeschen von ' + user + ' nicht moeglich: ' + e.message);
    }
    return false;
}

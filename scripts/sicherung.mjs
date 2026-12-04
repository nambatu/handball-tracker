#!/usr/bin/env node
// Naechtliche Sicherung (GitHub Action "Sicherung") und Aufraeumen der Avatare.
//
// 1. Exportiert profiles, states, archives, teams vollstaendig (seitenweise) als
//    JSON nach sicherung/ und laedt alle Dateien aus dem Bucket "avatars" dazu.
// 2. Nur mit AVATARE_AUFRAEUMEN=ja: loescht Avatar-Dateien, die in keinem
//    Spielstand, keiner Mannschaft und keinem Archiv mehr vorkommen UND aelter
//    als 7 Tage sind (Speicherplatz im Free-Plan; geloeschte Konten und ersetzte
//    Fotos hinterlassen sonst Waisen, siehe Migration 0005).
//
// Braucht den geheimen Service-Schluessel (SUPABASE_SERVICE_ROLE_KEY). Der darf
// NIE im Repo oder in einer Ausgabe stehen - er umgeht alle Zugriffsregeln.
//
// Umgebung:
//   SUPABASE_SERVICE_ROLE_KEY  Pflicht
//   HT_SUPABASE_URL            Vorgabe: das Projekt (fuer Tests mit Attrappe aenderbar)
//   AVATARE_AUFRAEUMEN         "ja" = wirklich loeschen (sonst nur sichern)
//   SICHERUNG_DIR              Zielordner, Vorgabe "sicherung"
//   SICHERUNG_SEITE            Zeilen je Abruf, Vorgabe 1000 (Archive: 50)

import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';

const E = process.env;
const URL_BASIS = (E.HT_SUPABASE_URL || 'https://pbkasfptpfzmkhhsyzgr.supabase.co').replace(/\/+$/, '');
const KEY = E.SUPABASE_SERVICE_ROLE_KEY || '';
const ZIEL = E.SICHERUNG_DIR || 'sicherung';
const SEITE = parseInt(E.SICHERUNG_SEITE, 10) || 1000;
const AUFRAEUMEN = E.AVATARE_AUFRAEUMEN === 'ja';
const MIN_ALTER_MS = 7 * 24 * 3600 * 1000; // frische Dateien nie loeschen (Foto kann gerade erst hochgeladen sein)
const BUCKET = 'avatars';

if (!KEY) {
    console.error('FEHLER: Das Repository-Geheimnis SUPABASE_SERVICE_ROLE_KEY fehlt. ' +
        'Bitte unter Settings > Secrets and variables > Actions anlegen (siehe docs/BETRIEB.md).');
    process.exit(1);
}

const KOPF = { apikey: KEY, Authorization: 'Bearer ' + KEY };

async function holen(pfad, opts) {
    const r = await fetch(URL_BASIS + pfad, Object.assign({ signal: AbortSignal.timeout(120000) }, opts, {
        headers: Object.assign({}, KOPF, (opts && opts.headers) || {})
    }));
    return r;
}

// Alle Zeilen einer Tabelle. Feste Sortierung, sonst kann beim Blaettern eine
// Zeile doppelt oder gar nicht vorkommen. Bricht bei JEDEM Fehler ab: eine
// halbe Sicherung waere schlimmer als keine, weil man ihr vertraut.
async function exportiere(tabelle, sortierung, seite) {
    const alle = [];
    for (let von = 0; ; von += seite) {
        const r = await holen('/rest/v1/' + tabelle + '?select=*&order=' + sortierung +
            '&limit=' + seite + '&offset=' + von);
        if (!r.ok) throw new Error('Export ' + tabelle + ' fehlgeschlagen: ' + r.status + ' ' + (await r.text()).slice(0, 300));
        const teil = await r.json();
        if (!Array.isArray(teil)) throw new Error('Export ' + tabelle + ': unerwartete Antwort');
        alle.push.apply(alle, teil);
        if (teil.length < seite) break;
    }
    return alle;
}

// Alle Objekte im Bucket. Die Liste von Supabase ist je Ordner: im Stamm stehen
// die Ordner (Eintrag ohne "id"), darin die Dateien (Ordner je Benutzer).
async function listeObjekte(vorsatz) {
    const objekte = [];
    for (let von = 0; ; von += 100) {
        const r = await holen('/storage/v1/object/list/' + BUCKET, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prefix: vorsatz, limit: 100, offset: von,
                sortBy: { column: 'name', order: 'asc' } })
        });
        if (!r.ok) throw new Error('Avatar-Liste fehlgeschlagen: ' + r.status + ' ' + (await r.text()).slice(0, 300));
        const teil = await r.json();
        for (const e of teil) {
            if (e.id === null || e.id === undefined) {
                objekte.push.apply(objekte, await listeObjekte(vorsatz + e.name + '/'));
            } else {
                objekte.push({ pfad: vorsatz + e.name, erstellt: e.created_at || null });
            }
        }
        if (teil.length < 100) break;
    }
    return objekte;
}

function speichere(rel, inhalt) {
    const ziel = join(ZIEL, rel);
    mkdirSync(dirname(ziel), { recursive: true });
    writeFileSync(ziel, inhalt);
}

async function haupt() {
    mkdirSync(ZIEL, { recursive: true });
    const tabellen = [
        ['profiles', 'user_id', SEITE],
        ['states', 'user_id', SEITE],
        ['archives', 'id', Math.min(SEITE, 50)], // Archive koennen je bis 5 MB gross sein
        ['teams', 'user_id,id', SEITE]
    ];
    const daten = {};
    for (const [name, sort, seite] of tabellen) {
        daten[name] = await exportiere(name, sort, seite);
        speichere(name + '.json', JSON.stringify(daten[name], null, 1));
        console.log('Tabelle ' + name + ': ' + daten[name].length + ' Zeilen');
    }

    const objekte = await listeObjekte('');
    speichere('avatare-liste.json', JSON.stringify(objekte, null, 1));
    let bytes = 0;
    for (const o of objekte) {
        const r = await holen('/storage/v1/object/' + BUCKET + '/' + o.pfad.split('/').map(encodeURIComponent).join('/'));
        if (!r.ok) throw new Error('Avatar ' + o.pfad + ' nicht ladbar: ' + r.status);
        const buf = Buffer.from(await r.arrayBuffer());
        bytes += buf.length;
        speichere(join('avatare', o.pfad), buf);
    }
    console.log('Avatare: ' + objekte.length + ' Dateien, ' + bytes + ' Bytes');
    speichere('INFO.txt', 'Sicherung vom ' + new Date().toISOString() + '\n' +
        Object.keys(daten).map(function (k) { return k + ': ' + daten[k].length + ' Zeilen\n'; }).join('') +
        'avatare: ' + objekte.length + ' Dateien\n');

    // ---- Aufraeumen --------------------------------------------------
    if (!AUFRAEUMEN) {
        console.log('Avatare aufraeumen: aus (AVATARE_AUFRAEUMEN ist nicht "ja").');
        return;
    }
    // Verwiesen wird in Spielstaenden, Mannschaften, Archiven (und zur Sicherheit
    // Profilen) ueber die Adresse ".../avatars/<benutzer>/<datei>". Wir suchen den
    // Objektpfad einfach als Text im ganzen JSON - lieber ein Bild zu viel behalten
    // als eines zu wenig loeschen.
    const text = JSON.stringify([daten.states, daten.teams, daten.archives, daten.profiles]);
    const verweisZeilen = daten.states.length + daten.teams.length + daten.archives.length;
    if (objekte.length > 0 && verweisZeilen === 0) {
        throw new Error('Abbruch beim Aufraeumen: es gibt Avatare, aber keine einzige Datenzeile. ' +
            'Das sieht nach einem Fehler aus, nicht nach leeren Tabellen. Nichts geloescht.');
    }
    const jetzt = Date.now();
    const weg = objekte.filter(function (o) {
        if (text.indexOf(o.pfad) !== -1 || text.indexOf(encodeURI(o.pfad)) !== -1) return false;
        const t = o.erstellt ? Date.parse(o.erstellt) : NaN;
        if (isNaN(t)) return false;             // Alter unbekannt -> behalten
        return jetzt - t > MIN_ALTER_MS;
    });
    console.log('Avatare: ' + weg.length + ' von ' + objekte.length + ' nicht mehr verwendet und aelter als 7 Tage.');
    for (let i = 0; i < weg.length; i += 100) {
        const stapel = weg.slice(i, i + 100).map(function (o) { return o.pfad; });
        const r = await holen('/storage/v1/object/' + BUCKET, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prefixes: stapel })
        });
        if (!r.ok) throw new Error('Avatare loeschen fehlgeschlagen: ' + r.status + ' ' + (await r.text()).slice(0, 300));
        stapel.forEach(function (p) { console.log('  geloescht: ' + p); });
    }
}

haupt().catch(function (e) {
    console.error('FEHLER: ' + (e && e.message || e));
    process.exit(1);
});

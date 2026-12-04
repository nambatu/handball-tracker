// Test fuer scripts/sicherung.mjs gegen eine Attrappe des Supabase-Servers.
// Kein Netz, keine Zugangsdaten noetig (der Schluessel ist ein Platzhalter).
//
// Geprueft wird: seitenweiser Export (alle Zeilen), Download der Avatare,
// und das Aufraeumen: verwiesenes Bild bleibt, altes unverwiesenes wird
// geloescht, neues unverwiesenes (< 7 Tage) bleibt. Ohne AVATARE_AUFRAEUMEN=ja
// wird nie geloescht, ohne Schluessel bricht das Skript mit einer Meldung ab.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SKRIPT = new URL('../scripts/sicherung.mjs', import.meta.url).pathname;
const SCHLUESSEL = 'platzhalter-schluessel';
const TAG = 24 * 3600 * 1000;

// Attrappen-Daten. Drei Avatare: einer verwiesen (alt), einer alt ohne Verweis, einer neu ohne Verweis.
function neueDaten(basisUrl) {
    const alt = new Date(Date.now() - 30 * TAG).toISOString();
    const neu = new Date(Date.now() - 1 * TAG).toISOString();
    const o = {
        'u1/benutzt.png': { bytes: Buffer.from('BENUTZT'), erstellt: alt },
        'u1/verwaist-alt.png': { bytes: Buffer.from('ALT'), erstellt: alt },
        'u2/verwaist-neu.png': { bytes: Buffer.from('NEU'), erstellt: neu }
    };
    const viele = [];
    for (let i = 1; i <= 5; i++) viele.push({ user_id: 'u' + i, rev: i, state: { spieler: [] } });
    // Verweis steht tief im Spielstand von u1 (Foto eines Spielers)
    viele[0].state.spieler.push({ id: 'p1', avatar: basisUrl + '/storage/v1/object/public/avatars/u1/benutzt.png' });
    return {
        tabellen: {
            profiles: [{ user_id: 'u1', username: 'a' }, { user_id: 'u2', username: 'b' }],
            states: viele,
            archives: [1, 2, 3].map(function (i) { return { id: i, user_id: 'u1', filename: 'x' + i + '.json', data: {} }; }),
            teams: [{ user_id: 'u1', id: 't1', data: {} }]
        },
        objekte: o,
        geloescht: [],
        anfragen: []
    };
}

function starteAttrappe(daten) {
    return new Promise(function (fertig) {
        const srv = http.createServer(function (req, rsp) {
            const u = new URL(req.url, 'http://x');
            const nutzdaten = [];
            req.on('data', function (c) { nutzdaten.push(c); });
            req.on('end', function () {
                const body = Buffer.concat(nutzdaten).toString();
                daten.anfragen.push(req.method + ' ' + u.pathname);
                if (req.headers.apikey !== SCHLUESSEL || req.headers.authorization !== 'Bearer ' + SCHLUESSEL) {
                    rsp.writeHead(401); rsp.end('{"message":"kein Schluessel"}'); return;
                }
                const json = function (c, x) { rsp.writeHead(c, { 'Content-Type': 'application/json' }); rsp.end(JSON.stringify(x)); };
                let m;
                if ((m = u.pathname.match(/^\/rest\/v1\/(\w+)$/)) && req.method === 'GET') {
                    const z = daten.tabellen[m[1]];
                    if (!z) return json(404, {});
                    const limit = +u.searchParams.get('limit'), off = +u.searchParams.get('offset');
                    return json(200, z.slice(off, off + limit));
                }
                if (u.pathname === '/storage/v1/object/list/avatars' && req.method === 'POST') {
                    const b = JSON.parse(body);
                    const namen = Object.keys(daten.objekte);
                    let liste;
                    if (b.prefix === '') {
                        liste = Array.from(new Set(namen.map(function (n) { return n.split('/')[0]; })))
                            .map(function (f) { return { name: f, id: null }; });
                    } else {
                        liste = namen.filter(function (n) { return n.indexOf(b.prefix) === 0; }).map(function (n) {
                            return { name: n.slice(b.prefix.length), id: 'id-' + n, created_at: daten.objekte[n].erstellt };
                        });
                    }
                    return json(200, liste.slice(b.offset, b.offset + b.limit));
                }
                if ((m = u.pathname.match(/^\/storage\/v1\/object\/avatars\/(.+)$/)) && req.method === 'GET') {
                    const o = daten.objekte[decodeURIComponent(m[1])];
                    if (!o) return json(404, {});
                    rsp.writeHead(200); rsp.end(o.bytes); return;
                }
                if (u.pathname === '/storage/v1/object/avatars' && req.method === 'DELETE') {
                    JSON.parse(body).prefixes.forEach(function (p) { daten.geloescht.push(p); delete daten.objekte[p]; });
                    return json(200, []);
                }
                json(404, { message: 'unbekannt ' + req.method + ' ' + u.pathname });
            });
        });
        srv.listen(0, '127.0.0.1', function () { fertig(srv); });
    });
}

function starteSkript(env) {
    return new Promise(function (fertig) {
        const k = spawn(process.execPath, [SKRIPT], { env: Object.assign({ PATH: process.env.PATH }, env) });
        let aus = '';
        k.stdout.on('data', function (c) { aus += c; });
        k.stderr.on('data', function (c) { aus += c; });
        k.on('exit', function (code) { fertig({ code: code, aus: aus }); });
    });
}

async function fahre(extraEnv) {
    const ziel = mkdtempSync(join(tmpdir(), 'ht-sich-'));
    const daten = neueDaten('PLATZ');
    // Die Basis-URL der Attrappe steht erst nach dem Start fest; der Verweis
    // im Spielstand enthaelt nur den Pfad, daher reicht ein beliebiges Praefix.
    const srv = await starteAttrappe(daten);
    const url = 'http://127.0.0.1:' + srv.address().port;
    const env = Object.assign({ HT_SUPABASE_URL: url, SICHERUNG_DIR: ziel, SICHERUNG_SEITE: '2' }, extraEnv);
    const erg = await starteSkript(env);
    srv.close();
    return Object.assign(erg, { ziel: ziel, daten: daten });
}

describe('Sicherung und Avatar-Aufraeumen (gegen Attrappe)', () => {
    it('ohne Schluessel: Abbruch mit deutscher Meldung', async () => {
        const e = await fahre({});
        assert.equal(e.code, 1);
        assert.match(e.aus, /SUPABASE_SERVICE_ROLE_KEY fehlt/);
        rmSync(e.ziel, { recursive: true, force: true });
    });

    it('Export ist vollstaendig (Seiten zu 2 Zeilen) und Avatare werden mitgesichert', async () => {
        const e = await fahre({ SUPABASE_SERVICE_ROLE_KEY: SCHLUESSEL });
        assert.equal(e.code, 0, e.aus);
        assert.equal(JSON.parse(readFileSync(join(e.ziel, 'states.json'))).length, 5);
        assert.equal(JSON.parse(readFileSync(join(e.ziel, 'archives.json'))).length, 3);
        assert.equal(JSON.parse(readFileSync(join(e.ziel, 'profiles.json'))).length, 2);
        assert.equal(JSON.parse(readFileSync(join(e.ziel, 'teams.json'))).length, 1);
        assert.equal(readFileSync(join(e.ziel, 'avatare', 'u1', 'benutzt.png'), 'utf8'), 'BENUTZT');
        assert.ok(existsSync(join(e.ziel, 'avatare', 'u2', 'verwaist-neu.png')));
        // ohne AVATARE_AUFRAEUMEN=ja wird NICHTS geloescht
        assert.deepEqual(e.daten.geloescht, []);
        rmSync(e.ziel, { recursive: true, force: true });
    });

    it('Aufraeumen: verwiesenes bleibt, altes unverwiesenes geht, neues unverwiesenes bleibt', async () => {
        const e = await fahre({ SUPABASE_SERVICE_ROLE_KEY: SCHLUESSEL, AVATARE_AUFRAEUMEN: 'ja' });
        assert.equal(e.code, 0, e.aus);
        assert.deepEqual(e.daten.geloescht, ['u1/verwaist-alt.png']);
        // die Sicherung enthaelt trotzdem auch das geloeschte Bild (gesichert wird VOR dem Loeschen)
        assert.ok(existsSync(join(e.ziel, 'avatare', 'u1', 'verwaist-alt.png')));
        rmSync(e.ziel, { recursive: true, force: true });
    });
});

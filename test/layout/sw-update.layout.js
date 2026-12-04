#!/usr/bin/env node
'use strict';
// ===================================================================
// UPDATE-TEST FUER DEN SERVICE WORKER
// ===================================================================
// Warum es den gibt: am 13.11.2026 zeigte das Handy nach einem Update einen
// weissen Bildschirm. Der Service Worker lieferte zur NEUEN Startseite die
// ALTEN Programmdateien aus dem Cache (er ignorierte den Suchteil "?v=...").
// Dieser Test spielt genau diesen Ablauf nach:
//
//   1. Fassung v1 ausliefern, Seite laden, warten bis der Worker die Seite steuert.
//   2. Der Server liefert ab jetzt Fassung v2 (neue "?v=", neuer Cache-Name,
//      geaenderte CSS-Regel, anderer JS-Marker).
//   3. EINMAL neu laden -> die Seite muss v2-CSS UND v2-JS zeigen.
//   4. Netz aus, neu laden -> die Seite startet weiter, und zwar mit v2.
//
// Aufruf:   node test/layout/sw-update.layout.js
// Umgebung: HT_SW_PUBLIC  anderer public-Ordner als Quelle (nur zum Gegenprobe-Test
//                         mit einem absichtlich kaputten sw.js)
// Ende:     Exit-Code 0 = alles gut, 1 = Pruefung durchgefallen.
// Kein Login und kein Backend noetig: der Anmeldebildschirm reicht.
// ===================================================================

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const QUELLE = process.env.HT_SW_PUBLIC || path.join(__dirname, '..', '..', 'public');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ht-sw-'));
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

function alleDateien(dir) {
    let liste = [];
    fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) liste = liste.concat(alleDateien(p));
        else liste.push(p);
    });
    return liste;
}

// Aus public/ zwei Fassungen bauen. v2 unterscheidet sich in allem, was ein
// echtes Release aendert: Versionsstempel (?v= und CACHE) sowie Inhalt.
function baueFassungen() {
    const v1 = path.join(TMP, 'v1');
    const v2 = path.join(TMP, 'v2');
    fs.cpSync(QUELLE, v1, { recursive: true });
    fs.cpSync(QUELLE, v2, { recursive: true });

    // Alten Versionsstempel aus index.html lesen (z. B. 20261204c).
    const index = fs.readFileSync(path.join(v1, 'index.html'), 'utf8');
    const m = index.match(/style\.css\?v=([A-Za-z0-9._-]+)/);
    if (!m) throw new Error('Kein "style.css?v=..." in index.html gefunden.');
    const alt = m[1];
    const neu = alt + '-zwei';

    // Marker, an denen der Test erkennt, welche Fassung wirklich lief.
    [['v1', v1], ['v2', v2]].forEach(function (p) {
        fs.appendFileSync(path.join(p[1], 'style.css'), '\n:root { --ht-sw-test: "' + p[0] + '"; }\n');
        fs.appendFileSync(path.join(p[1], 'js', 'config.js'), '\nwindow.HT_SW_MARKER = "' + p[0] + '";\n');
    });

    // v2: Stempel in index.html (?v=) und sw.js (CACHE) hochzaehlen.
    ['index.html', 'sw.js'].forEach(function (n) {
        const f = path.join(v2, n);
        const t = fs.readFileSync(f, 'utf8');
        if (t.indexOf(alt) === -1) throw new Error('Stempel ' + alt + ' fehlt in ' + n);
        fs.writeFileSync(f, t.split(alt).join(neu));
    });

    // Dateizeiten: v2 eine Stunde juenger. Der Server antwortet auf
    // "If-Modified-Since" sonst mit 304 und der Browser behielte die alte Datei -
    // das waere ein Fehler des Tests, nicht der App.
    const basis = Date.now() - 2 * 3600 * 1000;
    alleDateien(v1).forEach(function (f) { fs.utimesSync(f, new Date(basis), new Date(basis)); });
    alleDateien(v2).forEach(function (f) { fs.utimesSync(f, new Date(basis + 3600 * 1000), new Date(basis + 3600 * 1000)); });
    return { v1: v1, v2: v2, alt: alt, neu: neu };
}

const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
    '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

// Kleiner Server wie GitHub Pages: Last-Modified, 304 bei If-Modified-Since,
// Browser muss nachfragen (no-cache). Das Wurzelverzeichnis laesst sich umschalten.
function starteServer(zustand) {
    return new Promise(function (fertig) {
        const srv = http.createServer(function (req, rsp) {
            let p = decodeURIComponent(req.url.split('?')[0]);
            if (p === '/') p = '/index.html';
            const datei = path.join(zustand.wurzel, path.normalize(p));
            if (datei.indexOf(zustand.wurzel) !== 0) { rsp.writeHead(403); rsp.end(); return; }
            fs.stat(datei, function (err, st) {
                if (err || !st.isFile()) { rsp.writeHead(404); rsp.end('nicht gefunden'); return; }
                const gesendet = req.headers['if-modified-since'];
                const kopf = {
                    'Last-Modified': st.mtime.toUTCString(),
                    'Cache-Control': 'no-cache',
                    'Content-Type': MIME[path.extname(datei)] || 'application/octet-stream'
                };
                if (gesendet && Math.floor(st.mtimeMs / 1000) <= Math.floor(new Date(gesendet).getTime() / 1000)) {
                    rsp.writeHead(304, kopf); rsp.end(); return;
                }
                fs.readFile(datei, function (e2, buf) {
                    if (e2) { rsp.writeHead(500); rsp.end(); return; }
                    rsp.writeHead(200, kopf); rsp.end(buf);
                });
            });
        });
        srv.listen(0, '127.0.0.1', function () { fertig(srv); });
    });
}

let fehler = 0;
function pruefe(ok, text, detail) {
    console.log((ok ? 'OK    ' : 'FEHLER ') + text + (ok || !detail ? '' : '  -> ' + detail));
    if (!ok) fehler++;
}

async function lies(page) {
    return page.evaluate(function () {
        return {
            css: getComputedStyle(document.documentElement).getPropertyValue('--ht-sw-test').trim().replace(/"/g, ''),
            js: window.HT_SW_MARKER || null,
            stempel: (document.querySelector('link[rel=stylesheet][href*="style.css"]') || {}).getAttribute
                ? document.querySelector('link[rel=stylesheet][href*="style.css"]').getAttribute('href') : null
        };
    });
}

(async function () {
    const f = baueFassungen();
    const zustand = { wurzel: f.v1 };
    const srv = await starteServer(zustand);
    const basis = 'http://127.0.0.1:' + srv.address().port + '/?backend=supabase';
    const browser = await chromium.launch();
    let exitCode = 1;
    try {
        const context = await browser.newContext();
        const page = await context.newPage();
        const konsole = [];
        page.on('pageerror', function (e) { konsole.push('pageerror: ' + e.message); });

        // --- 1. v1 laden, bis ein Worker die Seite steuert ---
        await page.goto(basis, { waitUntil: 'load' });
        let gesteuert = false;
        for (let i = 0; i < 15 && !gesteuert; i++) {
            gesteuert = await page.evaluate(async function () {
                await navigator.serviceWorker.ready;
                return !!navigator.serviceWorker.controller;
            });
            if (!gesteuert) { await sleep(400); await page.reload({ waitUntil: 'load' }); }
        }
        pruefe(gesteuert, 'Ein Service Worker steuert die Seite (Fassung v1)');
        const v1 = await lies(page);
        pruefe(v1.css === 'v1' && v1.js === 'v1', 'Fassung v1 zeigt v1-CSS und v1-JS', JSON.stringify(v1));
        // Die Dateien von v1 muessen im Cache liegen, sonst prueft der Test nichts.
        const cacheV1 = await page.evaluate(async function () { return caches.keys(); });
        pruefe(cacheV1.length === 1, 'Genau ein Cache vor dem Update', JSON.stringify(cacheV1));

        // --- 2. Server liefert ab jetzt v2 ---
        zustand.wurzel = f.v2;

        // --- 3. EINMAL neu laden ---
        await page.reload({ waitUntil: 'load' });
        const v2 = await lies(page);
        pruefe(v2.css === 'v2', 'Nach EINEM Neuladen: v2-CSS (nicht das alte aus dem Cache)', JSON.stringify(v2));
        pruefe(v2.js === 'v2', 'Nach EINEM Neuladen: v2-JS (nicht das alte aus dem Cache)', JSON.stringify(v2));
        pruefe((v2.stempel || '').indexOf(f.neu) !== -1, 'Die Seite ist die neue Startseite (?v=' + f.neu + ')', String(v2.stempel));

        // --- 4. Warten, bis der neue Worker aktiv ist und der alte Cache weg ist ---
        const neuerCache = 'handball-tracker-v' + f.neu;
        let umgestellt = false;
        for (let i = 0; i < 50 && !umgestellt; i++) {
            const namen = await page.evaluate(async function () { return caches.keys(); });
            umgestellt = namen.indexOf(neuerCache) !== -1 && namen.length === 1;
            if (!umgestellt) await sleep(400);
        }
        pruefe(umgestellt, 'Neuer Worker aktiv: nur noch der Cache "' + neuerCache + '"',
            JSON.stringify(await page.evaluate(async function () { return caches.keys(); })));

        // --- 5. Offline neu laden: startet weiter, mit v2 ---
        await context.setOffline(true);
        try {
            await page.reload({ waitUntil: 'load' });
            const off = await lies(page);
            pruefe(off.css === 'v2' && off.js === 'v2', 'Offline neu geladen: App startet mit v2', JSON.stringify(off));
        } catch (e) {
            pruefe(false, 'Offline neu laden', e.message);
        }
        await context.setOffline(false);

        if (konsole.length) console.log('Hinweis, Seitenfehler: ' + konsole.join(' | '));
        exitCode = fehler ? 1 : 0;
    } catch (e) {
        console.log('FEHLER Test abgebrochen: ' + (e && e.stack || e));
    } finally {
        await browser.close();
        srv.close();
        fs.rmSync(TMP, { recursive: true, force: true });
    }
    console.log(exitCode === 0 ? '\nService-Worker-Update: alles gut.' : '\nService-Worker-Update: FEHLER.');
    process.exit(exitCode);
})();

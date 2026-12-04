#!/usr/bin/env node
'use strict';
// ===================================================================
// LAYOUT-TEST DER SPIELANSICHT (FELD)
// ===================================================================
// Warum es den gibt: das Layout fuers Handy musste bisher immer wieder
// nachgearbeitet werden, weil niemand es auf zehn Bildschirmgroessen
// durchgeklickt hat. Dieser Test macht das automatisch: er oeffnet das
// Spielfeld in zehn Groessen (Handy hoch und quer, Tablet), spielt echte
// Aktionen per Touch durch und misst, ob etwas ueber den Rand ragt, zu
// klein zum Treffen ist, sich ueberlappt oder abgeschnitten wird.
//
// Aufruf:   node test/layout/feld.layout.js
// Umgebung: HT_TEST_USER_B / HT_TEST_PASS_B (Testkonto; NIE ins Repo schreiben)
//           HT_LAYOUT_OUT   Ordner fuer die Screenshots (sonst ein Temp-Ordner)
//           HT_ONLY         nur diese Groessen, z.B. "320x568,844x390"
//           HT_SZENARIO     nur diese Durchlaeufe (Komma): ablauf, rueckmeldung, sperre, strafen, torwart, offline, ticker
//                           (ohne Groessen-Laeufe; zum schnellen Pruefen waehrend der Arbeit)
// Ende:     Exit-Code 1, sobald irgendeine Pruefung durchfaellt.
//
// Pruefungen (Spalten der Tabelle):
//   1 kein waagrechtes Scrollen        6 Feld ganz sichtbar, nichts scrollt
//   2 alles bedienbare im Bild         7 Schriftgroessen (Namen, Stand)
//   3 Touch-Ziele mind. 44 px          8 keine Fehler in der Konsole
//   4 nichts ueberlappt                9 echte Eingabe per Tippen
//   5 kein abgeschnittener Text       10 Overlays: Schliessen erreichbar
// Die Zustaende, in denen 1-8 gemessen werden: a Feld ruhig, b Spieler
// gewaehlt, c Unterauswahl offen, d nach 3:2, e Menue offen, f Verlauf offen
// (dazu das "Assist"-Sheet, wenn es kommt), g Kader, h Archiv (Karten, Blaetter).
// Dazu kommen die Spielphasen und die Auszeit (vor, Planzeit erreicht, Auszeit-
// Wahl, Auszeit laeuft, Verlauf mit Auszeit, Pause, Abpfiff,
// Archiv-Frage) - jeweils mit denselben Pruefungen 1-8 - und auf 390x844 ein
// Durchlauf des ganzen Ablaufs (Anpfiff bis Archivieren, siehe ablaufTest).
// ===================================================================

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const PUBLIC = path.join(__dirname, '..', '..', 'public');
const USER = process.env.HT_TEST_USER_B;
const PASS = process.env.HT_TEST_PASS_B;
if (!USER || !PASS) {
    console.error('HT_TEST_USER_B / HT_TEST_PASS_B fehlen (siehe Kopf dieser Datei).');
    process.exit(2);
}

const OUT = process.env.HT_LAYOUT_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'ht-layout-'));
fs.mkdirSync(OUT, { recursive: true });

// Mobil (isMobile) fuer alle Handys, auch quer. Tablets: Touch ja, Mobil-Modus nein.
const VIEWPORTS = [
    { w: 320, h: 568, handy: true }, { w: 360, h: 640, handy: true }, { w: 375, h: 667, handy: true },
    { w: 390, h: 844, handy: true }, { w: 412, h: 915, handy: true }, { w: 430, h: 932, handy: true },
    { w: 667, h: 375, handy: true }, { w: 844, h: 390, handy: true },
    { w: 768, h: 1024, handy: false }, { w: 1024, h: 768, handy: false }
];

const CHECKS = [
    '', 'kein H-Scroll', 'im Bild', 'Touch 44', 'ueberlappt nicht', 'Text ganz',
    'Feld sichtbar', 'Schrift', 'Konsole', 'Eingabe', 'Overlays'
];

// Realistischer Kader: 14 eigene Spieler, zwei Torhueter mit langen Namen,
// Nummern bis 99. Sieben stehen auf dem Feld, sieben auf der Bank.
const KADER = [
    ['Maximilian Oberhuber', 1, 'TW'], ['Konstantin Bergmüller', 16, 'TW'],
    ['Lukas Meier', 7, 'LA'], ['Felix Brandstätter', 9, 'RL'], ['Jonas Weber', 10, 'M'],
    ['Sebastian Hoffmann-Lang', 11, 'RR'], ['Noah Schmid', 14, 'RA'], ['Emil Krämer', 99, 'K'],
    ['Paul Wagner', 2, 'N/A'], ['Ben Fischer', 3, 'N/A'], ['Leon Becker', 5, 'N/A'],
    ['Finn Schulz', 8, 'N/A'], ['Elias Richter', 13, 'N/A'], ['Anton Wolf', 23, 'N/A']
];
const TEAM_HEIM = 'HSG Langenau-Elchingen';
const TEAM_GAST = 'TSV Musterdorf-Nord';

const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

// ---------------------------------------------------------------
// Statischer Server fuer public/ (ohne Abhaengigkeit)
// ---------------------------------------------------------------
const MIME = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
    '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

function starteServer() {
    return new Promise(function (fertig) {
        const srv = http.createServer(function (req, rsp) {
            let p = decodeURIComponent(req.url.split('?')[0]);
            if (p === '/') p = '/index.html';
            const datei = path.join(PUBLIC, path.normalize(p));
            if (datei.indexOf(PUBLIC) !== 0) { rsp.writeHead(403); rsp.end(); return; }
            fs.readFile(datei, function (err, buf) {
                if (err) { rsp.writeHead(404); rsp.end('nicht gefunden'); return; }
                rsp.writeHead(200, {
                    'Content-Type': MIME[path.extname(datei)] || 'application/octet-stream',
                    'Cache-Control': 'no-store'
                });
                rsp.end(buf);
            });
        });
        srv.listen(0, '127.0.0.1', function () { fertig(srv); });
    });
}

// ---------------------------------------------------------------
// Messung im Browser. Laeuft IN der Seite, gibt nur Befunde zurueck.
// ---------------------------------------------------------------
function messen(opt) {
    // Soll-Groesse aus der Testkonfiguration, NICHT window.innerWidth: ragt etwas
    // seitlich heraus, zoomt der mobile Browser heraus und innerWidth waere dann
    // schon die zu grosse Seite - der Fehler bliebe unsichtbar.
    const vw = opt.vw;
    const vh = opt.vh;
    const SEL = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [onclick], .court-player-node';
    const befund = { h: [], lage: [], touch: [], touchHinweis: [], ueber: [], text: [], feld: [], schrift: [], namen: null };

    function beschr(el) {
        let t = (el.getAttribute('aria-label') || el.textContent || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 26);
        let k = '';
        if (el.className && typeof el.className === 'string') k = '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.');
        return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + k + (t ? ' "' + t + '"' : '');
    }

    function sichtbar(el) {
        for (let p = el; p && p.nodeType === 1; p = p.parentElement) {
            const cs = getComputedStyle(p);
            if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
        }
        const r = el.getBoundingClientRect();
        return r.width >= 1 && r.height >= 1;
    }

    // frei = zuoberst an seinem Mittelpunkt; sonst verdeckt (z.B. vom Sheet)
    function zustand(el, r) {
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        if (cx < 0 || cy < 0 || cx >= vw || cy >= vh) return 'ausserhalb';
        const top = document.elementFromPoint(cx, cy);
        if (top && (el.contains(top) || top.contains(el))) return 'frei';
        return 'verdeckt';
    }

    function ebene(el) {
        const e = el.closest('.court-action-sheet, .sheet-panel, .toast, .overlay-view');
        return e ? (e.id || e.className) : 'seite';
    }

    const scrollerGeprueft = new Set();

    function lage(el, r) {
        const probleme = [];
        let exX = false;
        let exY = false;
        for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
            const cs = getComputedStyle(p);
            const pr = p.getBoundingClientRect();
            const ax = cs.overflowX;
            const ay = cs.overflowY;
            const sx = (ax === 'auto' || ax === 'scroll') && p.scrollWidth > p.clientWidth + 1;
            const sy = (ay === 'auto' || ay === 'scroll') && p.scrollHeight > p.clientHeight + 1;
            if (sx || sy) scrollerGeprueft.add(p);
            // Ein innerer Scroller "verbraucht" die Achse: die Elemente duerfen dort
            // ueber seinen Rand ragen (sie sind per Wischen erreichbar), und die
            // aeusseren Huellen schneiden sie nicht mehr. Der Scroller selbst wird
            // unten auf "im Bild" geprueft.
            if (sx) exX = true;
            else if (!exX && ax !== 'visible' && (r.left < pr.left - 1 || r.right > pr.right + 1)) {
                probleme.push('ragt seitlich aus ' + beschr(p));
            }
            if (sy) exY = true;
            else if (!exY && ay !== 'visible' && (r.top < pr.top - 1 || r.bottom > pr.bottom + 1)) {
                probleme.push('ragt oben/unten aus ' + beschr(p));
            }
        }
        if (!exX && (r.left < -0.5 || r.right > vw + 0.5)) probleme.push('seitlich ausserhalb (x ' + Math.round(r.left) + '..' + Math.round(r.right) + ' von ' + vw + ')');
        if (!exY && (r.top < -0.5 || r.bottom > vh + 0.5)) probleme.push('oben/unten ausserhalb (y ' + Math.round(r.top) + '..' + Math.round(r.bottom) + ' von ' + vh + ')');
        return probleme;
    }

    // 1: kein waagrechtes Scrollen der Seite
    const de = document.documentElement;
    if (de.scrollWidth > vw) befund.h.push('documentElement.scrollWidth ' + de.scrollWidth + ' > ' + vw);
    if (document.body.scrollWidth > vw) befund.h.push('body.scrollWidth ' + document.body.scrollWidth + ' > ' + vw);

    // 2-4: bedienbare Elemente
    const alle = Array.prototype.slice.call(document.querySelectorAll(SEL)).filter(sichtbar);
    const frei = [];
    alle.forEach(function (el) {
        const r = el.getBoundingClientRect();
        const z = zustand(el, r);
        if (z === 'verdeckt') return;               // liegt unter einem Sheet: gerade nicht bedienbar
        const lp = lage(el, r);
        lp.forEach(function (t) { befund.lage.push(beschr(el) + ': ' + t); });
        if (z === 'ausserhalb' && lp.length === 0) return;   // in innerem Scroller, nicht im Bild
        if (z === 'ausserhalb') return;
        frei.push({ el: el, r: r });
        if (opt.touch) {
            const imFeld = !!el.closest('.court-active-area');
            const min = 44;
            if (r.width < min - 0.5 || r.height < min - 0.5) {
                if (imFeld && r.width >= 39.5 && r.height >= 39.5) {
                    befund.touchHinweis.push(beschr(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
                } else {
                    befund.touch.push(beschr(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
                }
            }
        }
    });
    scrollerGeprueft.forEach(function (p) {
        if (!sichtbar(p)) return;
        const r = p.getBoundingClientRect();
        if (r.left < -0.5 || r.right > vw + 0.5) befund.lage.push('Scroll-Container ' + beschr(p) + ' ragt seitlich aus dem Bild');
    });

    // 4: Ueberlappung. Verschiedene Ebenen (Sheet ueber Feld, Toast) gelten als gewollt.
    if (opt.ueber) {
        for (let i = 0; i < frei.length; i++) {
            for (let j = i + 1; j < frei.length; j++) {
                const a = frei[i];
                const b = frei[j];
                if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
                if (ebene(a.el) !== ebene(b.el)) continue;
                const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
                const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
                if (ox > 2 && oy > 2) befund.ueber.push(beschr(a.el) + '  <->  ' + beschr(b.el) + ' (' + Math.round(ox) + 'x' + Math.round(oy) + ')');
            }
        }
    }

    // 5: abgeschnittener Text
    if (opt.text) {
        const kandidaten = Array.prototype.slice.call(document.body.querySelectorAll('*'));
        kandidaten.forEach(function (el) {
            if (/^(SCRIPT|STYLE|OPTION|OPTGROUP|SVG|PATH|INPUT|SELECT|TEXTAREA|BR)$/i.test(el.tagName)) return;
            let eigenerText = false;
            for (let c = el.firstChild; c; c = c.nextSibling) {
                if (c.nodeType === 3 && c.nodeValue.trim()) { eigenerText = true; break; }
            }
            if (!eigenerText) return;
            if (!sichtbar(el)) return;
            const cs = getComputedStyle(el);
            if (cs.display === 'inline') return;
            const r = el.getBoundingClientRect();
            if (zustand(el, r) !== 'frei') return;
            const ax = cs.overflowX;
            const ay = cs.overflowY;
            const brSchmal = el.scrollWidth > el.clientWidth + 1;
            if (brSchmal && cs.textOverflow === 'ellipsis' && (ax === 'hidden' || ax === 'clip')) {
                const titel = (el.getAttribute('title') || el.getAttribute('aria-label') || '').trim();
                if (!titel) befund.text.push(beschr(el) + ': gekuerzt (…) ohne title');
            } else if (brSchmal && !(ax === 'auto' || ax === 'scroll')) {
                befund.text.push(beschr(el) + ': Text breiter als Feld (' + el.scrollWidth + ' > ' + el.clientWidth + ')');
            }
            if ((ay === 'hidden' || ay === 'clip') && el.scrollHeight > el.clientHeight + 1) {
                befund.text.push(beschr(el) + ': Text hoeher als Feld (' + el.scrollHeight + ' > ' + el.clientHeight + ')');
            }
        });
    }

    // Namen im Anzeiger: wie viele Zeichen sieht man?
    function sichtbareZeichen(el) {
        const cs = getComputedStyle(el);
        const text = el.textContent;
        if (el.scrollWidth <= el.clientWidth + 1) return text.length;
        const c = document.createElement('canvas').getContext('2d');
        c.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
        const ls = parseFloat(cs.letterSpacing) || 0;
        const platz = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
        const punkte = c.measureText('…').width;
        let w = 0;
        let n = 0;
        for (; n < text.length; n++) {
            const cw = c.measureText(text[n]).width + ls;
            if (w + cw + punkte > platz) break;
            w += cw;
        }
        return n;
    }
    const heim = document.getElementById('team-name');
    const gast = document.getElementById('guest-name');
    if (heim && gast && sichtbar(heim)) {
        befund.namen = { heim: sichtbareZeichen(heim), gast: sichtbareZeichen(gast) };
    }

    // 6: Feld
    if (opt.feld) {
        const f = document.querySelector('.court-active-area');
        if (!f || !sichtbar(f)) {
            befund.feld.push('Feld nicht sichtbar');
        } else {
            const r = f.getBoundingClientRect();
            if (r.left < -0.5 || r.right > vw + 0.5 || r.top < -0.5 || r.bottom > vh + 0.5) {
                befund.feld.push('Feld nicht ganz im Bild (' + Math.round(r.left) + ',' + Math.round(r.top) + ' bis ' + Math.round(r.right) + ',' + Math.round(r.bottom) + ' von ' + vw + 'x' + vh + ')');
            }
            if (opt.hochHandy && r.height < 0.55 * vh) {
                befund.feld.push('Feld nur ' + Math.round(100 * r.height / vh) + '% der Hoehe (' + Math.round(r.height) + ' von ' + vh + ')');
            }
            if (f.scrollHeight > f.clientHeight + 1 || f.scrollWidth > f.clientWidth + 1) befund.feld.push('Feld scrollt');
            befund.feldMass = Math.round(r.width) + 'x' + Math.round(r.height);
        }
        if (de.scrollHeight > vh + 1) befund.feld.push('Seite scrollt senkrecht (' + de.scrollHeight + ' > ' + vh + ')');
        const dv = document.getElementById('dynamic-view-container');
        if (dv && dv.scrollHeight > dv.clientHeight + 1) befund.feld.push('Spielbereich scrollt senkrecht');
    }

    // 7: Schrift
    if (opt.schrift) {
        Array.prototype.slice.call(document.querySelectorAll('.court-player-node .name')).filter(sichtbar).forEach(function (el) {
            const fs = parseFloat(getComputedStyle(el).fontSize);
            if (fs < 12) befund.schrift.push('Spielername ' + fs + 'px: ' + el.textContent);
        });
        ['score-home', 'score-guest'].forEach(function (id) {
            const el = document.getElementById(id);
            if (!el || !sichtbar(el)) { befund.schrift.push('#' + id + ' nicht sichtbar'); return; }
            const fs = parseFloat(getComputedStyle(el).fontSize);
            if (fs < 24) befund.schrift.push('#' + id + ' ' + fs + 'px');
        });
    }
    return befund;
}

// ---------------------------------------------------------------
// Ablauf
// ---------------------------------------------------------------
const ergebnis = [];   // { vp, fehler: {1:[],...}, notiz: [] }
let gesamtFehler = 0;

function neu(vp) {
    const e = { vp: vp.w + 'x' + vp.h, f: {}, notiz: [] };
    for (let i = 1; i <= 10; i++) e.f[i] = [];
    ergebnis.push(e);
    return e;
}

function melde(e, nr, zustand, text) {
    e.f[nr].push('[' + zustand + '] ' + text);
}

async function messe(page, e, vp, zustand, opt) {
    opt = Object.assign({ touch: true, ueber: true, text: true, feld: false, schrift: true, hochHandy: false, vw: vp.w, vh: vp.h }, opt || {});
    await page.evaluate(function () { document.querySelectorAll('.toast').forEach(function (t) { t.remove(); }); });
    await sleep(120);
    const b = await page.evaluate(messen, opt);
    b.h.forEach(function (t) { melde(e, 1, zustand, t); });
    b.lage.forEach(function (t) { melde(e, 2, zustand, t); });
    if (opt.touch) b.touch.forEach(function (t) { melde(e, 3, zustand, t); });
    b.touchHinweis.forEach(function (t) { e.notiz.push('[' + zustand + '] Touch-Ziel im Feld knapp (40-43 px): ' + t); });
    b.ueber.forEach(function (t) { melde(e, 4, zustand, t); });
    b.text.forEach(function (t) { melde(e, 5, zustand, t); });
    b.feld.forEach(function (t) { melde(e, 6, zustand, t); });
    b.schrift.forEach(function (t) { melde(e, 7, zustand, t); });
    if (b.namen && vp.w === 360 && vp.h === 640) {
        const min = Math.min(b.namen.heim, b.namen.gast);
        if (min < 10) melde(e, 5, zustand, 'Teamnamen zeigen nur ' + b.namen.heim + '/' + b.namen.gast + ' Zeichen (mind. 10 bei 360 px)');
    }
    if (b.namen && zustand === 'a') e.notiz.push('Teamnamen sichtbar: ' + b.namen.heim + '/' + b.namen.gast + ' Zeichen');
    if (b.feldMass && zustand === 'a') e.notiz.push('Feld ' + b.feldMass);
    return b;
}

async function foto(page, vp, zustand) {
    try {
        await page.screenshot({ path: path.join(OUT, 'feld-' + vp.w + 'x' + vp.h + '-' + zustand + '.png') });
    } catch (err) { /* ein fehlendes Foto soll den Lauf nicht kippen */ }
}

async function anmelden(page, base) {
    await page.goto(base + '/?backend=supabase');
    await page.waitForSelector('#auth-username', { state: 'visible', timeout: 20000 });
    await page.fill('#auth-username', USER);
    await page.fill('#auth-password', PASS);
    await page.press('#auth-password', 'Enter');
    await page.waitForFunction(function () {
        const b = document.body.classList;
        if (b.contains('ansicht-spiel')) return true;
        const inh = document.getElementById('start-inhalt');
        return b.contains('ansicht-start') && inh && !inh.hidden;
    }, null, { timeout: 30000 });
    await sleep(600);
}

// Kader sicherstellen, Aktionen leeren, ueber die Startseite ein frisches Spiel beginnen.
async function spielBereitstellen(page, vorStart) {
    await page.evaluate(async function (arg) {
        const kader = arg.kader;
        const eigene = window.Store.getSPIELER().filter(function (p) { return !window.Store.istGast(p); });
        const passt = eigene.length === kader.length && kader.every(function (k) {
            return eigene.some(function (p) { return p.name === k[0] && String(p.nummer) === String(k[1]) && p.position === k[2]; });
        });
        if (!passt) {
            eigene.forEach(function (p) { window.Store.removePlayerFromStore(p.id); });
            kader.forEach(function (k) { window.Store.addPlayerToStore(k[0], k[1], k[2]); });
        }
        // Reste eines frueheren Torwartwechsels (warTorwart, gewaehlter Torwart) weg
        window.Store.getSPIELER().forEach(function (p) { delete p.warTorwart; });
        await window.Sync.reset({
            spieler: window.Store.getSPIELER(), aktionen: [], spielId: 'g' + Date.now()
        });
        window.Sync.getState().aktiverTorwartId = null;
        window.Start.zeige();
    }, { kader: KADER });
    await page.waitForSelector('#start-formular', { state: 'visible', timeout: 10000 });
    await page.fill('#start-spielname', 'Layouttest');
    await page.fill('#start-team-heim', TEAM_HEIM);
    await page.fill('#start-team-gast', TEAM_GAST);
    if (vorStart) await vorStart();
    await page.tap('#start-los');
    await page.waitForSelector('.court-active-area', { state: 'visible', timeout: 10000 });
    await sleep(400);
}

async function zahlen(page) {
    return page.evaluate(function () {
        return {
            heim: document.getElementById('score-home').textContent.trim(),
            gast: document.getElementById('score-guest').textContent.trim(),
            anzahl: (document.getElementById('action-count') || {}).textContent
        };
    });
}

// Sheets, die nach dem Tippen auf eine Zone kommen koennen (nur die Assist-Abfrage)
async function hinweiseBeantworten(page, e, vp, einmal) {
    for (let runde = 0; runde < 4; runde++) {
        await sleep(350);
        const assist = await page.$('#assist-overlay:visible');
        if (assist) {
            if (!einmal.assist) { einmal.assist = true; await messe(page, e, vp, 'assist', { touch: false, feld: false, schrift: false, text: false }); }
            await page.tap('#assist-overlay >> text=Kein Assist');
            continue;
        }
        break;
    }
}

async function waehle(page, wer) {
    if (wer === 'gegner') {
        await page.locator('.court-opponent-btn').tap({ timeout: 8000 });
    } else {
        await page.locator('.court-player-node', { hasText: wer }).first().tap({ timeout: 8000 });
    }
    await page.waitForSelector('#court-action-sheet', { state: 'visible', timeout: 5000 });
    // Ein Mensch tippt nicht schneller als nach ~350 ms auf die naechste Taste;
    // die App ignoriert Klicks davor (Geisterklick nach dem Spielertipp).
    await sleep(450);
}

// Ein Tor ueber die Oberflaeche: Spieler -> Wurf mit Tor -> Zone (-> Hinweise)
async function tor(page, e, vp, wer, einmal, zwischen) {
    await waehle(page, wer);
    if (zwischen && zwischen.b) { await zwischen.b(); }
    await page.locator('#court-action-sheet .court-action-btn', { hasText: 'Wurf mit Tor' }).tap({ timeout: 8000 });
    await sleep(250);
    if (zwischen && zwischen.c) { await zwischen.c(); }
    await page.locator('#court-action-sheet .court-action-btn', { hasText: 'Außen' }).tap({ timeout: 8000 });
    await hinweiseBeantworten(page, e, vp, einmal);
    await sleep(250);
}

// ---------------------------------------------------------------
// Spielphasen und Auszeit
// ---------------------------------------------------------------
const tippe = async function (page, sel) { await page.tap(sel, { timeout: 8000 }); await sleep(350); };
const text = async function (page, sel) { return ((await page.textContent(sel)) || '').replace(/\s+/g, ' ').trim(); };
const zustandUhr = function (page) {
    return page.evaluate(function () {
        const t = window.Timer.getTimerState();
        return { phase: t.phase, half: t.currentHalf, laeuft: t.isTimerRunning, sek: t.spielzeitSekunden, hz: t.halbzeitSekunden };
    });
};
const balkenText = async function (page) {
    return page.evaluate(function () {
        const b = document.getElementById('spiel-balken');
        return b ? b.textContent.replace(/\s+/g, ' ').trim() : null;
    });
};

// Zeitstrafe (2 Minuten) ueber die Oberflaeche geben
async function strafe(page, wer) {
    await waehle(page, wer);
    await page.locator('#court-action-sheet .court-action-btn', { hasText: '2-Minuten' }).tap({ timeout: 8000 });
    await sleep(600);
}

const sperrZahl = function (page) { return page.locator('.court-drop-zone.is-blocked').count(); };

// Kader und Uhr nach den Strafen-Zustaenden zuruecksetzen
async function kaderWiederherstellen(page) {
    await page.evaluate(function (kader) {
        window.Store.getSPIELER().forEach(function (p) {
            const k = kader.find(function (x) { return x[0] === p.name; });
            if (k) p.position = k[2];
            p.suspendedUntilGameTime = null;
            p.sperrePlatz = null;
        });
        window.Sync.touch();
        window.UI.updateUI();
    }, KADER);
    await sleep(300);
}

// Die Phasen der Reihe nach. Die Uhr laeuft dabei in der 1. Halbzeit (vorher
// hat ein Tor sie angepfiffen). Gemessen wird in jedem neuen Zustand wie sonst.
async function phasenZustaende(page, e, vp, hochHandy) {
    const sollText = async function (zustand, sel, erwartet) {
        const t = await text(page, sel);
        if (t.indexOf(erwartet) === -1) melde(e, 9, zustand, sel + ' zeigt "' + t + '" statt "' + erwartet + '"');
    };
    try {
        const hz = (await zustandUhr(page)).hz;

        // Zeitstrafen: ein gesperrter Platz mit grauem Bankspieler, dann auch der Torwart
        await strafe(page, 'Lukas');
        if ((await sperrZahl(page)) !== 1) melde(e, 9, 'strafe', 'erwartet 1 gesperrten Platz, gefunden ' + await sperrZahl(page));
        if (!(await page.$('.court-bench-area .court-player-node.is-gesperrt'))) melde(e, 9, 'strafe', 'kein grauer Spieler auf der Bank');
        await messe(page, e, vp, 'strafe', { feld: true, hochHandy: hochHandy });
        await foto(page, vp, 'strafe');
        await strafe(page, 'Maximilian');
        if ((await sperrZahl(page)) !== 2) melde(e, 9, 'strafe-torwart', 'erwartet 2 gesperrte Plaetze, gefunden ' + await sperrZahl(page));
        if (!(await page.$('.court-drop-zone.pos-TW.is-fehlt'))) melde(e, 9, 'strafe-torwart', 'Torwart-Platz nicht als "fehlt" markiert');
        await messe(page, e, vp, 'strafe-torwart', { feld: true, hochHandy: hochHandy });
        await foto(page, vp, 'strafe-torwart');
        await kaderWiederherstellen(page);

        // Planzeit erreicht: Taste "Halbzeit" und schmaler Balken, die Uhr laeuft weiter
        await page.evaluate(function (s) { window.Timer.setGameTime(s); }, hz);
        await sleep(800);
        await sollText('planzeit', '#timer-btn', 'Halbzeit');
        const b1 = await balkenText(page);
        if (!b1 || b1.indexOf('30:00 erreicht') === -1) melde(e, 9, 'planzeit', 'Balken fehlt oder falsch: ' + b1);
        if (!(await zustandUhr(page)).laeuft) melde(e, 9, 'planzeit', 'Uhr hat von selbst angehalten');
        await messe(page, e, vp, 'planzeit', { feld: true, hochHandy: hochHandy });
        await foto(page, vp, 'planzeit');

        // Auszeit: Wahl-Sheet, dann der Zaehler im Balken
        await tippe(page, '#az-btn');
        await page.waitForSelector('#auszeit-wahl', { state: 'visible', timeout: 5000 });
        if ((await zustandUhr(page)).laeuft) melde(e, 9, 'az-wahl', 'Uhr laeuft nach dem Tipp auf Auszeit weiter');
        await messe(page, e, vp, 'az-wahl', { feld: false });
        await foto(page, vp, 'az-wahl');
        await tippe(page, '#auszeit-heim');
        await sleep(500);
        const b2 = await balkenText(page);
        if (!b2 || !/^Auszeit .* · [01]:\d\d$/.test(b2)) melde(e, 9, 'az-lauft', 'Auszeit-Balken fehlt oder falsch: ' + b2);
        await messe(page, e, vp, 'az-lauft', { feld: true, hochHandy: hochHandy });
        await foto(page, vp, 'az-lauft');

        // Verlauf zeigt die Auszeit mit Loeschknopf
        await overlayOeffnen(page, 'verlauf');
        await page.waitForSelector('#history-view', { state: 'visible', timeout: 5000 });
        await sleep(300);
        if (!(await page.$('#history-view .history-weg'))) melde(e, 9, 'verlauf-az', 'keine Auszeit im Verlauf');
        await messe(page, e, vp, 'verlauf-az', { schrift: false });
        await schliesseOverlay(page, e, 'verlauf', 'verlauf-az');

        // Weiter, dann Halbzeit -> Pause
        await tippe(page, '#timer-btn');
        if (await balkenText(page) === null || (await balkenText(page)).indexOf('Auszeit') !== -1) melde(e, 9, 'az-weiter', 'Auszeit-Balken nach "Weiter" noch da');
        await tippe(page, '#timer-btn');
        const pz = await zustandUhr(page);
        if (pz.phase !== 'pause') melde(e, 9, 'pause', 'Phase ' + pz.phase + ' statt pause');
        await messe(page, e, vp, 'pause', { feld: true, hochHandy: hochHandy });
        await foto(page, vp, 'pause');

        // Anpfiff 2. Halbzeit, Planzeit, Abpfiff -> Ende
        await tippe(page, '#timer-btn');
        await page.evaluate(function (s) { window.Timer.setGameTime(2 * s); }, hz);
        await sleep(800);
        await sollText('abpfiff-erreicht', '#timer-btn', 'Abpfiff');
        await messe(page, e, vp, 'abpfiff-erreicht', { feld: true, hochHandy: hochHandy });
        await tippe(page, '#timer-btn');
        const ez = await zustandUhr(page);
        if (ez.phase !== 'ende') melde(e, 9, 'ende', 'Phase ' + ez.phase + ' statt ende');
        await messe(page, e, vp, 'ende', { feld: true, hochHandy: hochHandy });
        await foto(page, vp, 'ende');

        // Tipp auf einen Spieler nach dem Abpfiff: kein Sheet, nur ein Hinweis
        await page.locator('.court-player-node', { hasText: 'Lukas' }).first().tap({ timeout: 8000 });
        await sleep(500);
        if (await page.$('#court-action-sheet')) melde(e, 9, 'ende', 'Aktions-Sheet nach dem Abpfiff');

        // Spiel archivieren fragt nach (Abbrechen laesst alles stehen)
        await tippe(page, '#timer-btn');
        await page.waitForSelector('#archiv-frage', { state: 'visible', timeout: 5000 });
        await messe(page, e, vp, 'archiv-frage', { feld: false });
        await page.tap('#archiv-frage .btn:not(.btn-primary)');
        await sleep(300);
        if ((await zustandUhr(page)).phase !== 'ende') melde(e, 9, 'archiv-frage', 'Abbrechen hat die Phase veraendert');
    } catch (err) {
        melde(e, 9, 'phasen', 'Ablauf abgebrochen: ' + String(err.message).split('\n').slice(0, 5).join(' | '));
    }
}

async function overlayOeffnen(page, name) {
    const hatMenue = await page.$('#menue-btn');
    if (hatMenue) {
        await page.tap('#menue-btn');
        await page.waitForSelector('#menue', { state: 'visible', timeout: 5000 });
        await sleep(250);
        await page.locator('[data-menue="' + name + '"]').tap({ timeout: 8000 });
    } else {
        await page.evaluate(function (n) {
            const f = {
                verlauf: function () { window.UI.openHistoryView(); },
                statistik: function () { window.Stats.showStats(); },
                bericht: function () { window.Report.showCurrentReport(); },
                kader: function () { window.UI.togglePlayerManagement(); },
                ticker: function () { window.TickerUI.oeffne(); },
                archiv: function () { window.openArchiveModal(); }
            };
            f[n]();
        }, name);
    }
}

const OVERLAY_ID = {
    verlauf: '#history-view', statistik: '#stats-view', bericht: '#report-view',
    kader: '#player-management-view', ticker: '#ticker-view', archiv: '#archive-view'
};

async function laufViewport(browser, base, vp) {
    const e = neu(vp);
    const ctx = await browser.newContext({
        viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 1,
        isMobile: vp.handy, hasTouch: true, serviceWorkers: 'block'
    });
    await ctx.addInitScript(function () {
        // Alter Wert aus der Zeit mit zwei Ansichten: darf nichts mehr bewirken
        try { localStorage.setItem('UI_MODE', 'court'); } catch (err) { /* egal */ }
    });
    const page = await ctx.newPage();
    const fehler = [];
    page.on('pageerror', function (err) { fehler.push('pageerror: ' + err.message); });
    page.on('console', function (m) {
        if (m.type() !== 'error') return;
        const u = (m.location() && m.location().url) || '';
        if (u.indexOf(base) === 0 || u === '') fehler.push('console.error: ' + m.text() + (u ? ' @' + u.replace(base, '') : ''));
    });
    page.on('dialog', function (d) { d.accept().catch(function () {}); });
    const hochHandy = vp.handy && vp.h > vp.w;
    const einmal = {};

    try {
        await anmelden(page, base);
        await spielBereitstellen(page, async function () {
            // Startseite mit dem Schalter "Vibration beim Erfassen" (2.3): mitmessen
            await messe(page, e, vp, 'start', { schrift: false });
            await foto(page, vp, 'start');
            if (!(await page.isVisible('#start-vibration + .schalter-spur'))) melde(e, 9, 'start', 'Schalter Vibration nicht sichtbar');
        });
        const nullStand = await zahlen(page);

        // (a) ruhiges Feld - zugleich der Zustand "vor dem Spiel"
        if ((await text(page, '#timer-btn')) !== 'Anpfiff') melde(e, 9, 'vor', 'Haupttaste vor dem Spiel: "' + await text(page, '#timer-btn') + '" statt "Anpfiff"');
        if ((await page.isVisible('#az-btn'))) melde(e, 9, 'vor', 'Auszeit-Taste schon vor dem Anpfiff sichtbar');
        await messe(page, e, vp, 'a', { feld: true, hochHandy: hochHandy });
        await foto(page, vp, 'a');
        await messe(page, e, vp, 'vor', { feld: true, hochHandy: hochHandy });
        await foto(page, vp, 'vor');

        // Anpfiff: ohne laufende Uhr laesst sich nichts eintragen (siehe sperrTest)
        await tippe(page, '#timer-btn');

        // 9 + (b) + (c): ein Tor per Touch, dann zuruecknehmen
        try {
            await tor(page, e, vp, 'Lukas', einmal, {
                b: async function () {
                    await messe(page, e, vp, 'b', {});
                },
                c: async function () {
                    await messe(page, e, vp, 'c', {});
                    await foto(page, vp, 'c');
                }
            });
            const z1 = await zahlen(page);
            if (z1.heim !== String(Number(nullStand.heim) + 1)) melde(e, 9, 'tor', 'Stand heim nach Tor ' + z1.heim + ' statt ' + (Number(nullStand.heim) + 1));
            if (Number(z1.anzahl) !== Number(nullStand.anzahl) + 1) melde(e, 9, 'tor', 'Aktionszahl nach Tor ' + z1.anzahl + ' statt ' + (Number(nullStand.anzahl) + 1));
            // Rueckgaengig ueber den Toast
            const rueck = page.locator('.toast-action', { hasText: 'Rückgängig' }).first();
            await rueck.waitFor({ state: 'visible', timeout: 4000 });
            const tb = await rueck.boundingBox();
            if (tb && (tb.width < 43.5 || tb.height < 43.5)) melde(e, 3, 'toast', 'Rueckgaengig-Knopf ' + Math.round(tb.width) + 'x' + Math.round(tb.height));
            const tt = await page.evaluate(function (g) {
                const t = document.querySelector('.toast');
                const r = t.getBoundingClientRect();
                return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: g.w, h: g.h };
            }, { w: vp.w, h: vp.h });
            if (tt.l < -0.5 || tt.r > tt.w + 0.5 || tt.t < -0.5 || tt.b > tt.h + 0.5) melde(e, 2, 'toast', 'Toast ragt aus dem Bild');
            await rueck.tap({ timeout: 5000 });
            await sleep(400);
            const z2 = await zahlen(page);
            if (z2.heim !== nullStand.heim || Number(z2.anzahl) !== Number(nullStand.anzahl)) {
                melde(e, 9, 'rueckgaengig', 'Stand nach Rueckgaengig ' + z2.heim + ':' + z2.gast + ' / ' + z2.anzahl + ' statt ' + nullStand.heim + ':' + nullStand.gast + ' / ' + nullStand.anzahl);
            }
        } catch (err) {
            melde(e, 9, 'tor', 'Ablauf abgebrochen: ' + String(err.message).split('\n').slice(0, 7).join(' | '));
            await page.evaluate(function () { if (window.UI && window.UI.verlasseSpiel) window.UI.verlasseSpiel(); });
        }

        // (d) 3 Tore fuer uns, 2 fuer den Gegner
        try {
            for (const wer of ['Felix', 'Noah', 'Emil', 'gegner', 'gegner']) {
                const vorher = await zahlen(page);
                await tor(page, e, vp, wer, einmal);
                const nachher = await zahlen(page);
                if (process.env.HT_DEBUG) console.log(wer, vorher.anzahl, '->', nachher.anzahl, await page.evaluate(function () { return Array.from(document.querySelectorAll('.toast')).map(function (t) { return t.textContent; }).join(' / '); }));
                if (Number(nachher.anzahl) !== Number(vorher.anzahl) + 1) melde(e, 9, 'd', 'Tor von ' + wer + ' nicht eingetragen (Aktionen ' + vorher.anzahl + ' -> ' + nachher.anzahl + ')');
            }
            const z3 = await zahlen(page);
            if (process.env.HT_DEBUG) console.log(JSON.stringify(await page.evaluate(function () { return window.Sync.getState().aktionen.map(function (a) { var p = window.Store.getSPIELER().find(function (x) { return x.id === a.spielerId; }); return [p && p.name, a.typ, a.spielzeit]; }); })));
            if (z3.heim !== '3' || z3.gast !== '2') melde(e, 9, 'd', 'Stand ' + z3.heim + ':' + z3.gast + ' statt 3:2');
        } catch (err) {
            melde(e, 9, 'd', 'Tore eintragen abgebrochen: ' + String(err.message).split('\n').slice(0, 7).join(' | '));
        }
        await messe(page, e, vp, 'd', {});

        // (d2) Torwartwechsel (2.4): Sheet des Bank-Torwarts mit "Ins Tor stellen",
        // und die Auswahl, die "Torwart fehlt" oeffnet. Der Stand bleibt unveraendert.
        try {
            const konst = await page.evaluate(function () {
                const p = window.Store.getSPIELER().find(function (x) { return x.name.indexOf('Konstantin') === 0; });
                window.UI.selectPlayer(p.id);
                return p.id;
            });
            await page.waitForSelector('#court-action-sheet', { state: 'visible', timeout: 5000 });
            await sleep(450);
            const knopf = page.locator('#court-action-sheet .cas-ins-tor');
            if ((await knopf.count()) !== 1 || (await knopf.innerText()).trim() !== 'Ins Tor stellen') melde(e, 9, 'd2-torwart', 'Knopf "Ins Tor stellen" fehlt im Sheet des Bank-Torwarts');
            await messe(page, e, vp, 'd2-torwart-sheet', {});
            await foto(page, vp, 'torwart-sheet');
            await page.evaluate(function (id) { window.UI.selectPlayer(id); }, konst);
            await sleep(300);
            // Feldspieler und der Torwart im Tor haben den Knopf nicht
            for (const wer of ['Lukas', 'Maximilian']) {
                await page.evaluate(function (n) {
                    const p = window.Store.getSPIELER().find(function (x) { return x.name.indexOf(n) === 0; });
                    window.UI.selectPlayer(p.id);
                }, wer);
                await page.waitForSelector('#court-action-sheet', { state: 'visible', timeout: 5000 });
                if ((await page.locator('#court-action-sheet .cas-ins-tor').count()) !== 0) melde(e, 9, 'd2-torwart', wer + ' hat "Ins Tor stellen"');
                await page.evaluate(function () { window.UI.verlasseSpiel(); });
                await sleep(250);
            }
            await page.evaluate(function () { window.UI.oeffneTorwartWahl(); });
            await page.waitForSelector('.sheet:not([hidden]) .cas-tw-wahl', { state: 'visible', timeout: 5000 });
            await sleep(300);
            await messe(page, e, vp, 'd2-torwart-wahl', { feld: false });
            await foto(page, vp, 'torwart-wahl');
            await page.locator('.sheet:not([hidden]) .sheet-zu').last().tap({ timeout: 5000 });
            await sleep(300);
        } catch (err) {
            melde(e, 9, 'd2-torwart', 'Torwartwechsel-Zustand: ' + String(err.message).split('\n')[0]);
            await page.evaluate(function () { document.querySelectorAll('.sheet:not([id])').forEach(function (x) { x.remove(); }); if (window.UI && window.UI.verlasseSpiel) window.UI.verlasseSpiel(); });
        }

        // (e) Kopfmenue
        try {
            const menueKnopf = await page.$('#menue-btn');
            if (menueKnopf) {
                await page.tap('#menue-btn');
                await page.waitForSelector('#menue', { state: 'visible', timeout: 5000 });
                await sleep(300);
                await messe(page, e, vp, 'e', {});
                await foto(page, vp, 'e');
                await page.tap('#menue-zu');
                await page.waitForSelector('#menue', { state: 'hidden', timeout: 5000 });
            } else {
                e.notiz.push('Kein Menue-Knopf (#menue-btn) - Zustand e entfaellt.');
                await foto(page, vp, 'e');
            }
        } catch (err) {
            melde(e, 9, 'e', 'Menue: ' + String(err.message).split('\n')[0]);
        }

        // (f) Verlauf auf und wieder zu
        try {
            await overlayOeffnen(page, 'verlauf');
            await page.waitForSelector('#history-view', { state: 'visible', timeout: 5000 });
            await sleep(300);
            await messe(page, e, vp, 'f', { schrift: false });
            await foto(page, vp, 'verlauf');
            // Baukasten: Kopfzeile mit Zurueck, Titel; Inhalt scrollt darunter
            const kopf = await page.evaluate(function () {
                const k = document.querySelector('#history-view .vollbild-kopf');
                const z = document.querySelector('#history-view .vollbild-zurueck');
                const t = document.querySelector('#history-view .vollbild-titel');
                const i = document.querySelector('#history-view .vollbild-inhalt');
                if (!k || !z || !t || !i) return { fehlt: true };
                const kr = k.getBoundingClientRect(), tr = t.getBoundingClientRect();
                return {
                    kopfOben: kr.top, kopfHoehe: kr.height, titel: t.textContent.trim(),
                    titelMitte: Math.abs((tr.left + tr.width / 2) - window.innerWidth / 2),
                    scrollt: getComputedStyle(i).overflowY === 'auto',
                    emoji: /\p{Extended_Pictographic}/u.test(document.getElementById('history-view').textContent)
                };
            });
            if (kopf.fehlt) melde(e, 9, 'f', 'Verlauf: Kopfzeile/Zurueck/Titel/Inhalt fehlen');
            else {
                if (kopf.kopfOben !== 0) melde(e, 2, 'f', 'Verlauf: Kopfzeile nicht ganz oben (' + kopf.kopfOben + ')');
                if (kopf.titel !== 'Verlauf') melde(e, 9, 'f', 'Verlauf: Titel "' + kopf.titel + '"');
                if (!kopf.scrollt) melde(e, 9, 'f', 'Verlauf: Inhalt scrollt nicht');
                if (kopf.emoji) melde(e, 9, 'f', 'Verlauf: Emoji im Text');
                if (kopf.titelMitte > 24) melde(e, 2, 'f', 'Verlauf: Titel nicht mittig (' + Math.round(kopf.titelMitte) + ' px daneben)');
            }

            // (f-nachtrag) Aktion nachtragen: Zeit, Spieler, Aktion, Unteraktion
            const nachtragVorher = await page.evaluate(function () { return window.Store.loadActions().length; });
            await page.locator('#history-view .vollbild-aktion button', { hasText: 'Nachtragen' }).tap({ timeout: 3000 });
            await page.waitForSelector('.sheet .sheet-panel #nachtrag-zeit', { state: 'visible', timeout: 3000 });
            await sleep(200);
            await messe(page, e, vp, 'f-nachtrag-zeit', { schrift: false });
            await foto(page, vp, 'nachtrag-zeit');
            // Falsche Eingabe: Hinweis, kein Weiterkommen
            await page.fill('#nachtrag-zeit', 'abc');
            await page.locator('.sheet-panel button', { hasText: /^Weiter$/ }).tap({ timeout: 3000 });
            await sleep(150);
            const hinw = await page.evaluate(function () { return (document.getElementById('nachtrag-meldung') || {}).textContent || ''; });
            if (hinw.indexOf('mm:ss') < 0) melde(e, 9, 'f-nachtrag', 'Keine Fehlermeldung bei falscher Zeit: "' + hinw + '"');
            await page.fill('#nachtrag-zeit', '03:07');
            await page.locator('.sheet-panel button', { hasText: /^Weiter$/ }).tap({ timeout: 3000 });
            await page.waitForSelector('.sheet-panel .kader-zeile', { state: 'visible', timeout: 3000 });
            await sleep(200);
            await messe(page, e, vp, 'f-nachtrag-spieler', { schrift: false });
            await foto(page, vp, 'nachtrag-spieler');
            await page.locator('.sheet-panel .kader-zeile').first().tap({ timeout: 3000 });
            await page.locator('.sheet-panel button', { hasText: /^Wurf mit Tor$/ }).waitFor({ state: 'visible', timeout: 3000 });
            await sleep(200);
            await messe(page, e, vp, 'f-nachtrag-aktion', { schrift: false });
            await foto(page, vp, 'nachtrag-aktion');
            await page.locator('.sheet-panel button', { hasText: /^Wurf mit Tor$/ }).tap({ timeout: 3000 });
            await page.locator('.sheet-panel button', { hasText: /^Kreis$/ }).waitFor({ state: 'visible', timeout: 3000 });
            await sleep(200);
            await messe(page, e, vp, 'f-nachtrag-unter', { schrift: false });
            await page.locator('.sheet-panel button', { hasText: /^Kreis$/ }).tap({ timeout: 3000 });
            await sleep(400);
            const nt = await page.evaluate(function () {
                const a = window.Store.loadActions();
                const n = a.find(function (x) { return x.nachgetragen; });
                const idx = n ? a.indexOf(n) : -1;
                const zeilen = Array.from(document.querySelectorAll('#history-view-liste .history-time')).map(function (x) { return x.textContent.trim(); });
                return {
                    anzahl: a.length, n: n || null, idx: idx,
                    sortiert: a.every(function (x, i) { return i === 0 || (a[i - 1].spielzeit || 0) <= (x.spielzeit || 0); }),
                    zeilen: zeilen, blattOffen: !!document.querySelector('.sheet .sheet-panel #nachtrag-zeit, .sheet .kader-zeile'),
                    heim: n ? !window.Store.istGast(window.Store.getSPIELER().find(function (p) { return p.id === n.spielerId; })) : null
                };
            });
            if (nt.anzahl !== nachtragVorher + 1 || !nt.n) melde(e, 9, 'f-nachtrag', 'Aktion nicht gespeichert (' + nt.anzahl + ' statt ' + (nachtragVorher + 1) + ')');
            else {
                if (nt.n.spielzeit !== 187) melde(e, 9, 'f-nachtrag', 'Spielzeit ' + nt.n.spielzeit + ' statt 187');
                if (nt.n.typ !== 'WurfTor_Kreis') melde(e, 9, 'f-nachtrag', 'Typ "' + nt.n.typ + '"');
                if (nt.n.halbzeit !== 1) melde(e, 9, 'f-nachtrag', 'Halbzeit ' + nt.n.halbzeit);
                if (nt.zeilen.indexOf('03:07') < 0) melde(e, 9, 'f-nachtrag', 'Nicht im Verlauf sichtbar');
            }
            if (!nt.sortiert) melde(e, 9, 'f-nachtrag', 'Aktionen nicht nach Spielzeit sortiert');
            if (nt.blattOffen) melde(e, 9, 'f-nachtrag', 'Blatt blieb nach dem Speichern offen');
            await messe(page, e, vp, 'f-nachtrag-fertig', { schrift: false });
            // Aufraeumen: nachgetragene Aktion wieder entfernen
            await page.evaluate(function () {
                const a = window.Store.loadActions().filter(function (x) { return !x.nachgetragen; });
                window.Store.saveActions(a);
                window.UI.renderHistory();
            });
            await schliesseOverlay(page, e, 'verlauf', 'f');

            // Baukasten: Bestaetigungsblatt (Abbrechen -> false, Knopf -> true)
            await page.evaluate(function () {
                window.__antwort = 'offen';
                window.UI.bestaetigen({ titel: 'Auszeit löschen?', text: 'Die Auszeit verschwindet aus dem Spiel.', okText: 'Löschen', gefahr: true })
                    .then(function (a) { window.__antwort = a; });
            });
            await page.waitForSelector('[role="alertdialog"]', { state: 'visible', timeout: 3000 });
            await sleep(200);
            await messe(page, e, vp, 'f-bestaetigen', { schrift: false });
            await foto(page, vp, 'bestaetigen');
            await page.locator('[role="alertdialog"] button', { hasText: 'Abbrechen' }).tap({ timeout: 3000 });
            await sleep(150);
            if ((await page.evaluate(function () { return window.__antwort; })) !== false) melde(e, 9, 'f-bestaetigen', 'Abbrechen liefert nicht false');
            await page.evaluate(function () {
                window.__antwort = 'offen';
                window.UI.bestaetigen({ titel: 'Sicher?' }).then(function (a) { window.__antwort = a; });
            });
            await page.locator('[role="alertdialog"] button', { hasText: 'OK' }).tap({ timeout: 3000 });
            await sleep(150);
            if ((await page.evaluate(function () { return window.__antwort; })) !== true) melde(e, 9, 'f-bestaetigen', 'OK liefert nicht true');
            if (await page.$('[role="alertdialog"]')) melde(e, 9, 'f-bestaetigen', 'Blatt schliesst nicht');
        } catch (err) {
            melde(e, 9, 'f', 'Verlauf: ' + String(err.message).split('\n')[0]);
        }

        // (f2) Statistik (Vollbild): Karten je Spieler, keine breite Tabelle, Zahlen stimmen
        let vorherAktionen = null;
        try {
            vorherAktionen = await page.evaluate(function () {
                const alt = window.Store.loadActions().slice();
                const sp = window.Store.getSPIELER().filter(function (p) { return !window.Store.istGast(p); });
                const feld = sp.filter(function (p) { return p.position !== 'TW'; });
                const tw = sp.find(function (p) { return p.position === 'TW'; });
                const mk = function (p, typ, zeit) {
                    return { id: 9000000 + Math.floor(Math.random() * 1e6), spielId: 'current_match', spielerId: p.id,
                        torwartId: tw ? tw.id : undefined, typ: typ, label: typ, category: 'X',
                        halbzeit: 1, spielzeit: zeit, timestamp: Date.now() };
                };
                const neu = alt.slice();
                neu.push(mk(feld[0], 'WurfTor', 60), mk(feld[0], 'WurfTor', 120), mk(feld[0], 'WurfOhneTor', 180),
                    mk(feld[1], 'Ballverlust_Fehlpass', 240));
                if (tw) neu.push(mk(tw, 'Parade', 300));
                window.Store.saveActions(neu);
                return alt;
            });
            const toreVorher = await page.evaluate(function (a) { return window.Stats.buildStats(window.Store.getSPIELER(), a).team.tore; }, vorherAktionen);
            await overlayOeffnen(page, 'statistik');
            await page.waitForSelector('#stats-view', { state: 'visible', timeout: 5000 });
            await sleep(400);
            await messe(page, e, vp, 'f2-statistik', { schrift: false });
            await foto(page, vp, 'statistik');
            const sk = await page.evaluate(function () {
                const v = document.getElementById('stats-view');
                const r = v.getBoundingClientRect();
                return {
                    titel: (v.querySelector('.vollbild-titel') || {}).textContent,
                    aktion: Array.from(v.querySelectorAll('.vollbild-aktion button')).map(function (b) { return b.textContent.trim(); }),
                    karten: v.querySelectorAll('.stats-karte').length,
                    tabellen: v.querySelectorAll('table').length,
                    emoji: /\p{Extended_Pictographic}/u.test(v.textContent),
                    inlineStil: Array.from(v.querySelectorAll('[style]')).filter(function (x) { return x.getAttribute('style') && x !== v; }).length,
                    scrollt: getComputedStyle(v.querySelector('.vollbild-inhalt')).overflowY === 'auto',
                    breiter: v.querySelector('.vollbild-inhalt').scrollWidth - v.querySelector('.vollbild-inhalt').clientWidth,
                    team: (v.querySelector('.stats-karte .stats-zahl dd') || {}).textContent,
                    text: v.textContent
                };
            });
            if (sk.titel !== 'Statistik') melde(e, 9, 'f2-statistik', 'Titel "' + sk.titel + '"');
            if (sk.aktion.length !== 1 || sk.aktion[0] !== 'CSV') melde(e, 9, 'f2-statistik', 'Aktion "' + sk.aktion.join(',') + '" statt genau "CSV"');
            if (sk.karten < 3) melde(e, 9, 'f2-statistik', 'Nur ' + sk.karten + ' Karten');
            // 7 (Idee): lesbare Namen statt technischer Typen in "Alle Aktionen im Detail"
            ['Wurf mit Tor', 'Wurf ohne Tor', 'Ballverlust (Fehlpass)', 'Parade'].forEach(function (n) {
                if (sk.text.indexOf(n) < 0) melde(e, 9, 'f2-statistik', 'Lesbarer Name "' + n + '" fehlt im Detail');
            });
            if (/WurfTor|WurfOhneTor|Ballverlust Fehlpass|_/.test(sk.text)) melde(e, 9, 'f2-statistik', 'Technischer Name in der Statistik: ' + (sk.text.match(/WurfTor|WurfOhneTor|Ballverlust Fehlpass|\S*_\S*/) || [''])[0]);
            const csv = await page.evaluate(function () { return window.Stats.buildCsv(window.Store.getSPIELER(), window.Store.loadActions()); });
            if (/WurfTor|WurfOhneTor|Ballverlust_|\p{Extended_Pictographic}/u.test(csv)) melde(e, 9, 'f2-statistik', 'Technischer Name oder Emoji in der CSV');
            if (csv.indexOf('Ballverlust,Fehlpass') < 0 && csv.indexOf('"Ballverlust","Fehlpass"') < 0) melde(e, 9, 'f2-statistik', 'CSV-Verlauf ohne "Ballverlust"/"Fehlpass"-Spalten');
            if (sk.tabellen) melde(e, 9, 'f2-statistik', sk.tabellen + ' Tabelle(n) in der Statistik');
            if (sk.emoji) melde(e, 9, 'f2-statistik', 'Emoji im Text');
            if (sk.inlineStil) melde(e, 9, 'f2-statistik', sk.inlineStil + ' Inline-Stile');
            if (!sk.scrollt) melde(e, 9, 'f2-statistik', 'Inhalt scrollt nicht');
            if (sk.breiter > 1) melde(e, 1, 'f2-statistik', 'Inhalt seitlich ' + sk.breiter + ' px zu breit');
            if (sk.team !== String(toreVorher + 2)) melde(e, 9, 'f2-statistik', 'Team-Tore "' + sk.team + '" statt ' + (toreVorher + 2));
            ['Feldspieler', 'Torhüter', 'Alle Aktionen im Detail'].forEach(function (t) {
                if (sk.text.indexOf(t) < 0) melde(e, 9, 'f2-statistik', 'Abschnitt "' + t + '" fehlt');
            });
            // Scrollen bis ganz unten: letzter Abschnitt erreichbar
            await page.evaluate(function () { const i = document.querySelector('#stats-view .vollbild-inhalt'); i.scrollTop = i.scrollHeight; });
            await sleep(150);
            await foto(page, vp, 'statistik-unten');
            await schliesseOverlay(page, e, 'statistik', 'f2-statistik');

            // (f3) Spielbericht (Vollbild): Kopfzeile mit Zurueck, Titel, genau eine Aktion
            // Mit einer Auszeit, damit der Abschnitt "Auszeiten" mitgemessen wird.
            await page.evaluate(function () {
                window.Store.addMarke({ id: 'auszeit-layouttest', art: 'auszeit', team: 'gast', halbzeit: 2, spielzeit: 1900, timestamp: Date.now() });
            });
            await overlayOeffnen(page, 'bericht');
            await page.waitForSelector('#report-view .rep-sheet', { state: 'visible', timeout: 5000 });
            await sleep(400);
            await messe(page, e, vp, 'f3-bericht', { schrift: false });
            await foto(page, vp, 'bericht');
            const bk = await page.evaluate(function () {
                const v = document.getElementById('report-view');
                const inh = v.querySelector('.vollbild-inhalt');
                const bogen = v.querySelector('.rep-sheet');
                const kopf = v.querySelector('.vollbild-kopf');
                return {
                    titel: (v.querySelector('.vollbild-titel') || {}).textContent,
                    aktion: Array.from(v.querySelectorAll('.vollbild-aktion button')).map(function (b) { return b.textContent.trim(); }),
                    alteLeiste: v.querySelectorAll('.report-toolbar').length,
                    scrollt: getComputedStyle(inh).overflowY === 'auto',
                    breiter: inh.scrollWidth - inh.clientWidth,
                    bogenBreit: bogen ? Math.round(bogen.getBoundingClientRect().width) : 0,
                    kopfOben: kopf ? Math.round(kopf.getBoundingClientRect().top) : -1,
                    text: v.textContent
                };
            });
            const breite = vp.w;
            if (bk.titel !== 'Spielbericht') melde(e, 9, 'f3-bericht', 'Titel "' + bk.titel + '"');
            if (bk.aktion.length !== 1 || !/Drucken/.test(bk.aktion[0])) melde(e, 9, 'f3-bericht', 'Aktion "' + bk.aktion.join(',') + '" statt genau "Drucken"');
            if (bk.alteLeiste) melde(e, 9, 'f3-bericht', 'Alte Werkzeugleiste noch da');
            if (!bk.scrollt) melde(e, 9, 'f3-bericht', 'Inhalt scrollt nicht');
            if (bk.breiter > 1) melde(e, 1, 'f3-bericht', 'Bericht seitlich ' + bk.breiter + ' px zu breit');
            if (bk.bogenBreit > breite) melde(e, 1, 'f3-bericht', 'Bogen ' + bk.bogenBreit + ' px breiter als der Bildschirm');
            if (bk.kopfOben !== 0) melde(e, 9, 'f3-bericht', 'Kopfzeile nicht oben (' + bk.kopfOben + ')');
            if (bk.text.indexOf('Handball Tracker') < 0) melde(e, 9, 'f3-bericht', 'Bericht ohne Fusszeile');
            if (bk.text.indexOf('Auszeiten') < 0 || bk.text.indexOf('2. Halbzeit') < 0) melde(e, 9, 'f3-bericht', 'Abschnitt Auszeiten fehlt');
            await page.evaluate(function () { const i = document.querySelector('#report-view .vollbild-inhalt'); i.scrollTop = i.scrollHeight; });
            await sleep(150);
            await foto(page, vp, 'bericht-unten');
            await schliesseOverlay(page, e, 'bericht', 'f3-bericht');
            await page.evaluate(function () { window.Store.removeMarke('auszeit-layouttest'); });
        } catch (err) {
            melde(e, 9, 'f2-statistik', 'Statistik: ' + String(err.message).split('\n')[0]);
            await page.evaluate(function () { if (window.UI && window.UI.Vollbild) window.UI.Vollbild.schliesse('stats-view'); });
        } finally {
            if (vorherAktionen) await page.evaluate(function (a) { window.Store.saveActions(a); }, vorherAktionen);
        }

        // (f4) Ticker-Einstellungen (Vollbild): oben nur an/aus, Gruppe, Ereignisse;
        // Texte und KI hinter "Erweitert". Der Ticker-Server gehoert zum Umzug
        // (4.x), darum antwortet hier eine Attrappe.
        try {
            await page.evaluate(function () {
                const echt = window.fetch;
                window.__tickerPut = null;
                window.__tickerEcht = echt;
                const konf = { aktiv: false, chatId: null, ereignisse: {}, vorlagen: {}, regeln: [], kiAnalyse: true, kiHinweis: '' };
                const antw = function (code, obj) { return new Response(JSON.stringify(obj), { status: code, headers: { 'Content-Type': 'application/json' } }); };
                window.fetch = function (res, cfg) {
                    const u = String(res && res.url ? res.url : res);
                    if (u.indexOf('/api/ticker/config') >= 0) {
                        if (cfg && cfg.method === 'PUT') {
                            window.__tickerPut = JSON.parse(cfg.body);
                            Object.assign(konf, window.__tickerPut);
                            return Promise.resolve(antw(200, { konfiguration: konf }));
                        }
                        const ev = ['tor', 'torGast', 'parade', 'siebenmeterRaus', 'zeitstrafe', 'gelb', 'rot', 'blau', 'rest10', 'rest5', 'rest1', 'ende', 'fehlwurf', 'ballverlust', 'ballgewinn'];
                        return Promise.resolve(antw(200, {
                            konfiguration: konf,
                            ereignisse: ev.map(function (k) { return { schluessel: k, label: k === 'tor' ? 'Tor' : (k === 'siebenmeterRaus' ? 'Siebenmeter herausgeholt' : 'Ereignis ' + k) }; }),
                            standardvorlagen: ev.reduce(function (o, k) { o[k] = '*{kurzname}* ' + k + ' {stand}'; return o; }, {}),
                            gatewayVorhanden: false, kiVorhanden: true
                        }));
                    }
                    if (u.indexOf('/api/ticker/preview') >= 0) return Promise.resolve(antw(200, { text: 'Vorschau 12:11' }));
                    if (u.indexOf('/api/ticker/') >= 0) return Promise.resolve(antw(503, { error: 'kein Gateway', chats: [] }));
                    return echt.apply(null, arguments);
                };
            });
            await overlayOeffnen(page, 'ticker');
            await page.waitForSelector('#ticker-inhalt #ticker-aktiv', { state: 'attached', timeout: 5000 });
            await sleep(400);
            await messe(page, e, vp, 'f4-ticker', { schrift: false });
            await foto(page, vp, 'ticker');
            const tk = await page.evaluate(function () {
                const v = document.getElementById('ticker-view');
                const inh = v.querySelector('.vollbild-inhalt');
                const sichtbar = function (el) { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && el.checkVisibility({ checkVisibilityCSS: true, opacityProperty: false }); };
                return {
                    titel: (v.querySelector('.vollbild-titel') || {}).textContent,
                    aktion: Array.from(v.querySelectorAll('.vollbild-aktion button')).map(function (b) { return b.textContent.trim(); }),
                    aktionAktiv: !v.querySelector('.vollbild-aktion button').disabled,
                    alteFuss: v.querySelectorAll('.ticker-fuss').length,
                    inlineStile: Array.from(v.querySelectorAll('#ticker-inhalt [style]')).filter(function (x) { return x.getAttribute('style').trim() !== ''; }).map(function (x) { return x.outerHTML.slice(0, 70); }).slice(0, 2).join(' | '),
                    emoji: /\p{Extended_Pictographic}/u.test(v.textContent),
                    schalterSichtbar: sichtbar(v.querySelector('#ticker-aktiv + .schalter-spur')),
                    ereignisBoxen: Array.from(v.querySelectorAll('input[data-ereignis]')).filter(function (b) { return b.checkVisibility(); }).length,
                    textareaSichtbar: Array.from(v.querySelectorAll('textarea')).filter(sichtbar).length,
                    kiSichtbar: !!v.querySelector('#ticker-ki') && sichtbar(v.querySelector('#ticker-ki')),
                    erweitert: !!v.querySelector('details.ticker-erweitert > summary'),
                    erweitertOffen: v.querySelector('details.ticker-erweitert').open,
                    gruppeSichtbar: sichtbar(v.querySelector('#ticker-chatid')),
                    breiter: inh.scrollWidth - inh.clientWidth,
                    kopfOben: Math.round(v.querySelector('.vollbild-kopf').getBoundingClientRect().top)
                };
            });
            if (tk.titel !== 'Ticker') melde(e, 9, 'f4-ticker', 'Titel "' + tk.titel + '"');
            if (tk.aktion.length !== 1 || !/Speichern/.test(tk.aktion[0])) melde(e, 9, 'f4-ticker', 'Aktion "' + tk.aktion.join(',') + '" statt genau "Speichern"');
            if (!tk.aktionAktiv) melde(e, 9, 'f4-ticker', 'Speichern gesperrt, obwohl geladen');
            if (tk.alteFuss) melde(e, 9, 'f4-ticker', 'Alte Fusszeile mit Knoepfen noch da');
            if (tk.inlineStile) melde(e, 9, 'f4-ticker', 'Inline-Stile: ' + tk.inlineStile);
            if (tk.emoji) melde(e, 9, 'f4-ticker', 'Emoji im Text');
            if (!tk.schalterSichtbar) melde(e, 9, 'f4-ticker', 'An/aus-Schalter nicht sichtbar');
            if (!tk.gruppeSichtbar) melde(e, 9, 'f4-ticker', 'Gruppenfeld nicht sichtbar');
            if (tk.ereignisBoxen < 12) melde(e, 9, 'f4-ticker', 'Nur ' + tk.ereignisBoxen + ' Ereignis-Schalter sichtbar');
            if (!tk.erweitert || tk.erweitertOffen) melde(e, 9, 'f4-ticker', 'Erweitert fehlt oder ist schon offen');
            if (tk.textareaSichtbar || tk.kiSichtbar) melde(e, 9, 'f4-ticker', 'Standardtexte/KI stehen nicht hinter Erweitert');
            if (tk.breiter > 1) melde(e, 1, 'f4-ticker', 'Ticker seitlich ' + tk.breiter + ' px zu breit');
            if (tk.kopfOben !== 0) melde(e, 9, 'f4-ticker', 'Kopfzeile nicht oben (' + tk.kopfOben + ')');

            // 6 (Idee): Zurueck mit ungespeicherten Aenderungen fragt im App-Blatt, nie im Browser
            let browserDialoge = 0;
            const dialogZaehler = function () { browserDialoge++; };
            page.on('dialog', dialogZaehler);
            const tickerOffen = function () { return page.evaluate(function () { return document.getElementById('ticker-view').style.display === 'flex'; }); };
            await page.tap('#ticker-view .vollbild-zurueck');
            await sleep(400);
            if (await tickerOffen()) melde(e, 9, 'f4-verwerfen', 'Zurueck ohne Aenderung schliesst nicht');
            if (await page.$('#bestaetigen-titel')) melde(e, 9, 'f4-verwerfen', 'Rueckfrage ohne Aenderung');
            await overlayOeffnen(page, 'ticker');
            await page.waitForSelector('#ticker-inhalt #ticker-aktiv', { state: 'attached', timeout: 5000 });
            await sleep(400);
            await page.tap('#ticker-view .schalter');
            await page.tap('#ticker-view .vollbild-zurueck');
            await page.waitForSelector('#bestaetigen-titel', { state: 'visible', timeout: 3000 });
            await sleep(300);
            if ((await text(page, '#bestaetigen-titel')) !== 'Änderungen verwerfen?') melde(e, 9, 'f4-verwerfen', 'Titel "' + await text(page, '#bestaetigen-titel') + '"');
            if (!(await tickerOffen())) melde(e, 9, 'f4-verwerfen', 'Ansicht schon zu, bevor die Antwort da ist');
            await messe(page, e, vp, 'f4-verwerfen', { schrift: false });
            await foto(page, vp, 'ticker-verwerfen');
            await page.locator('.sheet:has(#bestaetigen-titel) .btn', { hasText: 'Abbrechen' }).tap({ timeout: 5000 });
            await sleep(400);
            if (!(await tickerOffen())) melde(e, 9, 'f4-verwerfen', 'Abbrechen schliesst die Ansicht trotzdem');
            if (!(await page.isChecked('#ticker-aktiv'))) melde(e, 9, 'f4-verwerfen', 'Aenderung nach Abbrechen verloren');
            await page.tap('#ticker-view .vollbild-zurueck');
            await page.waitForSelector('#bestaetigen-titel', { state: 'visible', timeout: 3000 });
            await sleep(300);
            await page.locator('.sheet:has(#bestaetigen-titel) .btn-danger', { hasText: 'Verwerfen' }).tap({ timeout: 5000 });
            await sleep(400);
            if (await tickerOffen()) melde(e, 9, 'f4-verwerfen', 'Verwerfen schliesst nicht');
            await overlayOeffnen(page, 'ticker');
            await page.waitForSelector('#ticker-inhalt #ticker-aktiv', { state: 'attached', timeout: 5000 });
            await sleep(400);
            if (await page.isChecked('#ticker-aktiv')) melde(e, 9, 'f4-verwerfen', 'Verworfene Aenderung ist wieder da');
            page.off('dialog', dialogZaehler);
            if (browserDialoge) melde(e, 9, 'f4-verwerfen', browserDialoge + ' Browser-Dialog(e)');

            // Erweitert aufklappen: Texte, KI und Vorschau erscheinen
            await page.locator('#ticker-view .ticker-erweitert > summary').scrollIntoViewIfNeeded();
            await page.tap('#ticker-view .ticker-erweitert > summary');
            await sleep(700);
            await messe(page, e, vp, 'f4-ticker-erweitert', { schrift: false });
            const ex = await page.evaluate(function () {
                const v = document.getElementById('ticker-view');
                const t = v.querySelector('textarea');
                return { offen: v.querySelector('details').open, textarea: !!t && t.getBoundingClientRect().height > 0,
                         ki: !!v.querySelector('#ticker-ki'), vorschau: (v.querySelector('.ticker-vorschau') || {}).textContent,
                         schrift: t ? parseFloat(getComputedStyle(t).fontSize) : 0 };
            });
            if (!ex.offen || !ex.textarea || !ex.ki) melde(e, 9, 'f4-ticker', 'Erweitert zeigt Texte/KI nicht');
            if (ex.vorschau !== 'Vorschau 12:11') melde(e, 9, 'f4-ticker', 'Vorschau "' + ex.vorschau + '"');
            if (ex.schrift < 16) melde(e, 9, 'f4-ticker', 'Textfeld-Schrift ' + ex.schrift + ' px (iPhone zoomt unter 16)');
            await page.evaluate(function () { const i = document.querySelector('#ticker-view .vollbild-inhalt'); i.scrollTop = i.scrollHeight; });
            await sleep(150);
            await foto(page, vp, 'ticker-unten');

            // Schalten, Gruppe eintragen, Speichern: Server bekommt die Werte, Ansicht schliesst
            await page.evaluate(function () { document.querySelector('#ticker-view .vollbild-inhalt').scrollTop = 0; });
            await sleep(100);
            await page.tap('#ticker-view .schalter');
            await page.fill('#ticker-chatid', '491511111-22222@g.us');
            await page.tap('#ticker-speichern');
            await sleep(900);
            const sp = await page.evaluate(function () { return { put: window.__tickerPut, offen: document.getElementById('ticker-view').style.display }; });
            if (!sp.put || sp.put.aktiv !== true || sp.put.chatId !== '491511111-22222@g.us') melde(e, 9, 'f4-ticker', 'Speichern sendet falsch: ' + JSON.stringify(sp.put && { a: sp.put.aktiv, c: sp.put.chatId }));
            if (sp.offen !== 'none') melde(e, 9, 'f4-ticker', 'Ansicht schliesst nach Speichern nicht');
        } catch (err) {
            melde(e, 10, 'f4-ticker', 'Ticker: ' + String(err.message).split('\n')[0]);
            await page.evaluate(function () { if (window.UI && window.UI.Vollbild) window.UI.Vollbild.schliesse('ticker-view'); });
        } finally {
            await page.evaluate(function () { if (window.__tickerEcht) { window.fetch = window.__tickerEcht; window.__tickerEcht = null; } });
        }

        // 10: alle weiteren Overlays aus dem Menue
        for (const n of ['statistik', 'bericht', 'kader', 'ticker', 'archiv']) {
            try {
                await overlayOeffnen(page, n);
                await page.waitForSelector(OVERLAY_ID[n], { state: 'visible', timeout: 5000 });
                await sleep(600);
                const b = await page.evaluate(messen, { touch: false, ueber: false, text: false, feld: false, schrift: false, vw: vp.w, vh: vp.h });
                b.h.forEach(function (t) { melde(e, 1, n, t); });
                b.lage.forEach(function (t) { melde(e, 2, n, t); });
                await schliesseOverlay(page, e, n, n);
            } catch (err) {
                melde(e, 10, n, 'Overlay: ' + String(err.message).split('\n')[0]);
                await page.evaluate(function () {
                    document.querySelectorAll('.overlay-view').forEach(function (o) { o.style.display = 'none'; });
                    const a = document.getElementById('app-container'); if (a) a.style.display = '';
                });
            }
        }

        // (g) Kader (Vollbild): Spieler anlegen, bearbeiten, loeschen, Mannschaft speichern/loeschen
        // je Groesse ein eigener Name: die Laeufe teilen sich das Testkonto
        const teamName = 'Tagesbau-Probe ' + vp.w + 'x' + vp.h;
        try {
            await page.evaluate(async function (n) {
                const alt = await window.Store.getTeams();
                for (const t of alt) { if (t.name === n) await window.Store.deleteTeam(t.id); }
            }, teamName);
            await overlayOeffnen(page, 'kader');
            await page.waitForSelector('#player-management-view', { state: 'visible', timeout: 5000 });
            await sleep(700);
            await messe(page, e, vp, 'g-kader', { schrift: false });
            await foto(page, vp, 'kader');
            const kk = await page.evaluate(function () {
                const v = document.getElementById('player-management-view');
                const t = v.querySelector('.vollbild-titel');
                return {
                    titel: t && t.textContent.trim(),
                    aktion: v.querySelectorAll('.vollbild-aktion button').length,
                    emoji: /\p{Extended_Pictographic}/u.test(v.textContent),
                    inlineStil: Array.from(v.querySelectorAll('[style]')).filter(function (x) { return x.getAttribute('style'); }).map(function (x) { return x.tagName + '#' + x.id + '.' + x.className + '[' + x.getAttribute('style') + ']'; }).join(','),
                    scrollt: getComputedStyle(v.querySelector('.vollbild-inhalt')).overflowY === 'auto',
                    zeilen: v.querySelectorAll('.kader-zeile').length
                };
            });
            if (kk.titel !== 'Kader') melde(e, 9, 'g-kader', 'Titel "' + kk.titel + '" statt "Kader"');
            if (kk.aktion !== 1) melde(e, 9, 'g-kader', kk.aktion + ' Aktionen in der Kopfzeile statt 1');
            if (kk.emoji) melde(e, 9, 'g-kader', 'Emoji im Text');
            if (kk.inlineStil) melde(e, 9, 'g-kader', 'Inline-Stile an ' + kk.inlineStil);
            if (!kk.scrollt) melde(e, 9, 'g-kader', 'Inhalt scrollt nicht');
            if (kk.zeilen < 2) melde(e, 9, 'g-kader', 'Spielerzeilen fehlen (' + kk.zeilen + ')');
            const vorher = await page.evaluate(function () { return window.Store.getSPIELER().length; });

            // Neuer Spieler ueber das Blatt
            await page.locator('#player-management-view .vollbild-aktion button').tap({ timeout: 5000 });
            await page.waitForSelector('.sheet-panel #input-name', { state: 'visible', timeout: 3000 });
            await sleep(200);
            await messe(page, e, vp, 'g-spielerblatt', { schrift: false });
            await foto(page, vp, 'kader-blatt');
            await page.fill('#input-name', 'Testi Kader');
            await page.fill('#input-number', '77');
            await page.locator('.sheet-panel .kader-ok').tap({ timeout: 3000 });
            await sleep(500);
            const nach = await page.evaluate(function () { return window.Store.getSPIELER().map(function (p) { return p.name; }); });
            if (nach.length !== vorher + 1 || nach.indexOf('Testi Kader') < 0) melde(e, 9, 'g-kader', 'Neuer Spieler nicht angelegt');
            await page.locator('.sheet-panel button', { hasText: 'Fertig' }).tap({ timeout: 3000 });
            await sleep(200);

            // Bearbeiten: Zeile antippen, Namen aendern
            await page.locator('#player-management-view .kader-zeile', { hasText: 'Testi Kader' }).tap({ timeout: 3000 });
            await page.waitForSelector('.sheet-panel #input-name', { state: 'visible', timeout: 3000 });
            await sleep(200);
            await messe(page, e, vp, 'g-bearbeiten', { schrift: false });
            await page.fill('#input-name', 'Testi Zwei');
            await page.locator('.sheet-panel .kader-ok').tap({ timeout: 3000 });
            await sleep(500);
            if (!(await page.evaluate(function () { return window.Store.getSPIELER().some(function (p) { return p.name === 'Testi Zwei'; }); }))) {
                melde(e, 9, 'g-kader', 'Namensaenderung nicht gespeichert');
            }

            // Loeschen ueber das Bestaetigungsblatt
            await page.locator('#player-management-view .kader-zeile', { hasText: 'Testi Zwei' }).tap({ timeout: 3000 });
            await page.waitForSelector('.sheet-panel #input-name', { state: 'visible', timeout: 3000 });
            await page.locator('.sheet-panel .btn-danger', { hasText: 'Spieler löschen' }).tap({ timeout: 3000 });
            await page.waitForSelector('[role="alertdialog"]', { state: 'visible', timeout: 3000 });
            await messe(page, e, vp, 'g-loeschen', { schrift: false });
            await page.locator('[role="alertdialog"] button', { hasText: 'Löschen' }).tap({ timeout: 3000 });
            await sleep(500);
            const ende = await page.evaluate(function () { return window.Store.getSPIELER().length; });
            if (ende !== vorher) melde(e, 9, 'g-kader', 'Spieler nach Loeschen: ' + ende + ' statt ' + vorher);
            if (await page.isVisible('.sheet-panel #input-name')) melde(e, 9, 'g-kader', 'Blatt nach Loeschen noch offen');

            // Mannschaft speichern, laden (ersetzen/hinzufuegen), loeschen
            await page.locator('#player-management-view button', { hasText: 'Aktuellen Kader als Mannschaft speichern' }).tap({ timeout: 3000 });
            await page.waitForSelector('.sheet-panel #new-team-name', { state: 'visible', timeout: 3000 });
            await sleep(200);
            await messe(page, e, vp, 'g-teamspeichern', { schrift: false });
            await page.fill('#new-team-name', teamName);
            await page.locator('.sheet-panel .kader-ok').tap({ timeout: 3000 });
            await page.locator('#player-management-view .kader-zeile', { hasText: teamName }).waitFor({ state: 'visible', timeout: 8000 });
            await page.locator('#player-management-view .kader-zeile', { hasText: teamName }).tap({ timeout: 3000 });
            await sleep(250);
            await messe(page, e, vp, 'g-teamblatt', { schrift: false });
            await foto(page, vp, 'kader-team');
            await page.locator('.sheet-panel button', { hasText: 'In den Kader laden' }).tap({ timeout: 3000 });
            // Im laufenden Spiel (hier sind Tore erfasst) kommt statt der Wahl nur "Hinzufuegen?"
            await page.waitForSelector('[role="alertdialog"]', { state: 'visible', timeout: 3000 });
            await sleep(200);
            await messe(page, e, vp, 'g-teamladen', { schrift: false });
            await page.locator('[role="alertdialog"] button', { hasText: 'Hinzufügen' }).tap({ timeout: 3000 });
            await sleep(600);
            const geladen = await page.evaluate(function () { return window.Store.getSPIELER().length; });
            if (geladen < ende) melde(e, 9, 'g-kader', 'Mannschaft hinzufuegen: ' + geladen + ' Spieler, vorher ' + ende);
            // Aufraeumen: geladene Doppelte weg, Mannschaft loeschen
            await page.evaluate(async function (n) {
                const s = window.Store.getSPIELER();
                s.slice(n).forEach(function (p) { if (!window.Store.istGast(p)) window.Store.removePlayerFromStore(p.id); });
                window.UI.renderRosterList();
            }, ende);
            await page.locator('#player-management-view .kader-zeile', { hasText: teamName }).tap({ timeout: 3000 });
            await page.locator('.sheet-panel .btn-danger', { hasText: 'Mannschaft löschen' }).tap({ timeout: 3000 });
            await page.locator('[role="alertdialog"] button', { hasText: 'Löschen' }).tap({ timeout: 3000 });
            // Bei vielen gleichzeitigen Laeufen braucht das Loeschen etwas laenger
            try {
                await page.waitForSelector('#player-management-view .kader-zeile:has-text("' + teamName + '")', { state: 'detached', timeout: 10000 });
            } catch (err) { melde(e, 9, 'g-kader', 'Mannschaft nicht geloescht'); }
            await schliesseOverlay(page, e, 'kader', 'g-kader');
        } catch (err) {
            melde(e, 9, 'g-kader', 'Kader: ' + String(err.message).split('\n').slice(0, 4).join(' | '));
            await page.evaluate(function () {
                document.querySelectorAll('.sheet').forEach(function (o) { o.remove(); });
                if (window.UI && window.UI.Vollbild) window.UI.Vollbild.schliesse('player-management-view');
            });
        }

        // (h) Archiv (Vollbild): Karten, Blatt, Umbenennen, Loeschen - ohne prompt/confirm
        const archivName = 'Tagesbau-Archiv ' + vp.w + 'x' + vp.h;
        let archivDatei = null;
        try {
            archivDatei = await page.evaluate(async function () {
                const r = await fetch('/api/archive', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ spieler: [], aktionen: [], teamHeim: 'Heim Probe', teamGast: 'Gast Probe' })
                });
                return (await r.json()).filename;
            });
            let dialoge = 0;
            const zaehle = function () { dialoge++; };
            page.on('dialog', zaehle);
            await overlayOeffnen(page, 'archiv');
            await page.waitForSelector('#archive-view .archiv-karte', { state: 'visible', timeout: 8000 });
            await sleep(500);
            await messe(page, e, vp, 'h-archiv', { schrift: false });
            await foto(page, vp, 'archiv');
            const ak = await page.evaluate(function () {
                const v = document.getElementById('archive-view');
                return {
                    titel: (v.querySelector('.vollbild-titel') || {}).textContent,
                    karten: v.querySelectorAll('.archiv-karte').length,
                    knoepfeInKarte: v.querySelectorAll('.archiv-karte button').length,
                    emoji: /\p{Extended_Pictographic}/u.test(v.textContent),
                    inlineStil: Array.from(v.querySelectorAll('[style]')).filter(function (x) { return x.getAttribute('style'); }).length,
                    scrollt: getComputedStyle(v.querySelector('.vollbild-inhalt')).overflowY === 'auto'
                };
            });
            if (ak.titel !== 'Spiele-Archiv') melde(e, 9, 'h-archiv', 'Titel "' + ak.titel + '"');
            if (ak.karten < 1) melde(e, 9, 'h-archiv', 'Keine Karte');
            if (ak.knoepfeInKarte) melde(e, 9, 'h-archiv', 'Knoepfe in der Karte');
            if (ak.emoji) melde(e, 9, 'h-archiv', 'Emoji im Text');
            if (ak.inlineStil) melde(e, 9, 'h-archiv', ak.inlineStil + ' Inline-Stile');
            if (!ak.scrollt) melde(e, 9, 'h-archiv', 'Inhalt scrollt nicht');

            const karte = page.locator('#archive-view .archiv-karte', { hasText: 'Heim Probe' }).first();
            await karte.tap({ timeout: 3000 });
            await page.waitForSelector('.sheet:not([hidden]) .sheet-panel', { state: 'visible', timeout: 3000 });
            await sleep(200);
            await messe(page, e, vp, 'h-archivblatt', { schrift: false });
            await foto(page, vp, 'archiv-blatt');
            const aktionenNamen = await page.evaluate(function () {
                return Array.from(document.querySelectorAll('.sheet:not([hidden]) .sheet-panel button')).map(function (b) { return b.textContent.trim(); });
            });
            ['Bericht ansehen', 'CSV herunterladen', 'Umbenennen', 'Spiel löschen'].forEach(function (n) {
                if (aktionenNamen.indexOf(n) < 0) melde(e, 9, 'h-archivblatt', 'Knopf "' + n + '" fehlt');
            });

            // Umbenennen ueber das Namensblatt
            await page.locator('.sheet:not([hidden]) .sheet-panel button', { hasText: 'Umbenennen' }).tap({ timeout: 3000 });
            await page.waitForSelector('.sheet:not([hidden]) .sheet-panel #archiv-name', { state: 'visible', timeout: 3000 });
            await sleep(200);
            await messe(page, e, vp, 'h-umbenennen', { schrift: false });
            await page.fill('#archiv-name', archivName);
            await page.locator('.sheet-panel .kader-ok').tap({ timeout: 3000 });
            await page.locator('#archive-view .archiv-karte', { hasText: archivName }).waitFor({ state: 'visible', timeout: 8000 });

            // Bericht aus dem Archiv: Schliessen fuehrt zurueck in die Archivliste
            await page.locator('#archive-view .archiv-karte', { hasText: archivName }).tap({ timeout: 3000 });
            await page.locator('.sheet:not([hidden]) .sheet-panel button', { hasText: 'Bericht ansehen' }).tap({ timeout: 3000 });
            await page.waitForSelector('#report-view', { state: 'visible', timeout: 8000 });
            await page.locator('#report-view button', { hasText: 'Zurück' }).first().tap({ timeout: 3000 });
            await page.waitForSelector('#archive-view .archiv-karte', { state: 'visible', timeout: 5000 })
                .catch(function () { melde(e, 9, 'h-archiv', 'Nach dem Bericht kam nicht die Archivliste'); });
            if (await page.locator('#report-view').isVisible()) melde(e, 9, 'h-archiv', 'Bericht blieb offen');

            // Loeschen ueber das Bestaetigungsblatt: erst Abbrechen, dann Loeschen
            await page.locator('#archive-view .archiv-karte', { hasText: archivName }).tap({ timeout: 3000 });
            await page.locator('.sheet:not([hidden]) .sheet-panel button', { hasText: 'Spiel löschen' }).tap({ timeout: 3000 });
            await page.waitForSelector('[role="alertdialog"]', { state: 'visible', timeout: 3000 });
            await messe(page, e, vp, 'h-archivloeschen', { schrift: false });
            await page.locator('[role="alertdialog"] button', { hasText: 'Abbrechen' }).tap({ timeout: 3000 });
            await sleep(300);
            if (!(await page.locator('#archive-view .archiv-karte', { hasText: archivName }).count())) melde(e, 9, 'h-archiv', 'Abbrechen hat das Spiel geloescht');
            await page.locator('#archive-view .archiv-karte', { hasText: archivName }).tap({ timeout: 3000 });
            await page.locator('.sheet:not([hidden]) .sheet-panel button', { hasText: 'Spiel löschen' }).tap({ timeout: 3000 });
            await page.locator('[role="alertdialog"] button', { hasText: 'Löschen' }).tap({ timeout: 3000 });
            try {
                await page.waitForSelector('#archive-view .archiv-karte:has-text("' + archivName + '")', { state: 'detached', timeout: 10000 });
                archivDatei = null;
            } catch (err) { melde(e, 9, 'h-archiv', 'Spiel nach Loeschen noch in der Liste'); }
            page.off('dialog', zaehle);
            if (dialoge) melde(e, 9, 'h-archiv', dialoge + ' Browser-Dialog(e) (prompt/confirm/alert)');
            await schliesseOverlay(page, e, 'archiv', 'h-archiv');
        } catch (err) {
            melde(e, 9, 'h-archiv', 'Archiv: ' + String(err.message).split('\n').slice(0, 4).join(' | '));
            await page.evaluate(function () {
                document.querySelectorAll('.sheet:not([hidden])').forEach(function (o) { o.remove(); });
                if (window.UI && window.UI.Vollbild) window.UI.Vollbild.schliesse('archive-view');
            });
        } finally {
            if (archivDatei) {
                try { await page.evaluate(function (f) { return fetch('/api/archive/' + encodeURIComponent(f), { method: 'DELETE' }); }, archivDatei); } catch (err) { /* egal */ }
            }
        }

        // Phasen, Auszeit (Zustaende, die nur nach dem Anpfiff vorkommen)
        await phasenZustaende(page, e, vp, hochHandy);
    } catch (err) {
        melde(e, 9, 'lauf', 'Lauf abgebrochen: ' + String(err.stack || err.message).split('\n').slice(0, 3).join(' | '));
    } finally {
        fehler.forEach(function (t) { melde(e, 8, 'lauf', t); });
        // Testkonto ohne Aktionen hinterlassen
        try {
            await page.evaluate(async function () {
                await window.Sync.reset({ spieler: window.Store.getSPIELER(), aktionen: [], spielId: 'g' + Date.now() });
            });
        } catch (err) { e.notiz.push('Aufraeumen: ' + err.message); }
        await ctx.close();
    }
}

// Schliessen-Knopf im Overlay: sichtbar, im Bild, schliesst, Feld wieder da
async function schliesseOverlay(page, e, name, zustand) {
    const ov = OVERLAY_ID[name];
    const kn = page.locator(ov + ' button').filter({ hasText: /^\s*(Schließen|Zurück)\s*$/ });
    const n = await kn.count();
    let gewaehlt = null;
    for (let i = 0; i < n; i++) {
        const k = kn.nth(i);
        if (await k.isVisible()) {
            const bb = await k.boundingBox();
            const vpGroesse = page.viewportSize();
            if (bb && bb.x >= -0.5 && bb.y >= -0.5 && bb.x + bb.width <= vpGroesse.width + 0.5 && bb.y + bb.height <= vpGroesse.height + 0.5) {
                gewaehlt = k;
                break;
            }
        }
    }
    if (!gewaehlt) {
        melde(e, 10, zustand, 'Kein sichtbarer Schliessen/Zurueck-Knopf im Bild (' + n + ' gefunden)');
        await page.evaluate(function (sel) {
            const o = document.querySelector(sel);
            if (o) o.style.display = 'none';
            const a = document.getElementById('app-container'); if (a) a.style.display = '';
        }, ov);
        return;
    }
    await gewaehlt.tap({ timeout: 5000 });
    await sleep(350);
    const zu = await page.evaluate(function (sel) {
        const o = document.querySelector(sel);
        return !o || getComputedStyle(o).display === 'none';
    }, ov);
    if (!zu) melde(e, 10, zustand, 'Overlay schliesst nicht');
    const feld = await page.isVisible('.court-active-area');
    if (!feld) melde(e, 10, zustand, 'Nach dem Schliessen ist das Spielfeld nicht wieder da');
}

// ---------------------------------------------------------------
// Durchlauf des ganzen Ablaufs auf 390x844 (echte Bedienung, eigener Browser)
// ---------------------------------------------------------------
async function neuesTestSpiel(browser, base, vp) {
    const ctx = await browser.newContext({
        viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 1,
        isMobile: true, hasTouch: true, serviceWorkers: 'block'
    });
    const page = await ctx.newPage();
    const fehler = [];
    page.on('pageerror', function (err) { fehler.push('pageerror: ' + err.message); });
    page.on('console', function (m) {
        if (m.type() !== 'error') return;
        const u = (m.location() && m.location().url) || '';
        if (u.indexOf(base) === 0 || u === '') fehler.push('console.error: ' + m.text());
    });
    page.on('dialog', function (d) { d.dismiss().catch(function () {}); fehler.push('Browser-Dialog: ' + d.message()); });
    await anmelden(page, base);
    return { ctx: ctx, page: page, fehler: fehler };
}

// Neu laden: mit laufendem Spiel kommt die App direkt ins Feld; zur Startseite geht es dann ueber Start.zeige()
async function neuLaden(page) {
    await page.evaluate(function () { return window.Sync.flush(); });
    await page.reload();
    await page.waitForFunction(function () {
        const b = document.body.classList;
        const i = document.getElementById('start-inhalt');
        return (b.contains('ansicht-spiel') || (b.contains('ansicht-start') && i && !i.hidden)) && window.Timer && window.Sync;
    }, null, { timeout: 30000 });
    await sleep(700);
    await page.evaluate(function () { window.Start.zeige(); });
    await sleep(400);
}

const archivListe = function (page) {
    return page.evaluate(async function () {
        const r = await fetch('/api/archives');
        const l = await r.json();
        return (Array.isArray(l) ? l : []).map(function (x) { return x.filename; });
    });
};

// Test-Spiel archivieren (ohne Rueckfrage), Stand leeren, Kader wie erwartet, Test-Archive loeschen
async function testAufraeumen(page, e, archive0) {
    try {
        await page.evaluate(async function (kader) {
            window.Store.getSPIELER().forEach(function (p) {
                const k = kader.find(function (x) { return x[0] === p.name; });
                if (k) p.position = k[2];
                p.suspendedUntilGameTime = null;
                p.sperrePlatz = null;
                delete p.warTorwart;
            });
            if (window.Timer.getTimerState().phase !== 'vor' || window.Sync.getState().aktionen.length) {
                await window.Timer.endGame({ bestaetigt: true });
            }
            await window.Sync.reset({ spieler: window.Store.getSPIELER(), aktionen: [], spielId: 'g' + Date.now() });
        }, KADER);
        const alle = await archivListe(page);
        const weg = alle.filter(function (f) { return archive0.indexOf(f) === -1; });
        for (const f of weg) {
            await page.evaluate(function (name) { return fetch('/api/archive/' + encodeURIComponent(name), { method: 'DELETE' }); }, f);
        }
        if ((await archivListe(page)).length !== archive0.length) e.notiz.push('Aufraeumen: Test-Archive nicht vollstaendig geloescht');
    } catch (err) { e.notiz.push('Aufraeumen: ' + err.message); }
}

// Drop auf ein Element, wie ihn der Browser beim Ziehen schickt (mit Spieler-id)
const ziehe = function (page, spielerId, zielSelektor) {
    return page.evaluate(function (a) {
        const ziel = document.querySelector(a.sel);
        if (!ziel) throw new Error('Ziel fehlt: ' + a.sel);
        const dt = new DataTransfer();
        dt.setData('text/plain', a.id);
        ziel.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
        ziel.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    }, { id: spielerId, sel: zielSelektor });
};

// Zeitstrafen und gesperrte Plaetze auf 390x844, echte Bedienung
async function strafenTest(browser, base) {
    const vp = { w: 390, h: 844, handy: true };
    const e = neu({ w: 'Strafen 390', h: '844' });
    const t = await neuesTestSpiel(browser, base, vp);
    const page = t.page;
    const ok = function (bedingung, zustand, meldung) { if (!bedingung) melde(e, 9, zustand, meldung); };
    const archive0 = [];
    const info = function () {
        return page.evaluate(function () {
            const feld = window.Store.berechneFeld();
            const pos = {};
            window.Store.getSPIELER().forEach(function (p) { pos[p.name.split(' ')[0]] = p.position; });
            return {
                blockiert: Object.keys(feld.blockiert).sort(),
                belegt: Object.keys(feld.belegt).sort().map(function (k) { return k + ':' + feld.belegt[k].name.split(' ')[0]; }),
                pos: pos,
                aktionen: window.Sync.getState().aktionen.length
            };
        });
    };
    const idVon = function (vorname) {
        return page.evaluate(function (n) {
            const p = window.Store.getSPIELER().find(function (x) { return x.name.split(' ')[0] === n; });
            return p ? p.id : null;
        }, vorname);
    };
    try {
        archive0.push.apply(archive0, await archivListe(page));
        await spielBereitstellen(page);
        await tippe(page, '#timer-btn');            // Anpfiff: die Uhr laeuft

        // 1. Feldspieler (Lukas, LA) bekommt 2 Minuten
        await strafe(page, 'Lukas');
        let i = await info();
        ok(i.pos.Lukas === 'Bank', 'strafe', 'Lukas nicht auf der Bank: ' + i.pos.Lukas);
        ok(JSON.stringify(i.blockiert) === '["LA"]', 'strafe', 'gesperrt: ' + i.blockiert);
        ok(!i.belegt.some(function (b) { return b.indexOf('Lukas') !== -1; }), 'strafe', 'Lukas steht noch im Feld');
        const zone = await text(page, '.court-drop-zone.pos-LA');
        ok(/^2 Min\s*[01]:\d\d$/.test(zone), 'strafe', 'Text im gesperrten Platz: "' + zone + '"');
        ok(!!(await page.$('.court-active-area .court-player-node.pos-LA')) === false, 'strafe', 'Spielerknoten im gesperrten Platz');
        const bankKnoten = page.locator('.court-bench-area .court-player-node.is-gesperrt', { hasText: 'Lukas' });
        ok((await bankKnoten.count()) === 1, 'strafe', 'Lukas nicht grau auf der Bank');
        ok(/[01]:\d\d/.test(await bankKnoten.innerText()), 'strafe', 'Restzeit fehlt am Bankspieler');
        ok((await bankKnoten.getAttribute('draggable')) === 'false', 'strafe', 'Lukas ist ziehbar');
        await foto(page, vp, 'strafen-feld');

        // 2. Antippen: Hinweis statt Sheet
        await bankKnoten.tap();
        await sleep(500);
        ok(!(await page.$('#court-action-sheet')), 'tippen', 'Aktions-Sheet fuer gesperrten Spieler');
        const toastText = await page.evaluate(function () { const l = document.querySelectorAll('.toast'); return l.length ? l[l.length - 1].textContent : ''; });
        ok(/Lukas .*ist noch [01]:\d\d gesperrt/.test(toastText), 'tippen', 'Hinweis: "' + toastText + '"');

        // 3. Ziehen: gesperrter Spieler -> Platz, Bankspieler -> gesperrter Platz, beides abgelehnt
        const lukas = await idVon('Lukas');
        await ziehe(page, lukas, '.court-drop-zone.pos-RA');
        i = await info();
        ok(i.pos.Lukas === 'Bank' && i.belegt.indexOf('RA:Noah') !== -1, 'ziehen', 'gesperrter Spieler liess sich ziehen: ' + JSON.stringify(i.pos));
        await ziehe(page, await idVon('Paul'), '.court-drop-zone.pos-LA');
        i = await info();
        ok(i.pos.Paul === 'N/A' && JSON.stringify(i.blockiert) === '["LA"]', 'ziehen', 'Bankspieler auf gesperrten Platz: ' + JSON.stringify(i.pos));

        // 4. Tausch: Felix (RL) auf den gesperrten Platz -> RL wird gesperrt
        await ziehe(page, await idVon('Felix'), '.court-drop-zone.pos-LA');
        i = await info();
        ok(JSON.stringify(i.blockiert) === '["RL"]' && i.belegt.indexOf('LA:Felix') !== -1 && i.pos.Felix === 'LA', 'tausch', 'nach Tausch: ' + JSON.stringify(i));
        ok((await sperrZahl(page)) === 1, 'tausch', 'Zahl gesperrter Plaetze ' + await sperrZahl(page));

        // 5. Uhr 2 Minuten vor: Platz frei, Lukas waehlbar, bleibt auf der Bank
        const sek = await page.evaluate(function () { return window.Timer.getTimerState().spielzeitSekunden; });
        await page.evaluate(function (s) { window.Timer.setGameTime(s + 125); }, sek);
        await sleep(700);
        i = await info();
        ok(i.blockiert.length === 0 && (await sperrZahl(page)) === 0, 'ablauf', 'Platz noch gesperrt: ' + i.blockiert);
        ok(i.pos.Lukas === 'Bank', 'ablauf', 'Lukas wurde aufs Feld gestellt');
        const toast2 = await page.evaluate(function () { return Array.from(document.querySelectorAll('.toast')).map(function (x) { return x.textContent; }).join(' / '); });
        ok(toast2.indexOf('Lukas Meier darf wieder spielen') !== -1, 'ablauf', 'Hinweis "darf wieder spielen" fehlt: ' + toast2);
        await page.locator('.court-bench-area .court-player-node', { hasText: 'Lukas' }).tap();
        await page.waitForSelector('#court-action-sheet', { state: 'visible', timeout: 4000 });
        await page.evaluate(function (id) { window.UI.selectPlayer(id); }, lukas);
        await kaderWiederherstellen(page);

        // 6. Torwart: Tor leer und markiert, Sperre auf dem Kreislaeufer-Platz
        await strafe(page, 'Maximilian');
        i = await info();
        ok(i.pos.Maximilian === 'Bank', 'torwart', 'Torwart nicht auf der Bank: ' + i.pos.Maximilian);
        ok(JSON.stringify(i.blockiert) === '["KM"]', 'torwart', 'gesperrt: ' + i.blockiert);
        ok(!i.belegt.some(function (b) { return b.indexOf('TW:') === 0; }), 'torwart', 'Tor nicht leer: ' + i.belegt);
        ok(i.pos.Emil === 'Bank', 'torwart', 'Kreislaeufer nicht auf der Bank: ' + i.pos.Emil);
        ok(/Torwart fehlt/.test(await text(page, '.court-drop-zone.pos-TW')), 'torwart', 'Torwart-Platz nicht markiert');
        const gkListe = await page.evaluate(function () {
            window.UI.openGoalkeeperPicker();
            const t = document.getElementById('gk-picker-list').textContent;
            window.UI.closeGoalkeeperPicker();
            return t;
        });
        ok(gkListe.indexOf('Maximilian') === -1, 'torwart', 'gesperrter Torwart in der Torwart-Auswahl');
        await foto(page, vp, 'strafen-torwart');

        // 7. Rueckgaengig (Toast): Sperre weg, Torwart bleibt auf der Bank und ist wieder waehlbar
        await page.locator('.toast-action', { hasText: 'Rückgängig' }).first().tap({ timeout: 5000 });
        await sleep(500);
        i = await info();
        ok(i.blockiert.length === 0 && i.pos.Maximilian === 'Bank', 'rueckgaengig', 'nach Rueckgaengig: ' + JSON.stringify(i));
        ok(!(await page.evaluate(function () { return window.Store.istGesperrt(window.Store.getSPIELER().find(function (p) { return p.name.indexOf('Maximilian') === 0; })); })), 'rueckgaengig', 'Maximilian noch gesperrt');
        await kaderWiederherstellen(page);

        // 8. Zwei Strafen gleichzeitig, danach Neuladen mitten in der Sperre
        await strafe(page, 'Noah');
        await strafe(page, 'Jonas');
        i = await info();
        ok(JSON.stringify(i.blockiert) === '["RA","RM"]' && (await sperrZahl(page)) === 2, 'zwei', 'gesperrt: ' + i.blockiert);
        await neuLadenAmSpiel(page);
        i = await info();
        ok(JSON.stringify(i.blockiert) === '["RA","RM"]', 'reload', 'nach Neuladen gesperrt: ' + i.blockiert);
        const rest = await page.evaluate(function () {
            const t = window.Timer.getTimerState().spielzeitSekunden;
            return window.Store.getSPIELER().filter(function (p) { return p.sperrePlatz; }).map(function (p) { return window.Store.sperreRest(p, t); });
        });
        ok(rest.length === 2 && rest.every(function (r) { return r > 60 && r <= 120; }), 'reload', 'Restzeiten nach Neuladen: ' + rest);
        ok((await sperrZahl(page)) === 2 && /[01]:\d\d/.test(await text(page, '.court-drop-zone.is-blocked')), 'reload', 'Platz zeigt Restzeit nicht');
    } catch (err) {
        melde(e, 9, 'strafen', 'Ablauf abgebrochen: ' + String(err.stack || err.message).split('\n').slice(0, 4).join(' | '));
        try { await page.screenshot({ path: path.join(OUT, 'strafen-abbruch.png') }); } catch (err2) { /* egal */ }
    } finally {
        t.fehler.forEach(function (x) { melde(e, 8, 'strafen', x); });
        await testAufraeumen(page, e, archive0);
        await t.ctx.close();
    }
}

// Erfassen nur, wenn die Uhr es zulaesst (Timer.darfErfassen), auf 390x844, echte Bedienung
async function sperrTest(browser, base) {
    const vp = { w: 390, h: 844, handy: true };
    const e = neu({ w: 'Sperre 390', h: '844' });
    const t = await neuesTestSpiel(browser, base, vp);
    const page = t.page;
    const ok = function (bedingung, zustand, meldung) { if (!bedingung) melde(e, 9, zustand, meldung); };
    const archive0 = [];
    const anzahl = function () { return page.evaluate(function () { return window.Sync.getState().aktionen.length; }); };
    const sheetDa = async function () { return !!(await page.$('#court-action-sheet')); };
    const letzterToast = function () {
        return page.evaluate(function () { const l = document.querySelectorAll('.toast'); return l.length ? l[l.length - 1].textContent : ''; });
    };
    const tippeSpieler = async function (wer) {
        if (wer === 'gegner') await page.locator('.court-opponent-btn').tap({ timeout: 8000 });
        else await page.locator('.court-player-node', { hasText: wer }).first().tap({ timeout: 8000 });
        await sleep(600);
    };
    const knoepfe = function () {
        return page.$$eval('#court-action-sheet .court-action-btn', function (l) { return l.map(function (b) { return b.textContent.trim(); }); });
    };
    // Aktion nicht erlaubt: kein Sheet, gleiche Anzahl, Hinweis mit dem Grund
    const abgelehnt = async function (zustand, wer, grund) {
        const vorher = await anzahl();
        await tippeSpieler(wer);
        ok(!(await sheetDa()), zustand, 'Aktions-Sheet offen bei ' + wer);
        ok((await anzahl()) === vorher, zustand, 'Aktionszahl hat sich geaendert');
        const tt = await letzterToast();
        ok(tt.indexOf(grund) !== -1, zustand, 'Hinweis "' + tt + '" statt "' + grund + '"');
    };
    try {
        archive0.push.apply(archive0, await archivListe(page));
        await spielBereitstellen(page);

        // 1. Vor dem Anpfiff: Spieler und Gegner tippen oeffnet nichts
        const a0 = await anzahl();
        await abgelehnt('vor', 'Lukas', 'Vor dem Anpfiff – erst „Anpfiff“ tippen.');
        await abgelehnt('vor-gegner', 'gegner', 'Vor dem Anpfiff');
        ok((await anzahl()) === a0, 'vor', 'Aktionszahl nach Tippen vor dem Anpfiff');

        // 2. Nach dem Anpfiff: ein Tor wird eingetragen
        await tippe(page, '#timer-btn');
        await tor(page, e, vp, 'Lukas', {});
        ok((await anzahl()) === a0 + 1, 'laeuft', 'Tor nach Anpfiff nicht eingetragen: ' + await anzahl());
        const aTor = await anzahl();

        // 3. Unterbrechen: Sheet zeigt nur Strafen, 2-Minuten wird eingetragen
        await tippe(page, '#timer-btn');   // "Unterbrechen"
        ok((await zustandUhr(page)).laeuft === false, 'steht', 'Uhr laeuft trotz Unterbrechen');
        await tippeSpieler('Felix');
        ok(await sheetDa(), 'steht', 'Sheet bei stehender Uhr fehlt (Strafen muessen gehen)');
        const k = await knoepfe();
        ok(k.length === 2 && k.some(function (x) { return x.indexOf('2-Minuten') !== -1; }) && k.some(function (x) { return x.indexOf('Karte') !== -1; }),
            'steht', 'Tasten bei stehender Uhr: ' + JSON.stringify(k));
        ok(/Uhr steht – nur Strafen\. „Weiter“ tippen für alles andere\./.test(await text(page, '#court-action-sheet')), 'steht', 'Hinweiszeile fehlt');
        await foto(page, vp, 'sperre-nur-strafen');
        await page.locator('#court-action-sheet .court-action-btn', { hasText: '2-Minuten' }).tap({ timeout: 8000 });
        await sleep(600);
        ok((await anzahl()) === aTor + 1, 'steht', '2-Minuten nicht eingetragen');
        const hatStrafe = await page.evaluate(function () { return window.Sync.getState().aktionen.some(function (a) { return a.typ === 'Zeitstrafe'; }); });
        ok(hatStrafe, 'steht', 'Zeitstrafe fehlt im Stand');
        const aStrafe = await anzahl();

        // 4. Direkter Aufruf der Speicherfunktion mit einem Tor bei stehender Uhr: abgelehnt
        const direkt = await page.evaluate(function () {
            const p = window.Store.getSPIELER().find(function (x) { return x.name.indexOf('Noah') === 0; });
            const r = window.Store.erfasseAktion(p, 'WurfTor', 'Wurf mit Tor', 'Wurf', null);
            return { ok: r.ok, grund: r.grund || '' };
        });
        ok(direkt.ok === false && /Uhr steht/.test(direkt.grund), 'direkt', 'Store.erfasseAktion bei stehender Uhr: ' + JSON.stringify(direkt));
        ok((await anzahl()) === aStrafe, 'direkt', 'Aktionszahl nach direktem Aufruf geaendert');

        // 5. Wettlauf: Sheet offen, Uhr haelt an, dann Tipp auf "Wurf mit Tor"
        await tippe(page, '#timer-btn');   // "Weiter"
        ok((await zustandUhr(page)).laeuft === true, 'wettlauf', 'Uhr laeuft nach Weiter nicht');
        await tippeSpieler('Noah');
        const torKnopf = await page.evaluate(function () {
            // Knopf merken: die Uhr haelt an, ohne dass die Anzeige das Sheet neu baut (etwa ein Stopp von aussen)
            window.__torKnopf = Array.from(document.querySelectorAll('#court-action-sheet .court-action-btn')).find(function (b) { return /Wurf mit Tor/.test(b.textContent); });
            return !!window.__torKnopf;
        });
        ok(torKnopf, 'wettlauf', 'Wurf mit Tor nicht im Sheet bei laufender Uhr');
        await page.evaluate(function () { window.Timer.hauptknopf(); });   // Unterbrechen
        await sleep(400);
        const vorRennen = await anzahl();
        await page.evaluate(function () { window.__torKnopf.click(); });
        await sleep(600);
        ok((await anzahl()) === vorRennen, 'wettlauf', 'Tor trotz stehender Uhr eingetragen');
        ok(!(await sheetDa()), 'wettlauf', 'Sheet nach abgelehntem Tipp noch offen');
        ok(/Uhr steht/.test(await letzterToast()), 'wettlauf', 'Hinweis fehlt: "' + await letzterToast() + '"');
        ok(!(await page.$('#assist-overlay:visible')), 'wettlauf', 'Assist-Abfrage offen');

        // 6. Halbzeitpause: nichts geht
        await page.evaluate(function () { window.Timer.hauptknopf(); });   // Weiter
        await sleep(300);
        await page.evaluate(function (s) { window.Timer.setGameTime(s); }, await page.evaluate(function () { return window.Timer.getTimerState().halbzeitSekunden; }));
        await sleep(600);
        await tippe(page, '#timer-btn');   // Halbzeit
        ok((await zustandUhr(page)).phase === 'pause', 'pause', 'Phase ' + (await zustandUhr(page)).phase + ' statt pause');
        await abgelehnt('pause', 'Lukas', 'Halbzeitpause – Aktionen erst nach „Anpfiff 2. Halbzeit“.');
        await abgelehnt('pause-gegner', 'gegner', 'Halbzeitpause');
        const direktPause = await page.evaluate(function () {
            const p = window.Store.getSPIELER().find(function (x) { return x.name.indexOf('Lukas') === 0; });
            return window.Store.erfasseAktion(p, 'Zeitstrafe', '2-Minuten', 'Strafe', null).ok;
        });
        ok(direktPause === false, 'pause', 'Strafe in der Pause direkt erfasst');

        // 7. Abpfiff: nichts geht, Rueckgaengig einer frueheren Aktion schon
        await tippe(page, '#timer-btn');   // Anpfiff 2. Halbzeit
        await page.evaluate(function (s) { window.Timer.setGameTime(2 * s); }, await page.evaluate(function () { return window.Timer.getTimerState().halbzeitSekunden; }));
        await sleep(600);
        await tippe(page, '#timer-btn');   // Abpfiff
        ok((await zustandUhr(page)).phase === 'ende', 'ende', 'Phase ' + (await zustandUhr(page)).phase + ' statt ende');
        await abgelehnt('ende', 'Lukas', 'Spiel ist abgepfiffen.');
        await abgelehnt('ende-gegner', 'gegner', 'Spiel ist abgepfiffen.');
        const vorUndo = await anzahl();
        await page.evaluate(function () { window.UI.undoLastAction(); });
        await sleep(500);
        ok((await anzahl()) === vorUndo - 1, 'ende', 'Rueckgaengig nach dem Abpfiff: ' + vorUndo + ' -> ' + await anzahl());
    } catch (err) {
        melde(e, 9, 'sperre', 'Ablauf abgebrochen: ' + String(err.stack || err.message).split('\n').slice(0, 4).join(' | '));
        try { await page.screenshot({ path: path.join(OUT, 'sperre-abbruch.png') }); } catch (err2) { /* egal */ }
    } finally {
        t.fehler.forEach(function (x) { melde(e, 8, 'sperre', x); });
        await testAufraeumen(page, e, archive0);
        await t.ctx.close();
    }
}

// Neu laden und im Spiel bleiben (mit laufendem Spiel oeffnet die App direkt das Feld)
async function neuLadenAmSpiel(page) {
    // Erst sichern: mit ungesicherten Aenderungen fragt der Browser beim Verlassen nach
    await page.evaluate(function () { return window.Sync.flush(); });
    await page.reload();
    await page.waitForFunction(function () {
        return document.body.classList.contains('ansicht-spiel') && document.querySelector('.court-active-area') && window.Timer && window.Sync;
    }, null, { timeout: 30000 });
    await sleep(800);
}

async function ablaufTest(browser, base) {
    const vp = { w: 390, h: 844, handy: true };
    const e = neu({ w: 'Ablauf 390', h: '844' });
    const t = await neuesTestSpiel(browser, base, vp);
    const page = t.page;
    const ok = function (bedingung, zustand, meldung) { if (!bedingung) melde(e, 9, zustand, meldung); };
    const archive0 = [];
    let neueArchive = [];
    try {
        archive0.push.apply(archive0, await archivListe(page));
        await spielBereitstellen(page);
        // frische Uhr: ein vorheriger Lauf kann sie verstellt haben
        let z = await zustandUhr(page);
        ok(z.phase === 'vor', 'vor', 'Phase ' + z.phase + ' statt vor');
        ok(await text(page, '#timer-btn') === 'Anpfiff', 'vor', 'Taste "' + await text(page, '#timer-btn') + '"');
        ok((await text(page, '#half-indicator')).indexOf('Vor dem Spiel') !== -1, 'vor', 'Status fehlt');

        // Anpfiff
        await tippe(page, '#timer-btn');
        z = await zustandUhr(page);
        ok(z.phase === 'hz1' && z.laeuft, 'anpfiff', 'nach Anpfiff: ' + JSON.stringify(z));
        ok(await text(page, '#timer-btn') === 'Unterbrechen', 'anpfiff', 'Taste "' + await text(page, '#timer-btn') + '"');
        ok(await text(page, '#half-indicator') === '1. Halbzeit', 'anpfiff', 'Status "' + await text(page, '#half-indicator') + '"');

        // Tor
        await tor(page, e, vp, 'Lukas', {});
        const nTore = await page.evaluate(function () { return window.Sync.getState().aktionen.length; });
        ok(nTore === 1, 'tor', 'Aktionen ' + nTore);

        // Auszeit eigenes Team: Uhr steht, Marke im Stand, keine Aktion
        await tippe(page, '#az-btn');
        ok(!(await zustandUhr(page)).laeuft, 'auszeit', 'Uhr laeuft nach Auszeit-Tipp');
        await page.waitForSelector('#auszeit-wahl', { state: 'visible', timeout: 5000 });
        await tippe(page, '#auszeit-heim');
        const st1 = await page.evaluate(function () {
            const s = window.Sync.getState();
            return { aktionen: s.aktionen.length, marken: s.tickerMarken.filter(function (m) { return m.art === 'auszeit'; }), spielId: s.spielId };
        });
        ok(st1.aktionen === 1, 'auszeit', 'Auszeit steht in den Aktionen (' + st1.aktionen + ')');
        ok(st1.marken.length === 1 && st1.marken[0].team === 'heim' && st1.marken[0].id.indexOf(st1.spielId) !== -1
            && st1.marken[0].halbzeit === 1 && typeof st1.marken[0].timestamp === 'number', 'auszeit', 'Marke: ' + JSON.stringify(st1.marken));
        ok((await text(page, '#az-heim')) === 'AZ 1', 'auszeit', 'Zaehler "' + await text(page, '#az-heim') + '"');
        await sleep(1300);
        const bz = await balkenText(page);
        ok(bz && /· 0:5\d$/.test(bz), 'auszeit', 'Countdown "' + bz + '"');
        ok(await text(page, '#timer-btn') === 'Weiter', 'auszeit', 'Taste "' + await text(page, '#timer-btn') + '"');
        ok((await page.evaluate(function () { return !window.Timer.getTimerState().isTimerRunning; })), 'auszeit', 'Uhr laeuft waehrend der Auszeit');
        await tippe(page, '#timer-btn');
        ok((await zustandUhr(page)).laeuft && (await balkenText(page)) === null, 'auszeit', 'nach Weiter: laeuft/Balken weg');

        // Halbzeit: Uhr rastet auf die Halbzeitlaenge ein
        const hz = z.hz;
        await page.evaluate(function (s) { window.Timer.setGameTime(s + 7); }, hz);
        await sleep(900);
        ok(await text(page, '#timer-btn') === 'Halbzeit', 'halbzeit', 'Taste "' + await text(page, '#timer-btn') + '"');
        ok(((await balkenText(page)) || '').indexOf('30:00 erreicht') === 0, 'halbzeit', 'Balken "' + await balkenText(page) + '"');
        await tippe(page, '#timer-btn');
        z = await zustandUhr(page);
        ok(z.phase === 'pause' && !z.laeuft && z.sek === hz, 'halbzeit', 'Pause: ' + JSON.stringify(z));
        ok(await text(page, '#game-timer') === '30:00', 'halbzeit', 'Uhr "' + await text(page, '#game-timer') + '"');
        ok(await text(page, '#timer-btn') === 'Anpfiff 2. Halbzeit', 'halbzeit', 'Taste "' + await text(page, '#timer-btn') + '"');
        ok(await text(page, '#half-indicator') === 'Halbzeitpause', 'halbzeit', 'Status "' + await text(page, '#half-indicator') + '"');
        ok(!(await page.isVisible('#az-btn')), 'halbzeit', 'Auszeit-Taste in der Pause sichtbar');

        // Zurueck in die 1. Halbzeit: Wert von vor dem Tipp, gestoppt
        await tippe(page, '#spiel-balken .balken-knopf');
        z = await zustandUhr(page);
        ok(z.phase === 'hz1' && !z.laeuft && z.sek >= hz + 7 && z.sek <= hz + 10, 'zurueck', 'nach Zurueck: ' + JSON.stringify(z));
        ok(await text(page, '#timer-btn') === 'Halbzeit', 'zurueck', 'Taste "' + await text(page, '#timer-btn') + '"');

        // Halbzeit noch einmal, dann Anpfiff 2. Halbzeit: Uhr laeuft ab der Halbzeitlaenge
        await tippe(page, '#timer-btn');
        ok((await zustandUhr(page)).phase === 'pause', 'halbzeit2', 'keine Pause');
        await tippe(page, '#timer-btn');
        await sleep(1300);
        z = await zustandUhr(page);
        ok(z.phase === 'hz2' && z.half === 2 && z.laeuft && z.sek >= hz + 1 && z.sek <= hz + 4, 'anpfiff2', '2. Halbzeit: ' + JSON.stringify(z));

        // Spielzeit erreicht -> Abpfiff -> Ende
        await page.evaluate(function (s) { window.Timer.setGameTime(2 * s); }, hz);
        await sleep(900);
        ok(await text(page, '#timer-btn') === 'Abpfiff', 'abpfiff', 'Taste "' + await text(page, '#timer-btn') + '"');
        ok(((await balkenText(page)) || '').indexOf('Spielzeit erreicht') === 0, 'abpfiff', 'Balken "' + await balkenText(page) + '"');
        await tippe(page, '#timer-btn');
        z = await zustandUhr(page);
        ok(z.phase === 'ende' && !z.laeuft && z.sek === 2 * hz, 'abpfiff', 'Ende: ' + JSON.stringify(z));
        ok(await text(page, '#timer-btn') === 'Spiel archivieren', 'abpfiff', 'Taste "' + await text(page, '#timer-btn') + '"');
        ok((await text(page, '#half-indicator')).indexOf('Spiel beendet · 1:0') === 0, 'abpfiff', 'Status "' + await text(page, '#half-indicator') + '"');

        // Weiterspielen -> Abpfiff
        await tippe(page, '#spiel-balken .balken-knopf');
        z = await zustandUhr(page);
        ok(z.phase === 'hz2' && !z.laeuft && z.sek >= 2 * hz, 'weiterspielen', 'nach Weiterspielen: ' + JSON.stringify(z));
        ok(await text(page, '#timer-btn') === 'Abpfiff', 'weiterspielen', 'Taste "' + await text(page, '#timer-btn') + '"');
        await tippe(page, '#timer-btn');
        ok((await zustandUhr(page)).phase === 'ende', 'abpfiff2', 'kein Ende');

        // Reload im Ende: Phase bleibt
        await neuLaden(page);
        ok((await zustandUhr(page)).phase === 'ende', 'reload-ende', 'Phase nach Reload ' + (await zustandUhr(page)).phase);
        ok(await text(page, '#start-weiter') === 'Spiel archivieren', 'reload-ende', 'Startseite: "' + await text(page, '#start-weiter') + '"');
        ok((await text(page, '#laufend-meta')).indexOf('Spiel beendet') !== -1, 'reload-ende', 'Startseite-Meta "' + await text(page, '#laufend-meta') + '"');
        await page.evaluate(function () { window.Start.zumSpiel(); });
        await page.waitForSelector('.court-active-area', { state: 'visible', timeout: 10000 });
        await sleep(400);

        // Archivieren: Abbrechen laesst alles stehen
        await tippe(page, '#timer-btn');
        await page.waitForSelector('#archiv-frage', { state: 'visible', timeout: 5000 });
        ok((await text(page, '#archiv-frage-titel')) === 'Spiel archivieren?', 'archiv', 'Titel "' + await text(page, '#archiv-frage-titel') + '"');
        await tippe(page, '#archiv-frage .btn:not(.btn-primary)');
        const st2 = await page.evaluate(function () {
            const s = window.Sync.getState();
            return { a: s.aktionen.length, m: s.tickerMarken.filter(function (x) { return x.art === 'auszeit'; }).length, phase: window.Timer.getTimerState().phase };
        });
        ok(st2.a === 1 && st2.m === 1 && st2.phase === 'ende', 'archiv-abbruch', 'nach Abbrechen: ' + JSON.stringify(st2));
        ok((await archivListe(page)).length === archive0.length, 'archiv-abbruch', 'Archiv hat sich veraendert');

        // Archivieren: Startseite, Archiv vorhanden, Stand leer, Uhr vor dem Spiel
        await tippe(page, '#timer-btn');
        await page.waitForSelector('#archiv-frage', { state: 'visible', timeout: 5000 });
        await tippe(page, '#archiv-frage .btn-primary');
        await page.waitForFunction(function () {
            const f = document.getElementById('start-formular');
            return document.body.classList.contains('ansicht-start') && f && !f.hidden;
        }, null, { timeout: 20000 });
        const nach = await archivListe(page);
        neueArchive = nach.filter(function (f) { return archive0.indexOf(f) === -1; });
        ok(neueArchive.length === 1, 'archiv', 'neue Archive: ' + neueArchive.length);
        const st3 = await page.evaluate(function () {
            const s = window.Sync.getState();
            return { a: s.aktionen.length, m: s.tickerMarken.length, phase: window.Timer.getTimerState().phase, sek: window.Timer.getTimerState().spielzeitSekunden };
        });
        ok(st3.a === 0 && st3.m === 0 && st3.phase === 'vor' && st3.sek === 0, 'archiv', 'nach Archivieren: ' + JSON.stringify(st3));

        // 2.1 Auszeiten im Archiv und im Spielbericht
        const arch = await page.evaluate(async function (f) {
            const r = await fetch('/api/archive/' + encodeURIComponent(f));
            return r.json();
        }, neueArchive[0]);
        ok(Array.isArray(arch.auszeiten) && arch.auszeiten.length === 1 && arch.auszeiten[0].team === 'heim'
            && arch.auszeiten[0].halbzeit === 1 && typeof arch.auszeiten[0].spielzeit === 'number', 'auszeiten', 'Archiv-Feld: ' + JSON.stringify(arch.auszeiten));
        await page.evaluate(function (f) { window.Report.showArchiveReport(f); }, neueArchive[0]);
        await page.waitForSelector('#report-content .rep-sheet', { state: 'visible', timeout: 10000 });
        const azText = await page.evaluate(function () {
            const el = document.querySelector('#report-content .rep-auszeiten');
            return el ? el.textContent.replace(/\s+/g, ' ').trim() : null;
        });
        ok(azText && azText.indexOf('Auszeiten') === 0 && azText.indexOf(TEAM_HEIM) !== -1 && azText.indexOf('1. Halbzeit') !== -1, 'auszeiten', 'Bericht-Abschnitt: "' + azText + '"');
        ok(await page.evaluate(function () { return !!document.querySelector('#report-content .rep-svg line[stroke-width="3"]'); }), 'auszeiten', 'Auszeit-Strich im Spielstandverlauf fehlt');
        await page.evaluate(function () { document.querySelector('#report-content .rep-auszeiten').scrollIntoView(); });
        await messe(page, e, vp, 'auszeiten-bericht', { touch: true, feld: false, schrift: false });
        await foto(page, vp, 'auszeiten-bericht');
        // Altes Archivspiel ohne das Feld: Bericht rendert ohne Abschnitt und ohne Fehler
        const ohne = await page.evaluate(function () {
            window.Report.showReport(window.Store.getSPIELER(), [{ id: 1, spielerId: window.Store.getSPIELER()[2].id, typ: 'WurfTor_Aussen', label: 'x', spielzeit: 60, halbzeit: 1 }], { names: { heim: 'A', gast: 'B' } });
            return { sheet: !!document.querySelector('#report-content .rep-sheet'), az: !!document.querySelector('#report-content .rep-auszeiten') };
        });
        ok(ohne.sheet && !ohne.az, 'auszeiten', 'Altes Archiv ohne Auszeiten: ' + JSON.stringify(ohne));
        await page.evaluate(function () { window.Report.closeReport(); const a = document.getElementById('archive-view'); if (a) a.style.display = 'none'; });
        await sleep(300);

        // Reload in der Pause: Phase bleibt
        await page.fill('#start-spielname', 'Layouttest');
        await page.tap('#start-los');
        await page.waitForSelector('.court-active-area', { state: 'visible', timeout: 10000 });
        await sleep(300);
        await tippe(page, '#timer-btn');
        await page.evaluate(function (s) { window.Timer.setGameTime(s); }, hz);
        await sleep(700);
        await tippe(page, '#timer-btn');
        ok((await zustandUhr(page)).phase === 'pause', 'reload-pause', 'keine Pause');
        await neuLaden(page);
        z = await zustandUhr(page);
        ok(z.phase === 'pause' && z.sek === hz && !z.laeuft, 'reload-pause', 'nach Reload: ' + JSON.stringify(z));
        ok((await text(page, '#laufend-meta')).indexOf('Halbzeitpause') !== -1, 'reload-pause', 'Startseite-Meta "' + await text(page, '#laufend-meta') + '"');
    } catch (err) {
        melde(e, 9, 'ablauf', 'Ablauf abgebrochen: ' + String(err.stack || err.message).split('\n').slice(0, 4).join(' | '));
        try {
            e.notiz.push('Stand beim Abbruch: ' + await page.evaluate(function () { return document.body.className + ' / ' + location.href; }));
            await page.screenshot({ path: path.join(OUT, 'ablauf-abbruch.png') });
        } catch (err2) { /* egal */ }
    } finally {
        t.fehler.forEach(function (x) { melde(e, 8, 'ablauf', x); });
        await testAufraeumen(page, e, archive0);
        await t.ctx.close();
    }
}


// 2.3 Rueckmeldung beim Erfassen: Vibration (abschaltbar) und Aufleuchten
async function rueckmeldungTest(browser, base) {
    const vp = { w: 390, h: 844, handy: true };
    const e = neu({ w: 'Rueckmeldung 390', h: '844' });
    const t = await neuesTestSpiel(browser, base, vp);
    const page = t.page;
    const ok = function (bedingung, zustand, meldung) { if (!bedingung) melde(e, 9, zustand, meldung); };
    const archive0 = [];
    try {
        archive0.push.apply(archive0, await archivListe(page));
        await page.evaluate(function () { try { localStorage.removeItem('ht_vibration'); } catch (x) { /* egal */ } });
        await spielBereitstellen(page, async function () {
            ok(await page.isChecked('#start-vibration'), 'vib-schalter', 'Standard ist nicht "an"');
            const spur = page.locator('#start-vibration + .schalter-spur');
            const bb = await spur.boundingBox();
            ok(bb && bb.height >= 24, 'vib-schalter', 'Schalter zu klein: ' + JSON.stringify(bb));
            await page.tap('label.schalter:has(#start-vibration)');
            ok((await page.evaluate(function () { return localStorage.getItem('ht_vibration'); })) === '0'
                && !(await page.isChecked('#start-vibration')), 'vib-schalter', 'Ausschalten wird nicht gespeichert');
            await page.reload();
            await page.waitForSelector('#start-formular', { state: 'visible', timeout: 20000 }).catch(function () {});
            await sleep(500);
            ok(!(await page.isChecked('#start-vibration')), 'vib-schalter', 'Aus-Zustand nach Neuladen verloren');
            await page.tap('label.schalter:has(#start-vibration)');
            ok((await page.evaluate(function () { return localStorage.getItem('ht_vibration'); })) === '1', 'vib-schalter', 'Einschalten wird nicht gespeichert');
            await messe(page, e, vp, 'start-vibration', { schrift: false });
            await foto(page, vp, 'start-vibration');
        });
        await tippe(page, '#timer-btn');   // Anpfiff
        await page.evaluate(function () {
            window.__vib = [];
            navigator.vibrate = function (n) { window.__vib.push(n); return true; };
            window.__puls = [];
            new MutationObserver(function (list) {
                list.forEach(function (m) {
                    const n = m.target;
                    if (n.classList && n.classList.contains('erfasst-puls')) {
                        const b = n.querySelector('.player-badge');
                        window.__puls.push({ id: n.dataset.spielerId, anim: b ? getComputedStyle(b).animationName : null });
                    }
                });
            }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
        });
        const einmal = {};
        await tor(page, e, vp, 'Lukas', einmal);
        let v = await page.evaluate(function () { return { vib: window.__vib, puls: window.__puls }; });
        ok(v.vib.length === 1 && v.vib[0] === 30, 'vibration', 'Vibration nach dem Tor: ' + JSON.stringify(v.vib));
        ok(v.puls.length >= 1 && /erfasst-puls/.test(v.puls[0].anim || ''), 'puls', 'Aufleuchten: ' + JSON.stringify(v.puls));
        await sleep(600);
        ok(await page.evaluate(function () { return document.querySelectorAll('.erfasst-puls').length === 0; }), 'puls', 'Klasse bleibt haengen');

        // Schalter aus: keine Vibration, Aufleuchten bleibt
        await page.evaluate(function () { localStorage.setItem('ht_vibration', '0'); window.__puls.length = 0; });
        await tor(page, e, vp, 'Lukas', einmal);
        v = await page.evaluate(function () { return { vib: window.__vib, puls: window.__puls }; });
        ok(v.vib.length === 1, 'vibration', 'Vibration trotz "aus": ' + JSON.stringify(v.vib));
        ok(v.puls.length >= 1, 'puls', 'Aufleuchten fehlt bei Vibration aus');

        // Bewegung reduziert: keine Animation
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.evaluate(function () { window.__puls.length = 0; });
        await tor(page, e, vp, 'Lukas', einmal);
        v = await page.evaluate(function () { return window.__puls; });
        ok(v.length >= 1 && v.every(function (x) { return x.anim === 'none'; }), 'puls', 'Animation trotz reduzierter Bewegung: ' + JSON.stringify(v));
        // Screenshot mitten im Aufleuchten
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.evaluate(function () { localStorage.setItem('ht_vibration', '1'); });
    } catch (err) {
        melde(e, 9, 'rueckmeldung', 'Abgebrochen: ' + String(err.stack || err.message).split('\n').slice(0, 4).join(' | '));
        try { await page.screenshot({ path: path.join(OUT, 'rueckmeldung-abbruch.png') }); } catch (err2) { /* egal */ }
    } finally {
        t.fehler.forEach(function (x) { melde(e, 8, 'rueckmeldung', x); });
        await testAufraeumen(page, e, archive0);
        await t.ctx.close();
    }
}

// 2.4 Torwart in einem Tipp wechseln (Bank-Torwart) und Auswahl bei "Torwart fehlt"
async function torwartTest(browser, base) {
    const vp = { w: 390, h: 844, handy: true };
    const e = neu({ w: 'Torwart 390', h: '844' });
    const t = await neuesTestSpiel(browser, base, vp);
    const page = t.page;
    const ok = function (bedingung, zustand, meldung) { if (!bedingung) melde(e, 9, zustand, meldung); };
    const archive0 = [];
    const info = function () {
        return page.evaluate(function () {
            const feld = window.Store.berechneFeld();
            const pos = {};
            window.Store.getSPIELER().forEach(function (p) { pos[p.name.split(' ')[0]] = p.position; });
            return {
                tw: feld.belegt.TW ? feld.belegt.TW.name.split(' ')[0] : null,
                aktiv: (window.Store.getActiveGoalkeeper() || {}).name ? window.Store.getActiveGoalkeeper().name.split(' ')[0] : null,
                pos: pos
            };
        });
    };
    try {
        archive0.push.apply(archive0, await archivListe(page));
        await spielBereitstellen(page);
        await tippe(page, '#timer-btn');   // Anpfiff
        let i = await info();
        ok(i.tw === 'Maximilian', 'start', 'Im Tor steht ' + i.tw);

        // 1. Bank-Torwart antippen -> "Ins Tor stellen" -> Tausch
        await waehle(page, 'Konstantin');
        const knopf = page.locator('#court-action-sheet .cas-ins-tor');
        ok((await knopf.count()) === 1, 'sheet', 'Knopf "Ins Tor stellen" fehlt');
        await knopf.tap({ timeout: 8000 });
        await sleep(500);
        i = await info();
        ok(i.tw === 'Konstantin' && i.pos.Maximilian === 'Bank' && i.aktiv === 'Konstantin', 'tausch', 'nach dem Tausch: ' + JSON.stringify(i));
        ok(!(await page.$('#court-action-sheet')), 'tausch', 'Sheet bleibt offen');
        ok(/Im Tor: #16/.test(await page.evaluate(function () { return Array.from(document.querySelectorAll('.toast')).map(function (x) { return x.textContent; }).join(' / '); })), 'tausch', 'Hinweis "Im Tor" fehlt');
        ok((await page.locator('.court-active-area .court-player-node.pos-TW', { hasText: 'Konstantin' }).count()) === 1, 'tausch', 'Konstantin steht nicht im Tor-Kreis');
        // Die Gegentore/Aktionen gehen jetzt auf den neuen Torwart
        await tor(page, e, vp, 'Lukas', {});
        const tw1 = await page.evaluate(function () {
            const a = window.Sync.getState().aktionen; const k = window.Store.getSPIELER().find(function (p) { return p.name.indexOf('Konstantin') === 0; });
            return a.length === 1 && a[0].torwartId === k.id;
        });
        ok(tw1, 'tausch', 'Aktion hat nicht den neuen Torwart gespeichert');
        // und zurueck: Maximilian (jetzt Bank, war Torwart) hat den Knopf
        await waehle(page, 'Maximilian');
        ok((await page.locator('#court-action-sheet .cas-ins-tor').count()) === 1, 'zurueck', 'Knopf bei frueherem Torwart fehlt');
        await page.locator('#court-action-sheet .cas-ins-tor').tap({ timeout: 8000 });
        await sleep(500);
        i = await info();
        ok(i.tw === 'Maximilian' && i.pos.Konstantin === 'Bank', 'zurueck', 'Rueckwechsel: ' + JSON.stringify(i));

        // 2. Gesperrter Torwart kommt nicht hinein, Tor leer -> Marker antippen -> Auswahl
        await strafe(page, 'Maximilian');
        i = await info();
        ok(i.tw === null, 'fehlt', 'Tor nicht leer: ' + i.tw);
        const zone = page.locator('.court-drop-zone.pos-TW.is-fehlt');
        ok(/Torwart fehlt/.test(await zone.innerText()), 'fehlt', 'Marker fehlt');
        const gesperrt = await page.evaluate(function () {
            const m = window.Store.getSPIELER().find(function (p) { return p.name.indexOf('Maximilian') === 0; });
            return window.Store.stelleInsTor(m.id);
        });
        ok(gesperrt.ok === false && /gesperrt/.test(gesperrt.grund || ''), 'fehlt', 'Gesperrter Torwart liess sich ins Tor stellen: ' + JSON.stringify(gesperrt));
        await zone.tap({ timeout: 8000 });
        await page.waitForSelector('.sheet:not([hidden]) .cas-tw-wahl', { state: 'visible', timeout: 5000 });
        await sleep(300);
        const wahl = await page.evaluate(function () {
            return Array.from(document.querySelectorAll('.sheet:not([hidden]) .cas-tw-wahl')).map(function (b) { return b.textContent.trim(); });
        });
        ok(wahl.length >= 5 && /^#16 Konstantin/.test(wahl[0]) && / · Torwart$/.test(wahl[0]), 'wahl', 'Auswahl: ' + JSON.stringify(wahl));
        ok(!wahl.some(function (x) { return x.indexOf('Maximilian') !== -1; }), 'wahl', 'Gesperrter Torwart in der Auswahl');
        ok(wahl.some(function (x) { return x.indexOf('Paul') !== -1 && x.indexOf('Torwart') === -1; }), 'wahl', 'Feldspieler fehlen in der Auswahl');
        await messe(page, e, vp, 'wahl', { schrift: false });
        await foto(page, vp, 'torwart-wahl-test');
        await page.locator('.sheet:not([hidden]) .cas-tw-wahl', { hasText: 'Konstantin' }).tap({ timeout: 8000 });
        await sleep(500);
        i = await info();
        ok(i.tw === 'Konstantin' && i.aktiv === 'Konstantin', 'wahl', 'Nach der Auswahl: ' + JSON.stringify(i));
        ok((await page.locator('.court-drop-zone.is-fehlt').count()) === 0, 'wahl', 'Marker bleibt stehen');
        // Rueckgaengig der Strafe zurueck, Zustand aufraeumen
        await page.evaluate(function () {
            window.Sync.getState().aktiverTorwartId = null;
            window.Store.getSPIELER().forEach(function (p) { delete p.warTorwart; });
        });
    } catch (err) {
        melde(e, 9, 'torwart', 'Abgebrochen: ' + String(err.stack || err.message).split('\n').slice(0, 4).join(' | '));
        try { await page.screenshot({ path: path.join(OUT, 'torwart-abbruch.png') }); } catch (err2) { /* egal */ }
    } finally {
        t.fehler.forEach(function (x) { melde(e, 8, 'torwart', x); });
        await kaderWiederherstellen(page).catch(function () {});
        await testAufraeumen(page, e, archive0);
        await t.ctx.close();
    }
}

// 2.5 Offline-Start: Spiel laeuft, Netz weg, zweimal neu laden -> das Spiel samt Tor
// muss erscheinen (kein weisser Bildschirm, kein Seitenfehler); danach wieder online:
// ein zweites Tor kommt beim Server an. Dieser Lauf braucht den Service Worker.
async function offlineTest(browser, base) {
    const vp = { w: 390, h: 844, handy: true };
    const e = neu({ w: 'Offline 390', h: '844' });
    const ctx = await browser.newContext({
        viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 1,
        isMobile: true, hasTouch: true, serviceWorkers: 'allow'
    });
    const page = await ctx.newPage();
    const fehler = [];
    let dialoge = 0;
    page.on('pageerror', function (err) { fehler.push('pageerror: ' + err.message); });
    page.on('console', function (m) {
        if (m.type() !== 'error') return;
        // Ohne Netz meldet der Browser jede gescheiterte Anfrage; das ist hier erwartet
        if (/net::ERR_|Failed to fetch|Load failed/.test(m.text())) return;
        const u = (m.location() && m.location().url) || '';
        if (u.indexOf(base) === 0 || u === '') fehler.push('console.error: ' + m.text());
    });
    // Die Rueckfrage des Browsers beim Verlassen (ungesicherter Stand) ist kein Fehler dieses
    // Tests, wird aber festgehalten; alles andere (alert/confirm/prompt) schon.
    page.on('dialog', function (d) {
        if (d.type() === 'beforeunload') { e.notiz.push('[offline] Browser-Rueckfrage beim Neuladen (ungesicherter Stand)'); d.accept().catch(function () {}); return; }
        dialoge++; d.dismiss().catch(function () {});
    });
    const ok = function (bedingung, zustand, meldung) { if (!bedingung) melde(e, 9, zustand, meldung); };
    const archive0 = [];
    const imSpiel = async function (zustand) {
        try {
            await page.waitForFunction(function () {
                return document.body.classList.contains('ansicht-spiel') && document.querySelector('.court-active-area') && window.Timer && window.Sync;
            }, null, { timeout: 25000 });
        } catch (err) {
            const roh = await page.evaluate(function () { return (document.body.className || '') + ' | Text: ' + document.body.innerText.trim().slice(0, 80); }).catch(function () { return '?'; });
            melde(e, 9, zustand, 'Spielansicht erscheint nicht (' + roh + ')');
            try { await page.screenshot({ path: path.join(OUT, 'offline-' + zustand + '.png') }); } catch (e2) { /* egal */ }
            return false;
        }
        await sleep(600);
        return true;
    };
    try {
        await anmelden(page, base);
        archive0.push.apply(archive0, await archivListe(page));
        // Service Worker bereit und Programmdateien abgelegt
        await page.evaluate(function () { return navigator.serviceWorker.ready; });
        await page.waitForFunction(async function () {
            const namen = await caches.keys();
            for (const n of namen) {
                const c = await caches.open(n);
                if (await c.match('js/ui.js') || await c.match(new URL('js/ui.js', location.href).pathname)) return true;
            }
            return false;
        }, null, { timeout: 20000 });
        // einmal online neu laden: jetzt steuert der Worker die Seite
        await page.reload();
        await page.waitForFunction(function () { return window.Sync && window.Store && !!navigator.serviceWorker.controller; }, null, { timeout: 20000 });
        await sleep(500);

        await spielBereitstellen(page);
        await tippe(page, '#timer-btn');   // Anpfiff
        await tor(page, e, vp, 'Lukas', {});
        // Uhr anhalten: solange sie laeuft, schreibt sie jede Sekunde Einsatzzeiten in den Stand
        await tippe(page, '#timer-btn');   // Unterbrechen
        // gesichert abwarten: nichts mehr offen, Server kennt das Tor
        await page.evaluate(function () { return window.Sync.flush(); });
        await page.waitForFunction(function () { return !window.Sync.isPending(); }, null, { timeout: 20000 });
        const serverVorher = await page.evaluate(async function () { const r = await fetch('/api/state'); const d = await r.json(); return (d.aktionen || []).length; });
        ok(serverVorher === 1, 'online', 'Server kennt ' + serverVorher + ' Aktionen statt 1');

        // Netz weg, zweimal neu laden
        await ctx.setOffline(true);
        for (let n = 1; n <= 2; n++) {
            try {
                await page.reload({ timeout: 30000 });
            } catch (err) {
                melde(e, 9, 'offline-' + n, 'Neuladen ohne Netz scheitert: ' + String(err.message).split('\n')[0]);
                break;
            }
            if (!(await imSpiel('offline-' + n))) break;
            const z = await zahlen(page);
            const stand = await page.evaluate(function () { return { a: window.Sync.getState().aktionen.length, text: document.body.innerText.trim().length }; });
            ok(stand.a === 1 && z.heim === '1', 'offline-' + n, 'Spiel/Tor fehlt nach Neuladen ' + n + ': Aktionen ' + stand.a + ', Stand ' + z.heim + ':' + z.gast);
            ok(stand.text > 50, 'offline-' + n, 'Seite fast leer (' + stand.text + ' Zeichen)');
            if (n === 1) await foto(page, vp, 'offline');
        }

        // Wieder online: zweites Tor erfassen, es kommt beim Server an
        await ctx.setOffline(false);
        await sleep(800);
        if (await imSpiel('online-2')) {
            await tippe(page, '#timer-btn');   // Weiter
            await tor(page, e, vp, 'Felix', {});
            await page.evaluate(function () { return window.Sync.flush(); }).catch(function () {});
            await page.waitForFunction(function () { return !window.Sync.isPending(); }, null, { timeout: 30000 }).catch(function () {
                melde(e, 9, 'online-2', 'Zweites Tor wird nicht gesichert (Status ' + 'offen' + ')');
            });
            const serverNachher = await page.evaluate(async function () { const r = await fetch('/api/state'); const d = await r.json(); return (d.aktionen || []).length; });
            ok(serverNachher === 2, 'online-2', 'Server kennt ' + serverNachher + ' Aktionen statt 2');
        }
        ok(dialoge === 0, 'offline', dialoge + ' Browser-Dialog(e)');
    } catch (err) {
        melde(e, 9, 'offline', 'Abgebrochen: ' + String(err.stack || err.message).split('\n').slice(0, 4).join(' | '));
        try { await page.screenshot({ path: path.join(OUT, 'offline-abbruch.png') }); } catch (err2) { /* egal */ }
    } finally {
        fehler.forEach(function (x) { melde(e, 8, 'offline', x); });
        try { await ctx.setOffline(false); } catch (err3) { /* egal */ }
        await testAufraeumen(page, e, archive0);
        await ctx.close();
    }
}

function ausgabe() {
    const col = 11;
    let kopf = 'Groesse'.padEnd(10);
    for (let i = 1; i <= 10; i++) kopf += String(i).padStart(5);
    console.log('\n' + kopf);
    ergebnis.forEach(function (e) {
        let z = e.vp.padEnd(10);
        for (let i = 1; i <= 10; i++) {
            const n = e.f[i].length;
            z += (n === 0 ? 'ok' : 'F' + n).padStart(5);
            gesamtFehler += n;
        }
        console.log(z);
    });
    console.log('\nSpalten: ' + CHECKS.map(function (c, i) { return i ? i + '=' + c : ''; }).filter(Boolean).join(', '));
    ergebnis.forEach(function (e) {
        const hat = Object.keys(e.f).some(function (k) { return e.f[k].length; });
        if (!hat && !e.notiz.length) return;
        console.log('\n=== ' + e.vp + ' ===');
        Object.keys(e.f).forEach(function (k) {
            e.f[k].forEach(function (t) { console.log('  FEHLER Pruefung ' + k + ' (' + CHECKS[k] + '): ' + t); });
        });
        e.notiz.forEach(function (t) { console.log('  Hinweis: ' + t); });
    });
    console.log('\nScreenshots: ' + OUT);
    console.log(gesamtFehler === 0 ? 'ALLES OK' : gesamtFehler + ' Befunde - Test FEHLGESCHLAGEN');
}

(async function () {
    const srv = await starteServer();
    const base = 'http://127.0.0.1:' + srv.address().port;
    const nur = (process.env.HT_ONLY || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    const browser = await chromium.launch();
    const szen = (process.env.HT_SZENARIO || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    const soll = function (n) { return !szen.length || szen.indexOf(n) !== -1; };
    try {
        for (const vp of VIEWPORTS) {
            if (szen.length) break;
            if (nur.length && nur.indexOf(vp.w + 'x' + vp.h) === -1) continue;
            process.stdout.write('lauf ' + vp.w + 'x' + vp.h + ' ... ');
            await laufViewport(browser, base, vp);
            console.log('fertig');
        }
        if (!nur.length || nur.indexOf('390x844') !== -1) {
            if (soll('ablauf')) {
                process.stdout.write('lauf Ablauf 390x844 ... ');
                await ablaufTest(browser, base);
                console.log('fertig');
            }
            if (soll('rueckmeldung')) {
                process.stdout.write('lauf Rueckmeldung 390x844 ... ');
                await rueckmeldungTest(browser, base);
                console.log('fertig');
            }
            if (soll('torwart')) {
                process.stdout.write('lauf Torwart 390x844 ... ');
                await torwartTest(browser, base);
                console.log('fertig');
            }
            if (soll('offline')) {
                process.stdout.write('lauf Offline 390x844 ... ');
                await offlineTest(browser, base);
                console.log('fertig');
            }
            if (soll('sperre')) {
                process.stdout.write('lauf Sperre 390x844 ... ');
                await sperrTest(browser, base);
                console.log('fertig');
            }
            if (soll('strafen')) {
                process.stdout.write('lauf Strafen 390x844 ... ');
                await strafenTest(browser, base);
                console.log('fertig');
            }
        }
    } finally {
        await browser.close();
        srv.close();
    }
    ausgabe();
    process.exit(gesamtFehler === 0 ? 0 : 1);
})().catch(function (err) {
    console.error(err);
    process.exit(2);
});

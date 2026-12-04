// Vertragstest: Konto selbst loeschen (rpc/konto_loeschen, Migration 0005).
//
// Der Dateiname beginnt mit "zz", damit der Test als LETZTER laeuft: er loescht
// das Wegwerfkonto B, das die anderen Dateien vorher noch brauchen.
// Mit festen Testkonten (HT_TEST_*) wird er uebersprungen - echte Konten
// darf ein Test nie loeschen.

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { WEGWERF, anmeldenB, anmelden, zugangB, api, getState, pushState, LAUF } from './helfer.mjs';

describe('Konto loeschen (konto_loeschen)', { skip: WEGWERF ? false : 'nur mit Wegwerfkonten (feste Testkonten werden nie geloescht)', concurrency: false }, () => {
    let B;
    const marke = 'loeschprobe-' + LAUF;

    before(async () => {
        B = await anmeldenB();
        const r = await pushState(B, { rev: 5, spielId: marke, spieler: [{ id: 'p1', name: 'Anna' }], aktionen: [] });
        assert.equal(r.json && r.json.ok, true, 'Vorbereitung: ' + r.text);
    });

    it('anonym darf konto_loeschen nicht aufrufen', async () => {
        const r = await api(null, 'POST', '/rest/v1/rpc/konto_loeschen', {});
        assert.ok([401, 403, 404].includes(r.status), 'erwartet 401/403/404, war ' + r.status + ' ' + r.text);
        // Und das Konto B muss danach noch da sein.
        const s = await anmeldenB();
        assert.ok(s.token);
    });

    it('nach dem Loeschen: Anmeldung scheitert, alter Token zeigt keine Daten und darf nichts schreiben', async () => {
        const r = await api(B, 'POST', '/rest/v1/rpc/konto_loeschen', {});
        assert.ok(r.status === 200 || r.status === 204, 'konto_loeschen: ' + r.status + ' ' + r.text);

        // 1. Anmelden mit den alten Zugangsdaten geht nicht mehr.
        await assert.rejects(function () { return anmelden(B.user, zugangB().pass); }, /Anmeldung fehlgeschlagen \((400|401|403)\)/);

        // 2. Der alte Token ist technisch noch bis zum Ablauf gueltig, aber das Konto
        //    ist weg: er darf den frueheren Spielstand nicht mehr liefern ...
        const g = await getState(B);
        assert.ok(g.status >= 400 || (g.json && g.json.spielId !== marke && (g.json.spieler || []).length === 0),
            'alter Spielstand darf nicht mehr lesbar sein: ' + g.status + ' ' + g.text.slice(0, 200));

        // ... und nicht mehr schreiben (push_state prueft das Profil).
        const p = await pushState(B, { rev: 6, spielId: 'nach-loeschen', spieler: [], aktionen: [] });
        assert.ok(p.status >= 400, 'push_state mit altem Token muss scheitern: ' + p.status + ' ' + p.text.slice(0, 200));

        // 3. Auth selbst kennt den Benutzer nicht mehr.
        const u = await api(B, 'GET', '/auth/v1/user');
        assert.ok(u.status >= 400, 'auth/user mit altem Token: ' + u.status + ' ' + u.text.slice(0, 200));
    });
});

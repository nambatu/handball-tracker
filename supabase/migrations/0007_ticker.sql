-- ===================================================================
-- 0007 Ticker: Einstellungen, Merkzettel, Outbox
-- ===================================================================
-- Ersetzt ticker.json, ticker-merk.json und ticker-outbox.json vom Pi
-- (siehe docs/HANDOVER.md, Abschnitt "Ticker"). Nur die Tabellen - die
-- Edge Functions "ticker" (4.1b) und "outbox" (4.1f) kommen spaeter.
--
-- Zugriff:
--   ticker_config  Benutzer lesen und aendern NUR ihre eigene Zeile.
--   ticker_merk    Gar nicht ueber die API. Nur die Edge Function
--                  (service_role) liest und schreibt sie.
--   ticker_outbox  Ebenso. Das Gateway holt ueber die Edge Function
--                  "outbox" ab, nie direkt aus der Tabelle.
--
-- Das Wichtigste: `seq` kommt aus einer SEQUENCE und springt nie zurueck.
-- Das Gateway merkt sich seinen Quittungsstand auf Platte; faengt `seq`
-- unterhalb davon wieder an, verwirft es alles Neue lautlos und der
-- Ticker ist tot. Deshalb:
--   - eine echte Sequenz, die auch nach dem Loeschen von Zeilen weiterzaehlt,
--   - ein Startwert weit ueber allem, was der Pi je vergeben hat (der Pi
--     steht im einstelligen bis niedrigen dreistelligen Bereich),
--   - in 4.2 trotzdem die gespeicherte Gateway-Position zuruecksetzen.

-- -------------------------------------------------------------------
-- Einstellungen je Benutzer (JSON wie ticker.json)
-- -------------------------------------------------------------------
create table public.ticker_config (
    user_id    uuid primary key references auth.users(id) on delete cascade,
    config     jsonb not null default '{}'::jsonb
               check (jsonb_typeof(config) = 'object'
                      and octet_length(config::text) <= 256 * 1024),
    updated_at timestamptz not null default now()
);
alter table public.ticker_config enable row level security;

create policy "eigene ticker-einstellungen" on public.ticker_config
    for all to authenticated
    using (user_id = (select auth.uid()) and (select private.ist_mitglied()))
    with check (user_id = (select auth.uid()) and (select private.ist_mitglied()));

-- -------------------------------------------------------------------
-- Merkzettel je Benutzer: welche Aktionen/Marken sind schon getickert?
-- -------------------------------------------------------------------
-- spiel_id: gehoert der Zettel noch zum laufenden Spiel? Bei einem neuen
-- Spiel ist der alte Zettel wertlos (siehe lib/tickerlauf.js).
create table public.ticker_merk (
    user_id    uuid primary key references auth.users(id) on delete cascade,
    spiel_id   text,
    getickert  jsonb not null default '[]'::jsonb
               check (jsonb_typeof(getickert) = 'array'),
    updated_at timestamptz not null default now()
);
alter table public.ticker_merk enable row level security;
-- Absichtlich keine Richtlinie: ueber die API nicht lesbar, nicht schreibbar.

-- -------------------------------------------------------------------
-- Outbox: Nachrichten, die das Gateway abholt
-- -------------------------------------------------------------------
create sequence public.ticker_outbox_seq as bigint
    start with 1000000 increment by 1 minvalue 1000000 no cycle;

-- Wie bisher ein Eintrag = eine Nachrichtengruppe (z. B. Tor + Spielstand)
-- fuer EINE Gruppe. `nachrichten` ist das Feld, das das Gateway erwartet.
-- `idempotency_key` verhindert Doppler und dient dem Zuruecknehmen (Undo).
create table public.ticker_outbox (
    seq             bigint primary key default nextval('public.ticker_outbox_seq'),
    user_id         uuid not null references auth.users(id) on delete cascade,
    chat_id         text not null check (char_length(chat_id) between 1 and 200),
    idempotency_key text not null check (char_length(idempotency_key) between 1 and 200),
    nachrichten     jsonb not null
                    check (jsonb_typeof(nachrichten) = 'array'
                           and jsonb_array_length(nachrichten) > 0),
    erstellt_am     timestamptz not null default now(),
    quittiert_am    timestamptz,
    unique (user_id, idempotency_key)
);
alter sequence public.ticker_outbox_seq owned by public.ticker_outbox.seq;

-- Abholen: "alles Offene ab seq X". Nur nicht Quittiertes interessiert.
create index ticker_outbox_offen on public.ticker_outbox (seq) where quittiert_am is null;
-- Fremdschluessel-Index (Loeschen eines Kontos, Zuruecknehmen je Benutzer).
create index ticker_outbox_user on public.ticker_outbox (user_id);

alter table public.ticker_outbox enable row level security;
-- Absichtlich keine Richtlinie, siehe oben.

-- -------------------------------------------------------------------
-- Rechte
-- -------------------------------------------------------------------
revoke all on public.ticker_config, public.ticker_merk, public.ticker_outbox from anon, authenticated;
revoke all on sequence public.ticker_outbox_seq from anon, authenticated;
grant select, insert, update on public.ticker_config to authenticated;
grant all on public.ticker_config, public.ticker_merk, public.ticker_outbox to service_role;
grant usage, select on sequence public.ticker_outbox_seq to service_role;

-- -------------------------------------------------------------------
-- Aufraeumen: verfallene und quittierte Eintraege
-- -------------------------------------------------------------------
-- Was aelter als 5 Minuten ist, ist als "live" wertlos (VERFALL_MS in
-- lib/outbox.js). Quittierte Zeilen werden nach einer Stunde geloescht.
-- Die Sequenz zaehlt trotzdem weiter. Gibt die Zahl der UNGESENDET
-- verfallenen Eintraege zurueck, damit die Edge Function warnen kann
-- ("Holt das Gateway ab?").
create function public.ticker_outbox_aufraeumen() returns integer
    language plpgsql security definer set search_path = ''
as $$
declare
    v_verfallen integer;
begin
    delete from public.ticker_outbox
     where quittiert_am is not null and quittiert_am < now() - interval '1 hour';

    with weg as (
        delete from public.ticker_outbox
         where quittiert_am is null and erstellt_am < now() - interval '5 minutes'
        returning 1
    )
    select count(*) into v_verfallen from weg;
    return v_verfallen;
end;
$$;
revoke execute on function public.ticker_outbox_aufraeumen() from public, anon, authenticated;
grant execute on function public.ticker_outbox_aufraeumen() to service_role;

comment on table public.ticker_outbox is
    'Ticker-Warteschlange. seq aus ticker_outbox_seq (nie zurueck, Start 1000000). Nur ueber die Edge Functions ticker/outbox (service_role).';
comment on table public.ticker_merk is
    'Merkzettel: welche Aktions-/Marken-ids sind schon getickert. Nur Edge Function.';

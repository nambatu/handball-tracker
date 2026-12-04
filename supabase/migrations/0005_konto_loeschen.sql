-- ===================================================================
-- 0005 Konto selbst loeschen
-- ===================================================================
-- Ein angemeldeter Benutzer kann sein eigenes Konto samt Daten loeschen.
-- Gebraucht fuer (1) die Vertragstests, die Wegwerfkonten anlegen und
-- hinterher wieder entfernen, und (2) spaeter einen "Konto loeschen"-Knopf.
--
-- Warum security definer: "authenticated" darf auf auth.users nicht
-- schreiben. Die Funktion laeuft mit den Rechten ihres Besitzers und
-- loescht ausschliesslich die Zeile mit auth.uid() - eine fremde Zeile
-- kann man ueber keinen Parameter erreichen (es gibt keinen).
--
-- Was mitgeloescht wird (on delete cascade aus 0001): profiles, states,
-- state_backups, archives, teams.
--
-- NICHT geloescht werden die Avatar-Dateien im Storage: Zeilen in
-- storage.objects per SQL zu loeschen ist bei Supabase nicht vorgesehen
-- (die Datei im Speicher bliebe als Waise zurueck). Sie bleiben liegen;
-- die naechtliche Aufraeum-Aktion (scripts/sicherung.mjs) raeumt Avatare
-- auf, die in keinem Datensatz mehr vorkommen.

create function public.konto_loeschen() returns void
    language plpgsql security definer set search_path = ''
as $$
declare
    v_uid uuid := (select auth.uid());
begin
    -- Ohne Anmeldung nichts tun (anon hat ohnehin kein Ausfuehrungsrecht).
    if v_uid is null then
        raise exception 'Nicht angemeldet' using errcode = '42501';
    end if;
    delete from auth.users where id = v_uid;
end;
$$;

revoke execute on function public.konto_loeschen() from public, anon;
grant execute on function public.konto_loeschen() to authenticated;

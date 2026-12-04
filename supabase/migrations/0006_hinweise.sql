-- ===================================================================
-- 0006 Supabase-Hinweise (Advisors) vom 04.12.2026 abgearbeitet
-- ===================================================================
-- Geprueft wurden die Sicherheits- und Leistungshinweise. Ergebnis:
--
-- 1. private.register_versuche ohne Primaerschluessel -> bekommt einen.
-- 2. public.state_backups: RLS an, aber keine Richtlinie. Gewollt: die
--    Sicherungskopie soll ueber die API gar nicht lesbar sein (nur
--    push_state schreibt sie). Als Kommentar festgehalten.
-- 3. push_state ist SECURITY DEFINER und fuer angemeldete Nutzer
--    aufrufbar. Gewollt: nur so laesst sich die rev-Pruefung nicht
--    umgehen (direktes Schreiben in states ist gesperrt). Die Funktion
--    prueft selbst auth.uid() und das Profil.
-- 4. "Leaked password protection" ist eine Einstellung im Dashboard
--    (Authentication), keine Migration.

alter table private.register_versuche
    add column if not exists id bigint generated always as identity;
do $$ begin
    if not exists (select 1 from pg_constraint
                   where conrelid = 'private.register_versuche'::regclass and contype = 'p') then
        alter table private.register_versuche add primary key (id);
    end if;
end $$;

comment on table public.state_backups is
    'Rollende Sicherung je Benutzer, nur von push_state geschrieben. Absichtlich ohne RLS-Richtlinie: ueber die API nicht lesbar.';
comment on function public.push_state(jsonb) is
    'Absichtlich SECURITY DEFINER: einziger Schreibweg fuer states, mit rev-Pruefung in einer Transaktion. Prueft auth.uid() und Profil selbst.';

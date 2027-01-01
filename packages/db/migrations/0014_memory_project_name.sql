-- A removed project's memories keep the project's name.
--
-- `memories.project_removed_at` says a memory's project was archived or
-- deleted, but once the project is deleted nothing says which project it was,
-- so search can only call it "from a removed project".
--
-- `memories.project_name` is the project's name (`containers.name`), set at
-- the same moment as `project_removed_at` and cleared with it: archiving the
-- project sets both, restoring it clears both, and deleting it keeps the name
-- while the foreign key clears `project_id`.
--
-- Backfill: memories already flagged whose project still exists (archived)
-- take its name. A project deleted before this migration is gone, so its
-- memories keep `project_name` NULL.

ALTER TABLE public.memories
  ADD COLUMN project_name text;

CREATE OR REPLACE FUNCTION public.memories_follow_project_archive() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.archived THEN
    UPDATE public.memories
       SET project_removed_at = COALESCE(NEW.archived_at, now()),
           project_name = (SELECT c.name FROM public.containers c WHERE c.id = NEW.id)
     WHERE project_id = NEW.id
       AND project_removed_at IS NULL;
  ELSE
    UPDATE public.memories
       SET project_removed_at = NULL,
           project_name = NULL
     WHERE project_id = NEW.id
       AND project_removed_at IS NOT NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- Runs before the `nodes` row goes. The `containers` row is removed by its
-- own foreign key's cascade from that delete, so it still exists here and the
-- name can be read. A memory already flagged (its project was archived first)
-- keeps the time it was archived and takes the name the project has now.
CREATE OR REPLACE FUNCTION public.memories_flag_deleted_project() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE public.memories m
     SET project_removed_at = COALESCE(m.project_removed_at, now()),
         project_name = COALESCE(
           (SELECT c.name FROM public.containers c WHERE c.id = OLD.id),
           m.project_name
         )
   WHERE m.project_id = OLD.id;
  RETURN OLD;
END;
$$;

UPDATE public.memories m
   SET project_name = c.name
  FROM public.containers c
 WHERE c.id = m.project_id
   AND m.project_removed_at IS NOT NULL;

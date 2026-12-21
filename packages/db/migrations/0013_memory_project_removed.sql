-- A removed project's memories are kept, flagged, and never recalled.
--
-- A memory associated with a project stayed active when that project was
-- archived, so recall in a workspace-wide thread (which is unscoped) still
-- pulled it in. When the project was deleted, `project_id` was cleared
-- (ON DELETE SET NULL), so the memory looked global and was recalled in every
-- project.
--
-- `memories.project_removed_at` is set when the memory's project is archived
-- or deleted and cleared when the project is restored. `project_id` still set
-- means the project is archived; `project_id` NULL with the flag set means it
-- was deleted, and such a memory is never treated as global.
--
-- Backfill: memories whose project is archived now are flagged with the time
-- it was archived. A project deleted before this migration left its memories
-- with no `project_id`, which cannot be told apart from global ones.

ALTER TABLE public.memories
  ADD COLUMN project_removed_at timestamp with time zone;

-- Archive and restore: nested projects are covered because archiving or
-- restoring a container updates each descendant container's row in turn.
CREATE FUNCTION public.memories_follow_project_archive() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.archived THEN
    UPDATE public.memories
       SET project_removed_at = COALESCE(NEW.archived_at, now())
     WHERE project_id = NEW.id
       AND project_removed_at IS NULL;
  ELSE
    UPDATE public.memories
       SET project_removed_at = NULL
     WHERE project_id = NEW.id
       AND project_removed_at IS NOT NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_f_memories_follow_project_archive
  AFTER UPDATE OF archived ON public.nodes
  FOR EACH ROW
  WHEN (NEW.type = 'container'::public.node_type AND OLD.archived IS DISTINCT FROM NEW.archived)
  EXECUTE FUNCTION public.memories_follow_project_archive();

-- Delete: runs before the row goes, so the flag is set while `project_id`
-- still names the project; the foreign key then clears `project_id`. A project
-- deleted after being archived keeps the time it was archived.
CREATE FUNCTION public.memories_flag_deleted_project() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE public.memories
     SET project_removed_at = now()
   WHERE project_id = OLD.id
     AND project_removed_at IS NULL;
  RETURN OLD;
END;
$$;

CREATE TRIGGER trg_f_memories_flag_deleted_project
  BEFORE DELETE ON public.nodes
  FOR EACH ROW
  WHEN (OLD.type = 'container'::public.node_type)
  EXECUTE FUNCTION public.memories_flag_deleted_project();

UPDATE public.memories m
   SET project_removed_at = COALESCE(n.archived_at, now())
  FROM public.nodes n
 WHERE n.id = m.project_id
   AND n.archived = true;

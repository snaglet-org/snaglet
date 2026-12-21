-- Renaming an archived project renames it on its memories.
--
-- An archived project's memories carry its name (`memories.project_name`) so
-- search can say which removed project they came from. An archived container
-- can still be renamed (the archived-node guard covers only its placement on
-- `nodes`), so its memories take the new name. A deleted project's memories
-- have no `project_id` and keep the name it had when it was deleted.

CREATE FUNCTION public.memories_follow_project_rename() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  UPDATE public.memories
     SET project_name = NEW.name
   WHERE project_id = NEW.id
     AND project_removed_at IS NOT NULL;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_memories_follow_project_rename
  AFTER UPDATE OF name ON public.containers
  FOR EACH ROW
  WHEN (OLD.name IS DISTINCT FROM NEW.name AND NEW.category = 'project')
  EXECUTE FUNCTION public.memories_follow_project_rename();

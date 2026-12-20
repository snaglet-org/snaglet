-- A memory can be associated with a project or be global to the whole workspace
-- (`memories.project_id`; NULL is global).
--
-- Until now a memory's project was worked out from its source thread, so a
-- memory whose thread was deleted (source_thread_id NULL since 0011) was
-- recalled in every project, and moving a thread moved its memories' scope.
-- `memories.project_id` holds the project container's id; NULL means
-- workspace-wide. Deleting the project makes its memories workspace-wide
-- (ON DELETE SET NULL, as table_catalog.project_id does).
--
-- Backfill: each memory takes its source thread's project, archived threads
-- included, which keeps what every memory is recalled with today. A memory
-- with no source thread, or a workspace-wide one, stays NULL.

ALTER TABLE public.memories
  ADD COLUMN project_id text
    CONSTRAINT memories_project_id_fkey REFERENCES public.nodes(id) ON DELETE SET NULL;

CREATE INDEX memories_project_idx ON public.memories USING btree (project_id);

CREATE FUNCTION public.memories_project_scope_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.project_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT public.is_project_container(NEW.project_id) THEN
    RAISE EXCEPTION
      'memories.project_id % is not a project container (memory %).',
      NEW.project_id, NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_memories_project_scope_guard
  BEFORE INSERT OR UPDATE OF project_id ON public.memories
  FOR EACH ROW EXECUTE FUNCTION public.memories_project_scope_guard();

UPDATE public.memories m
   SET project_id = t.project_id
  FROM public.nodes t
 WHERE t.id = m.source_thread_id
   AND t.type = 'thread'
   AND t.project_id IS NOT NULL;

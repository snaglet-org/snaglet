-- A memory outlives the thread it came from (#284).
--
--   1. Archiving a thread no longer archives its memories, and restoring one
--      no longer restores them: the trigger and its function go.
--   2. Deleting a thread keeps its memories and clears their
--      source_thread_id. This covers the archive TTL sweep too, which
--      hard-deletes expired threads. Deleting them on purpose stays an option
--      (thread delete with deleteMemories, thread clear with clearMemories).
--   3. Memories the old trigger archived only because their thread was
--      archived become active again, before the sweep would delete them with
--      their thread. The trigger stamped them with the thread's archived_at,
--      so a memory archived at that same instant as its still-archived source
--      thread is one of them. The links the archive removed are not restored;
--      a doc save re-creates its own links.

DROP TRIGGER trg_b3_cascade_thread_memories ON public.nodes;
DROP FUNCTION public.cascade_archive_thread_memories();

ALTER TABLE public.memories
  DROP CONSTRAINT memories_source_thread_id_fkey,
  ADD CONSTRAINT memories_source_thread_id_fkey
    FOREIGN KEY (source_thread_id) REFERENCES public.nodes(id) ON DELETE SET NULL;

UPDATE public.nodes n
   SET archived    = false,
       archived_at = NULL
  FROM public.memories m
  JOIN public.nodes t ON t.id = m.source_thread_id
 WHERE n.id = m.id
   AND n.type = 'memory'
   AND n.archived = true
   AND t.type = 'thread'
   AND t.archived = true
   AND n.archived_at = t.archived_at;

-- Release dependencies on the old enum before replacing it.
DROP TRIGGER trg_b3_cascade_thread_memories ON public.nodes;
DROP TRIGGER trg_e2_relink_doc_on_restore ON public.nodes;
ALTER TABLE public.nodes DROP CONSTRAINT nodes_thread_no_container_chk;
ALTER TYPE public.node_type RENAME TO node_type_old;

CREATE TYPE public.node_type AS ENUM (
    'container',
    'doc',
    'thread',
    'message',
    'memory',
    'thread_summary',
    'file',
    'image',
    'tool',
    'calendar_event'
);

-- The cast fails transactionally rather than deleting or remapping unexpected rows.
ALTER TABLE public.nodes ALTER COLUMN type TYPE public.node_type USING type::text::public.node_type;
DROP TYPE public.node_type_old;
ALTER TABLE public.nodes ADD CONSTRAINT nodes_thread_no_container_chk CHECK (type <> 'thread' OR container_id IS NULL);
CREATE TRIGGER trg_b3_cascade_thread_memories AFTER UPDATE OF archived ON public.nodes FOR EACH ROW WHEN (((new.type = 'thread'::public.node_type) OR (old.type = 'thread'::public.node_type))) EXECUTE FUNCTION public.cascade_archive_thread_memories();
CREATE TRIGGER trg_e2_relink_doc_on_restore AFTER UPDATE OF archived ON public.nodes FOR EACH ROW WHEN (((old.archived = true) AND (new.archived = false) AND (new.type = 'doc'::public.node_type))) EXECUTE FUNCTION public.relink_doc_on_restore();

COMMENT ON COLUMN public.nodes.sort_order IS 'Manual position among siblings, ascending. Docs, containers and images order within their container_id bucket; threads within their project_id bucket (NULL = flat), where a new thread takes slot 0 and last activity only breaks ties. A drop at slot N shifts live siblings at N or later down by one; archived rows are never rewritten (archived_node_immutable_guard).';

ALTER TABLE public.agent_activity_log DROP CONSTRAINT agent_activity_log_action_type_check;
ALTER TABLE public.agent_activity_log ADD CONSTRAINT agent_activity_log_action_type_check
    CHECK (action_type IN ('comment', 'message_reply', 'skip', 'browse_web', 'tool_call', 'tool_discovery_failure', 'thinking'));

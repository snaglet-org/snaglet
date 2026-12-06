-- New agents used to get their "ask first" flags stored twice in
-- tool_overrides: under the tool's id (shell, file) and under five old ids
-- that mean the same calls (exec_command, shell_exec, file_write, file_edit,
-- apply_patch). Agent creation no longer writes the old-id keys. This removes
-- the copies already stored, wherever removing them changes nothing:
--
--   1. The tool's own key has a requiresConfirmation flag. The resolver reads
--      that flag first and never reaches the old keys, so they are deleted.
--   2. It has none, and the old keys can be folded into it exactly: each one
--      present holds only a boolean flag, they all agree, and (for ask-first)
--      they cover every op the tool's own flag would cover. The flag moves to
--      the tool's key and the old keys are deleted.
--   3. Anything else is left as it is. The resolver still reads old-id keys,
--      so those rows keep working as before.
--
-- A thread-level flag on `file` covers every file op, reads included, while
-- the old keys cover only create and update. So on thread_participants the
-- file keys are never folded (rule 2), only deleted under rule 1.
--
-- Safe to run again: a row already cleaned is not touched.

CREATE FUNCTION pg_temp.strip_alias_override_keys(
  overrides jsonb,
  canonical text,
  -- One array per op the tool's own flag covers: the old keys that stand for it.
  old_key_groups jsonb,
  can_fold boolean
) RETURNS jsonb
LANGUAGE plpgsql
AS $$
DECLARE
  old_keys text[] := ARRAY(
    SELECT key
    FROM jsonb_array_elements(old_key_groups) AS op_group,
         jsonb_array_elements_text(op_group) AS key
  );
  present text[] := ARRAY(SELECT key FROM unnest(old_keys) AS key WHERE overrides ? key);
  own jsonb := overrides -> canonical;
  old_key text;
  entry jsonb;
  asks boolean;
  agreed boolean;
BEGIN
  IF cardinality(present) = 0 THEN
    RETURN overrides;
  END IF;

  -- Rule 1.
  IF jsonb_typeof(own) = 'object' AND own ? 'requiresConfirmation' THEN
    RETURN overrides - present;
  END IF;

  -- Rule 2.
  IF NOT can_fold OR (own IS NOT NULL AND jsonb_typeof(own) <> 'object') THEN
    RETURN overrides;
  END IF;
  FOREACH old_key IN ARRAY present LOOP
    entry := overrides -> old_key;
    IF jsonb_typeof(entry) <> 'object'
       OR entry - 'requiresConfirmation' <> '{}'::jsonb
       OR jsonb_typeof(entry -> 'requiresConfirmation') IS DISTINCT FROM 'boolean' THEN
      RETURN overrides;
    END IF;
    asks := (entry ->> 'requiresConfirmation')::boolean;
    IF agreed IS NOT NULL AND agreed <> asks THEN
      RETURN overrides;
    END IF;
    agreed := asks;
  END LOOP;
  -- Ask-first under the tool's own key covers every op group. Fold it only
  -- when the old keys already cover each one, so no op starts asking.
  IF agreed AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(old_key_groups) AS op_group
    WHERE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(op_group) AS key WHERE overrides ? key
    )
  ) THEN
    RETURN overrides;
  END IF;

  RETURN jsonb_set(
    overrides - present,
    ARRAY[canonical],
    COALESCE(own, '{}'::jsonb) || jsonb_build_object('requiresConfirmation', agreed)
  );
END;
$$;

CREATE FUNCTION pg_temp.strip_alias_override_keys(overrides jsonb, fold_file boolean)
RETURNS jsonb
LANGUAGE sql
AS $$
  SELECT pg_temp.strip_alias_override_keys(
    pg_temp.strip_alias_override_keys(
      overrides, 'shell', '[["exec_command", "shell_exec"]]'::jsonb, true
    ),
    'file',
    '[["file_write"], ["file_edit", "apply_patch"]]'::jsonb,
    fold_file
  );
$$;

UPDATE public.agents
SET tool_overrides = pg_temp.strip_alias_override_keys(tool_overrides, true)
WHERE jsonb_typeof(tool_overrides) = 'object'
  AND tool_overrides ?| ARRAY['exec_command', 'shell_exec', 'file_write', 'file_edit', 'apply_patch']
  AND tool_overrides IS DISTINCT FROM pg_temp.strip_alias_override_keys(tool_overrides, true);

UPDATE public.thread_participants
SET tool_overrides = pg_temp.strip_alias_override_keys(tool_overrides, false)
WHERE jsonb_typeof(tool_overrides) = 'object'
  AND tool_overrides ?| ARRAY['exec_command', 'shell_exec', 'file_write', 'file_edit', 'apply_patch']
  AND tool_overrides IS DISTINCT FROM pg_temp.strip_alias_override_keys(tool_overrides, false);

DROP FUNCTION pg_temp.strip_alias_override_keys(jsonb, boolean);
DROP FUNCTION pg_temp.strip_alias_override_keys(jsonb, text, jsonb, boolean);

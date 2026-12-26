-- Builtin-catalog seed. Replayed by `ensureBuiltinCatalog` on every boot and
-- by the clean-slate reset (`DatabaseBackupService.doReset`); the same rows are
-- baked into `0001_init.sql` for fresh installs. Every statement must stay
-- idempotent and free of BEGIN/COMMIT (see SEED_REPLAY_FILES in ../../migrations.ts).
--
-- DO NOTHING, never DO UPDATE: a replay must not undo a flag someone changed.

INSERT INTO public.feature_flags (id, name, enabled) VALUES
  ('feature-flag-cli-pane-ui', 'cli_pane_ui', false),
  ('feature-flag-fallback-credentials', 'fallback_credentials', false),
  ('feature-flag-hub-home', 'hub_home', true),
  ('feature-flag-local-model-removal-ui', 'local_model_removal_ui', false)
ON CONFLICT DO NOTHING;

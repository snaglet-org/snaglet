-- Adds GPT-6.3 Astra to the OpenAI and Codex catalogs (#329). The same rows are
-- in seeds/provider-models.sql. DO NOTHING keeps a row an install already has,
-- including one a person removed. Codex publishes no output limit.
INSERT INTO public.models (
  id, provider_id, model_id, display_name, description, family,
  context_window_tokens, max_output_tokens, supports_tools, supports_vision,
  supports_reasoning, type, dimensions, sort_order, metadata
) VALUES
  ('openai:gpt-6.3-astra', 'openai', 'gpt-6.3-astra', 'GPT-6.3 Astra', '', 'gpt-6', 1050000, 128000, true, true, true, 'llm', NULL, 999, '{}'::jsonb),
  ('codex:gpt-6.3-astra', 'codex', 'gpt-6.3-astra', 'GPT-6.3 Astra', '', 'gpt-6', 272000, NULL, true, true, true, 'llm', NULL, 999, '{}'::jsonb)
ON CONFLICT DO NOTHING;

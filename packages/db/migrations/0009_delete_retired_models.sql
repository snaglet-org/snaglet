-- Models gone for everyone leave the catalog: codex-latest is no longer in
-- OpenAI's Codex catalog (the Codex CLI rejects it, and API-key calls 404),
-- and Anthropic retired claude-sonnet-4-5 on Nov 30, 2026
-- (anthropic.com/news/model-deprecations). The seed file no longer inserts
-- them, so they stay gone on fresh installs and resets; this removes the
-- rows existing installs already seeded. The other Codex models are only
-- refused with ChatGPT sign-in, so they stay for API-key users.
DELETE FROM public.models
WHERE id IN (
  'codex:codex-latest',
  'anthropic:claude-sonnet-4-5',
  'anthropic:claude-sonnet-4-5-20250929'
);

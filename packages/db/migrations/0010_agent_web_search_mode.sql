ALTER TABLE public.agents
    ADD COLUMN web_search_mode text NOT NULL DEFAULT 'off'
    CHECK (web_search_mode IN ('off', 'cached', 'live'));

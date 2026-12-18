ALTER TABLE public.agents
    ADD COLUMN web_search_mode text NOT NULL DEFAULT 'live'
    CHECK (web_search_mode IN ('off', 'cached', 'live'));

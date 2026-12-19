-- Only threads created during an uninterrupted grant may use that level of web access.
ALTER TABLE public.agents
  ADD COLUMN web_search_mode text NOT NULL DEFAULT 'live'
    CHECK (web_search_mode IN ('off', 'cached', 'live')),
  ADD COLUMN web_search_cached_since timestamptz,
  ADD COLUMN web_search_live_since timestamptz;

UPDATE public.agents
   SET web_search_cached_since = created_at, web_search_live_since = created_at
 WHERE web_search_mode = 'live';

CREATE FUNCTION public.track_web_search_grants() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.web_search_mode = 'off' THEN
    NEW.web_search_cached_since := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.web_search_mode = 'off' THEN
    NEW.web_search_cached_since := now();
  END IF;
  IF NEW.web_search_mode <> 'live' THEN
    NEW.web_search_live_since := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.web_search_mode <> 'live' THEN
    NEW.web_search_live_since := now();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER track_web_search_grants
BEFORE INSERT OR UPDATE OF web_search_mode ON public.agents
FOR EACH ROW EXECUTE FUNCTION public.track_web_search_grants();

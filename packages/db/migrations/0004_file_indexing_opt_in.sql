-- Change only future inserts; existing project choices and indexes stay intact.
ALTER TABLE public.containers ALTER COLUMN file_indexing_enabled SET DEFAULT false;

-- Status and episodes set in the admin panel for a title on my OglądajAnime list.
-- JSON: { status, watched, baseStatus, baseWatched }. The base is what OglądajAnime said when
-- I made the change; once the list says something else, the list wins again (see src/lib/annotations.ts).
ALTER TABLE annotations ADD COLUMN progress TEXT;

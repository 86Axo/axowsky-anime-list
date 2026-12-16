-- "No score" set in the admin panel: the title shows no score, whatever my OglądajAnime list or my
-- own refined score says (the refined score is kept, for when the mark is taken off). 1 = no score.
ALTER TABLE annotations ADD COLUMN no_score INTEGER NOT NULL DEFAULT 0;

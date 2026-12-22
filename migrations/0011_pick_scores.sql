-- My scores (1–100) for the favorite character and the best episode of a title. A character picked
-- for several titles has one score: the write API keeps it the same in all their rows.
ALTER TABLE annotations ADD COLUMN favorite_character_score INTEGER;
ALTER TABLE annotations ADD COLUMN best_episode_score INTEGER;

-- The best episode of a title, picked in the admin panel: its number, and its name if I gave one.
ALTER TABLE annotations ADD COLUMN best_episode INTEGER;
ALTER TABLE annotations ADD COLUMN best_episode_title TEXT;

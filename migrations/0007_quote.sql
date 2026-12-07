-- A favorite quote or scene from the title, and who says it (optional). Shown in the details panel.
ALTER TABLE annotations ADD COLUMN quote TEXT;
ALTER TABLE annotations ADD COLUMN quote_by TEXT;

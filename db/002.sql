ALTER TABLE versions ADD COLUMN provider text NOT NULL DEFAULT 'mock' CHECK(provider IN ('mock','ollama'));
ALTER TABLE runs ADD COLUMN context text;

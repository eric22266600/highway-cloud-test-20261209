CREATE TABLE workers_ai_budget (
  day TEXT PRIMARY KEY,
  calls INTEGER NOT NULL CHECK (calls BETWEEN 1 AND 50)
);

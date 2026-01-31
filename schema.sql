-- FlarePulse Database Schema
-- D1 SQLite database for storing product feedback

-- Drop existing table if exists (for fresh migrations)
DROP TABLE IF EXISTS feedback;

-- Main feedback table
CREATE TABLE feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    content TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('GitHub', 'Discord', 'Support', 'Twitter', 'Email', 'Forum')),
    sentiment TEXT NOT NULL CHECK (sentiment IN ('positive', 'neutral', 'negative')),
    urgency INTEGER NOT NULL CHECK (urgency >= 1 AND urgency <= 5),
    tags TEXT NOT NULL DEFAULT '[]',  -- JSON array of tags
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Indexes for common queries
CREATE INDEX idx_feedback_sentiment ON feedback(sentiment);
CREATE INDEX idx_feedback_source ON feedback(source);
CREATE INDEX idx_feedback_urgency ON feedback(urgency);
CREATE INDEX idx_feedback_created_at ON feedback(created_at);

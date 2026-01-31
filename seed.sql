-- FlarePulse Mock Data Seed
-- Realistic product feedback from various sources

INSERT INTO feedback (content, source, sentiment, urgency, tags, created_at) VALUES

-- Negative feedback - High urgency (frustrated users)
('The API keeps returning 500 errors randomly. This is broken and blocking our production deployment. We might need to switch providers if this isn''t fixed ASAP.', 'GitHub', 'negative', 5, '["bug", "performance"]', datetime('now', '-1 hour')),

('I''m so frustrated with the documentation. Spent 3 hours trying to figure out how to set up Workers AI and the docs are completely outdated. The code examples don''t even work!', 'Discord', 'negative', 4, '["documentation", "ux_issue"]', datetime('now', '-2 hours')),

('Your billing dashboard is impossible to understand. I can''t tell why my bill doubled last month. Considering leaving for a competitor with transparent pricing.', 'Support', 'negative', 5, '["ux_issue", "pricing"]', datetime('now', '-3 hours')),

('The D1 database keeps losing my data during migrations. This bug is critical - we lost customer records!', 'GitHub', 'negative', 5, '["bug", "security"]', datetime('now', '-4 hours')),

('Workers deployment is broken again. Getting timeout errors on every deploy attempt. This has been happening for 2 days now.', 'Twitter', 'negative', 4, '["bug", "performance"]', datetime('now', '-5 hours')),

-- Negative feedback - Medium urgency
('The error messages are cryptic and unhelpful. When something fails, I have no idea what went wrong or how to fix it.', 'Discord', 'negative', 3, '["ux_issue", "documentation"]', datetime('now', '-6 hours')),

('Vectorize is slow for large datasets. Expected better performance from a modern vector database.', 'GitHub', 'negative', 3, '["performance"]', datetime('now', '-7 hours')),

('The dashboard UI is cluttered and confusing. Too many options, can''t find what I need.', 'Support', 'negative', 2, '["ux_issue"]', datetime('now', '-8 hours')),

-- Neutral feedback
('How do I connect Workers AI to my existing D1 database? The docs mention it but don''t show a complete example.', 'Discord', 'neutral', 2, '["documentation", "feature_request"]', datetime('now', '-9 hours')),

('Is there a way to get better observability for my Workers? Would be nice to see detailed logs.', 'Forum', 'neutral', 2, '["feature_request"]', datetime('now', '-10 hours')),

('The free tier limits seem reasonable but it would help to have clearer documentation on when charges kick in.', 'Twitter', 'neutral', 2, '["documentation", "pricing"]', datetime('now', '-11 hours')),

('Just started using Cloudflare Workers. The onboarding was okay but took longer than expected to understand the concepts.', 'Discord', 'neutral', 2, '["documentation", "ux_issue"]', datetime('now', '-12 hours')),

('Feature request: It would be great to have native TypeScript support without needing extra configuration.', 'GitHub', 'neutral', 2, '["feature_request"]', datetime('now', '-1 day')),

('Can someone explain the difference between KV and D1? The use cases aren''t clear from the docs.', 'Discord', 'neutral', 2, '["documentation"]', datetime('now', '-1 day', '-2 hours')),

-- Positive feedback
('Just migrated our entire backend to Cloudflare Workers and the performance improvement is incredible! 50% faster response times.', 'Twitter', 'positive', 1, '["performance"]', datetime('now', '-1 day', '-3 hours')),

('The Workers AI integration is amazing! Got sentiment analysis working in 10 minutes. Great developer experience.', 'Discord', 'positive', 1, '["feature_request"]', datetime('now', '-1 day', '-4 hours')),

('Shoutout to the Cloudflare support team - they resolved my issue within an hour. Excellent service!', 'Twitter', 'positive', 1, '["support"]', datetime('now', '-1 day', '-5 hours')),

('D1 database is exactly what I needed - serverless SQL that just works. Love how easy it was to set up.', 'GitHub', 'positive', 1, '["feature_request"]', datetime('now', '-1 day', '-6 hours')),

('The new dashboard redesign is much cleaner. Finding settings is so much easier now. Thank you!', 'Discord', 'positive', 1, '["ux_issue"]', datetime('now', '-2 days')),

('Vectorize + Workers AI is a game changer for our search functionality. Semantic search setup was surprisingly simple.', 'Forum', 'positive', 1, '["feature_request", "documentation"]', datetime('now', '-2 days', '-1 hour')),

('Your documentation for Workers has improved significantly. The tutorials are clear and the examples actually work!', 'GitHub', 'positive', 1, '["documentation"]', datetime('now', '-2 days', '-2 hours')),

('Been using Cloudflare for 3 years and the platform keeps getting better. The developer tools are best-in-class.', 'Twitter', 'positive', 1, '["feature_request"]', datetime('now', '-2 days', '-3 hours')),

-- More varied feedback
('The wrangler CLI could use better error handling. Sometimes it fails silently which is confusing.', 'GitHub', 'negative', 3, '["bug", "ux_issue"]', datetime('now', '-3 days')),

('Would love to see better integration with VS Code. An official extension would be helpful.', 'Discord', 'neutral', 2, '["feature_request"]', datetime('now', '-3 days', '-1 hour')),

('The pricing calculator doesn''t account for all the edge cases. My actual bill was different from the estimate.', 'Support', 'negative', 3, '["pricing", "ux_issue"]', datetime('now', '-3 days', '-2 hours')),

('Quick question: Is there a way to schedule Workers to run at specific times? Like cron jobs?', 'Forum', 'neutral', 2, '["feature_request", "documentation"]', datetime('now', '-3 days', '-3 hours')),

('The R2 storage integration with Workers is seamless. Migrated from S3 and couldn''t be happier.', 'GitHub', 'positive', 1, '["feature_request"]', datetime('now', '-4 days')),

('Please add dark mode to the dashboard! My eyes hurt during late-night debugging sessions.', 'Discord', 'neutral', 2, '["feature_request", "ux_issue"]', datetime('now', '-4 days', '-1 hour')),

('API rate limiting documentation is confusing. Got blocked without understanding why or how to fix it.', 'Support', 'negative', 4, '["documentation", "ux_issue"]', datetime('now', '-4 days', '-2 hours')),

('Impressed with how well the global edge network performs. Our users in Asia are seeing much better latency.', 'Twitter', 'positive', 1, '["performance"]', datetime('now', '-5 days'));

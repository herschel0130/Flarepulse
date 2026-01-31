/**
 * FlarePulse - AI-Powered Product Signal Processor
 * Main entry point for Cloudflare Workers
 */

import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { Env, Feedback, FeedbackRow, DashboardStats, SearchResult, ChatResponse } from './types';
import { analyzeFeedback, generateEmbedding, generateSummary, answerQuestion } from './ai';

const app = new Hono<{ Bindings: Env }>();

// Enable CORS for frontend
app.use('/*', cors());

// Health check
app.get('/api/health', (c) => {
  return c.json({ status: 'ok', service: 'FlarePulse API' });
});

/**
 * GET /api/dashboard - Get dashboard statistics
 */
app.get('/api/dashboard', async (c) => {
  try {
    const db = c.env.DB;

    // Get all feedback for statistics
    const result = await db.prepare('SELECT * FROM feedback').all<FeedbackRow>();
    const feedbackList = result.results || [];

    const stats: DashboardStats = {
      total: feedbackList.length,
      positive: 0,
      neutral: 0,
      negative: 0,
      urgentCount: 0,
      bySource: {},
      byTag: {},
    };

    for (const row of feedbackList) {
      // Count sentiments
      if (row.sentiment === 'positive') stats.positive++;
      else if (row.sentiment === 'negative') stats.negative++;
      else stats.neutral++;

      // Count urgent items (urgency >= 4)
      if (row.urgency >= 4) stats.urgentCount++;

      // Count by source
      stats.bySource[row.source] = (stats.bySource[row.source] || 0) + 1;

      // Count by tags
      try {
        const tags = JSON.parse(row.tags) as string[];
        for (const tag of tags) {
          stats.byTag[tag] = (stats.byTag[tag] || 0) + 1;
        }
      } catch {
        // Skip invalid tags
      }
    }

    return c.json(stats);
  } catch (error) {
    console.error('Dashboard error:', error);
    return c.json({ error: 'Failed to fetch dashboard stats' }, 500);
  }
});

/**
 * GET /api/feedback - Get all feedback with optional filters
 */
app.get('/api/feedback', async (c) => {
  try {
    const db = c.env.DB;
    const sentiment = c.req.query('sentiment');
    const source = c.req.query('source');
    const tag = c.req.query('tag');
    const urgent = c.req.query('urgent');

    let query = 'SELECT * FROM feedback WHERE 1=1';
    const params: string[] = [];

    if (sentiment) {
      query += ' AND sentiment = ?';
      params.push(sentiment);
    }

    if (source) {
      query += ' AND source = ?';
      params.push(source);
    }

    if (urgent === 'true') {
      query += ' AND urgency >= 4';
    }

    query += ' ORDER BY urgency DESC, created_at DESC';

    const result = await db.prepare(query).bind(...params).all<FeedbackRow>();
    
    const feedback: Feedback[] = (result.results || []).map((row) => ({
      ...row,
      tags: JSON.parse(row.tags),
    }));

    // Filter by tag if specified (post-query filter since tags is JSON)
    if (tag) {
      return c.json(feedback.filter((f) => f.tags.includes(tag)));
    }

    return c.json(feedback);
  } catch (error) {
    console.error('Feedback fetch error:', error);
    return c.json({ error: 'Failed to fetch feedback' }, 500);
  }
});

/**
 * GET /api/feedback/urgent - Get urgent feedback items
 */
app.get('/api/feedback/urgent', async (c) => {
  try {
    const db = c.env.DB;
    const result = await db
      .prepare('SELECT * FROM feedback WHERE urgency >= 4 ORDER BY urgency DESC, created_at DESC LIMIT 10')
      .all<FeedbackRow>();

    const feedback: Feedback[] = (result.results || []).map((row) => ({
      ...row,
      tags: JSON.parse(row.tags),
    }));

    return c.json(feedback);
  } catch (error) {
    console.error('Urgent feedback error:', error);
    return c.json({ error: 'Failed to fetch urgent feedback' }, 500);
  }
});

/**
 * POST /api/feedback - Add new feedback with AI analysis
 */
app.post('/api/feedback', async (c) => {
  try {
    const db = c.env.DB;
    const ai = c.env.AI;
    const vectorize = c.env.VECTORIZE;

    const body = await c.req.json<{ content: string; source: string }>();
    
    if (!body.content || !body.source) {
      return c.json({ error: 'Content and source are required' }, 400);
    }

    // Analyze feedback with AI
    const analysis = await analyzeFeedback(ai, body.content);

    // Insert into database
    const result = await db
      .prepare(
        'INSERT INTO feedback (content, source, sentiment, urgency, tags, created_at) VALUES (?, ?, ?, ?, ?, datetime("now")) RETURNING *'
      )
      .bind(
        body.content,
        body.source,
        analysis.sentiment,
        analysis.urgency,
        JSON.stringify(analysis.tags)
      )
      .first<FeedbackRow>();

    if (result) {
      // Generate and store embedding for semantic search
      const embedding = await generateEmbedding(ai, body.content);
      if (embedding.length > 0) {
        try {
          await vectorize.upsert([
            {
              id: result.id.toString(),
              values: embedding,
              metadata: {
                content: body.content,
                source: body.source,
                sentiment: analysis.sentiment,
              },
            },
          ]);
        } catch (vectorError) {
          console.error('Vectorize upsert error:', vectorError);
          // Continue even if vectorize fails
        }
      }

      const feedback: Feedback = {
        ...result,
        tags: JSON.parse(result.tags),
      };

      return c.json(feedback, 201);
    }

    return c.json({ error: 'Failed to create feedback' }, 500);
  } catch (error) {
    console.error('Feedback creation error:', error);
    return c.json({ error: 'Failed to create feedback' }, 500);
  }
});

/**
 * POST /api/search - Semantic search for feedback
 */
app.post('/api/search', async (c) => {
  try {
    const ai = c.env.AI;
    const db = c.env.DB;
    const vectorize = c.env.VECTORIZE;

    const body = await c.req.json<{ query: string; limit?: number }>();
    
    if (!body.query) {
      return c.json({ error: 'Query is required' }, 400);
    }

    const limit = body.limit || 5;

    // Generate embedding for the query
    const queryEmbedding = await generateEmbedding(ai, body.query);
    
    if (queryEmbedding.length === 0) {
      // Fallback to simple text search
      const result = await db
        .prepare('SELECT * FROM feedback WHERE content LIKE ? LIMIT ?')
        .bind(`%${body.query}%`, limit)
        .all<FeedbackRow>();

      const feedback: SearchResult[] = (result.results || []).map((row) => ({
        feedback: { ...row, tags: JSON.parse(row.tags) },
        score: 0.5,
      }));

      return c.json(feedback);
    }

    // Search for similar vectors
    const vectorResults = await vectorize.query(queryEmbedding, { topK: limit });

    // Fetch full feedback records for the results
    const results: SearchResult[] = [];
    for (const match of vectorResults.matches || []) {
      const row = await db
        .prepare('SELECT * FROM feedback WHERE id = ?')
        .bind(parseInt(match.id))
        .first<FeedbackRow>();

      if (row) {
        results.push({
          feedback: { ...row, tags: JSON.parse(row.tags) },
          score: match.score,
        });
      }
    }

    return c.json(results);
  } catch (error) {
    console.error('Search error:', error);
    return c.json({ error: 'Search failed' }, 500);
  }
});

/**
 * POST /api/similar/:id - Find similar feedback items
 */
app.post('/api/similar/:id', async (c) => {
  try {
    const ai = c.env.AI;
    const db = c.env.DB;
    const vectorize = c.env.VECTORIZE;
    const id = c.req.param('id');

    // Get the original feedback
    const original = await db
      .prepare('SELECT * FROM feedback WHERE id = ?')
      .bind(id)
      .first<FeedbackRow>();

    if (!original) {
      return c.json({ error: 'Feedback not found' }, 404);
    }

    // Generate embedding and search for similar
    const embedding = await generateEmbedding(ai, original.content);
    
    if (embedding.length === 0) {
      return c.json([]);
    }

    const vectorResults = await vectorize.query(embedding, { topK: 6 });

    // Fetch full records, excluding the original
    const results: SearchResult[] = [];
    for (const match of vectorResults.matches || []) {
      if (match.id === id) continue; // Skip the original

      const row = await db
        .prepare('SELECT * FROM feedback WHERE id = ?')
        .bind(parseInt(match.id))
        .first<FeedbackRow>();

      if (row) {
        results.push({
          feedback: { ...row, tags: JSON.parse(row.tags) },
          score: match.score,
        });
      }
    }

    return c.json(results.slice(0, 5));
  } catch (error) {
    console.error('Similar search error:', error);
    return c.json({ error: 'Failed to find similar feedback' }, 500);
  }
});

/**
 * POST /api/chat - Ask questions about feedback using RAG
 */
app.post('/api/chat', async (c) => {
  try {
    const ai = c.env.AI;
    const db = c.env.DB;
    const vectorize = c.env.VECTORIZE;

    const body = await c.req.json<{ question: string }>();
    
    if (!body.question) {
      return c.json({ error: 'Question is required' }, 400);
    }

    // Generate embedding for the question
    const questionEmbedding = await generateEmbedding(ai, body.question);
    
    let relevantFeedback: Feedback[] = [];

    if (questionEmbedding.length > 0) {
      // Find relevant feedback using vector search
      const vectorResults = await vectorize.query(questionEmbedding, { topK: 5 });

      for (const match of vectorResults.matches || []) {
        const row = await db
          .prepare('SELECT * FROM feedback WHERE id = ?')
          .bind(parseInt(match.id))
          .first<FeedbackRow>();

        if (row) {
          relevantFeedback.push({ ...row, tags: JSON.parse(row.tags) });
        }
      }
    }

    // If no vector results, fall back to recent feedback
    if (relevantFeedback.length === 0) {
      const result = await db
        .prepare('SELECT * FROM feedback ORDER BY created_at DESC LIMIT 10')
        .all<FeedbackRow>();

      relevantFeedback = (result.results || []).map((row) => ({
        ...row,
        tags: JSON.parse(row.tags),
      }));
    }

    // Generate answer using AI
    const answer = await answerQuestion(ai, body.question, relevantFeedback);

    const response: ChatResponse = {
      answer,
      sources: relevantFeedback,
    };

    return c.json(response);
  } catch (error) {
    console.error('Chat error:', error);
    return c.json({ error: 'Failed to answer question' }, 500);
  }
});

/**
 * POST /api/summarize - Generate a summary for selected feedback
 */
app.post('/api/summarize', async (c) => {
  try {
    const ai = c.env.AI;
    const db = c.env.DB;

    const body = await c.req.json<{ ids: number[] }>();
    
    if (!body.ids || body.ids.length === 0) {
      return c.json({ error: 'Feedback IDs are required' }, 400);
    }

    // Fetch the selected feedback items
    const placeholders = body.ids.map(() => '?').join(',');
    const result = await db
      .prepare(`SELECT * FROM feedback WHERE id IN (${placeholders})`)
      .bind(...body.ids)
      .all<FeedbackRow>();

    const feedbackItems: Feedback[] = (result.results || []).map((row) => ({
      ...row,
      tags: JSON.parse(row.tags),
    }));

    if (feedbackItems.length === 0) {
      return c.json({ error: 'No feedback found for the given IDs' }, 404);
    }

    // Generate summary
    const summary = await generateSummary(ai, feedbackItems);

    return c.json({ summary, feedbackCount: feedbackItems.length });
  } catch (error) {
    console.error('Summarize error:', error);
    return c.json({ error: 'Failed to generate summary' }, 500);
  }
});

/**
 * Serve static files for the frontend
 */
app.get('*', async (c) => {
  // For non-API routes, serve the frontend
  return c.html(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>FlarePulse - AI-Powered Product Signal Processor</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script src="https://unpkg.com/lucide@latest"></script>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&display=swap');
    body { font-family: 'Inter', sans-serif; }
    .gradient-bg { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); }
    .card-shadow { box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06); }
    .pulse-animation { animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite; }
    @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: .5; } }
    .sentiment-positive { background-color: #10B981; }
    .sentiment-neutral { background-color: #6B7280; }
    .sentiment-negative { background-color: #EF4444; }
  </style>
</head>
<body class="bg-gray-50 min-h-screen">
  <div id="app">
    <!-- Header -->
    <header class="gradient-bg text-white py-6 px-8 shadow-lg">
      <div class="max-w-7xl mx-auto flex items-center justify-between">
        <div class="flex items-center space-x-3">
          <div class="w-10 h-10 bg-white/20 rounded-lg flex items-center justify-center">
            <i data-lucide="zap" class="w-6 h-6"></i>
          </div>
          <div>
            <h1 class="text-2xl font-bold">FlarePulse</h1>
            <p class="text-sm text-white/80">AI-Powered Product Signal Processor</p>
          </div>
        </div>
        <nav class="flex space-x-4">
          <button onclick="showTab('dashboard')" class="tab-btn px-4 py-2 rounded-lg bg-white/20 hover:bg-white/30 transition" data-tab="dashboard">
            <i data-lucide="layout-dashboard" class="w-4 h-4 inline mr-2"></i>Dashboard
          </button>
          <button onclick="showTab('search')" class="tab-btn px-4 py-2 rounded-lg hover:bg-white/20 transition" data-tab="search">
            <i data-lucide="search" class="w-4 h-4 inline mr-2"></i>Insights
          </button>
          <button onclick="showTab('feedback')" class="tab-btn px-4 py-2 rounded-lg hover:bg-white/20 transition" data-tab="feedback">
            <i data-lucide="message-square" class="w-4 h-4 inline mr-2"></i>Feedback
          </button>
        </nav>
      </div>
    </header>

    <!-- Main Content -->
    <main class="max-w-7xl mx-auto py-8 px-8">
      
      <!-- Dashboard Tab -->
      <div id="dashboard-tab" class="tab-content">
        <!-- Stats Cards -->
        <div class="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
          <div class="bg-white rounded-xl p-6 card-shadow">
            <div class="flex items-center justify-between">
              <div>
                <p class="text-gray-500 text-sm">Total Feedback</p>
                <p id="stat-total" class="text-3xl font-bold text-gray-800">-</p>
              </div>
              <div class="w-12 h-12 bg-blue-100 rounded-lg flex items-center justify-center">
                <i data-lucide="inbox" class="w-6 h-6 text-blue-600"></i>
              </div>
            </div>
          </div>
          <div class="bg-white rounded-xl p-6 card-shadow">
            <div class="flex items-center justify-between">
              <div>
                <p class="text-gray-500 text-sm">Positive</p>
                <p id="stat-positive" class="text-3xl font-bold text-green-600">-</p>
              </div>
              <div class="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center">
                <i data-lucide="smile" class="w-6 h-6 text-green-600"></i>
              </div>
            </div>
          </div>
          <div class="bg-white rounded-xl p-6 card-shadow">
            <div class="flex items-center justify-between">
              <div>
                <p class="text-gray-500 text-sm">Negative</p>
                <p id="stat-negative" class="text-3xl font-bold text-red-600">-</p>
              </div>
              <div class="w-12 h-12 bg-red-100 rounded-lg flex items-center justify-center">
                <i data-lucide="frown" class="w-6 h-6 text-red-600"></i>
              </div>
            </div>
          </div>
          <div class="bg-white rounded-xl p-6 card-shadow">
            <div class="flex items-center justify-between">
              <div>
                <p class="text-gray-500 text-sm">Urgent Signals</p>
                <p id="stat-urgent" class="text-3xl font-bold text-orange-600">-</p>
              </div>
              <div class="w-12 h-12 bg-orange-100 rounded-lg flex items-center justify-center">
                <i data-lucide="alert-triangle" class="w-6 h-6 text-orange-600"></i>
              </div>
            </div>
          </div>
        </div>

        <!-- Sentiment Distribution & Urgent Alerts -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          <!-- Sentiment Bubble Chart -->
          <div class="bg-white rounded-xl p-6 card-shadow">
            <h3 class="text-lg font-semibold text-gray-800 mb-4 flex items-center">
              <i data-lucide="pie-chart" class="w-5 h-5 mr-2 text-purple-600"></i>
              Sentiment Distribution
            </h3>
            <div id="sentiment-chart" class="flex items-center justify-center h-48">
              <!-- Sentiment bubbles will be rendered here -->
            </div>
            <div class="flex justify-center space-x-6 mt-4">
              <div class="flex items-center"><span class="w-3 h-3 rounded-full sentiment-positive mr-2"></span>Positive</div>
              <div class="flex items-center"><span class="w-3 h-3 rounded-full sentiment-neutral mr-2"></span>Neutral</div>
              <div class="flex items-center"><span class="w-3 h-3 rounded-full sentiment-negative mr-2"></span>Negative</div>
            </div>
          </div>

          <!-- Urgent Signals -->
          <div class="bg-white rounded-xl p-6 card-shadow">
            <h3 class="text-lg font-semibold text-gray-800 mb-4 flex items-center">
              <i data-lucide="flame" class="w-5 h-5 mr-2 text-red-600"></i>
              Urgent Signals
              <span class="ml-2 px-2 py-1 text-xs bg-red-100 text-red-600 rounded-full pulse-animation">LIVE</span>
            </h3>
            <div id="urgent-list" class="space-y-3 max-h-48 overflow-y-auto">
              <!-- Urgent items will be rendered here -->
            </div>
          </div>
        </div>

        <!-- Source & Tag Distribution -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div class="bg-white rounded-xl p-6 card-shadow">
            <h3 class="text-lg font-semibold text-gray-800 mb-4 flex items-center">
              <i data-lucide="git-branch" class="w-5 h-5 mr-2 text-blue-600"></i>
              By Source
            </h3>
            <div id="source-chart" class="space-y-3">
              <!-- Source bars will be rendered here -->
            </div>
          </div>
          <div class="bg-white rounded-xl p-6 card-shadow">
            <h3 class="text-lg font-semibold text-gray-800 mb-4 flex items-center">
              <i data-lucide="tag" class="w-5 h-5 mr-2 text-green-600"></i>
              By Category
            </h3>
            <div id="tag-chart" class="space-y-3">
              <!-- Tag bars will be rendered here -->
            </div>
          </div>
        </div>
      </div>

      <!-- Search/Insights Tab -->
      <div id="search-tab" class="tab-content hidden">
        <div class="bg-white rounded-xl p-6 card-shadow mb-6">
          <h3 class="text-lg font-semibold text-gray-800 mb-4 flex items-center">
            <i data-lucide="message-circle" class="w-5 h-5 mr-2 text-purple-600"></i>
            Ask Your Data
          </h3>
          <p class="text-gray-600 mb-4">Ask natural language questions about your feedback data. Examples:</p>
          <div class="flex flex-wrap gap-2 mb-4">
            <button onclick="askQuestion('What are users complaining about regarding documentation?')" class="px-3 py-1 bg-gray-100 hover:bg-gray-200 rounded-full text-sm text-gray-700">
              "What are users complaining about regarding documentation?"
            </button>
            <button onclick="askQuestion('What are the most common feature requests?')" class="px-3 py-1 bg-gray-100 hover:bg-gray-200 rounded-full text-sm text-gray-700">
              "What are the most common feature requests?"
            </button>
            <button onclick="askQuestion('Show me frustrated users')" class="px-3 py-1 bg-gray-100 hover:bg-gray-200 rounded-full text-sm text-gray-700">
              "Show me frustrated users"
            </button>
          </div>
          <div class="flex space-x-4">
            <input type="text" id="question-input" placeholder="Ask a question about your feedback..." 
              class="flex-1 px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 focus:border-transparent">
            <button onclick="submitQuestion()" class="px-6 py-3 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition flex items-center">
              <i data-lucide="send" class="w-4 h-4 mr-2"></i>Ask
            </button>
          </div>
        </div>

        <!-- Answer Section -->
        <div id="answer-section" class="hidden">
          <div class="bg-white rounded-xl p-6 card-shadow mb-6">
            <h4 class="text-lg font-semibold text-gray-800 mb-3 flex items-center">
              <i data-lucide="sparkles" class="w-5 h-5 mr-2 text-yellow-500"></i>
              AI Insight
            </h4>
            <p id="ai-answer" class="text-gray-700 whitespace-pre-wrap"></p>
          </div>
          <div class="bg-white rounded-xl p-6 card-shadow">
            <h4 class="text-lg font-semibold text-gray-800 mb-3">Related Feedback</h4>
            <div id="related-feedback" class="space-y-3">
              <!-- Related feedback will be rendered here -->
            </div>
          </div>
        </div>

        <!-- Semantic Search -->
        <div class="bg-white rounded-xl p-6 card-shadow mt-6">
          <h3 class="text-lg font-semibold text-gray-800 mb-4 flex items-center">
            <i data-lucide="search" class="w-5 h-5 mr-2 text-blue-600"></i>
            Semantic Search
          </h3>
          <div class="flex space-x-4 mb-4">
            <input type="text" id="search-input" placeholder="Search for similar feedback..." 
              class="flex-1 px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent">
            <button onclick="semanticSearch()" class="px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition">
              Search
            </button>
          </div>
          <div id="search-results" class="space-y-3">
            <!-- Search results will be rendered here -->
          </div>
        </div>
      </div>

      <!-- Feedback Tab -->
      <div id="feedback-tab" class="tab-content hidden">
        <!-- Add Feedback Form -->
        <div class="bg-white rounded-xl p-6 card-shadow mb-6">
          <h3 class="text-lg font-semibold text-gray-800 mb-4 flex items-center">
            <i data-lucide="plus-circle" class="w-5 h-5 mr-2 text-green-600"></i>
            Add New Feedback
          </h3>
          <div class="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div class="md:col-span-3">
              <textarea id="new-feedback" placeholder="Enter customer feedback..." 
                class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent" rows="3"></textarea>
            </div>
            <div class="space-y-3">
              <select id="feedback-source" class="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500">
                <option value="GitHub">GitHub</option>
                <option value="Discord">Discord</option>
                <option value="Support">Support Ticket</option>
                <option value="Twitter">Twitter/X</option>
                <option value="Email">Email</option>
              </select>
              <button onclick="addFeedback()" class="w-full px-4 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 transition">
                <i data-lucide="send" class="w-4 h-4 inline mr-2"></i>Submit
              </button>
            </div>
          </div>
        </div>

        <!-- Filters -->
        <div class="bg-white rounded-xl p-4 card-shadow mb-6">
          <div class="flex flex-wrap items-center gap-4">
            <span class="text-gray-600 font-medium">Filters:</span>
            <select id="filter-sentiment" onchange="loadFeedback()" class="px-3 py-2 border border-gray-300 rounded-lg">
              <option value="">All Sentiments</option>
              <option value="positive">Positive</option>
              <option value="neutral">Neutral</option>
              <option value="negative">Negative</option>
            </select>
            <select id="filter-source" onchange="loadFeedback()" class="px-3 py-2 border border-gray-300 rounded-lg">
              <option value="">All Sources</option>
              <option value="GitHub">GitHub</option>
              <option value="Discord">Discord</option>
              <option value="Support">Support</option>
              <option value="Twitter">Twitter</option>
              <option value="Email">Email</option>
            </select>
            <label class="flex items-center">
              <input type="checkbox" id="filter-urgent" onchange="loadFeedback()" class="mr-2">
              <span class="text-gray-700">Urgent Only</span>
            </label>
            <button onclick="generateSummaryForSelected()" id="summarize-btn" class="ml-auto px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition disabled:opacity-50" disabled>
              <i data-lucide="file-text" class="w-4 h-4 inline mr-2"></i>Generate Summary
            </button>
          </div>
        </div>

        <!-- Feedback List -->
        <div id="feedback-list" class="space-y-4">
          <!-- Feedback items will be rendered here -->
        </div>

        <!-- Summary Modal -->
        <div id="summary-modal" class="fixed inset-0 bg-black/50 hidden items-center justify-center z-50">
          <div class="bg-white rounded-xl p-6 max-w-2xl w-full mx-4 max-h-[80vh] overflow-y-auto">
            <div class="flex items-center justify-between mb-4">
              <h3 class="text-lg font-semibold text-gray-800">Generated Summary</h3>
              <button onclick="closeSummaryModal()" class="text-gray-500 hover:text-gray-700">
                <i data-lucide="x" class="w-6 h-6"></i>
              </button>
            </div>
            <div id="summary-content" class="prose max-w-none text-gray-700 whitespace-pre-wrap"></div>
            <div class="mt-4 flex justify-end space-x-3">
              <button onclick="copySummary()" class="px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition">
                <i data-lucide="copy" class="w-4 h-4 inline mr-2"></i>Copy
              </button>
              <button onclick="closeSummaryModal()" class="px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition">
                Done
              </button>
            </div>
          </div>
        </div>
      </div>

    </main>
  </div>

  <script>
    // Initialize Lucide icons
    lucide.createIcons();

    // State
    let selectedFeedbackIds = new Set();
    let currentSummary = '';

    // Tab switching
    function showTab(tabName) {
      document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
      document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('bg-white/20'));
      document.getElementById(tabName + '-tab').classList.remove('hidden');
      document.querySelector('[data-tab="' + tabName + '"]').classList.add('bg-white/20');
      
      if (tabName === 'dashboard') loadDashboard();
      if (tabName === 'feedback') loadFeedback();
    }

    // Load dashboard data
    async function loadDashboard() {
      try {
        const [stats, urgent] = await Promise.all([
          fetch('/api/dashboard').then(r => r.json()),
          fetch('/api/feedback/urgent').then(r => r.json())
        ]);

        // Update stats
        document.getElementById('stat-total').textContent = stats.total;
        document.getElementById('stat-positive').textContent = stats.positive;
        document.getElementById('stat-negative').textContent = stats.negative;
        document.getElementById('stat-urgent').textContent = stats.urgentCount;

        // Render sentiment bubbles
        renderSentimentChart(stats);
        
        // Render urgent list
        renderUrgentList(urgent);
        
        // Render source chart
        renderBarChart('source-chart', stats.bySource, 'blue');
        
        // Render tag chart
        renderBarChart('tag-chart', stats.byTag, 'green');

        lucide.createIcons();
      } catch (error) {
        console.error('Failed to load dashboard:', error);
      }
    }

    function renderSentimentChart(stats) {
      const total = stats.positive + stats.neutral + stats.negative;
      if (total === 0) {
        document.getElementById('sentiment-chart').innerHTML = '<p class="text-gray-500">No feedback data yet</p>';
        return;
      }

      const posSize = Math.max(40, Math.sqrt(stats.positive / total) * 120);
      const neuSize = Math.max(40, Math.sqrt(stats.neutral / total) * 120);
      const negSize = Math.max(40, Math.sqrt(stats.negative / total) * 120);

      document.getElementById('sentiment-chart').innerHTML = \`
        <div class="flex items-center justify-center space-x-4">
          <div class="sentiment-positive rounded-full flex items-center justify-center text-white font-bold" 
               style="width: \${posSize}px; height: \${posSize}px;">
            \${stats.positive}
          </div>
          <div class="sentiment-neutral rounded-full flex items-center justify-center text-white font-bold"
               style="width: \${neuSize}px; height: \${neuSize}px;">
            \${stats.neutral}
          </div>
          <div class="sentiment-negative rounded-full flex items-center justify-center text-white font-bold"
               style="width: \${negSize}px; height: \${negSize}px;">
            \${stats.negative}
          </div>
        </div>
      \`;
    }

    function renderUrgentList(urgent) {
      if (!urgent || urgent.length === 0) {
        document.getElementById('urgent-list').innerHTML = '<p class="text-gray-500 text-center py-4">No urgent signals</p>';
        return;
      }

      document.getElementById('urgent-list').innerHTML = urgent.map(item => \`
        <div class="flex items-start space-x-3 p-3 bg-red-50 rounded-lg border-l-4 border-red-500">
          <div class="flex-shrink-0">
            <span class="inline-flex items-center justify-center w-6 h-6 bg-red-500 text-white text-xs font-bold rounded-full">\${item.urgency}</span>
          </div>
          <div class="flex-1 min-w-0">
            <p class="text-sm text-gray-800 line-clamp-2">\${item.content}</p>
            <p class="text-xs text-gray-500 mt-1">\${item.source} • \${new Date(item.created_at).toLocaleDateString()}</p>
          </div>
        </div>
      \`).join('');
    }

    function renderBarChart(containerId, data, color) {
      const container = document.getElementById(containerId);
      const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
      const max = Math.max(...entries.map(e => e[1]), 1);

      if (entries.length === 0) {
        container.innerHTML = '<p class="text-gray-500 text-center py-4">No data</p>';
        return;
      }

      container.innerHTML = entries.map(([key, value]) => \`
        <div class="flex items-center space-x-3">
          <span class="w-24 text-sm text-gray-600 truncate">\${key}</span>
          <div class="flex-1 bg-gray-200 rounded-full h-4">
            <div class="bg-\${color}-500 h-4 rounded-full" style="width: \${(value / max) * 100}%"></div>
          </div>
          <span class="w-8 text-sm font-medium text-gray-700">\${value}</span>
        </div>
      \`).join('');
    }

    // Load feedback list
    async function loadFeedback() {
      const sentiment = document.getElementById('filter-sentiment').value;
      const source = document.getElementById('filter-source').value;
      const urgent = document.getElementById('filter-urgent').checked;

      const params = new URLSearchParams();
      if (sentiment) params.append('sentiment', sentiment);
      if (source) params.append('source', source);
      if (urgent) params.append('urgent', 'true');

      try {
        const feedback = await fetch('/api/feedback?' + params).then(r => r.json());
        renderFeedbackList(feedback);
      } catch (error) {
        console.error('Failed to load feedback:', error);
      }
    }

    function renderFeedbackList(feedback) {
      if (!feedback || feedback.length === 0) {
        document.getElementById('feedback-list').innerHTML = '<p class="text-gray-500 text-center py-8">No feedback found</p>';
        return;
      }

      document.getElementById('feedback-list').innerHTML = feedback.map(item => \`
        <div class="bg-white rounded-xl p-4 card-shadow">
          <div class="flex items-start space-x-4">
            <input type="checkbox" class="mt-1 feedback-checkbox" data-id="\${item.id}" onchange="updateSelection()">
            <div class="flex-1">
              <div class="flex items-center space-x-2 mb-2">
                <span class="w-3 h-3 rounded-full sentiment-\${item.sentiment}"></span>
                <span class="text-sm font-medium text-gray-700">\${item.source}</span>
                <span class="text-sm text-gray-400">•</span>
                <span class="text-sm text-gray-500">\${new Date(item.created_at).toLocaleDateString()}</span>
                \${item.urgency >= 4 ? '<span class="px-2 py-0.5 bg-red-100 text-red-600 text-xs rounded-full">Urgent</span>' : ''}
              </div>
              <p class="text-gray-800 mb-2">\${item.content}</p>
              <div class="flex flex-wrap gap-2">
                \${item.tags.map(tag => \`<span class="px-2 py-1 bg-gray-100 text-gray-600 text-xs rounded-full">\${tag}</span>\`).join('')}
              </div>
            </div>
            <div class="flex items-center space-x-2">
              <span class="px-2 py-1 bg-orange-100 text-orange-700 text-sm rounded-lg font-medium">Urgency: \${item.urgency}</span>
              <button onclick="findSimilar(\${item.id})" class="p-2 text-gray-400 hover:text-purple-600 transition" title="Find similar">
                <i data-lucide="git-compare" class="w-4 h-4"></i>
              </button>
            </div>
          </div>
        </div>
      \`).join('');

      lucide.createIcons();
    }

    function updateSelection() {
      selectedFeedbackIds.clear();
      document.querySelectorAll('.feedback-checkbox:checked').forEach(cb => {
        selectedFeedbackIds.add(parseInt(cb.dataset.id));
      });
      document.getElementById('summarize-btn').disabled = selectedFeedbackIds.size === 0;
    }

    // Add new feedback
    async function addFeedback() {
      const content = document.getElementById('new-feedback').value.trim();
      const source = document.getElementById('feedback-source').value;

      if (!content) {
        alert('Please enter feedback content');
        return;
      }

      try {
        const response = await fetch('/api/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ content, source })
        });

        if (response.ok) {
          document.getElementById('new-feedback').value = '';
          loadFeedback();
          loadDashboard();
        } else {
          alert('Failed to add feedback');
        }
      } catch (error) {
        console.error('Failed to add feedback:', error);
        alert('Failed to add feedback');
      }
    }

    // Ask question (RAG)
    function askQuestion(question) {
      document.getElementById('question-input').value = question;
      submitQuestion();
    }

    async function submitQuestion() {
      const question = document.getElementById('question-input').value.trim();
      if (!question) return;

      document.getElementById('answer-section').classList.remove('hidden');
      document.getElementById('ai-answer').textContent = 'Thinking...';
      document.getElementById('related-feedback').innerHTML = '';

      try {
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question })
        });

        const data = await response.json();
        document.getElementById('ai-answer').textContent = data.answer;
        
        document.getElementById('related-feedback').innerHTML = data.sources.map(item => \`
          <div class="p-3 bg-gray-50 rounded-lg">
            <div class="flex items-center space-x-2 mb-1">
              <span class="w-2 h-2 rounded-full sentiment-\${item.sentiment}"></span>
              <span class="text-xs font-medium text-gray-600">\${item.source}</span>
            </div>
            <p class="text-sm text-gray-700">\${item.content}</p>
          </div>
        \`).join('');
      } catch (error) {
        document.getElementById('ai-answer').textContent = 'Failed to get answer. Please try again.';
      }
    }

    // Semantic search
    async function semanticSearch() {
      const query = document.getElementById('search-input').value.trim();
      if (!query) return;

      document.getElementById('search-results').innerHTML = '<p class="text-gray-500">Searching...</p>';

      try {
        const response = await fetch('/api/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, limit: 5 })
        });

        const results = await response.json();
        
        if (results.length === 0) {
          document.getElementById('search-results').innerHTML = '<p class="text-gray-500">No results found</p>';
          return;
        }

        document.getElementById('search-results').innerHTML = results.map(result => \`
          <div class="p-4 bg-gray-50 rounded-lg border-l-4 border-blue-500">
            <div class="flex items-center justify-between mb-2">
              <div class="flex items-center space-x-2">
                <span class="w-2 h-2 rounded-full sentiment-\${result.feedback.sentiment}"></span>
                <span class="text-sm font-medium text-gray-600">\${result.feedback.source}</span>
              </div>
              <span class="text-xs text-gray-400">Similarity: \${(result.score * 100).toFixed(1)}%</span>
            </div>
            <p class="text-gray-700">\${result.feedback.content}</p>
          </div>
        \`).join('');
      } catch (error) {
        document.getElementById('search-results').innerHTML = '<p class="text-red-500">Search failed. Please try again.</p>';
      }
    }

    // Find similar feedback
    async function findSimilar(id) {
      showTab('search');
      document.getElementById('search-results').innerHTML = '<p class="text-gray-500">Finding similar feedback...</p>';

      try {
        const response = await fetch('/api/similar/' + id, { method: 'POST' });
        const results = await response.json();
        
        if (results.length === 0) {
          document.getElementById('search-results').innerHTML = '<p class="text-gray-500">No similar feedback found</p>';
          return;
        }

        document.getElementById('search-results').innerHTML = '<h4 class="text-lg font-semibold text-gray-800 mb-3">Similar Feedback</h4>' + 
          results.map(result => \`
          <div class="p-4 bg-gray-50 rounded-lg border-l-4 border-purple-500">
            <div class="flex items-center justify-between mb-2">
              <div class="flex items-center space-x-2">
                <span class="w-2 h-2 rounded-full sentiment-\${result.feedback.sentiment}"></span>
                <span class="text-sm font-medium text-gray-600">\${result.feedback.source}</span>
              </div>
              <span class="text-xs text-gray-400">Similarity: \${(result.score * 100).toFixed(1)}%</span>
            </div>
            <p class="text-gray-700">\${result.feedback.content}</p>
          </div>
        \`).join('');
      } catch (error) {
        document.getElementById('search-results').innerHTML = '<p class="text-red-500">Failed to find similar feedback.</p>';
      }
    }

    // Generate summary
    async function generateSummaryForSelected() {
      if (selectedFeedbackIds.size === 0) return;

      document.getElementById('summary-modal').classList.remove('hidden');
      document.getElementById('summary-modal').classList.add('flex');
      document.getElementById('summary-content').textContent = 'Generating summary...';

      try {
        const response = await fetch('/api/summarize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: Array.from(selectedFeedbackIds) })
        });

        const data = await response.json();
        currentSummary = data.summary;
        document.getElementById('summary-content').textContent = data.summary;
      } catch (error) {
        document.getElementById('summary-content').textContent = 'Failed to generate summary. Please try again.';
      }
    }

    function closeSummaryModal() {
      document.getElementById('summary-modal').classList.add('hidden');
      document.getElementById('summary-modal').classList.remove('flex');
    }

    function copySummary() {
      navigator.clipboard.writeText(currentSummary);
      alert('Summary copied to clipboard!');
    }

    // Initialize
    loadDashboard();
  </script>
</body>
</html>`);
});

export default app;

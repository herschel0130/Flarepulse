# FlarePulse - AI-Powered Product Signal Processor

> Transform feedback noise into actionable product insights

FlarePulse is a prototype tool that helps Product Managers aggregate and analyze customer feedback from various sources (GitHub, Discord, Support Tickets, Twitter, etc.) using AI-powered sentiment analysis, semantic search, and automatic summarization.

## Features

### 1. The "Pulse" Dashboard
- **Sentiment Bubble Chart**: Visual representation of positive, neutral, and negative feedback distribution
- **Urgent Signals**: Real-time alerts for high-urgency feedback containing keywords like "frustrated", "broken", or "leaving"
- **Source & Category Analytics**: Breakdown of feedback by source channel and auto-generated tags

### 2. Semantic Insights
- **Natural Language Q&A**: Ask questions like "What are users complaining about regarding documentation?" and get AI-generated answers based on your feedback data
- **Similarity Clustering**: Click on any feedback item to find related feedback, helping you discover common patterns

### 3. Actionable Output
- **One-Click Summaries**: Select multiple feedback items and generate a Jira/Notion-ready project brief
- **Auto-Classification**: AI automatically tags feedback as Bug, Feature Request, UX Issue, Documentation, etc.

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        FlarePulse                               │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│   ┌──────────────┐     ┌──────────────┐     ┌──────────────┐   │
│   │   Frontend   │────▶│  Hono API    │────▶│  Workers AI  │   │
│   │   (HTML/JS)  │     │  (Workers)   │     │  (LLM/Embed) │   │
│   └──────────────┘     └──────────────┘     └──────────────┘   │
│                              │                     │            │
│                              ▼                     ▼            │
│                        ┌──────────────┐     ┌──────────────┐   │
│                        │  D1 Database │     │  Vectorize   │   │
│                        │   (SQLite)   │     │ (Vector DB)  │   │
│                        └──────────────┘     └──────────────┘   │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### Cloudflare Products Used

| Product | Purpose |
|---------|---------|
| **Cloudflare Workers** | Hosts the Hono API backend and serves the frontend |
| **D1 Database** | Stores structured feedback data (content, sentiment, urgency, tags) |
| **Workers AI** | Powers sentiment analysis, auto-tagging, embeddings, and summarization |
| **Vectorize** | Stores vector embeddings for semantic search and similarity matching |

### API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/health` | GET | Health check |
| `/api/dashboard` | GET | Get aggregated statistics |
| `/api/feedback` | GET | List feedback with filters |
| `/api/feedback` | POST | Add new feedback (triggers AI analysis) |
| `/api/feedback/urgent` | GET | Get urgent feedback items |
| `/api/search` | POST | Semantic search for feedback |
| `/api/similar/:id` | POST | Find similar feedback items |
| `/api/chat` | POST | Ask questions (RAG-powered) |
| `/api/summarize` | POST | Generate summary for selected feedback |

## Getting Started

### Prerequisites

- Node.js 18+
- npm or pnpm
- Cloudflare account (free tier works)
- Wrangler CLI

### Installation

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Create Cloudflare resources**:
   ```bash
   # Create D1 database
   npx wrangler d1 create flarepulse-db
   
   # Create Vectorize index
   npx wrangler vectorize create flarepulse-embeddings --dimensions=384 --metric=cosine
   ```

3. **Update wrangler.toml** with your D1 database ID from the output above.

4. **Run database migrations**:
   ```bash
   # Local development
   npm run db:migrate
   npm run db:seed
   
   # Production
   npm run db:migrate:prod
   npm run db:seed:prod
   ```

5. **Start development server**:
   ```bash
   npm run dev
   ```

6. **Deploy to Cloudflare**:
   ```bash
   npm run deploy
   ```

## Project Structure

```
flarepulse/
├── src/
│   ├── index.ts      # Main Hono app with API routes + frontend
│   ├── ai.ts         # AI services (sentiment, embeddings, summarization)
│   └── types.ts      # TypeScript type definitions
├── schema.sql        # D1 database schema
├── seed.sql          # Mock feedback data
├── wrangler.toml     # Cloudflare Workers configuration
├── package.json      # Dependencies and scripts
└── tsconfig.json     # TypeScript configuration
```

## AI Models Used

- **@cf/meta/llama-3-8b-instruct**: Sentiment analysis, tagging, and summarization
- **@cf/baai/bge-small-en-v1.5**: Text embeddings for semantic search (384 dimensions)

## License

MIT

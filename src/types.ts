/**
 * Type definitions for FlarePulse application
 */

export interface Env {
  DB: D1Database;
  VECTORIZE: VectorizeIndex;
  AI: Ai;
}

export interface Feedback {
  id: number;
  content: string;
  source: string;
  sentiment: 'positive' | 'neutral' | 'negative';
  urgency: number;
  tags: string[];
  created_at: string;
}

export interface FeedbackRow {
  id: number;
  content: string;
  source: string;
  sentiment: string;
  urgency: number;
  tags: string;
  created_at: string;
}

export interface SentimentAnalysis {
  sentiment: 'positive' | 'neutral' | 'negative';
  urgency: number;
  tags: string[];
}

export interface DashboardStats {
  total: number;
  positive: number;
  neutral: number;
  negative: number;
  urgentCount: number;
  bySource: Record<string, number>;
  byTag: Record<string, number>;
}

export interface SearchResult {
  feedback: Feedback;
  score: number;
}

export interface ChatResponse {
  answer: string;
  sources: Feedback[];
}

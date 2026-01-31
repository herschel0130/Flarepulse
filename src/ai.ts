/**
 * AI Services for FlarePulse
 * Handles sentiment analysis, tagging, embeddings, and summarization
 */

import { Env, SentimentAnalysis, Feedback } from './types';

/**
 * Analyzes feedback text to extract sentiment, urgency, and tags
 */
export async function analyzeFeedback(
  ai: Ai,
  content: string
): Promise<SentimentAnalysis> {
  const prompt = `Analyze the following customer feedback and provide:
1. Sentiment: exactly one of "positive", "neutral", or "negative"
2. Urgency: a score from 1 to 5 (5 being most urgent). Look for keywords like "frustrated", "broken", "leaving", "urgent", "critical", "bug", "crash"
3. Tags: an array of applicable categories from: ["bug", "feature_request", "ux_issue", "documentation", "performance", "security", "pricing", "support"]

Feedback: "${content}"

Respond ONLY with valid JSON in this exact format:
{"sentiment": "negative", "urgency": 4, "tags": ["bug", "ux_issue"]}`;

  try {
    const response = await ai.run('@cf/meta/llama-3-8b-instruct', {
      messages: [
        {
          role: 'system',
          content: 'You are a feedback analysis assistant. Always respond with valid JSON only, no additional text.',
        },
        { role: 'user', content: prompt },
      ],
      max_tokens: 150,
    });

    const text = (response as { response: string }).response;
    // Extract JSON from the response
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      return {
        sentiment: parsed.sentiment || 'neutral',
        urgency: Math.min(5, Math.max(1, parsed.urgency || 3)),
        tags: Array.isArray(parsed.tags) ? parsed.tags : [],
      };
    }
  } catch (error) {
    console.error('AI analysis error:', error);
  }

  // Fallback to simple keyword analysis
  return fallbackAnalysis(content);
}

/**
 * Simple keyword-based fallback analysis
 */
function fallbackAnalysis(content: string): SentimentAnalysis {
  const lowerContent = content.toLowerCase();
  
  // Sentiment detection
  const negativeKeywords = ['frustrated', 'broken', 'terrible', 'awful', 'hate', 'bug', 'crash', 'error', 'fail', 'worst', 'disappointed'];
  const positiveKeywords = ['love', 'great', 'excellent', 'amazing', 'perfect', 'helpful', 'thank', 'awesome'];
  
  const negCount = negativeKeywords.filter(k => lowerContent.includes(k)).length;
  const posCount = positiveKeywords.filter(k => lowerContent.includes(k)).length;
  
  let sentiment: 'positive' | 'neutral' | 'negative' = 'neutral';
  if (negCount > posCount) sentiment = 'negative';
  else if (posCount > negCount) sentiment = 'positive';
  
  // Urgency detection
  const urgentKeywords = ['urgent', 'critical', 'asap', 'immediately', 'broken', 'crash', 'leaving', 'cancel'];
  const urgency = Math.min(5, 2 + urgentKeywords.filter(k => lowerContent.includes(k)).length);
  
  // Tag detection
  const tags: string[] = [];
  if (lowerContent.includes('bug') || lowerContent.includes('error') || lowerContent.includes('crash')) tags.push('bug');
  if (lowerContent.includes('feature') || lowerContent.includes('would be nice') || lowerContent.includes('wish')) tags.push('feature_request');
  if (lowerContent.includes('confusing') || lowerContent.includes('ui') || lowerContent.includes('ux') || lowerContent.includes('design')) tags.push('ux_issue');
  if (lowerContent.includes('doc') || lowerContent.includes('documentation') || lowerContent.includes('guide')) tags.push('documentation');
  if (lowerContent.includes('slow') || lowerContent.includes('performance') || lowerContent.includes('latency')) tags.push('performance');
  
  if (tags.length === 0) tags.push('feature_request');
  
  return { sentiment, urgency, tags };
}

/**
 * Generates embeddings for semantic search
 */
export async function generateEmbedding(
  ai: Ai,
  text: string
): Promise<number[]> {
  try {
    const response = await ai.run('@cf/baai/bge-small-en-v1.5', {
      text: [text],
    });
    
    if (response && response.data && response.data[0]) {
      return response.data[0];
    }
  } catch (error) {
    console.error('Embedding generation error:', error);
  }
  
  // Return empty array on failure (will skip vectorize storage)
  return [];
}

/**
 * Generates a summary for selected feedback items
 */
export async function generateSummary(
  ai: Ai,
  feedbackItems: Feedback[]
): Promise<string> {
  const feedbackText = feedbackItems
    .map((f, i) => `${i + 1}. [${f.source}] ${f.content}`)
    .join('\n');

  const prompt = `You are a Product Manager assistant. Summarize the following customer feedback into a concise project brief that can be used in Jira or Notion. Include:
- A clear problem statement
- Key user pain points
- Suggested action items

Feedback:
${feedbackText}

Write a professional, actionable summary (max 200 words):`;

  try {
    const response = await ai.run('@cf/meta/llama-3-8b-instruct', {
      messages: [
        {
          role: 'system',
          content: 'You are a Product Manager assistant that creates clear, actionable project briefs.',
        },
        { role: 'user', content: prompt },
      ],
      max_tokens: 400,
    });

    return (response as { response: string }).response;
  } catch (error) {
    console.error('Summary generation error:', error);
    return 'Unable to generate summary. Please try again.';
  }
}

/**
 * Answers questions about feedback using RAG
 */
export async function answerQuestion(
  ai: Ai,
  question: string,
  relevantFeedback: Feedback[]
): Promise<string> {
  const context = relevantFeedback
    .map((f, i) => `[${i + 1}] Source: ${f.source}, Sentiment: ${f.sentiment}\n"${f.content}"`)
    .join('\n\n');

  const prompt = `Based on the following customer feedback, answer the question. Be specific and cite the feedback numbers when relevant.

Customer Feedback:
${context}

Question: ${question}

Provide a helpful, concise answer:`;

  try {
    const response = await ai.run('@cf/meta/llama-3-8b-instruct', {
      messages: [
        {
          role: 'system',
          content: 'You are a helpful product insights assistant. Answer questions based on customer feedback data. Be specific and reference the feedback when relevant.',
        },
        { role: 'user', content: prompt },
      ],
      max_tokens: 500,
    });

    return (response as { response: string }).response;
  } catch (error) {
    console.error('Question answering error:', error);
    return 'Unable to answer the question. Please try again.';
  }
}

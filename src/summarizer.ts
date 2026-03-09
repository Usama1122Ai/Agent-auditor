import Anthropic from '@anthropic-ai/sdk';
import * as vscode from 'vscode';
import { ChangeEvent } from './session';

const client = new Anthropic({
  apiKey: vscode.workspace.getConfiguration('agentAuditor').get('apiKey') ??
          process.env.ANTHROPIC_API_KEY ?? ''
});

export interface SummaryResult {
  oneLiner: string;
  whatChanged: string;
  likelyCause: string;
  sideEffects: string[];
  confidence: 'high' | 'medium' | 'low';
  riskLevel: 'safe' | 'caution' | 'review';
}

const SYSTEM_PROMPT = `You are a senior engineer reviewing changes made by an AI coding agent.
Your job is to explain diffs in plain English for a developer who may not have been watching.

Rules:
- Be specific and technical but readable. No jargon without explanation.
- For side effects, only mention REAL risks you can see in the diff — don't invent concerns.
- If the change is trivial (formatting, comments), say so clearly.
- Risk levels: "safe" = no logic changes, "caution" = logic changed but contained, "review" = auth/db/api/security touched.
- Respond ONLY with valid JSON, no markdown.`;

export async function summarizeChange(
  event: ChangeEvent,
  sessionContext?: string
): Promise<SummaryResult> {
  const prompt = `
File changed: ${event.relativePath}
Lines added: ${event.linesAdded} | Lines removed: ${event.linesRemoved}
${sessionContext ? `Session context: ${sessionContext}` : ''}

Git diff:
\`\`\`diff
${event.diff.slice(0, 3000)} ${event.diff.length > 3000 ? '... (truncated)' : ''}
\`\`\`

Respond with JSON in exactly this shape:
{
  "oneLiner": "one sentence, max 12 words, active voice",
  "whatChanged": "2-3 sentences describing what mechanically changed",
  "likelyCause": "1-2 sentences on why the agent probably made this change",
  "sideEffects": ["array of specific risks, empty array if none"],
  "confidence": "high|medium|low",
  "riskLevel": "safe|caution|review"
}`;

  try {
    const response = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 600,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: prompt }]
    });

    const text = response.content[0].type === 'text' ? response.content[0].text : '{}';
    return JSON.parse(text) as SummaryResult;

  } catch (err) {
    console.error('Summarizer error:', err);
    return {
      oneLiner: 'Could not summarize (check API key)',
      whatChanged: event.diff.slice(0, 200),
      likelyCause: 'Unknown',
      sideEffects: [],
      confidence: 'low',
      riskLevel: 'caution'
    };
  }
}

export async function summarizeSession(
  events: ChangeEvent[],
  sessionContext?: string
): Promise<string> {
  if (events.length === 0) return 'No changes recorded in this session.';

  const fileList = [...new Set(events.map(e => e.relativePath))];
  const totalAdded = events.reduce((s, e) => s + e.linesAdded, 0);
  const totalRemoved = events.reduce((s, e) => s + e.linesRemoved, 0);

  const topEvents = events
    .sort((a, b) => (b.linesAdded + b.linesRemoved) - (a.linesAdded + a.linesRemoved))
    .slice(0, 5);

  const summaries = await Promise.all(
    topEvents.map(e => summarizeChange(e, sessionContext))
  );

  const response = await client.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 400,
    messages: [{
      role: 'user',
      content: `Write a 3-sentence session summary for a developer.
Files touched: ${fileList.join(', ')}
Total: +${totalAdded} lines / -${totalRemoved} lines
${sessionContext ? `Goal: ${sessionContext}` : ''}
Key changes: ${summaries.map(s => s.oneLiner).join('; ')}
Be specific. No fluff.`
    }]
  });

  return response.content[0].type === 'text' ? response.content[0].text : '';
}
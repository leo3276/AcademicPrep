// Live AI Slide Simplification, Objectives & Plain-English Explanation Service
// Provider waterfall:
//   1. Groq (openai/gpt-oss-120b with qwen/qwen3.8-27b fallback) via GROQ_API_KEY
//   2. Google Gemini 2.0 Flash via GEMINI_API_KEY
//   3. Zero-key OpenAI-compatible fallback (Pollinations openai-fast)

import { DetailedTakeaway, ActiveRecallPrompt } from './universitySlides';
import {
  simplifyAndExplainSlideBullet,
  synthesizePlainEnglishSlideOverview,
  synthesizeWhyItMatters,
  synthesizeExamWatchOut
} from './slideSimplifier';

export interface AISimplifiedSlideResult {
  pageNumber: number;
  title?: string;
  coreRule: string;
  whyItMatters: string;
  detailedTakeaways: DetailedTakeaway[];
  simplifiedPoints: string[];
  examTrap: string;
  activeRecallPrompt: ActiveRecallPrompt;
}

async function callGroqModel(
  groqKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  options: { timeoutMs: number; maxOutputTokens: number }
): Promise<{ content: string | null; retryable: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${groqKey}`,
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0.25,
        max_tokens: options.maxOutputTokens,
        ...(model.startsWith('openai/gpt-oss-') ? { reasoning_effort: 'low' } : {}),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (content && typeof content === 'string' && content.trim().length > 0) {
        return { content: content.trim(), retryable: false };
      }
      return { content: null, retryable: true };
    }

    const errText = await res.text().catch(() => '');
    console.warn(`Groq (${model}) HTTP ${res.status}:`, errText.slice(0, 240));
    return { content: null, retryable: res.status === 429 || res.status === 503 || res.status >= 500 };
  } catch (err) {
    clearTimeout(timer);
    console.warn(`Groq (${model}) call notice:`, err);
    return { content: null, retryable: true };
  }
}

export type LLMProviderUsed = 'groq' | 'gemini' | 'pollinations' | 'grounded';

async function callLLMTextWithProvider(
  systemPrompt: string,
  userPrompt: string,
  options: {
    apiKey?: string;
    jsonMode?: boolean;
    timeoutMs?: number;
    maxOutputTokens?: number;
  } = {}
): Promise<{ text: string | null; provider: LLMProviderUsed }> {
  const { apiKey, jsonMode = false, timeoutMs = 18000, maxOutputTokens = 4096 } = options;

  // 1. Try Groq (openai/gpt-oss-120b -> qwen/qwen3.8-27b fallback)
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (groqKey.length > 10) {
    const primary = await callGroqModel(groqKey, 'openai/gpt-oss-120b', systemPrompt, userPrompt, {
      timeoutMs,
      maxOutputTokens,
    });
    if (primary.content) return { text: primary.content, provider: 'groq' };

    const secondary = await callGroqModel(groqKey, 'qwen/qwen3.8-27b', systemPrompt, userPrompt, {
      timeoutMs,
      maxOutputTokens,
    });
    if (secondary.content) return { text: secondary.content, provider: 'groq' };
  }

  // 2. Try Gemini 2.0 Flash if configured
  const effectiveGeminiKey = (apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (effectiveGeminiKey.length > 10) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${effectiveGeminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }]
              }
            ],
            generationConfig: {
              temperature: 0.25,
              maxOutputTokens,
              ...(jsonMode ? { responseMimeType: 'application/json' } : {})
            }
          })
        }
      );
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text && text.trim().length > 0) {
          return { text: text.trim(), provider: 'gemini' };
        }
      }
    } catch (err) {
      console.warn('Gemini 2.0 Flash call notice, falling back to zero-key LLM:', err);
    }
  }

  // 3. Zero-Key OpenAI-compatible LLM (Pollinations openai-fast)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch('https://text.pollinations.ai/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: 'openai-fast',
        temperature: 0.25,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
        ]
      })
    });
    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (content && typeof content === 'string' && content.trim().length > 0) {
        return { text: content.trim(), provider: 'pollinations' };
      }
    } else {
      const errBody = await res.text().catch(() => '');
      console.warn(`Zero-key LLM HTTP ${res.status}:`, errBody.slice(0, 300));
    }
  } catch (err) {
    console.warn('Zero-key LLM call notice:', err);
  }

  return { text: null, provider: 'grounded' };
}

/**
 * Calls Groq (openai/gpt-oss-120b -> qwen/qwen3.8-27b), Gemini 2.0 Flash,
 * or Pollinations OpenAI fallback and returns the text response.
 */
async function callLLMText(
  systemPrompt: string,
  userPrompt: string,
  options: {
    apiKey?: string;
    jsonMode?: boolean;
    timeoutMs?: number;
    maxOutputTokens?: number;
  } = {}
): Promise<string | null> {
  const res = await callLLMTextWithProvider(systemPrompt, userPrompt, options);
  return res.text;
}

/**
 * Safely parses JSON from an LLM response, stripping markdown code fences if present.
 */
function safeParseJSON<T = any>(rawText: string | null): T | null {
  if (!rawText) return null;
  const withoutThinking = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  try {
    const cleaned = withoutThinking
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    return JSON.parse(cleaned) as T;
  } catch {
    // Try extracting the first {...} block
    const firstBrace = withoutThinking.indexOf('{');
    const lastBrace = withoutThinking.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(withoutThinking.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Deeply understands, explains, and simplifies a single university slide using live AI.
 * Specifically designed NOT to copy raw slide bullets verbatim, but to unpack them into plain English.
 */
export async function simplifySingleSlideWithAI(
  input: {
    pageNumber: number;
    slideTitle: string;
    rawSlideText: string;
    deckTitle?: string;
  },
  apiKey?: string
): Promise<AISimplifiedSlideResult | null> {
  const { pageNumber, slideTitle, rawSlideText, deckTitle = 'University Course' } = input;

  const systemPrompt = `You are a brilliant, patient university professor who specializes in taking dense, confusing lecture slides and explaining them in simple, crystal-clear everyday English.

CRITICAL RULE:
NEVER just copy or repeat what is written on the slide! The student can already read the raw slide on the left side of their screen.
Your job is to ADD UNDERSTANDING, UNPACK JARGON, EXPLAIN THE MECHANISM ("how and why it works"), and GIVE REAL-WORLD EXAMPLES so a beginner immediately gets it.

Output ONLY valid JSON matching the requested schema.`;

  const userPrompt = `Course / Deck: "${deckTitle}"
Slide Number: ${pageNumber}
Slide Title: "${slideTitle}"
Raw Slide Text:
"""
${rawSlideText || slideTitle}
"""

Understand what this slide is teaching and return a JSON object with these exact keys:
{
  "coreRule": "2 to 3 clear sentences in plain, everyday English explaining what this slide actually means and how its ideas connect (DO NOT copy the slide bullets verbatim—teach the big idea simply).",
  "whyItMatters": "1 to 2 sentences giving a relatable real-world analogy or concrete everyday example that makes this concept click.",
  "detailedTakeaways": [
    {
      "label": "Clear Concept Heading (3-6 words)",
      "explanation": "A plain-English explanation (2-3 sentences) that unpacks what this point on the slide actually means in simple words, defines any hard terms, and gives a quick practical example."
    }
  ],
  "simplifiedPoints": [
    "Short, punchy plain-English takeaway 1",
    "Short, punchy plain-English takeaway 2",
    "Short, punchy plain-English takeaway 3"
  ],
  "examTrap": "1 to 2 sentences pointing out the #1 mistake or mix-up students make on exams regarding this slide and how to avoid it.",
  "activeRecallPrompt": {
    "question": "A thoughtful exam-style comprehension question testing whether the student truly understands this slide.",
    "hint": "A short helpful hint.",
    "answer": "A clear, plain-English model answer explaining the concept and an example.",
    "stepByStepSolution": "Step 1: ... Step 2: ... Step 3: ..."
  }
}`;

  const rawResponse = await callLLMText(systemPrompt, userPrompt, {
    apiKey,
    jsonMode: true,
    timeoutMs: 12000
  });

  const parsed = safeParseJSON<any>(rawResponse);

  // If live LLM succeeded and returned valid schema, use the AI explanation!
  if (parsed && typeof parsed.coreRule === 'string' && Array.isArray(parsed.detailedTakeaways)) {
    const cleanTakeaways: DetailedTakeaway[] = parsed.detailedTakeaways
      .filter((t: any) => t && typeof t.label === 'string' && typeof t.explanation === 'string')
      .slice(0, 6)
      .map((t: any) => ({
        label: t.label.trim(),
        explanation: t.explanation.trim()
      }));

    if (cleanTakeaways.length > 0) {
      return {
        pageNumber,
        title: typeof parsed.title === 'string' && parsed.title.trim().length > 2 ? parsed.title.trim() : slideTitle,
        coreRule: parsed.coreRule.trim(),
        whyItMatters: typeof parsed.whyItMatters === 'string' ? parsed.whyItMatters.trim() : '',
        detailedTakeaways: cleanTakeaways,
        simplifiedPoints: Array.isArray(parsed.simplifiedPoints) && parsed.simplifiedPoints.length > 0
          ? parsed.simplifiedPoints.filter((p: any) => typeof p === 'string').slice(0, 4)
          : cleanTakeaways.slice(0, 4).map(t => `${t.label}: ${t.explanation.split('. ')[0]}.`),
        examTrap: typeof parsed.examTrap === 'string' ? parsed.examTrap.trim() : '',
        activeRecallPrompt: {
          question: parsed.activeRecallPrompt?.question || `In simple terms, explain ${cleanTakeaways[0].label}.`,
          answer: parsed.activeRecallPrompt?.answer || cleanTakeaways[0].explanation,
          hint: parsed.activeRecallPrompt?.hint || `Think about how ${cleanTakeaways[0].label} works in real life.`,
          stepByStepSolution: parsed.activeRecallPrompt?.stepByStepSolution || ''
        }
      };
    }
  }

  // Robust Semantic Fallback: Unpack and simplify using our academic pedagogical engine
  const rawBullets = (rawSlideText || '')
    .split(/\r?\n/)
    .map(line => line.replace(/^[•\-\*\d\.\)\s]+/, '').trim())
    .filter(line => line.length > 3 && line.toLowerCase() !== slideTitle.toLowerCase());

  const fallbackTakeaways: DetailedTakeaway[] = rawBullets.slice(0, 5).map((b, i) =>
    simplifyAndExplainSlideBullet(b, slideTitle, i, rawBullets)
  );

  if (fallbackTakeaways.length === 0) {
    fallbackTakeaways.push({
      label: `Understanding ${slideTitle}`,
      explanation: `In simple terms, this slide covers the core principles of ${slideTitle.toLowerCase()}. Focus on what the main terms mean in practice and how they apply to real-world scenarios.`
    });
  }

  const fallbackCoreRule = synthesizePlainEnglishSlideOverview(
    slideTitle,
    rawBullets,
    fallbackTakeaways,
    [],
    []
  );

  const fallbackWhyItMatters = synthesizeWhyItMatters(
    slideTitle,
    rawBullets,
    fallbackTakeaways,
    []
  );

  const fallbackExamTrap = synthesizeExamWatchOut(
    slideTitle,
    rawBullets,
    fallbackTakeaways,
    [],
    []
  );

  return {
    pageNumber,
    title: slideTitle,
    coreRule: fallbackCoreRule,
    whyItMatters: fallbackWhyItMatters,
    detailedTakeaways: fallbackTakeaways,
    simplifiedPoints: fallbackTakeaways.slice(0, 4).map(t => `${t.label}: ${t.explanation.split('. ')[0]}.`),
    examTrap: fallbackExamTrap,
    activeRecallPrompt: {
      question: `In your own words, explain the main idea behind "${fallbackTakeaways[0].label}" in ${slideTitle}.`,
      answer: `${fallbackTakeaways[0].label}: ${fallbackTakeaways[0].explanation}`,
      hint: `Think about what ${fallbackTakeaways[0].label} means in everyday practice.`,
      stepByStepSolution: `Step 1: State the concept in plain English. Step 2: Give a practical example.`
    }
  };
}

/**
 * Simplifies a batch of slides (e.g. 4-6 slides) in one fast LLM call.
 */
export async function simplifySlideBatchWithAI(
  slidesBatch: Array<{ pageNumber: number; title: string; rawText: string }>,
  deckTitle: string,
  apiKey?: string
): Promise<Record<number, AISimplifiedSlideResult>> {
  const results: Record<number, AISimplifiedSlideResult> = {};
  if (!slidesBatch || slidesBatch.length === 0) return results;

  const systemPrompt = `You are a supportive university professor who simplifies dense lecture slides into plain, easy-to-understand English.
NEVER copy or repeat raw slide bullets verbatim. Instead, unpack what each slide means in simple everyday words, explain hard terms, and give brief real-world examples.
Output ONLY valid JSON.`;

  const slidesPrompt = slidesBatch
    .map(s => `[SLIDE ${s.pageNumber}: ${s.title}]\n${s.rawText}`)
    .join('\n\n---\n\n');

  const userPrompt = `Course: "${deckTitle}"
Simplify and explain each of the following ${slidesBatch.length} slides in plain English.
Do NOT copy the slide text verbatim—explain what it means, why it matters with a real-life example, and break down each concept simply.

${slidesPrompt}

Return ONLY valid JSON in this exact format:
{
  "slides": [
    {
      "pageNumber": 1,
      "coreRule": "2-3 sentences explaining what this slide means in simple everyday English",
      "whyItMatters": "1-2 sentences with a relatable real-life example or analogy",
      "detailedTakeaways": [
        {
          "label": "Concept Heading",
          "explanation": "Plain-English explanation unpacking what it means and how it works in practice"
        }
      ],
      "examTrap": "Specific exam watch-out or common mistake to avoid",
      "activeRecallPrompt": {
        "question": "Comprehension question",
        "answer": "Plain-English model answer"
      }
    }
  ]
}`;

  const rawResponse = await callLLMText(systemPrompt, userPrompt, {
    apiKey,
    jsonMode: true,
    timeoutMs: 14000
  });

  const parsed = safeParseJSON<{ slides?: any[] }>(rawResponse);
  if (!parsed || !Array.isArray(parsed.slides)) return results;

  for (const s of parsed.slides) {
    const pageNum = Number(s.pageNumber);
    if (!pageNum || typeof s.coreRule !== 'string' || !Array.isArray(s.detailedTakeaways)) continue;
    const cleanTakeaways: DetailedTakeaway[] = s.detailedTakeaways
      .filter((t: any) => t && typeof t.label === 'string' && typeof t.explanation === 'string')
      .slice(0, 6)
      .map((t: any) => ({
        label: t.label.trim(),
        explanation: t.explanation.trim()
      }));

    if (cleanTakeaways.length === 0) continue;

    results[pageNum] = {
      pageNumber: pageNum,
      coreRule: s.coreRule.trim(),
      whyItMatters: typeof s.whyItMatters === 'string' ? s.whyItMatters.trim() : '',
      detailedTakeaways: cleanTakeaways,
      simplifiedPoints: cleanTakeaways.slice(0, 4).map(t => `${t.label}: ${t.explanation.split('. ')[0]}.`),
      examTrap: typeof s.examTrap === 'string' ? s.examTrap.trim() : '',
      activeRecallPrompt: {
        question: s.activeRecallPrompt?.question || `Explain ${cleanTakeaways[0].label} in your own words.`,
        answer: s.activeRecallPrompt?.answer || cleanTakeaways[0].explanation,
        hint: s.activeRecallPrompt?.hint || '',
        stepByStepSolution: s.activeRecallPrompt?.stepByStepSolution || ''
      }
    };
  }

  return results;
}

/**
 * Answers a student's question about a specific slide using live AI reasoning.
 */
export async function askSlideTutorWithAI(
  params: {
    slideNumber: number;
    slideTitle: string;
    slideText: string;
    coreRule: string;
    takeaways: Array<{ label: string; explanation: string }>;
    userQuestion: string;
    chatHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
  },
  apiKey?: string
): Promise<string | null> {
  const { slideNumber, slideTitle, slideText, coreRule, takeaways, userQuestion, chatHistory = [] } = params;

  const systemPrompt = `You are a friendly, brilliant university tutor helping an undergraduate student understand their lecture slide.
CRITICAL RULES:
1. NEVER just repeat or copy the raw text from the slide! The student is asking you because they want it EXPLAINED and SIMPLIFIED.
2. Break down the concept in simple, everyday English—as if you are explaining it to a friend over coffee.
3. Unpack any academic jargon first ("In simple words, X just means...").
4. Give a concrete, relatable real-world example or analogy.
5. Keep your response clear, well-structured (short paragraphs or bullet points), and directly focused on the student's question. Do not use markdown tables.`;

  const historyText = chatHistory.length > 0
    ? `\nRecent Conversation:\n${chatHistory.slice(-4).map(m => `${m.role === 'user' ? 'Student' : 'Tutor'}: ${m.content}`).join('\n')}\n`
    : '';

  const userPrompt = `SLIDE ${slideNumber}: "${slideTitle}"
Raw Slide Content: ${slideText}
Current Overview: ${coreRule}
Key Points: ${takeaways.map(t => `${t.label}: ${t.explanation}`).join(' | ')}
${historyText}
STUDENT'S REQUEST: "${userQuestion}"

Write a clear, plain-English tutoring explanation that simplifies this concept and adds fresh insight/examples beyond what is written on the slide:`;

  return await callLLMText(systemPrompt, userPrompt, {
    apiKey,
    jsonMode: false,
    timeoutMs: 22000
  });
}

/**
 * Goes through every slide page and extracts 1 main crisp, exam-ready Question & Answer flashcard per page.
 */
export async function extractFlashcardsForSlidesWithAI(
  slides: Array<{ pageNumber: number; title: string; rawText: string }>,
  deckTitle: string,
  apiKey?: string
): Promise<Record<number, { question: string; answer: string; hint?: string }>> {
  const results: Record<number, { question: string; answer: string; hint?: string }> = {};
  if (!slides || slides.length === 0) return results;

  const systemPrompt = `You are an expert university flashcard creator (Anki / Spaced Repetition specialist).
Your job is to go through every single slide page and create 1 crisp, high-yield Question & Answer flashcard per page.
Rules:
1. Make the QUESTION direct, specific, and exam-style (testing the main definition, formula, list of points, or core concept on that page).
2. Make the ANSWER clear, concise, and easy to memorize (2-4 sentences or short numbered points).
3. Return ONLY valid JSON.`;

  // Process in chunks of 18 pages in parallel so even 50-page decks finish quickly
  const chunkSize = 18;
  const chunks: Array<Array<{ pageNumber: number; title: string; rawText: string }>> = [];
  for (let i = 0; i < slides.length; i += chunkSize) {
    chunks.push(slides.slice(i, i + chunkSize));
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      const pagesBlock = chunk
        .map(s => `[PAGE ${s.pageNumber}: ${s.title}]\n${(s.rawText || s.title).slice(0, 650)}`)
        .join('\n\n---\n\n');

      const userPrompt = `Course / Deck: "${deckTitle}"
Create 1 main flashcard (Question & Answer) for EACH of the following ${chunk.length} pages:

${pagesBlock}

Return ONLY valid JSON in this exact format:
{
  "cards": [
    {
      "pageNumber": 1,
      "question": "Direct, specific flashcard question for this page",
      "answer": "Clear, structured answer with the key facts/definitions from this page",
      "hint": "Short 1-line memory hint"
    }
  ]
}`;

      const raw = await callLLMText(systemPrompt, userPrompt, {
        apiKey,
        jsonMode: true,
        timeoutMs: 14000
      });

      const parsed = safeParseJSON<{ cards?: any[] }>(raw);
      if (parsed && Array.isArray(parsed.cards)) {
        for (const c of parsed.cards) {
          const pNum = Number(c.pageNumber);
          if (pNum && typeof c.question === 'string' && typeof c.answer === 'string' && c.question.trim() && c.answer.trim()) {
            results[pNum] = {
              question: c.question.trim(),
              answer: c.answer.trim(),
              hint: typeof c.hint === 'string' ? c.hint.trim() : ''
            };
          }
        }
      }
    })
  );

  return results;
}

// ---------------------------------------------------------------------------
// University Objectives (UG Legon Sakai-Style 4-Option MCQ Assessment)
// ---------------------------------------------------------------------------

export interface UniversityObjectiveQuestion {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctOptionIndex: 0 | 1 | 2 | 3;
  explanation: string;
  sourcePage?: number;
}

function isBoilerplateLine(text: string): boolean {
  const lower = text.toLowerCase();
  if (/\.{4,}|\bpage\s+\d+\b|\bcopyright\b|\ball rights reserved\b|\btable of contents\b/i.test(lower)) {
    return true;
  }
  return text.length < 30;
}

function getSubstantivePages(
  pages: Array<{ pageNumber: number; text: string }>
): Array<{ pageNumber: number; text: string }> {
  const cleaned = pages
    .map((p) => ({
      pageNumber: Number(p.pageNumber) || 1,
      text: String(p.text || '').replace(/\s+/g, ' ').trim(),
    }))
    .filter((p) => p.text.length >= 40);

  // Skip front-matter cover/TOC pages if there are plenty of substantive pages later
  if (cleaned.length > 6) {
    const withoutFrontToc = cleaned.filter(
      (p, idx) => idx > 1 || !/table of contents|course outline|syllabus|references/i.test(p.text)
    );
    if (withoutFrontToc.length >= 4) return withoutFrontToc;
  }

  return cleaned;
}

function normalizeStemKey(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function tokenizeStemWords(text: string): Set<string> {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);
  return new Set(words);
}

function isDuplicateOrNearDuplicate(
  stem: string,
  excludedNormSet: Set<string>,
  excludedTokenSets: Array<Set<string>>
): boolean {
  const norm = normalizeStemKey(stem);
  if (!norm) return true;
  if (excludedNormSet.has(norm)) return true;

  const candidateTokens = tokenizeStemWords(stem);
  if (candidateTokens.size === 0) return false;

  for (const prevTokens of excludedTokenSets) {
    if (prevTokens.size === 0) continue;
    let intersection = 0;
    for (const w of candidateTokens) {
      if (prevTokens.has(w)) intersection += 1;
    }
    const union = candidateTokens.size + prevTokens.size - intersection;
    if (union > 0 && intersection / union >= 0.65) {
      return true;
    }
  }
  return false;
}

function sampleSegmentWithinBudget(
  segmentPages: Array<{ pageNumber: number; text: string }>,
  maxTotalChars: number,
  variationOffset = 0
): Array<{ pageNumber: number; text: string }> {
  if (segmentPages.length === 0) return [];
  const totalLen = segmentPages.reduce((sum, p) => sum + p.text.length, 0);
  if (totalLen <= maxTotalChars) return segmentPages;

  const targetPageCount = Math.min(segmentPages.length, 8);
  const perPageBudget = Math.max(280, Math.floor(maxTotalChars / targetPageCount));
  const selected: Array<{ pageNumber: number; text: string }> = [];

  for (let i = 0; i < targetPageCount; i++) {
    const baseIdx = Math.floor((i * segmentPages.length) / targetPageCount);
    const shiftedIdx = (baseIdx + Math.max(0, variationOffset)) % segmentPages.length;
    const page = segmentPages[shiftedIdx];
    if (!selected.some((s) => s.pageNumber === page.pageNumber)) {
      selected.push({
        pageNumber: page.pageNumber,
        text: page.text.slice(0, perPageBudget),
      });
    }
  }

  return selected;
}

function shuffleFourOptions(
  rawOptions: string[],
  rawCorrectIdx: number,
  seed: number
): { options: [string, string, string, string]; correctOptionIndex: 0 | 1 | 2 | 3 } {
  const indexed = rawOptions.slice(0, 4).map((text, idx) => ({
    text: text.trim(),
    isCorrect: idx === rawCorrectIdx,
  }));

  const order = [0, 1, 2, 3];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.abs((seed * 31 + i * 17) % (i + 1));
    const tmp = order[i];
    order[i] = order[j];
    order[j] = tmp;
  }

  const rotated = order.map((idx) => indexed[idx]);
  const correctPos = Math.max(
    0,
    rotated.findIndex((o) => o.isCorrect)
  ) as 0 | 1 | 2 | 3;

  return {
    options: [rotated[0].text, rotated[1].text, rotated[2].text, rotated[3].text],
    correctOptionIndex: correctPos,
  };
}

const GIVEAWAY_META_OPTION_RE =
  /\b(all of the above|none of the above|both [a-d] and [a-d])\b/i;
const EXTREME_ABSOLUTE_RE =
  /\b(always|never|solely|exclusively|completely ignores|has no effect|entirely unrelated|impossible|irrelevant|only ever)\b/i;

function countWordsSimple(text: string): number {
  const m = String(text || '').trim().match(/\S+/g);
  return m ? m.length : 0;
}

function hasObviousAnswerGiveaway(
  options: [string, string, string, string],
  correctIdx: number
): boolean {
  if (options.some((opt) => GIVEAWAY_META_OPTION_RE.test(opt))) {
    return true;
  }

  const correctText = options[correctIdx] || '';
  const distractors = options.filter((_, idx) => idx !== correctIdx);
  if (distractors.length < 3) return false;

  const correctLen = correctText.length;
  const distLens = distractors.map((d) => d.length);
  const avgDistLen = distLens.reduce((sum, n) => sum + n, 0) / distLens.length;
  const maxDistLen = Math.max(...distLens);

  const correctWords = countWordsSimple(correctText);
  const maxDistWords = Math.max(...distractors.map(countWordsSimple));

  if (
    correctLen > maxDistLen * 1.45 &&
    correctLen > avgDistLen * 1.65 &&
    correctWords >= maxDistWords + 5
  ) {
    return true;
  }

  const correctHasAbsolute = EXTREME_ABSOLUTE_RE.test(correctText);
  const distAbsolutes = distractors.filter((d) => EXTREME_ABSOLUTE_RE.test(d)).length;
  if (!correctHasAbsolute && distAbsolutes >= 2) {
    return true;
  }

  return false;
}

function rebalanceAnswerPositions(
  questions: UniversityObjectiveQuestion[],
  seedBase: number
): UniversityObjectiveQuestion[] {
  if (questions.length === 0) return questions;

  const targets: Array<0 | 1 | 2 | 3> = [];
  for (let i = 0; i < questions.length; i++) {
    targets.push(((i + seedBase) % 4) as 0 | 1 | 2 | 3);
  }
  for (let i = targets.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = targets[i];
    targets[i] = targets[j];
    targets[j] = tmp;
  }

  return questions.map((q, idx) => {
    const targetSlot = targets[idx];
    if (q.correctOptionIndex === targetSlot) return q;
    const nextOptions: [string, string, string, string] = [...q.options] as [
      string,
      string,
      string,
      string,
    ];
    const currentCorrectText = nextOptions[q.correctOptionIndex];
    nextOptions[q.correctOptionIndex] = nextOptions[targetSlot];
    nextOptions[targetSlot] = currentCorrectText;
    return {
      ...q,
      options: nextOptions,
      correctOptionIndex: targetSlot,
    };
  });
}

function parseObjectiveBatch(
  parsed: { questions?: any[] } | null,
  idPrefix: string,
  maxItems: number
): UniversityObjectiveQuestion[] {
  const out: UniversityObjectiveQuestion[] = [];
  if (!parsed || !Array.isArray(parsed.questions)) return out;

  for (let i = 0; i < parsed.questions.length; i++) {
    const q = parsed.questions[i];
    if (!q || typeof q.question !== 'string' || !Array.isArray(q.options)) continue;

    const cleanStem = q.question.trim();
    const dedupedOptions: string[] = [];
    const seen = new Set<string>();
    for (const opt of q.options) {
      if (typeof opt !== 'string') continue;
      const cleaned = opt.replace(/^[A-Da-d][\).:\-]\s+/, '').trim();
      const key = cleaned.toLowerCase();
      if (cleaned && !seen.has(key)) {
        seen.add(key);
        dedupedOptions.push(cleaned);
      }
    }

    if (!cleanStem || dedupedOptions.length < 4) continue;

    const rawCorrect = Number(q.correctIndex);
    const boundedCorrect =
      Number.isInteger(rawCorrect) && rawCorrect >= 0 && rawCorrect <= 3 ? rawCorrect : 0;

    const { options, correctOptionIndex } = shuffleFourOptions(
      dedupedOptions.slice(0, 4),
      boundedCorrect,
      i + cleanStem.length
    );

    out.push({
      id: `${idPrefix}-${i + 1}`,
      question: cleanStem,
      options,
      correctOptionIndex,
      explanation:
        typeof q.explanation === 'string' && q.explanation.trim()
          ? q.explanation.trim()
          : `Correct answer: ${options[correctOptionIndex]}`,
      sourcePage:
        typeof q.sourcePage === 'number' && q.sourcePage >= 1
          ? Math.round(q.sourcePage)
          : undefined,
    });

    if (out.length >= maxItems) break;
  }

  return out;
}

function buildGroundedObjectiveFallback(
  pages: Array<{ pageNumber: number; text: string }>,
  count: number,
  excludeQuestions: string[] = [],
  variationOffset = 0
): UniversityObjectiveQuestion[] {
  const excludedNorm = new Set(excludeQuestions.map(normalizeStemKey).filter(Boolean));
  const excludedTokens = excludeQuestions.map(tokenizeStemWords);

  // Sample sentences evenly across ALL pages from start to finish (never stuck on page 1)
  const perPageBuckets: Array<Array<{ pageNumber: number; term: string; statement: string }>> = [];

  for (const p of pages) {
    const clean = String(p.text || '').replace(/\s+/g, ' ').trim();
    if (clean.length < 40) continue;
    const sentences = clean
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 35 && s.length <= 240 && !isBoilerplateLine(s));

    const bucket: Array<{ pageNumber: number; term: string; statement: string }> = [];
    for (const sentence of sentences.slice(0, 5)) {
      const colonIdx = sentence.indexOf(':');
      if (colonIdx > 2 && colonIdx < 55 && sentence.length - colonIdx > 18) {
        bucket.push({
          pageNumber: p.pageNumber,
          term: sentence.slice(0, colonIdx).trim(),
          statement: sentence.slice(colonIdx + 1).trim(),
        });
      } else {
        bucket.push({
          pageNumber: p.pageNumber,
          term: '',
          statement: sentence,
        });
      }
    }
    if (bucket.length > 0) perPageBuckets.push(bucket);
  }

  // Round-robin pick across spread page buckets shifted by variationOffset
  const selectedCandidates: Array<{ pageNumber: number; term: string; statement: string }> = [];
  const step = Math.max(1, Math.floor(perPageBuckets.length / Math.max(1, count)));
  const bucketCount = perPageBuckets.length;
  for (let r = 0; r < 5 && selectedCandidates.length < count * 2; r++) {
    const roundIdx = (r + variationOffset) % 5;
    for (let offset = 0; offset < bucketCount && selectedCandidates.length < count * 2; offset += step) {
      const bIdx = (offset + (variationOffset % Math.max(1, step))) % bucketCount;
      const item = perPageBuckets[bIdx][roundIdx];
      if (item) selectedCandidates.push(item);
    }
  }

  const allStatements = perPageBuckets.flatMap((b) => b.map((x) => x.statement));
  const questions: UniversityObjectiveQuestion[] = [];

  for (let i = 0; i < selectedCandidates.length && questions.length < count; i++) {
    const item = selectedCandidates[i];
    const stem = item.term
      ? `Which statement best describes "${item.term}"?`
      : `Which of the following statements from the lecture material is accurate?`;

    if (
      isDuplicateOrNearDuplicate(stem, excludedNorm, excludedTokens) &&
      questions.length < count
    ) {
      // Skip if this exact stem or very close stem was already used
      if (excludedNorm.has(normalizeStemKey(stem))) continue;
    }

    const distPool = Array.from(
      new Set(allStatements.filter((s) => s !== item.statement))
    ).sort(
      (a, b) =>
        Math.abs(a.length - item.statement.length) -
        Math.abs(b.length - item.statement.length)
    );
    const distractors: string[] = [];
    if (distPool.length > 0) {
      const rotateStart = (i + variationOffset) % Math.max(1, Math.min(distPool.length, 6));
      for (let d = 0; d < distPool.length && distractors.length < 3; d++) {
        distractors.push(distPool[(rotateStart + d) % distPool.length]);
      }
    }
    while (distractors.length < 3) {
      distractors.push(
        `A secondary concept discussed elsewhere in this module (${distractors.length + 1}).`
      );
    }

    const { options, correctOptionIndex } = shuffleFourOptions(
      [item.statement, distractors[0], distractors[1], distractors[2]],
      0,
      i + item.pageNumber + variationOffset
    );

    excludedNorm.add(normalizeStemKey(stem));
    excludedTokens.push(tokenizeStemWords(stem));

    questions.push({
      id: `obj-s${variationOffset + 1}-${item.pageNumber}-${questions.length + 1}`,
      question: stem,
      options,
      correctOptionIndex,
      explanation: item.statement,
      sourcePage: item.pageNumber,
    });
  }

  return questions;
}

export async function generateObjectiveQuestionsWithAI(params: {
  title: string;
  pages: Array<{ pageNumber: number; text: string }>;
  questionCount?: number;
  excludeQuestions?: string[];
  setNumber?: number;
  apiKey?: string;
}): Promise<{
  questions: UniversityObjectiveQuestion[];
  source: 'ai' | 'grounded';
  provider: LLMProviderUsed;
}> {
  const count = Math.min(40, Math.max(5, Math.round(Number(params.questionCount) || 20)));
  const setNum = Math.max(1, Math.round(Number(params.setNumber) || 1));
  const variationOffset = Math.max(0, setNum - 1);
  const excludeList = Array.isArray(params.excludeQuestions)
    ? params.excludeQuestions.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 80)
    : [];

  const substantive = getSubstantivePages(params.pages);

  if (substantive.length === 0) {
    return { questions: [], source: 'grounded', provider: 'grounded' };
  }

  const hasGeminiKey = Boolean((params.apiKey || process.env.GEMINI_API_KEY || '').trim().length > 10);
  const hasGroqKey = Boolean((process.env.GROQ_API_KEY || '').trim().length > 10);

  const numBatches =
    hasGeminiKey || hasGroqKey
      ? count <= 15
        ? 1
        : count <= 25
        ? 2
        : 3
      : Math.min(5, Math.max(1, Math.ceil(count / 5)));

  const perBatchCharBudget = hasGeminiKey ? 16000 : hasGroqKey ? 8000 : 3500;
  const basePerBatch = Math.ceil(count / numBatches);

  const batches: Array<{
    batchIdx: number;
    batchCount: number;
    segment: Array<{ pageNumber: number; text: string }>;
  }> = [];

  for (let b = 0; b < numBatches; b++) {
    const startIdx = Math.floor((b * substantive.length) / numBatches);
    const endIdx = Math.max(
      startIdx + 1,
      Math.floor(((b + 1) * substantive.length) / numBatches)
    );
    const slice = substantive.slice(startIdx, endIdx);
    const sampled = sampleSegmentWithinBudget(slice, perBatchCharBudget, variationOffset);
    if (sampled.length > 0) {
      batches.push({
        batchIdx: b,
        batchCount: basePerBatch,
        segment: sampled,
      });
    }
  }

  const cleanCollected: UniversityObjectiveQuestion[] = [];
  const skewedFallback: UniversityObjectiveQuestion[] = [];
  const excludedNormSet = new Set<string>(excludeList.map(normalizeStemKey).filter(Boolean));
  const excludedTokenSets: Array<Set<string>> = excludeList.map(tokenizeStemWords);
  let usedProvider: LLMProviderUsed = 'grounded';

  const exclusionPromptBlock =
    excludeList.length > 0
      ? `\nPREVIOUSLY ASKED QUESTIONS (DO NOT REPEAT, REWORD, OR TEST THE EXACT SAME FACT):\n${excludeList
          .slice(0, 45)
          .map((q, idx) => `${idx + 1}. ${q.slice(0, 110)}`)
          .join('\n')}\nFocus on untested concepts, different details, mechanisms, examples, and other pages in the material.\n`
      : '';

  // Run sequentially unless Gemini is explicitly available so Groq TPM and Pollinations rate limits don't burst-429
  const concurrency = hasGeminiKey ? 2 : 1;
  for (let start = 0; start < batches.length; start += concurrency) {
    const group = batches.slice(start, start + concurrency);
    const batchResults = await Promise.all(
      group.map(async ({ batchIdx, batchCount, segment }) => {
        const materialBlock = segment
          .map((p) => `[PAGE ${p.pageNumber}]\n${p.text}`)
          .join('\n\n---\n\n');
        const requestCount = Math.min(batchCount + 4, 16);

        const systemPrompt = `You are a strict University of Ghana (Legon) lecturer creating Set #${setNum} of authentic Sakai-style undergraduate multiple-choice exam questions from the provided course material.

Critical Exam-Writing & Anti-Cueing Rules:
1. Create exactly ${requestCount} challenging, distinct undergraduate objective questions (mixing conceptual distinctions, mechanism comparisons, and short applied scenarios) directly grounded in this section.
2. NEVER start a question with "According to page", "According to chapter", or "In this slide". Write clean, direct exam stems.
3. Spread questions across ALL pages shown below rather than focusing only on the first page.
4. STRICT LENGTH & GRAMMAR PARITY: All 4 options (A, B, C, D) MUST have nearly identical word count (within ~20-25% of each other) and parallel grammatical structure. NEVER make the correct option noticeably longer, more qualified, or more detailed than the wrong options.
5. GENUINELY COMPETITIVE DISTRACTORS: Every wrong option MUST be a serious, plausible academic alternative drawn from sibling concepts, adjacent mechanisms, related theories, swapped stages/authors, or subtle conceptual misconceptions from THIS SAME material — a student who did NOT study the slides must NOT be able to deduce the answer by common sense or elimination.
6. NO DEAD-GIVEAWAY WORDING: Match tone, hedging, and technical register across all 4 options. NEVER put extreme absolutes ("always", "never", "solely", "completely ignores", "irrelevant") only in wrong options while hedging only the right answer. NEVER use "All of the above", "None of the above", or "Both A and B". NEVER repeat a distinctive keyword from the question stem exclusively in the correct option.
7. Each question MUST include "correctIndex" (0-3, varied unpredictably across questions), a concise 1-2 sentence explanation, and "sourcePage" matching a [PAGE X] number.
8. Output ONLY valid JSON.`;

        const userPrompt = `Course: "${params.title || 'Uploaded Course Material'}" (Set #${setNum}, Section ${batchIdx + 1} of ${batches.length})
Generate ${requestCount} NEW university-level objective questions from these pages (remember: keep all 4 options parallel in length, academic tone, and plausibility so the answer never stands out):${exclusionPromptBlock}
${materialBlock}

Return strictly valid JSON:
{
  "questions": [
    {
      "question": "Direct university exam question?",
      "options": ["Concise parallel option A", "Concise parallel option B", "Concise parallel option C", "Concise parallel option D"],
      "correctIndex": 0,
      "explanation": "Concise 1-2 sentence explanation.",
      "sourcePage": ${segment[0].pageNumber}
    }
  ]
}`;

        const res = await callLLMTextWithProvider(systemPrompt, userPrompt, {
          apiKey: params.apiKey,
          jsonMode: true,
          timeoutMs: 24000,
          maxOutputTokens: hasGeminiKey ? 8192 : hasGroqKey ? 4096 : 3000,
        });

        const parsed = safeParseJSON<{ questions?: any[] }>(res.text);
        return {
          provider: res.provider,
          items: parseObjectiveBatch(parsed, `obj-s${setNum}-ai-b${batchIdx}`, requestCount + 2),
        };
      })
    );

    for (const batch of batchResults) {
      if (batch.items.length > 0 && batch.provider !== 'grounded') {
        usedProvider = batch.provider;
      }
      for (const item of batch.items) {
        if (!isDuplicateOrNearDuplicate(item.question, excludedNormSet, excludedTokenSets)) {
          excludedNormSet.add(normalizeStemKey(item.question));
          excludedTokenSets.push(tokenizeStemWords(item.question));
          if (hasObviousAnswerGiveaway(item.options, item.correctOptionIndex)) {
            skewedFallback.push(item);
          } else {
            cleanCollected.push(item);
          }
        }
      }
    }
  }

  const finalAiList = [...cleanCollected];
  for (const item of skewedFallback) {
    if (finalAiList.length >= count) break;
    finalAiList.push(item);
  }

  if (finalAiList.length >= 3) {
    return {
      questions: rebalanceAnswerPositions(finalAiList.slice(0, count), setNum),
      source: 'ai',
      provider: usedProvider,
    };
  }

  return {
    questions: rebalanceAnswerPositions(
      buildGroundedObjectiveFallback(substantive, count, excludeList, variationOffset),
      setNum
    ),
    source: 'grounded',
    provider: 'grounded',
  };
}

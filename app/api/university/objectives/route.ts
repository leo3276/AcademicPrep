import { NextRequest, NextResponse } from 'next/server';
import { generateObjectiveQuestionsWithAI } from '@/lib/aiExplainerService';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface ObjectivesRequestBody {
  title?: string;
  pages?: Array<{ pageNumber?: number; text?: string }>;
  questionCount?: number;
  excludeQuestions?: string[];
  setNumber?: number;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as ObjectivesRequestBody | null;
    if (!body || !Array.isArray(body.pages) || body.pages.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Please upload a readable slide or text material.' },
        { status: 400 }
      );
    }

    const pages = body.pages
      .map((p, idx) => ({
        pageNumber: Number(p?.pageNumber) || idx + 1,
        text: typeof p?.text === 'string' ? p.text : '',
      }))
      .filter((p) => p.text.trim().length > 0);

    const totalChars = pages.reduce((sum, p) => sum + p.text.replace(/\s+/g, '').length, 0);
    if (totalChars < 40) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Could not extract enough readable text from this file. If it is a scanned image PDF, please upload a text-based PDF or .txt file.',
        },
        { status: 400 }
      );
    }

    const title =
      typeof body.title === 'string' && body.title.trim()
        ? body.title.trim()
        : 'Uploaded Course Material';

    const questionCount = Number(body.questionCount) || 20;
    const setNumber = Math.max(1, Math.round(Number(body.setNumber) || 1));
    const excludeQuestions = Array.isArray(body.excludeQuestions)
      ? body.excludeQuestions
          .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
          .map((q) => q.trim().slice(0, 200))
          .slice(0, 80)
      : [];

    const headerApiKey = req.headers.get('x-gemini-api-key') || '';
    const geminiApiKey = process.env.GEMINI_API_KEY || headerApiKey;

    const result = await generateObjectiveQuestionsWithAI({
      title,
      pages,
      questionCount,
      excludeQuestions,
      setNumber,
      apiKey: geminiApiKey,
    });

    if (!result.questions || result.questions.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'Could not generate objective questions from this material. Please try again.',
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      title,
      questions: result.questions,
      source: result.source,
      provider: result.provider,
    });
  } catch (err: any) {
    console.error('[POST /api/university/objectives] error:', err?.message || err);
    return NextResponse.json(
      { success: false, error: 'Server error generating objective questions.' },
      { status: 500 }
    );
  }
}

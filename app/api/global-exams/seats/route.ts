import { NextRequest, NextResponse } from 'next/server';
import { getStudentFromRequest } from '@/lib/serverAuth';
import { getLiveSeatStats } from '@/lib/globalExamsStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const student = await getStudentFromRequest(req).catch(() => null);
    const stats = await getLiveSeatStats(student?.phone_number ? String(student.phone_number) : undefined);

    return NextResponse.json({
      success: true,
      ...stats,
    });
  } catch (err: any) {
    console.error('[/api/global-exams/seats] error:', err?.message || err);
    return NextResponse.json(
      { success: false, message: 'Failed to load live seat counts.' },
      { status: 500 }
    );
  }
}

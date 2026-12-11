import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, adminUnauthorized } from '@/lib/adminAuth';
import { isValidGhanaPhone, normalizePhone } from '@/lib/serverAuth';
import { ALL_SUBJECT_IDS, GlobalExamPackageId } from '@/lib/globalExamsConfig';
import {
  adminApprovePendingRegistration,
  adminDeleteGlobalExamRegistration,
  adminManualGrantGlobalExam,
  adminRevokeGlobalExamRegistration,
  getAdminGlobalExamDashboard,
  getGlobalExamManifest,
  updateGlobalExamSettings,
} from '@/lib/globalExamsStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  if (!requireAdmin(request)) {
    return adminUnauthorized();
  }

  try {
    const dashboard = await getAdminGlobalExamDashboard();
    return NextResponse.json({
      success: true,
      ...dashboard,
    });
  } catch (err: any) {
    console.error('[GET /api/admin/global-exams] error:', err?.message || err);
    return NextResponse.json(
      { success: false, error: 'Failed to load Global Exams admin dashboard.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  if (!requireAdmin(request)) {
    return adminUnauthorized();
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const action = String(body?.action || '').trim();

  try {
    if (action === 'update_settings') {
      const updated = await updateGlobalExamSettings(body?.settings || {});
      const dashboard = await getAdminGlobalExamDashboard();
      return NextResponse.json({
        success: true,
        settings: updated,
        dashboard,
      });
    }

    if (action === 'toggle_subject') {
      const subjectId = String(body?.subjectId || '').trim().toLowerCase();
      if (!ALL_SUBJECT_IDS.includes(subjectId)) {
        return NextResponse.json({ success: false, error: 'Invalid subject ID.' }, { status: 400 });
      }
      const manifest = await getGlobalExamManifest();
      const currentDisabled = new Set(manifest.settings?.disabledSubjectIds || []);
      if (currentDisabled.has(subjectId)) {
        currentDisabled.delete(subjectId);
      } else {
        currentDisabled.add(subjectId);
      }
      const updated = await updateGlobalExamSettings({
        disabledSubjectIds: Array.from(currentDisabled),
      });
      const dashboard = await getAdminGlobalExamDashboard();
      return NextResponse.json({
        success: true,
        settings: updated,
        dashboard,
      });
    }

    if (action === 'manual_grant') {
      const cleanPhone = normalizePhone(String(body?.studentPhone || ''));
      if (!isValidGhanaPhone(cleanPhone)) {
        return NextResponse.json(
          { success: false, error: 'Please enter a valid 10-digit Ghanaian phone number.' },
          { status: 400 }
        );
      }
      const studentName = String(body?.studentName || '').trim();
      if (!studentName) {
        return NextResponse.json(
          { success: false, error: 'Please enter the student full name.' },
          { status: 400 }
        );
      }

      const packageId = (String(body?.packageId || 'single').trim().toLowerCase() ||
        'single') as GlobalExamPackageId;

      const grantRes = await adminManualGrantGlobalExam({
        studentPhone: cleanPhone,
        studentName,
        packageId,
        singleSubjectId:
          typeof body?.singleSubjectId === 'string' ? body.singleSubjectId : undefined,
        customSubjectIds: Array.isArray(body?.customSubjectIds)
          ? body.customSubjectIds
          : undefined,
        amountGhs: body?.amountGhs !== undefined ? Number(body.amountGhs) : undefined,
        note: typeof body?.note === 'string' ? body.note : undefined,
      });

      if (!grantRes.success) {
        return NextResponse.json(
          { success: false, error: grantRes.error || 'Could not grant seat.' },
          { status: 400 }
        );
      }

      const dashboard = await getAdminGlobalExamDashboard();
      return NextResponse.json({
        success: true,
        registration: grantRes.registration,
        dashboard,
      });
    }

    if (action === 'approve_pending') {
      const reference = String(body?.reference || '').trim();
      const res = await adminApprovePendingRegistration(reference);
      if (!res.success) {
        return NextResponse.json(
          { success: false, error: res.error || 'Could not approve registration.' },
          { status: 400 }
        );
      }
      const dashboard = await getAdminGlobalExamDashboard();
      return NextResponse.json({
        success: true,
        registration: res.registration,
        dashboard,
      });
    }

    if (action === 'revoke_registration') {
      const reference = String(body?.reference || '').trim();
      const reason =
        typeof body?.reason === 'string' && body.reason.trim()
          ? body.reason.trim()
          : 'Revoked by administrator';
      const res = await adminRevokeGlobalExamRegistration(reference, reason);
      if (!res.success) {
        return NextResponse.json(
          { success: false, error: res.error || 'Could not revoke registration.' },
          { status: 404 }
        );
      }
      const dashboard = await getAdminGlobalExamDashboard();
      return NextResponse.json({
        success: true,
        registration: res.registration,
        dashboard,
      });
    }

    if (action === 'delete_registration') {
      const reference = String(body?.reference || '').trim();
      const res = await adminDeleteGlobalExamRegistration(reference);
      if (!res.success) {
        return NextResponse.json(
          { success: false, error: res.error || 'Could not delete registration.' },
          { status: 404 }
        );
      }
      const dashboard = await getAdminGlobalExamDashboard();
      return NextResponse.json({
        success: true,
        dashboard,
      });
    }

    return NextResponse.json(
      { success: false, error: `Unsupported action: ${action}` },
      { status: 400 }
    );
  } catch (err: any) {
    console.error('[POST /api/admin/global-exams] error:', err?.message || err);
    return NextResponse.json(
      { success: false, error: 'Server error processing Global Exams admin action.' },
      { status: 500 }
    );
  }
}

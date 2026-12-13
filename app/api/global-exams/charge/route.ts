import { NextRequest, NextResponse } from 'next/server';
import { getStudentFromRequest, normalizePhone } from '@/lib/serverAuth';
import {
  resolveGlobalExamSelection,
  resolveGlobalExamSubjectsSelection,
} from '@/lib/globalExamsConfig';
import { getPaystackSecretKey } from '@/lib/paystackKeys';
import { formatMomoErrorMessage } from '@/lib/momoErrors';
import { normalizeClientNetwork, toPaystackProvider } from '@/lib/paymentsStore';
import {
  createPendingGlobalExamRegistration,
  getGlobalExamManifest,
  markGlobalExamPaymentFailed,
  markGlobalExamPaymentSuccess,
} from '@/lib/globalExamsStore';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const studentRow = await getStudentFromRequest(req);
    if (!studentRow) {
      return NextResponse.json(
        {
          success: false,
          message: 'Please sign in or create an account to reserve your Global Exam seat.',
        },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);
    const cleanMomoPhone = normalizePhone(body?.phone || '');
    const clientNetwork = normalizeClientNetwork(body?.network || '');
    const paystackProvider = toPaystackProvider(body?.network || '');
    const packageId = typeof body?.packageId === 'string' ? body.packageId : '';
    const singleSubjectId =
      typeof body?.singleSubjectId === 'string' ? body.singleSubjectId : undefined;
    const rawSubjectIds = Array.isArray(body?.subjectIds)
      ? body.subjectIds.filter((id: unknown): id is string => typeof id === 'string')
      : null;

    if (!/^0[235]\d{8}$/.test(cleanMomoPhone)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Please enter a valid 10-digit Ghana Mobile Money number (e.g. 0241234567).',
        },
        { status: 400 }
      );
    }

    if (!clientNetwork || !paystackProvider) {
      return NextResponse.json(
        {
          success: false,
          message: 'Please select a valid Mobile Money network (MTN, Telecel, or AirtelTigo).',
        },
        { status: 400 }
      );
    }

    const manifest = await getGlobalExamManifest();
    if (manifest.settings && !manifest.settings.registrationOpen) {
      return NextResponse.json(
        {
          success: false,
          message: 'Global Exams registration is currently paused by the administrator.',
        },
        { status: 403 }
      );
    }

    const selection =
      rawSubjectIds && rawSubjectIds.length > 0
        ? resolveGlobalExamSubjectsSelection(rawSubjectIds, manifest.settings)
        : resolveGlobalExamSelection(packageId, singleSubjectId, manifest.settings?.pricesGhs);
    if (!selection) {
      return NextResponse.json(
        { success: false, message: 'Please select at least one valid subject.' },
        { status: 400 }
      );
    }

    const secretKey = getPaystackSecretKey();
    if (!secretKey) {
      return NextResponse.json(
        { success: false, message: 'Payment gateway is not configured on the server.' },
        { status: 500 }
      );
    }

    const studentPhone = String(studentRow.phone_number);
    const studentName = String(studentRow.full_name || 'Student');
    const userId = String(studentRow.id);
    const reference = `GEXAM-${selection.packageId.toUpperCase()}-${Date.now()}-${Math.random()
      .toString(36)
      .substring(2, 7)
      .toUpperCase()}`;

    const pendingRes = await createPendingGlobalExamRegistration({
      reference,
      userId,
      studentPhone,
      studentName,
      packageId: selection.packageId,
      packageLabel: selection.label,
      amountPesewas: selection.amountPesewas,
      network: clientNetwork,
      momoPhone: cleanMomoPhone,
      subjectIds: selection.subjectIds,
    });

    if (!pendingRes.success) {
      return NextResponse.json(
        { success: false, message: pendingRes.error || 'Could not reserve seat.' },
        { status: 400 }
      );
    }

    const chargeRes = await fetch('https://api.paystack.co/charge', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: `student.${studentPhone}@acadmicprep.com`,
        amount: selection.amountPesewas,
        currency: 'GHS',
        reference,
        mobile_money: {
          phone: cleanMomoPhone,
          provider: paystackProvider,
        },
        metadata: {
          purchase_type: 'global_exam',
          user_id: userId,
          package_id: selection.packageId,
          package_label: selection.label,
          subject_ids: selection.subjectIds.join(','),
          subject_count: selection.subjectIds.length,
          discount_ghs: selection.discountGhs || 0,
          custom_fields: [
            {
              display_name: 'Student Name',
              variable_name: 'student_name',
              value: studentName,
            },
            {
              display_name: 'Phone Number',
              variable_name: 'phone_number',
              value: studentPhone,
            },
            {
              display_name: 'Global Exam Package',
              variable_name: 'package_id',
              value: selection.label,
            },
          ],
        },
      }),
    });

    const chargeJson = await chargeRes.json().catch(() => null);

    if (!chargeRes.ok || !chargeJson?.status || !chargeJson?.data) {
      const failMsg = formatMomoErrorMessage(
        chargeJson?.data?.message || chargeJson?.message,
        'Could not initiate Mobile Money prompt. Please check the number and try again.'
      );
      await markGlobalExamPaymentFailed(reference, failMsg);
      return NextResponse.json({ success: false, reference, message: failMsg }, { status: 400 });
    }

    const data = chargeJson.data;
    const chargeStatus = String(data.status || 'pay_offline');

    if (chargeStatus === 'failed') {
      const failMsg = formatMomoErrorMessage(
        data.gateway_response || data.message,
        'Mobile Money charge was declined.'
      );
      await markGlobalExamPaymentFailed(reference, failMsg);
      return NextResponse.json(
        { success: false, reference, status: 'failed', message: failMsg },
        { status: 400 }
      );
    }

    if (chargeStatus === 'success') {
      const successRes = await markGlobalExamPaymentSuccess({
        reference,
        amountPesewas: Number(data.amount || selection.amountPesewas),
        paidAt: typeof data?.paid_at === 'string' ? data.paid_at : undefined,
      });
      return NextResponse.json({
        success: true,
        reference,
        status: 'paid',
        seatAssignments: successRes.registration?.seatAssignments || {},
        message: 'Payment confirmed and seat assigned.',
        amountGhs: selection.amountGhs,
      });
    }

    return NextResponse.json({
      success: true,
      reference,
      status: chargeStatus === 'send_otp' ? 'send_otp' : 'pay_offline',
      message:
        data.display_text ||
        'Approve the Mobile Money prompt on your phone and enter your MoMo PIN.',
      amountGhs: selection.amountGhs,
    });
  } catch (err: any) {
    console.error('[/api/global-exams/charge] error:', err?.message || err);
    return NextResponse.json(
      { success: false, message: 'Server error initiating Global Exam payment.' },
      { status: 500 }
    );
  }
}

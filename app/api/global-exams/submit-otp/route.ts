import { NextRequest, NextResponse } from 'next/server';
import { getStudentFromRequest, normalizePhone } from '@/lib/serverAuth';
import { getPaystackSecretKey } from '@/lib/paystackKeys';
import { formatMomoErrorMessage } from '@/lib/momoErrors';
import {
  getGlobalExamRegistrationByReference,
  markGlobalExamPaymentFailed,
  markGlobalExamPaymentSuccess,
} from '@/lib/globalExamsStore';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const studentRow = await getStudentFromRequest(req);
    if (!studentRow) {
      return NextResponse.json(
        { success: false, message: 'Please sign in to continue.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);
    const reference = typeof body?.reference === 'string' ? body.reference.trim() : '';
    const otp = typeof body?.otp === 'string' ? body.otp.trim().replace(/\s+/g, '') : '';

    if (!reference || !otp) {
      return NextResponse.json(
        { success: false, message: 'Please enter the OTP sent to your phone.' },
        { status: 400 }
      );
    }

    const reg = await getGlobalExamRegistrationByReference(reference);
    if (
      !reg ||
      (reg.userId !== String(studentRow.id) &&
        normalizePhone(reg.studentPhone) !== normalizePhone(String(studentRow.phone_number || '')))
    ) {
      return NextResponse.json(
        { success: false, message: 'Registration session not found for your account.' },
        { status: 404 }
      );
    }

    const secretKey = getPaystackSecretKey();
    if (!secretKey) {
      return NextResponse.json(
        { success: false, message: 'Payment gateway is not configured.' },
        { status: 500 }
      );
    }

    const res = await fetch('https://api.paystack.co/charge/submit_otp', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ otp, reference }),
    });

    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.status) {
      const msg = formatMomoErrorMessage(
        json?.data?.message || json?.message,
        'Invalid OTP. Please check and try again.'
      );
      return NextResponse.json({ success: false, message: msg }, { status: 400 });
    }

    const chargeStatus = String(json.data?.status || 'pay_offline');
    if (chargeStatus === 'failed') {
      const failMsg = formatMomoErrorMessage(
        json.data?.gateway_response || json.data?.message,
        'Transaction failed.'
      );
      await markGlobalExamPaymentFailed(reference, failMsg);
      return NextResponse.json(
        { success: false, status: 'failed', message: failMsg },
        { status: 400 }
      );
    }

    if (chargeStatus === 'success') {
      const successRes = await markGlobalExamPaymentSuccess({
        reference,
        amountPesewas: Number(json.data?.amount || reg.amountPesewas),
        paidAt: typeof json.data?.paid_at === 'string' ? json.data.paid_at : undefined,
      });
      return NextResponse.json({
        success: true,
        reference,
        status: 'paid',
        seatAssignments: successRes.registration?.seatAssignments || {},
        message: 'Payment confirmed.',
      });
    }

    return NextResponse.json({
      success: true,
      reference,
      status: 'pay_offline',
      message:
        json.data?.display_text ||
        'OTP accepted. Now check your phone and enter your MoMo PIN.',
    });
  } catch (err: any) {
    console.error('[/api/global-exams/submit-otp] error:', err?.message || err);
    return NextResponse.json(
      { success: false, message: 'Server error submitting OTP.' },
      { status: 500 }
    );
  }
}

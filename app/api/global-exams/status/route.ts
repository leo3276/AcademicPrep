import { NextRequest, NextResponse } from 'next/server';
import { getStudentFromRequest, normalizePhone } from '@/lib/serverAuth';
import { getPaystackSecretKey } from '@/lib/paystackKeys';
import { formatMomoErrorMessage } from '@/lib/momoErrors';
import {
  getGlobalExamRegistrationByReference,
  markGlobalExamPaymentExpired,
  markGlobalExamPaymentFailed,
  markGlobalExamPaymentSuccess,
} from '@/lib/globalExamsStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TIMEOUT_MS = 150 * 1000;

export async function GET(req: NextRequest) {
  try {
    const studentRow = await getStudentFromRequest(req);
    if (!studentRow) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const reference = (searchParams.get('reference') || '').trim();
    const forceTimeout = searchParams.get('timeout') === '1';

    if (!reference) {
      return NextResponse.json(
        { success: false, message: 'Missing payment reference.' },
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
        { success: false, message: 'Registration record not found.' },
        { status: 404 }
      );
    }

    if (reg.status === 'paid' || reg.status === 'failed' || reg.status === 'expired') {
      const friendlyReason =
        reg.status === 'failed' || reg.status === 'expired'
          ? formatMomoErrorMessage(reg.failureReason)
          : reg.failureReason || null;
      return NextResponse.json({
        success: true,
        reference: reg.reference,
        status: reg.status,
        failureReason: friendlyReason,
        registration: reg,
        seatAssignments: reg.seatAssignments,
      });
    }

    const secretKey = getPaystackSecretKey();
    const ageMs = Date.now() - new Date(reg.createdAt).getTime();
    const isTimedOut = forceTimeout || ageMs >= TIMEOUT_MS;

    if (secretKey) {
      const verifyRes = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${secretKey}`,
            'Content-Type': 'application/json',
          },
          cache: 'no-store',
        }
      ).catch(() => null);

      if (verifyRes && verifyRes.ok) {
        const verifyJson = await verifyRes.json().catch(() => null);
        const pData = verifyJson?.data;
        const pStatus = String(pData?.status || '').toLowerCase();

        if (
          pStatus === 'success' &&
          pData?.currency === 'GHS' &&
          Number(pData?.amount) >= reg.amountPesewas
        ) {
          const result = await markGlobalExamPaymentSuccess({
            reference,
            amountPesewas: Number(pData.amount),
            paidAt: typeof pData?.paid_at === 'string' ? pData.paid_at : undefined,
          });

          return NextResponse.json({
            success: true,
            reference,
            status: 'paid',
            failureReason: null,
            registration: result.registration,
            seatAssignments: result.registration?.seatAssignments || {},
          });
        }

        if (pStatus === 'failed' || pStatus === 'reversed') {
          const reason = formatMomoErrorMessage(
            pData?.gateway_response,
            'Payment was declined or cancelled on your phone.'
          );
          await markGlobalExamPaymentFailed(reference, reason);
          return NextResponse.json({
            success: true,
            reference,
            status: 'failed',
            failureReason: reason,
          });
        }

        if (pStatus === 'abandoned' && isTimedOut) {
          const reason = 'Payment timed out before MoMo PIN approval.';
          await markGlobalExamPaymentExpired(reference, reason);
          return NextResponse.json({
            success: true,
            reference,
            status: 'expired',
            failureReason: reason,
          });
        }
      }
    }

    if (isTimedOut) {
      const reason = 'Payment confirmation timed out. Please try again.';
      await markGlobalExamPaymentExpired(reference, reason);
      return NextResponse.json({
        success: true,
        reference,
        status: 'expired',
        failureReason: reason,
      });
    }

    return NextResponse.json({
      success: true,
      reference,
      status: 'pending',
      failureReason: null,
    });
  } catch (err: any) {
    console.error('[/api/global-exams/status] error:', err?.message || err);
    return NextResponse.json(
      { success: false, message: 'Server error checking seat registration status.' },
      { status: 500 }
    );
  }
}

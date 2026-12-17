import { NextRequest, NextResponse } from 'next/server';
import { getPaystackSecretKey } from '@/lib/paystackKeys';
import { resolvePlanById } from '@/lib/momoConfig';
import { getStudentFromRequest, normalizePhone } from '@/lib/serverAuth';
import { findStudentByPhone } from '@/lib/dbService';
import { evaluatePassStatus, getEffectivePlanPriceGhs } from '@/lib/passStatus';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { phoneNumber, studentName, email, planId } = body;

    const secretKey = getPaystackSecretKey();
    if (!secretKey) {
      return NextResponse.json(
        { success: false, message: 'Paystack secret key is not configured on server' },
        { status: 500 }
      );
    }

    const cleanPhone = normalizePhone(phoneNumber || '');
    const sessionStudent = await getStudentFromRequest(req);
    const studentRow = sessionStudent || (cleanPhone ? await findStudentByPhone(cleanPhone) : null);
    const passStatus = studentRow
      ? evaluatePassStatus({
          hasFullAccessFlag: Boolean(studentRow.has_full_access),
          accessExpiresAt:
            typeof studentRow.access_expires_at === 'string' ? studentRow.access_expires_at : null,
          accessType: typeof studentRow.access_type === 'string' ? studentRow.access_type : null,
        })
      : null;

    const plan = resolvePlanById(planId);
    const effectiveAmountGhs = getEffectivePlanPriceGhs(plan.id, Boolean(passStatus?.isGracePeriod));
    const graceDiscountApplied = plan.id === 'monthly' && Boolean(passStatus?.isGracePeriod);
    const amountPesewas = effectiveAmountGhs * 100;

    const customerEmail = email || `student.${cleanPhone || Date.now()}@acadmicprep.com`;
    const ref = `PREP-${plan.id.toUpperCase()}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

    const paystackRes = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: customerEmail,
        amount: amountPesewas,
        currency: 'GHS',
        reference: ref,
        channels: ['mobile_money', 'card'],
        metadata: {
          plan_id: plan.id,
          plan_label: plan.label,
          validity_days: plan.validityDays,
          grace_discount_applied: graceDiscountApplied,
          regular_amount_ghs: plan.amountGhs,
          custom_fields: [
            {
              display_name: 'Student Name',
              variable_name: 'student_name',
              value: studentName || 'AcademicPrep Student',
            },
            {
              display_name: 'Phone Number',
              variable_name: 'phone_number',
              value: cleanPhone,
            },
            {
              display_name: 'Pass Tier',
              variable_name: 'plan_id',
              value: plan.id,
            },
          ],
        },
      }),
    });

    const initData = await paystackRes.json();

    if (!paystackRes.ok || !initData.status || !initData.data?.access_code) {
      return NextResponse.json(
        {
          success: false,
          message: initData.message || 'Failed to initialize payment with Paystack',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      access_code: initData.data.access_code,
      authorization_url: initData.data.authorization_url,
      reference: initData.data.reference || ref,
      email: customerEmail,
      planId: plan.id,
      amountGhs: effectiveAmountGhs,
      graceDiscountApplied,
      validityDays: plan.validityDays,
    });
  } catch (err: any) {
    console.warn('Paystack initialize error:', err?.message || err);
    return NextResponse.json(
      { success: false, message: 'Server error initializing payment' },
      { status: 500 }
    );
  }
}

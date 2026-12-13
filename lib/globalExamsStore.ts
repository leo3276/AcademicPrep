import fs from 'fs';
import path from 'path';
import { supabaseAdmin } from './supabaseClient';
import { uploadToR2, isR2Configured, R2_PUBLIC_URL } from './r2Client';
import { normalizePhone } from './serverAuth';
import { ClientMomoNetwork } from './paymentsStore';
import {
  ALL_SUBJECT_IDS,
  DEFAULT_GLOBAL_EXAM_SETTINGS,
  GLOBAL_EXAM_SEAT_CAPACITY,
  GLOBAL_EXAM_START_ISO,
  GLOBAL_EXAM_SUBJECTS,
  GlobalExamPackageId,
  GlobalExamSettings,
  normalizeGlobalExamSettings,
  resolveGlobalExamSelection,
  resolveGlobalExamSubjectsSelection,
} from './globalExamsConfig';

export type GlobalExamRegistrationStatus = 'pending' | 'paid' | 'failed' | 'expired';

export interface GlobalExamRegistration {
  id: string;
  reference: string;
  userId: string;
  studentPhone: string;
  studentName: string;
  packageId: GlobalExamPackageId;
  packageLabel: string;
  amountPesewas: number;
  network: ClientMomoNetwork;
  momoPhone: string;
  subjectIds: string[];
  seatAssignments: Record<string, number>;
  status: GlobalExamRegistrationStatus;
  failureReason?: string | null;
  revokedByAdmin?: boolean;
  grantedByAdmin?: boolean;
  adminNote?: string | null;
  paidAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GlobalExamManifest {
  examStartIso: string;
  settings?: GlobalExamSettings;
  settingsUpdatedAt?: string;
  deletedReferences?: string[];
  registrations: GlobalExamRegistration[];
}

export interface StudentSeatInfo {
  seatNumber: number;
  reference: string;
  paidAt: string;
}

export interface LiveSeatStats {
  capacity: number;
  examStartIso: string;
  settings: GlobalExamSettings;
  seatCounts: Record<string, number>;
  totalBookedSeats: number;
  mySeats: Record<string, StudentSeatInfo>;
  myRegistrations: GlobalExamRegistration[];
}

export interface AdminSubjectStat {
  id: string;
  name: string;
  code: string;
  category: 'core' | 'elective';
  booked: number;
  capacity: number;
  remaining: number;
  disabled: boolean;
}

export interface AdminGlobalExamDashboard {
  settings: GlobalExamSettings;
  summary: {
    totalPaidRegistrations: number;
    totalPendingRegistrations: number;
    totalFailedRegistrations: number;
    uniqueCandidates: number;
    totalBookedSeats: number;
    totalCapacity: number;
    totalRevenueGhs: number;
    revenueByPackage: Record<GlobalExamPackageId, { count: number; revenueGhs: number }>;
  };
  subjectStats: AdminSubjectStat[];
  registrations: GlobalExamRegistration[];
}

const DATA_FILE = path.join(process.cwd(), 'data', 'global_exams.json');
const MANIFEST_FILE = 'global_exams_manifest.json';
const DOCUMENTS_BUCKET = 'documents';

const STATUS_PRIORITY: Record<GlobalExamRegistrationStatus, number> = {
  paid: 4,
  failed: 3,
  expired: 2,
  pending: 1,
};

function mergeRegistrations(
  sources: GlobalExamRegistration[][],
  deletedSet: Set<string>
): GlobalExamRegistration[] {
  const byRef = new Map<string, GlobalExamRegistration>();
  for (const list of sources) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || !item.reference || deletedSet.has(item.reference)) continue;
      const existing = byRef.get(item.reference);
      if (!existing) {
        byRef.set(item.reference, item);
        continue;
      }

      const itemTime = new Date(item.updatedAt || 0).getTime();
      const existingTime = new Date(existing.updatedAt || 0).getTime();

      // Explicit admin revocation with newer timestamp overrides stale paid copies across mirrors
      if (item.revokedByAdmin && !existing.revokedByAdmin && itemTime >= existingTime) {
        byRef.set(item.reference, item);
        continue;
      }
      if (existing.revokedByAdmin && !item.revokedByAdmin && existingTime >= itemTime) {
        continue;
      }

      const pNew = STATUS_PRIORITY[item.status] || 0;
      const pOld = STATUS_PRIORITY[existing.status] || 0;
      if (pNew > pOld || (pNew === pOld && itemTime > existingTime)) {
        byRef.set(item.reference, item);
      }
    }
  }
  return Array.from(byRef.values()).sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );
}

export async function getGlobalExamManifest(): Promise<GlobalExamManifest> {
  const sources: GlobalExamRegistration[][] = [];
  const deletedSet = new Set<string>();
  let latestSettingsTime = -1;
  let winningSettings: GlobalExamSettings = {
    ...DEFAULT_GLOBAL_EXAM_SETTINGS,
    pricesGhs: { ...DEFAULT_GLOBAL_EXAM_SETTINGS.pricesGhs },
    disabledSubjectIds: [...DEFAULT_GLOBAL_EXAM_SETTINGS.disabledSubjectIds],
    prizes: DEFAULT_GLOBAL_EXAM_SETTINGS.prizes.map((p) => ({ ...p })),
  };
  let winningSettingsUpdatedAt: string | undefined;

  const ingestManifest = (parsed: any) => {
    if (!parsed || typeof parsed !== 'object') return;
    if (Array.isArray(parsed.registrations)) {
      sources.push(parsed.registrations);
    }
    if (Array.isArray(parsed.deletedReferences)) {
      for (const ref of parsed.deletedReferences) {
        if (typeof ref === 'string' && ref) deletedSet.add(ref);
      }
    }
    const candidateTime = parsed.settingsUpdatedAt
      ? new Date(parsed.settingsUpdatedAt).getTime()
      : parsed.settings || parsed.examStartIso
      ? 0
      : -1;
    if (candidateTime >= latestSettingsTime) {
      latestSettingsTime = candidateTime;
      winningSettings = normalizeGlobalExamSettings({
        ...(parsed.settings || {}),
        examStartIso:
          parsed.settings?.examStartIso || parsed.examStartIso || GLOBAL_EXAM_START_ISO,
      });
      if (typeof parsed.settingsUpdatedAt === 'string') {
        winningSettingsUpdatedAt = parsed.settingsUpdatedAt;
      }
    }
  };

  if (isR2Configured || R2_PUBLIC_URL) {
    try {
      const res = await fetch(`${R2_PUBLIC_URL}/${MANIFEST_FILE}?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        ingestManifest(await res.json());
      }
    } catch {
      // Fallback below
    }
  }

  try {
    const { data, error } = await supabaseAdmin.storage
      .from(DOCUMENTS_BUCKET)
      .download(MANIFEST_FILE);
    if (!error && data) {
      ingestManifest(JSON.parse(await data.text()));
    }
  } catch {
    // Fallback below
  }

  try {
    if (fs.existsSync(DATA_FILE)) {
      ingestManifest(JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8')));
    }
  } catch {
    // Ignore local read failure
  }

  return {
    examStartIso: winningSettings.examStartIso || GLOBAL_EXAM_START_ISO,
    settings: winningSettings,
    settingsUpdatedAt: winningSettingsUpdatedAt,
    deletedReferences: Array.from(deletedSet).slice(-5000),
    registrations: mergeRegistrations(sources, deletedSet),
  };
}

async function saveGlobalExamManifest(manifest: GlobalExamManifest): Promise<void> {
  const normalized = normalizeGlobalExamSettings(manifest.settings);
  const toSave: GlobalExamManifest = {
    ...manifest,
    examStartIso: normalized.examStartIso,
    settings: normalized,
  };
  const payload = JSON.stringify(toSave, null, 2);

  if (isR2Configured) {
    try {
      await uploadToR2(MANIFEST_FILE, Buffer.from(payload), 'application/json', '0');
    } catch (err) {
      console.warn('[globalExamsStore] R2 save warning:', err);
    }
  }

  try {
    await supabaseAdmin.storage.from(DOCUMENTS_BUCKET).upload(MANIFEST_FILE, payload, {
      upsert: true,
      contentType: 'application/json',
      cacheControl: '0',
    });
  } catch (err) {
    console.warn('[globalExamsStore] Supabase save warning:', err);
  }

  try {
    const dir = path.dirname(DATA_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(DATA_FILE, payload, 'utf-8');
  } catch {
    // Read-only serverless filesystem
  }
}

function computeSubjectOccupancy(registrations: GlobalExamRegistration[]): {
  seatCounts: Record<string, number>;
  maxSeatNumber: Record<string, number>;
  seatsByPhone: Map<string, Record<string, StudentSeatInfo>>;
} {
  const seatCounts: Record<string, number> = {};
  const maxSeatNumber: Record<string, number> = {};
  const seatsByPhone = new Map<string, Record<string, StudentSeatInfo>>();

  for (const subj of GLOBAL_EXAM_SUBJECTS) {
    seatCounts[subj.id] = 0;
    maxSeatNumber[subj.id] = 0;
  }

  const paidSorted = registrations
    .filter((r) => r.status === 'paid')
    .sort(
      (a, b) =>
        new Date(a.paidAt || a.createdAt).getTime() -
        new Date(b.paidAt || b.createdAt).getTime()
    );

  for (const reg of paidSorted) {
    const cleanPhone = normalizePhone(reg.studentPhone);
    const existingPhoneSeats = seatsByPhone.get(cleanPhone) || {};

    for (const subjId of reg.subjectIds || []) {
      const assigned = Number(reg.seatAssignments?.[subjId] || 0);
      if (assigned > 0 && !existingPhoneSeats[subjId]) {
        existingPhoneSeats[subjId] = {
          seatNumber: assigned,
          reference: reg.reference,
          paidAt: reg.paidAt || reg.createdAt,
        };
        seatCounts[subjId] = (seatCounts[subjId] || 0) + 1;
        if (assigned > (maxSeatNumber[subjId] || 0)) {
          maxSeatNumber[subjId] = assigned;
        }
      }
    }

    seatsByPhone.set(cleanPhone, existingPhoneSeats);
  }

  return { seatCounts, maxSeatNumber, seatsByPhone };
}

export async function getLiveSeatStats(studentPhone?: string): Promise<LiveSeatStats> {
  const manifest = await getGlobalExamManifest();
  const settings = normalizeGlobalExamSettings(manifest.settings);
  const { seatCounts, seatsByPhone } = computeSubjectOccupancy(manifest.registrations);
  const cleanPhone = normalizePhone(studentPhone || '');

  const mySeats = cleanPhone ? seatsByPhone.get(cleanPhone) || {} : {};
  const myRegistrations = cleanPhone
    ? manifest.registrations.filter((r) => normalizePhone(r.studentPhone) === cleanPhone)
    : [];

  const totalBookedSeats = Object.values(seatCounts).reduce((sum, n) => sum + n, 0);

  return {
    capacity: settings.seatCapacity || GLOBAL_EXAM_SEAT_CAPACITY,
    examStartIso: settings.examStartIso || GLOBAL_EXAM_START_ISO,
    settings,
    seatCounts,
    totalBookedSeats,
    mySeats,
    myRegistrations,
  };
}

export async function getGlobalExamRegistrationByReference(
  reference: string
): Promise<GlobalExamRegistration | null> {
  if (!reference) return null;
  const manifest = await getGlobalExamManifest();
  return manifest.registrations.find((r) => r.reference === reference) || null;
}

export async function createPendingGlobalExamRegistration(params: {
  reference: string;
  userId: string;
  studentPhone: string;
  studentName: string;
  packageId: GlobalExamPackageId;
  packageLabel: string;
  amountPesewas: number;
  network: ClientMomoNetwork;
  momoPhone: string;
  subjectIds: string[];
}): Promise<{ success: boolean; registration?: GlobalExamRegistration; error?: string }> {
  const manifest = await getGlobalExamManifest();
  const settings = normalizeGlobalExamSettings(manifest.settings);

  if (!settings.registrationOpen) {
    return {
      success: false,
      error: 'Global Exams registration is currently paused by the administrator.',
    };
  }

  const disabledSet = new Set(settings.disabledSubjectIds);
  for (const subjId of params.subjectIds) {
    if (disabledSet.has(subjId)) {
      const subjName = GLOBAL_EXAM_SUBJECTS.find((s) => s.id === subjId)?.name || subjId;
      return {
        success: false,
        error: `Registration for ${subjName} is currently closed.`,
      };
    }
  }

  const { seatCounts, seatsByPhone } = computeSubjectOccupancy(manifest.registrations);
  const cleanPhone = normalizePhone(params.studentPhone);
  const existingPhoneSeats = seatsByPhone.get(cleanPhone) || {};

  const alreadyOwnedIds = params.subjectIds.filter((id) => Boolean(existingPhoneSeats[id]));
  if (alreadyOwnedIds.length > 0) {
    const ownedNames = alreadyOwnedIds
      .map((id) => GLOBAL_EXAM_SUBJECTS.find((s) => s.id === id)?.name || id)
      .join(', ');
    return {
      success: false,
      error: `You already have a confirmed seat for: ${ownedNames}. Uncheck already-registered subjects before paying.`,
    };
  }

  const remainingSubjects = params.subjectIds.filter((id) => !existingPhoneSeats[id]);
  if (remainingSubjects.length === 0) {
    return {
      success: false,
      error: 'You already hold confirmed seats for all subjects in this selection.',
    };
  }

  for (const subjId of remainingSubjects) {
    if ((seatCounts[subjId] || 0) >= settings.seatCapacity) {
      const subjName = GLOBAL_EXAM_SUBJECTS.find((s) => s.id === subjId)?.name || subjId;
      return {
        success: false,
        error: `All ${settings.seatCapacity.toLocaleString()} seats for ${subjName} are already booked.`,
      };
    }
  }

  const now = new Date().toISOString();
  const registration: GlobalExamRegistration = {
    id: `gexam-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    reference: params.reference,
    userId: params.userId,
    studentPhone: cleanPhone,
    studentName: params.studentName,
    packageId: params.packageId,
    packageLabel: params.packageLabel,
    amountPesewas: params.amountPesewas,
    network: params.network,
    momoPhone: params.momoPhone,
    subjectIds: params.subjectIds,
    seatAssignments: {},
    status: 'pending',
    failureReason: null,
    paidAt: null,
    createdAt: now,
    updatedAt: now,
  };

  manifest.registrations = [
    registration,
    ...manifest.registrations.filter((r) => r.reference !== params.reference),
  ].slice(0, 60000);

  await saveGlobalExamManifest(manifest);
  return { success: true, registration };
}

export async function markGlobalExamPaymentSuccess(params: {
  reference: string;
  amountPesewas?: number;
  paidAt?: string;
}): Promise<{
  granted: boolean;
  alreadyProcessed: boolean;
  registration: GlobalExamRegistration | null;
}> {
  const manifest = await getGlobalExamManifest();
  const settings = normalizeGlobalExamSettings(manifest.settings);
  const idx = manifest.registrations.findIndex((r) => r.reference === params.reference);
  if (idx === -1) {
    return { granted: false, alreadyProcessed: false, registration: null };
  }

  const existing = manifest.registrations[idx];
  if (existing.status === 'paid') {
    return { granted: false, alreadyProcessed: true, registration: existing };
  }

  if (
    typeof params.amountPesewas === 'number' &&
    params.amountPesewas < existing.amountPesewas
  ) {
    return { granted: false, alreadyProcessed: false, registration: existing };
  }

  const { maxSeatNumber, seatsByPhone } = computeSubjectOccupancy(manifest.registrations);
  const cleanPhone = normalizePhone(existing.studentPhone);
  const existingPhoneSeats = seatsByPhone.get(cleanPhone) || {};
  const seatAssignments: Record<string, number> = {};

  for (const subjId of existing.subjectIds) {
    if (existingPhoneSeats[subjId]) {
      seatAssignments[subjId] = existingPhoneSeats[subjId].seatNumber;
      continue;
    }
    const nextSeat = (maxSeatNumber[subjId] || 0) + 1;
    if (nextSeat <= settings.seatCapacity) {
      seatAssignments[subjId] = nextSeat;
      maxSeatNumber[subjId] = nextSeat;
    }
  }

  const now = new Date().toISOString();
  const paidIso =
    params.paidAt && !Number.isNaN(new Date(params.paidAt).getTime())
      ? new Date(params.paidAt).toISOString()
      : now;

  const updated: GlobalExamRegistration = {
    ...existing,
    status: 'paid',
    failureReason: null,
    revokedByAdmin: false,
    paidAt: paidIso,
    updatedAt: now,
    seatAssignments,
  };

  manifest.registrations[idx] = updated;
  await saveGlobalExamManifest(manifest);

  return { granted: true, alreadyProcessed: false, registration: updated };
}

export async function markGlobalExamPaymentFailed(
  reference: string,
  reason = 'Payment was declined or cancelled.'
): Promise<GlobalExamRegistration | null> {
  const manifest = await getGlobalExamManifest();
  const idx = manifest.registrations.findIndex((r) => r.reference === reference);
  if (idx === -1) return null;

  const existing = manifest.registrations[idx];
  if (existing.status === 'paid') return existing;

  const updated: GlobalExamRegistration = {
    ...existing,
    status: 'failed',
    failureReason: reason,
    updatedAt: new Date().toISOString(),
  };
  manifest.registrations[idx] = updated;
  await saveGlobalExamManifest(manifest);
  return updated;
}

export async function markGlobalExamPaymentExpired(
  reference: string,
  reason = 'Payment confirmation timed out.'
): Promise<GlobalExamRegistration | null> {
  const manifest = await getGlobalExamManifest();
  const idx = manifest.registrations.findIndex((r) => r.reference === reference);
  if (idx === -1) return null;

  const existing = manifest.registrations[idx];
  if (existing.status === 'paid') return existing;

  const updated: GlobalExamRegistration = {
    ...existing,
    status: 'expired',
    failureReason: reason,
    updatedAt: new Date().toISOString(),
  };
  manifest.registrations[idx] = updated;
  await saveGlobalExamManifest(manifest);
  return updated;
}

// ---------------------------------------------------------------------------
// Admin Control Functions
// ---------------------------------------------------------------------------

export async function getAdminGlobalExamDashboard(): Promise<AdminGlobalExamDashboard> {
  const manifest = await getGlobalExamManifest();
  const settings = normalizeGlobalExamSettings(manifest.settings);
  const { seatCounts } = computeSubjectOccupancy(manifest.registrations);
  const disabledSet = new Set(settings.disabledSubjectIds);

  const revenueByPackage: Record<GlobalExamPackageId, { count: number; revenueGhs: number }> = {
    single: { count: 0, revenueGhs: 0 },
    core: { count: 0, revenueGhs: 0 },
    electives: { count: 0, revenueGhs: 0 },
    all: { count: 0, revenueGhs: 0 },
    custom: { count: 0, revenueGhs: 0 },
  };

  let totalPaidRegistrations = 0;
  let totalPendingRegistrations = 0;
  let totalFailedRegistrations = 0;
  let totalRevenueGhs = 0;
  const uniqueCandidatePhones = new Set<string>();

  for (const reg of manifest.registrations) {
    if (reg.status === 'paid') {
      totalPaidRegistrations += 1;
      const ghs = Number(reg.amountPesewas || 0) / 100;
      totalRevenueGhs += ghs;
      uniqueCandidatePhones.add(normalizePhone(reg.studentPhone));
      const pkgKey: GlobalExamPackageId = revenueByPackage[reg.packageId] ? reg.packageId : 'single';
      revenueByPackage[pkgKey].count += 1;
      revenueByPackage[pkgKey].revenueGhs = Number(
        (revenueByPackage[pkgKey].revenueGhs + ghs).toFixed(2)
      );
    } else if (reg.status === 'pending') {
      totalPendingRegistrations += 1;
    } else {
      totalFailedRegistrations += 1;
    }
  }

  const subjectStats: AdminSubjectStat[] = GLOBAL_EXAM_SUBJECTS.map((subj) => {
    const booked = seatCounts[subj.id] || 0;
    return {
      id: subj.id,
      name: subj.name,
      code: subj.code,
      category: subj.category,
      booked,
      capacity: settings.seatCapacity,
      remaining: Math.max(0, settings.seatCapacity - booked),
      disabled: disabledSet.has(subj.id),
    };
  });

  const totalBookedSeats = subjectStats.reduce((sum, s) => sum + s.booked, 0);
  const totalCapacity = settings.seatCapacity * GLOBAL_EXAM_SUBJECTS.length;

  return {
    settings,
    summary: {
      totalPaidRegistrations,
      totalPendingRegistrations,
      totalFailedRegistrations,
      uniqueCandidates: uniqueCandidatePhones.size,
      totalBookedSeats,
      totalCapacity,
      totalRevenueGhs: Number(totalRevenueGhs.toFixed(2)),
      revenueByPackage,
    },
    subjectStats,
    registrations: manifest.registrations,
  };
}

export async function updateGlobalExamSettings(
  patch: Partial<GlobalExamSettings>
): Promise<GlobalExamSettings> {
  const manifest = await getGlobalExamManifest();
  const current = normalizeGlobalExamSettings(manifest.settings);

  const merged = normalizeGlobalExamSettings({
    ...current,
    ...patch,
    pricesGhs: {
      ...current.pricesGhs,
      ...(patch.pricesGhs || {}),
    },
    disabledSubjectIds:
      patch.disabledSubjectIds !== undefined
        ? patch.disabledSubjectIds
        : current.disabledSubjectIds,
    prizes: patch.prizes !== undefined ? patch.prizes : current.prizes,
  });

  manifest.settings = merged;
  manifest.examStartIso = merged.examStartIso;
  manifest.settingsUpdatedAt = new Date().toISOString();

  await saveGlobalExamManifest(manifest);
  return merged;
}

export async function adminManualGrantGlobalExam(params: {
  studentPhone: string;
  studentName: string;
  packageId: GlobalExamPackageId;
  singleSubjectId?: string;
  customSubjectIds?: string[];
  amountGhs?: number;
  note?: string;
}): Promise<{ success: boolean; registration?: GlobalExamRegistration; error?: string }> {
  const manifest = await getGlobalExamManifest();
  const settings = normalizeGlobalExamSettings(manifest.settings);
  const cleanPhone = normalizePhone(params.studentPhone);
  const validSet = new Set(ALL_SUBJECT_IDS);

  let subjectIds: string[] = [];
  let packageLabel = '';
  let defaultAmountGhs = 0;
  let resolvedPackageId: GlobalExamPackageId = params.packageId || 'single';

  if (Array.isArray(params.customSubjectIds) && params.customSubjectIds.length > 0) {
    const resolvedCustom = resolveGlobalExamSubjectsSelection(params.customSubjectIds, settings);
    if (!resolvedCustom) {
      return { success: false, error: 'Please select at least one valid subject.' };
    }
    subjectIds = resolvedCustom.subjectIds;
    packageLabel = `Admin Custom (${resolvedCustom.label})`;
    defaultAmountGhs = resolvedCustom.amountGhs;
    resolvedPackageId =
      subjectIds.length === 1
        ? 'single'
        : subjectIds.length === ALL_SUBJECT_IDS.length
        ? 'all'
        : 'custom';
  } else {
    const resolved = resolveGlobalExamSelection(
      params.packageId,
      params.singleSubjectId,
      settings.pricesGhs
    );
    if (!resolved) {
      return { success: false, error: 'Invalid package or subject selection.' };
    }
    subjectIds = resolved.subjectIds;
    packageLabel = resolved.label;
    defaultAmountGhs = resolved.amountGhs;
    resolvedPackageId = resolved.packageId;
  }

  if (subjectIds.length === 0) {
    return { success: false, error: 'Please select at least one subject.' };
  }

  const { maxSeatNumber, seatsByPhone } = computeSubjectOccupancy(manifest.registrations);
  const existingPhoneSeats = seatsByPhone.get(cleanPhone) || {};
  const seatAssignments: Record<string, number> = {};

  for (const subjId of subjectIds) {
    if (existingPhoneSeats[subjId]) {
      seatAssignments[subjId] = existingPhoneSeats[subjId].seatNumber;
      continue;
    }
    const nextSeat = (maxSeatNumber[subjId] || 0) + 1;
    if (nextSeat > settings.seatCapacity) {
      const subjName = GLOBAL_EXAM_SUBJECTS.find((s) => s.id === subjId)?.name || subjId;
      return {
        success: false,
        error: `All ${settings.seatCapacity.toLocaleString()} seats for ${subjName} are already booked.`,
      };
    }
    seatAssignments[subjId] = nextSeat;
    maxSeatNumber[subjId] = nextSeat;
  }

  const parsedGhs = Number(params.amountGhs);
  const finalGhs =
    Number.isFinite(parsedGhs) && parsedGhs >= 0 ? Math.round(parsedGhs) : defaultAmountGhs;

  const now = new Date().toISOString();
  const reference = `GEXAM-ADMIN-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 6)
    .toUpperCase()}`;

  const registration: GlobalExamRegistration = {
    id: `gexam-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    reference,
    userId: `admin-grant-${cleanPhone}`,
    studentPhone: cleanPhone,
    studentName: String(params.studentName || '').trim() || 'Candidate',
    packageId: resolvedPackageId,
    packageLabel: params.note ? `${packageLabel} • ${params.note.trim()}` : `${packageLabel} (Admin)`,
    amountPesewas: Math.round(finalGhs * 100),
    network: 'mtn',
    momoPhone: cleanPhone,
    subjectIds,
    seatAssignments,
    status: 'paid',
    failureReason: null,
    grantedByAdmin: true,
    adminNote: params.note?.trim() || null,
    paidAt: now,
    createdAt: now,
    updatedAt: now,
  };

  manifest.registrations = [registration, ...manifest.registrations].slice(0, 60000);
  await saveGlobalExamManifest(manifest);

  return { success: true, registration };
}

export async function adminApprovePendingRegistration(reference: string): Promise<{
  success: boolean;
  registration?: GlobalExamRegistration | null;
  error?: string;
}> {
  if (!reference) return { success: false, error: 'Missing registration reference.' };
  const result = await markGlobalExamPaymentSuccess({ reference });
  if (!result.registration) {
    return { success: false, error: 'Registration not found.' };
  }
  return { success: true, registration: result.registration };
}

export async function adminRevokeGlobalExamRegistration(
  reference: string,
  reason = 'Revoked by administrator'
): Promise<{ success: boolean; registration?: GlobalExamRegistration; error?: string }> {
  const manifest = await getGlobalExamManifest();
  const idx = manifest.registrations.findIndex((r) => r.reference === reference);
  if (idx === -1) {
    return { success: false, error: 'Registration not found.' };
  }

  const existing = manifest.registrations[idx];
  const updated: GlobalExamRegistration = {
    ...existing,
    status: 'failed',
    seatAssignments: {},
    failureReason: reason,
    revokedByAdmin: true,
    updatedAt: new Date().toISOString(),
  };

  manifest.registrations[idx] = updated;
  await saveGlobalExamManifest(manifest);
  return { success: true, registration: updated };
}

export async function adminDeleteGlobalExamRegistration(
  reference: string
): Promise<{ success: boolean; error?: string }> {
  if (!reference) return { success: false, error: 'Missing registration reference.' };
  const manifest = await getGlobalExamManifest();
  const target = manifest.registrations.find((r) => r.reference === reference);
  if (!target) {
    return { success: false, error: 'Registration not found.' };
  }

  manifest.registrations = manifest.registrations.filter((r) => r.reference !== reference);
  manifest.deletedReferences = Array.from(
    new Set([...(manifest.deletedReferences || []), reference])
  ).slice(-5000);

  await saveGlobalExamManifest(manifest);
  return { success: true };
}

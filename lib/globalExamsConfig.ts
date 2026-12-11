// Client-safe configuration for AcademicPrep Global Exams

export const GLOBAL_EXAM_START_ISO = '2027-02-24T16:00:00.000Z';
export const GLOBAL_EXAM_SEAT_CAPACITY = 5000;

export function getGlobalExamCountdownParts(targetIso: string, nowMs: number) {
  const diff = Math.max(0, new Date(targetIso).getTime() - nowMs);
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);
  const seconds = Math.floor((diff / 1000) % 60);
  return { days, hours, minutes, seconds, started: diff === 0 };
}

const UTC_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatGlobalExamStartUtc(targetIso: string): string {
  const d = new Date(targetIso);
  if (Number.isNaN(d.getTime())) return '24 Feb 2027 • 4:00 PM GMT';
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = UTC_MONTHS[d.getUTCMonth()] || 'Feb';
  const year = d.getUTCFullYear();
  const h24 = d.getUTCHours();
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const mins = String(d.getUTCMinutes()).padStart(2, '0');
  return `${day} ${month} ${year} • ${h12}:${mins} ${ampm} GMT`;
}

export type GlobalExamSubjectCategory = 'core' | 'elective';

export interface GlobalExamSubject {
  id: string;
  name: string;
  code: string;
  category: GlobalExamSubjectCategory;
}

export const GLOBAL_EXAM_SUBJECTS: GlobalExamSubject[] = [
  // 4 Core Subjects
  { id: 'math', name: 'Mathematics', code: 'MATH', category: 'core' },
  { id: 'science', name: 'Integrated Science', code: 'SCI', category: 'core' },
  { id: 'english', name: 'English Language', code: 'ENG', category: 'core' },
  { id: 'social', name: 'Social Studies', code: 'SOC', category: 'core' },
  // 5 Elective Subjects
  { id: 'computing', name: 'Computing / ICT', code: 'ICT', category: 'elective' },
  { id: 'rme', name: 'Religious & Moral Education', code: 'RME', category: 'elective' },
  { id: 'career-tech', name: 'Career Technology', code: 'CTEC', category: 'elective' },
  { id: 'french', name: 'French Language', code: 'FRE', category: 'elective' },
  { id: 'twi', name: 'Akuapem Twi', code: 'TWI', category: 'elective' },
];

export const CORE_SUBJECT_IDS = GLOBAL_EXAM_SUBJECTS.filter((s) => s.category === 'core').map(
  (s) => s.id
);
export const ELECTIVE_SUBJECT_IDS = GLOBAL_EXAM_SUBJECTS.filter(
  (s) => s.category === 'elective'
).map((s) => s.id);
export const ALL_SUBJECT_IDS = GLOBAL_EXAM_SUBJECTS.map((s) => s.id);

export type GlobalExamPackageId = 'single' | 'core' | 'electives' | 'all';

export interface GlobalExamPackageInfo {
  id: GlobalExamPackageId;
  title: string;
  subtitle: string;
  amountGhs: number;
  amountPesewas: number;
  subjectIds: string[];
  savingsNote?: string;
}

export const GLOBAL_EXAM_PACKAGES: Record<GlobalExamPackageId, GlobalExamPackageInfo> = {
  single: {
    id: 'single',
    title: 'Single Subject',
    subtitle: 'Register any 1 JHS subject of your choice',
    amountGhs: 10,
    amountPesewas: 1000,
    subjectIds: [],
  },
  core: {
    id: 'core',
    title: 'All Core Subjects',
    subtitle: 'Mathematics, Integrated Science, English & Social Studies',
    amountGhs: 35,
    amountPesewas: 3500,
    subjectIds: CORE_SUBJECT_IDS,
    savingsNote: 'Save GH₵ 5',
  },
  electives: {
    id: 'electives',
    title: 'All Elective Subjects',
    subtitle: 'Computing, RME, Career Tech, French & Akuapem Twi',
    amountGhs: 35,
    amountPesewas: 3500,
    subjectIds: ELECTIVE_SUBJECT_IDS,
    savingsNote: 'Save GH₵ 15',
  },
  all: {
    id: 'all',
    title: 'All 9 JHS Subjects',
    subtitle: 'Complete bundle covering all 4 Core + 5 Elective exams',
    amountGhs: 60,
    amountPesewas: 6000,
    subjectIds: ALL_SUBJECT_IDS,
    savingsNote: 'Save GH₵ 30',
  },
};

export interface ResolvedGlobalExamSelection {
  packageId: GlobalExamPackageId;
  label: string;
  amountGhs: number;
  amountPesewas: number;
  subjectIds: string[];
}

export function resolveGlobalExamSelection(
  packageId: string,
  singleSubjectId?: string,
  pricesGhs?: Partial<GlobalExamPricesGhs>
): ResolvedGlobalExamSelection | null {
  const cleanPkg = String(packageId || '').trim().toLowerCase() as GlobalExamPackageId;
  if (!['single', 'core', 'electives', 'all'].includes(cleanPkg)) {
    return null;
  }

  const singlePrice = Number(pricesGhs?.single) > 0 ? Number(pricesGhs?.single) : GLOBAL_EXAM_PACKAGES.single.amountGhs;
  const corePrice = Number(pricesGhs?.core) > 0 ? Number(pricesGhs?.core) : GLOBAL_EXAM_PACKAGES.core.amountGhs;
  const electivesPrice = Number(pricesGhs?.electives) > 0 ? Number(pricesGhs?.electives) : GLOBAL_EXAM_PACKAGES.electives.amountGhs;
  const allPrice = Number(pricesGhs?.all) > 0 ? Number(pricesGhs?.all) : GLOBAL_EXAM_PACKAGES.all.amountGhs;

  if (cleanPkg === 'single') {
    const cleanSubj = String(singleSubjectId || '').trim().toLowerCase();
    const subject = GLOBAL_EXAM_SUBJECTS.find((s) => s.id === cleanSubj);
    if (!subject) return null;
    return {
      packageId: 'single',
      label: `Single Subject — ${subject.name}`,
      amountGhs: singlePrice,
      amountPesewas: Math.round(singlePrice * 100),
      subjectIds: [subject.id],
    };
  }

  const pkg = GLOBAL_EXAM_PACKAGES[cleanPkg];
  const priceMap: Record<'core' | 'electives' | 'all', number> = {
    core: corePrice,
    electives: electivesPrice,
    all: allPrice,
  };
  const resolvedGhs = priceMap[cleanPkg];
  return {
    packageId: pkg.id,
    label: pkg.title,
    amountGhs: resolvedGhs,
    amountPesewas: Math.round(resolvedGhs * 100),
    subjectIds: [...pkg.subjectIds],
  };
}

export interface GlobalExamPrizeTier {
  rank: string;
  title: string;
  detail: string;
  image: string;
  qualification: string;
}

export const GLOBAL_EXAM_PRIZES: GlobalExamPrizeTier[] = [
  {
    rank: '1st – 3rd Place',
    title: 'Brand-New Laptop, Exercise Books & Pen',
    detail: 'Awarded to 1st, 2nd, and 3rd place per subject, presented live on stage at the AcademicPrep Awards Ceremony.',
    image: '/global-exams/prize-laptop.jpg',
    qualification: 'Score ≥ 80% • Top 3 per subject',
  },
  {
    rank: '4th – 10th Place',
    title: 'GH₵ 200 Cash Each + 2 Past Question Booklets',
    detail: 'Ranks 4th to 10th each receive GH₵ 200 plus 2 official past question booklets at the live awards ceremony.',
    image: '/global-exams/prize-books.jpg',
    qualification: 'Score ≥ 80% • Ranks 4th–10th per subject',
  },
  {
    rank: '11th – 50th Place',
    title: 'GH₵ 50 Cash via Mobile Money',
    detail: 'Direct Mobile Money payout of GH₵ 50 sent to ranks 11th through 50th within 48 hours of results.',
    image: '/global-exams/prize-cash.jpg',
    qualification: 'Score ≥ 80% • Ranks 11th–50th per subject',
  },
  {
    rank: 'All Other Participants',
    title: 'Free 30-Day AcademicPrep Full Pass',
    detail: 'Every remaining participant receives a free 30-day AcademicPrep trial pass to prepare for the next edition.',
    image: '/global-exams/prize-pass.jpg',
    qualification: 'All other candidates • Instant account activation',
  },
];

export interface GlobalExamPricesGhs {
  single: number;
  core: number;
  electives: number;
  all: number;
}

export interface GlobalExamSettings {
  registrationOpen: boolean;
  examStartIso: string;
  seatCapacity: number;
  passMarkPercent: number;
  durationMinutes: number;
  announcementNote: string;
  pricesGhs: GlobalExamPricesGhs;
  disabledSubjectIds: string[];
  prizes: GlobalExamPrizeTier[];
}

export const DEFAULT_GLOBAL_EXAM_PRICES: GlobalExamPricesGhs = {
  single: 10,
  core: 35,
  electives: 35,
  all: 60,
};

export const DEFAULT_GLOBAL_EXAM_SETTINGS: GlobalExamSettings = {
  registrationOpen: true,
  examStartIso: GLOBAL_EXAM_START_ISO,
  seatCapacity: GLOBAL_EXAM_SEAT_CAPACITY,
  passMarkPercent: 80,
  durationMinutes: 90,
  announcementNote: '',
  pricesGhs: { ...DEFAULT_GLOBAL_EXAM_PRICES },
  disabledSubjectIds: [],
  prizes: GLOBAL_EXAM_PRIZES.map((p) => ({ ...p })),
};

export function normalizeGlobalExamSettings(
  raw?: Partial<GlobalExamSettings> | null
): GlobalExamSettings {
  const src = raw || {};
  const validSubjectSet = new Set(ALL_SUBJECT_IDS);

  const isoCandidate =
    typeof src.examStartIso === 'string' && !Number.isNaN(new Date(src.examStartIso).getTime())
      ? new Date(src.examStartIso).toISOString()
      : DEFAULT_GLOBAL_EXAM_SETTINGS.examStartIso;

  const rawCap = Number(src.seatCapacity);
  const seatCapacity =
    Number.isInteger(rawCap) && rawCap >= 50 && rawCap <= 100000
      ? rawCap
      : DEFAULT_GLOBAL_EXAM_SETTINGS.seatCapacity;

  const rawPass = Number(src.passMarkPercent);
  const passMarkPercent =
    Number.isFinite(rawPass) && rawPass >= 1 && rawPass <= 100
      ? Math.round(rawPass)
      : DEFAULT_GLOBAL_EXAM_SETTINGS.passMarkPercent;

  const rawDuration = Number(src.durationMinutes);
  const durationMinutes =
    Number.isInteger(rawDuration) && rawDuration >= 15 && rawDuration <= 300
      ? rawDuration
      : DEFAULT_GLOBAL_EXAM_SETTINGS.durationMinutes;

  const p = src.pricesGhs || ({} as Partial<GlobalExamPricesGhs>);
  const normPrice = (val: unknown, fallback: number) => {
    const n = Number(val);
    return Number.isFinite(n) && n >= 1 && n <= 5000 ? Math.round(n) : fallback;
  };

  const disabledSubjectIds = Array.isArray(src.disabledSubjectIds)
    ? Array.from(
        new Set(
          src.disabledSubjectIds
            .map((id) => String(id || '').trim().toLowerCase())
            .filter((id) => validSubjectSet.has(id))
        )
      )
    : [];

  const prizes =
    Array.isArray(src.prizes) && src.prizes.length > 0
      ? src.prizes.map((tier, idx) => {
          const fallback = DEFAULT_GLOBAL_EXAM_SETTINGS.prizes[idx] || DEFAULT_GLOBAL_EXAM_SETTINGS.prizes[0];
          return {
            rank: typeof tier?.rank === 'string' && tier.rank.trim() ? tier.rank.trim() : fallback.rank,
            title: typeof tier?.title === 'string' && tier.title.trim() ? tier.title.trim() : fallback.title,
            detail: typeof tier?.detail === 'string' && tier.detail.trim() ? tier.detail.trim() : fallback.detail,
            image: typeof tier?.image === 'string' && tier.image.trim() ? tier.image.trim() : fallback.image,
            qualification:
              typeof tier?.qualification === 'string' && tier.qualification.trim()
                ? tier.qualification.trim()
                : fallback.qualification,
          };
        })
      : DEFAULT_GLOBAL_EXAM_SETTINGS.prizes.map((tier) => ({ ...tier }));

  return {
    registrationOpen:
      typeof src.registrationOpen === 'boolean'
        ? src.registrationOpen
        : DEFAULT_GLOBAL_EXAM_SETTINGS.registrationOpen,
    examStartIso: isoCandidate,
    seatCapacity,
    passMarkPercent,
    durationMinutes,
    announcementNote:
      typeof src.announcementNote === 'string' ? src.announcementNote.trim() : '',
    pricesGhs: {
      single: normPrice(p.single, DEFAULT_GLOBAL_EXAM_PRICES.single),
      core: normPrice(p.core, DEFAULT_GLOBAL_EXAM_PRICES.core),
      electives: normPrice(p.electives, DEFAULT_GLOBAL_EXAM_PRICES.electives),
      all: normPrice(p.all, DEFAULT_GLOBAL_EXAM_PRICES.all),
    },
    disabledSubjectIds,
    prizes,
  };
}

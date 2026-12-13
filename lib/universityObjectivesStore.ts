import type { UniversityObjectiveQuestion } from './aiExplainerService';

export interface SavedObjectiveSet {
  id: string;
  setNumber: number;
  createdAt: string;
  completedAt: string;
  questionCount: number;
  timeLimitMins: number;
  elapsedSeconds: number;
  scoreCorrect: number;
  scoreTotal: number;
  scorePct: number;
  grade: string;
  questions: UniversityObjectiveQuestion[];
  answers: Record<number, number>;
}

export interface ActiveObjectiveSession {
  setNumber: number;
  stage: 'active' | 'graded';
  savedSetId?: string;
  questionCount: number;
  timeLimitMins: number;
  questions: UniversityObjectiveQuestion[];
  answers: Record<number, number>;
  currentIdx: number;
  secondsLeft: number;
  elapsedSeconds: number;
  reviewFilter: 'all' | 'missed';
  updatedAt: string;
}

export interface MaterialObjectivesRecord {
  materialKey: string;
  title: string;
  nextSetNumber: number;
  savedSets: SavedObjectiveSet[];
  activeSession: ActiveObjectiveSession | null;
}

const MAX_SAVED_SETS = 20;

export function makeObjectivesStorageKey(title: string, pageCount: number): string {
  const slug = String(title || 'material')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `academicprep_objs_v1_${slug || 'material'}_${Math.max(1, Number(pageCount) || 1)}`;
}

function emptyRecord(storageKey: string, title: string): MaterialObjectivesRecord {
  return {
    materialKey: storageKey,
    title: title || 'Uploaded Material',
    nextSetNumber: 1,
    savedSets: [],
    activeSession: null,
  };
}

export function loadMaterialObjectives(
  storageKey: string,
  title: string
): MaterialObjectivesRecord {
  if (typeof window === 'undefined' || !storageKey) {
    return emptyRecord(storageKey, title);
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return emptyRecord(storageKey, title);
    const parsed = JSON.parse(raw) as Partial<MaterialObjectivesRecord>;
    const savedSets = Array.isArray(parsed.savedSets)
      ? parsed.savedSets.slice(0, MAX_SAVED_SETS)
      : [];
    const maxExistingSetNum = savedSets.reduce(
      (max, s) => Math.max(max, Number(s?.setNumber) || 0),
      0
    );
    const nextSetNumber = Math.max(
      maxExistingSetNum + 1,
      Number(parsed.nextSetNumber) || 1
    );

    return {
      materialKey: storageKey,
      title: parsed.title || title,
      nextSetNumber,
      savedSets,
      activeSession:
        parsed.activeSession && Array.isArray(parsed.activeSession.questions)
          ? parsed.activeSession
          : null,
    };
  } catch {
    return emptyRecord(storageKey, title);
  }
}

export function saveMaterialObjectives(record: MaterialObjectivesRecord): void {
  if (typeof window === 'undefined' || !record?.materialKey) return;
  try {
    const capped: MaterialObjectivesRecord = {
      ...record,
      savedSets: (record.savedSets || []).slice(0, MAX_SAVED_SETS),
    };
    window.localStorage.setItem(record.materialKey, JSON.stringify(capped));
  } catch {
    // Storage unavailable or quota exceeded
  }
}

export function getExcludedQuestionStems(
  record: MaterialObjectivesRecord,
  maxStems = 80
): string[] {
  const seen = new Set<string>();
  const stems: string[] = [];

  const pushStem = (q?: string) => {
    const clean = String(q || '').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const norm = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!norm || seen.has(norm)) return;
    seen.add(norm);
    stems.push(clean);
  };

  if (record.activeSession?.questions) {
    for (const q of record.activeSession.questions) {
      pushStem(q.question);
      if (stems.length >= maxStems) return stems;
    }
  }

  for (const set of record.savedSets || []) {
    for (const q of set.questions || []) {
      pushStem(q.question);
      if (stems.length >= maxStems) return stems;
    }
  }

  return stems;
}

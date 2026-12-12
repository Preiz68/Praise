import { getAdminDb } from "@/lib/firebase/admin";
import { fetchDocsByIds } from "@/lib/firebase/firestore-helpers";
import { Errors } from "@/lib/http/errors";

export function normalizeSubjectIds(subjectIds: readonly string[]): string[] {
  return Array.from(
    new Set(subjectIds.map((id) => id.trim()).filter((id) => id.length > 0))
  ).sort();
}

export function buildSubjectCombinationKey(subjectIds: readonly string[]): string {
  return normalizeSubjectIds(subjectIds).join("__");
}

export function buildSubjectCombinationLabel(
  subjectIds: readonly string[],
  subjectTitleMap: ReadonlyMap<string, string>
): string {
  const titles = normalizeSubjectIds(subjectIds)
    .map((id) => subjectTitleMap.get(id) ?? id)
    .sort((a, b) => a.localeCompare(b));
  return titles.join(", ");
}

export interface StudentSubjectCombinationDTO {
  studentId: string;
  registeredSubjectIds: string[];
  combinationKey: string | null;
  combinationLabel: string | null;
  subjects: Array<{
    id: string;
    title: string;
    subjectCode: string | null;
  }>;
}

export async function getStudentSubjectCombination(
  studentId: string
): Promise<StudentSubjectCombinationDTO> {
  const db = getAdminDb();
  const profileSnap = await db.collection("profiles").doc(studentId).get();
  if (!profileSnap.exists) {
    throw Errors.notFound("Student profile not found.");
  }

  const data = profileSnap.data() ?? {};
  const rawIds = Array.isArray(data.registered_subject_ids)
    ? data.registered_subject_ids.filter((id): id is string => typeof id === "string")
    : [];
  const normalizedIds = normalizeSubjectIds(rawIds);

  if (normalizedIds.length === 0) {
    return {
      studentId,
      registeredSubjectIds: [],
      combinationKey: null,
      combinationLabel: null,
      subjects: [],
    };
  }

  const subjectDocs = await fetchDocsByIds(db.collection("subjects"), normalizedIds);
  const titleMap = new Map<string, string>();
  const subjects: StudentSubjectCombinationDTO["subjects"] = [];

  for (const id of normalizedIds) {
    const doc = subjectDocs.get(id);
    if (doc) {
      const title = String(doc.title ?? id);
      titleMap.set(id, title);
      subjects.push({
        id,
        title,
        subjectCode: typeof doc.subject_code === "string" ? doc.subject_code : null,
      });
    }
  }

  const validIds = subjects.map((s) => s.id);
  return {
    studentId,
    registeredSubjectIds: validIds,
    combinationKey: validIds.length > 0 ? buildSubjectCombinationKey(validIds) : null,
    combinationLabel:
      validIds.length > 0 ? buildSubjectCombinationLabel(validIds, titleMap) : null,
    subjects,
  };
}

export async function updateStudentSubjectCombination(params: {
  studentId: string;
  subjectIds: readonly string[];
  updatedBy: string;
}): Promise<StudentSubjectCombinationDTO> {
  const db = getAdminDb();
  const normalizedIds = normalizeSubjectIds(params.subjectIds);
  if (normalizedIds.length === 0) {
    throw Errors.validation("At least one subject must be selected.");
  }

  const profileRef = db.collection("profiles").doc(params.studentId);
  const profileSnap = await profileRef.get();
  if (!profileSnap.exists) {
    throw Errors.notFound("Student profile not found.");
  }

  const subjectDocs = await fetchDocsByIds(db.collection("subjects"), normalizedIds);
  const titleMap = new Map<string, string>();
  const subjects: StudentSubjectCombinationDTO["subjects"] = [];

  for (const id of normalizedIds) {
    const doc = subjectDocs.get(id);
    if (!doc || doc.is_archived === true) {
      throw Errors.validation(`Subject "${id}" does not exist or is archived.`);
    }
    if (doc.is_published !== true) {
      throw Errors.validation(`Subject "${String(doc.title ?? id)}" is not published.`);
    }
    const title = String(doc.title ?? id);
    titleMap.set(id, title);
    subjects.push({
      id,
      title,
      subjectCode: typeof doc.subject_code === "string" ? doc.subject_code : null,
    });
  }

  const combinationKey = buildSubjectCombinationKey(normalizedIds);
  const combinationLabel = buildSubjectCombinationLabel(normalizedIds, titleMap);
  const now = new Date().toISOString();

  await profileRef.update({
    registered_subject_ids: normalizedIds,
    subject_combination_key: combinationKey,
    subject_combination_label: combinationLabel,
    updated_at: now,
  });

  return {
    studentId: params.studentId,
    registeredSubjectIds: normalizedIds,
    combinationKey,
    combinationLabel,
    subjects,
  };
}

export type DepartmentCode = "SCIENCE" | "ART" | "COMMERCIAL" | string;

export interface DepartmentDTO {
  id: string;
  code: DepartmentCode;
  name: string;
  slug: string;
  description: string;
  displayOrder: number;
  subjectCount?: number;
  isActive?: boolean;
  studentsCount?: number;
}

export interface DepartmentSubjectOptionDTO {
  id: string;
  title: string;
  slug: string;
  subjectCode: string | null;
  description: string;
  displayOrder: number;
  isCommon?: boolean;
  topicsCount?: number;
  notesCount?: number;
}

export interface AcademicSubjectPolicyDTO {
  allowStudentSubjectChanges: boolean;
  minSubjects: number;
  maxSubjects: number;
}

export interface AcademicChangeRequestDTO {
  id: string;
  requestType: "DEPARTMENT_CHANGE" | "SUBJECT_CHANGE";
  requestedDepartment: { id: string; code: string; name: string } | null;
  requestedSubjectIds: string[];
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewNotes: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface StudentAcademicProfileDTO {
  studentId: string;
  department: {
    id: string;
    code: string;
    name: string;
    slug: string;
  } | null;
  subjects: Array<{
    id: string;
    title: string;
    slug: string;
    subjectCode: string | null;
    description: string;
    displayOrder: number;
  }>;
  selectedSubjectIds: string[];
  availableDepartmentSubjects: DepartmentSubjectOptionDTO[];
  onboardingCompleted: boolean;
  onboardingCompletedAt: string | null;
  policy: AcademicSubjectPolicyDTO;
  changeRequests: AcademicChangeRequestDTO[];
}

export type StudyNoteStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";

export type StudyNoteBlockType =
  | "EXPLANATION"
  | "REACTION"
  | "EQUATION"
  | "WORKED_EXAMPLE"
  | "SUBHEADING"
  | "BULLET_LIST"
  | "TABLE"
  | "IMAGE";

export interface StudyNoteBlockMetadata {
  items?: string[];
  headers?: string[];
  rows?: string[][];
  imageUrl?: string;
  altText?: string;
  caption?: string;
}

export interface StudyNoteBlockDTO {
  id?: string;
  position: number;
  type: StudyNoteBlockType;
  label?: string | null;
  content: string;
  metadata?: StudyNoteBlockMetadata;
}

export interface StudyNotePointDTO {
  id?: string;
  position: number;
  statement: string;
  blocks: StudyNoteBlockDTO[];
}

export interface StudyNoteSummaryDTO {
  id: string;
  subjectId?: string;
  topicId: string;
  title: string;
  slug: string;
  summary: string;
  status?: StudyNoteStatus;
  version?: number;
  displayOrder: number;
  pointsCount: number;
  subject?: { id: string; title: string; subjectCode: string | null } | null;
  topic?: { id: string; title: string; displayOrder: number } | null;
  publishedAt: string | null;
  createdAt?: string;
  updatedAt: string;
}

export interface StudyNoteDetailDTO {
  id: string;
  subjectId: string;
  topicId: string;
  title: string;
  slug: string;
  summary: string;
  status: StudyNoteStatus;
  version: number;
  displayOrder: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  subject: { id: string; title: string; subjectCode: string | null } | null;
  topic: { id: string; title: string; displayOrder: number } | null;
  points: StudyNotePointDTO[];
}

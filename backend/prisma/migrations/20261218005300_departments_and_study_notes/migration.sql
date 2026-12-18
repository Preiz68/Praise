-- CreateEnum
CREATE TYPE "StudentSubjectStatus" AS ENUM ('ACTIVE', 'REMOVED');

-- CreateEnum
CREATE TYPE "StudyNoteStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "StudyNoteBlockType" AS ENUM ('EXPLANATION', 'REACTION', 'EQUATION', 'WORKED_EXAMPLE', 'SUBHEADING', 'BULLET_LIST', 'TABLE', 'IMAGE');

-- CreateEnum
CREATE TYPE "AcademicChangeRequestType" AS ENUM ('DEPARTMENT_CHANGE', 'SUBJECT_CHANGE');

-- CreateEnum
CREATE TYPE "AcademicChangeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "user_profiles" ADD COLUMN     "departmentId" TEXT,
ADD COLUMN     "onboardingCompletedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "departments" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "displayOrder" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "department_subjects" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "isCommon" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "department_subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_subjects" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "status" "StudentSubjectStatus" NOT NULL DEFAULT 'ACTIVE',
    "selectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "student_subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "academic_change_requests" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "requestType" "AcademicChangeRequestType" NOT NULL,
    "requestedDepartmentId" TEXT,
    "requestedSubjectIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reason" TEXT NOT NULL DEFAULT '',
    "status" "AcademicChangeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "academic_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "study_notes" (
    "id" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "status" "StudyNoteStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "displayOrder" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "study_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "study_note_points" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "statement" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "study_note_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "study_note_blocks" (
    "id" TEXT NOT NULL,
    "pointId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "type" "StudyNoteBlockType" NOT NULL,
    "label" TEXT,
    "content" TEXT NOT NULL DEFAULT '',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "study_note_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "departments_code_key" ON "departments"("code");

-- CreateIndex
CREATE UNIQUE INDEX "departments_slug_key" ON "departments"("slug");

-- CreateIndex
CREATE INDEX "departments_isActive_displayOrder_idx" ON "departments"("isActive", "displayOrder");

-- CreateIndex
CREATE INDEX "department_subjects_subjectId_idx" ON "department_subjects"("subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "department_subjects_departmentId_subjectId_key" ON "department_subjects"("departmentId", "subjectId");

-- CreateIndex
CREATE INDEX "student_subjects_studentId_status_idx" ON "student_subjects"("studentId", "status");

-- CreateIndex
CREATE INDEX "student_subjects_subjectId_status_idx" ON "student_subjects"("subjectId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "student_subjects_studentId_subjectId_key" ON "student_subjects"("studentId", "subjectId");

-- CreateIndex
CREATE INDEX "academic_change_requests_studentId_status_idx" ON "academic_change_requests"("studentId", "status");

-- CreateIndex
CREATE INDEX "academic_change_requests_status_createdAt_idx" ON "academic_change_requests"("status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "study_notes_subjectId_status_displayOrder_idx" ON "study_notes"("subjectId", "status", "displayOrder");

-- CreateIndex
CREATE INDEX "study_notes_topicId_status_displayOrder_idx" ON "study_notes"("topicId", "status", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "study_notes_topicId_slug_key" ON "study_notes"("topicId", "slug");

-- CreateIndex
CREATE INDEX "study_note_points_noteId_position_idx" ON "study_note_points"("noteId", "position");

-- CreateIndex
CREATE INDEX "study_note_blocks_pointId_position_idx" ON "study_note_blocks"("pointId", "position");

-- CreateIndex
CREATE INDEX "user_profiles_departmentId_idx" ON "user_profiles"("departmentId");

-- AddForeignKey
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_subjects" ADD CONSTRAINT "department_subjects_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "department_subjects" ADD CONSTRAINT "department_subjects_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_subjects" ADD CONSTRAINT "student_subjects_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_subjects" ADD CONSTRAINT "student_subjects_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_change_requests" ADD CONSTRAINT "academic_change_requests_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_change_requests" ADD CONSTRAINT "academic_change_requests_requestedDepartmentId_fkey" FOREIGN KEY ("requestedDepartmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "academic_change_requests" ADD CONSTRAINT "academic_change_requests_reviewedBy_fkey" FOREIGN KEY ("reviewedBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_notes" ADD CONSTRAINT "study_notes_subjectId_fkey" FOREIGN KEY ("subjectId") REFERENCES "subjects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_notes" ADD CONSTRAINT "study_notes_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "topics"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_notes" ADD CONSTRAINT "study_notes_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_note_points" ADD CONSTRAINT "study_note_points_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "study_notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_note_blocks" ADD CONSTRAINT "study_note_blocks_pointId_fkey" FOREIGN KEY ("pointId") REFERENCES "study_note_points"("id") ON DELETE CASCADE ON UPDATE CASCADE;

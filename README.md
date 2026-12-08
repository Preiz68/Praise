# Praevail — Student Accountability & Competitive Learning Platform

A production-oriented educational accountability platform built with Next.js App Router, TypeScript, Tailwind CSS 4, **Firebase (Firebase Authentication, Cloud Firestore, and Firestore Security Rules — 100% Spark Free-Tier compatible, no Firebase Storage required)**, Motion, KaTeX, Vitest, and Playwright.

## Core Non-Negotiable Assessment Rules

1. **90% Latest-Attempt Mastery Requirement:** Qualification is determined exclusively by the student's **latest completed attempt** (`score_percentage >= 90`). Best scores, historical averages, and incomplete/in-progress attempts never determine qualification.
2. **Zero Answer-Key Exposure:** Students only receive `is_correct` (`true`/`false`), updated live score, question progress, and counts. Direct client Firestore reads on `questions`, `question_options`, `accepted_answers`, `practice_questions`, `practice_question_options`, `practice_accepted_answers`, and `question_image_blobs` are blocked in `firestore.rules`, and all server endpoints strip answer keys and `explanation_private` via `sanitizedQuestionOutputSchema`.
3. **Permanent Topic Unlocking:** Once a student scores ≥ 90% on a completed topic assessment, the next ordered topic is permanently unlocked in `permanent_topic_unlocks/{studentId}__{topicId}` inside a Firestore transaction. Subsequent lower retake scores never revoke previously unlocked topics.
4. **Isolated Practice Module:** Practice sets, questions, attempts, responses, and analytics run in completely separate Firestore collections (`practice_*`) and never affect structured mastery or unlocks.
5. **Question Images (No Firebase Storage Needed):** Question images (PNG, JPEG, WebP up to 700 KB, or external HTTPS URLs) are stored directly in Firestore `question_image_blobs` and served via `/api/images/[id]` with immutable HTTP caching.

## Firebase Setup & Deployment

1. Copy `.env.example` to `.env.local` and supply your Firebase Client Web App & Service Account Admin credentials:
   ```bash
   cp .env.example .env.local
   ```
2. Deploy Firestore Security Rules and Composite Indexes (no Storage or Blaze plan needed):
   ```bash
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules,firestore:indexes --project YOUR_PROJECT_ID
   ```
3. Bootstrap the initial Administrator account & default settings:
   ```bash
   node --env-file=.env.local scripts/bootstrap-admin.mjs
   ```
4. Install dependencies & run checks:
   ```bash
   npm install
   npm run typecheck
   npm run lint
   npm test
   npm run build
   ```

import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin, logAdminAudit } from "@/modules/auth/server";
import { getAdminDb } from "@/lib/firebase/admin";

// Keep raw image <= 700 KB so Base64 payload fits safely inside Firestore's 1 MiB document limit
const MAX_BYTES = 700 * 1024;

function detectImageMime(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (auth.errorResponse) return auth.errorResponse;

  const contentType = request.headers.get("content-type") ?? "";
  const db = getAdminDb();

  // Optional external HTTPS image URL mode (no binary storage needed)
  if (contentType.includes("application/json")) {
    let body: { imageUrl?: string; altText?: string; questionId?: string; practiceQuestionId?: string };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }
    const imageUrl = String(body.imageUrl ?? "").trim();
    if (!imageUrl.startsWith("https://")) {
      return NextResponse.json({ error: "External image URL must start with https://" }, { status: 400 });
    }

    const ref = db.collection("question_images").doc();
    const imageRecord = {
      question_id: body.questionId ?? null,
      practice_question_id: body.practiceQuestionId ?? null,
      storage_path: null,
      public_url: imageUrl,
      alt_text: String(body.altText ?? "").slice(0, 300),
      width: null,
      height: null,
      mime_type: "image/external",
      file_size_bytes: 0,
      uploaded_by: auth.ctx.userId,
      created_at: new Date().toISOString(),
    };
    await ref.set(imageRecord);

    await logAdminAudit({
      adminId: auth.ctx.userId,
      action: "question_image.link",
      targetType: "question_image",
      targetId: ref.id,
      details: { imageUrl },
    });

    return NextResponse.json({ image: { id: ref.id, ...imageRecord } }, { status: 201 });
  }

  const formData = await request.formData();
  const file = formData.get("file");
  const altText = String(formData.get("altText") ?? "").slice(0, 300);
  const questionId = formData.get("questionId") ? String(formData.get("questionId")) : null;
  const practiceQuestionId = formData.get("practiceQuestionId")
    ? String(formData.get("practiceQuestionId"))
    : null;

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Image file is required" }, { status: 400 });
  }

  if (file.size <= 0 || file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: "Image must be between 1 byte and 700 KB" },
      { status: 400 }
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detectedMime = detectImageMime(bytes);
  if (!detectedMime) {
    return NextResponse.json(
      { error: "Unsupported image format. Allowed: PNG, JPEG, WebP." },
      { status: 400 }
    );
  }

  const ref = db.collection("question_images").doc();
  const blobRef = db.collection("question_image_blobs").doc(ref.id);
  const publicUrl = `/api/images/${ref.id}`;
  const now = new Date().toISOString();

  const imageRecord = {
    question_id: questionId,
    practice_question_id: practiceQuestionId,
    storage_path: `firestore://question_image_blobs/${ref.id}`,
    public_url: publicUrl,
    alt_text: altText,
    width: null,
    height: null,
    mime_type: detectedMime,
    file_size_bytes: file.size,
    uploaded_by: auth.ctx.userId,
    created_at: now,
  };

  const batch = db.batch();
  batch.set(ref, imageRecord);
  batch.set(blobRef, {
    mime_type: detectedMime,
    data_base64: Buffer.from(bytes).toString("base64"),
    created_at: now,
  });
  await batch.commit();

  await logAdminAudit({
    adminId: auth.ctx.userId,
    action: "question_image.upload",
    targetType: "question_image",
    targetId: ref.id,
    details: { mimeType: detectedMime, sizeBytes: file.size },
  });

  return NextResponse.json({ image: { id: ref.id, ...imageRecord } }, { status: 201 });
}

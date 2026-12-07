import { NextResponse, type NextRequest } from "next/server";
import { getAdminDb } from "@/lib/firebase/admin";
import { isValidFirestoreDocId } from "@/lib/firebase/firestore-helpers";
import { requireActiveUser } from "@/modules/auth/server";

const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireActiveUser();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await params;
  if (!isValidFirestoreDocId(id)) {
    return NextResponse.json({ error: "Invalid image ID" }, { status: 400 });
  }

  const snap = await getAdminDb().collection("question_image_blobs").doc(id).get();
  if (!snap.exists) {
    return NextResponse.json({ error: "Image not found" }, { status: 404 });
  }

  const data = snap.data();
  const base64 = data?.data_base64 as string | undefined;
  const rawMime = (data?.mime_type as string | undefined) ?? "image/png";
  const mimeType = ALLOWED_IMAGE_MIMES.has(rawMime) ? rawMime : "application/octet-stream";

  if (!base64) {
    return NextResponse.json({ error: "Image data unavailable" }, { status: 404 });
  }

  const buffer = Buffer.from(base64, "base64");
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Content-Length": String(buffer.length),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=86400, immutable",
    },
  });
}

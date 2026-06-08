import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { extractText } from "unpdf";

export async function POST(req: Request) {
  const { errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File;

    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    const buffer = await file.arrayBuffer();
    const { text } = await extractText(new Uint8Array(buffer), { mergePages: true });

    if (!text || text.trim().length === 0) {
      return NextResponse.json({ error: "Could not extract text from PDF. Make sure it contains selectable text." }, { status: 400 });
    }

    return NextResponse.json({ text });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to extract PDF text" }, { status: 500 });
  }
}
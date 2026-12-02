import { detectSpokenLanguage } from "@/lib/ai/spokenLanguage";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";

// A minute of speech, the longest question Voice Mode records, transcribes to
// far less. The cap bounds what one request sends to the language model.
const MAX_TEXT_LENGTH = 4096;

const textResponse = (text: string, status: number) =>
  new Response(text, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

/**
 * Determines the language of a question spoken in Voice Mode from its
 * transcript, sent as `{ text }`, for when the speech-to-text service reported
 * none. Answers with `{ language }`, an ISO 639-1 code, English when it cannot
 * be determined.
 */
export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return textResponse("Sign in to use Voice Mode.", 401);
  }

  const body = (await request.json().catch(() => null)) as {
    text?: unknown;
  } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (text === "" || text.length > MAX_TEXT_LENGTH) {
    return textResponse("Invalid language request.", 400);
  }

  const language = await detectSpokenLanguage(text, session.user.id);

  return Response.json(
    { language },
    { headers: { "Cache-Control": "no-store" } },
  );
}

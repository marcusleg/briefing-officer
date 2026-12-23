import { detectSpokenLanguage } from "@/lib/ai/spokenLanguage";
import { getRouteReader } from "@/lib/routeReader";
import { textResponse } from "@/lib/textResponse";

// A minute of speech, the longest question Voice Mode records, transcribes to
// far less. The cap bounds what one request sends to the language model.
const MAX_TEXT_LENGTH = 4096;

/**
 * Determines the language of a question spoken in Voice Mode from its
 * transcript, sent as `{ text }`, for when the speech-to-text service reported
 * none. Answers with `{ language }`, an ISO 639-1 code, English when it cannot
 * be determined.
 */
export async function POST(request: Request) {
  const { userId, refusal } = await getRouteReader(
    "Sign in to use Voice Mode.",
  );
  if (refusal) {
    return refusal;
  }

  const body = (await request.json().catch(() => null)) as {
    text?: unknown;
  } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (text === "" || text.length > MAX_TEXT_LENGTH) {
    return textResponse("Invalid language request.", 400);
  }

  const language = await detectSpokenLanguage(text, userId);

  return Response.json(
    { language },
    { headers: { "Cache-Control": "no-store" } },
  );
}

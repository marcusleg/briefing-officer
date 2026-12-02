import {
  getTranscriptionModel,
  reportingLanguage,
} from "@/lib/ai/transcription";
import { auth } from "@/lib/auth";
import { normalizeLanguage } from "@/lib/language";
import logger from "@/lib/logger";
import { MAX_RECORDING_SECONDS } from "@/lib/voice-listener";
import { wavDurationSeconds } from "@/lib/wav";
import { APICallError, RetryError, transcribe } from "ai";
import { headers } from "next/headers";

// Voice Mode sends 16 kHz mono 16-bit PCM, under 2 MB for a full minute. The
// cap leaves room for other sample formats and stops a large body before it
// is read; the duration check decides what is accepted.
const MAX_BODY_BYTES = 4 * 1024 * 1024;

/** The speech-to-text service's HTTP status, when it answered with an error. */
const serviceStatus = (error: unknown) => {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  return APICallError.isInstance(cause) ? cause.statusCode : undefined;
};

const textResponse = (text: string, status: number) =>
  new Response(text, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

/**
 * Transcribes one spoken question, sent as a WAV recording, and answers with
 * `{ text, language }`: the transcript and the ISO 639-1 code of the language
 * it is in, which the answer is read aloud in. The language is null when the
 * service reported none it recognizes; /api/spoken-language then determines
 * it, while the answer is already being written. The audio is passed to the
 * speech-to-text service and nowhere else: it is neither stored nor logged.
 */
export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return textResponse("Sign in to use Voice Mode.", 401);
  }

  const model = getTranscriptionModel();
  if (!model) {
    return textResponse("Speech-to-text is not configured.", 404);
  }

  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) {
    return textResponse("Recording too large.", 413);
  }
  const audio = new Uint8Array(await request.arrayBuffer());
  if (audio.byteLength > MAX_BODY_BYTES) {
    return textResponse("Recording too large.", 413);
  }

  const duration = wavDurationSeconds(audio);
  if (duration === undefined) {
    return textResponse("Send the recording as WAV.", 400);
  }
  if (duration > MAX_RECORDING_SECONDS) {
    return textResponse(
      `Recordings are limited to ${MAX_RECORDING_SECONDS} seconds.`,
      413,
    );
  }

  const service = reportingLanguage(model);
  let text: string;
  try {
    ({ text } = await transcribe({
      model: service.model,
      audio,
      // No language is sent, so the service detects it: a language code forces
      // that language, and a wrong one comes back as empty text. Some services
      // reject `auto` as well. verbose_json is the format that reports the
      // detected language. No timestamps are asked for: they go unused, and
      // some services return segments the SDK cannot parse.
      providerOptions: {
        openai: { responseFormat: "verbose_json", timestampGranularities: [] },
      },
      maxRetries: 1,
      abortSignal: request.signal,
    }));
  } catch (error) {
    // Only the status is logged: the SDK's errors carry the request they
    // failed on, and that holds the recording.
    if (!request.signal.aborted) {
      logger.error(
        { statusCode: serviceStatus(error) },
        "Transcription failed.",
      );
    }
    return textResponse("The speech-to-text service failed.", 502);
  }

  return Response.json(
    {
      text: text.trim(),
      language: normalizeLanguage(service.reportedLanguage()),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

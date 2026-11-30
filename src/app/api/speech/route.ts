import { getSpeechModelFor } from "@/lib/ai/speechRegistry";
import { auth } from "@/lib/auth";
import { DEFAULT_LANGUAGE, normalizeLanguage } from "@/lib/language";
import logger from "@/lib/logger";
import prisma from "@/lib/prismaClient";
import { generateSpeech } from "ai";
import { headers } from "next/headers";

// Chat sentences are far shorter. The cap bounds what one request can make the
// speech service do. It matches the input limit of OpenAI's TTS API.
const MAX_TEXT_LENGTH = 4096;

// Article ids are 32-bit integers in the database.
const MAX_ARTICLE_ID = 2147483647;

const textResponse = (text: string, status: number) =>
  new Response(text, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

const isArticleId = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isSafeInteger(value) &&
  value > 0 &&
  value <= MAX_ARTICLE_ID;

type SpeechBody =
  | { articleId: number; text: string }
  | { articleId: undefined; language: string; text: string };

/**
 * An absent `articleId` means text that belongs to no article, such as a chat
 * answer, read in `language` or, without one, in English. One that is present
 * must be valid, and any `language` beside it is ignored: text about an
 * article is read in the article's language.
 */
const parseBody = async (request: Request): Promise<SpeechBody | null> => {
  const body = (await request.json().catch(() => null)) as {
    articleId?: unknown;
    language?: unknown;
    text?: unknown;
  } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";

  if (text === "" || text.length > MAX_TEXT_LENGTH) {
    return null;
  }

  const articleId = body?.articleId;
  if (articleId !== undefined) {
    return isArticleId(articleId) ? { articleId, text } : null;
  }

  if (body?.language === undefined) {
    return { articleId: undefined, language: DEFAULT_LANGUAGE, text };
  }
  const language =
    typeof body.language === "string" ? normalizeLanguage(body.language) : null;
  return language ? { articleId: undefined, language, text } : null;
};

/**
 * Synthesizes one sentence as mp3: of text about an article, read in its
 * language, or of text that belongs to no article, such as a chat answer, read
 * in the language the request names.
 */
export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return textResponse("Sign in to listen.", 401);
  }

  const body = await parseBody(request);
  if (!body) {
    return textResponse("Invalid speech request.", 400);
  }

  // Text about an article is read in the stored article's language, never in
  // one the client names. Whichever language applies, a voice reads it only
  // when it was configured for it.
  let language: string | null;
  if (body.articleId === undefined) {
    language = body.language;
  } else {
    const article = await prisma.article.findUnique({
      where: { id: body.articleId, userId: session.user.id },
      select: { language: true },
    });
    if (!article) {
      return textResponse("Article not found.", 404);
    }
    language = article.language;
  }

  const speech = getSpeechModelFor(language);
  if (!speech) {
    return textResponse(
      "No speech voice is configured for this language.",
      422,
    );
  }

  try {
    const { audio } = await generateSpeech({
      model: speech.model,
      voice: speech.voice,
      text: body.text,
      outputFormat: "mp3",
      maxRetries: 1,
      abortSignal: request.signal,
    });

    // Copied into a fresh Uint8Array so its buffer is a plain ArrayBuffer,
    // which is what BodyInit accepts.
    return new Response(new Uint8Array(audio.uint8Array), {
      headers: {
        "Content-Type": audio.mediaType,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (!request.signal.aborted) {
      logger.error(
        { err: error, articleId: body.articleId },
        "Speech synthesis failed.",
      );
    }
    return textResponse("The speech service failed.", 502);
  }
}

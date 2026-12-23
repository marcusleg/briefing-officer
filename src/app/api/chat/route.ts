import { getOpenedArticleForUser } from "@/lib/ai/chat/articleTools";
import { historyForModel } from "@/lib/ai/chat/conversation";
import { createChatTools, type ChatUIMessage } from "@/lib/ai/chat/tools";
import { buildChatSystemPrompt } from "@/lib/ai/prompts";
import {
  capReasoningEffort,
  reasoningEffort,
  VOICE_REASONING_EFFORT,
} from "@/lib/ai/reasoningEffort";
import { NoLanguageModelError, streamToReader } from "@/lib/ai/writer";
import { isArticleId } from "@/lib/articleId";
import { auth } from "@/lib/auth";
import { listFeedsByCategory } from "@/lib/repository/feedRepository";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  safeValidateUIMessages,
  stepCountIs,
  toUIMessageStream,
} from "ai";
import { headers } from "next/headers";

const MAX_STEPS = 10;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

type ChatRequestBody = {
  messages?: unknown;
  articleId?: unknown;
  voice?: unknown;
};

const parseBody = (text: string): ChatRequestBody | null => {
  try {
    return JSON.parse(text) as ChatRequestBody | null;
  } catch {
    return null;
  }
};

const isTextOnlyOrAssistant = (message: ChatUIMessage) =>
  message.role !== "user" ||
  message.parts.every((part) => part.type === "text");

const textResponse = (text: string, status: number) =>
  new Response(text, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return textResponse("Sign in to chat.", 401);
  }
  const userId = session.user.id;

  // The cap bounds what is parsed and sent to the model. A chunked body has no
  // Content-Length, so it is buffered before the size check; acceptable, as
  // only signed-in readers get this far.
  if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) {
    return textResponse("Chat request too large.", 413);
  }
  const text = await request.text().catch(() => "");
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) {
    return textResponse("Chat request too large.", 413);
  }

  const body = parseBody(text);
  const tools = createChatTools(userId);
  const validation = await safeValidateUIMessages<ChatUIMessage>({
    messages: body?.messages,
    tools,
  });
  // The UI only sends text. A file part would be passed to the provider, and
  // a URL in it downloaded by the server.
  if (!validation.success || !validation.data.every(isTextOnlyOrAssistant)) {
    return textResponse("Invalid chat request.", 400);
  }

  // A question asked aloud in Voice Mode gets an answer written to be heard.
  const voice = body?.voice ?? false;
  if (typeof voice !== "boolean") {
    return textResponse("Invalid chat request.", 400);
  }

  // A chat opened on an article carries its id on every request, so the text
  // summary and every answer after it are grounded in it.
  let article;
  if (body?.articleId !== undefined) {
    if (!isArticleId(body.articleId)) {
      return textResponse("Invalid chat request.", 400);
    }
    article = await getOpenedArticleForUser(userId, body.articleId);
    if (!article) {
      return textResponse("Article not found.", 404);
    }
  }

  let result;
  try {
    result = await streamToReader(
      { userId, purpose: "chat", context: { articleId: article?.id } },
      {
        instructions: buildChatSystemPrompt({
          today: new Date(),
          article,
          feeds: await listFeedsByCategory(userId),
          voice,
        }),
        messages: await convertToModelMessages(
          historyForModel(validation.data),
          { tools },
        ),
        tools,
        reasoning: voice
          ? capReasoningEffort(reasoningEffort, VOICE_REASONING_EFFORT)
          : undefined,
        stopWhen: stepCountIs(MAX_STEPS),
        abortSignal: request.signal,
        // The last allowed step cannot call tools, so the loop ends on text.
        prepareStep: ({ stepNumber }) =>
          stepNumber === MAX_STEPS - 1 ? { toolChoice: "none" } : {},
      },
    );
  } catch (error) {
    if (error instanceof NoLanguageModelError) {
      return textResponse("No AI provider is configured.", 503);
    }
    throw error;
  }

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      onError: () => "The answer could not be generated. Please try again.",
    }),
  });
}

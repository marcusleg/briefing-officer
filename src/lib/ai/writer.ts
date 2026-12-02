/**
 * Everything the AI writes for a reader goes through here. Each call chooses
 * the configured model, records the tokens it used against the reader and logs
 * the generation, so callers do none of that. Importing this module needs no
 * configured provider; calling it without one throws `NoLanguageModelError`.
 */

import type { ReasoningEffort } from "@/lib/ai/reasoningEffort";
import {
  getFirstConfiguredLanguageModel,
  NoLanguageModelError,
} from "@/lib/ai/registry";
import { trackTokenUsage } from "@/lib/ai/services/tokenUsageService";
import logger from "@/lib/logger";
import type { LanguageModelV4 } from "@ai-sdk/provider";
import {
  generateText,
  Output,
  streamText,
  type FlexibleSchema,
  type Instructions,
  type LanguageModelUsage,
  type ToolSet,
} from "ai";

export { NoLanguageModelError };

interface Generation {
  /** The reader the tokens are recorded for. */
  userId: string;
  /** What is being written, for the log, such as "chat" or "lead". */
  purpose: string;
  /** Further fields for the log, such as the article written about. */
  context?: Record<string, unknown>;
}

let substitute: LanguageModelV4 | undefined;

/**
 * Makes every call write with `model` instead of the configured one, until it
 * is called again with `undefined`. Tests pass a mock language model here.
 */
export const substituteLanguageModel = (model: LanguageModelV4 | undefined) => {
  substitute = model;
};

const chooseModel = async ({ userId, purpose, context }: Generation) => {
  if (substitute) {
    return substitute;
  }
  try {
    return await getFirstConfiguredLanguageModel();
  } catch (error) {
    if (error instanceof NoLanguageModelError) {
      logger.error(
        { ...context, purpose, userId },
        "AI generation unavailable: no AI provider is configured.",
      );
    }
    throw error;
  }
};

const logFields = (
  { userId, purpose, context }: Generation,
  model: LanguageModelV4,
) => ({ ...context, purpose, userId, model: model.modelId });

/**
 * A failed write is logged rather than thrown: the reader still gets what was
 * written for them.
 */
const recordUsage = async (
  generation: Generation,
  model: LanguageModelV4,
  usage: LanguageModelUsage,
) => {
  try {
    await trackTokenUsage(
      generation.userId,
      model.modelId,
      usage.inputTokens ?? 0,
      usage.outputTokens ?? 0,
    );
  } catch (error) {
    logger.error(
      { err: error, ...logFields(generation, model) },
      "AI token usage not recorded.",
    );
  }
};

/** Writes an object matching `schema` and returns it once it is complete. */
export const writeObject = async <OBJECT>({
  schema,
  instructions,
  prompt,
  reasoning,
  ...generation
}: Generation & {
  schema: FlexibleSchema<OBJECT>;
  instructions?: Instructions;
  prompt: string;
  /** Overrides the configured reasoning effort for this call. */
  reasoning?: ReasoningEffort;
}): Promise<OBJECT> => {
  const model = await chooseModel(generation);
  const fields = logFields(generation, model);

  try {
    const { output, usage } = await generateText({
      model,
      output: Output.object({ schema }),
      instructions,
      prompt,
      reasoning,
    });
    await recordUsage(generation, model, usage);
    logger.info({ ...fields, tokenUsage: usage }, "AI generation finished.");
    return output;
  } catch (error) {
    logger.error({ err: error, ...fields }, "AI generation failed.");
    throw error;
  }
};

type StreamOptions<TOOLS extends ToolSet> = Omit<
  Parameters<typeof streamText<TOOLS>>[0],
  | "model"
  | "onStepEnd"
  | "onStepFinish"
  | "onEnd"
  | "onFinish"
  | "onAbort"
  | "onError"
>;

/**
 * Streams text, and with `tools` the calls the model makes, as it is written.
 * A failure during the stream is logged and surfaces in the stream itself, as
 * `streamText` reports it.
 */
export const streamToReader = async <TOOLS extends ToolSet>(
  generation: Generation,
  options: StreamOptions<TOOLS>,
) => {
  const model = await chooseModel(generation);
  const fields = logFields(generation, model);

  return streamText<TOOLS>({
    ...options,
    model,
    // Recorded per step: a failure or Stop later on keeps what was used.
    onStepEnd: ({ usage }) => recordUsage(generation, model, usage),
    onEnd: ({ totalUsage }) => {
      logger.info(
        { ...fields, tokenUsage: totalUsage },
        "AI generation finished.",
      );
    },
    onAbort: ({ steps }) => {
      logger.info({ ...fields, steps: steps.length }, "AI generation stopped.");
    },
    onError: ({ error }) => {
      logger.error({ err: error, ...fields }, "AI generation failed.");
    },
  } as Parameters<typeof streamText<TOOLS>>[0]);
};

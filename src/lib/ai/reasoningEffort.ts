import logger from "@/lib/logger";
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
} from "@ai-sdk/provider";
import { wrapLanguageModel } from "ai";

export type ReasoningEffort = NonNullable<
  LanguageModelV4CallOptions["reasoning"]
>;

// A record rather than an array so the type checker fails here if the SDK ever
// adds or removes a level: every key of the union must be present, and nothing
// else may be.
const reasoningEfforts: Record<ReasoningEffort, true> = {
  "provider-default": true,
  none: true,
  minimal: true,
  low: true,
  medium: true,
  high: true,
  xhigh: true,
  max: true,
};

const isReasoningEffort = (value: string): value is ReasoningEffort =>
  Object.hasOwn(reasoningEfforts, value);

/**
 * An unknown level falls back to the provider default instead of stopping the
 * server, as an unknown LOG_LEVEL does — but with a warning, so a typo does
 * not silently leave the effort where it was.
 */
export const parseReasoningEffort = (
  value: string | undefined,
): ReasoningEffort => {
  const normalized = value?.trim().toLowerCase();

  if (!normalized) {
    return "provider-default";
  }

  if (isReasoningEffort(normalized)) {
    return normalized;
  }

  logger.warn(
    { value, accepted: Object.keys(reasoningEfforts) },
    "Unknown AI_REASONING_EFFORT; leaving the reasoning effort to the provider.",
  );
  return "provider-default";
};

export const reasoningEffort = parseReasoningEffort(
  process.env.AI_REASONING_EFFORT,
);

// How much each level reasons, in order. A record, like the one above, so the
// type checker fails here if the SDK adds or removes a level.
const EFFORT_RANK: Record<
  Exclude<ReasoningEffort, "provider-default">,
  number
> = { none: 0, minimal: 1, low: 2, medium: 3, high: 4, xhigh: 5, max: 6 };

/**
 * The most a question asked aloud in Voice Mode reasons, in the answer and in
 * determining its language: the reader waits in silence meanwhile.
 */
export const VOICE_REASONING_EFFORT = "low";

/**
 * `effort`, lowered to `cap` when it is higher. "provider-default" stays as it
 * is: the model may not reason at all, and asking it to would fail the call
 * or, on Anthropic, turn thinking on and slow it down.
 */
export const capReasoningEffort = (
  effort: ReasoningEffort,
  cap: Exclude<ReasoningEffort, "provider-default">,
): ReasoningEffort =>
  effort !== "provider-default" && EFFORT_RANK[effort] > EFFORT_RANK[cap]
    ? cap
    : effort;

/**
 * Sends `reasoning` with every call made through the model, unless the call
 * sets its own. Hand-written rather than the SDK's defaultSettingsMiddleware,
 * whose `settings` type has no `reasoning` field.
 *
 * Any level other than "provider-default" also sets the `forceReasoning`
 * provider option: OpenAI and Azure OpenAI drop the effort for model IDs the
 * SDK does not recognize as reasoning models, such as proxy aliases and custom
 * Azure deployment names. Azure falls back to the `openai` options key when it
 * has no `azure` one, and Anthropic ignores the key. A call's own `openai`
 * options win over it.
 *
 * "provider-default" leaves the request untouched: the providers treat it as
 * unset, so it is the one they would get unwrapped.
 */
export const withReasoningEffort = (
  model: LanguageModelV4,
  reasoning: ReasoningEffort,
): LanguageModelV4 =>
  wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v4",
      transformParams: async ({ params }) => {
        const effective = params.reasoning ?? reasoning;

        if (effective === "provider-default") {
          return { ...params, reasoning: effective };
        }

        return {
          ...params,
          reasoning: effective,
          providerOptions: {
            ...params.providerOptions,
            openai: { forceReasoning: true, ...params.providerOptions?.openai },
          },
        };
      },
    },
  });

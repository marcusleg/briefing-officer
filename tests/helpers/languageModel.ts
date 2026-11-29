import type {
  LanguageModelV4CallOptions,
  LanguageModelV4GenerateResult,
} from "@ai-sdk/provider";
import { MockLanguageModelV4 } from "ai/test";

export const usage = {
  inputTokens: {
    total: 10,
    noCache: 10,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

/** A generation that answers with `text`. */
export const answer = (text: string): LanguageModelV4GenerateResult => ({
  content: [{ type: "text", text }],
  finishReason: { unified: "stop", raw: undefined },
  usage,
  warnings: [],
});

/**
 * A model that answers each call with the next of `objects`, as structured
 * output does, and records what it was asked.
 */
export const answering = (...objects: unknown[]) =>
  new MockLanguageModelV4({
    modelId: "mock-model",
    doGenerate: objects.map((object) =>
      answer(typeof object === "string" ? object : JSON.stringify(object)),
    ),
  });

/** The text of the instructions (system messages) a call carried. */
export const instructionsOf = (call: LanguageModelV4CallOptions) =>
  call.prompt
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n");

/** The text of the prompt (user messages) a call carried. */
export const promptOf = (call: LanguageModelV4CallOptions) =>
  call.prompt
    .flatMap((message) =>
      message.role === "user"
        ? message.content.flatMap((part) =>
            part.type === "text" ? [part.text] : [],
          )
        : [],
    )
    .join("\n");

/** The fields of the JSON schema a call asked the model to answer in. */
export const schemaFieldsOf = (call: LanguageModelV4CallOptions) => {
  const format = call.responseFormat;
  const schema =
    format?.type === "json"
      ? (format.schema as { properties?: object })
      : undefined;
  return Object.keys(schema?.properties ?? {});
};

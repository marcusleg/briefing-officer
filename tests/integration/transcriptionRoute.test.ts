import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({
  auth: { api: { getSession: vi.fn() } },
}));
vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}));

import { POST } from "@/app/api/transcription/route";
import { substituteLanguageModel } from "@/lib/ai/writer";
import { auth } from "@/lib/auth";
import logger from "@/lib/logger";
import { MockLanguageModelV4 } from "ai/test";
import { createUser } from "../helpers/factories";
import { answering, promptOf } from "../helpers/languageModel";

const SAMPLE_RATE = 16000;

/** A 16 kHz mono 16-bit PCM WAV recording of silence. */
const wav = (seconds: number) => {
  const dataBytes = Math.round(seconds * SAMPLE_RATE) * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) =>
    [...text].forEach((char, index) =>
      view.setUint8(offset + index, char.charCodeAt(0)),
    );
  write(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, dataBytes, true);
  return new Uint8Array(buffer);
};

const transcriptionRequest = (body: BodyInit, init: RequestInit = {}) =>
  new Request("http://localhost/api/transcription", {
    method: "POST",
    headers: { "Content-Type": "audio/wav" },
    body,
    ...init,
  });

/** What the stubbed speech-to-text service received. */
let received: { url: string; headers: Headers; form: FormData } | undefined;
let serviceResponse: () => Response;

const stubService = () =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      received = {
        url: request.url,
        headers: request.headers,
        form: await request.formData(),
      };
      return serviceResponse();
    }),
  );

beforeEach(async () => {
  vi.stubEnv("OPENAI_STT_BASE_URL", "http://stt.test/v1");
  vi.stubEnv("OPENAI_STT_API_KEY", "stt-key");
  vi.stubEnv("OPENAI_STT_MODEL", "Systran/faster-whisper-small");
  vi.stubEnv("OPENAI_API_KEY", "language-model-key");
  received = undefined;
  serviceResponse = () =>
    Response.json({
      text: " What's new in science? ",
      language: "english",
      duration: 2,
      segments: [],
    });
  stubService();

  const reader = await createUser();
  vi.mocked(auth.api.getSession).mockResolvedValue({
    user: { id: reader.id },
  } as never);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  substituteLanguageModel(undefined);
});

/** Makes the language model answer the detection with `language`. */
const detecting = (language: string) => {
  const model = answering({ language });
  substituteLanguageModel(model);
  return model;
};

describe("POST /api/transcription", () => {
  it("returns the transcript and the language the service reported", async () => {
    const model = detecting("de");

    const response = await POST(transcriptionRequest(wav(2)));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      text: "What's new in science?",
      language: "en",
    });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("reduces a reported language tag to its language", async () => {
    const model = detecting("en");
    serviceResponse = () =>
      Response.json({ text: "Was gibt es Neues?", language: "de-DE" });

    const response = await POST(transcriptionRequest(wav(2)));

    expect(await response.json()).toEqual({
      text: "Was gibt es Neues?",
      language: "de",
    });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it.each([
    { name: "no language", reported: {} },
    { name: "an empty language", reported: { language: "" } },
  ])(
    "detects the language from the transcript when the service reports $name",
    async ({ reported }) => {
      const model = detecting("de");
      serviceResponse = () =>
        Response.json({ text: "Was gibt es Neues?", ...reported });

      const response = await POST(transcriptionRequest(wav(2)));

      expect(await response.json()).toEqual({
        text: "Was gibt es Neues?",
        language: "de",
      });
      expect(model.doGenerateCalls).toHaveLength(1);
      expect(promptOf(model.doGenerateCalls[0])).toContain(
        "Was gibt es Neues?",
      );
    },
  );

  it("falls back to English when the language cannot be determined", async () => {
    detecting("und");
    serviceResponse = () => Response.json({ text: "Hmm." });

    const response = await POST(transcriptionRequest(wav(2)));

    expect(await response.json()).toEqual({ text: "Hmm.", language: "en" });
  });

  it("falls back to English when the detection fails", async () => {
    substituteLanguageModel(
      new MockLanguageModelV4({
        doGenerate: async () => {
          throw new Error("model down");
        },
      }),
    );
    serviceResponse = () => Response.json({ text: "Hmm." });

    const response = await POST(transcriptionRequest(wav(2)));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "Hmm.", language: "en" });
  });

  it("sends the recording to the configured service with its own key", async () => {
    await POST(transcriptionRequest(wav(2)));

    expect(received?.url).toBe("http://stt.test/v1/audio/transcriptions");
    expect(received?.headers.get("Authorization")).toBe("Bearer stt-key");
    expect(received?.form.get("model")).toBe("Systran/faster-whisper-small");
    const file = received?.form.get("file");
    expect(file).toBeInstanceOf(File);
    expect(new Uint8Array(await (file as File).arrayBuffer())).toEqual(wav(2));
  });

  it("asks for verbose_json and sends no language", async () => {
    await POST(transcriptionRequest(wav(2)));

    expect(received?.form.get("response_format")).toBe("verbose_json");
    expect(received?.form.has("language")).toBe(false);
  });

  it("asks for no timestamps", async () => {
    await POST(transcriptionRequest(wav(2)));

    expect(received?.form.has("timestamp_granularities[]")).toBe(false);
  });

  it("returns empty text for a recording without words, detecting nothing", async () => {
    const model = detecting("de");
    serviceResponse = () => Response.json({ text: "", segments: [] });

    const response = await POST(transcriptionRequest(wav(1)));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ text: "", language: "en" });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("accepts a recording of exactly 60 seconds", async () => {
    const response = await POST(transcriptionRequest(wav(60)));

    expect(response.status).toBe(200);
  });

  it("rejects a recording over 60 seconds", async () => {
    const response = await POST(transcriptionRequest(wav(61)));

    expect(response.status).toBe(413);
    expect(received).toBeUndefined();
  });

  it("measures the samples sent, not the size the header declares", async () => {
    const recording = wav(61);
    new DataView(recording.buffer).setUint32(40, 2 * SAMPLE_RATE * 2, true);

    const response = await POST(transcriptionRequest(recording));

    expect(response.status).toBe(413);
    expect(received).toBeUndefined();
  });

  it("rejects a body larger than 4 MB before reading it", async () => {
    const response = await POST(
      transcriptionRequest(wav(1), {
        headers: { "Content-Length": String(5 * 1024 * 1024) },
      }),
    );

    expect(response.status).toBe(413);
    expect(received).toBeUndefined();
  });

  it.each([
    { name: "an empty body", body: () => new Uint8Array() },
    { name: "text", body: () => new TextEncoder().encode("hello") },
    {
      name: "a WAV file without a data chunk",
      body: () => wav(1).slice(0, 36),
    },
  ])("returns 400 for $name", async ({ body }) => {
    const response = await POST(transcriptionRequest(body()));

    expect(response.status).toBe(400);
    expect(received).toBeUndefined();
  });

  it("returns 401 without a session", async () => {
    vi.mocked(auth.api.getSession).mockResolvedValue(null as never);

    const response = await POST(transcriptionRequest(wav(2)));

    expect(response.status).toBe(401);
    expect(received).toBeUndefined();
  });

  it("returns 404 when speech-to-text is not configured", async () => {
    vi.stubEnv("OPENAI_STT_MODEL", "");

    const response = await POST(transcriptionRequest(wav(2)));

    expect(response.status).toBe(404);
    expect(received).toBeUndefined();
  });

  it("returns 502 and logs the status, not the recording, when the service fails", async () => {
    serviceResponse = () =>
      Response.json({ error: { message: "upstream down" } }, { status: 400 });

    const response = await POST(transcriptionRequest(wav(2)));

    expect(response.status).toBe(502);
    expect(logger.error).toHaveBeenCalledWith(
      { statusCode: 400 },
      "Transcription failed.",
    );
  });
});

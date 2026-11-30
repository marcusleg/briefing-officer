// Copies the voice activity detector's model, audio worklet and ONNX Runtime
// WebAssembly into public/vad, so Voice Mode loads them from the app itself
// rather than a CDN. Runs before `next dev` and `next build`.
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);

const vadEntry = require.resolve("@ricky0123/vad-web");
const vadDir = path.dirname(vadEntry);
// Resolved from vad-web, so it is the ONNX Runtime that vad-web loads.
const ortDir = path.dirname(
  createRequire(vadEntry).resolve("onnxruntime-web/wasm"),
);

const assets = [
  [vadDir, "vad.worklet.bundle.min.js"],
  [vadDir, "silero_vad_v5.onnx"],
  [ortDir, "ort-wasm-simd-threaded.mjs"],
  [ortDir, "ort-wasm-simd-threaded.wasm"],
];

const target = path.join(root, "public", "vad");
mkdirSync(target, { recursive: true });
for (const [dir, file] of assets) {
  copyFileSync(path.join(dir, file), path.join(target, file));
}

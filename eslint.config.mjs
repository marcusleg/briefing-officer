import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import { defineConfig } from "eslint/config";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig([
  {
    ignores: ["src/generated/**", "public/vad/**"],
  },
  {
    extends: [...nextCoreWebVitals],
  },
  {
    files: ["src/app/**", "src/components/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          name: "@/lib/prismaClient",
          message:
            "Query through src/lib/repository, where queries for a reader's rows are limited to that reader.",
        },
      ],
    },
  },
]);

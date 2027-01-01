import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  migrations: {
    // Prisma 7 reads the seed command from here; the `prisma.seed` key in
    // package.json is ignored, and `prisma db seed` exits 0 without running
    // anything when this is missing.
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    // Not Prisma's `env()` helper, which throws when the variable is unset:
    // CI runs `prisma generate`, which needs no database, without
    // DATABASE_URL. Commands that do connect (db push, migrate deploy) still
    // get the real URL from the environment.
    url: process.env.DATABASE_URL ?? "",
  },
});

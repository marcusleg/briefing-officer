import { PrismaClient } from "@/generated/prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import logger from "./logger";

// The adapter types `url` as `string` (@types/better-sqlite3 is installed), so
// the `?? ""` fallback keeps an unset DATABASE_URL from failing at import, as in
// prisma.config.ts.
const adapter = new PrismaBetterSqlite3({
  url: process.env.DATABASE_URL ?? "",
});
const prisma = new PrismaClient({ adapter });

// SQLite's default journal mode blocks readers during every write
// transaction, so a feed refresh can stall the whole site. Write-Ahead Logging
// lets reads proceed alongside writes.
//
// journal_mode is persisted in the database file, so setting it once is
// enough. busy_timeout is per connection, but this module creates the single
// PrismaClient of the process, so it covers every query. Both pragmas return
// a result row, so they need $queryRawUnsafe, not $executeRawUnsafe.
//
// Awaited at the top level so that every other module, which can only reach
// `prisma` by importing this one, waits for the pragmas. Otherwise a query
// issued in the same tick as module initialization can run before the WAL
// switch.
try {
  await prisma.$queryRawUnsafe("PRAGMA journal_mode = WAL;");
  await prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000;");
} catch (error) {
  logger.error({ err: error }, "Failed to configure SQLite pragmas");
}

export default prisma;

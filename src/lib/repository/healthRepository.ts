import prisma from "@/lib/prismaClient";

/** Throws when the database does not answer a query. */
export const checkDatabase = async () => {
  await prisma.$queryRaw`SELECT 1`;
};

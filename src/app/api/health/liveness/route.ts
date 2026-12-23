import { checkDatabase } from "@/lib/repository/healthRepository";

export const GET = async () => {
  try {
    await checkDatabase();

    return new Response("", { status: 200 });
  } catch (error) {
    return new Response("Service Unavailable", { status: 503 });
  }
};

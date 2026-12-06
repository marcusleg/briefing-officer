import { getSession } from "@/lib/repository/userRepository";
import { redirect } from "next/navigation";

const Frontpage = async () => {
  const session = await getSession();

  if (!session) {
    redirect("/sign-in");
  }

  redirect("/feed");
};

export default Frontpage;

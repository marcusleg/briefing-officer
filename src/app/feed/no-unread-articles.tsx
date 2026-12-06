import AllCaughtUp from "@/app/feed/all-caught-up";
import { countArticles } from "@/lib/repository/articleRepository";
import { getUserId } from "@/lib/repository/userRepository";

const NoUnreadArticles = async () => {
  const userId = await getUserId();
  const readLaterCount = await countArticles(userId, "readLater");

  return (
    <AllCaughtUp>
      {readLaterCount > 0 && (
        <span className="block">
          {readLaterCount === 1
            ? "The article you saved for later is waiting below."
            : "The articles you saved for later are waiting below."}
        </span>
      )}
    </AllCaughtUp>
  );
};

export default NoUnreadArticles;

import { cn } from "@/lib/utils";
import { NewspaperIcon } from "lucide-react";

interface FeedIconProps {
  feedId: number;
  iconCheckedAt: Date | null;
  hasIcon: boolean;
  paused: boolean;
}

/**
 * The check time in the icon's URL changes whenever the icon may have, so the
 * browser can keep each version cached.
 */
const FeedIcon = ({
  feedId,
  iconCheckedAt,
  hasIcon,
  paused,
}: FeedIconProps) => {
  const dimmed = paused && "opacity-50";

  if (!hasIcon || !iconCheckedAt) {
    return <NewspaperIcon className={cn("size-4 shrink-0", dimmed)} />;
  }

  return (
    // A plain <img>: the image optimizer would fetch the icon without the
    // reader's session, and a 16 px icon has nothing to optimize.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/feed/${feedId}/icon?v=${iconCheckedAt.getTime()}`}
      alt=""
      width={16}
      height={16}
      className={cn("size-4 shrink-0 object-contain", dimmed)}
    />
  );
};

export default FeedIcon;

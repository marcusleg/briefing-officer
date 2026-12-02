import { cn } from "@/lib/utils";
import { NewspaperIcon } from "lucide-react";

interface FeedIconProps {
  feedId: number;
  iconCheckedAt: Date | null;
  hasIcon: boolean;
  paused: boolean;
}

/**
 * The feed's icon in the sidebar, or a newspaper when it has none. The check
 * time in the URL changes whenever the icon may have, so the browser can keep
 * each version cached. A paused feed's icon is dimmed like its title.
 */
const FeedIcon = ({
  feedId,
  iconCheckedAt,
  hasIcon,
  paused,
}: FeedIconProps) => {
  const dimmed = paused && "opacity-50";

  if (!hasIcon || !iconCheckedAt) {
    return <NewspaperIcon className={cn(dimmed)} />;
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

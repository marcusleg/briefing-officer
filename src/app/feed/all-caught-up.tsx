import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { CheckCircle } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The inbox's empty state: no unread article is left. `children` go above
 * the note that new articles will show up.
 */
const AllCaughtUp = ({ children }: { children?: ReactNode }) => (
  <Empty>
    <EmptyHeader>
      <EmptyMedia variant="icon">
        <CheckCircle />
      </EmptyMedia>
      <EmptyTitle>All caught up!</EmptyTitle>
      <EmptyDescription>
        You&apos;ve gone through all your unread articles. Great job staying
        informed!
      </EmptyDescription>
    </EmptyHeader>
    <EmptyContent>
      {children}
      <p className="text-muted-foreground text-xs">
        New articles will appear here as your feeds update
      </p>
    </EmptyContent>
  </Empty>
);

export default AllCaughtUp;

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { RssIcon } from "lucide-react";

const NothingToManage = () => (
  <Empty>
    <EmptyHeader>
      <EmptyMedia variant="icon">
        <RssIcon />
      </EmptyMedia>
      <EmptyTitle>No feeds added yet</EmptyTitle>
      <EmptyDescription>
        Add a feed by its URL, or import the OPML file another feed reader
        exported.
      </EmptyDescription>
    </EmptyHeader>
  </Empty>
);

export default NothingToManage;

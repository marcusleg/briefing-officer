import SectionHeading from "@/app/feed/section-heading";

interface ReadLaterHeadingProps {
  count: number;
}

/** Separates an inbox list's Read Later articles from its unread ones. */
const ReadLaterHeading = ({ count }: ReadLaterHeadingProps) => (
  <div className="mt-6">
    <SectionHeading title="Read Later" count={count} />
  </div>
);

export default ReadLaterHeading;

import FeedTitle from "@/app/feed/feed-title";

/** Separates an inbox list's Read Later articles from its unread ones. */
const ReadLaterHeading = () => (
  <div className="mt-6">
    <FeedTitle title="Read Later" />
  </div>
);

export default ReadLaterHeading;

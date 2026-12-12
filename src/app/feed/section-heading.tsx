import { articleCount } from "@/lib/utils";

interface SectionHeadingProps {
  title: string;
  /** Omit for a section that shows no count, such as an empty one. */
  count?: number;
}

/**
 * Heads one group of a page's articles, below the page's own title. It spans
 * the article cards' column, so it starts at their left edge.
 */
const SectionHeading = ({ title, count }: SectionHeadingProps) => (
  <div className="mx-auto w-full max-w-4xl">
    <h3 className="text-xl font-semibold tracking-tight">{title}</h3>
    {count !== undefined && (
      <p className="text-muted-foreground mt-1 text-sm">
        {articleCount(count)}
      </p>
    )}
  </div>
);

export default SectionHeading;

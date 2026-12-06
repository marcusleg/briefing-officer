"use client";

// PROTOTYPE (#928): picks the variant named by `?variant=` and mounts the
// floating switcher. Switching variants starts the stack over.

import type { StackArticle } from "@/app/feed/card-stack-prototype/shared";
import VariantCompass from "@/app/feed/card-stack-prototype/variant-compass";
import VariantRails from "@/app/feed/card-stack-prototype/variant-rails";
import VariantRealCard from "@/app/feed/card-stack-prototype/variant-real-card";
import VariantThrow from "@/app/feed/card-stack-prototype/variant-throw";
import VariantThrowCard from "@/app/feed/card-stack-prototype/variant-throw-card";
import PrototypeSwitcher from "@/components/prototype-switcher";
import type { ListedArticle } from "@/lib/repository/articleRepository";

interface Props {
  articles: StackArticle[];
  listed: ListedArticle[];
}

const VARIANTS: {
  key: string;
  name: string;
  Component: (props: Props) => React.ReactNode;
}[] = [
  {
    key: "card",
    name: "The list's ArticleCard",
    Component: ({ listed }: Props) => <VariantRealCard listed={listed} />,
  },
  {
    key: "footer",
    name: "Buttons: In the card's footer",
    Component: (props: Props) => (
      <VariantThrowCard articles={props.articles} controls="footer" />
    ),
  },
  {
    key: "below",
    name: "Buttons: Footer under the card",
    Component: (props: Props) => (
      <VariantThrowCard articles={props.articles} controls="below" />
    ),
  },
  {
    key: "split",
    name: "Buttons: Split like the swipes",
    Component: (props: Props) => (
      <VariantThrowCard articles={props.articles} controls="split" />
    ),
  },
  { key: "A2", name: "Throw, list card", Component: VariantThrowCard },
  { key: "A", name: "Throw", Component: VariantThrow },
  { key: "B", name: "Rails", Component: VariantRails },
  { key: "C", name: "Compass", Component: VariantCompass },
];

const CardStackPrototype = ({
  articles,
  listed,
  variant,
}: Props & { variant: string }) => {
  const chosen =
    VARIANTS.find((candidate) => candidate.key === variant) ?? VARIANTS[0];

  return (
    <>
      <chosen.Component key={chosen.key} articles={articles} listed={listed} />
      <PrototypeSwitcher
        variants={VARIANTS.filter(({ key }) => key === key.toLowerCase()).map(
          ({ key, name }) => ({ key, name }),
        )}
        current={chosen.key}
      />
    </>
  );
};

export default CardStackPrototype;

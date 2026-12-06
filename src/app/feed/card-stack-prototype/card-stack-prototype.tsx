"use client";

// PROTOTYPE (#928): picks the variant named by `?variant=` and mounts the
// floating switcher. Switching variants starts the stack over.

import type { StackArticle } from "@/app/feed/card-stack-prototype/shared";
import VariantCompass from "@/app/feed/card-stack-prototype/variant-compass";
import VariantRails from "@/app/feed/card-stack-prototype/variant-rails";
import VariantThrow from "@/app/feed/card-stack-prototype/variant-throw";
import VariantThrowCard from "@/app/feed/card-stack-prototype/variant-throw-card";
import PrototypeSwitcher from "@/components/prototype-switcher";

const VARIANTS = [
  {
    key: "round",
    name: "Buttons: Round",
    Component: (props: { articles: StackArticle[] }) => (
      <VariantThrowCard {...props} controls="round" />
    ),
  },
  {
    key: "toolbar",
    name: "Buttons: Toolbar",
    Component: (props: { articles: StackArticle[] }) => (
      <VariantThrowCard {...props} controls="toolbar" />
    ),
  },
  {
    key: "directional",
    name: "Buttons: Directional",
    Component: (props: { articles: StackArticle[] }) => (
      <VariantThrowCard {...props} controls="directional" />
    ),
  },
  {
    key: "strip",
    name: "Buttons: Strip",
    Component: (props: { articles: StackArticle[] }) => (
      <VariantThrowCard {...props} controls="strip" />
    ),
  },
  { key: "A2", name: "Throw, list card", Component: VariantThrowCard },
  { key: "A", name: "Throw", Component: VariantThrow },
  { key: "B", name: "Rails", Component: VariantRails },
  { key: "C", name: "Compass", Component: VariantCompass },
];

const CardStackPrototype = ({
  articles,
  variant,
}: {
  articles: StackArticle[];
  variant: string;
}) => {
  const chosen =
    VARIANTS.find((candidate) => candidate.key === variant) ?? VARIANTS[0];

  return (
    <>
      <chosen.Component key={chosen.key} articles={articles} />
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

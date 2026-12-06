"use client";

// PROTOTYPE: throwaway variant switcher for UI prototypes. Never ships: it
// renders nothing in production builds unless the build sets
// NEXT_PUBLIC_SHOW_PROTOTYPE_SWITCHER=1.

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

interface PrototypeSwitcherProps {
  /** The search param that names the variant. */
  param?: string;
  variants: { key: string; name: string }[];
  current: string;
}

const PrototypeSwitcher = ({
  param = "variant",
  variants,
  current,
}: PrototypeSwitcherProps) => {
  const router = useRouter();
  const pathname = usePathname();
  const index = Math.max(
    0,
    variants.findIndex((variant) => variant.key === current),
  );

  const go = (step: number) => {
    const next = variants[(index + step + variants.length) % variants.length];
    const params = new URLSearchParams(window.location.search);
    params.set(param, next.key);
    router.replace(`${pathname}?${params}`);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest("input, textarea, [contenteditable]") ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      if (event.key === "ArrowLeft") go(-1);
      if (event.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PUBLIC_SHOW_PROTOTYPE_SWITCHER !== "1"
  ) {
    return null;
  }

  const variant = variants[index];

  return (
    <div className="bg-foreground text-background fixed bottom-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-full px-2 py-1 text-sm shadow-lg">
      <button
        aria-label="Previous variant"
        className="rounded-full p-1.5"
        onClick={() => go(-1)}
      >
        <ChevronLeftIcon className="size-4" />
      </button>
      <span className="px-2 font-mono whitespace-nowrap">
        {variant.key} ({variant.name})
      </span>
      <button
        aria-label="Next variant"
        className="rounded-full p-1.5"
        onClick={() => go(1)}
      >
        <ChevronRightIcon className="size-4" />
      </button>
    </div>
  );
};

export default PrototypeSwitcher;

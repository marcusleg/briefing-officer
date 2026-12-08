"use client";

// PROTOTYPE: throwaway variant switcher. Never merge into main.

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

interface PrototypeSwitcherProps {
  variants: { key: string; name: string }[];
}

/** The current `?variant=` key, defaulting to the first variant. */
export const useVariant = (keys: string[]) => {
  const variant = useSearchParams().get("variant");
  return variant && keys.includes(variant) ? variant : keys[0];
};

const PrototypeSwitcher = ({ variants }: PrototypeSwitcherProps) => {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const keys = variants.map((variant) => variant.key);
  const current = useVariant(keys);
  const index = keys.indexOf(current);

  const go = (step: number) => {
    const next = keys[(index + step + keys.length) % keys.length];
    const params = new URLSearchParams(searchParams);
    params.set("variant", next);
    router.replace(`${pathname}?${params}`, { scroll: false });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest("input, textarea, [contenteditable]")) return;
      if (event.key === "ArrowLeft") go(-1);
      if (event.key === "ArrowRight") go(1);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (process.env.NODE_ENV === "production") return null;

  return (
    <div className="bg-foreground text-background fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full px-2 py-1 text-sm font-medium whitespace-nowrap shadow-lg">
      <button
        type="button"
        aria-label="Previous variant"
        className="rounded-full p-1"
        onClick={() => go(-1)}
      >
        <ChevronLeftIcon className="size-4" />
      </button>
      <span>
        {current} ({variants[index].name})
      </span>
      <button
        type="button"
        aria-label="Next variant"
        className="rounded-full p-1"
        onClick={() => go(1)}
      >
        <ChevronRightIcon className="size-4" />
      </button>
    </div>
  );
};

export default PrototypeSwitcher;

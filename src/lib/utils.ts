import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** "1 article", "3 articles". */
export const articleCount = (count: number) =>
  count === 1 ? "1 article" : `${count} articles`;

/** Orders text alphabetically, ignoring case, for use with `sort`. */
export const compareText = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: "base" });

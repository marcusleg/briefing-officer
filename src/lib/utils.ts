import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Orders text alphabetically, ignoring case, for use with `sort`. */
export const compareText = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: "base" });

import ArticlePager from "@/components/article/article-pager";
import { render, screen } from "@testing-library/react";
import { usePathname, useSearchParams } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: vi.fn(),
  useSearchParams: vi.fn(),
}));

const linkTo = (name: string) =>
  screen.getByRole("link", { name }).getAttribute("href");

describe("ArticlePager", () => {
  beforeEach(() => {
    vi.mocked(usePathname).mockReturnValue("/feed/7");
    vi.mocked(useSearchParams).mockReturnValue(
      new URLSearchParams("show=dismissed&older=5_1") as never,
    );
  });

  it("links to the older and newer pages, keeping the view", () => {
    render(<ArticlePager older={{ older: "3_2" }} newer={{ newer: "9_4" }} />);

    expect(linkTo("Older")).toBe("/feed/7?show=dismissed&older=3_2");
    expect(linkTo("Newer")).toBe("/feed/7?show=dismissed&newer=9_4");
  });

  it("links Newer to the first page without a cursor", () => {
    render(<ArticlePager newer={{}} />);

    expect(linkTo("Newer")).toBe("/feed/7?show=dismissed");
    expect(screen.queryByRole("link", { name: "Older" })).toBeNull();
  });

  it("renders nothing on a list with a single page", () => {
    const { container } = render(<ArticlePager />);

    expect(container).toBeEmptyDOMElement();
  });
});

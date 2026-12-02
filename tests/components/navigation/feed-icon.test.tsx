import FeedIcon from "@/components/navigation/feed-icon";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

const checkedAt = new Date("2026-12-01T10:00:00Z");

describe("FeedIcon", () => {
  it("shows the feed's icon, addressed by when it was checked", () => {
    const { container } = render(
      <FeedIcon feedId={7} iconCheckedAt={checkedAt} hasIcon paused={false} />,
    );

    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img!.getAttribute("src")).toBe(
      `/feed/7/icon?v=${checkedAt.getTime()}`,
    );
    expect(img!.getAttribute("alt")).toBe("");
    expect(img!.classList).not.toContain("opacity-50");
  });

  it("shows the newspaper when the feed has no icon", () => {
    const { container } = render(
      <FeedIcon
        feedId={7}
        iconCheckedAt={checkedAt}
        hasIcon={false}
        paused={false}
      />,
    );

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg.lucide-newspaper")).not.toBeNull();
  });

  it("dims the icon or the newspaper of a paused feed", () => {
    const withIcon = render(
      <FeedIcon feedId={7} iconCheckedAt={checkedAt} hasIcon paused />,
    );
    const without = render(
      <FeedIcon feedId={8} iconCheckedAt={null} hasIcon={false} paused />,
    );

    expect(withIcon.container.querySelector("img")!.classList).toContain(
      "opacity-50",
    );
    expect(
      without.container.querySelector("svg.lucide-newspaper")!.classList,
    ).toContain("opacity-50");
  });
});

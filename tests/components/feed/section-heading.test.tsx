import SectionHeading from "@/app/feed/section-heading";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

describe("SectionHeading", () => {
  it("is a third-level heading with its article count", () => {
    render(<SectionHeading title="Unread" count={3} />);

    expect(
      screen.getByRole("heading", { level: 3, name: "Unread" }),
    ).toBeInTheDocument();
    expect(screen.getByText("3 articles")).toBeInTheDocument();
  });

  it("counts a single article in the singular", () => {
    render(<SectionHeading title="Read Later" count={1} />);

    expect(screen.getByText("1 article")).toBeInTheDocument();
  });

  it("shows no count when none is given", () => {
    render(<SectionHeading title="Unread" />);

    expect(screen.queryByText(/article/)).not.toBeInTheDocument();
  });
});

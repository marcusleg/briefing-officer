import MainNavigation from "@/components/navigation/main-navigation";
import { SidebarProvider } from "@/components/ui/sidebar";
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/repository/statsRepository", () => ({
  getNumberOfUnreadArticles: vi.fn().mockResolvedValue(0),
}));

vi.mock("@/lib/repository/userRepository", () => ({
  getUserId: vi.fn().mockResolvedValue("reader"),
}));

it("ends the main links with Manage Feeds, after Chat", async () => {
  render(<SidebarProvider>{await MainNavigation()}</SidebarProvider>);

  const links = screen.getAllByRole("link");
  expect(links.slice(-2).map((link) => link.textContent)).toEqual([
    "Chat",
    "Manage Feeds",
  ]);
  expect(links.at(-1)).toHaveAttribute("href", "/feed/manage");
});

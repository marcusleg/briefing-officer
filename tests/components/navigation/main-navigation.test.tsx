import MainNavigation from "@/components/navigation/main-navigation";
import { SidebarProvider } from "@/components/ui/sidebar";
import {
  type ArticleView,
  countArticles,
} from "@/lib/repository/articleRepository";
import { render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

vi.mock("@/lib/repository/articleRepository", () => ({
  countArticles: vi.fn().mockResolvedValue(0),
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

it("badges All Feeds with the unread count and Read Later with its own", async () => {
  const counts: Partial<Record<ArticleView, number>> = {
    unread: 5,
    readLater: 2,
  };
  const countView = async (_userId: string, view: ArticleView) =>
    counts[view] ?? 0;
  vi.mocked(countArticles)
    .mockImplementationOnce(countView)
    .mockImplementationOnce(countView);

  render(<SidebarProvider>{await MainNavigation()}</SidebarProvider>);

  const itemOf = (label: string) =>
    screen.getByRole("link", { name: label }).closest("li")!;
  expect(within(itemOf("All Feeds")).getByText("5")).toBeInTheDocument();
  expect(within(itemOf("Read Later")).getByText("2")).toBeInTheDocument();
});

it("shows no Read Later badge when nothing is saved for later", async () => {
  render(<SidebarProvider>{await MainNavigation()}</SidebarProvider>);

  const readLater = screen.getByRole("link", { name: "Read Later" });
  expect(readLater.closest("li")).toHaveTextContent(/^Read Later$/);
});

import UserDropdownMenu from "@/components/navigation/user-dropdown-menu";
import { SidebarProvider } from "@/components/ui/sidebar";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth-client", () => ({
  authClient: { signOut: vi.fn() },
}));

afterEach(() => {
  vi.clearAllMocks();
});

const openMenu = async () => {
  const user = userEvent.setup();
  render(
    <SidebarProvider>
      <UserDropdownMenu userName="Demo User" />
    </SidebarProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Demo User" }));
  // Base UI renders the menu a moment after the click.
  await screen.findByRole("menu");
};

describe("UserDropdownMenu", () => {
  it("lists Settings above Sign out", async () => {
    await openMenu();

    const items = screen.getAllByRole("menuitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "Settings",
      "Sign out",
    ]);
  });

  it("links to the settings page", async () => {
    await openMenu();

    expect(screen.getByRole("menuitem", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
  });
});

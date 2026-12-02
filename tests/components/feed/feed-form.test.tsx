import { createFeed, getCategories, getFeedFilters } from "@/app/feed/actions";
import FeedForm from "@/components/feed/feed-form";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import type { Feed } from "@/generated/prisma/client";
import { DEFAULT_DISINTERESTS } from "@/lib/feedFilters";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/feed/actions", () => ({
  createFeed: vi.fn().mockResolvedValue({ ok: true }),
  updateFeed: vi.fn().mockResolvedValue({ ok: true }),
  getCategories: vi.fn(),
  getFeedFilters: vi.fn(),
}));

afterEach(() => {
  vi.clearAllMocks();
});

// FeedForm relies on DialogClose from Radix, which throws if rendered outside
// a Dialog — this mirrors how the app always mounts it, inside
// add-feed-form-dialog-trigger.tsx / edit-feed-dialog.tsx.
const renderForm = (editFeed?: Feed, onSubmitComplete = vi.fn()) =>
  render(
    <Dialog open>
      <DialogContent>
        <FeedForm editFeed={editFeed} onSubmitComplete={onSubmitComplete} />
      </DialogContent>
    </Dialog>,
  );

const makeFeed = (): Feed =>
  ({
    id: 1,
    title: "Existing Feed",
    link: "https://example.com/feed.xml",
    userId: "user-1",
    autoRefresh: true,
    lastFetched: new Date(0),
    createdAt: new Date(),
    updatedAt: new Date(),
    feedCategoryId: null,
  }) as Feed;

describe("FeedForm", () => {
  it("prefills the default disinterests as removable badges for a new feed", async () => {
    vi.mocked(getCategories).mockResolvedValue([]);

    renderForm();

    for (const keyword of DEFAULT_DISINTERESTS) {
      expect(
        await screen.findByRole("button", { name: `Remove ${keyword}` }),
      ).toBeTruthy();
    }
  });

  it("does not prefill the default disinterests when editing an existing feed", async () => {
    vi.mocked(getCategories).mockResolvedValue([]);
    // The edited feed has no disinterests of its own — proving the empty
    // list on screen came from getFeedFilters, not from the defaults the
    // new-feed branch prefills.
    vi.mocked(getFeedFilters).mockResolvedValue({
      interests: [],
      disinterests: [],
    });

    renderForm(makeFeed());

    // Wait for the async getFeedFilters load to land before asserting
    // absence, so the check isn't just faster than the effect. The submit
    // button stays disabled (see feed-form.tsx's filtersLoaded gate) until
    // that load has finished.
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Update" })).not.toBeDisabled(),
    );
    expect(getFeedFilters).toHaveBeenCalledWith(1);

    for (const keyword of DEFAULT_DISINTERESTS) {
      expect(
        screen.queryByRole("button", { name: `Remove ${keyword}` }),
      ).toBeNull();
    }
  });

  it("shows a refused link as an error on the link field and stays open", async () => {
    vi.mocked(getCategories).mockResolvedValue([]);
    vi.mocked(createFeed).mockResolvedValueOnce({
      ok: false,
      linkError: "This server doesn't allow fetching from that address.",
    });
    const onSubmitComplete = vi.fn();
    const user = userEvent.setup();

    renderForm(undefined, onSubmitComplete);
    await user.type(
      screen.getByLabelText("Feed URL"),
      "http://192.168.1.1/feed.xml",
    );
    await user.click(screen.getByRole("button", { name: "Create" }));

    expect(
      await screen.findByText(
        "This server doesn't allow fetching from that address.",
      ),
    ).toBeInTheDocument();
    expect(onSubmitComplete).not.toHaveBeenCalled();
  });
});

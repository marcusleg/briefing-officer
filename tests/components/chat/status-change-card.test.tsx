import { loadArticlesForStatusChange } from "@/app/chat/actions";
import StatusChangeCard, {
  type StatusChangePart,
} from "@/components/chat/status-change-card";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/chat/actions", () => ({
  loadArticlesForStatusChange: vi.fn(),
}));

const article = (id: number, status = "DISMISSED") => ({
  id,
  title: `Article ${id}`,
  feed: "Markets Daily",
  published: "2026-11-20",
  status,
});

const changed = (...ids: number[]) =>
  ids.map((id) => ({ id, previousStatus: "UNREAD" }));

const part = (overrides: Record<string, unknown> = {}) =>
  ({
    type: "tool-setArticleStatus",
    toolCallId: "call-1",
    state: "output-available",
    input: { ids: [1, 2], status: "DISMISSED" },
    output: {
      status: "DISMISSED",
      changed: changed(1, 2),
      alreadyInStatus: 0,
      notFound: 0,
    },
    ...overrides,
  }) as unknown as StatusChangePart;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadArticlesForStatusChange).mockResolvedValue({
    articles: [article(1), article(2)],
    notFound: 0,
  } as never);
});

describe("StatusChangeCard", () => {
  it("records the change and lists the changed articles from the server", async () => {
    render(<StatusChangeCard part={part()} />);

    expect(screen.getByText("Dismissed 2 articles")).toBeInTheDocument();
    expect(await screen.findByText("Article 1")).toBeInTheDocument();
    expect(screen.getAllByText("Markets Daily · 2026-11-20")).toHaveLength(2);
    expect(loadArticlesForStatusChange).toHaveBeenCalledWith([1, 2]);
  });

  it("has no Apply or Decline buttons", async () => {
    render(<StatusChangeCard part={part()} />);

    await screen.findByText("Article 1");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("lists only the articles that changed", async () => {
    vi.mocked(loadArticlesForStatusChange).mockResolvedValue({
      articles: [article(2)],
      notFound: 0,
    } as never);

    render(
      <StatusChangeCard
        part={part({
          input: { ids: [1, 2, 3], status: "DISMISSED" },
          output: {
            status: "DISMISSED",
            changed: changed(2),
            alreadyInStatus: 1,
            notFound: 1,
          },
        })}
      />,
    );

    expect(screen.getByText("Dismissed 1 article")).toBeInTheDocument();
    expect(await screen.findByText("Article 2")).toBeInTheDocument();
    expect(loadArticlesForStatusChange).toHaveBeenCalledWith([2]);
    expect(screen.getByText("1 already dismissed")).toBeInTheDocument();
    expect(screen.getByText("1 article not found")).toBeInTheDocument();
  });

  it("uses the read-later wording", () => {
    render(
      <StatusChangeCard
        part={part({
          output: {
            status: "READ_LATER",
            changed: changed(1),
            alreadyInStatus: 0,
            notFound: 0,
          },
        })}
      />,
    );

    expect(screen.getByText("Saved 1 article for later")).toBeInTheDocument();
  });

  it("uses the unread wording", () => {
    render(
      <StatusChangeCard
        part={part({
          output: {
            status: "UNREAD",
            changed: changed(1, 2),
            alreadyInStatus: 0,
            notFound: 0,
          },
        })}
      />,
    );

    expect(screen.getByText("Marked 2 articles as unread")).toBeInTheDocument();
  });

  it("shows ten articles and reveals the rest on demand", async () => {
    const user = userEvent.setup();
    const ids = Array.from({ length: 13 }, (_, index) => index + 1);
    vi.mocked(loadArticlesForStatusChange).mockResolvedValue({
      articles: ids.map((id) => article(id)),
      notFound: 0,
    } as never);

    render(
      <StatusChangeCard
        part={part({
          input: { ids, status: "DISMISSED" },
          output: {
            status: "DISMISSED",
            changed: changed(...ids),
            alreadyInStatus: 0,
            notFound: 0,
          },
        })}
      />,
    );

    expect(await screen.findByText("Article 10")).toBeInTheDocument();
    expect(screen.queryByText("Article 11")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show 3 more" }));
    expect(screen.getByText("Article 13")).toBeInTheDocument();
  });

  it("says so when every article already had the status", () => {
    render(
      <StatusChangeCard
        part={part({
          output: {
            status: "DISMISSED",
            changed: [],
            alreadyInStatus: 2,
            notFound: 0,
          },
        })}
      />,
    );

    expect(
      screen.getByText("These articles are already dismissed"),
    ).toBeInTheDocument();
    expect(loadArticlesForStatusChange).not.toHaveBeenCalled();
  });

  it("says so when no article was found", () => {
    render(
      <StatusChangeCard
        part={part({
          output: {
            status: "DISMISSED",
            changed: [],
            alreadyInStatus: 0,
            notFound: 2,
          },
        })}
      />,
    );

    expect(
      screen.getByText("None of these articles were found"),
    ).toBeInTheDocument();
  });

  it("still records the change when the titles cannot be loaded", async () => {
    vi.mocked(loadArticlesForStatusChange).mockRejectedValue(new Error("down"));

    render(<StatusChangeCard part={part()} />);

    expect(screen.getByText("Dismissed 2 articles")).toBeInTheDocument();
    expect(
      await screen.findByText("Couldn't load these articles."),
    ).toBeInTheDocument();
  });

  it("shows progress while the change runs", () => {
    render(
      <StatusChangeCard
        part={part({ state: "input-available", output: undefined })}
        answering
      />,
    );

    expect(screen.getByText("Updating the articles…")).toBeInTheDocument();
    expect(loadArticlesForStatusChange).not.toHaveBeenCalled();
  });

  it("says the change was interrupted when the answer stopped before it finished", () => {
    render(
      <StatusChangeCard
        part={part({ state: "input-available", output: undefined })}
      />,
    );

    expect(screen.getByText("The change was interrupted.")).toBeInTheDocument();
  });

  it("reports a failed change", () => {
    render(
      <StatusChangeCard part={part({ output: { error: "update failed" } })} />,
    );

    expect(
      screen.getByText("Couldn't update the articles."),
    ).toBeInTheDocument();
  });

  it("reports a tool error", () => {
    render(
      <StatusChangeCard
        part={part({
          state: "output-error",
          output: undefined,
          errorText: "boom",
        })}
      />,
    );

    expect(
      screen.getByText("Couldn't update the articles."),
    ).toBeInTheDocument();
  });
});

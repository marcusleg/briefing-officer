import "@testing-library/jest-dom";
import { vi } from "vitest";

/**
 * The chat's conversation (use-stick-to-bottom) watches its content with
 * ResizeObserver, which jsdom does not implement.
 *
 * Assigned directly rather than via `vi.stubGlobal`, which a test file's own
 * `vi.unstubAllGlobals()` would strip for the remaining tests in the file.
 */
class ResizeObserverStub implements ResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

globalThis.ResizeObserver = ResizeObserverStub;

/**
 * SidebarProvider watches the mobile breakpoint through matchMedia, which
 * jsdom does not implement either. Report a desktop viewport.
 */
window.matchMedia = (query: string): MediaQueryList => ({
  matches: false,
  media: query,
  onchange: null,
  addListener: vi.fn(),
  removeListener: vi.fn(),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  dispatchEvent: vi.fn(() => true),
});

/**
 * ArticleCard scrolls itself into view when selected; jsdom has no layout and
 * leaves scrollIntoView out.
 */
Element.prototype.scrollIntoView = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() })),
  usePathname: vi.fn(() => "/"),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

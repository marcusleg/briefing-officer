import { fireEvent } from "@testing-library/react";
import { vi } from "vitest";

/** jsdom has no PointerEvent; React reads only these fields of one. */
class PointerEventStub extends MouseEvent {
  pointerId: number;
  pointerType: string;
  isPrimary: boolean;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerId = init.pointerId ?? 1;
    this.pointerType = init.pointerType ?? "touch";
    this.isPrimary = init.isPrimary ?? true;
  }
}

/** Gives jsdom what a swipe needs. Call it in a `beforeAll`. */
export const stubTouchScreen = () => {
  globalThis.PointerEvent = PointerEventStub as typeof PointerEvent;
  Element.prototype.setPointerCapture = vi.fn();
  // A phone-sized card: a swipe commits past 120 px.
  Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 400, 0);
};

/** Drags the target by `dx` sideways with a finger, or another pointer. */
export const drag = (target: Element, dx: number, pointerType = "touch") => {
  const at = (x: number) => ({ clientX: x, clientY: 300, pointerType });
  fireEvent.pointerDown(target, { ...at(200), button: 0 });
  fireEvent.pointerMove(target, at(200 + dx / 2));
  fireEvent.pointerMove(target, at(200 + dx));
  fireEvent.pointerUp(target, at(200 + dx));
};

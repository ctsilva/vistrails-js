/**
 * @module Elements
 * Short ways to make elements and to follow the pointer.
 */
type Properties<Tag extends keyof HTMLElementTagNameMap> = Partial<HTMLElementTagNameMap[Tag]>;

export function create<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  properties: Properties<Tag> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[Tag] {
  const element = Object.assign(document.createElement(tag), properties);
  element.append(...children);
  return element;
}

export interface Drag {
  /** @param event - Where the pointer is now. */
  move(event: PointerEvent): void;
  /** @param isDone - False if something interrupted it. */
  end(event: PointerEvent, isDone: boolean): void;
}

/** Follow the pointer until the button is released, also outside the element. */
export function followPointer(element: HTMLElement, { pointerId }: PointerEvent, { move, end }: Drag): void {
  const controller = new AbortController();
  const { signal } = controller;
  const finish = (isDone: boolean) => (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    controller.abort();
    end(event, isDone);
  };
  element.setPointerCapture(pointerId);
  element.addEventListener('pointermove', (event) => event.pointerId === pointerId && move(event), { signal });
  element.addEventListener('pointerup', finish(true), { signal });
  element.addEventListener('pointercancel', finish(false), { signal });
}

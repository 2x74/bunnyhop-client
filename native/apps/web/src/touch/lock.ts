// A stand-in for pointer lock on phones, which have none (iOS Safari lacks the API). The whole client takes "the canvas
// holds the pointer lock" to mean "playing": it asks with requestPointerLock, pauses with exitPointerLock and listens for
// pointerlockchange. With this in place all of that works unchanged, and touch/controls.ts supplies the motion.

export function installTouchLock(doc: Document = document, proto: { requestPointerLock?: unknown } = HTMLElement.prototype): void {
  let held: Element | null = null;
  const changed = () => doc.dispatchEvent(new Event("pointerlockchange"));
  Object.defineProperty(doc, "pointerLockElement", { configurable: true, get: () => held });
  Object.defineProperty(proto, "requestPointerLock", {
    configurable: true,
    writable: true,
    value(this: Element) {
      held = this;
      return Promise.resolve().then(changed);
    },
  });
  Object.defineProperty(doc, "exitPointerLock", {
    configurable: true,
    writable: true,
    value() {
      if (!held) return;
      held = null;
      queueMicrotask(changed);
    },
  });
}

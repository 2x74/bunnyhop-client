// A small menu under a button (stage, assignee, labels). Esc, a pick or a click elsewhere closes it.

import { glyph, h } from "./core";

export interface MenuItem {
  label: string;
  icon?: Node | null;
  on: () => void;
  checked?: boolean;
  hint?: string;
}

/** "More": the buttons that are rarely the next thing to press, in a menu. */
export function moreButton(buttons: HTMLElement[], label = "More"): HTMLElement | null {
  if (!buttons.length) return null;
  const b = h("button", { type: "button", "aria-haspopup": "menu", onclick: () => openMenu(b, buttons.map((x) => ({ label: x.textContent ?? "", icon: x.querySelector("svg")?.cloneNode(true) ?? null, on: () => x.click() })), { plain: true }) }, label, glyph("down"));
  return b;
}

let openMenuEl: HTMLElement | null = null;
export function closeMenu(): void {
  openMenuEl?.remove();
  openMenuEl = null;
}

export function openMenu(anchor: HTMLElement, items: MenuItem[], o: { input?: { placeholder: string; onEnter: (v: string) => void }; plain?: boolean } = {}): void {
  closeMenu();
  const r = anchor.getBoundingClientRect();
  const list = h(
    "div",
    { class: "menu", role: "menu" },
    o.input
      ? h("input", {
          type: "text",
          class: "menu-input",
          placeholder: o.input.placeholder,
          maxlength: "24",
          onkeydown: (e: KeyboardEvent) => {
            const t = e.currentTarget as HTMLInputElement;
            if (e.key === "Enter" && t.value.trim()) (e.preventDefault(), o.input!.onEnter(t.value.trim()), closeMenu());
          },
        })
      : null,
    items.map((it) =>
      h(
        "button",
        { type: "button", role: o.plain ? "menuitem" : "menuitemradio", "aria-checked": o.plain ? undefined : String(!!it.checked), class: `menu-item${it.checked ? " on" : ""}`, onclick: () => (closeMenu(), it.on()) },
        it.icon ?? null,
        h("span", { class: "menu-label" }, it.label),
        it.hint ? h("span", { class: "menu-hint" }, it.hint) : null,
        it.checked ? glyph("check") : null,
      ),
    ),
  );
  document.body.append(list);
  const w = list.offsetWidth;
  list.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`;
  const below = r.bottom + 6;
  list.style.top = below + list.offsetHeight > innerHeight - 8 ? `${Math.max(8, r.top - list.offsetHeight - 6)}px` : `${below}px`;
  openMenuEl = list;
  (list.querySelector("input, .menu-item.on, .menu-item") as HTMLElement | null)?.focus({ preventScroll: true });
  const away = (e: Event) => {
    if (!list.contains(e.target as Node) && e.target !== anchor) (closeMenu(), document.removeEventListener("pointerdown", away, true));
  };
  document.addEventListener("pointerdown", away, true);
  list.addEventListener("keydown", (e) => {
    if (e.key === "Escape") (e.stopPropagation(), closeMenu(), anchor.focus());
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const all = [...list.querySelectorAll<HTMLElement>(".menu-item")];
      const i = all.indexOf(document.activeElement as HTMLElement);
      all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
    }
  });
  // The page scrolling away closes it (not the menu's own list scrolling); armed after this frame's layout settles.
  const onScroll = (e: Event) => {
    if (list.contains(e.target as Node)) return;
    removeEventListener("scroll", onScroll, true);
    if (openMenuEl === list) closeMenu();
  };
  requestAnimationFrame(() => openMenuEl === list && addEventListener("scroll", onScroll, true));
}

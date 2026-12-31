/** Opens a path of the website as a screen of the native menu. */
export function nativeNavigate(url: string): void {
  window.dispatchEvent(new CustomEvent("bunnyhop:navigate", { detail: { url } }));
}

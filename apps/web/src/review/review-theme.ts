/** Review's two themes: dawn is light, moon is dark. */
export type ReviewTheme = "dawn" | "moon";

/**
 * A stored choice wins. Without one, including when the browser denies
 * storage, Review follows the operating system's color scheme.
 */
export function readInitialTheme(): ReviewTheme {
  try {
    const stored = window.localStorage.getItem("artifact-review-theme");
    if (stored === "dawn" || stored === "moon") return stored;
  } catch {
    // Storage is unavailable; the system preference still applies.
  }
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "dawn" : "moon";
}

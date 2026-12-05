export class ThemeManager {
  constructor() {
    this.key = "mylife.theme";
  }

  init() {
    this.apply(this.get());
  }

  get() {
    return localStorage.getItem(this.key) || "system";
  }

  set(theme) {
    localStorage.setItem(this.key, theme);
    this.apply(theme);
  }

  apply(theme) {
    const resolved = theme === "system"
      ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
      : theme;
    document.documentElement.dataset.theme = resolved;
    document.dispatchEvent(new Event("mylife:theme-change"));
  }
}

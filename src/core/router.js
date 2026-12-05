export class Router {
  constructor({ onRoute, onError = console.error }) {
    this.onRoute = onRoute;
    this.onError = onError;
    this.currentPath = "";
    window.addEventListener("popstate", () => this.resolve(false));
  }

  navigate(path) {
    if (window.location.pathname !== path) window.history.pushState({}, "", path);
    this.resolve(false);
  }

  resolve(updateTitle = true) {
    const path = window.location.pathname === "/index.html" ? "/" : window.location.pathname;
    this.currentPath = path;
    Promise.resolve(this.onRoute(path)).catch(this.onError);
    if (updateTitle) document.title = "MyLife";
  }
}

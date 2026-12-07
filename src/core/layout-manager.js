export class LayoutManager {
  constructor(registry, onNavigate, themeManager, notifications) {
    this.registry = registry;
    this.onNavigate = onNavigate;
    this.themeManager = themeManager;
    this.notifications = notifications;
  }

  render(shellContainer) {
    shellContainer.innerHTML = `
      <aside class="sidebar" id="sidebar">
        <button class="brand" data-route="/" aria-label="Trang chủ">
          <span class="brand-mark">M</span><span class="brand-name">MyLife</span>
        </button>
        <nav class="sidebar-nav" id="sidebarNav"></nav>
        <button class="sidebar-settings" data-route="/settings"><i data-lucide="settings"></i><span>Cài đặt</span></button>
      </aside>
      <div class="app-shell">
        <header class="topbar">
          <button class="icon-button mobile-menu" id="menuButton" aria-label="Mở menu"><i data-lucide="menu"></i></button>
          <div class="breadcrumb" id="breadcrumb">Trang chủ</div>
          <div class="topbar-actions">
            <button class="icon-button" id="themeButton" aria-label="Đổi chế độ"><i data-lucide="sun"></i></button>
            <button class="account-button" id="accountButton" aria-label="Hồ sơ cá nhân"></button>
            <button class="button account-logout" id="logoutButton">Đăng xuất</button>
          </div>
        </header>
        <main class="main-content" id="mainContent"></main>
        <footer class="app-footer">
          <div class="app-footer-inner">
            <span>© ${new Date().getFullYear()} MyLife. Bảo lưu mọi quyền.</span>
            <span>Phiên bản 1.1.0</span>
          </div>
        </footer>
      </div>
      <div class="sidebar-overlay" id="sidebarOverlay"></div>`;

    this.renderNavigation();
    shellContainer.querySelectorAll(".brand, .sidebar-settings").forEach((element) => {
      element.addEventListener("click", () => this.onNavigate(element.dataset.route));
    });
    const sidebar = shellContainer.querySelector("#sidebar");
    const overlay = shellContainer.querySelector("#sidebarOverlay");
    shellContainer.querySelector("#menuButton").addEventListener("click", () => {
      sidebar.classList.toggle("open");
      overlay.classList.toggle("open");
    });
    overlay.addEventListener("click", () => {
      sidebar.classList.remove("open");
      overlay.classList.remove("open");
    });
    shellContainer.querySelector("#themeButton").addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
      this.themeManager.set(next);
      this.updateThemeIcon();
    });
    shellContainer.querySelector("#accountButton").addEventListener("click", () => this.onProfile?.());
    shellContainer.querySelector("#logoutButton").addEventListener("click", () => this.onLogout?.());
    this.updateThemeIcon();
  }

  setUser(user, onProfile, onLogout) {
    this.onProfile = onProfile;
    this.onLogout = onLogout;
    const button = document.getElementById("accountButton");
    if (!button || !user) return;
    const avatar = user.avatar
      ? `<img src="${user.avatar}" alt="">`
      : `<span>${String(user.username || "?").slice(0, 1).toUpperCase()}</span>`;
    button.innerHTML = `${avatar}<span class="account-name">${this.escapeHtml(user.username)}</span>`;
    button.title = user.email;
    if (window.lucide) window.lucide.createIcons();
  }

  escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    }[char]));
  }

  renderNavigation() {
    const nav = document.getElementById("sidebarNav");
    nav.innerHTML = `
      <button class="nav-item" data-route="/"><i data-lucide="layout-dashboard"></i><span>Tổng quan</span></button>
      <button class="nav-item" data-route="/network"><i data-lucide="wifi"></i><span>Mạng nội bộ</span></button>
      ${this.registry.getEnabled().map((module) => `
        <button class="nav-item" data-route="${module.route}"><i data-lucide="${module.icon}"></i><span>${module.name}</span></button>
      `).join("")}`;
    nav.querySelectorAll("[data-route]").forEach((element) => {
      element.addEventListener("click", () => this.onNavigate(element.dataset.route));
    });
    if (window.lucide) window.lucide.createIcons();
  }

  setActive(path) {
    document.querySelectorAll(".nav-item").forEach((item) => {
      item.classList.toggle("active", item.dataset.route === path);
    });
    const module = this.registry.getAll().find((item) => item.route === path);
    const pageTitle = {
      "/": "Trang chủ",
      "/network": "Mạng nội bộ",
      "/settings": "Cài đặt",
      "/profile": "Hồ sơ cá nhân",
    }[path];
    document.getElementById("breadcrumb").textContent = pageTitle || module?.name || "Không tìm thấy";
    document.getElementById("sidebar")?.classList.remove("open");
    document.getElementById("sidebarOverlay")?.classList.remove("open");
  }

  updateThemeIcon() {
    const button = document.getElementById("themeButton");
    if (button) button.innerHTML = `<i data-lucide="${document.documentElement.dataset.theme === "dark" ? "moon" : "sun"}"></i>`;
    if (window.lucide) window.lucide.createIcons();
  }

  getMainContainer() {
    return document.getElementById("mainContent");
  }
}

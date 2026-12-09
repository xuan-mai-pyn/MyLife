import { ModuleRegistry } from "./module-registry.js";
import { ModuleManager } from "./module-manager.js";
import { Router } from "./router.js";
import { LayoutManager } from "./layout-manager.js";
import { ThemeManager } from "./theme-manager.js";
import { SettingsManager } from "./settings-manager.js";
import { EventBus } from "./event-bus.js";
import { StorageService } from "../shared/services/storage.js";
import { NotificationService } from "../shared/services/notification.js";
import { ApiClient } from "../shared/services/api.js";
import { renderAuthView } from "./auth-view.js";

export class MyLifeApp {
  constructor(root) {
    this.root = root;
    this.registry = new ModuleRegistry();
    this.eventBus = new EventBus();
    this.notifications = new NotificationService();
    this.theme = new ThemeManager();
    this.user = null;
    this.shellReady = false;
    this.api = new ApiClient({ onUnauthorized: () => this.handleUnauthorized() });
    this.storage = new StorageService(this.api);
    this.settings = null;
    this.layout = null;
    this.moduleManager = null;
  }

  async init() {
    this.notifications.init();
    this.theme.init();
    this.settings = new SettingsManager(this.storage, this.notifications);
    this.registerDefaultModules();
    await this.api.init();
    this.router = new Router({
      onRoute: (path) => this.handleRoute(path),
      onError: (error) => {
        if (error.status === 401 && !this.user) return;
        console.error("Không thể mở trang", error);
        this.notifications.error(error.message || "Không thể mở trang.");
      }
    });
    try {
      const result = await this.api.get("/api/auth/me", { publicRequest: true });
      this.user = result.user;
      await this.activateAccount(result.user);
    } catch (error) {
      if (error.status !== 401) throw error;
    }
    this.router.resolve();
  }

  async activateAccount(user) {
    this.user = user;
    await this.storage.init();
    try {
      const migration = await this.storage.migrateLegacy();
      if (migration.imported) this.notifications.success(`Đã chuyển ${migration.imported} bản ghi dữ liệu cũ vào tài khoản.`);
    } catch (error) {
      if (error.code === "migration_claimed") {
        localStorage.setItem("mylife.legacyMigrationBlocked", "true");
        this.notifications.error("Dữ liệu cũ trên trình duyệt đã được gắn với tài khoản khác. Dữ liệu cũ vẫn được giữ nguyên.");
      } else {
        this.notifications.error(`Không thể chuyển dữ liệu cũ: ${error.message}`);
      }
    }
    this.setupShell();
  }

  setupShell() {
    if (!this.shellReady) {
      this.layout = new LayoutManager(
        this.registry,
        (path) => this.router.navigate(path),
        this.theme,
        this.notifications
      );
      this.layout.render(this.root);
      this.moduleManager = new ModuleManager(this.createContext());
      this.shellReady = true;
    }
    this.layout.setUser(this.user, () => this.router.navigate("/profile"), () => this.logout());
  }

  handleUnauthorized() {
    if (!this.user || this.handlingUnauthorized) return;
    this.handlingUnauthorized = true;
    this.user = null;
    this.moduleManager?.deactivate();
    this.shellReady = false;
    this.router?.navigate("/login");
    this.notifications.info("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
    this.handlingUnauthorized = false;
  }

  async logout() {
    try {
      await this.api.post("/api/auth/logout", {}, { publicRequest: true });
    } catch (error) {
      this.notifications.error(error.message);
    }
    this.user = null;
    this.moduleManager?.deactivate();
    this.shellReady = false;
    this.router.navigate("/login");
  }

  registerDefaultModules() {
    this.registry.register({
      id: "finance", name: "Tài chính", description: "Quản lý thu chi, ngân sách và thống kê",
      icon: "wallet-cards", route: "/finance", version: "1.0.0",
      entryPoint: new URL("../modules/finance/index.js", import.meta.url).href
    });
    this.registry.register({
      id: "student", name: "Học tập", description: "Lịch học, môn học, bài tập và kỳ thi",
      icon: "graduation-cap", route: "/student", version: "1.0.0",
      entryPoint: new URL("../modules/student/index.js", import.meta.url).href
    });
    this.registry.register({
      id: "productivity", name: "Năng suất", description: "Công việc, thói quen, Pomodoro và ghi chú",
      icon: "circle-check-big", route: "/productivity", version: "1.0.0",
      entryPoint: new URL("../modules/productivity/index.js", import.meta.url).href
    });
    this.registry.getAll().forEach((module) => {
      const saved = localStorage.getItem(`mylife.module.${module.id}`);
      if (saved !== null) module.enabled = saved === "true";
    });
  }

  createContext() {
    return {
      app: this,
      registry: this.registry,
      storage: this.storage,
      eventBus: this.eventBus,
      api: this.api,
      user: this.user,
      notifications: this.notifications,
      theme: this.theme,
      settings: this.settings
    };
  }

  async handleRoute(path) {
    const publicRoutes = ["/login", "/register", "/forgot-password", "/reset-password", "/verify-email"];
    if (!this.user) {
      this.moduleManager?.deactivate();
      this.shellReady = false;
      if (!publicRoutes.includes(path)) {
        this.router.currentPath = "/login";
        window.history.replaceState({}, "", "/login");
        path = "/login";
      }
      await renderAuthView(this.root, path, this.api, async (user) => {
        await this.activateAccount(user);
        this.router.navigate("/");
      });
      return;
    }
    if (path === "/verify-email" || path === "/reset-password") {
      await renderAuthView(this.root, path, this.api, async () => {});
      return;
    }
    if (["/login", "/register", "/forgot-password"].includes(path)) {
      this.router.currentPath = "/";
      window.history.replaceState({}, "", "/");
      path = "/";
    }
    this.setupShell();
    this.layout.setActive(path);
    const container = this.layout.getMainContainer();
    if (path !== "/" && this.clockTimer) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    if (path === "/") {
      this.moduleManager.deactivate();
      await this.renderDashboard(container);
      return;
    }
    if (path === "/settings") {
      this.moduleManager.deactivate();
      await this.renderSettings(container);
      return;
    }
    if (path === "/network") {
      this.moduleManager.deactivate();
      await this.renderNetworkDashboard(container);
      return;
    }
    if (path === "/profile") {
      this.moduleManager.deactivate();
      await this.renderProfile(container);
      return;
    }
    const module = this.registry.getAll().find((item) => item.route === path);
    if (!module) {
      container.innerHTML = '<section class="empty-route"><h1>404</h1><p>Không tìm thấy trang này.</p><button class="button primary" data-home>Về trang chủ</button></section>';
      container.querySelector("[data-home]").addEventListener("click", () => this.router.navigate("/"));
      return;
    }
    if (!module.enabled) {
      container.innerHTML = '<section class="empty-route"><h1>Module đã tắt</h1><p>Hãy bật lại module trong phần Cài đặt.</p></section>';
      return;
    }
    await this.moduleManager.activate(module, container);
  }

  async renderProfile(container) {
    const { user, pending_email: currentPendingEmail } = await this.api.get("/api/profile");
    this.user = user;
    this.layout.setUser(user, () => this.router.navigate("/profile"), () => this.logout());
    container.innerHTML = `
      <section class="page-header"><div><p class="eyebrow">Tài khoản</p><h1>Hồ sơ cá nhân</h1><p class="muted">Quản lý thông tin tài khoản và bảo mật</p></div></section>
      <div class="settings-grid">
        <section class="panel profile-panel"><h2>Thông tin cá nhân</h2>
          <div class="avatar-editor"><img id="profileAvatar" src="${user.avatar || ""}" alt="" ${user.avatar ? "" : "hidden"}><span id="avatarFallback" ${user.avatar ? "hidden" : ""}>${this.escapeHtml(user.username.slice(0, 1).toUpperCase())}</span><label class="button" for="avatarFile">Đổi ảnh</label><input id="avatarFile" type="file" accept="image/png,image/jpeg,image/webp" hidden></div>
          <form id="profileForm" class="auth-form">
            <label class="field"><span>Tên hiển thị</span><input name="username" maxlength="80" required value="${this.escapeHtml(user.username)}"></label>
            <label class="field"><span>Email</span><input name="email" type="email" maxlength="254" required value="${this.escapeHtml(user.email)}"></label>
            <p class="muted" id="pendingEmail"></p>
            <label class="field"><span>Ngày sinh</span><input name="birth_date" type="date" value="${this.escapeHtml(user.birth_date || "")}"></label>
            <label class="field"><span>Giới thiệu</span><textarea name="bio" maxlength="500">${this.escapeHtml(user.bio || "")}</textarea></label>
            <button class="button primary" type="submit">Lưu hồ sơ</button>
          </form>
        </section>
        <section class="panel"><h2>Đổi mật khẩu</h2>
          <form id="passwordForm" class="auth-form">
            <div class="auth-message" aria-live="polite" hidden></div>
            <label class="field"><span>Mật khẩu hiện tại</span><input name="current_password" type="password" autocomplete="current-password" required></label>
            <label class="field"><span>Mật khẩu mới</span><input name="password" type="password" autocomplete="new-password" minlength="12" required><small class="muted">Tối thiểu 12 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.</small></label>
            <label class="field"><span>Xác nhận mật khẩu mới</span><input name="confirm_password" type="password" autocomplete="new-password" minlength="12" required></label>
            <button class="button primary" type="submit">Cập nhật mật khẩu</button>
          </form>
        </section>
      </div>`;
    const profileForm = container.querySelector("#profileForm");
    if (currentPendingEmail) {
      container.querySelector("#pendingEmail").textContent = `Đang chờ xác thực email ${currentPendingEmail}. Email hiện tại vẫn được sử dụng cho đến khi xác thực.`;
    }
    profileForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(profileForm));
      try {
        const result = await this.api.put("/api/profile", values);
        this.user = result.user;
        this.layout.setUser(this.user, () => this.router.navigate("/profile"), () => this.logout());
        const pending = container.querySelector("#pendingEmail");
        pending.textContent = result.pending_email
          ? (result.email_sent
            ? `Đã gửi liên kết xác thực đến ${result.pending_email}. Email hiện tại sẽ được giữ nguyên cho đến khi xác thực.`
            : `Chưa gửi được email xác thực đến ${result.pending_email}. Hãy cấu hình SMTP rồi lưu lại để gửi lại liên kết.`)
          : "";
        this.notifications.success("Đã cập nhật hồ sơ.");
      } catch (error) {
        this.notifications.error(error.message);
      }
    });
    container.querySelector("#avatarFile").addEventListener("change", async (event) => {
      const file = event.target.files[0];
      if (!file) return;
      if (file.size > 1_048_576 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
        this.notifications.error("Chọn ảnh PNG, JPEG hoặc WebP có kích thước tối đa 1 MiB.");
        event.target.value = "";
        return;
      }
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const result = await this.api.post("/api/profile/avatar", { avatar: reader.result });
          this.user = result.user;
          this.layout.setUser(this.user, () => this.router.navigate("/profile"), () => this.logout());
          await this.renderProfile(container);
          this.notifications.success("Đã cập nhật ảnh đại diện.");
        } catch (error) {
          this.notifications.error(error.message);
        }
      };
      reader.onerror = () => this.notifications.error("Không thể đọc tệp ảnh.");
      reader.readAsDataURL(file);
    });
    const passwordForm = container.querySelector("#passwordForm");
    passwordForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(passwordForm));
      const message = passwordForm.querySelector(".auth-message");
      if (values.password !== values.confirm_password) {
        message.textContent = "Mật khẩu xác nhận không khớp.";
        message.className = "auth-message error";
        message.hidden = false;
        return;
      }
      try {
        await this.api.post("/api/auth/change-password", {
          current_password: values.current_password,
          password: values.password
        });
        passwordForm.reset();
        message.textContent = "Đã đổi mật khẩu. Các phiên đăng nhập khác đã bị đăng xuất.";
        message.className = "auth-message success";
        message.hidden = false;
      } catch (error) {
        message.textContent = error.message;
        message.className = "auth-message error";
        message.hidden = false;
      }
    });
  }

  escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
    }[char]));
  }

  async renderDashboard(container) {
    const recent = JSON.parse(localStorage.getItem("mylife.recent") || "[]");
    const now = new Date();
    const finance = await this.storage.getAll("finance");
    const student = await this.storage.getAll("student");
    const productivity = await this.storage.getAll("productivity");
    const transactions = finance.filter((item) => item.type === "transaction");
    const balance = transactions.reduce((sum, item) => sum + (item.txType === "income" ? item.amount : -item.amount), 0);
    container.innerHTML = `
      <section class="page-header dashboard-header">
        <div><p class="eyebrow">Bảng điều khiển</p><h1>Chào mừng trở lại</h1><p id="liveDate" class="muted"></p></div>
        <label class="search-box"><i data-lucide="search"></i><input id="moduleSearch" placeholder="Tìm kiếm module..." autocomplete="off"></label>
      </section>
      <section class="stats-grid">
        <article class="stat-card"><div class="stat-icon green"><i data-lucide="wallet"></i></div><div><span>Số dư</span><strong>${this.formatVnd(balance)}</strong></div></article>
        <article class="stat-card"><div class="stat-icon blue"><i data-lucide="book-open"></i></div><div><span>Môn học</span><strong>${student.filter((x) => x.type === "subject").length}</strong></div></article>
        <article class="stat-card"><div class="stat-icon orange"><i data-lucide="list-todo"></i></div><div><span>Công việc chờ</span><strong>${productivity.filter((x) => x.type === "task" && x.status !== "completed").length}</strong></div></article>
        <article class="stat-card"><div class="stat-icon purple"><i data-lucide="flame"></i></div><div><span>Thói quen</span><strong>${productivity.filter((x) => x.type === "habit").length}</strong></div></article>
      </section>
      <section class="section-heading"><div><h2>Ứng dụng của bạn</h2><p>Truy cập nhanh các không gian quản lý</p></div></section>
      <div class="module-grid" id="moduleGrid">${this.registry.getEnabled().map((module) => `
        <button class="module-card" data-module="${module.route}">
          <span class="module-icon ${module.id}"><i data-lucide="${module.icon}"></i></span>
          <span><strong>${module.name}</strong><small>${module.description}</small></span>
          <i class="module-arrow" data-lucide="arrow-up-right"></i>
        </button>`).join("")}</div>
      <section class="recent-section"><div class="section-heading"><div><h2>Sử dụng gần đây</h2><p>Các module bạn đã mở gần đây</p></div></div>
        <div class="recent-list">${recent.length ? recent.map((route) => {
          const module = this.registry.get(route);
          return module ? `<button class="recent-item" data-module="${module.route}"><i data-lucide="${module.icon}"></i><span>${module.name}</span></button>` : "";
        }).join("") : '<div class="muted">Chưa có module nào được truy cập.</div>'}</div>
      </section>`;

    const liveDate = container.querySelector("#liveDate");
    const updateClock = () => {
      liveDate.textContent = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date());
    };
    updateClock();
    this.clockTimer = setInterval(updateClock, 60000);

    container.querySelectorAll("[data-module]").forEach((card) => {
      card.addEventListener("click", () => {
        const route = card.dataset.module;
        const routeId = route.slice(1);
        const recentItems = [routeId, ...JSON.parse(localStorage.getItem("mylife.recent") || [])].filter((v, i, a) => a.indexOf(v) === i).slice(0, 5);
        localStorage.setItem("mylife.recent", JSON.stringify(recentItems));
        this.router.navigate(route);
      });
    });
    container.querySelector("#moduleSearch").addEventListener("input", (event) => {
      const term = event.target.value.toLowerCase();
      container.querySelectorAll(".module-card").forEach((card) => {
        card.hidden = !card.textContent.toLowerCase().includes(term);
      });
    });
  }

  formatVnd(value) {
    return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(value);
  }

  async renderSettings(container) {
    container.innerHTML = `
      <section class="page-header"><div><p class="eyebrow">Hệ thống</p><h1>Cài đặt</h1><p class="muted">Tùy chỉnh MyLife và quản lý dữ liệu</p></div></section>
      <div class="settings-grid">
        <section class="panel"><h2>Giao diện</h2><label class="field"><span>Chế độ hiển thị</span><select id="themeSelect"><option value="light">Sáng</option><option value="dark">Tối</option><option value="system">Theo hệ thống</option></select></label><p style="margin-top:16px"><button class="button" id="profileLink"><i data-lucide="user-round"></i> Hồ sơ & bảo mật</button></p></section>
        <section class="panel"><h2>Quản lý module</h2><div id="moduleSettings"></div></section>
        <section class="panel">
          <h2>Sao lưu và khôi phục</h2>
          <p class="muted">Tạo tệp SQLite riêng cho tài khoản này. Khi khôi phục, chỉ dữ liệu Finance, Student và Productivity của tài khoản hiện tại được thay thế.</p>
          <div class="button-row">
            <button class="button primary" id="backupButton"><i data-lucide="download"></i> Tạo bản sao lưu</button>
            <button class="button" id="restoreButton"><i data-lucide="upload"></i> Khôi phục bản sao lưu</button>
            <input type="file" id="restoreFile" accept=".sqlite3,.db,.json,application/vnd.sqlite3,application/json" hidden>
          </div>
          <p class="backup-status muted" id="backupStatus" role="status" aria-live="polite"></p>
        </section>
        <section class="panel danger-panel"><h2>Dữ liệu</h2><p>Xóa toàn bộ dữ liệu ứng dụng. Thao tác này không thể hoàn tác.</p><button class="button danger" id="clearButton"><i data-lucide="trash-2"></i> Xóa toàn bộ dữ liệu</button></section>
      </div>`;
    const themeSelect = container.querySelector("#themeSelect");
    themeSelect.value = this.theme.get();
    themeSelect.addEventListener("change", () => {
      this.theme.set(themeSelect.value);
      this.layout.updateThemeIcon();
    });
    container.querySelector("#profileLink").addEventListener("click", () => this.router.navigate("/profile"));
    const moduleSettings = container.querySelector("#moduleSettings");
    moduleSettings.innerHTML = this.registry.getAll().map((module) => `
      <label class="toggle-row"><span><strong>${module.name}</strong><small>${module.description}</small></span><input type="checkbox" data-enabled="${module.id}" ${module.enabled ? "checked" : ""}></label>`).join("");
    moduleSettings.querySelectorAll("[data-enabled]").forEach((toggle) => {
      toggle.addEventListener("change", () => {
        this.registry.setEnabled(toggle.dataset.enabled, toggle.checked);
        localStorage.setItem(`mylife.module.${toggle.dataset.enabled}`, String(toggle.checked));
        this.layout.renderNavigation();
        this.notifications.success(toggle.checked ? "Đã bật module" : "Đã tắt module");
      });
    });
    const backupButton = container.querySelector("#backupButton");
    const restoreButton = container.querySelector("#restoreButton");
    const backupStatus = container.querySelector("#backupStatus");
    const setBackupBusy = (busy) => {
      backupButton.disabled = busy;
      restoreButton.disabled = busy;
    };
    backupButton.addEventListener("click", async () => {
      setBackupBusy(true);
      backupStatus.textContent = "Đang tạo bản sao lưu...";
      try {
        const created = await this.settings.exportAll();
        backupStatus.textContent = created ? "Đã tạo và tải bản sao lưu xuống thiết bị." : "Không thể tạo bản sao lưu. Vui lòng thử lại.";
        backupStatus.classList.toggle("success", created);
        backupStatus.classList.toggle("error", !created);
      } finally {
        setBackupBusy(false);
      }
    });
    const restoreFile = container.querySelector("#restoreFile");
    restoreButton.addEventListener("click", () => restoreFile.click());
    restoreFile.addEventListener("change", async () => {
      const file = restoreFile.files[0];
      if (!file) return;
      if (!window.confirm("Thao tác sẽ nhập dữ liệu từ tệp sao lưu vào tài khoản hiện tại. Với tệp SQLite, dữ liệu Finance, Student và Productivity hiện tại sẽ được thay thế. Không thể hoàn tác. Tiếp tục?")) {
        restoreFile.value = "";
        return;
      }
      setBackupBusy(true);
      backupStatus.textContent = "Đang kiểm tra và khôi phục bản sao lưu...";
      try {
        const restored = await this.settings.importAll(file);
        backupStatus.textContent = restored ? "Khôi phục dữ liệu thành công." : "Không thể khôi phục. Dữ liệu hiện tại vẫn được giữ nguyên.";
        backupStatus.classList.toggle("success", restored);
        backupStatus.classList.toggle("error", !restored);
      } finally {
        setBackupBusy(false);
        restoreFile.value = "";
      }
    });
    container.querySelector("#clearButton").addEventListener("click", () => this.confirmClear(container));
  }

  async renderNetworkDashboard(container) {
    const renderStatus = (state) => {
      const online = state.status === "online";
      const lanOnline = state.lan_status === "online" && Boolean(state.lan_url);
      const accessUrl = state.lan_url || "";
      container.innerHTML = `
        <section class="page-header"><div><p class="eyebrow">Kết nối</p><h1>Máy chủ mạng nội bộ</h1><p class="muted">Truy cập MyLife trên các thiết bị cùng Wi-Fi.</p></div></section>
        <div class="network-grid">
          <section class="panel network-status-panel">
            <h2>Trạng thái máy chủ</h2>
            <p class="network-status ${online ? "online" : "offline"}"><span></span>${online ? "ONLINE" : "OFFLINE"}</p>
            <dl class="network-details">
              <div><dt>Trạng thái LAN</dt><dd>${lanOnline ? "ONLINE" : "OFFLINE"}</dd></div>
              <div><dt>Địa chỉ LAN</dt><dd>${this.escapeHtml(state.lan_ip || "Chưa tìm thấy")}</dd></div>
              <div><dt>Cổng</dt><dd>${this.escapeHtml(state.port ?? "—")}</dd></div>
              <div><dt>Truy cập trên máy chủ</dt><dd>${this.escapeHtml(state.local_url || "Không khả dụng")}</dd></div>
            </dl>
            ${state.error ? `<p class="auth-message error" role="status">${this.escapeHtml(state.error)}</p>` : ""}
            <div class="network-actions">
              <button class="button primary" id="copyNetworkUrl" ${lanOnline ? "" : "disabled"}><i data-lucide="copy"></i> Sao chép URL</button>
              <button class="button" id="refreshNetworkQr"><i data-lucide="refresh-cw"></i> Làm mới QR</button>
            </div>
            <label class="field network-url-field"><span>Địa chỉ để nhập thủ công</span><input id="networkAccessUrl" readonly value="${this.escapeHtml(accessUrl)}" placeholder="Chưa có địa chỉ LAN"></label>
          </section>
          <section class="panel network-qr-panel">
            <h2>Quét bằng điện thoại</h2>
            <div class="network-qr" id="networkQr" aria-live="polite"></div>
            <p class="muted">Quét QR khi thiết bị đang kết nối cùng mạng Wi-Fi với máy chủ.</p>
          </section>
        </div>
        <section class="panel network-info-panel">
          <h2>Thiết bị truy cập</h2>
          <p>MyLife hiện không theo dõi danh sách thiết bị đang kết nối; không có số lượng thiết bị giả lập.</p>
          <h2>Giới hạn bảo mật</h2>
          <p>Kết nối LAN hiện dùng HTTP, không mã hóa mật khẩu hoặc session trên đường truyền. Chỉ sử dụng trên mạng riêng đáng tin cậy, không dùng Wi-Fi công cộng. Không mở port trên router hoặc bật port forwarding.</p>
          <p class="muted">Start/Stop máy chủ được thực hiện trong terminal trên máy chủ; trang này không thể dừng chính máy chủ đang phục vụ nó.</p>
        </section>`;

      const qrContainer = container.querySelector("#networkQr");
      if (lanOnline && typeof window.qrcode === "function") {
        const qr = window.qrcode(0, "M");
        qr.addData(accessUrl);
        qr.make();
        qrContainer.innerHTML = qr.createSvgTag(5, 2, "Mã QR truy cập MyLife qua mạng LAN");
        qrContainer.querySelector("svg")?.setAttribute("role", "img");
      } else {
        qrContainer.textContent = lanOnline
          ? "Không thể tải bộ tạo QR cục bộ. Hãy dùng địa chỉ ở trên."
          : "QR sẽ xuất hiện khi máy chủ tìm thấy địa chỉ IPv4 nội bộ.";
      }

      if (window.lucide) window.lucide.createIcons();
      container.querySelector("#refreshNetworkQr").addEventListener("click", async () => {
        const button = container.querySelector("#refreshNetworkQr");
        button.disabled = true;
        try {
          renderStatus(await this.api.post("/api/server/refresh", {}));
        } catch (error) {
          this.notifications.error(error.message || "Không thể làm mới địa chỉ mạng.");
        }
      });
      container.querySelector("#copyNetworkUrl").addEventListener("click", async () => {
        if (!accessUrl) return;
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(accessUrl);
          } else {
            const field = container.querySelector("#networkAccessUrl");
            field.focus();
            field.select();
            if (!document.execCommand("copy")) throw new Error("Trình duyệt không hỗ trợ sao chép.");
          }
          this.notifications.success("Đã sao chép địa chỉ MyLife.");
        } catch (error) {
          this.notifications.error(error.message || "Không thể sao chép địa chỉ.");
        }
      });
    };

    try {
      renderStatus(await this.api.get("/api/server/status"));
    } catch (error) {
      container.innerHTML = `<section class="page-header"><div><p class="eyebrow">Kết nối</p><h1>Máy chủ mạng nội bộ</h1><p class="auth-message error" role="alert">${this.escapeHtml(error.message || "Không thể tải trạng thái máy chủ.")}</p></div></section>`;
    }
  }

  confirmClear(container) {
    if (!confirm("Bạn có chắc muốn xóa toàn bộ dữ liệu MyLife?")) return;
    this.settings.clearAll().then(() => {
      this.notifications.success("Đã xóa toàn bộ dữ liệu");
      location.reload();
    });
  }
}

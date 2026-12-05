import { DateService } from "../../shared/services/date.js";
import { ExportService } from "../../shared/services/export.js";

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
}[char]));

const money = (value) => new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(value || 0);

const FinanceModule = {
  context: null,
  container: null,
  tab: "dashboard",
  charts: [],

  async init(context) {
    this.context = context;
    await this.seedCategories();
  },

  async seedCategories() {
    const records = await this.context.storage.getAll("finance");
    if (!records.some((item) => item.type === "category")) {
      const defaults = [
        ["Ăn uống", "utensils", "#b9878d", "expense"],
        ["Di chuyển", "bus", "#b58b50", "expense"],
        ["Mua sắm", "shopping-bag", "#8875a8", "expense"],
        ["Giải trí", "gamepad-2", "#b07895", "expense"],
        ["Lương", "briefcase-business", "#6c9878", "income"],
        ["Đầu tư", "chart-no-axes-combined", "#6e89b4", "income"]
      ];
      for (const [name, icon, color, txType] of defaults) {
        await this.context.storage.put("finance", { id: crypto.randomUUID(), type: "category", name, icon, color, txType });
      }
    }
  },

  async render(container) {
    this.container = container;
    this.themeChangeHandler = () => {
      if (this.tab === "dashboard" || this.tab === "statistics") {
        this.switchTab(this.tab).catch((error) => this.context.notifications.error(error.message || "Không thể cập nhật biểu đồ."));
      }
    };
    document.addEventListener("mylife:theme-change", this.themeChangeHandler);
    container.innerHTML = `
      <section class="page-header"><div><p class="eyebrow">Tài chính</p><h1>Quản lý tài chính</h1><p class="muted">Theo dõi thu chi và ngân sách cá nhân</p></div></section>
      <nav class="module-tabs">
        ${this.tabButton("dashboard", "Tổng quan")}
        ${this.tabButton("transactions", "Giao dịch")}
        ${this.tabButton("categories", "Danh mục")}
        ${this.tabButton("budgets", "Ngân sách")}
        ${this.tabButton("statistics", "Thống kê")}
      </nav>
      <div id="financeContent"></div>`;
    container.querySelectorAll("[data-tab]").forEach((button) => {
      button.addEventListener("click", () => this.switchTab(button.dataset.tab));
    });
    await this.switchTab(this.tab);
  },

  tabButton(id, label) {
    return `<button class="module-tab ${this.tab === id ? "active" : ""}" data-tab="${id}">${label}</button>`;
  },

  async switchTab(tab) {
    this.tab = tab;
    this.container.querySelectorAll("[data-tab]").forEach((button) => button.classList.toggle("active", button.dataset.tab === tab));
    this.destroyCharts();
    const content = this.container.querySelector("#financeContent");
    if (tab === "dashboard") await this.renderDashboard(content);
    if (tab === "transactions") await this.renderTransactions(content);
    if (tab === "categories") await this.renderCategories(content);
    if (tab === "budgets") await this.renderBudgets(content);
    if (tab === "statistics") await this.renderStatistics(content);
  },

  destroyCharts() {
    this.charts.forEach((chart) => chart.destroy());
    this.charts = [];
  },

  async get(type) {
    return (await this.context.storage.getAll("finance")).filter((item) => item.type === type);
  },

  async renderDashboard(content) {
    const transactions = await this.get("transaction");
    const budgets = await this.get("budget");
    const income = transactions.filter((item) => item.txType === "income").reduce((sum, item) => sum + Number(item.amount), 0);
    const expense = transactions.filter((item) => item.txType === "expense").reduce((sum, item) => sum + Number(item.amount), 0);
    const monthExpense = this.monthValue(transactions, "expense");
    content.innerHTML = `
      <section class="stats-grid">
        <article class="stat-card"><div class="stat-icon green"><i data-lucide="trending-up"></i></div><div><span>Tổng thu nhập</span><strong>${money(income)}</strong></div></article>
        <article class="stat-card"><div class="stat-icon orange"><i data-lucide="trending-down"></i></div><div><span>Tổng chi tiêu</span><strong>${money(expense)}</strong></div></article>
        <article class="stat-card"><div class="stat-icon blue"><i data-lucide="wallet"></i></div><div><span>Số dư hiện tại</span><strong>${money(income - expense)}</strong></div></article>
        <article class="stat-card"><div class="stat-icon purple"><i data-lucide="calendar-range"></i></div><div><span>Chi tháng này</span><strong>${money(monthExpense)}</strong></div></article>
      </section>
      <section class="section-heading"><div><h2>Biểu đồ tài chính</h2><p>Thống kê theo tháng</p></div></section>
      <div class="card-grid">
        <article class="content-card chart-card"><h3>Thu nhập và chi tiêu</h3><canvas id="financeLineChart"></canvas></article>
        <article class="content-card chart-card"><h3>Chi tiêu theo danh mục</h3><canvas id="financeCategoryChart"></canvas></article>
      </div>
      <section class="section-heading"><div><h2>Giao dịch gần đây</h2></div><button class="button" data-go-transactions>Xem tất cả</button></section>
      ${this.transactionTable(transactions.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8), false)}`;
    content.querySelector("[data-go-transactions]").addEventListener("click", () => this.switchTab("transactions"));
    this.renderCharts(transactions);
    this.refreshIcons();
  },

  monthValue(transactions, txType) {
    const month = new Date().toISOString().slice(0, 7);
    return transactions.filter((item) => item.txType === txType && item.date?.startsWith(month)).reduce((sum, item) => sum + Number(item.amount), 0);
  },

  renderCharts(transactions) {
    if (!window.Chart) return;
    const theme = this.chartTheme();
    const labels = [...new Set(transactions.map((item) => item.date?.slice(0, 7)).filter(Boolean))].sort().slice(-6);
    if (!labels.length) labels.push(new Date().toISOString().slice(0, 7));
    const income = labels.map((month) => transactions.filter((item) => item.txType === "income" && item.date?.startsWith(month)).reduce((s, item) => s + Number(item.amount), 0));
    const expense = labels.map((month) => transactions.filter((item) => item.txType === "expense" && item.date?.startsWith(month)).reduce((s, item) => s + Number(item.amount), 0));
    this.charts.push(new Chart(document.getElementById("financeLineChart"), { type: "bar", data: { labels, datasets: [{ label: "Thu", data: income, backgroundColor: theme.success, borderColor: theme.successInk, borderWidth: 1, borderRadius: 7 }, { label: "Chi", data: expense, backgroundColor: theme.warning, borderColor: theme.warningInk, borderWidth: 1, borderRadius: 7 }] }, options: this.chartOptions() }));
    const categories = {};
    transactions.filter((item) => item.txType === "expense").forEach((item) => { categories[item.category || "Khác"] = (categories[item.category || "Khác"] || 0) + Number(item.amount); });
    this.charts.push(new Chart(document.getElementById("financeCategoryChart"), { type: "doughnut", data: { labels: Object.keys(categories), datasets: [{ data: Object.values(categories), backgroundColor: [theme.primary, theme.pink, theme.warning, theme.success, theme.secondary, theme.mint], borderColor: theme.surface, borderWidth: 2 }] }, options: this.chartOptions(false) }));
  },

  chartTheme() {
    const styles = getComputedStyle(document.documentElement);
    const color = (name) => styles.getPropertyValue(name).trim();
    return {
      text: color("--text"),
      muted: color("--muted"),
      border: color("--border"),
      surface: color("--surface"),
      tooltipBackground: color("--tooltip-bg"),
      primary: color("--primary"),
      secondary: color("--secondary"),
      success: color("--success"),
      successInk: color("--success-ink"),
      warning: color("--warning"),
      warningInk: color("--warning-ink"),
      pink: color("--pink"),
      mint: color("--mint")
    };
  },

  chartOptions(cartesian = true) {
    const theme = this.chartTheme();
    const options = {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: { color: theme.text } },
        tooltip: {
          backgroundColor: theme.tooltipBackground,
          titleColor: theme.text,
          bodyColor: theme.text,
          borderColor: theme.border,
          borderWidth: 1,
          padding: 10,
          caretPadding: 6
        }
      }
    };
    if (cartesian) {
      options.scales = {
        x: { ticks: { color: theme.muted }, grid: { color: theme.border } },
        y: { ticks: { color: theme.muted }, grid: { color: theme.border } }
      };
    }
    return options;
  },

  transactionTable(transactions, actions = true) {
    if (!transactions.length) return '<div class="empty-state"><i data-lucide="receipt-text"></i><p>Chưa có giao dịch nào.</p></div>';
    return `<div class="panel table-wrap"><table class="data-table"><thead><tr><th>Giao dịch</th><th>Danh mục</th><th>Ngày</th><th>Loại</th><th>Số tiền</th>${actions ? "<th></th>" : ""}</tr></thead><tbody>
      ${transactions.map((item) => `<tr><td><strong>${escapeHtml(item.title)}</strong>${item.note ? `<br><small class="muted">${escapeHtml(item.note)}</small>` : ""}</td><td>${escapeHtml(item.category)}</td><td>${DateService.format(item.date)}</td><td><span class="badge ${item.txType === "income" ? "success" : "warning"}">${item.txType === "income" ? "Thu" : "Chi"}</span></td><td><strong>${item.txType === "income" ? "+" : "-"}${money(item.amount)}</strong></td>${actions ? `<td><button class="mini-button" data-edit="${item.id}" title="Sửa"><i data-lucide="pencil"></i></button> <button class="mini-button danger" data-delete="${item.id}" title="Xóa"><i data-lucide="trash-2"></i></button></td>` : ""}</tr>`).join("")}
    </tbody></table></div>`;
  },

  async renderTransactions(content) {
    const [transactions, categories] = await Promise.all([this.get("transaction"), this.get("category")]);
    content.innerHTML = `
      <div class="toolbar"><div><h2>Giao dịch</h2><p class="muted">Quản lý các khoản thu chi</p></div><div class="toolbar-actions"><button class="button" id="exportCsv"><i data-lucide="sheet"></i> Xuất CSV</button><button class="button" id="exportJson"><i data-lucide="braces"></i> Xuất JSON</button><button class="button primary" id="addTransaction"><i data-lucide="plus"></i> Thêm giao dịch</button></div></div>
      <div class="filter-row"><input id="txSearch" placeholder="Tìm giao dịch..."><input id="txDate" type="date"><select id="txType"><option value="">Tất cả loại</option><option value="income">Thu nhập</option><option value="expense">Chi tiêu</option></select><select id="txCategory"><option value="">Tất cả danh mục</option>${categories.map((item) => `<option value="${escapeHtml(item.name)}">${escapeHtml(item.name)}</option>`).join("")}</select></div>
      <div id="transactionList"></div>`;
    const list = content.querySelector("#transactionList");
    const draw = () => {
      const search = content.querySelector("#txSearch").value.toLowerCase();
      const date = content.querySelector("#txDate").value;
      const type = content.querySelector("#txType").value;
      const category = content.querySelector("#txCategory").value;
      const filtered = transactions.filter((item) =>
        (!search || item.title.toLowerCase().includes(search) || item.note?.toLowerCase().includes(search)) &&
        (!date || item.date === date) && (!type || item.txType === type) && (!category || item.category === category)
      ).sort((a, b) => b.date.localeCompare(a.date));
      list.innerHTML = this.transactionTable(filtered);
      list.querySelectorAll("[data-edit]").forEach((button) => button.addEventListener("click", () => this.openTransaction(categories, transactions.find((item) => item.id === button.dataset.edit))));
      list.querySelectorAll("[data-delete]").forEach((button) => button.addEventListener("click", () => this.deleteRecord("transaction", button.dataset.delete)));
      this.refreshIcons();
    };
    content.querySelectorAll(".filter-row input, .filter-row select").forEach((element) => element.addEventListener("input", draw));
    content.querySelector("#addTransaction").addEventListener("click", () => this.openTransaction(categories));
    content.querySelector("#exportCsv").addEventListener("click", () => ExportService.downloadCsv("mylife-giao-dich.csv", transactions));
    content.querySelector("#exportJson").addEventListener("click", () => ExportService.downloadJson("mylife-giao-dich.json", transactions));
    draw();
  },

  openTransaction(categories, transaction = null) {
    const modal = this.modal(transaction ? "Sửa giao dịch" : "Thêm giao dịch", `
      <div class="form-grid">
        <label class="field"><span>Tên giao dịch</span><input id="txTitle" required value="${escapeHtml(transaction?.title || "")}" placeholder="Ví dụ: Đi siêu thị"></label>
        <label class="field"><span>Số tiền (VND)</span><input id="txAmount" type="number" min="0" required value="${transaction?.amount || ""}"></label>
        <label class="field"><span>Loại</span><select id="txModalType"><option value="expense" ${transaction?.txType !== "income" ? "selected" : ""}>Chi tiêu</option><option value="income" ${transaction?.txType === "income" ? "selected" : ""}>Thu nhập</option></select></label>
        <label class="field"><span>Danh mục</span><select id="txModalCategory">${categories.map((item) => `<option ${item.name === transaction?.category ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}</select></label>
        <label class="field"><span>Ngày</span><input id="txModalDate" type="date" required value="${transaction?.date || DateService.dateInput()}"></label>
        <label class="field"><span>Ghi chú</span><input id="txModalNote" value="${escapeHtml(transaction?.note || "")}"></label>
      </div>`);
    modal.querySelector("[data-save]").addEventListener("click", async () => {
      const title = modal.querySelector("#txTitle").value.trim();
      const amount = Number(modal.querySelector("#txAmount").value);
      if (!title || !Number.isFinite(amount) || amount < 0) return this.context.notifications.error("Vui lòng nhập tên và số tiền hợp lệ");
      const record = {
        id: transaction?.id || crypto.randomUUID(), type: "transaction",
        title, amount, txType: modal.querySelector("#txModalType").value,
        category: modal.querySelector("#txModalCategory").value,
        date: modal.querySelector("#txModalDate").value,
        note: modal.querySelector("#txModalNote").value,
        createdAt: transaction?.createdAt || new Date().toISOString()
      };
      await this.context.storage.put("finance", record);
      modal.remove();
      this.context.notifications.success(transaction ? "Đã cập nhật giao dịch" : "Đã thêm giao dịch");
      await this.switchTab("transactions");
    });
  },

  async renderCategories(content) {
    const categories = await this.get("category");
    content.innerHTML = `<div class="toolbar"><div><h2>Danh mục</h2><p class="muted">Phân loại thu chi của bạn</p></div><button class="button primary" id="addCategory"><i data-lucide="plus"></i> Thêm danh mục</button></div>
      <div class="card-grid">${categories.length ? categories.map((item) => `<article class="content-card"><div class="content-card-header"><div style="display:flex;align-items:center;gap:10px"><span class="stat-icon" style="background:${escapeHtml(item.color)}20;color:${escapeHtml(item.color)}"><i data-lucide="${escapeHtml(item.icon)}"></i></span><div><h3>${escapeHtml(item.name)}</h3><span class="badge ${item.txType === "income" ? "success" : "warning"}">${item.txType === "income" ? "Thu nhập" : "Chi tiêu"}</span></div></div><div class="content-card-actions"><button class="mini-button" data-edit="${item.id}"><i data-lucide="pencil"></i></button><button class="mini-button danger" data-delete="${item.id}"><i data-lucide="trash-2"></i></button></div></div></article>`).join("") : '<div class="empty-state"><p>Chưa có danh mục.</p></div>'}</div>`;
    content.querySelector("#addCategory").addEventListener("click", () => this.openCategory());
    content.querySelectorAll("[data-edit]").forEach((button) => button.addEventListener("click", () => this.openCategory(categories.find((item) => item.id === button.dataset.edit))));
    content.querySelectorAll("[data-delete]").forEach((button) => button.addEventListener("click", () => this.deleteRecord("category", button.dataset.delete)));
    this.refreshIcons();
  },

  openCategory(category = null) {
    const modal = this.modal(category ? "Sửa danh mục" : "Thêm danh mục", `
      <div class="form-grid">
        <label class="field"><span>Tên danh mục</span><input id="categoryName" required value="${escapeHtml(category?.name || "")}"></label>
        <label class="field"><span>Màu</span><input id="categoryColor" type="color" value="${category?.color || "#c8b6e2"}"></label>
        <label class="field"><span>Biểu tượng</span><input id="categoryIcon" value="${escapeHtml(category?.icon || "tag")}"></label>
        <label class="field"><span>Loại</span><select id="categoryType"><option value="expense" ${category?.txType !== "income" ? "selected" : ""}>Chi tiêu</option><option value="income" ${category?.txType === "income" ? "selected" : ""}>Thu nhập</option></select></label>
      </div>`);
    modal.querySelector("[data-save]").addEventListener("click", async () => {
      const name = modal.querySelector("#categoryName").value.trim();
      if (!name) return this.context.notifications.error("Vui lòng nhập tên danh mục");
      await this.context.storage.put("finance", { id: category?.id || crypto.randomUUID(), type: "category", name, color: modal.querySelector("#categoryColor").value, icon: modal.querySelector("#categoryIcon").value.trim() || "tag", txType: modal.querySelector("#categoryType").value });
      modal.remove();
      this.context.notifications.success(category ? "Đã cập nhật danh mục" : "Đã thêm danh mục");
      await this.switchTab("categories");
    });
  },

  async renderBudgets(content) {
    const [budgets, categories] = await Promise.all([this.get("budget"), this.get("category")]);
    const transactions = await this.get("transaction");
    content.innerHTML = `<div class="toolbar"><div><h2>Ngân sách</h2><p class="muted">Giới hạn chi tiêu theo tháng và danh mục</p></div><button class="button primary" id="addBudget"><i data-lucide="plus"></i> Thêm ngân sách</button></div>
      <div class="card-grid">${budgets.length ? budgets.map((item) => {
        const spent = transactions.filter((tx) => tx.txType === "expense" && tx.category === item.category && (!item.month || tx.date.startsWith(item.month))).reduce((sum, tx) => sum + Number(tx.amount), 0);
        const percent = item.limit ? Math.min(100, spent / item.limit * 100) : 0;
        const remaining = item.limit - spent;
        return `<article class="content-card"><div class="content-card-header"><div><h3>${escapeHtml(item.category)}</h3><p class="muted">${escapeHtml(item.month)}</p></div><div class="content-card-actions"><button class="mini-button" data-edit="${item.id}"><i data-lucide="pencil"></i></button><button class="mini-button danger" data-delete="${item.id}"><i data-lucide="trash-2"></i></button></div></div><strong>${money(spent)} / ${money(item.limit)}</strong><div class="progress-track" style="margin:12px 0"><div class="progress-bar" style="width:${percent}%;background:${remaining < 0 ? "var(--danger-ink)" : "var(--primary-ink)"}"></div></div><span class="${remaining < 0 ? "badge danger" : "badge"}">${remaining < 0 ? `Vượt ${money(Math.abs(remaining))}` : `Còn ${money(remaining)}`}</span></article>`;
      }).join("") : '<div class="empty-state"><i data-lucide="piggy-bank"></i><p>Chưa có ngân sách nào.</p></div>'}</div>`;
    content.querySelector("#addBudget").addEventListener("click", () => this.openBudget(categories));
    content.querySelectorAll("[data-edit]").forEach((button) => button.addEventListener("click", () => this.openBudget(categories, budgets.find((item) => item.id === button.dataset.edit))));
    content.querySelectorAll("[data-delete]").forEach((button) => button.addEventListener("click", () => this.deleteRecord("budget", button.dataset.delete)));
    this.refreshIcons();
  },

  openBudget(categories, budget = null) {
    const expenseCategories = categories.filter((item) => item.txType === "expense");
    const modal = this.modal(budget ? "Sửa ngân sách" : "Thêm ngân sách", `
      <div class="form-grid">
        <label class="field"><span>Danh mục</span><select id="budgetCategory">${expenseCategories.map((item) => `<option ${item.name === budget?.category ? "selected" : ""}>${escapeHtml(item.name)}</option>`).join("")}</select></label>
        <label class="field"><span>Tháng</span><input id="budgetMonth" type="month" required value="${budget?.month || new Date().toISOString().slice(0, 7)}"></label>
        <label class="field full"><span>Hạn mức (VND)</span><input id="budgetLimit" type="number" min="0" required value="${budget?.limit || ""}"></label>
      </div>`);
    modal.querySelector("[data-save]").addEventListener("click", async () => {
      const limit = Number(modal.querySelector("#budgetLimit").value);
      if (!limit || limit < 0) return this.context.notifications.error("Vui lòng nhập hạn mức hợp lệ");
      await this.context.storage.put("finance", { id: budget?.id || crypto.randomUUID(), type: "budget", category: modal.querySelector("#budgetCategory").value, month: modal.querySelector("#budgetMonth").value, limit });
      modal.remove();
      this.context.notifications.success(budget ? "Đã cập nhật ngân sách" : "Đã thêm ngân sách");
      await this.switchTab("budgets");
    });
  },

  async renderStatistics(content) {
    const transactions = await this.get("transaction");
    const months = {};
    transactions.forEach((item) => {
      const month = item.date?.slice(0, 7) || "Không rõ";
      months[month] ||= { income: 0, expense: 0 };
      months[month][item.txType] += Number(item.amount);
    });
    content.innerHTML = `<div class="card-grid"><article class="content-card chart-card"><h3>So sánh theo tháng</h3><canvas id="financeStatsChart"></canvas></article><article class="content-card"><h3>Tổng kết</h3>${Object.entries(months).sort().map(([month, values]) => `<div style="margin:14px 0"><strong>${month}</strong><div class="muted" style="display:flex;justify-content:space-between;margin-top:6px"><span>Thu: ${money(values.income)}</span><span>Chi: ${money(values.expense)}</span></div></div>`).join("") || '<p class="muted">Chưa có dữ liệu.</p>'}</article></div>`;
    if (window.Chart) {
      const labels = Object.keys(months).sort();
      const theme = this.chartTheme();
      this.charts.push(new Chart(document.getElementById("financeStatsChart"), { type: "line", data: { labels, datasets: [{ label: "Thu", data: labels.map((month) => months[month].income), borderColor: theme.successInk, backgroundColor: theme.success, tension: 0.3 }, { label: "Chi", data: labels.map((month) => months[month].expense), borderColor: theme.warningInk, backgroundColor: theme.warning, tension: 0.3 }] }, options: this.chartOptions() }));
    }
  },

  async deleteRecord(type, id) {
    if (!confirm("Bạn có chắc muốn xóa mục này?")) return;
    await this.context.storage.delete("finance", id);
    this.context.notifications.success("Đã xóa mục");
    await this.switchTab(this.tab);
  },

  modal(title, body) {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.innerHTML = `<div class="modal"><div class="modal-header"><h2>${escapeHtml(title)}</h2><button class="icon-button" data-close><i data-lucide="x"></i></button></div><div class="modal-body">${body}</div><div class="modal-footer"><button class="button" data-close>Lưu đóng</button><button class="button primary" data-save>Lưu</button></div></div>`;
    document.body.appendChild(backdrop);
    backdrop.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", () => backdrop.remove()));
    backdrop.addEventListener("click", (event) => { if (event.target === backdrop) backdrop.remove(); });
    this.refreshIcons();
    return backdrop;
  },

  refreshIcons() {
    if (window.lucide) window.lucide.createIcons();
  },

  destroy() {
    if (this.themeChangeHandler) {
      document.removeEventListener("mylife:theme-change", this.themeChangeHandler);
      this.themeChangeHandler = null;
    }
    this.destroyCharts();
  }
};

export default FinanceModule;

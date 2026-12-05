export class NotificationService {
  constructor() {
    this.container = null;
  }

  init() {
    this.container = document.createElement("div");
    this.container.className = "toast-container";
    document.body.appendChild(this.container);
  }

  show(message, type = "info") {
    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    const iconName = type === "success" ? "circle-check" : type === "error" ? "circle-alert" : "info";
    toast.innerHTML = `<i data-lucide="${iconName}"></i><span></span>`;
    toast.querySelector("span").textContent = message;
    this.container.appendChild(toast);
    if (window.lucide) window.lucide.createIcons();
    setTimeout(() => toast.remove(), 3800);
  }

  success(message) { this.show(message, "success"); }
  error(message) { this.show(message, "error"); }
  info(message) { this.show(message, "info"); }
}

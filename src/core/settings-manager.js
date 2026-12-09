export class SettingsManager {
  constructor(storage, notifications) {
    this.storage = storage;
    this.notifications = notifications;
  }

  async exportAll() {
    try {
      const { blob, filename } = await this.storage.api.download("/api/backup");
      this.download(blob, filename);
      this.notifications.success("Đã tạo bản sao lưu SQLite.");
      return true;
    } catch (error) {
      this.notifications.error(error.message || "Không thể tạo bản sao lưu.");
      return false;
    }
  }

  async importAll(file) {
    try {
      if (file.name.toLowerCase().endsWith(".json") || file.type === "application/json") {
        const data = JSON.parse(await file.text());
        if (!data || !data.version || !data.modules) throw new Error("Tệp sao lưu không hợp lệ");
        await this.storage.importAll(data);
      } else {
        await this.storage.api.upload("/api/backup/restore", file);
      }
      this.notifications.success("Khôi phục dữ liệu thành công.");
      return true;
    } catch (error) {
      this.notifications.error(error.message || "Không thể khôi phục dữ liệu.");
      return false;
    }
  }

  async clearAll() {
    await this.storage.clearAll();
  }

  download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }
}

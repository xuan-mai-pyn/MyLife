export class SettingsManager {
  constructor(storage, notifications) {
    this.storage = storage;
    this.notifications = notifications;
  }

  async exportAll() {
    const data = await this.storage.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    this.download(blob, `mylife-sao-luu-${new Date().toISOString().slice(0, 10)}.json`);
  }

  async importAll(file) {
    try {
      const data = JSON.parse(await file.text());
      if (!data || !data.version || !data.modules) throw new Error("Tệp sao lưu không hợp lệ");
      await this.storage.importAll(data);
      this.notifications.success("Khôi phục dữ liệu thành công");
      return true;
    } catch (error) {
      this.notifications.error(error.message || "Không thể khôi phục dữ liệu");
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

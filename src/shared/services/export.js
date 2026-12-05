export const ExportService = {
  downloadJson(filename, data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    this.download(blob, filename);
  },
  downloadCsv(filename, rows) {
    if (!rows.length) {
      this.download(new Blob([""], { type: "text/csv;charset=utf-8" }), filename);
      return;
    }
    const headers = Object.keys(rows[0]);
    const csv = [headers.join(","), ...rows.map((row) =>
      headers.map((key) => `"${String(row[key] ?? "").replaceAll('"', '""')}"`).join(",")
    )].join("\n");
    this.download(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }), filename);
  },
  download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  }
};

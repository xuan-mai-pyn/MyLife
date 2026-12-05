const DB_NAME = "mylife-db";
const DB_VERSION = 1;
const MODULES = ["finance", "student", "productivity"];

export class StorageService {
  constructor(api) {
    this.api = api;
    this.legacyDb = null;
  }

  async init() {
    if (this.legacyDb) return this.legacyDb;
    this.legacyDb = await new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        MODULES.forEach((store) => {
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: "id" });
        });
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    return this.legacyDb;
  }

  async getAll(module) {
    this.assertModule(module);
    const records = await this.api.get(`/api/data/${module}`);
    if (!Array.isArray(records)) throw new Error("Dữ liệu máy chủ không hợp lệ.");
    return records;
  }

  async get(module, id) {
    return (await this.getAll(module)).find((record) => record.id === id);
  }

  async put(module, value) {
    this.assertModule(module);
    if (!value?.id) throw new Error("Dữ liệu thiếu id.");
    await this.api.put(`/api/data/${module}/${encodeURIComponent(value.id)}`, value);
    return value.id;
  }

  async delete(module, id) {
    this.assertModule(module);
    await this.api.delete(`/api/data/${module}/${encodeURIComponent(id)}`);
  }

  async clear(module) {
    this.assertModule(module);
    await this.api.delete(`/api/data/${module}`);
  }

  async exportAll() {
    const modules = {};
    for (const module of MODULES) modules[module] = await this.getAll(module);
    return { version: 1, exportedAt: new Date().toISOString(), modules };
  }

  async importAll(data) {
    for (const [module, records] of Object.entries(data.modules)) {
      if (!MODULES.includes(module) || !Array.isArray(records)) continue;
      for (const record of records) if (record?.id) await this.put(module, record);
    }
  }

  async clearAll() {
    for (const module of MODULES) await this.clear(module);
  }

  async readLegacyAll() {
    const db = await this.init();
    const modules = {};
    for (const module of MODULES) {
      modules[module] = await new Promise((resolve, reject) => {
        if (!db.objectStoreNames.contains(module)) return resolve([]);
        const request = db.transaction(module, "readonly").objectStore(module).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    return modules;
  }

  async migrateLegacy() {
    if (localStorage.getItem("mylife.legacyMigrationBlocked") === "true") {
      return { imported: 0, blocked: true };
    }
    const modules = await this.readLegacyAll();
    const recordCount = Object.values(modules).reduce((sum, records) => sum + records.length, 0);
    if (!recordCount) return { imported: 0, empty: true };

    let migrationId = localStorage.getItem("mylife.legacyMigrationId");
    if (!migrationId) {
      migrationId = crypto.randomUUID();
      localStorage.setItem("mylife.legacyMigrationId", migrationId);
    }
    const result = await this.api.post("/api/data/migrate-legacy", { migration_id: migrationId, modules });
    return result;
  }

  assertModule(module) {
    if (!MODULES.includes(module)) throw new Error("Không gian dữ liệu không hợp lệ.");
  }
}

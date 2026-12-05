export class ModuleRegistry {
  constructor() {
    this.modules = new Map();
  }

  register(definition) {
    if (!definition.id || !definition.entryPoint) throw new Error("Định nghĩa module không hợp lệ");
    this.modules.set(definition.id, {
      version: "1.0.0",
      enabled: true,
      ...definition,
      route: definition.route || `/${definition.id}`
    });
  }

  get(id) {
    return this.modules.get(id);
  }

  getAll() {
    return [...this.modules.values()];
  }

  getEnabled() {
    return this.getAll().filter((module) => module.enabled);
  }

  setEnabled(id, enabled) {
    const module = this.modules.get(id);
    if (module) module.enabled = enabled;
  }
}

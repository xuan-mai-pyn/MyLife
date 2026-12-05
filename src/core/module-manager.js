export class ModuleManager {
  constructor(context) {
    this.context = context;
    this.activeModule = null;
  }

  async load(definition) {
    try {
      const module = await import(definition.entryPoint);
      if (typeof module.default?.init !== "function" || typeof module.default?.render !== "function") {
        throw new Error(`Module ${definition.name} thiếu giao ước lifecycle`);
      }
      return module.default;
    } catch (error) {
      this.context.notifications.error(`Không thể tải module ${definition.name}`);
      console.error(error);
      throw error;
    }
  }

  async activate(definition, container) {
    if (this.activeModule?.destroy) this.activeModule.destroy();
    const module = await this.load(definition);
    await module.init(this.context);
    await module.render(container);
    this.activeModule = module;
  }

  deactivate() {
    if (this.activeModule?.destroy) this.activeModule.destroy();
    this.activeModule = null;
  }
}

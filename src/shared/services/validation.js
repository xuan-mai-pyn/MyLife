export const ValidationService = {
  required(value) {
    return typeof value === "string" ? value.trim().length > 0 : value !== null && value !== undefined;
  },
  positiveNumber(value) {
    return Number.isFinite(Number(value)) && Number(value) >= 0;
  }
};

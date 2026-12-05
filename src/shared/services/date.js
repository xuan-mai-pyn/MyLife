export const DateService = {
  format(date, locale = "vi-VN") {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(date));
  },
  dateInput(date = new Date()) {
    const d = new Date(date);
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 10);
  },
  isToday(date) {
    const d = new Date(date);
    const now = new Date();
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  },
  isOverdue(date) {
    return new Date(date).getTime() < new Date().setHours(0, 0, 0, 0);
  }
};

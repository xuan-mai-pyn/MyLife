const authShell = (title, subtitle, content) => `
  <main class="auth-page">
    <section class="auth-card">
      <a class="auth-brand" href="/"><span class="brand-mark">M</span><span>MyLife</span></a>
      <div class="auth-heading"><h1>${title}</h1><p>${subtitle}</p></div>
      ${content}
    </section>
  </main>`;

const messageBox = '<div class="auth-message" aria-live="polite" hidden></div>';

export async function renderAuthView(container, path, api, onAuthenticated) {
  const views = {
    "/login": {
      title: "Chào mừng trở lại",
      subtitle: "Đăng nhập để tiếp tục quản lý cuộc sống.",
      form: `<form id="authForm" class="auth-form">
        ${messageBox}
        <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" maxlength="254" required></label>
        <label class="field"><span>Mật khẩu</span><input name="password" type="password" autocomplete="current-password" required></label>
        <div class="auth-inline"><a href="/forgot-password">Quên mật khẩu?</a></div>
        <button class="button primary auth-submit" type="submit">Đăng nhập</button>
        <p class="auth-switch">Chưa có tài khoản? <a href="/register">Đăng ký</a></p>
      </form>`
    },
    "/register": {
      title: "Tạo tài khoản",
      subtitle: "Tạo không gian riêng để quản lý MyLife.",
      form: `<form id="authForm" class="auth-form">
        ${messageBox}
        <label class="field"><span>Tên hiển thị</span><input name="username" autocomplete="name" maxlength="80" required></label>
        <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" maxlength="254" required></label>
        <label class="field"><span>Mật khẩu</span><input name="password" type="password" autocomplete="new-password" minlength="12" required><small class="muted">Tối thiểu 12 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.</small></label>
        <label class="field"><span>Xác nhận mật khẩu</span><input name="confirm_password" type="password" autocomplete="new-password" minlength="12" required></label>
        <button class="button primary auth-submit" type="submit">Tạo tài khoản</button>
        <p class="auth-switch">Đã có tài khoản? <a href="/login">Đăng nhập</a></p>
      </form>`
    },
    "/forgot-password": {
      title: "Quên mật khẩu",
      subtitle: "Nhập email đã đăng ký để nhận hướng dẫn đặt lại.",
      form: `<form id="authForm" class="auth-form">
        ${messageBox}
        <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" maxlength="254" required></label>
        <button class="button primary auth-submit" type="submit">Gửi hướng dẫn</button>
        <p class="auth-switch"><a href="/login">Quay lại đăng nhập</a></p>
      </form>`
    },
    "/reset-password": {
      title: "Đặt lại mật khẩu",
      subtitle: "Chọn mật khẩu mới cho tài khoản của bạn.",
      form: `<form id="authForm" class="auth-form">
        ${messageBox}
        <label class="field"><span>Mật khẩu mới</span><input name="password" type="password" autocomplete="new-password" minlength="12" required><small class="muted">Tối thiểu 12 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.</small></label>
        <label class="field"><span>Xác nhận mật khẩu</span><input name="confirm_password" type="password" autocomplete="new-password" minlength="12" required></label>
        <button class="button primary auth-submit" type="submit">Cập nhật mật khẩu</button>
        <p class="auth-switch"><a href="/login">Quay lại đăng nhập</a></p>
      </form>`
    }
  };

  if (path === "/verify-email") {
    const token = new URLSearchParams(location.search).get("token") || "";
    container.innerHTML = authShell("Xác thực email", "Đang kiểm tra liên kết xác thực.", `<div class="auth-form">${messageBox}<a class="button" href="/login">Đăng nhập</a></div>`);
    const box = container.querySelector(".auth-message");
    try {
      await api.post("/api/auth/verify-email", { token }, { publicRequest: true });
      box.textContent = "Email đã được xác thực thành công.";
      box.classList.add("success");
    } catch (error) {
      box.textContent = error.message;
      box.classList.add("error");
    }
    box.hidden = false;
    return;
  }

  const view = views[path] || views["/login"];
  container.innerHTML = authShell(view.title, view.subtitle, view.form);
  const form = container.querySelector("#authForm");
  const box = form.querySelector(".auth-message");
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    box.hidden = true;
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    button.classList.add("loading");
    const values = Object.fromEntries(new FormData(form));
    try {
      let result;
      if (path === "/login") {
        result = await api.post("/api/auth/login", values, { publicRequest: true });
      } else if (path === "/register") {
        if (values.password !== values.confirm_password) throw new Error("Mật khẩu xác nhận không khớp.");
        result = await api.post("/api/auth/register", {
          username: values.username,
          email: values.email,
          password: values.password
        }, { publicRequest: true });
      } else if (path === "/forgot-password") {
        result = await api.post("/api/auth/forgot-password", values, { publicRequest: true });
        box.textContent = result.message;
        box.classList.add("success");
        box.hidden = false;
        return;
      } else {
        if (values.password !== values.confirm_password) throw new Error("Mật khẩu xác nhận không khớp.");
        const token = new URLSearchParams(location.search).get("token") || "";
        result = await api.post("/api/auth/reset-password", { token, password: values.password }, { publicRequest: true });
        box.textContent = result.message;
        box.classList.add("success");
        box.hidden = false;
        form.reset();
        return;
      }
      await onAuthenticated(result.user);
    } catch (error) {
      box.textContent = error.message;
      box.classList.remove("success");
      box.classList.add("error");
      box.hidden = false;
    } finally {
      button.disabled = false;
      button.classList.remove("loading");
    }
  });
}

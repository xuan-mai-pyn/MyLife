export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export class ApiClient {
  constructor({ onUnauthorized } = {}) {
    this.csrfToken = "";
    this.csrfPromise = null;
    this.onUnauthorized = onUnauthorized;
  }

  async init() {
    await this.refreshCsrf();
  }

  async refreshCsrf() {
    if (!this.csrfPromise) {
      this.csrfPromise = fetch("/api/auth/csrf", { credentials: "same-origin", cache: "no-store" })
        .then(async (response) => {
          const result = await response.json();
          if (!response.ok || !result.data?.csrf_token) throw new ApiError("Không thể khởi tạo kết nối an toàn.", response.status, "csrf_init_failed");
          this.csrfToken = result.data.csrf_token;
        })
        .finally(() => { this.csrfPromise = null; });
    }
    return this.csrfPromise;
  }

  async request(path, { method = "GET", body, headers = {}, publicRequest = false } = {}) {
    const upperMethod = method.toUpperCase();
    if (!["GET", "HEAD", "OPTIONS"].includes(upperMethod)) {
      if (!this.csrfToken) await this.refreshCsrf();
      headers = { ...headers, "X-CSRF-Token": this.csrfToken };
    }
    const response = await fetch(path, {
      method: upperMethod,
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...headers
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    let result;
    try {
      result = await response.json();
    } catch {
      throw new ApiError("Máy chủ trả về phản hồi không hợp lệ.", response.status, "invalid_response");
    }
    if (!response.ok) {
      const error = result.error || {};
      if (response.status === 401 && !publicRequest) this.onUnauthorized?.();
      throw new ApiError(error.message || "Yêu cầu thất bại.", response.status, error.code || "request_failed");
    }
    return result.data;
  }

  get(path, options) { return this.request(path, options); }
  post(path, body, options = {}) { return this.request(path, { ...options, method: "POST", body }); }
  put(path, body) { return this.request(path, { method: "PUT", body }); }
  delete(path) { return this.request(path, { method: "DELETE" }); }
}

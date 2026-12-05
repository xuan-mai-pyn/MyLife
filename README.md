# MyLife

MyLife là ứng dụng web quản lý cá nhân với ba module **Tài chính**, **Học tập** và **Năng suất**. Ứng dụng có backend Python, API REST, SQLite và tài khoản người dùng với dữ liệu được tách biệt theo từng tài khoản.

## Tính năng

- **Tài khoản:** đăng ký, đăng nhập, duy trì phiên, đăng xuất, quên/đặt lại mật khẩu, xác minh email khi đổi email, hồ sơ và đổi mật khẩu.
- **Tài chính:** tổng quan, giao dịch thu chi, danh mục, ngân sách và thống kê biểu đồ.
- **Học tập:** tổng quan, môn học, thời khóa biểu, bài tập, kỳ thi và tiến độ.
- **Năng suất:** công việc, thói quen, Pomodoro và ghi chú.
- **Cài đặt:** chọn giao diện sáng/tối/theo hệ thống, bật/tắt module, sao lưu và khôi phục dữ liệu.
- **Giao diện:** HTML, CSS, JavaScript ES Modules; bố cục có sidebar, top navigation và footer, với theme pastel Light/Dark.

## Công nghệ và kiến trúc

- Frontend: HTML5, CSS3, JavaScript thuần (ES Modules), Fetch API.
- Backend: Python Standard Library, ứng dụng WSGI và REST API; không dùng Flask, Django hoặc FastAPI.
- Database: SQLite; schema được khởi tạo và nâng cấp theo phiên bản, không xóa dữ liệu khi khởi động.
- Bảo mật tài khoản: mật khẩu được băm bằng scrypt; session và token chỉ lưu dạng hash; cookie HttpOnly; kiểm tra CSRF cho request thay đổi dữ liệu.
- Biểu đồ và icon: Chart.js, Lucide và font Inter được tải từ CDN.

```text
MyLife/
├── backend/
│   ├── app.py                 # WSGI app, REST API, auth, profile và dữ liệu module
│   ├── config.py              # Cấu hình môi trường và file .env
│   ├── database.py            # SQLite schema và khởi tạo/nâng cấp database
│   ├── email_service.py       # Gửi email qua SMTP
│   └── security.py            # Hash mật khẩu/token, kiểm tra avatar
├── src/
│   ├── core/                  # Khởi tạo ứng dụng, router, layout, theme và auth views
│   ├── modules/               # Finance, Student và Productivity
│   └── shared/                # API/storage services và CSS dùng chung
├── tests/
│   └── test_backend.py        # Kiểm thử API và backend
├── storage/                   # SQLite được tạo khi chạy
├── index.html                 # Frontend entry point
├── server.py                  # Threaded WSGI server để chạy local
├── server.js                  # Static server cũ; không cung cấp API/backend
├── .env.example               # Mẫu cấu hình không chứa thông tin xác thực thật
└── README.md
```

## Yêu cầu

- Python 3.10 trở lên.
- Trình duyệt hiện đại.
- Không cần cài package Python hoặc chạy `npm install`.
- Kết nối Internet để tải CDN (Chart.js, Lucide và font Inter); phần backend không cần thư viện Python bên ngoài.

## Cài đặt và chạy local

Từ thư mục gốc dự án:

```powershell
Copy-Item .env.example .env
py server.py
```

Trên macOS/Linux, có thể dùng:

```sh
cp .env.example .env
python3 server.py
```

Mở [http://localhost:4173](http://localhost:4173). Tạo tài khoản mới tại **Đăng ký**; ứng dụng không có tài khoản hoặc mật khẩu mặc định. Đăng ký thành công sẽ tạo phiên đăng nhập và chuyển đến Dashboard.

`server.py` phục vụ frontend và API cùng origin. Đây là threaded WSGI server dùng để phát triển và chạy local, **không nên phơi trực tiếp ra Internet như production server**. Khi triển khai công khai, dùng WSGI server/process manager phù hợp sau HTTPS reverse proxy. Nếu TLS kết thúc tại proxy, đảm bảo cấu hình WSGI nhận diện HTTPS để cookie được đánh dấu Secure, hoặc đặt `MYLIFE_SECURE_COOKIES=true`.

`server.js` chỉ là static server cũ, không thực hiện API, xác thực hay lưu dữ liệu SQLite. Hãy dùng `server.py` để chạy đầy đủ ứng dụng.

## Cấu hình

`server.py` đọc biến môi trường và giá trị trong `.env` tại thư mục dự án. Chỉnh `.env` sau khi sao chép từ `.env.example`; không commit file `.env` hoặc lưu thông tin bí mật trong mã nguồn.

| Biến | Mặc định | Mô tả |
|---|---|---|
| `MYLIFE_DATABASE_PATH` | `storage/mylife.sqlite3` | Đường dẫn database SQLite |
| `MYLIFE_BASE_URL` | `http://localhost:4173` | URL gốc được dùng trong liên kết email |
| `MYLIFE_SESSION_DAYS` | `14` | Số ngày hiệu lực của session |
| `MYLIFE_HOST` | `127.0.0.1` | Địa chỉ bind của server |
| `PORT` | `4173` | Cổng HTTP |
| `MYLIFE_SECURE_COOKIES` | `auto` | Đặt `true` để luôn bật cờ Secure; mặc định tự bật khi request chạy qua HTTPS |
| `MYLIFE_LOGIN_ATTEMPTS` | `5` | Số lần đăng nhập sai trước khi khóa tạm (tối thiểu 3) |
| `MYLIFE_LOGIN_LOCK_MINUTES` | `15` | Thời gian khóa đăng nhập |
| `SMTP_HOST` | *(trống)* | Host SMTP |
| `SMTP_PORT` | `587` | Cổng SMTP; 587 dùng STARTTLS, 465 dùng TLS trực tiếp |
| `SMTP_USERNAME` | *(trống)* | Tên đăng nhập SMTP nếu nhà cung cấp yêu cầu |
| `SMTP_PASSWORD` | *(trống)* | Mật khẩu SMTP nếu nhà cung cấp yêu cầu |
| `SMTP_FROM` | *(trống)* | Địa chỉ người gửi |
| `SMTP_STARTTLS` | `true` | Bật STARTTLS cho kết nối SMTP thường |

SMTP cần thiết để gửi liên kết đặt lại mật khẩu và xác minh email mới. Cấu hình `MYLIFE_BASE_URL` đúng với địa chỉ người dùng truy cập khi triển khai. Nếu SMTP chưa cấu hình hoặc gửi thất bại, yêu cầu quên mật khẩu vẫn trả lời chung để không tiết lộ email có tồn tại hay không, nhưng người dùng sẽ không nhận được thư.

## Đăng nhập và quyền sở hữu dữ liệu

- Các trang `/login`, `/register`, `/forgot-password`, `/reset-password` và `/verify-email` có thể truy cập khi chưa đăng nhập. Các route ứng dụng còn lại yêu cầu session.
- Session được giữ qua lần tải lại trang bằng cookie HttpOnly; đăng xuất sẽ thu hồi session hiện tại.
- Backend lấy `user_id` từ session, không tin `user_id` gửi trong request. Mọi bản ghi Finance, Student và Productivity gắn với chủ sở hữu trong SQLite; một tài khoản chỉ đọc hoặc thay đổi dữ liệu của chính mình.
- Đăng ký ban đầu không yêu cầu email verification. Nếu đổi email trong hồ sơ, email mới chỉ được cập nhật sau khi xác minh qua liên kết gửi đến địa chỉ mới.
- Ứng dụng không tạo tài khoản quản trị hoặc mật khẩu mặc định. Tài khoản đầu tiên được tạo qua trang đăng ký như các tài khoản khác.

### Chuyển dữ liệu IndexedDB cũ

Nếu trình duyệt có dữ liệu MyLife cũ trong IndexedDB, ứng dụng sẽ đọc và gửi dữ liệu đó để nhập vào tài khoản đăng nhập. Backend ghi nhận lượt nhập để tránh nhập lại bộ dữ liệu đã được nhận. Quá trình này sao chép dữ liệu; IndexedDB cũ không bị xóa. Sau khi chuyển, dữ liệu nghiệp vụ được đọc/ghi qua API và lưu trong SQLite. Một số tùy chọn giao diện và trạng thái Pomodoro vẫn được lưu trong trình duyệt.

Trong **Cài đặt**, người dùng có thể xuất bản sao JSON, khôi phục từ file JSON và quản lý module. Khôi phục hợp nhất dữ liệu theo ID, không thay thế toàn bộ database. Thao tác **Xóa toàn bộ dữ liệu** là hành động riêng và không thể hoàn tác; hãy tạo bản sao lưu trước nếu cần.

## REST API

Các API trả JSON. Request không thành công có dạng `{ "error": { "code": "...", "message": "..." } }`; dữ liệu thành công được trả trong `data`. Với thao tác thay đổi dữ liệu, frontend lấy CSRF token từ `GET /api/auth/csrf` và gửi kèm header `X-CSRF-Token` cùng cookie tương ứng. Backend cũng kiểm tra nguồn request.

| Method | Path | Truy cập |
|---|---|---|
| `GET` | `/api/health` | Công khai |
| `GET` | `/api/auth/csrf` | Công khai; cấp CSRF cookie/token |
| `POST` | `/api/auth/register` | Công khai |
| `POST` | `/api/auth/login` | Công khai; có giới hạn thử đăng nhập sai |
| `POST` | `/api/auth/logout` | Session |
| `GET` | `/api/auth/me` | Session |
| `POST` | `/api/auth/forgot-password` | Công khai; phản hồi không tiết lộ tài khoản |
| `POST` | `/api/auth/reset-password` | Token đặt lại mật khẩu |
| `POST` | `/api/auth/verify-email` | Token xác minh email |
| `POST` | `/api/auth/change-password` | Session |
| `GET`, `PUT` | `/api/profile` | Session |
| `POST` | `/api/profile/avatar` | Session |
| `GET` | `/api/data/{finance\|student\|productivity}` | Session; đọc bản ghi của người dùng hiện tại |
| `PUT`, `DELETE` | `/api/data/{module}/{id}` | Session; tạo/cập nhật hoặc xóa bản ghi thuộc người dùng hiện tại |
| `DELETE` | `/api/data/{module}` | Session; xóa dữ liệu module của người dùng hiện tại |
| `POST` | `/api/data/migrate-legacy` | Session; nhập dữ liệu IndexedDB cũ |

Module dữ liệu chỉ nhận một trong `finance`, `student` hoặc `productivity`. Các thao tác ghi, đăng nhập, đăng ký và đăng xuất đều phải tuân thủ CSRF như cấu hình của ứng dụng.

## Database và bảo mật

Database mặc định là `storage/mylife.sqlite3`, được tạo tự động khi khởi động lần đầu. Schema hiện tại có phiên bản và gồm các bảng `users`, `sessions`, `password_reset_tokens`, `email_change_tokens`, `login_attempts`, `user_data` và `legacy_imports`. Khởi động ứng dụng không xóa dữ liệu database hiện có.

- Mật khẩu được băm bằng `hashlib.scrypt` với salt; không lưu mật khẩu dạng rõ.
- Session, token đặt lại mật khẩu và token xác minh email chỉ được lưu dưới dạng hash trong database.
- Cookie xác thực dùng HttpOnly và SameSite; cờ Secure được bật khi chạy qua HTTPS hoặc được ép bằng cấu hình.
- Request thay đổi dữ liệu được bảo vệ bằng CSRF; backend kiểm tra Origin/Fetch Metadata.
- Truy vấn SQLite dùng parameterized queries. Giới hạn đăng nhập được áp dụng theo định danh đã hash, không ghi mật khẩu/token vào log.
- Avatar được giới hạn kích thước và chỉ chấp nhận định dạng ảnh được hỗ trợ sau khi kiểm tra dữ liệu.

## Kiểm thử

Chạy bộ kiểm thử backend từ thư mục gốc:

```powershell
py -m unittest discover -s tests -v
```

Hoặc dùng `python3 -m unittest discover -s tests -v` trên macOS/Linux. Tests dùng database tạm và mailer giả; không gửi email thật và không sửa database mặc định.

## Ghi chú triển khai

- Backup định kỳ file SQLite và lưu bản sao ở vị trí có quyền truy cập phù hợp.
- Đặt `MYLIFE_HOST`/reverse proxy theo hạ tầng triển khai; không bind public trực tiếp bằng WSGI server tích hợp.
- Dùng HTTPS khi triển khai qua mạng công cộng và cấu hình SMTP riêng. Không đưa mật khẩu SMTP hoặc secret vào Git.
- Các thư viện giao diện hiện được tải từ CDN; nếu cần chạy hoàn toàn offline, cần chủ động lưu trữ các asset đó cùng ứng dụng.

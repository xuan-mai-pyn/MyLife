# MyLife

**MyLife v1.0.0** là ứng dụng web quản lý cá nhân, kết hợp theo dõi tài chính, hoạt động học tập và năng suất trong một giao diện. Mỗi người dùng có tài khoản riêng; dữ liệu của các module được lưu qua backend và tách theo tài khoản.

## Mục lục

- [Giới thiệu](#giới-thiệu)
- [Tính năng](#tính-năng)
- [Công nghệ](#công-nghệ)
- [Cấu trúc dự án](#cấu-trúc-dự-án)
- [Yêu cầu môi trường](#yêu-cầu-môi-trường)
- [Cài đặt và chạy](#cài-đặt-và-chạy)
- [Cấu hình](#cấu-hình)
- [Database và dữ liệu](#database-và-dữ-liệu)
- [API](#api)
- [Bảo mật và giới hạn](#bảo-mật-và-giới-hạn)
- [Kiểm thử](#kiểm-thử)
- [Phiên bản](#phiên-bản)

## Giới thiệu

MyLife được xây dựng để tập trung các công việc quản lý cá nhân thường ngày vào một ứng dụng: ghi nhận thu chi, sắp xếp lịch và bài tập, theo dõi việc cần làm, thói quen, ghi chú và thời gian tập trung.

Ứng dụng hướng đến cá nhân, đặc biệt là người học muốn theo dõi việc học cùng công việc và chi tiêu ở cùng một nơi. MyLife không kết nối ngân hàng, không đồng bộ với hệ thống quản lý học tập của trường và không thay thế dịch vụ lưu trữ đám mây.

## Tính năng

### Finance

- Tổng quan thu nhập, chi tiêu, số dư và chi tiêu trong tháng.
- Tạo, sửa, xóa và tìm/lọc giao dịch theo nội dung, ngày, loại và danh mục.
- Quản lý danh mục thu nhập/chi tiêu; có một số danh mục mặc định khi tài khoản chưa có danh mục.
- Đặt ngân sách theo danh mục và tháng, theo dõi số đã chi và phần còn lại.
- Xem thống kê bằng biểu đồ và xuất giao dịch ra CSV hoặc JSON.
- Số tiền được hiển thị bằng VND.

### Student

- Quản lý môn học, số tín chỉ, giảng viên và mô tả.
- Lập thời khóa biểu theo các ngày trong tuần, giờ học và địa điểm.
- Theo dõi bài tập theo môn, hạn nộp, mức ưu tiên và trạng thái.
- Lưu lịch thi, ngày thi và địa điểm.
- Dashboard hiển thị lịch hôm nay, bài tập sắp đến hạn và số liệu tổng quan; mục Tiến độ tổng hợp tỷ lệ hoàn thành bài tập.

### Productivity

- Tạo và quản lý công việc với deadline, mức ưu tiên và trạng thái.
- Theo dõi thói quen theo ngày và chuỗi ngày liên tiếp.
- Dùng bộ đếm Pomodoro với thời lượng tập trung 25 phút, nghỉ ngắn 5 phút và nghỉ dài 15 phút.
- Tạo, sửa, xóa và tìm ghi chú theo tiêu đề hoặc nội dung.
- Dashboard tóm tắt công việc hôm nay, tiến độ, thói quen và ghi chú gần đây.

### Tài khoản, hồ sơ và cài đặt

- Đăng ký bằng tên hiển thị, email và mật khẩu; đăng nhập và đăng xuất.
- Quên mật khẩu và đặt lại qua liên kết email một lần, có thời hạn.
- Đổi email bằng liên kết xác minh gửi đến email mới. Việc đăng ký ban đầu không gửi thư xác minh; backend đánh dấu email mới đăng ký là đã xác thực.
- Xem và sửa tên hiển thị, email, ngày sinh, phần giới thiệu và ảnh đại diện; đổi mật khẩu.
- Avatar chấp nhận PNG, JPEG hoặc WebP, tối đa 1 MiB.
- Trang Cài đặt cho phép chọn Light, Dark hoặc System, bật/tắt các module, tải bản sao JSON, khôi phục từ JSON và xóa dữ liệu module của tài khoản.
- Sidebar, top navigation và footer dùng chung; bố cục CSS có các breakpoint cho màn hình nhỏ.

## Công nghệ

| Thành phần | Công nghệ có trong phiên bản này |
|---|---|
| Frontend | HTML5, CSS3, JavaScript thuần dạng ES Modules, Fetch API |
| Backend | Python Standard Library, WSGI, REST API |
| Database | SQLite (`sqlite3` của Python) |
| Email | SMTP qua `smtplib` và `email` của Python |
| Hash mật khẩu | `hashlib.scrypt` |
| Biểu đồ | Chart.js 4.4.7, tải từ jsDelivr CDN |
| Icon | Lucide 0.468.0, tải từ unpkg CDN |
| Font | Inter từ Google Fonts |
| Kiểm thử | `unittest` của Python, WSGI client tự định nghĩa trong test |

Dự án không có `package.json` và backend không cần cài package Python bên ngoài. Node.js không cần thiết khi chạy ứng dụng đầy đủ bằng `server.py`.

## Cấu trúc dự án

```text
MyLife/
├── backend/
│   ├── __init__.py
│   ├── app.py                 # WSGI application, REST API, auth, profile và dữ liệu
│   ├── config.py              # Đọc biến môi trường và file .env
│   ├── database.py            # SQLite schema và khởi tạo database
│   ├── email_service.py       # Gửi thư SMTP
│   └── security.py            # Scrypt, token, kiểm tra avatar và dữ liệu module
├── src/
│   ├── main.js                # Điểm khởi chạy frontend
│   ├── core/                  # Router, app shell, auth, profile, settings và theme
│   ├── modules/
│   │   ├── finance/index.js
│   │   ├── student/index.js
│   │   └── productivity/index.js
│   └── shared/
│       ├── services/          # API, storage, ngày tháng, export, validation, toast
│       └── styles/            # Global, components, layout và theme CSS
├── tests/
│   └── test_backend.py        # Kiểm thử API/backend
├── storage/                   # Tạo tự động; chứa SQLite, không được commit
├── index.html                 # HTML entry point
├── server.py                  # Threaded WSGI server để chạy local
├── server.js                  # Static server Node.js cũ, không có API/backend
├── .env.example               # Mẫu biến môi trường
├── .gitignore
└── README.md
```

`storage/` được tạo khi khởi tạo database; file SQLite và `.env` được loại trừ khỏi Git bởi `.gitignore`.

## Yêu cầu môi trường

- Python 3 có hỗ trợ `sqlite3`, `hashlib.scrypt` và WSGI. Mã nguồn không khai báo `requires-python` hay có manifest khóa phiên bản tối thiểu; phiên bản Python có trong workspace phát hành này là **3.13.7**.
- Trình duyệt hiện đại có hỗ trợ JavaScript ES Modules, Fetch, IndexedDB và `crypto.randomUUID`.
- Kết nối Internet để tải Inter, Lucide và Chart.js từ các CDN đã khai báo trong `index.html`.
- SMTP chỉ cần cấu hình nếu muốn gửi email đặt lại mật khẩu hoặc xác minh email mới.
- Không cần Node.js để chạy frontend cùng backend bằng `server.py`; `server.js` là static server riêng và không cung cấp API.

## Cài đặt và chạy

### Windows (PowerShell)

```powershell
git clone --branch v1.0.0 --single-branch https://github.com/xuan-mai-pyn/MyLife.git
Set-Location MyLife
Copy-Item .env.example .env
py server.py
```

### macOS/Linux

```sh
git clone --branch v1.0.0 --single-branch https://github.com/xuan-mai-pyn/MyLife.git
cd MyLife
cp .env.example .env
python3 server.py
```

Mở [http://127.0.0.1:4173](http://127.0.0.1:4173) trong trình duyệt. Đăng ký tài khoản tại trang **Đăng ký**; ứng dụng không có tài khoản mẫu hoặc tài khoản quản trị mặc định. Đăng ký thành công sẽ tạo session và chuyển đến Dashboard.

Để dừng server, nhấn `Ctrl+C` trong terminal đang chạy `server.py`.

Các lệnh trên checkout tag phát hành `v1.0.0`, không lấy mã từ nhánh `main`. Nếu tải source dưới dạng ZIP, bỏ qua bước clone và chạy các lệnh cấu hình/chạy từ thư mục gốc đã giải nén.

`server.py` dùng WSGI server threaded trong Python Standard Library, mặc định chỉ bind `127.0.0.1:4173`. Đây là cách chạy local/phát triển, không nên phơi trực tiếp ra Internet. `server.js` chỉ phục vụ file frontend tĩnh; chạy riêng file này không khởi động backend, database hoặc API.

## Cấu hình

Tất cả biến dưới đây đều có giá trị mặc định; `.env` không bắt buộc để khởi động local. `server.py` nạp `.env` ở thư mục gốc nếu file tồn tại. Các biến môi trường đã đặt trong process được ưu tiên hơn giá trị trong `.env`.

| Biến | Mặc định trong ứng dụng | Bắt buộc? | Mô tả |
|---|---:|---|---|
| `MYLIFE_DATABASE_PATH` | `storage/mylife.sqlite3` | Không | Đường dẫn file SQLite; đường dẫn tương đối tính từ thư mục gốc dự án. |
| `MYLIFE_BASE_URL` | `http://localhost:4173` | Không (cần chỉnh khi triển khai) | URL gốc được chèn vào liên kết email. |
| `MYLIFE_SESSION_DAYS` | `14` | Không | Thời hạn session theo ngày; giá trị thấp nhất là 1. |
| `MYLIFE_HOST` | `127.0.0.1` | Không | Địa chỉ bind của `server.py`. |
| `PORT` | `4173` | Không | Cổng HTTP của `server.py`. |
| `MYLIFE_SECURE_COOKIES` | `auto` | Không | Chỉ giá trị `true` ép cờ Secure; HTTPS theo `wsgi.url_scheme` cũng bật cờ này. |
| `MYLIFE_LOGIN_ATTEMPTS` | `5` | Không | Số lần sai trước khi khóa tạm; cấu hình thấp nhất là 3. |
| `MYLIFE_LOGIN_LOCK_MINUTES` | `15` | Không | Khoảng khóa và cửa sổ đếm lần đăng nhập sai; thấp nhất là 1 phút. |
| `SMTP_HOST` | *(trống)* | Không để chạy app; cần để gửi thư | Host SMTP. |
| `SMTP_PORT` | `587` | Không | Cổng SMTP; cổng 465 dùng TLS trực tiếp, các cổng khác có thể dùng STARTTLS. |
| `SMTP_USERNAME` | *(trống)* | Không | Tên đăng nhập nếu SMTP yêu cầu. |
| `SMTP_PASSWORD` | *(trống)* | Không | Mật khẩu SMTP nếu SMTP yêu cầu. |
| `SMTP_FROM` | *(trống)* | Không để chạy app; cần để gửi thư | Địa chỉ người gửi. |
| `SMTP_STARTTLS` | `true` | Không | Bật STARTTLS khi không dùng cổng 465. |

`.env.example` chứa giá trị mẫu, không phải thông tin SMTP thật. Hãy thay bằng cấu hình SMTP của bạn nếu cần gửi email; nếu chưa cấu hình, ứng dụng vẫn chạy nhưng email không được gửi. Khi triển khai sau reverse proxy HTTPS, đặt `MYLIFE_BASE_URL` thành URL công khai và bảo đảm WSGI server phía sau proxy nhận đúng scheme HTTPS để cookie có cờ Secure.

## Database và dữ liệu

- Database SQLite mặc định nằm tại `storage/mylife.sqlite3`; ứng dụng tự tạo thư mục cha và schema khi backend khởi động.
- Schema hiện đặt `PRAGMA user_version = 1`, bật foreign keys và WAL. Các bảng gồm `users`, `sessions`, `password_reset_tokens`, `email_change_tokens`, `login_attempts`, `user_data` và `legacy_imports`.
- Schema có unique constraint cho email người dùng. Bản ghi module lưu trong `user_data`, khóa theo `user_id`, module và ID bản ghi; backend lấy chủ sở hữu từ session.
- Khởi động ứng dụng không xóa dữ liệu hiện có. Phiên bản hiện tại chỉ khai báo schema version 1; nếu database có schema version cao hơn phiên bản phần mềm, backend từ chối khởi tạo.
- Nếu trình duyệt có dữ liệu cũ trong IndexedDB `mylife-db`, MyLife sao chép các bản ghi module vào tài khoản sau khi đăng nhập. Bản gốc IndexedDB không bị xóa; backend ghi nhận mã migration để không gắn cùng bộ dữ liệu với tài khoản khác.
- Sao lưu từ **Cài đặt** xuất JSON gồm dữ liệu của ba module. Khôi phục ghi/ghi đè theo ID bản ghi; không phải bản sao lưu database đầy đủ, không gồm thông tin hồ sơ/xác thực hoặc tùy chọn giao diện.
- Pomodoro, lựa chọn theme/module và lịch sử module gần đây có một phần lưu trong LocalStorage của trình duyệt; dữ liệu này không nằm trong SQLite.
- Nút xóa dữ liệu trong Cài đặt xóa các bản ghi thuộc ba module của tài khoản hiện tại; không xóa tài khoản, hồ sơ hay file database.

## API

Backend trả dữ liệu thành công trong trường `data`; lỗi có dạng `error` với `code` và `message`. Request thay đổi dữ liệu sử dụng JSON, cookie CSRF và header `X-CSRF-Token`; frontend lấy token tại `GET /api/auth/csrf`.

| Method | Endpoint | Mục đích |
|---|---|---|
| `GET` | `/api/health` | Kiểm tra trạng thái API |
| `GET` | `/api/auth/csrf` | Cấp CSRF token |
| `POST` | `/api/auth/register` | Tạo tài khoản |
| `POST` | `/api/auth/login` | Đăng nhập |
| `POST` | `/api/auth/logout` | Đăng xuất |
| `GET` | `/api/auth/me` | Lấy tài khoản của session hiện tại |
| `POST` | `/api/auth/forgot-password` | Yêu cầu email đặt lại mật khẩu |
| `POST` | `/api/auth/reset-password` | Đặt mật khẩu mới bằng token |
| `POST` | `/api/auth/verify-email` | Xác minh email mới |
| `POST` | `/api/auth/change-password` | Đổi mật khẩu khi đã đăng nhập |
| `GET`, `PUT` | `/api/profile` | Xem hoặc cập nhật hồ sơ |
| `POST` | `/api/profile/avatar` | Cập nhật avatar |
| `GET` | `/api/data/{finance\|student\|productivity}` | Đọc bản ghi module của session hiện tại |
| `PUT`, `DELETE` | `/api/data/{module}/{id}` | Tạo/cập nhật hoặc xóa một bản ghi |
| `DELETE` | `/api/data/{module}` | Xóa dữ liệu của một module |
| `POST` | `/api/data/migrate-legacy` | Nhập dữ liệu cũ từ trình duyệt |

Các API dữ liệu yêu cầu session hợp lệ. `{module}` chỉ nhận `finance`, `student` hoặc `productivity`; thao tác không thể đọc hoặc sửa bản ghi thuộc user khác.

## Bảo mật và giới hạn

- Mật khẩu phải có ít nhất 12 ký tự, gồm chữ thường, chữ hoa, chữ số và ký tự đặc biệt; backend băm bằng scrypt với salt ngẫu nhiên.
- Session ID, token reset và token đổi email được tạo ngẫu nhiên; database chỉ lưu hash của các token này. Session mặc định hết hạn sau 14 ngày.
- Token reset mật khẩu và xác minh email có thời hạn 30 phút, chỉ dùng một lần. Đặt lại mật khẩu thu hồi mọi session; đổi mật khẩu thu hồi các session khác.
- Đăng nhập sai mặc định bị khóa sau 5 lần trong khoảng cấu hình 15 phút; giới hạn được áp dụng theo email và địa chỉ IP đã băm, không phải một giới hạn toàn hệ thống.
- Cookie session dùng `HttpOnly`, `SameSite=Strict`; `Secure` bật theo HTTPS hoặc cấu hình. Các request thay đổi dữ liệu được kiểm tra CSRF, Origin và Fetch Metadata.
- Forgot password không tiết lộ email có tài khoản hay không. Nếu SMTP chưa hoạt động, phản hồi chung vẫn được trả nhưng thư reset/xác minh không đến người nhận.
- Đây là ứng dụng cá nhân dùng SQLite và WSGI server tích hợp cho chạy local. Mã nguồn không cung cấp cấu hình triển khai production hoàn chỉnh, HTTPS termination, quy trình backup tự động hay dịch vụ gửi thư; cần tự thiết lập và kiểm tra trước khi public.

## Kiểm thử

Chạy các test backend bằng Python:

```powershell
py -m unittest discover -s tests -v
```

Trên macOS/Linux:

```sh
python3 -m unittest discover -s tests -v
```

Các test dùng SQLite tạm và mailer giả để kiểm tra những luồng như xác thực, CSRF, cách ly dữ liệu, reset mật khẩu, hồ sơ và migration. Repository không có bộ test trình duyệt tự động.

## Phiên bản

- **Tên dự án:** MyLife
- **Phiên bản:** `v1.0.0`
- **Trạng thái:** bản phát hành 1.0.0; nội dung tài liệu và lệnh clone trong README này nhắm đến tag Git `v1.0.0` (nhánh phát hành hiện tại: `release/v1.0.0`).

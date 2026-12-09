# MyLife v1.2.0

## Overview

MyLife is a personal-management web application for tracking finances, study
activities, and everyday productivity. It combines a browser-based interface
with a Python WSGI server and a shared SQLite database.

The application can run on one computer and be opened from another device on a
local network using a browser. This avoids installing a mobile app and keeps
module data on the computer running the server.

## Features

- **Authentication:** Register, log in, log out, request a password reset, and
  manage a profile. Password-reset and email-change messages require SMTP
  configuration. Changing an account email requires confirmation; initial
  registration does not.
- **Finance:** Track income and expenses, manage categories and budgets, and
  view summaries and charts.
- **Student:** Organize subjects, weekly schedules, assignments, exams, and
  completion progress.
- **Productivity:** Track tasks, priorities, habits, and notes. A Pomodoro
  timer includes focus and break intervals.
- **Profile and settings:** Edit profile information and avatar, change a
  password, choose a light, dark, or system theme, enable or disable modules,
  manage backups, and clear module data.
- **Account-scoped SQLite backup:** Create and download a timestamped database
  backup for the signed-in account from Settings. Restore validates SQLite
  integrity, schema compatibility, and account ownership before replacing that
  account's Finance, Student, and Productivity data in a transaction. If a
  restore fails, the transaction rolls back without replacing the existing
  module data. Older JSON module backups remain importable as a merge by record
  ID.
- **Account data isolation:** Module data belongs to the authenticated account.
  Backup files are scoped to one account, and restoring one does not overwrite
  another account's data.
- **Local Network Mode:** `server.py` serves the application and API on
  `127.0.0.1` and, when an IPv4 private address is available, on one detected
  private network address. The network dashboard shows the listener status,
  address, and port.
- **QR access:** The authenticated network dashboard generates a QR code for
  the LAN URL in the browser. The QR encoder is included locally; the URL is
  not sent to a third-party QR service. The page also offers copy and refresh
  controls and a URL that can be entered manually.

## Screenshots

The repository does not include application screenshots or other UI images.
No placeholder or externally hosted screenshots are used here.

## Technology Stack

- **Frontend:** HTML, CSS, and vanilla JavaScript using ES modules and the
  Fetch API.
- **Backend:** Python standard library, including `wsgiref`, `socketserver`,
  and `sqlite3`; no web framework is used.
- **Database:** SQLite through Python's standard-library `sqlite3` module.
  Backups use SQLite's online backup API; restores use database transactions.
- **Browser libraries:** Chart.js 4.4.7 and Lucide 0.468.0 are loaded from
  CDNs. Inter is loaded from Google Fonts.
- **QR code:** Vendored `qrcode-generator` 1.4.4, executed in the browser.
  Its MIT license is at
  [`src/shared/vendor/LICENSE.qrcode-generator`](src/shared/vendor/LICENSE.qrcode-generator).

There is no Python or JavaScript dependency manifest in the repository. The
backend uses only Python's standard library. The browser needs an internet
connection for the CDN-hosted charts, icons, and font; the QR generator itself
is served from the repository.

## Project Structure

```text
MyLife/
├── backend/
│   ├── app.py                 # WSGI application, REST API, authentication, data, and backup handling
│   ├── config.py              # Environment and .env configuration
│   ├── database.py            # SQLite schema, transactions, account-scoped backup, and validation
│   ├── email_service.py       # Optional SMTP delivery
│   ├── network.py             # Private IPv4 detection and local/LAN listeners
│   └── security.py            # Password and token hashing, and input validation
├── src/
│   ├── core/                  # App initialization, routing, authentication views, layout, and settings UI
│   ├── modules/
│   │   ├── finance/index.js
│   │   ├── student/index.js
│   │   └── productivity/index.js
│   └── shared/
│       ├── services/          # API, storage, date, export, notification, and validation services
│       ├── styles/            # Shared layout, components, and themes
│       └── vendor/            # Local QR encoder and its license
├── tests/
│   ├── test_backend.py        # Backend and API tests
│   └── test_network.py        # LAN address, listener, and configuration tests
├── storage/                   # Runtime SQLite database directory
├── index.html                 # Browser entry point
├── server.py                  # Full application server (frontend and API)
├── server.js                  # Legacy static-file server; does not provide the API
├── .env.example               # Example server configuration
└── README.md
```

## Installation

### Requirements

- Python 3.10 or later.
- A modern browser with JavaScript modules, IndexedDB, and `crypto.randomUUID`
  support.
- Internet access for CDN-hosted Chart.js, Lucide, and Inter.
- For LAN access, an IPv4 private network and firewall rules that permit the
  chosen port from trusted devices.

No Python packages, Node.js packages, build step, or frontend installation are
required.

### Clone and configure

```powershell
git clone https://github.com/xuan-mai-pyn/MyLife.git
cd MyLife
Copy-Item .env.example .env
```

On macOS or Linux:

```sh
git clone https://github.com/xuan-mai-pyn/MyLife.git
cd MyLife
cp .env.example .env
```

Edit `.env` before using email features. `.env.example` contains example SMTP
host and sender values; replace them with valid values or leave `SMTP_HOST` and
`SMTP_FROM` empty to disable delivery. Do not commit `.env` or put real
credentials in it.

## Usage

### Run on the host computer

From the repository root, start the WSGI application:

```powershell
py server.py
```

On macOS or Linux:

```sh
python3 server.py
```

The server prints its loopback URL and, if available, its LAN URL. Open
[`http://localhost:4173`](http://localhost:4173) on the host computer and
register an account. MyLife does not provide a default account.

Use **Ctrl+C** in the terminal to stop the server. `server.js` is a legacy
static-file server and does not provide authentication, API endpoints, or
SQLite-backed storage; use `server.py` for the complete application.

### Back up and restore account data

1. Sign in, open **Settings (Cài đặt)**, and find
   **Backup & Restore (Sao lưu và khôi phục)**.
2. Select **Create Backup (Tạo bản sao lưu)** to download a timestamped
   `.sqlite3` file.
   The backup is scoped to the signed-in account; treat it as sensitive and
   keep it in a secure location.
3. To restore, select **Restore Backup (Khôi phục bản sao lưu)** and choose a
   compatible SQLite backup created for the same account. Confirm the
   operation when prompted.

Restore checks the file's SQLite integrity, schema version, and account
ownership before changing data. A successful SQLite restore replaces only the
current account's Finance, Student, and Productivity records. The account
profile and login information, including its password and sessions, are
preserved; other accounts are not affected. A failed restore leaves the
existing module data unchanged.
Legacy JSON module backups can also be selected; these are imported by merging
records by ID rather than replacing the module data.

### Connect a phone or another computer

1. Connect the host and client device to the same trusted Wi-Fi or local
   network. Ensure that the network does not isolate wireless clients.
2. Start MyLife on the host computer and note the LAN URL printed in the
   terminal.
3. Sign in on the host, open **Mạng nội bộ** (Local Network) in the sidebar,
   and scan the displayed QR code with the phone's camera. Alternatively,
   enter the displayed URL in the device's browser.
4. Sign in or register in that browser. Module requests use the same origin as
   the page and are stored by the host's backend.

The QR code contains only the access URL. It does not contain credentials,
session tokens, or other authentication data.

## Local Network Mode

`server.py` starts two threaded WSGI listeners on the configured port:

- `127.0.0.1` for access from the host.
- One detected IPv4 address in the RFC 1918 private ranges, when available.

The default `MYLIFE_HOST=auto` uses the address selected from the current IPv4
route, with hostname lookup as a fallback. It does not bind to `0.0.0.0`, an
IPv6 address, or a public IPv4 address. You can set `MYLIFE_HOST` to a specific
private IPv4 address, or to `127.0.0.1` to disable the LAN listener. The
network dashboard's **Làm mới QR** (Refresh QR) action re-detects the address
and updates the LAN listener when possible.

Both listeners use the same application and SQLite database. LAN access
depends on the host's network configuration and firewall; binding a private
address alone does not guarantee that only devices on the current Wi-Fi can
route to it. MyLife does not change router settings or configure port
forwarding. No connected-device count is shown because the application does
not maintain a reliable connected-device inventory.

### Windows Firewall

If Windows Firewall prompts for access, allow Python on **Private networks
only**. Do not allow it on Public networks. If you need a manual inbound rule,
run PowerShell as an administrator and restrict the rule to the local subnet:

```powershell
New-NetFirewallRule -DisplayName "MyLife LAN" -Direction Inbound -Protocol TCP -LocalPort 4173 -Action Allow -Profile Private -RemoteAddress LocalSubnet
```

Remove the rule when it is no longer needed:

```powershell
Remove-NetFirewallRule -DisplayName "MyLife LAN"
```

If port `4173` is already in use, choose another `PORT` and update the
firewall rule to match. The loopback listener can remain available even if the
LAN bind fails. If the LAN address is not detected, reconnect the host to its
private network and select **Refresh QR**. A Wi-Fi router's client/AP
isolation setting can prevent devices on the same SSID from communicating.

### HTTP security

The built-in LAN server uses HTTP, which does not encrypt passwords, session
cookies, or application data in transit. Use it only on a trusted private
network. Do not use it over public or otherwise untrusted Wi-Fi. Do not expose
the server with router port forwarding or bind it to a public address.

The application retains authentication for protected API routes. It uses
HttpOnly, `SameSite=Strict` session cookies, CSRF tokens, Origin/Fetch Metadata
checks for state-changing requests, and scrypt password hashes. Over HTTP,
session cookies are not marked `Secure` by default; set
`MYLIFE_SECURE_COOKIES=true` when the entire browser connection is HTTPS and
the WSGI environment correctly reports HTTPS. The built-in server is intended
for local/LAN use, not as a production Internet-facing server. For access over
an untrusted network, use a properly configured HTTPS deployment.

## Configuration

`server.py` reads environment variables and values from `.env` in the
repository root. Environment variables take precedence over `.env`.

| Variable | Default | Description |
|---|---|---|
| `MYLIFE_DATABASE_PATH` | `storage/mylife.sqlite3` | SQLite file path; relative paths resolve from the repository root. |
| `MYLIFE_BASE_URL` | Empty | Optional base URL for email links when the incoming origin is not a known MyLife listener, such as a custom reverse-proxy URL. |
| `MYLIFE_SESSION_DAYS` | `14` | Session lifetime in days (minimum 1). |
| `MYLIFE_HOST` | `auto` | Detect one private IPv4 address; a private IPv4 address can be supplied explicitly. Use `127.0.0.1` for loopback only. |
| `PORT` | `4173` | Port for both listeners (1–65535). |
| `MYLIFE_SECURE_COOKIES` | `false` | Set to `true` to always set the cookie `Secure` attribute. It is also set when the WSGI request scheme is HTTPS. |
| `MYLIFE_LOGIN_ATTEMPTS` | `5` | Failed attempts before a temporary lock (minimum 3). |
| `MYLIFE_LOGIN_LOCK_MINUTES` | `15` | Login lock and failure-window duration (minimum 1). |
| `SMTP_HOST` | Empty | SMTP server hostname. |
| `SMTP_PORT` | `587` | SMTP port; port 465 uses TLS, other ports can use STARTTLS. |
| `SMTP_USERNAME` | Empty | Optional SMTP username. |
| `SMTP_PASSWORD` | Empty | Optional SMTP password. |
| `SMTP_FROM` | Empty | Sender address; must be configured with `SMTP_HOST` to send mail. |
| `SMTP_STARTTLS` | `true` | Use STARTTLS for SMTP ports other than 465. |

For example, to run on port 8080 in PowerShell:

```powershell
$env:PORT = "8080"
py server.py
```

Set `PORT` and `MYLIFE_HOST` before starting the process. Changing them does
not restart an already running server.

Password reset and email-change confirmation require working SMTP settings.
Without them, password-reset requests still return a generic response that
does not reveal whether an account exists, but no email can be delivered.

## Data Storage

The server stores accounts, sessions, profiles, and Finance, Student, and
Productivity records in the configured SQLite database
(`storage/mylife.sqlite3` by default). Module records are associated with the
authenticated account. The database uses SQLite transactions, foreign-key
checks, a busy timeout, and WAL journal mode. Startup initializes the
versioned schema without deleting an existing database; make a backup before
manual database changes or upgrades.

Module reads and writes go through the backend API. Session tokens and
password-reset/email-change tokens are stored as hashes; passwords are hashed
with scrypt. SQLite data remains on the host computer when clients use the LAN
URL.

Older browser data may exist separately in IndexedDB. After sign-in, MyLife
can copy legacy module records from that browser to the server through the
authenticated migration endpoint. This is a copy; the legacy IndexedDB data
is not deleted. The theme, enabled-module preferences, recent modules, and
Pomodoro timer state use browser storage and are not shared automatically
between devices.

Settings can create and download an account-scoped SQLite backup and restore
its Finance, Student, and Productivity records. Earlier JSON module backups
remain supported as an import that merges records by ID. The separate
**Clear all data** action deletes the current account's module records and
cannot be undone.

## Limitations

- The local/LAN server is Python's threaded WSGI development server, not a
  production deployment server.
- LAN address detection supports one IPv4 RFC 1918 address. It does not
  discover IPv6 addresses or enumerate/select between multiple LAN URLs in
  the dashboard.
- The browser dashboard cannot start or stop the process serving it; use the
  host terminal. It does not report a live device count.
- MyLife binds a private address but does not enforce that requests originate
  from the same Wi-Fi subnet. Apply host firewall restrictions on networks
  where other private routes may reach the address.
- HTTP provides no encryption in transit. The repository does not configure
  TLS or a reverse proxy.
- Password reset and email-change verification cannot deliver messages until
  SMTP is configured.
- Chart.js, Lucide, and Inter are loaded from CDNs, so those interface assets
  are not available when the browser has no internet connection.
- No physical-phone test result is documented here. Browser-based access and
  responsive layouts do not establish that every phone, camera, or Wi-Fi
  configuration has been tested.

## Future Improvements

Possible future work includes a supported HTTPS setup, clearer selection and
monitoring for multiple network interfaces, optional server controls outside
the web process, device/session management, and broader real-device testing.
These are suggestions, not features currently provided by this version.

## Tests

Run the backend and network tests from the repository root:

```powershell
py -m unittest discover -s tests -v
```

The suite includes backend, network, and account-scoped backup/restore tests.
On macOS or Linux, use `python3 -m unittest discover -s tests -v`.

## License

The repository does not contain a project-level `LICENSE` file, so no license
for the MyLife application is stated here. The vendored QR encoder has its own
MIT license at
[`src/shared/vendor/LICENSE.qrcode-generator`](src/shared/vendor/LICENSE.qrcode-generator).

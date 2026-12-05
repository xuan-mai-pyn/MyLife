const http = require("http");
const fs = require("fs");
const path = require("path");

const root = __dirname;
const port = Number(process.env.PORT) || 4173;
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon"
};

http.createServer((request, response) => {
  const urlPath = decodeURIComponent(request.url.split("?")[0]);
  let filePath = path.join(root, urlPath === "/" ? "index.html" : urlPath);
  if (!filePath.startsWith(root)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }
  fs.stat(filePath, (error, stats) => {
    if (!error && stats.isFile()) {
      response.writeHead(200, { "Content-Type": types[path.extname(filePath)] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(response);
      return;
    }
    fs.readFile(path.join(root, "index.html"), (readError, content) => {
      if (readError) {
        response.writeHead(404);
        response.end("Không tìm thấy index.html");
        return;
      }
      response.writeHead(200, { "Content-Type": types[".html"] });
      response.end(content);
    });
  });
}).listen(port, () => {
  console.log(`MyLife đang chạy tại http://localhost:${port}`);
});

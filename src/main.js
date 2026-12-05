import { MyLifeApp } from "./core/app.js";

const app = new MyLifeApp(document.getElementById("app"));
app.init().catch((error) => {
  console.error("Không thể khởi động MyLife", error);
  document.getElementById("app").innerHTML =
    '<main class="startup-error"><h1>Không thể khởi động MyLife</h1><p>Vui lòng tải lại trang hoặc kiểm tra bảng điều khiển trình duyệt.</p></main>';
});

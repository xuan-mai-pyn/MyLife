import { DateService } from "../../shared/services/date.js";

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
}[char]));

const ProductivityModule = {
  context: null,
  container: null,
  tab: "dashboard",

  async init(context) {
    this.context = context;
    this.timerStorageKey = `mylife.pomodoro.${context.user.id}`;
    this.ensureTimer();
  },

  async render(container) {
    this.container = container;
    container.innerHTML = `
      <section class="page-header"><div><p class="eyebrow">Năng suất</p><h1>Quản lý công việc</h1><p class="muted">Tập trung, duy trì thói quen và ghi lại ý tưởng</p></div></section>
      <nav class="module-tabs">${this.tabButton("dashboard","Tổng quan")}${this.tabButton("tasks","Công việc")}${this.tabButton("habits","Thói quen")}${this.tabButton("pomodoro","Pomodoro")}${this.tabButton("notes","Ghi chú")}</nav>
      <div id="productivityContent"></div>`;
    container.querySelectorAll("[data-tab]").forEach(button => button.addEventListener("click",()=>this.switchTab(button.dataset.tab)));
    await this.switchTab(this.tab);
  },

  tabButton(id,label){return `<button class="module-tab ${this.tab===id?"active":""}" data-tab="${id}">${label}</button>`},

  async switchTab(tab) {
    this.tab=tab;
    this.container.querySelectorAll("[data-tab]").forEach(button=>button.classList.toggle("active",button.dataset.tab===tab));
    const content=this.container.querySelector("#productivityContent");
    if(tab==="dashboard")await this.renderDashboard(content);
    if(tab==="tasks")await this.renderTasks(content);
    if(tab==="habits")await this.renderHabits(content);
    if(tab==="pomodoro")await this.renderPomodoro(content);
    if(tab==="notes")await this.renderNotes(content);
  },

  async get(type){return (await this.context.storage.getAll("productivity")).filter(item=>item.type===type)},

  async renderDashboard(content) {
    const [tasks,habits,notes]=await Promise.all([this.get("task"),this.get("habit"),this.get("note")]);
    const todayTasks=tasks.filter(item=>item.deadline&&item.deadline.slice(0,10)===DateService.dateInput());
    const completed=tasks.filter(item=>item.status==="completed").length;
    const habitDone=habits.filter(habit=>habit.history?.includes(DateService.dateInput())).length;
    content.innerHTML=`<section class="stats-grid">
      <article class="stat-card"><div class="stat-icon orange"><i data-lucide="calendar-check"></i></div><div><span>Công việc hôm nay</span><strong>${todayTasks.length}</strong></div></article>
      <article class="stat-card"><div class="stat-icon green"><i data-lucide="circle-check"></i></div><div><span>Đã hoàn thành</span><strong>${completed}</strong></div></article>
      <article class="stat-card"><div class="stat-icon blue"><i data-lucide="clock-3"></i></div><div><span>Công việc chờ</span><strong>${tasks.filter(item=>item.status!== "completed").length}</strong></div></article>
      <article class="stat-card"><div class="stat-icon purple"><i data-lucide="flame"></i></div><div><span>Thói quen hôm nay</span><strong>${habitDone}/${habits.length}</strong></div></article>
    </section>
    <div class="card-grid" style="margin-top:16px">
      <article class="content-card"><h3>Công việc hôm nay</h3>${todayTasks.length?todayTasks.map(item=>`<label style="display:flex;gap:9px;align-items:center;padding:9px 0;border-bottom:1px solid var(--border)"><input type="checkbox" data-task-toggle="${item.id}" ${item.status==="completed"?"checked":""}><span>${escapeHtml(item.title)}</span></label>`).join(""):'<div class="empty-state"><p>Không có công việc hôm nay.</p></div>'}</article>
      <article class="content-card"><h3>Thói quen hôm nay</h3>${habits.length?habits.map(item=>`<label style="display:flex;justify-content:space-between;align-items:center;padding:9px 0;border-bottom:1px solid var(--border)"><span>${escapeHtml(item.name)}</span><input type="checkbox" data-habit-toggle="${item.id}" ${item.history?.includes(DateService.dateInput())?"checked":""}></label>`).join(""):'<div class="empty-state"><p>Chưa có thói quen.</p></div>'}</article>
      <article class="content-card"><h3>Ghi chú gần đây</h3>${notes.length?notes.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,5).map(item=>`<div style="padding:8px 0;border-bottom:1px solid var(--border)"><strong>${escapeHtml(item.title)}</strong><br><small class="muted">${DateService.format(item.date)}</small></div>`).join(""):'<div class="empty-state"><p>Chưa có ghi chú.</p></div>'}</article>
    </div>`;
    content.querySelectorAll("[data-task-toggle]").forEach(input=>input.addEventListener("change",async()=>{const task=tasks.find(item=>item.id===input.dataset.taskToggle);task.status=input.checked?"completed":"pending";await this.context.storage.put("productivity",task);await this.switchTab("dashboard")}));
    content.querySelectorAll("[data-habit-toggle]").forEach(input=>input.addEventListener("change",async()=>{const habit=habits.find(item=>item.id===input.dataset.habitToggle);habit.history||=[];const today=DateService.dateInput();if(input.checked&&!habit.history.includes(today))habit.history.push(today);if(!input.checked)habit.history=habit.history.filter(day=>day!==today);await this.context.storage.put("productivity",habit);await this.switchTab("dashboard")}));
    this.refreshIcons();
  },

  async renderTasks(content) {
    const tasks=await this.get("task");
    content.innerHTML=`<div class="toolbar"><div><h2>Danh sách công việc</h2><p class="muted">Ưu tiên và quản lý công việc hàng ngày</p></div><button class="button primary" id="addTask"><i data-lucide="plus"></i> Thêm công việc</button></div>
      <div class="filter-row"><input id="taskSearch" placeholder="Tìm công việc..."><select id="taskStatus"><option value="">Tất cả trạng thái</option><option value="pending">Chưa làm</option><option value="progress">Đang làm</option><option value="completed">Hoàn thành</option></select><select id="taskPriority"><option value="">Tất cả mức độ</option><option value="low">Thấp</option><option value="medium">Trung bình</option><option value="high">Cao</option></select></div>
      <div id="taskList"></div>`;
    const list=content.querySelector("#taskList");
    const draw=()=>{const search=content.querySelector("#taskSearch").value.toLowerCase(),status=content.querySelector("#taskStatus").value,priority=content.querySelector("#taskPriority").value;const filtered=tasks.filter(item=>(!search||item.title.toLowerCase().includes(search)||item.description?.toLowerCase().includes(search))&&(!status||item.status===status)&&(!priority||item.priority===priority)).sort((a,b)=>(a.deadline||"").localeCompare(b.deadline||""));list.innerHTML=filtered.length?`<div class="panel table-wrap"><table class="data-table"><thead><tr><th>Công việc</th><th>Ưu tiên</th><th>Deadline</th><th>Trạng thái</th><th></th></tr></thead><tbody>${filtered.map(item=>`<tr><td><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-complete="${item.id}" ${item.status==="completed"?"checked":""}><span><strong>${escapeHtml(item.title)}</strong>${item.description?`<br><small class="muted">${escapeHtml(item.description)}</small>`:""}</span></label></td><td><span class="badge ${item.priority==="high"?"danger":item.priority==="medium"?"warning":"blue"}">${item.priority==="high"?"Cao":item.priority==="medium"?"Trung bình":"Thấp"}</span></td><td>${item.deadline?DateService.format(item.deadline):"Không có"}</td><td><span class="badge ${item.status==="completed"?"success":item.status==="progress"?"blue":"warning"}">${item.status==="completed"?"Hoàn thành":item.status==="progress"?"Đang làm":"Chưa làm"}</span></td><td><button class="mini-button" data-edit="${item.id}"><i data-lucide="pencil"></i></button> <button class="mini-button danger" data-delete="${item.id}"><i data-lucide="trash-2"></i></button></td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state"><i data-lucide="list-checks"></i><p>Không có công việc phù hợp.</p></div>';list.querySelectorAll("[data-complete]").forEach(input=>input.addEventListener("change",async()=>{const task=tasks.find(item=>item.id===input.dataset.complete);task.status=input.checked?"completed":"pending";await this.context.storage.put("productivity",task);draw()}));list.querySelectorAll("[data-edit]").forEach(button=>button.addEventListener("click",()=>this.openTask(tasks.find(item=>item.id===button.dataset.edit))));list.querySelectorAll("[data-delete]").forEach(button=>button.addEventListener("click",()=>this.deleteRecord("task",button.dataset.delete)));this.refreshIcons();};
    content.querySelectorAll(".filter-row input,.filter-row select").forEach(element=>element.addEventListener("input",draw));content.querySelector("#addTask").addEventListener("click",()=>this.openTask());draw();
  },

  openTask(task=null) {
    const modal=this.modal(task?"Sửa công việc":"Thêm công việc",`<div class="form-grid"><label class="field full"><span>Tên công việc</span><input id="taskTitle" required value="${escapeHtml(task?.title||"")}"></label><label class="field"><span>Ưu tiên</span><select id="taskPriority"><option value="low" ${task?.priority==="low"?"selected":""}>Thấp</option><option value="medium" ${task?.priority==="medium"?"selected":""}>Trung bình</option><option value="high" ${task?.priority==="high"?"selected":""}>Cao</option></select></label><label class="field"><span>Trạng thái</span><select id="taskStatus"><option value="pending" ${task?.status==="pending"?"selected":""}>Chưa làm</option><option value="progress" ${task?.status==="progress"?"selected":""}>Đang làm</option><option value="completed" ${task?.status==="completed"?"selected":""}>Hoàn thành</option></select></label><label class="field full"><span>Deadline</span><input id="taskDeadline" type="datetime-local" value="${task?.deadline||""}"></label><label class="field full"><span>Mô tả</span><textarea id="taskDescription">${escapeHtml(task?.description||"")}</textarea></label></div>`);
    modal.querySelector("[data-save]").addEventListener("click",async()=>{const title=modal.querySelector("#taskTitle").value.trim();if(!title)return this.context.notifications.error("Vui lòng nhập tên công việc");await this.context.storage.put("productivity",{id:task?.id||crypto.randomUUID(),type:"task",title,description:modal.querySelector("#taskDescription").value.trim(),priority:modal.querySelector("#taskPriority").value,status:modal.querySelector("#taskStatus").value,deadline:modal.querySelector("#taskDeadline").value,createdAt:task?.createdAt||new Date().toISOString()});modal.remove();this.context.notifications.success(task?"Đã cập nhật công việc":"Đã thêm công việc");await this.switchTab("tasks")});
  },

  async renderHabits(content) {
    const habits=await this.get("habit");
    content.innerHTML=`<div class="toolbar"><div><h2>Thói quen</h2><p class="muted">Duy trì chuỗi tốt mỗi ngày</p></div><button class="button primary" id="addHabit"><i data-lucide="plus"></i> Thêm thói quen</button></div><div class="card-grid">${habits.length?habits.map(habit=>{const week=[6,5,4,3,2,1,0].map(offset=>{const d=new Date();d.setDate(d.getDate()-offset);return d.toISOString().slice(0,10)}).reverse();const streak=this.calculateStreak(habit.history||[]);return`<article class="content-card"><div class="content-card-header"><div><h3>${escapeHtml(habit.name)}</h3><span class="badge warning"><i data-lucide="flame"></i> ${streak} ngày</span></div><div class="content-card-actions"><button class="mini-button" data-edit="${habit.id}"><i data-lucide="pencil"></i></button><button class="mini-button danger" data-delete="${habit.id}"><i data-lucide="trash-2"></i></button></div></div><p class="muted">${escapeHtml(habit.description||"")}</p><div style="display:flex;justify-content:space-between;margin:14px 0 8px">${week.map(day=>`<button class="mini-button ${habit.history?.includes(day)?"primary":""}" data-habit-day="${habit.id}" data-day="${day}" title="${day}" style="${habit.history?.includes(day)?"background:var(--primary);color:var(--primary-button-text);border-color:var(--primary)":""}">${new Intl.DateTimeFormat("vi-VN",{weekday:"narrow"}).format(new Date(day+"T12:00:00"))}</button>`).join("")}</div></article>`}).join(""):'<div class="empty-state"><i data-lucide="repeat-2"></i><p>Chưa có thói quen nào.</p></div>'}</div>`;
    content.querySelector("#addHabit").addEventListener("click",()=>this.openHabit());
    content.querySelectorAll("[data-edit]").forEach(button=>button.addEventListener("click",()=>this.openHabit(habits.find(item=>item.id===button.dataset.edit))));
    content.querySelectorAll("[data-delete]").forEach(button=>button.addEventListener("click",()=>this.deleteRecord("habit",button.dataset.delete)));
    content.querySelectorAll("[data-habit-day]").forEach(button=>button.addEventListener("click",async()=>{const habit=habits.find(item=>item.id===button.dataset.habitDay);habit.history||=[];if(habit.history.includes(button.dataset.day))habit.history=habit.history.filter(day=>day!==button.dataset.day);else habit.history.push(button.dataset.day);await this.context.storage.put("productivity",habit);await this.switchTab("habits")}));
    this.refreshIcons();
  },

  calculateStreak(history) {
    const set=new Set(history);let streak=0;const cursor=new Date();
    if(!set.has(DateService.dateInput(cursor)))cursor.setDate(cursor.getDate()-1);
    while(set.has(cursor.toISOString().slice(0,10))){streak++;cursor.setDate(cursor.getDate()-1)}
    return streak;
  },

  openHabit(habit=null) {
    const modal=this.modal(habit?"Sửa thói quen":"Thêm thói quen",`<div class="form-grid"><label class="field full"><span>Tên thói quen</span><input id="habitName" required value="${escapeHtml(habit?.name||"")}"></label><label class="field full"><span>Mô tả</span><textarea id="habitDescription">${escapeHtml(habit?.description||"")}</textarea></label></div>`);
    modal.querySelector("[data-save]").addEventListener("click",async()=>{const name=modal.querySelector("#habitName").value.trim();if(!name)return this.context.notifications.error("Vui lòng nhập tên thói quen");await this.context.storage.put("productivity",{id:habit?.id||crypto.randomUUID(),type:"habit",name,description:modal.querySelector("#habitDescription").value.trim(),history:habit?.history||[],createdAt:habit?.createdAt||new Date().toISOString()});modal.remove();this.context.notifications.success(habit?"Đã cập nhật thói quen":"Đã thêm thói quen");await this.switchTab("habits")});
  },

  ensureTimer() {
    const saved=JSON.parse(localStorage.getItem(this.timerStorageKey)||"null");
    if(!saved){const initial={mode:"focus",duration:25*60,remaining:25*60,endTime:null,running:false,sessions:0};localStorage.setItem(this.timerStorageKey,JSON.stringify(initial))}
  },

  getTimer(){return JSON.parse(localStorage.getItem(this.timerStorageKey))},
  setTimer(timer){localStorage.setItem(this.timerStorageKey,JSON.stringify(timer))},

  startTicker() {
    if(window.__mylifePomodoroInterval)clearInterval(window.__mylifePomodoroInterval);
    window.__mylifePomodoroInterval=setInterval(()=>{
      const timer=this.getTimer();
      if(timer?.running&&timer.endTime){
        timer.remaining=Math.max(0,Math.ceil((timer.endTime-Date.now())/1000));
        if(timer.remaining<=0){this.completeTimer(timer)}
        else this.setTimer(timer);
      }
      this.updateTimerDisplay();
    },1000);
  },

  completeTimer(timer) {
    timer.running=false;timer.endTime=null;
    if(timer.mode==="focus"){timer.sessions=(timer.sessions||0)+1;timer.mode="break";timer.duration=5*60}
    else{timer.mode="focus";timer.duration=25*60}
    timer.remaining=timer.duration;
    this.setTimer(timer);
    if(window.AudioContext){try{const ctx=new AudioContext();const osc=ctx.createOscillator();osc.connect(ctx.destination);osc.start();setTimeout(()=>osc.stop(),300)}catch{}}
  },

  updateTimerDisplay() {
    const display=this.container?.querySelector("#pomodoroDisplay");
    if(!display)return;
    const timer=this.getTimer();
    const minutes=Math.floor(timer.remaining/60),seconds=timer.remaining%60;
    display.textContent=`${String(minutes).padStart(2,"0")}:${String(seconds).padStart(2,"0")}`;
    this.container.querySelector("#pomodoroMode").textContent=timer.mode==="focus"?"Tập trung":timer.mode==="break"?"Nghỉ ngắn":"Nghỉ dài";
  },

  async renderPomodoro(content) {
    this.ensureTimer();this.startTicker();
    const timer=this.getTimer();
    content.innerHTML=`<div class="card-grid" style="grid-template-columns:1fr 1fr"><article class="content-card" style="text-align:center"><h3 id="pomodoroMode">${timer.mode==="focus"?"Tập trung":"Nghỉ ngắn"}</h3><div id="pomodoroDisplay" style="font-size:64px;font-weight:800;letter-spacing:-0.06em;margin:28px 0"></div><div class="button-row" style="justify-content:center"><button class="button primary" id="timerStart"><i data-lucide="play"></i> Bắt đầu</button><button class="button" id="timerPause"><i data-lucide="pause"></i> Tạm dừng</button><button class="button" id="timerReset"><i data-lucide="rotate-ccw"></i> Đặt lại</button></div></article><article class="content-card"><h3>Phiên đã hoàn thành</h3><strong style="font-size:36px">${timer.sessions||0}</strong><p class="muted">Chu kỳ tập trung</p><div class="button-row"><button class="button" data-duration="25">Tập trung 25 phút</button><button class="button" data-duration="5">Nghỉ ngắn 5 phút</button><button class="button" data-duration="15">Nghỉ dài 15 phút</button></div></article></div>`;
    content.querySelector("#timerStart").addEventListener("click",()=>{const current=this.getTimer();if(current.running)return;current.running=true;current.endTime=Date.now()+current.remaining*1000;this.setTimer(current);this.startTicker()});
    content.querySelector("#timerPause").addEventListener("click",()=>{const current=this.getTimer();if(!current.running)return;current.remaining=Math.max(0,Math.ceil((current.endTime-Date.now())/1000));current.running=false;current.endTime=null;this.setTimer(current)});
    content.querySelector("#timerReset").addEventListener("click",()=>{const current=this.getTimer();current.running=false;current.endTime=null;current.remaining=current.duration;this.setTimer(current);this.updateTimerDisplay()});
    content.querySelectorAll("[data-duration]").forEach(button=>button.addEventListener("click",()=>{const duration=Number(button.dataset.duration)*60;const current=this.getTimer();current.duration=duration;current.remaining=duration;current.running=false;current.endTime=null;current.mode=duration===25*60?"focus":duration===5*60?"break":"long";this.setTimer(current);this.updateTimerDisplay()}));
    this.updateTimerDisplay();this.refreshIcons();
  },

  async renderNotes(content) {
    const notes=await this.get("note");
    content.innerHTML=`<div class="toolbar"><div><h2>Ghi chú hàng ngày</h2><p class="muted">Lưu ý nhanh theo ngày</p></div><div class="toolbar-actions"><input id="noteSearch" placeholder="Tìm ghi chú..." style="height:38px;border:1px solid var(--border);border-radius:9px;background:var(--input-bg);padding:0 10px;color:var(--text)"><button class="button primary" id="addNote"><i data-lucide="plus"></i> Thêm ghi chú</button></div></div><div class="card-grid" id="noteList"></div>`;
    const list=content.querySelector("#noteList");
    const draw=()=>{const search=content.querySelector("#noteSearch").value.toLowerCase();const filtered=notes.filter(item=>item.title.toLowerCase().includes(search)||item.body?.toLowerCase().includes(search)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));list.innerHTML=filtered.length?filtered.map(item=>`<article class="content-card"><div class="content-card-header"><div><h3>${escapeHtml(item.title)}</h3><small class="muted">${DateService.format(item.date)}</small></div><div class="content-card-actions"><button class="mini-button" data-edit="${item.id}"><i data-lucide="pencil"></i></button><button class="mini-button danger" data-delete="${item.id}"><i data-lucide="trash-2"></i></button></div></div><p>${escapeHtml(item.body||"")}</p></article>`).join(""):'<div class="empty-state"><i data-lucide="notebook-tabs"></i><p>Chưa có ghi chú phù hợp.</p></div>';list.querySelectorAll("[data-edit]").forEach(button=>button.addEventListener("click",()=>this.openNote(notes.find(item=>item.id===button.dataset.edit))));list.querySelectorAll("[data-delete]").forEach(button=>button.addEventListener("click",()=>this.deleteRecord("note",button.dataset.delete)));this.refreshIcons()};
    content.querySelector("#noteSearch").addEventListener("input",draw);content.querySelector("#addNote").addEventListener("click",()=>this.openNote());draw();
  },

  openNote(note=null) {
    const modal=this.modal(note?"Sửa ghi chú":"Thêm ghi chú",`<div class="form-grid"><label class="field"><span>Tiêu đề</span><input id="noteTitle" required value="${escapeHtml(note?.title||"")}"></label><label class="field"><span>Ngày</span><input id="noteDate" type="date" value="${note?.date||DateService.dateInput()}"></label><label class="field full"><span>Nội dung</span><textarea id="noteBody" style="min-height:180px">${escapeHtml(note?.body||"")}</textarea></label></div>`);
    const save=async()=>{const title=modal.querySelector("#noteTitle").value.trim();if(!title)return this.context.notifications.error("Vui lòng nhập tiêu đề");await this.context.storage.put("productivity",{id:note?.id||crypto.randomUUID(),type:"note",title,date:modal.querySelector("#noteDate").value,body:modal.querySelector("#noteBody").value,createdAt:note?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()});modal.remove();this.context.notifications.success(note?"Đã cập nhật ghi chú":"Đã thêm ghi chú");await this.switchTab("notes")};
    modal.querySelector("[data-save]").addEventListener("click",save);
  },

  async deleteRecord(type,id) {
    if(!confirm("Bạn có chắc muốn xóa mục này?"))return;
    await this.context.storage.delete("productivity",id);
    this.context.notifications.success("Đã xóa mục");await this.switchTab(this.tab);
  },

  modal(title,body) {
    const backdrop=document.createElement("div");backdrop.className="modal-backdrop";backdrop.innerHTML=`<div class="modal"><div class="modal-header"><h2>${escapeHtml(title)}</h2><button class="icon-button" data-close><i data-lucide="x"></i></button></div><div class="modal-body">${body}</div><div class="modal-footer"><button class="button" data-close>Đóng</button><button class="button primary" data-save>Lưu</button></div></div>`;document.body.appendChild(backdrop);backdrop.querySelectorAll("[data-close]").forEach(button=>button.addEventListener("click",()=>backdrop.remove()));backdrop.addEventListener("click",event=>{if(event.target===backdrop)backdrop.remove()});this.refreshIcons();return backdrop;
  },

  refreshIcons(){if(window.lucide)window.lucide.createIcons()},
  destroy(){}
};

export default ProductivityModule;

import { DateService } from "../../shared/services/date.js";

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
}[char]));

const StudentModule = {
  context: null,
  container: null,
  tab: "dashboard",

  async init(context) { this.context = context; },

  async render(container) {
    this.container = container;
    container.innerHTML = `
      <section class="page-header"><div><p class="eyebrow">Học tập</p><h1>Quản lý sinh viên</h1><p class="muted">Theo dõi môn học, lịch trình và tiến độ học tập</p></div></section>
      <nav class="module-tabs">${this.tabButton("dashboard", "Tổng quan")}${this.tabButton("subjects", "Môn học")}${this.tabButton("schedule", "Thời khóa biểu")}${this.tabButton("assignments", "Bài tập")}${this.tabButton("exams", "Kỳ thi")}${this.tabButton("progress", "Tiến độ")}</nav>
      <div id="studentContent"></div>`;
    container.querySelectorAll("[data-tab]").forEach((button) => button.addEventListener("click", () => this.switchTab(button.dataset.tab)));
    await this.switchTab(this.tab);
  },

  tabButton(id, label) { return `<button class="module-tab ${this.tab === id ? "active" : ""}" data-tab="${id}">${label}</button>`; },

  async switchTab(tab) {
    this.tab = tab;
    this.container.querySelectorAll("[data-tab]").forEach((button) => button.classList.toggle("active", button.dataset.tab === tab));
    const content = this.container.querySelector("#studentContent");
    if (tab === "dashboard") await this.renderDashboard(content);
    if (tab === "subjects") await this.renderSubjects(content);
    if (tab === "schedule") await this.renderSchedule(content);
    if (tab === "assignments") await this.renderAssignments(content);
    if (tab === "exams") await this.renderExams(content);
    if (tab === "progress") await this.renderProgress(content);
  },

  async get(type) {
    return (await this.context.storage.getAll("student")).filter((item) => item.type === type);
  },

  async renderDashboard(content) {
    const [subjects, schedule, assignments, exams] = await Promise.all([this.get("subject"), this.get("schedule"), this.get("assignment"), this.get("exam")]);
    const today = new Date().getDay();
    const todaySchedules = schedule.filter((item) => Number(item.day) === (today === 0 ? 7 : today));
    const completed = assignments.filter((item) => item.status === "completed").length;
    const now = new Date();
    const upcomingAssignments = assignments.filter((item) => item.status !== "completed" && new Date(item.deadline) >= now).sort((a, b) => a.deadline.localeCompare(b.deadline)).slice(0, 5);
    const upcomingExams = exams.filter((item) => new Date(item.date) >= now).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
    content.innerHTML = `
      <section class="stats-grid">
        <article class="stat-card"><div class="stat-icon blue"><i data-lucide="book-open"></i></div><div><span>Tổng môn học</span><strong>${subjects.length}</strong></div></article>
        <article class="stat-card"><div class="stat-icon orange"><i data-lucide="clipboard-list"></i></div><div><span>Bài tập chờ làm</span><strong>${assignments.filter((x) => x.status !== "completed").length}</strong></div></article>
        <article class="stat-card"><div class="stat-icon purple"><i data-lucide="calendar-clock"></i></div><div><span>Kỳ thi sắp tới</span><strong>${upcomingExams.length}</strong></div></article>
        <article class="stat-card"><div class="stat-icon green"><i data-lucide="circle-check"></i></div><div><span>Đã hoàn thành</span><strong>${completed}</strong></div></article>
      </section>
      <div class="card-grid" style="margin-top:16px">
        <article class="content-card"><h3>Lịch hôm nay</h3>${todaySchedules.length ? todaySchedules.sort((a,b)=>a.start.localeCompare(b.start)).map((item)=>`<div style="display:flex;justify-content:space-between;border-bottom:1px solid var(--border);padding:10px 0"><span><strong>${escapeHtml(this.subjectName(subjects,item.subjectId))}</strong><br><small class="muted">${escapeHtml(item.location)}</small></span><span class="badge blue">${escapeHtml(item.start)}–${escapeHtml(item.end)}</span></div>`).join(""):'<div class="empty-state"><p>Hôm nay không có lịch học.</p></div>'}</article>
        <article class="content-card"><h3>Bài tập sắp đến hạn</h3>${upcomingAssignments.length ? upcomingAssignments.map((item)=>`<div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--border)"><span><strong>${escapeHtml(item.title)}</strong><br><small class="muted">${escapeHtml(this.subjectName(subjects,item.subjectId))}</small></span><span class="badge ${DateService.isOverdue(item.deadline) ? "danger":"warning"}">${DateService.format(item.deadline)}</span></div>`).join(""):'<div class="empty-state"><p>Không có bài tập sắp tới.</p></div>'}</article>
      </div>`;
    this.refreshIcons();
  },

  subjectName(subjects, id) { return subjects.find((item) => item.id === id)?.name || "Chưa chọn môn"; },

  async renderSubjects(content) {
    const subjects = await this.get("subject");
    content.innerHTML = `<div class="toolbar"><div><h2>Môn học</h2><p class="muted">Danh sách các môn đang theo học</p></div><button class="button primary" id="addSubject"><i data-lucide="plus"></i> Thêm môn học</button></div>
      <div class="card-grid">${subjects.length ? subjects.map((item)=>`<article class="content-card"><div class="content-card-header"><div><h3>${escapeHtml(item.name)}</h3><span class="badge blue">${item.credits} tín chỉ</span></div><div class="content-card-actions"><button class="mini-button" data-edit="${item.id}"><i data-lucide="pencil"></i></button><button class="mini-button danger" data-delete="${item.id}"><i data-lucide="trash-2"></i></button></div></div><p class="muted" style="margin:12px 0 6px">${escapeHtml(item.teacher || "Chưa có giảng viên")}</p><p>${escapeHtml(item.description || "Không có mô tả")}</p></article>`).join(""):'<div class="empty-state"><i data-lucide="book-open"></i><p>Chưa có môn học nào.</p></div>'}</div>`;
    content.querySelector("#addSubject").addEventListener("click", ()=>this.openSubject());
    content.querySelectorAll("[data-edit]").forEach((button)=>button.addEventListener("click",()=>this.openSubject(subjects.find((item)=>item.id===button.dataset.edit))));
    content.querySelectorAll("[data-delete]").forEach((button)=>button.addEventListener("click",()=>this.deleteRecord("subject",button.dataset.delete)));
    this.refreshIcons();
  },

  openSubject(subject=null) {
    const modal=this.modal(subject?"Sửa môn học":"Thêm môn học",`
      <div class="form-grid">
        <label class="field"><span>Tên môn học</span><input id="subjectName" required value="${escapeHtml(subject?.name||"")}"></label>
        <label class="field"><span>Số tín chỉ</span><input id="subjectCredits" type="number" min="1" value="${subject?.credits||3}"></label>
        <label class="field full"><span>Giảng viên</span><input id="subjectTeacher" value="${escapeHtml(subject?.teacher||"")}"></label>
        <label class="field full"><span>Mô tả</span><textarea id="subjectDescription">${escapeHtml(subject?.description||"")}</textarea></label>
      </div>`);
    modal.querySelector("[data-save]").addEventListener("click",async()=>{
      const name=modal.querySelector("#subjectName").value.trim();
      if(!name)return this.context.notifications.error("Vui lòng nhập tên môn học");
      await this.context.storage.put("student",{id:subject?.id||crypto.randomUUID(),type:"subject",name,credits:Number(modal.querySelector("#subjectCredits").value)||0,teacher:modal.querySelector("#subjectTeacher").value.trim(),description:modal.querySelector("#subjectDescription").value.trim(),createdAt:subject?.createdAt||new Date().toISOString()});
      modal.remove();this.context.notifications.success(subject?"Đã cập nhật môn học":"Đã thêm môn học");await this.switchTab("subjects");
    });
  },

  async renderSchedule(content) {
    const [schedule, subjects] = await Promise.all([this.get("schedule"), this.get("subject")]);
    const days=[["Thứ 2",1],["Thứ 3",2],["Thứ 4",3],["Thứ 5",4],["Thứ 6",5],["Thứ 7",6],["Chủ nhật",7]];
    content.innerHTML=`<div class="toolbar"><div><h2>Thời khóa biểu</h2><p class="muted">Lịch học trong tuần</p></div><button class="button primary" id="addSchedule"><i data-lucide="plus"></i> Thêm lịch</button></div><div class="card-grid">${days.map(([label,day])=>`<article class="content-card"><h3>${label}</h3>${schedule.filter(item=>Number(item.day)===day).sort((a,b)=>a.start.localeCompare(b.start)).map(item=>`<div style="border-left:3px solid var(--primary-ink);padding:8px 10px;margin:8px 0;background:var(--surface-2);border-radius:10px"><div style="display:flex;justify-content:space-between"><strong>${escapeHtml(this.subjectName(subjects,item.subjectId))}</strong><div><button class="mini-button" data-edit="${item.id}"><i data-lucide="pencil"></i></button><button class="mini-button danger" data-delete="${item.id}"><i data-lucide="trash-2"></i></button></div></div><small class="muted">${escapeHtml(item.start)}–${escapeHtml(item.end)} · ${escapeHtml(item.location)}</small></div>`).join("")||'<p class="muted">Không có lịch.</p>'}</article>`).join("")}</div>`;
    content.querySelector("#addSchedule").addEventListener("click",()=>this.openSchedule(subjects));
    content.querySelectorAll("[data-edit]").forEach((button)=>button.addEventListener("click",()=>this.openSchedule(subjects,schedule.find((item)=>item.id===button.dataset.edit))));
    content.querySelectorAll("[data-delete]").forEach((button)=>button.addEventListener("click",()=>this.deleteRecord("schedule",button.dataset.delete)));
    this.refreshIcons();
  },

  openSchedule(subjects,schedule=null) {
    if(!subjects.length)return this.context.notifications.error("Hãy thêm môn học trước");
    const modal=this.modal(schedule?"Sửa lịch học":"Thêm lịch học",`
      <div class="form-grid">
        <label class="field full"><span>Môn học</span><select id="scheduleSubject">${subjects.map(item=>`<option value="${item.id}" ${schedule?.subjectId===item.id?"selected":""}>${escapeHtml(item.name)}</option>`).join("")}</select></label>
        <label class="field"><span>Thứ</span><select id="scheduleDay">${[["Thứ 2",1],["Thứ 3",2],["Thứ 4",3],["Thứ 5",4],["Thứ 6",5],["Thứ 7",6],["Chủ nhật",7]].map(([label,day])=>`<option value="${day}" ${Number(schedule?.day)===day?"selected":""}>${label}</option>`).join("")}</select></label>
        <label class="field"><span>Địa điểm</span><input id="scheduleLocation" value="${escapeHtml(schedule?.location||"")}"></label>
        <label class="field"><span>Bắt đầu</span><input id="scheduleStart" type="time" required value="${schedule?.start||"08:00"}"></label>
        <label class="field"><span>Kết thúc</span><input id="scheduleEnd" type="time" required value="${schedule?.end||"09:30"}"></label>
      </div>`);
    modal.querySelector("[data-save]").addEventListener("click",async()=>{
      const start=modal.querySelector("#scheduleStart").value,end=modal.querySelector("#scheduleEnd").value;
      if(end<=start)return this.context.notifications.error("Giờ kết thúc phải sau giờ bắt đầu");
      await this.context.storage.put("student",{id:schedule?.id||crypto.randomUUID(),type:"schedule",subjectId:modal.querySelector("#scheduleSubject").value,day:Number(modal.querySelector("#scheduleDay").value),location:modal.querySelector("#scheduleLocation").value.trim(),start,end,createdAt:schedule?.createdAt||new Date().toISOString()});
      modal.remove();this.context.notifications.success(schedule?"Đã cập nhật lịch":"Đã thêm lịch");await this.switchTab("schedule");
    });
  },

  async renderAssignments(content) {
    const [assignments,subjects]=await Promise.all([this.get("assignment"),this.get("subject")]);
    content.innerHTML=`<div class="toolbar"><div><h2>Bài tập</h2><p class="muted">Quản lý deadline và trạng thái</p></div><button class="button primary" id="addAssignment"><i data-lucide="plus"></i> Thêm bài tập</button></div><div class="filter-row"><input id="assignmentSearch" placeholder="Tìm bài tập..."><select id="assignmentStatus"><option value="">Tất cả trạng thái</option><option value="pending">Chưa làm</option><option value="progress">Đang làm</option><option value="completed">Hoàn thành</option></select><select id="assignmentPriority"><option value="">Tất cả mức độ</option><option value="low">Thấp</option><option value="medium">Trung bình</option><option value="high">Cao</option></select></div><div class="card-grid" id="assignmentList"></div>`;
    const list=content.querySelector("#assignmentList");
    const draw=()=>{const search=content.querySelector("#assignmentSearch").value.toLowerCase(),status=content.querySelector("#assignmentStatus").value,priority=content.querySelector("#assignmentPriority").value;const filtered=assignments.filter(item=>(!search||item.title.toLowerCase().includes(search)||item.description?.toLowerCase().includes(search))&&(!status||item.status===status)&&(!priority||item.priority===priority)).sort((a,b)=>a.deadline.localeCompare(b.deadline));list.innerHTML=filtered.length?filtered.map(item=>`<article class="content-card"><div class="content-card-header"><div><h3>${escapeHtml(item.title)}</h3><span class="badge ${item.priority==="high"?"danger":item.priority==="medium"?"warning":"blue"}">${item.priority==="high"?"Cao":item.priority==="medium"? "Trung bình":"Thấp"}</span></div><div class="content-card-actions"><button class="mini-button" data-edit="${item.id}"><i data-lucide="pencil"></i></button><button class="mini-button danger" data-delete="${item.id}"><i data-lucide="trash-2"></i></button></div></div><p class="muted">${escapeHtml(this.subjectName(subjects,item.subjectId))}</p><p>${escapeHtml(item.description||"")}</p><div style="display:flex;justify-content:space-between;align-items:center"><span class="badge ${item.status==="completed"?"success":DateService.isOverdue(item.deadline)?"danger":"warning"}">${item.status==="completed"?"Hoàn thành":item.status==="progress"? "Đang làm":"Chưa làm"} · ${DateService.format(item.deadline)}</span></div></article>`).join(""):'<div class="empty-state"><i data-lucide="clipboard-check"></i><p>Không có bài tập phù hợp.</p></div>';list.querySelectorAll("[data-edit]").forEach(button=>button.addEventListener("click",()=>this.openAssignment(subjects,assignments.find(item=>item.id===button.dataset.edit))));list.querySelectorAll("[data-delete]").forEach(button=>button.addEventListener("click",()=>this.deleteRecord("assignment",button.dataset.delete)));this.refreshIcons();};
    content.querySelectorAll(".filter-row input,.filter-row select").forEach(element=>element.addEventListener("input",draw));content.querySelector("#addAssignment").addEventListener("click",()=>this.openAssignment(subjects));draw();
  },

  openAssignment(subjects,assignment=null) {
    if(!subjects.length)return this.context.notifications.error("Hãy thêm môn học trước");
    const modal=this.modal(assignment?"Sửa bài tập":"Thêm bài tập",`<div class="form-grid"><label class="field full"><span>Tên bài tập</span><input id="assignmentTitle" required value="${escapeHtml(assignment?.title||"")}"></label><label class="field"><span>Môn học</span><select id="assignmentSubject">${subjects.map(item=>`<option value="${item.id}" ${assignment?.subjectId===item.id?"selected":""}>${escapeHtml(item.name)}</option>`).join("")}</select></label><label class="field"><span>Deadline</span><input id="assignmentDeadline" type="datetime-local" required value="${assignment?.deadline||""}"></label><label class="field"><span>Ưu tiên</span><select id="assignmentPriority"><option value="low" ${assignment?.priority==="low"?"selected":""}>Thấp</option><option value="medium" ${assignment?.priority==="medium"?"selected":""}>Trung bình</option><option value="high" ${assignment?.priority==="high"?"selected":""}>Cao</option></select></label><label class="field"><span>Trạng thái</span><select id="assignmentStatus"><option value="pending" ${assignment?.status==="pending"?"selected":""}>Chưa làm</option><option value="progress" ${assignment?.status==="progress"?"selected":""}>Đang làm</option><option value="completed" ${assignment?.status==="completed"?"selected":""}>Hoàn thành</option></select></label><label class="field full"><span>Mô tả</span><textarea id="assignmentDescription">${escapeHtml(assignment?.description||"")}</textarea></label></div>`);
    modal.querySelector("[data-save]").addEventListener("click",async()=>{const title=modal.querySelector("#assignmentTitle").value.trim(),deadline=modal.querySelector("#assignmentDeadline").value;if(!title||!deadline)return this.context.notifications.error("Vui lòng nhập tên và deadline");await this.context.storage.put("student",{id:assignment?.id||crypto.randomUUID(),type:"assignment",title,subjectId:modal.querySelector("#assignmentSubject").value,description:modal.querySelector("#assignmentDescription").value.trim(),deadline,priority:modal.querySelector("#assignmentPriority").value,status:modal.querySelector("#assignmentStatus").value,createdAt:assignment?.createdAt||new Date().toISOString()});modal.remove();this.context.notifications.success(assignment?"Đã cập nhật bài tập":"Đã thêm bài tập");await this.switchTab("assignments");});
  },

  async renderExams(content) {
    const [exams,subjects]=await Promise.all([this.get("exam"),this.get("subject")]);
    content.innerHTML=`<div class="toolbar"><div><h2>Kỳ thi</h2><p class="muted">Theo dõi ngày thi và địa điểm</p></div><button class="button primary" id="addExam"><i data-lucide="plus"></i> Thêm kỳ thi</button></div><div class="card-grid">${exams.length?exams.sort((a,b)=>a.date.localeCompare(b.date)).map(item=>{const days=Math.ceil((new Date(item.date).getTime()-Date.now())/86400000);return`<article class="content-card"><div class="content-card-header"><div><h3>${escapeHtml(this.subjectName(subjects,item.subjectId))}</h3><span class="badge ${days<0?"danger":"blue"}">${days<0?"Đã qua":`Còn ${days} ngày`}</span></div><div class="content-card-actions"><button class="mini-button" data-edit="${item.id}"><i data-lucide="pencil"></i></button><button class="mini-button danger" data-delete="${item.id}"><i data-lucide="trash-2"></i></button></div></div><p><strong>${DateService.format(item.date)}</strong></p><p class="muted">${escapeHtml(item.location||"Chưa có địa điểm")}</p></article>`}).join(""):'<div class="empty-state"><i data-lucide="calendar-days"></i><p>Chưa có kỳ thi nào.</p></div>'}</div>`;
    content.querySelector("#addExam").addEventListener("click",()=>this.openExam(subjects));
    content.querySelectorAll("[data-edit]").forEach(button=>button.addEventListener("click",()=>this.openExam(subjects,exams.find(item=>item.id===button.dataset.edit))));
    content.querySelectorAll("[data-delete]").forEach(button=>button.addEventListener("click",()=>this.deleteRecord("exam",button.dataset.delete)));this.refreshIcons();
  },

  openExam(subjects,exam=null) {
    if(!subjects.length)return this.context.notifications.error("Hãy thêm môn học trước");
    const modal=this.modal(exam?"Sửa kỳ thi":"Thêm kỳ thi",`<div class="form-grid"><label class="field full"><span>Môn học</span><select id="examSubject">${subjects.map(item=>`<option value="${item.id}" ${exam?.subjectId===item.id?"selected":""}>${escapeHtml(item.name)}</option>`).join("")}</select></label><label class="field"><span>Ngày thi</span><input id="examDate" type="datetime-local" required value="${exam?.date||""}"></label><label class="field"><span>Địa điểm</span><input id="examLocation" value="${escapeHtml(exam?.location||"")}"></label></div>`);
    modal.querySelector("[data-save]").addEventListener("click",async()=>{const date=modal.querySelector("#examDate").value;if(!date)return this.context.notifications.error("Vui lòng chọn ngày thi");await this.context.storage.put("student",{id:exam?.id||crypto.randomUUID(),type:"exam",subjectId:modal.querySelector("#examSubject").value,date,location:modal.querySelector("#examLocation").value.trim(),createdAt:exam?.createdAt||new Date().toISOString()});modal.remove();this.context.notifications.success(exam?"Đã cập nhật kỳ thi":"Đã thêm kỳ thi");await this.switchTab("exams");});
  },

  async renderProgress(content) {
    const [subjects,assignments]=await Promise.all([this.get("subject"),this.get("assignment")]);
    const completed=assignments.filter(item=>item.status==="completed").length;
    const rate=assignments.length?Math.round(completed/assignments.length*100):0;
    content.innerHTML=`<div class="card-grid"><article class="content-card"><h3>Tỷ lệ hoàn thành bài tập</h3><strong style="font-size:32px">${rate}%</strong><div class="progress-track" style="margin-top:16px"><div class="progress-bar" style="width:${rate}%"></div></div><p class="muted">${completed}/${assignments.length} bài tập</p></article><article class="content-card"><h3>Tiến độ theo môn</h3>${subjects.length?subjects.map(subject=>{const own=assignments.filter(item=>item.subjectId===subject.id),done=own.filter(item=>item.status==="completed").length,percent=own.length?Math.round(done/own.length*100):0;return`<div style="margin:12px 0"><div style="display:flex;justify-content:space-between;margin-bottom:6px"><span>${escapeHtml(subject.name)}</span><strong>${percent}%</strong></div><div class="progress-track"><div class="progress-bar" style="width:${percent}%"></div></div></div>`}).join(""):'<p class="muted">Chưa có môn học.</p>'}</article></div>`;
  },

  async deleteRecord(type,id) {
    if(!confirm("Bạn có chắc muốn xóa mục này?"))return;
    await this.context.storage.delete("student",id);
    this.context.notifications.success("Đã xóa mục");
    await this.switchTab(this.tab);
  },

  modal(title,body) {
    const backdrop=document.createElement("div");backdrop.className="modal-backdrop";backdrop.innerHTML=`<div class="modal"><div class="modal-header"><h2>${escapeHtml(title)}</h2><button class="icon-button" data-close><i data-lucide="x"></i></button></div><div class="modal-body">${body}</div><div class="modal-footer"><button class="button" data-close>Đóng</button><button class="button primary" data-save>Lưu</button></div></div>`;document.body.appendChild(backdrop);backdrop.querySelectorAll("[data-close]").forEach(button=>button.addEventListener("click",()=>backdrop.remove()));backdrop.addEventListener("click",event=>{if(event.target===backdrop)backdrop.remove()});this.refreshIcons();return backdrop;
  },

  refreshIcons(){if(window.lucide)window.lucide.createIcons()},
  destroy(){}
};

export default StudentModule;

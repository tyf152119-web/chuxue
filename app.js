const STORAGE_KEY = "automation-sales-daily-plan";
const MIGRATION_KEY = "automation-sales-daily-plan-migrated";

const stageColumns = ["需求确认", "方案设计", "报价谈判", "技术评审", "合同收口"];

const sampleTasks = [
  {
    time: "08:45",
    customer: "晨会复盘：本周重点机会",
    type: "电话跟进",
    stage: "需求确认",
    priority: "高",
    note: "确认今天必须推进的三个客户：决策人、预算、技术瓶颈。",
    done: false
  },
  {
    time: "10:00",
    customer: "华东新能源模组线",
    type: "客户拜访",
    stage: "技术评审",
    priority: "高",
    note: "带机械方案和节拍测算，现场确认上下料空间、兼容规格和验收标准。",
    done: false
  },
  {
    time: "13:30",
    customer: "苏州精密装配工位",
    type: "方案沟通",
    stage: "方案设计",
    priority: "中",
    note: "和技术一起核对夹具方案，明确是否需要视觉检测和扫码追溯。",
    done: false
  },
  {
    time: "15:20",
    customer: "宁波汽车零部件检测线",
    type: "报价推进",
    stage: "报价谈判",
    priority: "高",
    note: "补充交期、付款节点、售后条款，争取本周锁定商务条件。",
    done: false
  },
  {
    time: "17:10",
    customer: "常州包装自动化改造",
    type: "回款/合同",
    stage: "合同收口",
    priority: "中",
    note: "跟进合同盖章和预付款节点，确认客户财务流程。",
    done: false
  }
];

const state = {
  tasks: [],
  history: [],
  weekTasks: {},
  selectedDate: "",
  filter: "全部",
  view: "day"
};

const els = {
  workDate: document.querySelector("#workDate"),
  dateCopy: document.querySelector("#dateCopy"),
  todayTitle: document.querySelector("#todayTitle"),
  statusBar: document.querySelector("#statusBar"),
  taskForm: document.querySelector("#taskForm"),
  timeline: document.querySelector("#timeline"),
  taskTemplate: document.querySelector("#taskTemplate"),
  typeFilter: document.querySelector("#typeFilter"),
  statTasks: document.querySelector("#statTasks"),
  statVisits: document.querySelector("#statVisits"),
  statQuotes: document.querySelector("#statQuotes"),
  statHot: document.querySelector("#statHot"),
  topThree: document.querySelector("#topThree"),
  followList: document.querySelector("#followList"),
  pipelineBoard: document.querySelector("#pipelineBoard"),
  historyList: document.querySelector("#historyList"),
  dayView: document.querySelector("#dayView"),
  weekView: document.querySelector("#weekView"),
  weekBoard: document.querySelector("#weekBoard"),
  pipelineView: document.querySelector("#pipelineView"),
  historyView: document.querySelector("#historyView"),
  archiveClearDay: document.querySelector("#archiveClearDay"),
  resetDemo: document.querySelector("#resetDemo"),
  printPage: document.querySelector("#printPage"),
  viewButtons: document.querySelectorAll("[data-view]")
};

function formatDateInput(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateInput(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function getWeekDates(value) {
  const date = parseDateInput(value);
  const mondayOffset = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - mondayOffset);

  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(date);
    day.setDate(date.getDate() + index);
    return formatDateInput(day);
  });
}

function formatWeekday(value) {
  return new Intl.DateTimeFormat("zh-CN", { weekday: "short" }).format(parseDateInput(value));
}

function formatMonthDay(value) {
  return new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric" }).format(parseDateInput(value));
}

function formatWeekRange(value) {
  const dates = getWeekDates(value);
  return `${formatMonthDay(dates[0])} - ${formatMonthDay(dates[6])}`;
}

function formatCnDate(value) {
  const date = new Date(`${value}T00:00:00`);
  return new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "long"
  }).format(date);
}

function showStatus(message, isError = false) {
  els.statusBar.textContent = message;
  els.statusBar.classList.toggle("error", isError);
  els.statusBar.classList.remove("hidden");
  window.clearTimeout(showStatus.timer);
  showStatus.timer = window.setTimeout(() => {
    els.statusBar.classList.add("hidden");
  }, 3600);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || "请求失败");
  }
  return payload;
}

async function migrateLocalStorageOnce() {
  if (localStorage.getItem(MIGRATION_KEY) === "1") return;

  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) {
    localStorage.setItem(MIGRATION_KEY, "1");
    return;
  }

  let oldTasks = [];
  try {
    oldTasks = JSON.parse(saved);
  } catch {
    localStorage.setItem(MIGRATION_KEY, "1");
    return;
  }

  if (!Array.isArray(oldTasks) || oldTasks.length === 0) {
    localStorage.setItem(MIGRATION_KEY, "1");
    return;
  }

  await api("/api/migrate", {
    method: "POST",
    body: JSON.stringify({ tasks: oldTasks })
  });
  localStorage.setItem(MIGRATION_KEY, "1");
  showStatus(`已导入浏览器旧记录 ${oldTasks.length} 条。`);
}

async function loadData() {
  const queryDate = encodeURIComponent(state.selectedDate);
  const weekDates = getWeekDates(state.selectedDate);
  const [tasksPayload, historyPayload, ...weekPayloads] = await Promise.all([
    api(`/api/tasks?date=${queryDate}`),
    api(`/api/history?date=${queryDate}`),
    ...weekDates.map((date) => api(`/api/tasks?date=${encodeURIComponent(date)}`))
  ]);
  state.tasks = tasksPayload.tasks;
  state.history = historyPayload.tasks;
  state.weekTasks = Object.fromEntries(
    weekDates.map((date, index) => [date, weekPayloads[index].tasks])
  );
}

function visibleTasks() {
  return state.tasks
    .filter((task) => state.filter === "全部" || task.type === state.filter)
    .sort((a, b) => a.time.localeCompare(b.time));
}

function priorityClass(priority) {
  if (priority === "高") return "priority-high";
  if (priority === "中") return "priority-mid";
  return "priority-low";
}

function createBadge(text, className) {
  const badge = document.createElement("span");
  badge.className = `badge ${className}`;
  badge.textContent = text;
  return badge;
}

function renderTaskCard(task, options = {}) {
  const node = els.taskTemplate.content.firstElementChild.cloneNode(true);
  node.dataset.id = task.id;
  node.classList.add(priorityClass(task.priority));
  if (task.done) node.classList.add("done");
  if (options.archived) node.classList.add("archived");

  node.querySelector(".task-time").textContent = task.time;
  node.querySelector("h3").textContent = task.customer;
  node.querySelector("p").textContent = task.note || "暂无备注，建议补充下一步动作。";

  const badges = node.querySelector(".badges");
  badges.append(
    createBadge(task.type, "type"),
    createBadge(task.stage, "stage"),
    createBadge(task.priority, priorityClass(task.priority))
  );
  if (options.archived) {
    badges.append(createBadge("已归档", "archived"));
  }

  const checkbox = node.querySelector("input[type='checkbox']");
  const deleteButton = node.querySelector(".delete-btn");
  if (options.readonly) {
    node.querySelector(".task-actions").remove();
  } else {
    checkbox.checked = task.done;
    checkbox.addEventListener("change", () => toggleTask(task.id, checkbox.checked));
    deleteButton.addEventListener("click", () => deleteTask(task.id));
  }

  return node;
}

function renderTimeline() {
  const tasks = visibleTasks();
  els.timeline.innerHTML = "";

  if (!tasks.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "这一天还没有安排。先在左侧新增一个客户跟进或项目动作。";
    els.timeline.appendChild(empty);
    return;
  }

  tasks.forEach((task) => els.timeline.appendChild(renderTaskCard(task)));
}

function renderStats() {
  const tasks = state.view === "week" ? Object.values(state.weekTasks).flat() : state.tasks;
  els.statTasks.textContent = tasks.length;
  els.statVisits.textContent = tasks.filter((task) => task.type === "客户拜访").length;
  els.statQuotes.textContent = tasks.filter((task) => task.type === "报价推进").length;
  els.statHot.textContent = tasks.filter((task) => task.priority === "高" && !task.done).length;
}

function renderTopThree() {
  const topTasks = [...state.tasks]
    .filter((task) => !task.done)
    .sort((a, b) => {
      const priorityScore = { 高: 0, 中: 1, 低: 2 };
      return priorityScore[a.priority] - priorityScore[b.priority] || a.time.localeCompare(b.time);
    })
    .slice(0, 3);

  els.topThree.innerHTML = "";
  if (!topTasks.length) {
    const item = document.createElement("li");
    item.textContent = "今天的安排都完成了，可以复盘下一批客户。";
    els.topThree.appendChild(item);
    return;
  }

  topTasks.forEach((task) => {
    const item = document.createElement("li");
    item.textContent = `${task.time} ${task.customer}：${task.note || task.type}`;
    els.topThree.appendChild(item);
  });
}

function renderFollowList() {
  const followTasks = state.tasks.filter((task) => !task.done).slice(0, 5);
  els.followList.innerHTML = "";

  if (!followTasks.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "暂无待回访事项。";
    els.followList.appendChild(empty);
    return;
  }

  followTasks.forEach((task) => {
    const item = document.createElement("div");
    item.className = "follow-item";
    const name = document.createElement("strong");
    const meta = document.createElement("span");
    name.textContent = task.customer;
    meta.textContent = `${task.time} · ${task.type} · ${task.stage}`;
    item.append(name, meta);
    els.followList.appendChild(item);
  });
}

function renderWeek() {
  const weekDates = getWeekDates(state.selectedDate);
  const today = formatDateInput(new Date());
  els.weekBoard.innerHTML = "";

  weekDates.forEach((date) => {
    const dayTasks = (state.weekTasks[date] || []).slice().sort((a, b) => a.time.localeCompare(b.time));
    const day = document.createElement("section");
    day.className = "week-day";
    if (date === state.selectedDate) day.classList.add("selected");
    if (date === today) day.classList.add("today");

    const dayButton = document.createElement("button");
    dayButton.className = "week-day-head";
    dayButton.type = "button";
    dayButton.innerHTML = `<span><strong>${formatWeekday(date)}</strong><small>${formatMonthDay(date)}</small></span><em>${dayTasks.length}</em>`;
    dayButton.addEventListener("click", () => {
      state.selectedDate = date;
      els.workDate.value = date;
      state.view = "day";
      refresh().catch((error) => showStatus(error.message, true));
    });
    day.appendChild(dayButton);

    if (!dayTasks.length) {
      const empty = document.createElement("div");
      empty.className = "week-empty";
      empty.textContent = "暂无安排";
      day.appendChild(empty);
    } else {
      dayTasks.forEach((task) => {
        const item = document.createElement("article");
        item.className = `week-task ${priorityClass(task.priority)}`;
        if (task.done) item.classList.add("done");

        const time = document.createElement("time");
        time.textContent = task.time;
        const name = document.createElement("strong");
        name.textContent = task.customer;
        const meta = document.createElement("span");
        meta.textContent = task.type;
        item.append(time, name, meta);
        day.appendChild(item);
      });
    }

    els.weekBoard.appendChild(day);
  });
}

function renderPipeline() {
  els.pipelineBoard.innerHTML = "";

  stageColumns.forEach((stage) => {
    const colTasks = state.tasks.filter((task) => task.stage === stage);
    const column = document.createElement("section");
    column.className = "pipeline-col";

    const title = document.createElement("h3");
    const titleName = document.createElement("span");
    const titleCount = document.createElement("span");
    titleName.textContent = stage;
    titleCount.textContent = colTasks.length;
    title.append(titleName, titleCount);
    column.appendChild(title);

    if (!colTasks.length) {
      const empty = document.createElement("div");
      empty.className = "empty";
      empty.textContent = "暂无项目";
      column.appendChild(empty);
    } else {
      colTasks.forEach((task) => {
        const card = document.createElement("article");
        card.className = "deal-card";
        const name = document.createElement("strong");
        const meta = document.createElement("span");
        name.textContent = task.customer;
        meta.textContent = `${task.time} · ${task.type} · ${task.priority}优先级`;
        card.append(name, meta);
        column.appendChild(card);
      });
    }

    els.pipelineBoard.appendChild(column);
  });
}

function renderHistory() {
  els.historyList.innerHTML = "";

  if (!state.history.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "这一天还没有归档历史。点击“归档并清空”后会出现在这里。";
    els.historyList.appendChild(empty);
    return;
  }

  state.history
    .slice()
    .sort((a, b) => a.time.localeCompare(b.time))
    .forEach((task) => {
      els.historyList.appendChild(renderTaskCard(task, { archived: true, readonly: true }));
    });
}

function renderHeader() {
  const label = formatCnDate(state.selectedDate);
  els.dateCopy.textContent = `当前查看：${label}`;
  els.todayTitle.textContent = state.view === "week" ? `${formatWeekRange(state.selectedDate)}销售周计划` : `${label}销售日程`;
}

function renderView() {
  const showingDay = state.view === "day";
  const showingWeek = state.view === "week";
  const showingPipeline = state.view === "pipeline";
  const showingHistory = state.view === "history";
  els.dayView.classList.toggle("hidden", !showingDay);
  els.weekView.classList.toggle("hidden", !showingWeek);
  els.pipelineView.classList.toggle("hidden", !showingPipeline);
  els.historyView.classList.toggle("hidden", !showingHistory);
  els.archiveClearDay.classList.toggle("hidden", !showingDay);
  els.resetDemo.classList.toggle("hidden", !showingDay);
  els.viewButtons.forEach((button) => button.classList.toggle("active", button.dataset.view === state.view));
}

function render() {
  renderHeader();
  renderStats();
  renderTimeline();
  renderTopThree();
  renderFollowList();
  renderWeek();
  renderPipeline();
  renderHistory();
  renderView();
}

async function refresh() {
  await loadData();
  render();
}

async function addTask(formData) {
  await api("/api/tasks", {
    method: "POST",
    body: JSON.stringify({
      date: state.selectedDate,
      time: formData.get("time"),
      customer: formData.get("customer").trim(),
      type: formData.get("type"),
      stage: formData.get("stage"),
      priority: formData.get("priority"),
      note: formData.get("note").trim(),
      done: false
    })
  });
  await refresh();
}

async function toggleTask(id, done) {
  await api(`/api/tasks/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ done })
  });
  await refresh();
}

async function deleteTask(id) {
  await api(`/api/tasks/${id}`, { method: "DELETE" });
  await refresh();
}

async function resetDemoData() {
  await Promise.all(state.tasks.map((task) => api(`/api/tasks/${task.id}`, { method: "DELETE" })));
  await Promise.all(
    sampleTasks.map((task) =>
      api("/api/tasks", {
        method: "POST",
        body: JSON.stringify({ ...task, date: state.selectedDate })
      })
    )
  );
  await refresh();
}

async function archiveAndClearSelectedDay() {
  const payload = await api(`/api/days/${state.selectedDate}/archive-clear`, { method: "POST" });
  await refresh();
  showStatus(`已归档 ${payload.archived} 条记录，并清空当天日程。`);
}

async function init() {
  state.selectedDate = formatDateInput(new Date());
  els.workDate.value = state.selectedDate;

  els.workDate.addEventListener("change", async (event) => {
    state.selectedDate = event.target.value;
    await refresh().catch((error) => showStatus(error.message, true));
  });

  els.taskForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      await addTask(new FormData(form));
      form.reset();
      form.elements.time.value = "09:30";
      form.elements.priority.value = "中";
    } catch (error) {
      showStatus(error.message, true);
    }
  });

  els.typeFilter.addEventListener("change", (event) => {
    state.filter = event.target.value;
    renderTimeline();
  });

  els.viewButtons.forEach((button) => {
    button.addEventListener("click", () => {
      state.view = button.dataset.view;
      render();
    });
  });

  els.resetDemo.addEventListener("click", () => {
    resetDemoData().catch((error) => showStatus(error.message, true));
  });
  els.archiveClearDay.addEventListener("click", () => {
    archiveAndClearSelectedDay().catch((error) => showStatus(error.message, true));
  });
  els.printPage.addEventListener("click", () => window.print());

  try {
    await migrateLocalStorageOnce();
    await refresh();
  } catch (error) {
    showStatus(`后端连接失败：${error.message}`, true);
  }
}

init();

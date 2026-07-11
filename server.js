const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const { DatabaseSync } = require("node:sqlite");

const app = express();
const port = Number(process.env.PORT || 3000);
const rootDir = __dirname;
const dataDir = path.join(rootDir, "data");
const dbPath = path.join(dataDir, "sales-plan.db");

fs.mkdirSync(dataDir, { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    customer TEXT NOT NULL,
    type TEXT NOT NULL,
    stage TEXT NOT NULL,
    priority TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    done INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    archived_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_tasks_date_archived ON tasks(date, archived);
`);

app.use(express.json({ limit: "1mb" }));
app.use(express.static(rootDir));

function nowIso() {
  return new Date().toISOString();
}

function isDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isTime(value) {
  return typeof value === "string" && /^\d{2}:\d{2}$/.test(value);
}

function asText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function asBoolInt(value) {
  return value === true || value === 1 || value === "1" ? 1 : 0;
}

function taskFromRow(row) {
  return {
    id: row.id,
    date: row.date,
    time: row.time,
    customer: row.customer,
    type: row.type,
    stage: row.stage,
    priority: row.priority,
    note: row.note,
    done: Boolean(row.done),
    archived: Boolean(row.archived),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at
  };
}

function sendError(res, status, message) {
  res.status(status).json({ error: message });
}

function normalizeNewTask(body) {
  const task = {
    id: asText(body.id) || crypto.randomUUID(),
    date: asText(body.date),
    time: asText(body.time),
    customer: asText(body.customer),
    type: asText(body.type),
    stage: asText(body.stage),
    priority: asText(body.priority),
    note: asText(body.note),
    done: asBoolInt(body.done)
  };

  if (!isDate(task.date)) throw new Error("日期格式必须是 YYYY-MM-DD");
  if (!isTime(task.time)) throw new Error("时间格式必须是 HH:mm");
  if (!task.customer) throw new Error("客户/项目不能为空");
  if (!task.type) throw new Error("类型不能为空");
  if (!task.stage) throw new Error("项目阶段不能为空");
  if (!task.priority) throw new Error("优先级不能为空");

  return task;
}

const selectActiveByDate = db.prepare(`
  SELECT * FROM tasks
  WHERE date = ? AND archived = 0
  ORDER BY time ASC, created_at ASC
`);

const selectHistoryByDate = db.prepare(`
  SELECT * FROM tasks
  WHERE date = ? AND archived = 1
  ORDER BY time ASC, archived_at ASC
`);

const selectById = db.prepare("SELECT * FROM tasks WHERE id = ?");

const insertTask = db.prepare(`
  INSERT INTO tasks (
    id, date, time, customer, type, stage, priority, note, done, archived,
    created_at, updated_at, archived_at
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/tasks", (req, res) => {
  const date = asText(req.query.date);
  if (!isDate(date)) return sendError(res, 400, "缺少有效日期");
  const tasks = selectActiveByDate.all(date).map(taskFromRow);
  res.json({ tasks });
});

app.get("/api/history", (req, res) => {
  const date = asText(req.query.date);
  if (!isDate(date)) return sendError(res, 400, "缺少有效日期");
  const tasks = selectHistoryByDate.all(date).map(taskFromRow);
  res.json({ tasks });
});

app.post("/api/tasks", (req, res) => {
  let task;
  try {
    task = normalizeNewTask(req.body || {});
  } catch (error) {
    return sendError(res, 400, error.message);
  }

  const timestamp = nowIso();
  try {
    insertTask.run(
      task.id,
      task.date,
      task.time,
      task.customer,
      task.type,
      task.stage,
      task.priority,
      task.note,
      task.done,
      0,
      timestamp,
      timestamp,
      null
    );
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) {
      return sendError(res, 409, "这条记录已经存在");
    }
    throw error;
  }

  const created = taskFromRow(selectById.get(task.id));
  res.status(201).json({ task: created });
});

app.patch("/api/tasks/:id", (req, res) => {
  const existing = selectById.get(req.params.id);
  if (!existing) return sendError(res, 404, "记录不存在");
  if (existing.archived) return sendError(res, 409, "已归档记录不能修改");

  const body = req.body || {};
  const next = {
    time: body.time === undefined ? existing.time : asText(body.time),
    customer: body.customer === undefined ? existing.customer : asText(body.customer),
    type: body.type === undefined ? existing.type : asText(body.type),
    stage: body.stage === undefined ? existing.stage : asText(body.stage),
    priority: body.priority === undefined ? existing.priority : asText(body.priority),
    note: body.note === undefined ? existing.note : asText(body.note),
    done: body.done === undefined ? existing.done : asBoolInt(body.done)
  };

  if (!isTime(next.time)) return sendError(res, 400, "时间格式必须是 HH:mm");
  if (!next.customer) return sendError(res, 400, "客户/项目不能为空");
  if (!next.type || !next.stage || !next.priority) return sendError(res, 400, "类型、阶段、优先级不能为空");

  db.prepare(`
    UPDATE tasks
    SET time = ?, customer = ?, type = ?, stage = ?, priority = ?, note = ?, done = ?, updated_at = ?
    WHERE id = ?
  `).run(next.time, next.customer, next.type, next.stage, next.priority, next.note, next.done, nowIso(), req.params.id);

  res.json({ task: taskFromRow(selectById.get(req.params.id)) });
});

app.delete("/api/tasks/:id", (req, res) => {
  const result = db.prepare("DELETE FROM tasks WHERE id = ? AND archived = 0").run(req.params.id);
  if (result.changes === 0) return sendError(res, 404, "可删除的当前记录不存在");
  res.json({ ok: true });
});

app.post("/api/days/:date/archive-clear", (req, res) => {
  const date = asText(req.params.date);
  if (!isDate(date)) return sendError(res, 400, "日期格式必须是 YYYY-MM-DD");

  const timestamp = nowIso();
  const result = db.prepare(`
    UPDATE tasks
    SET archived = 1, archived_at = ?, updated_at = ?
    WHERE date = ? AND archived = 0
  `).run(timestamp, timestamp, date);

  res.json({ archived: result.changes });
});

app.post("/api/migrate", (req, res) => {
  const tasks = Array.isArray(req.body?.tasks) ? req.body.tasks : [];
  const timestamp = nowIso();
  let imported = 0;

  try {
    db.exec("BEGIN");
    for (const item of tasks) {
      let task;
      try {
        task = normalizeNewTask(item);
      } catch {
        continue;
      }
      const existing = selectById.get(task.id);
      if (existing) continue;
      insertTask.run(
        task.id,
        task.date,
        task.time,
        task.customer,
        task.type,
        task.stage,
        task.priority,
        task.note,
        task.done,
        asBoolInt(item.archived),
        item.createdAt || timestamp,
        item.updatedAt || timestamp,
        item.archivedAt || null
      );
      imported += 1;
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  res.json({ imported });
});

app.use((error, _req, res, _next) => {
  console.error(error);
  sendError(res, 500, "服务器内部错误");
});

app.listen(port, () => {
  console.log(`Sales plan app running at http://localhost:${port}`);
  console.log(`SQLite database: ${dbPath}`);
});

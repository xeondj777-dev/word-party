require("dotenv").config();

const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");
const OpenAI = require("openai");
const QRCode = require("qrcode");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "20kb" }));
// Не дозволяємо браузеру показувати застарілий екран або старі JS/CSS після оновлення.
app.use((req, res, next) => {
  if ([".html", ".js", ".css"].some(ext => req.path.endsWith(ext)) || ["/", "/host", "/screen", "/join"].includes(req.path)) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
  }
  next();
});
app.use(express.static(path.join(__dirname, "public")));

const sessions = new Map();
const openai = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

function makeCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}
function getSession(code) {
  return sessions.get(String(code || "").toUpperCase());
}
function publicState(s) {
  return {
    code: s.code,
    question: s.question,
    live: s.live,
    settings: s.settings,
    answers: s.answers.map(a => ({
      id: a.id, text: a.text, status: a.status, source: a.source
    }))
  };
}
function broadcast(s) {
  io.to(s.code).emit("state", publicState(s));
}

app.get("/api/health", (_req, res) => res.json({ ok: true, aiEnabled: Boolean(openai) }));

app.post("/api/sessions", (_req, res) => {
  let code = makeCode();
  while (sessions.has(code)) code = makeCode();
  const session = {
    code, question: "Чого сьогодні не можна робити на корпоративі?",
    live: true, settings: { fillersEnabled: true, fillerCount: 3, fillerInterval: 12, fillerDuration: 10 }, answers: [], nextId: 1, hostToken: makeCode() + makeCode()
  };
  sessions.set(code, session);
  res.json({ code, hostToken: session.hostToken });
});

function hostOnly(req, res, next) {
  const s = getSession(req.params.code);
  if (!s) return res.status(404).json({ error: "Подію не знайдено" });
  if (req.headers["x-host-token"] !== s.hostToken) {
    return res.status(403).json({ error: "Немає доступу ведучого" });
  }
  req.session = s;
  next();
}


app.get("/api/sessions/:code/qr", async (req, res) => {
  const s = getSession(req.params.code);
  if (!s) return res.status(404).json({ error: "Подію не знайдено" });
  try {
    const joinUrl = `${req.protocol}://${req.get("host")}/join?code=${encodeURIComponent(s.code)}`;
    const dataUrl = await QRCode.toDataURL(joinUrl, {
      errorCorrectionLevel: "H", margin: 2, width: 560,
      color: { dark: "#111827", light: "#FFFFFF" }
    });
    res.json({ dataUrl, joinUrl });
  } catch (err) {
    res.status(500).json({ error: "Не вдалося створити QR-код" });
  }
});

app.get("/api/sessions/:code", (req, res) => {
  const s = getSession(req.params.code);
  if (!s) return res.status(404).json({ error: "Подію не знайдено" });
  res.json({ code: s.code, question: s.question, live: s.live });
});

app.put("/api/sessions/:code/question", hostOnly, (req, res) => {
  const q = String(req.body.question || "").trim().slice(0, 240);
  if (!q) return res.status(400).json({ error: "Введіть запитання" });
  req.session.question = q;
  broadcast(req.session);
  res.json({ ok: true });
});

app.put("/api/sessions/:code/settings", hostOnly, (req, res) => {
  const count = Number(req.body.fillerCount);
  const interval = Number(req.body.fillerInterval);
  const duration = Number(req.body.fillerDuration);
  if (!Number.isInteger(count) || count < 0 || count > 10) return res.status(400).json({ error: "Кількість жартів має бути від 0 до 10" });
  if (!Number.isInteger(interval) || interval < 5 || interval > 180) return res.status(400).json({ error: "Інтервал має бути від 5 до 180 секунд" });
  if (!Number.isInteger(duration) || duration < 2 || duration > interval) return res.status(400).json({ error: "Тривалість має бути від 2 секунд і не більшою за інтервал" });
  req.session.settings = { fillersEnabled: req.body.fillersEnabled !== false, fillerCount: count, fillerInterval: interval, fillerDuration: duration };
  broadcast(req.session);
  res.json({ ok: true, settings: req.session.settings });
});

app.put("/api/sessions/:code/live", hostOnly, (req, res) => {
  req.session.live = Boolean(req.body.live);
  broadcast(req.session);
  res.json({ ok: true });
});

app.post("/api/sessions/:code/answers", (req, res) => {
  const s = getSession(req.params.code);
  if (!s) return res.status(404).json({ error: "Подію не знайдено" });
  if (!s.live) return res.status(403).json({ error: "Приймання відповідей зупинено" });
  const text = String(req.body.text || "").trim().replace(/\s+/g, " ").slice(0, 180);
  if (!text) return res.status(400).json({ error: "Напишіть відповідь" });
  if (s.answers.length >= 1000) return res.status(429).json({ error: "Досягнуто ліміт відповідей для демо-події" });
  const duplicate = s.answers.some(a => a.text.toLowerCase() === text.toLowerCase() && a.status !== "hidden");
  if (duplicate) return res.status(409).json({ error: "Таку відповідь уже надсилали" });
  s.answers.push({ id: s.nextId++, text, status: "pending", source: "guest" });
  broadcast(s);
  res.json({ ok: true });
});

app.patch("/api/sessions/:code/answers/:id", hostOnly, (req, res) => {
  const answer = req.session.answers.find(a => a.id === Number(req.params.id));
  if (!answer) return res.status(404).json({ error: "Відповідь не знайдено" });
  const status = req.body.status;
  if (!["pending", "approved", "hidden"].includes(status)) {
    return res.status(400).json({ error: "Некоректний статус" });
  }
  answer.status = status;
  broadcast(req.session);
  res.json({ ok: true });
});

app.post("/api/sessions/:code/ai", hostOnly, async (req, res) => {
  if (!openai) return res.status(503).json({ error: "ШІ не підключено. Додайте OPENAI_API_KEY до змінних середовища." });
  const s = req.session;
  const tone = String(req.body.tone || "Зухвалий").slice(0, 40);
  const count = Math.min(15, Math.max(1, Number(req.body.count) || 10));
  try {
    const completion = await openai.chat.completions.create({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      temperature: 0.95,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "Ти автор коротких дотепних фраз для розважальної гри на корпоративі. Пиши українською, без цькування, погроз, дискримінації, сексуальних домагань і персональних даних. Поверни JSON виду {\"ideas\":[\"...\"]}. Лише короткі фрази, придатні для показу на екрані." },
        { role: "user", content: `Запитання: ${s.question}\nСтиль: ${tone}\nКількість: ${count}. Створи оригінальні короткі варіанти українською мовою.` }
      ]
    });
    const parsed = JSON.parse(completion.choices[0].message.content || "{}");
    const ideas = Array.isArray(parsed.ideas) ? parsed.ideas.slice(0, count) : [];
    const added = [];
    for (const idea of ideas) {
      const text = String(idea).trim().replace(/\s+/g, " ").slice(0, 180);
      if (!text) continue;
      const a = { id: s.nextId++, text, status: "pending", source: "ai" };
      s.answers.push(a); added.push(a);
    }
    broadcast(s);
    res.json({ ok: true, added: added.length });
  } catch (err) {
    console.error("AI generation failed:", err.message);
    res.status(502).json({ error: "Не вдалося отримати варіанти від ШІ. Спробуйте ще раз." });
  }
});

app.post("/api/sessions/:code/reset", hostOnly, (req, res) => {
  req.session.answers = [];
  req.session.question = String(req.body.question || req.session.question).trim().slice(0, 240);
  req.session.live = true;
  broadcast(req.session);
  res.json({ ok: true });
});

io.on("connection", socket => {
  socket.on("join-session", code => {
    const s = getSession(code);
    if (!s) return socket.emit("join-error", "Подію не знайдено");
    socket.join(s.code);
    socket.emit("state", publicState(s));
  });
});

app.get("/host", (_req, res) => res.sendFile(path.join(__dirname, "public", "host.html")));
app.get("/screen", (_req, res) => res.sendFile(path.join(__dirname, "public", "screen.html")));
app.get("/join", (_req, res) => res.sendFile(path.join(__dirname, "public", "guest.html")));
app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

server.listen(PORT, () => console.log(`WORD PARTY listening on ${PORT}`));

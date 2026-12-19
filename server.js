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
    code, question: "Чего сегодня нельзя делать на корпоративе?",
    live: true, answers: [], nextId: 1, hostToken: makeCode() + makeCode()
  };
  sessions.set(code, session);
  res.json({ code, hostToken: session.hostToken });
});

function hostOnly(req, res, next) {
  const s = getSession(req.params.code);
  if (!s) return res.status(404).json({ error: "Мероприятие не найдено" });
  if (req.headers["x-host-token"] !== s.hostToken) {
    return res.status(403).json({ error: "Нет доступа ведущего" });
  }
  req.session = s;
  next();
}


app.get("/api/sessions/:code/qr", async (req, res) => {
  const s = getSession(req.params.code);
  if (!s) return res.status(404).json({ error: "Мероприятие не найдено" });
  try {
    const joinUrl = `${req.protocol}://${req.get("host")}/join?code=${encodeURIComponent(s.code)}`;
    const dataUrl = await QRCode.toDataURL(joinUrl, {
      errorCorrectionLevel: "H", margin: 2, width: 560,
      color: { dark: "#111827", light: "#FFFFFF" }
    });
    res.json({ dataUrl, joinUrl });
  } catch (err) {
    res.status(500).json({ error: "Не удалось создать QR-код" });
  }
});

app.get("/api/sessions/:code", (req, res) => {
  const s = getSession(req.params.code);
  if (!s) return res.status(404).json({ error: "Мероприятие не найдено" });
  res.json({ code: s.code, question: s.question, live: s.live });
});

app.put("/api/sessions/:code/question", hostOnly, (req, res) => {
  const q = String(req.body.question || "").trim().slice(0, 240);
  if (!q) return res.status(400).json({ error: "Введите вопрос" });
  req.session.question = q;
  broadcast(req.session);
  res.json({ ok: true });
});

app.put("/api/sessions/:code/live", hostOnly, (req, res) => {
  req.session.live = Boolean(req.body.live);
  broadcast(req.session);
  res.json({ ok: true });
});

app.post("/api/sessions/:code/answers", (req, res) => {
  const s = getSession(req.params.code);
  if (!s) return res.status(404).json({ error: "Мероприятие не найдено" });
  if (!s.live) return res.status(403).json({ error: "Приём ответов остановлен" });
  const text = String(req.body.text || "").trim().replace(/\s+/g, " ").slice(0, 180);
  if (!text) return res.status(400).json({ error: "Напишите ответ" });
  if (s.answers.length >= 1000) return res.status(429).json({ error: "Лимит ответов для демо-сессии достигнут" });
  const duplicate = s.answers.some(a => a.text.toLowerCase() === text.toLowerCase() && a.status !== "hidden");
  if (duplicate) return res.status(409).json({ error: "Такой ответ уже отправляли" });
  s.answers.push({ id: s.nextId++, text, status: "pending", source: "guest" });
  broadcast(s);
  res.json({ ok: true });
});

app.patch("/api/sessions/:code/answers/:id", hostOnly, (req, res) => {
  const answer = req.session.answers.find(a => a.id === Number(req.params.id));
  if (!answer) return res.status(404).json({ error: "Ответ не найден" });
  const status = req.body.status;
  if (!["pending", "approved", "hidden"].includes(status)) {
    return res.status(400).json({ error: "Некорректный статус" });
  }
  answer.status = status;
  broadcast(req.session);
  res.json({ ok: true });
});

app.post("/api/sessions/:code/ai", hostOnly, async (req, res) => {
  if (!openai) return res.status(503).json({ error: "ИИ не подключён. Добавьте OPENAI_API_KEY в переменные окружения." });
  const s = req.session;
  const tone = String(req.body.tone || "Дерзкий").slice(0, 40);
  const count = Math.min(15, Math.max(1, Number(req.body.count) || 10));
  try {
    const completion = await openai.chat.completions.create({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      temperature: 0.95,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "Ты автор коротких остроумных фраз для развлекательной игры на корпоративе. Пиши по-русски, без травли, угроз, дискриминации, сексуальных домогательств и персональных данных. Верни JSON вида {\"ideas\":[\"...\"]}. Только фразы, пригодные для показа на проекторе." },
        { role: "user", content: `Вопрос: ${s.question}\nСтиль: ${tone}\nКоличество: ${count}. Создай оригинальные короткие варианты.` }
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
    res.status(502).json({ error: "Не удалось получить варианты от ИИ. Попробуйте ещё раз." });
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
    if (!s) return socket.emit("join-error", "Мероприятие не найдено");
    socket.join(s.code);
    socket.emit("state", publicState(s));
  });
});

app.get("/host", (_req, res) => res.sendFile(path.join(__dirname, "public", "host.html")));
app.get("/screen", (_req, res) => res.sendFile(path.join(__dirname, "public", "screen.html")));
app.get("/join", (_req, res) => res.sendFile(path.join(__dirname, "public", "guest.html")));
app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

server.listen(PORT, () => console.log(`WORD PARTY listening on ${PORT}`));

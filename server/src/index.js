import express from "express";
import cors from "cors";
import { createServer } from "http";
import { Server } from "socket.io";
import crypto from "crypto";
import { SPORTS_CATEGORIES, TAG_MAP } from "./sportsTags.js";
import { validatePostContent } from "./contentFilter.js";

const app = express();
app.use(cors());
app.use(express.json());

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: "*" },
});

const DAY_MS = 24 * 60 * 60 * 1000;

let posts = []; // 24시간 익명 게시판
const validRoomIds = new Set(SPORTS_CATEGORIES.map((c) => c.categoryId));
const loungeMessages = new Map(); // categoryId -> Message[]
SPORTS_CATEGORIES.forEach((c) => loungeMessages.set(c.categoryId, []));

// 24시간 지난 게시글 및 라운지 메시지 자동 정리 (5분마다)
setInterval(() => {
  const now = Date.now();
  posts = posts.filter((p) => p.expiresAt > now);

  for (const [catId, list] of loungeMessages.entries()) {
    loungeMessages.set(
      catId,
      list.filter((m) => m.expiresAt > now)
    );
  }
}, 5 * 60 * 1000);

function getRoomCounts() {
  const counts = {};
  for (const cat of SPORTS_CATEGORIES) {
    const room = io.sockets.adapter.rooms.get(`lounge:${cat.categoryId}`);
    counts[cat.categoryId] = room ? room.size : 0;
  }
  return counts;
}

function broadcastStats() {
  io.emit("stats_update", {
    onlineCount: io.engine.clientsCount,
    roomCounts: getRoomCounts(),
  });
}

// ----------------- REST API (익명 게시판) -----------------

app.get("/api/posts", (req, res) => {
  const now = Date.now();
  const { tag, mine } = req.query;
  const clientToken = req.header("x-client-token");

  let active = posts.filter((p) => p.expiresAt > now && !p.hidden);

  if (tag && tag !== "all") {
    active = active.filter((p) => p.tags.includes(tag));
  }
  if (mine === "true" && clientToken) {
    active = active.filter((p) => p.authorToken === clientToken);
  }

  const sanitized = active.map((p) => ({
    id: p.id,
    authorLabel: p.authorLabel,
    tags: p.tags,
    content: p.content,
    createdAt: p.createdAt,
    comments: p.comments.map((c) => ({
      id: c.id,
      authorLabel: c.authorLabel,
      content: c.content,
      createdAt: c.createdAt,
    })),
    isMine: p.authorToken === clientToken,
  }));

  res.json(sanitized);
});

app.post("/api/posts", (req, res) => {
  const clientToken = req.header("x-client-token");
  const { authorLabel, tags, content } = req.body;

  if (!clientToken) {
    return res.status(400).json({ error: "세션 정보가 없습니다." });
  }

  const validTags = Array.isArray(tags)
    ? [...new Set(tags)].filter((id) => TAG_MAP[id]).slice(0, 3)
    : [];

  if (validTags.length === 0) {
    return res.status(400).json({ error: "관심사를 1~3개 골라 주세요." });
  }

  const check = validatePostContent(content, 200);
  if (!check.ok) {
    return res.status(400).json({ error: check.reason });
  }

  const now = Date.now();
  const newPost = {
    id: `post_${crypto.randomUUID()}`,
    authorToken: clientToken,
    authorLabel: authorLabel || "익명",
    tags: validTags,
    content: check.content,
    comments: [],
    reporters: new Set(),
    hidden: false,
    createdAt: now,
    expiresAt: now + DAY_MS,
  };

  posts.unshift(newPost);
  res.status(201).json({ ok: true, id: newPost.id });
});

app.post("/api/posts/:id/comments", (req, res) => {
  const clientToken = req.header("x-client-token");
  const { authorLabel, content } = req.body;
  const post = posts.find((p) => p.id === req.params.id && !p.hidden);

  if (!post) return res.status(404).json({ error: "글을 찾을 수 없어요." });

  const check = validatePostContent(content, 120);
  if (!check.ok) return res.status(400).json({ error: check.reason });

  post.comments.push({
    id: `cmt_${crypto.randomUUID()}`,
    authorToken: clientToken,
    authorLabel: authorLabel || "익명",
    content: check.content,
    createdAt: Date.now(),
  });

  res.status(201).json({ ok: true });
});

app.post("/api/posts/:id/report", (req, res) => {
  const clientToken = req.header("x-client-token");
  const post = posts.find((p) => p.id === req.params.id);

  if (!post) return res.status(404).json({ error: "글을 찾을 수 없어요." });
  if (post.reporters.has(clientToken)) {
    return res.status(400).json({ error: "이미 신고한 글이에요." });
  }

  post.reporters.add(clientToken);
  if (post.reporters.size >= 3) {
    post.hidden = true;
  }

  res.json({ ok: true, hidden: post.hidden });
});

// ----------------- Socket.io (종목별 공개 라운지) -----------------

function leaveCurrentLounge(socket) {
  if (socket.data.loungeId) {
    socket.leave(`lounge:${socket.data.loungeId}`);
    socket.data.loungeId = null;
  }
}

io.on("connection", (socket) => {
  broadcastStats();

  socket.on("register_session", ({ clientToken, anonLabel }) => {
    socket.data.clientToken = clientToken;
    socket.data.anonLabel = anonLabel || "익명";
    broadcastStats();
  });

  socket.on("join_lounge", ({ categoryId }) => {
    if (!validRoomIds.has(categoryId)) return;
    leaveCurrentLounge(socket);

    socket.join(`lounge:${categoryId}`);
    socket.data.loungeId = categoryId;

    const now = Date.now();
    const history = (loungeMessages.get(categoryId) || [])
      .filter((m) => !m.hidden && m.expiresAt > now)
      .map(({ reporters, ...rest }) => rest);

    socket.emit("lounge_history", { categoryId, messages: history });
    broadcastStats();
  });

  socket.on("leave_lounge", () => {
    leaveCurrentLounge(socket);
    broadcastStats();
  });

  socket.on("send_lounge_message", ({ categoryId, text }) => {
    if (socket.data.loungeId !== categoryId) return;

    const check = validatePostContent(text, 300);
    if (!check.ok) {
      socket.emit("lounge_error", { message: check.reason });
      return;
    }

    const now = Date.now();
    const msg = {
      id: `msg_${crypto.randomUUID()}`,
      senderToken: socket.data.clientToken,
      senderLabel: socket.data.anonLabel || "익명",
      text: check.content,
      timestamp: now,
      expiresAt: now + DAY_MS,
      reporters: new Set(),
      hidden: false,
    };

    const list = loungeMessages.get(categoryId) || [];
    list.push(msg);
    loungeMessages.set(categoryId, list);

    const { reporters, ...publicMsg } = msg;
    io.to(`lounge:${categoryId}`).emit("receive_lounge_message", publicMsg);
  });

  socket.on("report_lounge_message", ({ categoryId, messageId }) => {
    const clientToken = socket.data.clientToken;
    const list = loungeMessages.get(categoryId) || [];
    const target = list.find((m) => m.id === messageId && !m.hidden);
    if (!target || !clientToken) return;

    if (target.reporters.has(clientToken)) {
      socket.emit("lounge_error", { message: "이미 신고한 메시지예요." });
      return;
    }

    target.reporters.add(clientToken);
    if (target.reporters.size >= 3) {
      target.hidden = true;
      io.to(`lounge:${categoryId}`).emit("lounge_message_hidden", { messageId });
    }
    socket.emit("lounge_notice", { message: "신고가 접수되었어요." });
  });

  socket.on("disconnect", () => {
    leaveCurrentLounge(socket);
    broadcastStats();
  });
});

const PORT = process.env.PORT || 4000;
httpServer.listen(PORT, () => {
  console.log(`Sports Lounge Server running on http://localhost:${PORT}`);
});
});

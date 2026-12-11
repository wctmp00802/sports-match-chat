import express from "express";
import cors from "cors";
import { createServer } from "http";
import { Server } from "socket.io";
import crypto from "crypto";
import { TAG_MAP } from "./sportsTags.js";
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
const validRoomIds = new Set(Object.keys(TAG_MAP)); // 세부 종목/리그별 방
const loungeMessages = new Map(); // roomId(tag.id) -> Message[]
validRoomIds.forEach((id) => loungeMessages.set(id, []));

// 24시간 지난 게시글 및 라운지 메시지 자동 정리 (5분마다)
setInterval(() => {
  const now = Date.now();
  posts = posts.filter((p) => p.expiresAt > now);

  for (const [roomId, list] of loungeMessages.entries()) {
    loungeMessages.set(
      roomId,
      list.filter((m) => m.expiresAt > now)
    );
  }
}, 5 * 60 * 1000);

function normalizeTwitterHandle(raw) {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^@+/, "");
  if (!cleaned) return null;
  if (!/^[A-Za-z0-9_]{1,15}$/.test(cleaned)) return "INVALID";
  return `@${cleaned}`;
}

function getRoomCounts() {
  const counts = {};
  for (const roomId of validRoomIds) {
    const room = io.sockets.adapter.rooms.get(`lounge:${roomId}`);
    counts[roomId] = room ? room.size : 0;
  }
  return counts;
}

function broadcastStats() {
  io.emit("stats_update", {
    onlineCount: io.engine.clientsCount,
    roomCounts: getRoomCounts(),
  });
}

// ----------------- REST API (익명 게시판 & 트친 신청) -----------------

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

  const sanitized = active.map((p) => {
    const isMine = p.authorToken === clientToken;

    const incomingRequests = isMine
      ? p.friendRequests
          .filter((r) => r.status !== "rejected")
          .map((r) => ({
            id: r.id,
            requesterLabel: r.requesterLabel,
            status: r.status,
            requesterTwitterId:
              r.status === "accepted" ? r.requesterTwitterId : null,
          }))
      : [];

    const myReq = !isMine
      ? p.friendRequests.find((r) => r.requesterToken === clientToken)
      : null;

    return {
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
      isMine,
      hasTwitterId: Boolean(p.authorTwitterId),
      incomingRequests,
      myRequest: myReq
        ? {
            id: myReq.id,
            status: myReq.status,
            partnerTwitterId:
              myReq.status === "accepted" ? p.authorTwitterId : null,
          }
        : null,
    };
  });

  res.json(sanitized);
});

app.post("/api/posts", (req, res) => {
  const clientToken = req.header("x-client-token");
  const { authorLabel, tags, content, twitterId } = req.body;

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

  const normalizedHandle = normalizeTwitterHandle(twitterId);
  if (normalizedHandle === "INVALID") {
    return res.status(400).json({
      error: "트위터 아이디는 영문, 숫자, 밑줄(_) 1~15자로 입력해 주세요.",
    });
  }

  const now = Date.now();
  const newPost = {
    id: `post_${crypto.randomUUID()}`,
    authorToken: clientToken,
    authorLabel: authorLabel || "익명",
    authorTwitterId: normalizedHandle, // 선택 입력 (null이면 트친 신청 비활성화)
    tags: validTags,
    content: check.content,
    comments: [],
    friendRequests: [],
    reporters: new Set(),
    hidden: false,
    createdAt: now,
    expiresAt: now + DAY_MS,
  };

  posts.unshift(newPost);
  res.status(201).json({ ok: true, id: newPost.id });
});

app.post("/api/posts/:id/friend-request", (req, res) => {
  const clientToken = req.header("x-client-token");
  const { requesterLabel, twitterId } = req.body;
  const post = posts.find((p) => p.id === req.params.id && !p.hidden);

  if (!post) return res.status(404).json({ error: "글을 찾을 수 없어요." });
  if (!post.authorTwitterId) {
    return res
      .status(400)
      .json({ error: "트친 신청을 받지 않는 게시글이에요." });
  }
  if (post.authorToken === clientToken) {
    return res
      .status(400)
      .json({ error: "본인 글에는 트친 신청을 할 수 없어요." });
  }

  const already = post.friendRequests.find(
    (r) => r.requesterToken === clientToken
  );
  if (already) {
    return res.status(400).json({ error: "이미 트친 신청을 보낸 글이에요." });
  }

  const normalizedHandle = normalizeTwitterHandle(twitterId);
  if (!normalizedHandle || normalizedHandle === "INVALID") {
    return res.status(400).json({
      error: "본인의 트위터 아이디를 영문/숫자/밑줄(_) 1~15자로 입력해 주세요.",
    });
  }

  post.friendRequests.push({
    id: `freq_${crypto.randomUUID()}`,
    requesterToken: clientToken,
    requesterLabel: requesterLabel || "익명",
    requesterTwitterId: normalizedHandle,
    status: "pending",
    createdAt: Date.now(),
  });

  res.status(201).json({ ok: true });
});

app.post("/api/posts/:id/friend-request/:reqId/respond", (req, res) => {
  const clientToken = req.header("x-client-token");
  const { action } = req.body; // "accept" | "reject"
  const post = posts.find((p) => p.id === req.params.id && !p.hidden);

  if (!post) return res.status(404).json({ error: "글을 찾을 수 없어요." });
  if (post.authorToken !== clientToken) {
    return res.status(403).json({ error: "작성자만 처리할 수 있어요." });
  }

  const target = post.friendRequests.find((r) => r.id === req.params.reqId);
  if (!target || target.status !== "pending") {
    return res.status(404).json({ error: "처리할 신청을 찾을 수 없어요." });
  }

  target.status = action === "accept" ? "accepted" : "rejected";
  res.json({ ok: true, status: target.status });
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

// ----------------- Socket.io (세부 종목별 공개 라운지) -----------------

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

  socket.on("join_lounge", ({ roomId }) => {
    if (!validRoomIds.has(roomId)) return;
    leaveCurrentLounge(socket);

    socket.join(`lounge:${roomId}`);
    socket.data.loungeId = roomId;

    const now = Date.now();
    const history = (loungeMessages.get(roomId) || [])
      .filter((m) => !m.hidden && m.expiresAt > now)
      .map(({ reporters, ...rest }) => rest);

    socket.emit("lounge_history", { roomId, messages: history });
    broadcastStats();
  });

  socket.on("leave_lounge", () => {
    leaveCurrentLounge(socket);
    broadcastStats();
  });

  socket.on("send_lounge_message", ({ roomId, text }) => {
    if (socket.data.loungeId !== roomId) return;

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

    const list = loungeMessages.get(roomId) || [];
    list.push(msg);
    loungeMessages.set(roomId, list);

    const { reporters, ...publicMsg } = msg;
    io.to(`lounge:${roomId}`).emit("receive_lounge_message", publicMsg);
  });

  socket.on("report_lounge_message", ({ roomId, messageId }) => {
    const clientToken = socket.data.clientToken;
    const list = loungeMessages.get(roomId) || [];
    const target = list.find((m) => m.id === messageId && !m.hidden);
    if (!target || !clientToken) return;

    if (target.reporters.has(clientToken)) {
      socket.emit("lounge_error", { message: "이미 신고한 메시지예요." });
      return;
    }

    target.reporters.add(clientToken);
    if (target.reporters.size >= 3) {
      target.hidden = true;
      io.to(`lounge:${roomId}`).emit("lounge_message_hidden", { messageId });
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

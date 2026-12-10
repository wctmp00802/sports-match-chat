import express from "express";
import cors from "cors";
import { createServer } from "http";
import { Server } from "socket.io";
import crypto from "crypto";
import matcher from "./matcher.js";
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
let posts = []; // 24시간 휘발성 익명 게시판 저장소
const tokenToSocket = new Map(); // clientToken -> socketId

// 만료된 게시글 자동 정리 (5분마다)
setInterval(() => {
  const now = Date.now();
  posts = posts.filter((p) => p.expiresAt > now);
}, 5 * 60 * 1000);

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

  // 클라이언트에 authorToken 원본은 노출하지 않고 isMine / isOnline만 전달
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
    isOnline: tokenToSocket.has(p.authorToken),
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
    post.hidden = true; // 3회 이상 신고 누적 시 자동 숨김
  }

  res.json({ ok: true, hidden: post.hidden });
});

// ----------------- Socket.io (매칭 & 실시간 채팅) -----------------

function leaveCurrentRoom(socket) {
  const roomId = socket.data.roomId;
  if (roomId) {
    socket.to(roomId).emit("partner_left");
    socket.leave(roomId);
    socket.data.roomId = null;
  }
}

// 1초마다 대기열 스캔하여 매칭 성사
setInterval(() => {
  const pairs = matcher.findMatches();
  pairs.forEach(({ userA, userB, commonLabels, matchType }) => {
    const socketA = io.sockets.sockets.get(userA.socketId);
    const socketB = io.sockets.sockets.get(userB.socketId);
    if (!socketA || !socketB) return;

    const roomId = `room_${crypto.randomUUID()}`;
    socketA.join(roomId);
    socketB.join(roomId);
    socketA.data.roomId = roomId;
    socketB.data.roomId = roomId;

    io.to(roomId).emit("match_found", {
      roomId,
      commonLabels,
      matchType,
    });
  });
}, 1000);

io.on("connection", (socket) => {
  io.emit("online_count", io.engine.clientsCount);

  socket.on("register_session", ({ clientToken, anonLabel }) => {
    socket.data.clientToken = clientToken;
    socket.data.anonLabel = anonLabel;
    tokenToSocket.set(clientToken, socket.id);
    io.emit("online_count", io.engine.clientsCount);
  });

  socket.on("join_queue", ({ tags }) => {
    leaveCurrentRoom(socket);
    matcher.add(socket.id, Array.isArray(tags) ? tags : []);
  });

  socket.on("cancel_queue", () => {
    matcher.remove(socket.id);
  });

  socket.on("send_message", ({ roomId, text }) => {
    const clean = (text || "").trim();
    if (!clean || socket.data.roomId !== roomId) return;
    io.to(roomId).emit("receive_message", {
      senderId: socket.id,
      text: clean.slice(0, 500),
      timestamp: Date.now(),
    });
  });

  socket.on("leave_room", () => {
    matcher.remove(socket.id);
    leaveCurrentRoom(socket);
  });

  // 게시판에서 '채팅 신청' 클릭 시 작성자에게 실시간 초대
  socket.on("request_board_chat", ({ postId }) => {
    const post = posts.find((p) => p.id === postId && !p.hidden);
    if (!post) {
      socket.emit("board_chat_error", { message: "삭제되었거나 만료된 글이에요." });
      return;
    }

    const targetSocketId = tokenToSocket.get(post.authorToken);
    if (!targetSocketId) {
      socket.emit("board_chat_error", { message: "작성자가 현재 오프라인 상태예요." });
      return;
    }
    if (targetSocketId === socket.id) {
      socket.emit("board_chat_error", { message: "본인 글에는 채팅을 신청할 수 없어요." });
      return;
    }

    io.to(targetSocketId).emit("incoming_chat_request", {
      fromSocketId: socket.id,
      fromLabel: socket.data.anonLabel || "익명",
      postPreview: post.content.slice(0, 30),
    });

    socket.emit("board_chat_sent", { message: "상대방에게 채팅 신청을 보냈어요!" });
  });

  socket.on("accept_board_chat", ({ fromSocketId }) => {
    const requester = io.sockets.sockets.get(fromSocketId);
    if (!requester) {
      socket.emit("board_chat_error", { message: "신청한 상대방이 나갔어요." });
      return;
    }

    matcher.remove(socket.id);
    matcher.remove(requester.id);
    leaveCurrentRoom(socket);
    leaveCurrentRoom(requester);

    const roomId = `board_${crypto.randomUUID()}`;
    socket.join(roomId);
    requester.join(roomId);
    socket.data.roomId = roomId;
    requester.data.roomId = roomId;

    io.to(roomId).emit("match_found", {
      roomId,
      commonLabels: ["게시판 연결"],
      matchType: "게시판 채팅",
    });
  });

  socket.on("disconnect", () => {
    matcher.remove(socket.id);
    leaveCurrentRoom(socket);
    if (
      socket.data.clientToken &&
      tokenToSocket.get(socket.data.clientToken) === socket.id
    ) {
      tokenToSocket.delete(socket.data.clientToken);
    }
    io.emit("online_count", io.engine.clientsCount);
  });
});

const PORT = process.env.PORT || 4000;
httpServer.listen(PORT, () => {
  console.log(`Sports Match Server running on http://localhost:${PORT}`);
});
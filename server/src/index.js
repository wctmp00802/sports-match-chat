import express from "express";
import cors from "cors";
import { createServer } from "http";
import { Server } from "socket.io";
import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import { TAG_MAP } from "./sportsTags.js";
import { validatePostContent } from "./contentFilter.js";

const app = express();
app.use(cors());
app.use(express.json());

const httpServer = createServer(app);
// CPU 최적화 ②: WebSocket 우선 + Ping 간격 45초로 확대
const io = new Server(httpServer, {
  cors: { origin: "*" },
  transports: ["websocket", "polling"],
  pingInterval: 45000,
  pingTimeout: 20000,
});

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_KEY
);

const DAY_MS = 24 * 60 * 60 * 1000;
const validRoomIds = new Set(Object.keys(TAG_MAP));

// CPU 최적화 ⑤: 도배 방지 (Rate Limiter)
const rateLimitMap = new Map();
function isRateLimited(key, cooldownMs) {
  const now = Date.now();
  const last = rateLimitMap.get(key) || 0;
  if (now - last < cooldownMs) return true;
  rateLimitMap.set(key, now);
  return false;
}

// CPU 최적화 ③: 게시판 5초 메모리 캐시
let postsCache = { data: null, updatedAt: 0 };
function invalidatePostsCache() {
  postsCache = { data: null, updatedAt: 0 };
}

async function getActivePostsFromDB() {
  const now = Date.now();
  if (postsCache.data && now - postsCache.updatedAt < 5000) {
    return postsCache.data;
  }

  const { data, error } = await supabase
    .from("posts")
    .select("*, comments(*), friend_requests(*)")
    .eq("hidden", false)
    .gt("expires_at", now)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("DB fetch posts error:", error);
    return postsCache.data || [];
  }

  postsCache = { data: data || [], updatedAt: now };
  return postsCache.data;
}

// CPU 최적화 ③: 만료 데이터 정리 (1시간마다 1회)
setInterval(async () => {
  const now = Date.now();
  await supabase.from("posts").delete().lte("expires_at", now);
  await supabase.from("lounge_messages").delete().lte("expires_at", now);
  rateLimitMap.clear();
  invalidatePostsCache();
}, 60 * 60 * 1000);

// CPU 최적화 ①: 접속자·방 인원수 4초에 최대 1회만 브로드캐스트
let statsTimer = null;
function getRoomCounts() {
  const counts = {};
  for (const roomId of validRoomIds) {
    const room = io.sockets.adapter.rooms.get(`lounge:${roomId}`);
    counts[roomId] = room ? room.size : 0;
  }
  return counts;
}

function scheduleBroadcastStats() {
  if (statsTimer) return;
  statsTimer = setTimeout(() => {
    statsTimer = null;
    io.emit("stats_update", {
      onlineCount: io.engine.clientsCount,
      roomCounts: getRoomCounts(),
    });
  }, 4000);
}

// CPU 최적화 ④: 특정 작성자의 대기 중 트친 신청 개수만 계산해 해당 유저에게 푸시
async function pushPendingRequestCount(clientToken) {
  if (!clientToken) return;
  const now = Date.now();
  const { count, error } = await supabase
    .from("friend_requests")
    .select("id, posts!inner(author_token, expires_at, hidden)", {
      count: "exact",
      head: true,
    })
    .eq("status", "pending")
    .eq("posts.author_token", clientToken)
    .eq("posts.hidden", false)
    .gt("posts.expires_at", now);

  if (!error) {
    io.to(`user:${clientToken}`).emit("pending_requests_count", {
      count: count || 0,
    });
  }
}

function normalizeTwitterHandle(raw) {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^@+/, "");
  if (!cleaned) return null;
  if (!/^[A-Za-z0-9_]{1,15}$/.test(cleaned)) return "INVALID";
  return `@${cleaned}`;
}

// ----------------- REST API (익명 게시판 & 트친 신청) -----------------

app.get("/api/posts", async (req, res) => {
  const { tag, mine } = req.query;
  const clientToken = req.header("x-client-token");

  let active = await getActivePostsFromDB();

  if (tag && tag !== "all") {
    active = active.filter((p) => (p.tags || []).includes(tag));
  }
  if (mine === "true" && clientToken) {
    active = active.filter((p) => p.author_token === clientToken);
  }

  const sanitized = active.map((p) => {
    const isMine = p.author_token === clientToken;
    const reqList = p.friend_requests || [];
    const cmtList = [...(p.comments || [])].sort(
      (a, b) => a.created_at - b.created_at
    );

    const incomingRequests = isMine
      ? reqList
          .filter((r) => r.status !== "rejected")
          .map((r) => ({
            id: r.id,
            requesterLabel: r.requester_label,
            status: r.status,
            requesterTwitterId:
              r.status === "accepted" ? r.requester_twitter_id : null,
          }))
      : [];

    const myReq = !isMine
      ? reqList.find((r) => r.requester_token === clientToken)
      : null;

    return {
      id: p.id,
      authorLabel: p.author_label,
      tags: p.tags || [],
      content: p.content,
      createdAt: p.created_at,
      comments: cmtList.map((c) => ({
        id: c.id,
        authorLabel: c.author_label,
        content: c.content,
        createdAt: c.created_at,
        isMine: c.author_token === clientToken,
      })),
      isMine,
      hasTwitterId: Boolean(p.author_twitter_id),
      incomingRequests,
      myRequest: myReq
        ? {
            id: myReq.id,
            status: myReq.status,
            partnerTwitterId:
              myReq.status === "accepted" ? p.author_twitter_id : null,
          }
        : null,
    };
  });

  res.json(sanitized);
});

app.post("/api/posts", async (req, res) => {
  const clientToken = req.header("x-client-token");
  const { authorLabel, tags, content, twitterId } = req.body;

  if (!clientToken) {
    return res.status(400).json({ error: "세션 정보가 없습니다." });
  }
  if (isRateLimited(`post:${clientToken}`, 3000)) {
    return res.status(429).json({ error: "3초 뒤에 다시 등록해 주세요." });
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
  const id = `post_${crypto.randomUUID()}`;
  const { error } = await supabase.from("posts").insert({
    id,
    author_token: clientToken,
    author_label: authorLabel || "익명",
    author_twitter_id: normalizedHandle,
    tags: validTags,
    content: check.content,
    reporters: [],
    hidden: false,
    created_at: now,
    expires_at: now + DAY_MS,
  });

  if (error) return res.status(500).json({ error: "저장에 실패했어요." });
  invalidatePostsCache();
  res.status(201).json({ ok: true, id });
});

// 본인 게시글 수정
app.patch("/api/posts/:id", async (req, res) => {
  const clientToken = req.header("x-client-token");
  const { content } = req.body;

  const { data: post } = await supabase
    .from("posts")
    .select("id, author_token")
    .eq("id", req.params.id)
    .single();

  if (!post) return res.status(404).json({ error: "글을 찾을 수 없어요." });
  if (post.author_token !== clientToken) {
    return res.status(403).json({ error: "본인 글만 수정할 수 있어요." });
  }

  const check = validatePostContent(content, 200);
  if (!check.ok) return res.status(400).json({ error: check.reason });

  const { error } = await supabase
    .from("posts")
    .update({ content: check.content })
    .eq("id", req.params.id);

  if (error) return res.status(500).json({ error: "수정에 실패했어요." });
  invalidatePostsCache();
  res.json({ ok: true });
});

// 본인 게시글 삭제
app.delete("/api/posts/:id", async (req, res) => {
  const clientToken = req.header("x-client-token");

  const { data: post } = await supabase
    .from("posts")
    .select("id, author_token")
    .eq("id", req.params.id)
    .single();

  if (!post) return res.status(404).json({ error: "글을 찾을 수 없어요." });
  if (post.author_token !== clientToken) {
    return res.status(403).json({ error: "본인 글만 삭제할 수 있어요." });
  }

  const { error } = await supabase
    .from("posts")
    .delete()
    .eq("id", req.params.id);

  if (error) return res.status(500).json({ error: "삭제에 실패했어요." });
  invalidatePostsCache();
  pushPendingRequestCount(clientToken);
  res.json({ ok: true });
});

app.post("/api/posts/:id/friend-request", async (req, res) => {
  const clientToken = req.header("x-client-token");
  const { requesterLabel, twitterId } = req.body;

  if (isRateLimited(`freq:${clientToken}`, 3000)) {
    return res.status(429).json({ error: "잠시 후 다시 시도해 주세요." });
  }

  const { data: post } = await supabase
    .from("posts")
    .select("id, author_token, author_twitter_id, hidden")
    .eq("id", req.params.id)
    .single();

  if (!post || post.hidden) {
    return res.status(404).json({ error: "글을 찾을 수 없어요." });
  }
  if (!post.author_twitter_id) {
    return res
      .status(400)
      .json({ error: "트친 신청을 받지 않는 게시글이에요." });
  }
  if (post.author_token === clientToken) {
    return res
      .status(400)
      .json({ error: "본인 글에는 트친 신청을 할 수 없어요." });
  }

  const { data: existing } = await supabase
    .from("friend_requests")
    .select("id")
    .eq("post_id", post.id)
    .eq("requester_token", clientToken)
    .maybeSingle();

  if (existing) {
    return res.status(400).json({ error: "이미 트친 신청을 보낸 글이에요." });
  }

  const normalizedHandle = normalizeTwitterHandle(twitterId);
  if (!normalizedHandle || normalizedHandle === "INVALID") {
    return res.status(400).json({
      error: "본인의 트위터 아이디를 영문/숫자/밑줄(_) 1~15자로 입력해 주세요.",
    });
  }

  const { error } = await supabase.from("friend_requests").insert({
    id: `freq_${crypto.randomUUID()}`,
    post_id: post.id,
    requester_token: clientToken,
    requester_label: requesterLabel || "익명",
    requester_twitter_id: normalizedHandle,
    status: "pending",
    created_at: Date.now(),
  });

  if (error) return res.status(500).json({ error: "신청에 실패했어요." });
  invalidatePostsCache();
  pushPendingRequestCount(post.author_token);
  res.status(201).json({ ok: true });
});

app.post("/api/posts/:id/friend-request/:reqId/respond", async (req, res) => {
  const clientToken = req.header("x-client-token");
  const { action } = req.body;

  const { data: post } = await supabase
    .from("posts")
    .select("id, author_token, hidden")
    .eq("id", req.params.id)
    .single();

  if (!post || post.hidden) {
    return res.status(404).json({ error: "글을 찾을 수 없어요." });
  }
  if (post.author_token !== clientToken) {
    return res.status(403).json({ error: "작성자만 처리할 수 있어요." });
  }

  const nextStatus = action === "accept" ? "accepted" : "rejected";
  const { error } = await supabase
    .from("friend_requests")
    .update({ status: nextStatus })
    .eq("id", req.params.reqId)
    .eq("post_id", post.id)
    .eq("status", "pending");

  if (error) return res.status(500).json({ error: "처리에 실패했어요." });
  invalidatePostsCache();
  pushPendingRequestCount(clientToken);
  res.json({ ok: true, status: nextStatus });
});

app.post("/api/posts/:id/comments", async (req, res) => {
  const clientToken = req.header("x-client-token");
  const { authorLabel, content } = req.body;

  if (isRateLimited(`cmt:${clientToken}`, 3000)) {
    return res.status(429).json({ error: "3초 뒤에 다시 작성해 주세요." });
  }

  const check = validatePostContent(content, 120);
  if (!check.ok) return res.status(400).json({ error: check.reason });

  const { error } = await supabase.from("comments").insert({
    id: `cmt_${crypto.randomUUID()}`,
    post_id: req.params.id,
    author_token: clientToken,
    author_label: authorLabel || "익명",
    content: check.content,
    created_at: Date.now(),
  });

  if (error) return res.status(500).json({ error: "댓글 등록에 실패했어요." });
  invalidatePostsCache();
  res.status(201).json({ ok: true });
});

// 본인 댓글 삭제
app.delete("/api/posts/:id/comments/:commentId", async (req, res) => {
  const clientToken = req.header("x-client-token");

  const { data: comment } = await supabase
    .from("comments")
    .select("id, author_token")
    .eq("id", req.params.commentId)
    .eq("post_id", req.params.id)
    .single();

  if (!comment) return res.status(404).json({ error: "댓글을 찾을 수 없어요." });
  if (comment.author_token !== clientToken) {
    return res.status(403).json({ error: "본인 댓글만 삭제할 수 있어요." });
  }

  const { error } = await supabase
    .from("comments")
    .delete()
    .eq("id", req.params.commentId);

  if (error) return res.status(500).json({ error: "삭제에 실패했어요." });
  invalidatePostsCache();
  res.json({ ok: true });
});

app.post("/api/posts/:id/report", async (req, res) => {
  const clientToken = req.header("x-client-token");
  const { data: post } = await supabase
    .from("posts")
    .select("id, reporters, hidden")
    .eq("id", req.params.id)
    .single();

  if (!post) return res.status(404).json({ error: "글을 찾을 수 없어요." });
  const reporters = Array.isArray(post.reporters) ? post.reporters : [];
  if (reporters.includes(clientToken)) {
    return res.status(400).json({ error: "이미 신고한 글이에요." });
  }

  const nextReporters = [...reporters, clientToken];
  const hidden = nextReporters.length >= 3;
  await supabase
    .from("posts")
    .update({ reporters: nextReporters, hidden })
    .eq("id", post.id);

  invalidatePostsCache();
  res.json({ ok: true, hidden });
});

// ----------------- Socket.io (세부 종목별 공개 라운지) -----------------

function leaveCurrentLounge(socket) {
  if (socket.data.loungeId) {
    socket.leave(`lounge:${socket.data.loungeId}`);
    socket.data.loungeId = null;
  }
}

io.on("connection", (socket) => {
  scheduleBroadcastStats();

  socket.on("register_session", ({ clientToken, anonLabel }) => {
    socket.data.clientToken = clientToken;
    socket.data.anonLabel = anonLabel || "익명";
    if (clientToken) {
      socket.join(`user:${clientToken}`);
      pushPendingRequestCount(clientToken);
    }
    scheduleBroadcastStats();
  });

  socket.on("join_lounge", async ({ roomId }) => {
    if (!validRoomIds.has(roomId)) return;
    leaveCurrentLounge(socket);

    socket.join(`lounge:${roomId}`);
    socket.data.loungeId = roomId;

    // 최근 24시간 내 메시지 중 최신 100개만 조회
    const now = Date.now();
    const { data } = await supabase
      .from("lounge_messages")
      .select("id, sender_token, sender_label, text, timestamp")
      .eq("room_id", roomId)
      .eq("hidden", false)
      .gt("expires_at", now)
      .order("timestamp", { ascending: false })
      .limit(100);

    const history = (data || []).reverse().map((m) => ({
      id: m.id,
      senderToken: m.sender_token,
      senderLabel: m.sender_label,
      text: m.text,
      timestamp: m.timestamp,
    }));

    socket.emit("lounge_history", { roomId, messages: history });
    scheduleBroadcastStats();
  });

  socket.on("leave_lounge", () => {
    leaveCurrentLounge(socket);
    scheduleBroadcastStats();
  });

  socket.on("send_lounge_message", async ({ roomId, text }) => {
    if (socket.data.loungeId !== roomId) return;
    if (isRateLimited(`chat:${socket.data.clientToken || socket.id}`, 1000)) {
      socket.emit("lounge_error", { message: "메시지는 1초에 한 번만 보낼 수 있어요." });
      return;
    }

    const check = validatePostContent(text, 300);
    if (!check.ok) {
      socket.emit("lounge_error", { message: check.reason });
      return;
    }

    const now = Date.now();
    const id = `msg_${crypto.randomUUID()}`;
    const senderToken = socket.data.clientToken;
    const senderLabel = socket.data.anonLabel || "익명";

    const { error } = await supabase.from("lounge_messages").insert({
      id,
      room_id: roomId,
      sender_token: senderToken,
      sender_label: senderLabel,
      text: check.content,
      reporters: [],
      hidden: false,
      timestamp: now,
      expires_at: now + DAY_MS,
    });

    if (error) {
      socket.emit("lounge_error", { message: "메시지 전송에 실패했어요." });
      return;
    }

    io.to(`lounge:${roomId}`).emit("receive_lounge_message", {
      id,
      senderToken,
      senderLabel,
      text: check.content,
      timestamp: now,
    });
  });

  socket.on("report_lounge_message", async ({ roomId, messageId }) => {
    const clientToken = socket.data.clientToken;
    if (!clientToken) return;

    const { data: target } = await supabase
      .from("lounge_messages")
      .select("id, reporters, hidden")
      .eq("id", messageId)
      .single();

    if (!target || target.hidden) return;
    const reporters = Array.isArray(target.reporters) ? target.reporters : [];
    if (reporters.includes(clientToken)) {
      socket.emit("lounge_error", { message: "이미 신고한 메시지예요." });
      return;
    }

    const nextReporters = [...reporters, clientToken];
    const hidden = nextReporters.length >= 3;
    await supabase
      .from("lounge_messages")
      .update({ reporters: nextReporters, hidden })
      .eq("id", messageId);

    if (hidden) {
      io.to(`lounge:${roomId}`).emit("lounge_message_hidden", { messageId });
    }
    socket.emit("lounge_notice", { message: "신고가 접수되었어요." });
  });

  socket.on("disconnect", () => {
    leaveCurrentLounge(socket);
    scheduleBroadcastStats();
  });
});

const PORT = process.env.PORT || 4000;
httpServer.listen(PORT, () => {
  console.log(`Sports Lounge Server running on http://localhost:${PORT}`);
});

import React, { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import { SPORTS_CATEGORIES } from "./sportsTags.js";
import ChatView from "./components/ChatView.jsx";
import BoardView from "./components/BoardView.jsx";

const SERVER_URL = import.meta.env.VITE_SERVER_URL || "http://localhost:4000";

function getOrCreateSession() {
  let token = localStorage.getItem("sports_client_token");
  let anonNum = localStorage.getItem("sports_anon_num");
  if (!token) {
    token = crypto.randomUUID();
    localStorage.setItem("sports_client_token", token);
  }
  if (!anonNum) {
    anonNum = String(Math.floor(1000 + Math.random() * 9000));
    localStorage.setItem("sports_anon_num", anonNum);
  }
  return { clientToken: token, anonLabel: `익명 ${anonNum}` };
}

export default function App() {
  const session = useMemo(() => getOrCreateSession(), []);
  const socketRef = useRef(null);

  const [view, setView] = useState("HOME"); // HOME | WAITING | CHATTING | BOARD
  const [selectedTags, setSelectedTags] = useState([]);
  const [onlineCount, setOnlineCount] = useState(0);
  const [roomInfo, setRoomInfo] = useState(null);
  const [messages, setMessages] = useState([]);
  const [partnerLeft, setPartnerLeft] = useState(false);
  const [incomingReq, setIncomingReq] = useState(null);

  useEffect(() => {
    const socket = io(SERVER_URL);
    socketRef.current = socket;

    socket.on("connect", () => {
      socket.emit("register_session", session);
    });

    socket.on("online_count", (count) => setOnlineCount(count));

    socket.on("match_found", (info) => {
      setRoomInfo(info);
      setMessages([]);
      setPartnerLeft(false);
      setIncomingReq(null);
      setView("CHATTING");
    });

    socket.on("receive_message", (msg) => {
      setMessages((prev) => [...prev, msg]);
    });

    socket.on("partner_left", () => setPartnerLeft(true));

    socket.on("incoming_chat_request", (req) => setIncomingReq(req));
    socket.on("board_chat_sent", ({ message }) => alert(message));
    socket.on("board_chat_error", ({ message }) => alert(message));

    return () => socket.disconnect();
  }, [session]);

  const toggleTag = (id) => {
    setSelectedTags((prev) => {
      if (prev.includes(id)) return prev.filter((t) => t !== id);
      if (prev.length >= 3) return prev;
      return [...prev, id];
    });
  };

  const startMatching = () => {
    socketRef.current?.emit("join_queue", { tags: selectedTags });
    setView("WAITING");
  };

  const cancelMatching = () => {
    socketRef.current?.emit("cancel_queue");
    setView("HOME");
  };

  const sendMessage = (text) => {
    if (!roomInfo) return;
    socketRef.current?.emit("send_message", { roomId: roomInfo.roomId, text });
  };

  const leaveChat = () => {
    socketRef.current?.emit("leave_room");
    setRoomInfo(null);
    setView("HOME");
  };

  const statusLabel = {
    HOME: "대기 중",
    WAITING: "매칭 중...",
    CHATTING: "채팅 중",
    BOARD: "익명 게시판",
  }[view];

  return (
    <div className="app-shell">
      <header className="top-bar">
        <h1>스포츠 랜덤 트친 사귀기</h1>
        <span className="status-text">{statusLabel}</span>
      </header>

      {view === "HOME" && (
        <>
          <div className="section-header">
            <h2>관심사를 골라 주세요</h2>
            <span className="counter-badge">선택 {selectedTags.length}/3</span>
          </div>
          <p className="desc">
            같은 관심사를 가진 사람과 먼저 연결돼요. 최대 3개까지 고를 수 있어요.
            고르지 않으면 아무나 랜덤으로 연결돼요.
          </p>
          <div className="online-badge">지금 접속 중 · {onlineCount}명</div>

          {SPORTS_CATEGORIES.map((cat) => (
            <div key={cat.categoryId} className="category-block">
              <div className="category-title">{cat.categoryName}</div>
              <div className="tag-grid">
                {cat.tags.map((tag) => (
                  <button
                    key={tag.id}
                    type="button"
                    className={`tag-pill ${
                      selectedTags.includes(tag.id) ? "selected" : ""
                    }`}
                    onClick={() => toggleTag(tag.id)}
                  >
                    {tag.label}
                  </button>
                ))}
              </div>
            </div>
          ))}

          <div className="notice-box">
            대화는 익명으로 진행되며 서버에 저장되지 않아요. 개인 정보(이름, 연락처,
            학교, 주소 등)는 공유하지 마세요. 이 서비스는 만 14세 이상만 이용할 수
            있어요.
          </div>

          <div className="action-stack">
            <button className="btn-soft" onClick={() => setView("BOARD")}>
              튕겼다면 여기로
            </button>
            <button className="btn-pink" onClick={startMatching}>
              채팅시작
            </button>
          </div>
        </>
      )}

      {view === "WAITING" && (
        <div className="waiting-card">
          <div className="spinner" />
          <h3 style={{ marginBottom: 8 }}>비슷한 스포츠 팬을 찾고 있어요...</h3>
          <p className="desc" style={{ marginBottom: 20 }}>
            10초 이상 기다리면 같은 종목군, 20초가 지나면 전체 랜덤으로 범위를 넓혀요.
          </p>
          <button className="btn-soft" onClick={cancelMatching}>
            매칭 취소
          </button>
        </div>
      )}

      {view === "CHATTING" && roomInfo && (
        <ChatView
          roomInfo={roomInfo}
          messages={messages}
          partnerLeft={partnerLeft}
          mySocketId={socketRef.current?.id}
          onSend={sendMessage}
          onLeave={leaveChat}
          onRematch={startMatching}
        />
      )}

      {view === "BOARD" && (
        <BoardView
          serverUrl={SERVER_URL}
          session={session}
          onBack={() => setView("HOME")}
          onRequestChat={(postId) =>
            socketRef.current?.emit("request_board_chat", { postId })
          }
        />
      )}

      {incomingReq && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3 style={{ marginBottom: 8 }}>채팅 신청이 왔어요!</h3>
            <p className="desc">
              <strong>{incomingReq.fromLabel}</strong>님이 게시판 글을 보고 대화를
              신청했어요.
            </p>
            <p style={{ fontSize: 12, color: "#666" }}>
              "{incomingReq.postPreview}..."
            </p>
            <div className="modal-actions">
              <button
                className="btn-soft"
                onClick={() => setIncomingReq(null)}
              >
                거절
              </button>
              <button
                className="btn-pink"
                style={{ padding: 12 }}
                onClick={() =>
                  socketRef.current?.emit("accept_board_chat", {
                    fromSocketId: incomingReq.fromSocketId,
                  })
                }
              >
                수락하기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

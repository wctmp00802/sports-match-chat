import React, { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import LoungeView from "./components/LoungeView.jsx";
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
  const activeRoomRef = useRef(null);

  const [tab, setTab] = useState("LOUNGE");
  const [showNotice, setShowNotice] = useState(true);
  const [onlineCount, setOnlineCount] = useState(0);
  const [roomCounts, setRoomCounts] = useState({});
  const [activeRoomId, setActiveRoomId] = useState(null);
  const [loungeMessages, setLoungeMessages] = useState([]);
  const [pendingReqCount, setPendingReqCount] = useState(0);

  useEffect(() => {
    activeRoomRef.current = activeRoomId;
  }, [activeRoomId]);

  useEffect(() => {
    const socket = io(SERVER_URL, {
      transports: ["websocket", "polling"],
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      socket.emit("register_session", session);
      // 서버 재부팅 후 재연결 시 보던 라운지 자동 재입장
      if (activeRoomRef.current) {
        socket.emit("join_lounge", { roomId: activeRoomRef.current });
      }
    });

    socket.on("stats_update", ({ onlineCount: oc, roomCounts: rc }) => {
      setOnlineCount(oc);
      setRoomCounts(rc || {});
    });

    socket.on("pending_requests_count", ({ count }) => {
      setPendingReqCount(count || 0);
    });

    socket.on("lounge_history", ({ roomId, messages }) => {
      setActiveRoomId(roomId);
      setLoungeMessages(messages);
    });

    socket.on("receive_lounge_message", (msg) => {
      setLoungeMessages((prev) => [...prev.slice(-99), msg]);
    });

    socket.on("lounge_message_hidden", ({ messageId }) => {
      setLoungeMessages((prev) => prev.filter((m) => m.id !== messageId));
    });

    socket.on("lounge_error", ({ message }) => alert(message));
    socket.on("lounge_notice", ({ message }) => alert(message));

    return () => socket.disconnect();
  }, [session]);

  const joinRoom = (roomId) => {
    socketRef.current?.emit("join_lounge", { roomId });
  };

  const leaveRoom = () => {
    socketRef.current?.emit("leave_lounge");
    setActiveRoomId(null);
    setLoungeMessages([]);
  };

  const handleTabChange = (nextTab) => {
    if (nextTab === "BOARD" && activeRoomId) {
      leaveRoom();
    }
    setTab(nextTab);
  };

  return (
    <div className="app-shell">
      <header className="top-bar">
        <h1>스포츠 라운지</h1>
        <span className="status-text">접속 중 {onlineCount}명</span>
      </header>

      <nav className="tab-bar">
        <button
          className={`tab-btn ${tab === "LOUNGE" ? "active" : ""}`}
          onClick={() => handleTabChange("LOUNGE")}
        >
          공개 라운지
        </button>
        <button
          className={`tab-btn ${tab === "BOARD" ? "active" : ""}`}
          onClick={() => handleTabChange("BOARD")}
        >
          트친소 게시판
          {pendingReqCount > 0 && (
            <span className="notif-badge">{pendingReqCount}</span>
          )}
        </button>
      </nav>

      {tab === "LOUNGE" ? (
        <LoungeView
          activeRoomId={activeRoomId}
          roomCounts={roomCounts}
          messages={loungeMessages}
          myToken={session.clientToken}
          onJoinRoom={joinRoom}
          onLeaveRoom={leaveRoom}
          onSendMessage={(text) =>
            socketRef.current?.emit("send_lounge_message", {
              roomId: activeRoomId,
              text,
            })
          }
          onReportMessage={(messageId) =>
            socketRef.current?.emit("report_lounge_message", {
              roomId: activeRoomId,
              messageId,
            })
          }
        />
      ) : (
        <BoardView
          serverUrl={SERVER_URL}
          session={session}
          pendingReqCount={pendingReqCount}
        />
      )}

      {showNotice && (
        <div className="modal-backdrop">
          <div
            className="modal-card notice-modal"
            style={{
              background: "linear-gradient(135deg, #ef4444, #dc2626)",
              color: "#ffffff",
              border: "none",
              boxShadow: "0 10px 28px rgba(220, 38, 38, 0.35)",
            }}
          >
            <h3
              className="notice-modal-title"
              style={{ color: "#ffffff", fontSize: 18, fontWeight: 800 }}
            >
              🚨 서비스 운영 중단 안내
            </h3>
            <div
              className="notice-modal-body"
              style={{ color: "#fef2f2", lineHeight: 1.6 }}
            >
              <p>
                예상보다 많은 분들이 찾아주신 덕분에 무료 서버의 트래픽 한도를
                모두 소진하여, 아쉽게도 서비스 운영이 중단되었습니다.
              </p>
              <p>
                개인이 무료 플랜으로 운영하던 작은 공간이라 비용 부담으로 트래픽
                한도를 늘리기 어려운 점 너그러이 양해 부탁드립니다.
              </p>
              <p
                style={{
                  color: "#ffffff",
                  fontWeight: 700,
                  marginTop: 12,
                  paddingTop: 10,
                  borderTop: "1px solid rgba(255, 255, 255, 0.25)",
                }}
              >
                그동안 이용해 주시고 함께 즐겨주신 모든 분들께 진심으로
                감사드립니다!
              </p>
            </div>
            <button
              className="btn-pink"
              style={{
                marginTop: 18,
                padding: "12px",
                background: "#ffffff",
                color: "#dc2626",
                fontWeight: 800,
              }}
              onClick={() => setShowNotice(false)}
            >
              확인
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

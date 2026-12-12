import React, { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./supabaseClient.js";
import { validateContent } from "./contentFilter.js";
import LoungeView from "./components/LoungeView.jsx";
import BoardView from "./components/BoardView.jsx";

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
  const presenceChannelRef = useRef(null);
  const lastSendRef = useRef(0);

  const [tab, setTab] = useState("LOUNGE");
  const [showNotice, setShowNotice] = useState(true);
  const [onlineCount, setOnlineCount] = useState(1);
  const [roomCounts, setRoomCounts] = useState({});
  const [activeRoomId, setActiveRoomId] = useState(null);
  const [loungeMessages, setLoungeMessages] = useState([]);
  const [pendingReqCount, setPendingReqCount] = useState(0);

  const refreshPendingCount = async () => {
    const { data } = await supabase.rpc("get_pending_request_count", {
      p_token: session.clientToken,
    });
    if (typeof data === "number") setPendingReqCount(data);
  };

  // 1. 전체 접속자 수 & 방별 인원수 (Supabase Presence)
  useEffect(() => {
    refreshPendingCount();

    const channel = supabase.channel("global-presence", {
      config: { presence: { key: session.clientToken } },
    });
    presenceChannelRef.current = channel;

    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        const users = Object.values(state).flat();
        setOnlineCount(users.length);

        const counts = {};
        users.forEach((u) => {
          if (u.roomId) counts[u.roomId] = (counts[u.roomId] || 0) + 1;
        });
        setRoomCounts(counts);
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({ roomId: null });
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session.clientToken]);

  // 2. 방 입장 시 최근 30개 메시지 조회 + 실시간 구독
  useEffect(() => {
    if (!activeRoomId) {
      setLoungeMessages([]);
      return;
    }

    let cancelled = false;
    const now = Date.now();

    supabase
      .from("lounge_messages")
      .select("id, sender_token, sender_label, text, timestamp")
      .eq("room_id", activeRoomId)
      .eq("hidden", false)
      .gt("expires_at", now)
      .order("timestamp", { ascending: false })
      .limit(30)
      .then(({ data }) => {
        if (cancelled) return;
        const list = (data || []).reverse().map((m) => ({
          id: m.id,
          senderToken: m.sender_label,
          senderLabel: m.sender_label,
          text: m.text,
          timestamp: m.timestamp,
        }));
        setLoungeMessages(list);
      });

    const roomChannel = supabase
      .channel(`room:${activeRoomId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "lounge_messages",
          filter: `room_id=eq.${activeRoomId}`,
        },
        (payload) => {
          const m = payload.new;
          if (m.hidden) return;
          setLoungeMessages((prev) => [
            ...prev.slice(-99),
            {
              id: m.id,
              senderToken: m.sender_label,
              senderLabel: m.sender_label,
              text: m.text,
              timestamp: m.timestamp,
            },
          ]);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "lounge_messages",
          filter: `room_id=eq.${activeRoomId}`,
        },
        (payload) => {
          if (payload.new?.hidden) {
            setLoungeMessages((prev) =>
              prev.filter((m) => m.id !== payload.new.id)
            );
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(roomChannel);
    };
  }, [activeRoomId]);

  const joinRoom = (roomId) => {
    setActiveRoomId(roomId);
    presenceChannelRef.current?.track({ roomId });
  };

  const leaveRoom = () => {
    setActiveRoomId(null);
    setLoungeMessages([]);
    presenceChannelRef.current?.track({ roomId: null });
  };

  const handleTabChange = (nextTab) => {
    if (nextTab === "BOARD" && activeRoomId) leaveRoom();
    setTab(nextTab);
    refreshPendingCount();
  };

  const handleSendMessage = async (text) => {
    if (Date.now() - lastSendRef.current < 1000) {
      alert("메시지는 1초에 한 번만 보낼 수 있어요.");
      return;
    }
    const check = validateContent(text, 300);
    if (!check.ok) {
      alert(check.reason);
      return;
    }
    lastSendRef.current = Date.now();
    const { data, error } = await supabase.rpc("send_lounge_message", {
      p_token: session.clientToken,
      p_room_id: activeRoomId,
      p_sender_label: session.anonLabel,
      p_text: check.content,
    });
    if (error || data?.error) {
      alert(data?.error || "메시지 전송에 실패했어요.");
    }
  };

  const handleReportMessage = async (messageId) => {
    const { data } = await supabase.rpc("report_lounge_message", {
      p_token: session.clientToken,
      p_message_id: messageId,
    });
    alert(data?.error || "신고가 접수되었어요.");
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
          myToken={session.anonLabel}
          onJoinRoom={joinRoom}
          onLeaveRoom={leaveRoom}
          onSendMessage={handleSendMessage}
          onReportMessage={handleReportMessage}
        />
      ) : (
        <BoardView
          session={session}
          pendingReqCount={pendingReqCount}
          onRefreshPending={refreshPendingCount}
        />
      )}

      {showNotice && (
        <div className="modal-backdrop">
          <div className="modal-card notice-modal">
            <h3 className="notice-modal-title">안내</h3>
            <div className="notice-modal-body">
              <p>안녕하세요.</p>
              <p>
                본 사이트는 &lt;청소년 유해매체&gt; 관련 법에 의해 익명 1:1 채팅
                기능을 삭제하고, 익명 게시판과 익명 그룹 채팅 형식으로
                개편되었습니다.
              </p>
              <p>이용에 불편을 드려 죄송합니다.</p>
            </div>
            <button
              className="btn-pink"
              style={{ marginTop: 18, padding: "12px" }}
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

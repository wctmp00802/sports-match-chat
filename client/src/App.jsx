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
  const lastTsRef = useRef(0);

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

  useEffect(() => {
    if (!activeRoomId) {
      setLoungeMessages([]);
      lastTsRef.current = 0;
      return;
    }

    let cancelled = false;
    const now = Date.now();

    const mergeMessage = (prev, incoming) => {
      if (prev.some((m) => m.id === incoming.id)) return prev;
      const localIdx = prev.findIndex(
        (m) =>
          String(m.id).startsWith("local_") &&
          m.senderLabel === incoming.senderLabel &&
          m.text === incoming.text &&
          Math.abs(m.timestamp - incoming.timestamp) < 10000
      );
      if (localIdx !== -1) {
        const copy = [...prev];
        copy[localIdx] = incoming;
        return copy;
      }
      return [...prev.slice(-99), incoming];
    };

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
        if (list.length > 0) {
          lastTsRef.current = list[list.length - 1].timestamp;
        }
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
          if (m.timestamp > lastTsRef.current) {
            lastTsRef.current = m.timestamp;
          }
          setLoungeMessages((prev) =>
            mergeMessage(prev, {
              id: m.id,
              senderToken: m.sender_label,
              senderLabel: m.sender_label,
              text: m.text,
              timestamp: m.timestamp,
            })
          );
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

    const pollTimer = setInterval(async () => {
      const { data } = await supabase
        .from("lounge_messages")
        .select("id, sender_token, sender_label, text, timestamp")
        .eq("room_id", activeRoomId)
        .eq("hidden", false)
        .gt("timestamp", lastTsRef.current)
        .order("timestamp", { ascending: true })
        .limit(30);

      if (cancelled || !data || data.length === 0) return;
      lastTsRef.current = data[data.length - 1].timestamp;
      setLoungeMessages((prev) => {
        let next = prev;
        data.forEach((m) => {
          next = mergeMessage(next, {
            id: m.id,
            senderToken: m.sender_label,
            senderLabel: m.sender_label,
            text: m.text,
            timestamp: m.timestamp,
          });
        });
        return next;
      });
    }, 3000);

    return () => {
      cancelled = true;
      clearInterval(pollTimer);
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
    const now = Date.now();
    lastSendRef.current = now;

    const { data, error } = await supabase.rpc("send_lounge_message", {
      p_token: session.clientToken,
      p_room_id: activeRoomId,
      p_sender_label: session.anonLabel,
      p_text: check.content,
    });

    if (error || data?.error) {
      alert(data?.error || error?.message || "메시지 전송에 실패했어요.");
      return;
    }

    setLoungeMessages((prev) => [
      ...prev.slice(-99),
      {
        id: `local_${now}`,
        senderToken: session.anonLabel,
        senderLabel: session.anonLabel,
        text: check.content,
        timestamp: now,
      },
    ]);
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
          <div className="modal-card notice-modal" style={{ textAlign: "center" }}>
            <div
              style={{
                fontSize: 32,
                fontWeight: 900,
                color: "#ec4899",
                letterSpacing: "-0.5px",
                marginBottom: 10,
              }}
            >
              🎉 재오픈!
            </div>
            <div
              className="notice-modal-body"
              style={{ textAlign: "left", lineHeight: 1.6 }}
            >
              <p>안녕하세요! 기다려 주셔서 감사합니다.</p>
              <p>
                트래픽 초과로 잠시 멈췄던 서버를 새롭게 정비해{" "}
                <strong>다시 문을 열었습니다.</strong> 이제 공개 라운지와
                트친소 게시판을 쾌적하게 이용하실 수 있어요.
              </p>
              <p style={{ fontSize: 12.5, color: "#64748b", marginTop: 8 }}>
                ※ 청소년 유해매체 관련 법령에 따라 익명 1:1 채팅 대신 익명
                게시판과 그룹 라운지로 운영됩니다.
              </p>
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

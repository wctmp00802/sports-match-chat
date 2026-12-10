import React, { useEffect, useRef, useState } from "react";

export default function ChatView({
  roomInfo,
  messages,
  partnerLeft,
  mySocketId,
  onSend,
  onLeave,
  onRematch,
}) {
  const [text, setText] = useState("");
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, partnerLeft]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!text.trim() || partnerLeft) return;
    onSend(text);
    setText("");
  };

  return (
    <div className="chat-box">
      <div className="chat-header">
        <div>
          <div style={{ fontWeight: 800, fontSize: 14 }}>{roomInfo.matchType}</div>
          <div style={{ fontSize: 12, color: "#25731a" }}>
            {roomInfo.commonLabels?.length > 0
              ? `공통 관심사: ${roomInfo.commonLabels.join(", ")}`
              : "스포츠 팬과 연결되었어요"}
          </div>
        </div>
        <button className="btn-dark" onClick={onLeave}>
          나가기
        </button>
      </div>

      <div className="chat-messages">
        <div className="msg-system">
          대화가 시작되었어요. 개인정보(연락처·학교·주소 등)는 공유하지 마세요.
        </div>

        {messages.map((m, idx) => (
          <div
            key={idx}
            className={`msg-bubble ${
              m.senderId === mySocketId ? "msg-me" : "msg-partner"
            }`}
          >
            {m.text}
          </div>
        ))}

        {partnerLeft && (
          <div className="msg-system">
            상대방이 대화를 종료했어요.{" "}
            <button className="text-action" onClick={onRematch}>
              새 매칭 찾기
            </button>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            partnerLeft ? "상대방이 나갔습니다." : "메시지를 입력하세요..."
          }
          disabled={partnerLeft}
        />
        <button className="btn-dark" type="submit" disabled={partnerLeft}>
          전송
        </button>
      </form>
    </div>
  );
}

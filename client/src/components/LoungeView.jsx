import React, { useEffect, useRef, useState } from "react";
import { SPORTS_CATEGORIES, TAG_MAP } from "../sportsTags.js";

function formatTime(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes()
  ).padStart(2, "0")}`;
}

export default function LoungeView({
  activeRoomId,
  roomCounts,
  messages,
  myToken,
  onJoinRoom,
  onLeaveRoom,
  onSendMessage,
  onReportMessage,
}) {
  const [selectedCategoryId, setSelectedCategoryId] = useState(null);
  const [text, setText] = useState("");
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // 1단계: 대분류 카테고리 목록 (야구, 축구, e스포츠 등)
  if (!activeRoomId && !selectedCategoryId) {
    return (
      <div>
        <p className="desc" style={{ marginBottom: 14 }}>
          종목을 선택하면 세부 리그·게임별 라운지로 이동해요. (링크·전화번호 금지)
        </p>

        <div className="lounge-list">
          {SPORTS_CATEGORIES.map((cat) => {
            const totalCount = cat.tags.reduce(
              (sum, tag) => sum + (roomCounts[tag.id] || 0),
              0
            );
            return (
              <button
                key={cat.categoryId}
                className="lounge-card"
                onClick={() => setSelectedCategoryId(cat.categoryId)}
              >
                <div>
                  <div className="lounge-name">{cat.categoryName} 라운지</div>
                  <div className="lounge-tags">
                    {cat.tags
                      .slice(0, 4)
                      .map((t) => t.label)
                      .join(" · ")}
                    {cat.tags.length > 4 ? " ..." : ""}
                  </div>
                </div>
                <span className="lounge-count">{totalCount}명 참여 중</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // 2단계: 선택한 카테고리 안의 세부 종목/리그 라운지 목록
  if (!activeRoomId && selectedCategoryId) {
    const category = SPORTS_CATEGORIES.find(
      (c) => c.categoryId === selectedCategoryId
    );

    return (
      <div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 14,
          }}
        >
          <h2 style={{ fontSize: 16, fontWeight: 800 }}>
            {category?.categoryName} 라운지
          </h2>
          <button
            className="btn-soft"
            style={{ width: "auto", padding: "7px 12px", fontSize: 13 }}
            onClick={() => setSelectedCategoryId(null)}
          >
            ← 전체 종목
          </button>
        </div>

        <div className="lounge-list">
          {category?.tags.map((tag) => (
            <button
              key={tag.id}
              className="lounge-card"
              onClick={() => onJoinRoom(tag.id)}
            >
              <div className="lounge-name" style={{ marginBottom: 0 }}>
                {tag.label}
              </div>
              <span className="lounge-count">
                {roomCounts[tag.id] || 0}명 참여 중
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // 3단계: 세부 라운지 채팅방
  const currentTag = TAG_MAP[activeRoomId];

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSendMessage(text);
    setText("");
  };

  return (
    <div className="chat-box">
      <div className="chat-header">
        <div>
          <div style={{ fontWeight: 800, fontSize: 15 }}>
            {currentTag?.badgeLabel || activeRoomId} 라운지
          </div>
          <div style={{ fontSize: 12, color: "#2563eb" }}>
            현재 {roomCounts[activeRoomId] || 1}명 참여 중
          </div>
        </div>
        <button className="btn-dark" onClick={onLeaveRoom}>
          목록으로
        </button>
      </div>

      <div className="chat-messages">
        <div className="msg-system">
          공개 라운지입니다. 개인정보·링크·전화번호 공유는 금지되며, 신고 3회 누적 시 메시지가 숨겨집니다.
        </div>

        {messages.map((m) => {
          const isMe = m.senderToken === myToken;
          return (
            <div
              key={m.id}
              className={`lounge-msg-row ${isMe ? "me" : "other"}`}
            >
              {!isMe && <div className="msg-sender">{m.senderLabel}</div>}
              <div className={`msg-bubble ${isMe ? "msg-me" : "msg-partner"}`}>
                {m.text}
              </div>
              <div className="msg-meta">
                <span>{formatTime(m.timestamp)}</span>
                {!isMe && (
                  <button
                    className="text-action"
                    style={{ fontSize: 11 }}
                    onClick={() => onReportMessage(m.id)}
                  >
                    신고
                  </button>
                )}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <input
          value={text}
          maxLength={300}
          onChange={(e) => setText(e.target.value)}
          placeholder="메시지를 입력하세요..."
        />
        <button className="btn-dark" type="submit">
          전송
        </button>
      </form>
    </div>
  );
}

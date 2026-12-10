import React, { useEffect, useState } from "react";
import { SPORTS_CATEGORIES, TAG_MAP } from "../sportsTags.js";

function formatRelative(ts) {
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return "방금";
  if (diffMin < 60) return `${diffMin}분 전`;
  return `${Math.floor(diffMin / 60)}시간 전`;
}

export default function BoardView({
  serverUrl,
  session,
  onBack,
  onRequestChat,
}) {
  const [selectedTags, setSelectedTags] = useState([]);
  const [content, setContent] = useState("");
  const [filterTag, setFilterTag] = useState("all");
  const [mineOnly, setMineOnly] = useState(false);
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState("");
  const [openComments, setOpenComments] = useState({});
  const [commentDrafts, setCommentDrafts] = useState({});

  const fetchPosts = async () => {
    const params = new URLSearchParams();
    if (filterTag !== "all") params.set("tag", filterTag);
    if (mineOnly) params.set("mine", "true");

    const res = await fetch(`${serverUrl}/api/posts?${params.toString()}`, {
      headers: { "x-client-token": session.clientToken },
    });
    if (res.ok) {
      setPosts(await res.json());
    }
  };

  useEffect(() => {
    fetchPosts();
  }, [filterTag, mineOnly]);

  const toggleTag = (id) => {
    setSelectedTags((prev) => {
      if (prev.includes(id)) return prev.filter((t) => t !== id);
      if (prev.length >= 3) return prev;
      return [...prev, id];
    });
  };

  const handleSubmitPost = async () => {
    setError("");
    const res = await fetch(`${serverUrl}/api/posts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-client-token": session.clientToken,
      },
      body: JSON.stringify({
        authorLabel: session.anonLabel,
        tags: selectedTags,
        content,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "등록에 실패했어요.");
      return;
    }
    setContent("");
    setSelectedTags([]);
    fetchPosts();
  };

  const handleAddComment = async (postId) => {
    const text = (commentDrafts[postId] || "").trim();
    if (!text) return;
    const res = await fetch(`${serverUrl}/api/posts/${postId}/comments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-client-token": session.clientToken,
      },
      body: JSON.stringify({ authorLabel: session.anonLabel, content: text }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error);
      return;
    }
    setCommentDrafts((prev) => ({ ...prev, [postId]: "" }));
    fetchPosts();
  };

  const handleReport = async (postId) => {
    const res = await fetch(`${serverUrl}/api/posts/${postId}/report`, {
      method: "POST",
      headers: { "x-client-token": session.clientToken },
    });
    const data = await res.json();
    alert(res.ok ? "신고가 접수되었어요." : data.error);
    fetchPosts();
  };

  return (
    <div>
      <div className="board-top">
        <button className="btn-soft" style={{ width: "auto", padding: "8px 16px" }} onClick={onBack}>
          돌아가기
        </button>
      </div>

      <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 6 }}>익명 게시판</h2>
      <p className="desc">
        익명으로 글을 작성 가능한 게시판입니다. 글은 24시간 뒤 사라지고, 트위터 아이디(@아이디)는 쓸 수 있지만
        링크와 전화번호는 올릴 수 없어요.
      </p>
      <p className="desc" style={{ fontWeight: 700 }}>
        관심사를 고르면 관련 글이 보입니다. 관심사 선택은 최대 3개까지 가능합니다. ({selectedTags.length}/3)
      </p>

      <div className="tag-wrap">
        {SPORTS_CATEGORIES.flatMap((cat) =>
          cat.tags.map((tag) => (
            <button
              key={tag.id}
              type="button"
              className={`tag-pill compact ${
                selectedTags.includes(tag.id) ? "selected" : ""
              }`}
              onClick={() => toggleTag(tag.id)}
            >
              {tag.badgeLabel}
            </button>
          ))
        )}
      </div>

      <textarea
        className="board-textarea"
        maxLength={200}
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="예: 방금 KBO 얘기하다가 튕겼어요ㅠㅠ @id"
      />

      {error && (
        <p style={{ color: "#c92a2a", fontSize: 12.5, marginTop: 6, fontWeight: 700 }}>
          {error}
        </p>
      )}

      <div className="board-submit-row">
        <span style={{ fontSize: 12.5 }}>{content.length}/200</span>
        <button className="btn-dark" onClick={handleSubmitPost}>
          등록
        </button>
      </div>

      <div className="board-filter-row">
        <select
          className="board-select"
          value={filterTag}
          onChange={(e) => setFilterTag(e.target.value)}
        >
          <option value="all">전체 보기</option>
          {SPORTS_CATEGORIES.map((cat) => (
            <optgroup key={cat.categoryId} label={cat.categoryName}>
              {cat.tags.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.badgeLabel}
                </option>
              ))}
            </optgroup>
          ))}
        </select>

        <button
          className={`mine-btn ${mineOnly ? "active" : ""}`}
          onClick={() => setMineOnly((v) => !v)}
        >
          내 글만 보기
        </button>
      </div>

      {posts.length === 0 ? (
        <div className="post-card" style={{ textAlign: "center", color: "#557450" }}>
          아직 올라온 글이 없어요.
        </div>
      ) : (
        posts.map((post) => (
          <div key={post.id} className="post-card">
            <div className="post-meta">
              <span>
                <strong>{post.authorLabel}</strong> ·{" "}
                {post.tags.map((id) => TAG_MAP[id]?.badgeLabel || id).join(" · ")}
              </span>
              <span>{formatRelative(post.createdAt)}</span>
            </div>

            <div className="post-content">{post.content}</div>

            <div className="post-actions">
              {!post.isMine && (
                <button
                  className="btn-chat-req"
                  onClick={() => onRequestChat(post.id)}
                >
                  채팅 신청 {post.isOnline ? "●" : ""}
                </button>
              )}
              <button
                className="text-action"
                onClick={() =>
                  setOpenComments((prev) => ({ ...prev, [post.id]: !prev[post.id] }))
                }
              >
                댓글 쓰기 ({post.comments.length})
              </button>
              <button className="text-action" onClick={() => handleReport(post.id)}>
                신고
              </button>
            </div>

            {openComments[post.id] && (
              <div className="comment-box">
                {post.comments.map((c) => (
                  <div key={c.id} className="comment-item">
                    <strong>{c.authorLabel}</strong>: {c.content}
                  </div>
                ))}
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <input
                    style={{
                      flex: 1,
                      border: "1px solid #cddcc9",
                      borderRadius: 8,
                      padding: "6px 10px",
                      fontSize: 13,
                    }}
                    value={commentDrafts[post.id] || ""}
                    onChange={(e) =>
                      setCommentDrafts((prev) => ({
                        ...prev,
                        [post.id]: e.target.value,
                      }))
                    }
                    placeholder="댓글을 입력하세요..."
                  />
                  <button
                    className="btn-dark"
                    style={{ padding: "6px 12px", fontSize: 12.5 }}
                    onClick={() => handleAddComment(post.id)}
                  >
                    등록
                  </button>
                </div>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

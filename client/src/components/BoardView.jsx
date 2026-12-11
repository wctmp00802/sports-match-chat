import React, { useEffect, useState } from "react";
import { SPORTS_CATEGORIES, TAG_MAP } from "../sportsTags.js";

function formatRelative(ts) {
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return "방금";
  if (diffMin < 60) return `${diffMin}분 전`;
  return `${Math.floor(diffMin / 60)}시간 전`;
}

export default function BoardView({ serverUrl, session, pendingReqCount = 0 }) {
  const [selectedTags, setSelectedTags] = useState([]);
  const [content, setContent] = useState("");
  const [twitterId, setTwitterId] = useState("");
  const [filterTag, setFilterTag] = useState("all");
  const [mineOnly, setMineOnly] = useState(false);
  const [posts, setPosts] = useState([]);
  const [error, setError] = useState("");
  const [openComments, setOpenComments] = useState({});
  const [commentDrafts, setCommentDrafts] = useState({});
  const [openFriendForm, setOpenFriendForm] = useState({});
  const [friendIdDrafts, setFriendIdDrafts] = useState({});
  const [editingPostId, setEditingPostId] = useState(null);
  const [editDraft, setEditDraft] = useState("");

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
  }, [filterTag, mineOnly, pendingReqCount]);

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
        twitterId,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "등록에 실패했어요.");
      return;
    }
    setContent("");
    setTwitterId("");
    setSelectedTags([]);
    fetchPosts();
  };

  const handleSaveEdit = async (postId) => {
    const res = await fetch(`${serverUrl}/api/posts/${postId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "x-client-token": session.clientToken,
      },
      body: JSON.stringify({ content: editDraft }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "수정에 실패했어요.");
      return;
    }
    setEditingPostId(null);
    setEditDraft("");
    fetchPosts();
  };

  const handleDeletePost = async (postId) => {
    if (!window.confirm("이 게시글을 삭제할까요?")) return;
    const res = await fetch(`${serverUrl}/api/posts/${postId}`, {
      method: "DELETE",
      headers: { "x-client-token": session.clientToken },
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "삭제에 실패했어요.");
      return;
    }
    fetchPosts();
  };

  const handleSendFriendRequest = async (postId) => {
    const idText = (friendIdDrafts[postId] || "").trim();
    if (!idText) {
      alert("본인의 트위터(X) 아이디를 입력해 주세요.");
      return;
    }

    const res = await fetch(`${serverUrl}/api/posts/${postId}/friend-request`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-client-token": session.clientToken,
      },
      body: JSON.stringify({
        requesterLabel: session.anonLabel,
        twitterId: idText,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "신청에 실패했어요.");
      return;
    }
    setFriendIdDrafts((prev) => ({ ...prev, [postId]: "" }));
    setOpenFriendForm((prev) => ({ ...prev, [postId]: false }));
    alert("트친 신청을 보냈어요! 작성자가 수락하면 서로의 아이디가 공개됩니다.");
    fetchPosts();
  };

  const handleRespondRequest = async (postId, reqId, action) => {
    const res = await fetch(
      `${serverUrl}/api/posts/${postId}/friend-request/${reqId}/respond`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-client-token": session.clientToken,
        },
        body: JSON.stringify({ action }),
      }
    );
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "처리에 실패했어요.");
      return;
    }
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

  const handleDeleteComment = async (postId, commentId) => {
    if (!window.confirm("댓글을 삭제할까요?")) return;
    const res = await fetch(
      `${serverUrl}/api/posts/${postId}/comments/${commentId}`,
      {
        method: "DELETE",
        headers: { "x-client-token": session.clientToken },
      }
    );
    const data = await res.json();
    if (!res.ok) {
      alert(data.error || "삭제에 실패했어요.");
      return;
    }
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
      <h2 style={{ fontSize: 17, fontWeight: 800, marginBottom: 6 }}>
        익명 게시판
      </h2>
      <p className="desc">
        익명으로 글을 작성 가능한 게시판입니다. 글은 24시간 뒤 사라지고, 링크와
        전화번호는 올릴 수 없어요.
      </p>
      <p className="desc" style={{ fontWeight: 700, color: "#0f172a" }}>
        관심사를 고르면 관련 글이 보입니다. 관심사 선택은 최대 3개까지 가능합니다. (
        {selectedTags.length}/3)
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
        placeholder="예: KBO 같이 보실 분 구해요!"
      />

      <input
        className="twitter-input"
        maxLength={16}
        value={twitterId}
        onChange={(e) => setTwitterId(e.target.value)}
        placeholder="트친 신청 받을 @아이디 (선택 · 비워두면 트친 신청 버튼이 안 떠요)"
      />

      {error && (
        <p
          style={{
            color: "#dc2626",
            fontSize: 12.5,
            marginTop: 6,
            fontWeight: 700,
          }}
        >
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
          {pendingReqCount > 0 && (
            <span className="notif-badge">{pendingReqCount}</span>
          )}
        </button>
      </div>

      {posts.length === 0 ? (
        <div
          className="post-card"
          style={{ textAlign: "center", color: "#64748b" }}
        >
          아직 올라온 글이 없어요.
        </div>
      ) : (
        posts.map((post) => (
          <div key={post.id} className="post-card">
            <div className="post-meta">
              <span>
                <strong>{post.authorLabel}</strong> ·{" "}
                {post.tags
                  .map((id) => TAG_MAP[id]?.badgeLabel || id)
                  .join(" · ")}
              </span>
              <span>{formatRelative(post.createdAt)}</span>
            </div>

            {editingPostId === post.id ? (
              <div style={{ marginBottom: 10 }}>
                <textarea
                  className="board-textarea"
                  maxLength={200}
                  value={editDraft}
                  onChange={(e) => setEditDraft(e.target.value)}
                />
                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                  <button
                    className="btn-dark"
                    style={{ padding: "6px 12px", fontSize: 12.5 }}
                    onClick={() => handleSaveEdit(post.id)}
                  >
                    저장
                  </button>
                  <button
                    className="text-action"
                    onClick={() => {
                      setEditingPostId(null);
                      setEditDraft("");
                    }}
                  >
                    취소
                  </button>
                </div>
              </div>
            ) : (
              <div className="post-content">{post.content}</div>
            )}

            <div className="post-actions">
              {!post.isMine && post.hasTwitterId && !post.myRequest && (
                <button
                  className="btn-friend"
                  onClick={() =>
                    setOpenFriendForm((prev) => ({
                      ...prev,
                      [post.id]: !prev[post.id],
                    }))
                  }
                >
                  트친 신청
                </button>
              )}

              {!post.isMine && post.myRequest?.status === "pending" && (
                <span className="friend-badge">트친 신청 대기 중</span>
              )}

              {!post.isMine && post.myRequest?.status === "rejected" && (
                <span className="friend-badge rejected">신청 거절됨</span>
              )}

              <button
                className="text-action"
                onClick={() =>
                  setOpenComments((prev) => ({
                    ...prev,
                    [post.id]: !prev[post.id],
                  }))
                }
              >
                댓글 쓰기 ({post.comments.length})
              </button>

              {post.isMine ? (
                <>
                  <button
                    className="text-action"
                    onClick={() => {
                      setEditingPostId(post.id);
                      setEditDraft(post.content);
                    }}
                  >
                    수정
                  </button>
                  <button
                    className="text-action"
                    style={{ color: "#dc2626" }}
                    onClick={() => handleDeletePost(post.id)}
                  >
                    삭제
                  </button>
                </>
              ) : (
                <button
                  className="text-action"
                  onClick={() => handleReport(post.id)}
                >
                  신고
                </button>
              )}
            </div>

            {openFriendForm[post.id] && !post.myRequest && (
              <div className="friend-box">
                <div style={{ fontSize: 12.5, color: "#475569", marginBottom: 6 }}>
                  작성자가 수락하면 서로의 X(트위터) 아이디가 공개돼요.
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <input
                    className="friend-inline-input"
                    maxLength={16}
                    value={friendIdDrafts[post.id] || ""}
                    onChange={(e) =>
                      setFriendIdDrafts((prev) => ({
                        ...prev,
                        [post.id]: e.target.value,
                      }))
                    }
                    placeholder="내 @아이디 입력"
                  />
                  <button
                    className="btn-dark"
                    style={{ padding: "6px 12px", fontSize: 12.5 }}
                    onClick={() => handleSendFriendRequest(post.id)}
                  >
                    신청
                  </button>
                </div>
              </div>
            )}

            {!post.isMine &&
              post.myRequest?.status === "accepted" &&
              post.myRequest.partnerTwitterId && (
                <div className="friend-matched-box">
                  <span>
                    트친 수락됨! <strong>{post.myRequest.partnerTwitterId}</strong>
                  </span>
                  <a
                    className="x-link-btn"
                    href={`https://x.com/${post.myRequest.partnerTwitterId.replace(
                      /^@/,
                      ""
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    X 바로가기
                  </a>
                </div>
              )}

            {post.isMine && post.incomingRequests?.length > 0 && (
              <div className="friend-box">
                <div
                  style={{
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: "#0f172a",
                    marginBottom: 6,
                  }}
                >
                  받은 트친 신청 ({post.incomingRequests.length})
                </div>
                {post.incomingRequests.map((req) => (
                  <div key={req.id} className="friend-req-row">
                    {req.status === "pending" ? (
                      <>
                        <span style={{ fontSize: 13 }}>
                          <strong>{req.requesterLabel}</strong>님의 트친 신청
                        </span>
                        <div style={{ display: "flex", gap: 6 }}>
                          <button
                            className="btn-friend"
                            onClick={() =>
                              handleRespondRequest(post.id, req.id, "accept")
                            }
                          >
                            수락
                          </button>
                          <button
                            className="text-action"
                            onClick={() =>
                              handleRespondRequest(post.id, req.id, "reject")
                            }
                          >
                            거절
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <span style={{ fontSize: 13 }}>
                          <strong>{req.requesterLabel}</strong> ·{" "}
                          <strong>{req.requesterTwitterId}</strong>
                        </span>
                        <a
                          className="x-link-btn"
                          href={`https://x.com/${req.requesterTwitterId.replace(
                            /^@/,
                            ""
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          X 바로가기
                        </a>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}

            {openComments[post.id] && (
              <div className="comment-box">
                {post.comments.map((c) => (
                  <div key={c.id} className="comment-item comment-row">
                    <span>
                      <strong>{c.authorLabel}</strong>: {c.content}
                    </span>
                    {c.isMine && (
                      <button
                        className="text-action"
                        style={{ fontSize: 11.5, color: "#dc2626" }}
                        onClick={() => handleDeleteComment(post.id, c.id)}
                      >
                        삭제
                      </button>
                    )}
                  </div>
                ))}
                <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                  <input
                    style={{
                      flex: 1,
                      border: "1px solid #e2e8f0",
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

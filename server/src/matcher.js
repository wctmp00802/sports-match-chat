import { TAG_MAP } from "./sportsTags.js";

class SportsMatcher {
  constructor() {
    this.queue = new Map(); // socketId -> { socketId, tags: Set, categories: Set, joinedAt }
  }

  add(socketId, tagIds = []) {
    const validTags = tagIds.filter((id) => TAG_MAP[id]).slice(0, 3);
    const categories = new Set(validTags.map((id) => TAG_MAP[id].categoryId));
    this.queue.set(socketId, {
      socketId,
      tags: new Set(validTags),
      categories,
      joinedAt: Date.now(),
    });
  }

  remove(socketId) {
    this.queue.delete(socketId);
  }

  evaluatePair(userA, userB, waitSec) {
    const aEmpty = userA.tags.size === 0;
    const bEmpty = userB.tags.size === 0;

    // 1) 미선택(랜덤) 유저는 즉시 매칭 허용
    if (aEmpty || bEmpty) {
      return { eligible: true, score: 1, commonTagIds: [], matchType: "랜덤 매칭" };
    }

    // 2) 정확한 태그(리그/종목) 일치
    const commonTags = [...userA.tags].filter((id) => userB.tags.has(id));
    if (commonTags.length > 0) {
      return {
        eligible: true,
        score: 100 + commonTags.length * 10,
        commonTagIds: commonTags,
        matchType: "관심사 일치",
      };
    }

    // 3) 10초 이상 대기 시 같은 카테고리(예: EPL <-> 라리가) 우선 완화
    const commonCats = [...userA.categories].filter((c) => userB.categories.has(c));
    if (waitSec >= 10 && commonCats.length > 0) {
      return {
        eligible: true,
        score: 50 + commonCats.length * 5,
        commonTagIds: [],
        matchType: "같은 종목군 매칭",
      };
    }

    // 4) 20초 이상 대기 시 전체 랜덤 완화
    if (waitSec >= 20) {
      return { eligible: true, score: 0, commonTagIds: [], matchType: "랜덤 매칭" };
    }

    return { eligible: false, score: -1, commonTagIds: [], matchType: "" };
  }

  findMatches() {
    const users = Array.from(this.queue.values());
    const matched = new Set();
    const pairs = [];
    const now = Date.now();

    for (let i = 0; i < users.length; i++) {
      const userA = users[i];
      if (matched.has(userA.socketId)) continue;

      const waitSec = (now - userA.joinedAt) / 1000;
      let bestPartner = null;
      let bestEval = null;

      for (let j = i + 1; j < users.length; j++) {
        const userB = users[j];
        if (matched.has(userB.socketId)) continue;

        const pairWait = Math.max(waitSec, (now - userB.joinedAt) / 1000);
        const result = this.evaluatePair(userA, userB, pairWait);

        if (result.eligible && (!bestEval || result.score > bestEval.score)) {
          bestEval = result;
          bestPartner = userB;
        }
      }

      if (bestPartner && bestEval) {
        matched.add(userA.socketId);
        matched.add(bestPartner.socketId);
        this.remove(userA.socketId);
        this.remove(bestPartner.socketId);

        pairs.push({
          userA,
          userB: bestPartner,
          commonLabels: bestEval.commonTagIds.map((id) => TAG_MAP[id].badgeLabel),
          matchType: bestEval.matchType,
        });
      }
    }

    return pairs;
  }
}

export default new SportsMatcher();
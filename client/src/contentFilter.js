const URL_REGEX = /(https?:\/\/|www\.|[a-z0-9-]+\.(com|net|kr|co|org|io|gg|me))/i;
const PHONE_REGEX = /01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/;

export function validateContent(text, maxLen = 200) {
  const trimmed = (text || "").trim();
  if (!trimmed) return { ok: false, reason: "내용을 입력해 주세요." };
  if (trimmed.length > maxLen) {
    return { ok: false, reason: `${maxLen}자 이내로 입력해 주세요.` };
  }
  if (URL_REGEX.test(trimmed)) {
    return { ok: false, reason: "링크(URL)는 올릴 수 없어요." };
  }
  if (PHONE_REGEX.test(trimmed)) {
    return { ok: false, reason: "전화번호는 올릴 수 없어요." };
  }
  return { ok: true, content: trimmed };
}

const URL_REGEX =
  /(https?:\/\/|www\.|[a-zA-Z0-9-]+\.(com|net|org|kr|io|me|gg|ly|co|tv|xyz)\b|open\.kakao)/i;
const PHONE_REGEX =
  /(01[016789]|02|0[3-9][0-9])[\s.-]*\d{3,4}[\s.-]*\d{4}|\b\d{10,11}\b/;

export function validatePostContent(text, maxLength = 200) {
  const trimmed = (text || "").trim();
  if (!trimmed) {
    return { ok: false, reason: "내용을 입력해 주세요." };
  }
  if (trimmed.length > maxLength) {
    return { ok: false, reason: `내용은 최대 ${maxLength}자까지 입력할 수 있어요.` };
  }
  if (URL_REGEX.test(trimmed)) {
    return { ok: false, reason: "링크(URL)는 올릴 수 없어요." };
  }
  if (PHONE_REGEX.test(trimmed)) {
    return { ok: false, reason: "전화번호는 올릴 수 없어요." };
  }
  return { ok: true, content: trimmed };
}
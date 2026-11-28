const NAME = "medicus_openai_key";

export function readApiKey() {
  const value = document.cookie.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${NAME}=`))?.slice(NAME.length + 1);
  try { return value ? decodeURIComponent(value) : ""; } catch { return ""; }
}

export function saveApiKey(value) {
  const key = value.trim();
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${NAME}=${encodeURIComponent(key)}; Path=/; Max-Age=${key ? 2592000 : 0}; SameSite=Strict${secure}`;
}

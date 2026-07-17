export function send(type, data = {}) {
  return chrome.runtime.sendMessage({ type, ...data }).then((response) => {
    if (!response?.ok) throw new Error(response?.error || "LocalPass request failed");
    return response;
  });
}

export function generatePassword(length = 20) {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%^&*_-+=";
  const groups = [upper, lower, digits, symbols];
  const all = groups.join("");
  const bytes = crypto.getRandomValues(new Uint32Array(length));
  const chars = groups.map((group, index) => group[bytes[index] % group.length]);
  for (let i = groups.length; i < length; i += 1) chars.push(all[bytes[i] % all.length]);
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = bytes[i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export function escapeHtml(value) {
  const node = document.createElement("span");
  node.textContent = value ?? "";
  return node.innerHTML;
}

export function showMessage(element, message, isError = false) {
  element.textContent = message;
  element.className = `message ${isError ? "error" : "success"}`;
  if (message) setTimeout(() => { element.textContent = ""; element.className = "message"; }, 3500);
}

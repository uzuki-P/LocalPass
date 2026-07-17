let activeField = null;
let cachedEntries = [];
let cacheUrl = "";
let picker = null;
let suppressSuggestions = false;

const host = document.createElement("div");
host.className = "localpass-host";
const shadow = host.attachShadow({ mode: "open" });
const style = document.createElement("style");
style.textContent = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .picker { position: fixed; z-index: 2147483647; width: min(310px, calc(100vw - 16px)); padding: 12px; color: #171a22; background: #fff; border: 1px solid #dfe2eb; border-radius: 12px; box-shadow: 0 12px 36px rgba(0,0,0,.24); font: 14px/1.4 system-ui, sans-serif; pointer-events: auto; }
  .title { margin: 0 0 7px; font-weight: 750; }
  .account { appearance: none; display: block; width: 100%; padding: 9px 10px; margin: 5px 0 0; color: #171a22; text-align: left; border: 0; border-radius: 8px; background: #f0f2f8; cursor: pointer; font: inherit; }
  .account:hover, .account:focus { background: #e2e6f5; outline: 2px solid #4658c9; outline-offset: -2px; }
  .email { display: block; overflow: hidden; font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
  .label { display: block; overflow: hidden; color: #656b78; font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
  .empty { padding: 8px 2px 2px; color: #656b78; font-size: 12px; }
  .actions { display: flex; justify-content: flex-end; gap: 7px; margin-top: 10px; }
  .button { appearance: none; padding: 7px 11px; color: #171a22; border: 0; border-radius: 8px; background: #f0f2f8; cursor: pointer; font: 650 13px/1.3 system-ui, sans-serif; }
  @media (prefers-color-scheme: dark) {
    .picker { color: #e4e5ec; background: #1b1d24; border-color: #3b3e48; }
    .account, .button { color: #e4e5ec; background: #292c36; }
    .account:hover, .account:focus { background: #34394a; }
    .label, .empty { color: #b6b8c5; }
  }
`;
shadow.appendChild(style);
(document.documentElement || document).appendChild(host);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "fill") {
    fillCredentials(message.entry);
    sendResponse({ ok: true });
  }
});

document.addEventListener("focusin", handleFieldFocus, true);
document.addEventListener("input", handleFieldInput, true);
document.addEventListener("submit", handleSubmit, true);
document.addEventListener("pointerdown", (event) => {
  if (picker && event.target !== activeField && !event.composedPath().includes(host)) closePicker();
}, true);
window.addEventListener("resize", closePicker);
window.addEventListener("scroll", closePicker, true);

async function handleFieldFocus(event) {
  if (suppressSuggestions) return;
  if (!isCredentialField(event.target)) return;
  activeField = event.target;
  const entries = await getMatchingEntries();
  if (activeField !== event.target || !entries.length) return;
  showPicker(filterEntries(entries, activeField.value), activeField);
}

async function handleFieldInput(event) {
  if (suppressSuggestions) return;
  if (!isCredentialField(event.target)) return;
  activeField = event.target;
  const entries = await getMatchingEntries();
  if (activeField !== event.target || !entries.length) return;
  showPicker(filterEntries(entries, activeField.value), activeField);
}

async function getMatchingEntries() {
  if (cacheUrl === location.href && cachedEntries.length) return cachedEntries;
  const result = await request({ type: "matching", url: location.href });
  cacheUrl = location.href;
  cachedEntries = result?.entries || [];
  return cachedEntries;
}

function isCredentialField(target) {
  if (!(target instanceof HTMLInputElement) || target.disabled || target.readOnly) return false;
  if (target.type === "password") return true;
  const hint = `${target.type} ${target.name} ${target.id} ${target.autocomplete} ${target.placeholder}`;
  return target.type === "email" || /email|user|login|account/i.test(hint);
}

function filterEntries(entries, query) {
  if (activeField?.type === "password") return entries;
  const normalized = String(query || "").trim().toLowerCase();
  if (!normalized) return entries;
  const filtered = entries.filter((entry) => `${entry.email} ${entry.label}`.toLowerCase().includes(normalized));
  return filtered.length ? filtered : entries;
}

function showPicker(entries, field) {
  closePicker();
  picker = document.createElement("section");
  picker.className = "picker";
  const title = document.createElement("div");
  title.className = "title";
  title.textContent = "Fill with LocalPass";
  picker.appendChild(title);
  entries.forEach((entry) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "account";
    const email = document.createElement("span");
    email.className = "email";
    email.textContent = entry.email;
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = entry.label;
    button.append(email, label);
    button.addEventListener("click", () => { fillCredentials(entry, field); closePicker(); });
    picker.appendChild(button);
  });
  const actions = document.createElement("div");
  actions.className = "actions";
  const close = makeButton("Close", () => closePicker());
  actions.appendChild(close);
  picker.appendChild(actions);
  shadow.appendChild(picker);
  positionPicker(field);
}

function positionPicker(field) {
  const rect = field.getBoundingClientRect();
  const width = Math.min(310, window.innerWidth - 16);
  const estimatedHeight = picker.getBoundingClientRect().height;
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
  const below = rect.bottom + 6;
  const top = below + estimatedHeight <= window.innerHeight - 8 ? below : Math.max(8, rect.top - estimatedHeight - 6);
  picker.style.left = `${left}px`;
  picker.style.top = `${top}px`;
}

function closePicker() {
  picker?.remove();
  picker = null;
}

function fillCredentials(entry, field = activeField) {
  suppressSuggestions = true;
  const root = field?.form || document;
  const passwords = [...root.querySelectorAll('input[type="password"]')].filter(isVisible);
  const password = field?.type === "password" ? field : passwords[0];
  const username = field && field.type !== "password" ? field : (password ? findUsernameField(password, root) : null);
  if (username) setNativeValue(username, entry.email);
  if (password) setNativeValue(password, entry.password);
  (password || username)?.focus();
  setTimeout(() => { suppressSuggestions = false; }, 0);
}

function handleSubmit(event) {
  const form = event.target;
  const passwordFields = [...form.querySelectorAll('input[type="password"]')].filter((field) => field.value);
  if (!passwordFields.length) return;
  const username = findUsernameField(passwordFields[0], form);
  if (!username?.value) return;
  const credentials = { uri: location.origin, email: username.value, password: passwordFields.at(-1).value };
  setTimeout(() => suggestSave(credentials), 450);
}

async function suggestSave(credentials) {
  const result = await request({ type: "matching", url: location.href });
  if (!result) return;
  const existing = result.entries?.find((entry) => entry.email.toLowerCase() === credentials.email.toLowerCase());
  if (existing?.password === credentials.password) return;
  closePicker();
  picker = document.createElement("section");
  picker.className = "picker";
  const title = document.createElement("div");
  title.className = "title";
  title.textContent = existing ? "Update saved password?" : "Save this test account?";
  const help = document.createElement("div");
  help.className = "empty";
  help.textContent = credentials.email;
  const actions = document.createElement("div");
  actions.className = "actions";
  actions.append(
    makeButton("Not now", closePicker),
    makeButton(existing ? "Update" : "Save", async () => {
      const response = await request({ type: "save", entry: { ...existing, ...credentials, label: existing?.label || location.hostname } });
      if (response) closePicker();
    })
  );
  picker.append(title, help, actions);
  shadow.appendChild(picker);
  picker.style.right = "12px";
  picker.style.top = "12px";
}

function makeButton(text, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button";
  button.textContent = text;
  button.addEventListener("click", handler);
  return button;
}

function findUsernameField(password, root = document) {
  const candidates = [...root.querySelectorAll('input:not([type="password"]):not([type="hidden"]):not([type="submit"]):not([type="button"])')].filter(isVisible);
  return candidates.find((field) => /email|user|login|account/i.test(`${field.type} ${field.name} ${field.id} ${field.autocomplete} ${field.placeholder}`)) || candidates.at(-1);
}

function setNativeValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function isVisible(element) {
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.visibility !== "hidden" && style.display !== "none" && rect.width > 0 && rect.height > 0;
}

async function request(message) {
  try {
    const response = await chrome.runtime.sendMessage(message);
    return response?.ok ? response : null;
  } catch { return null; }
}

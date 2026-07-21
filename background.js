const encoder = new TextEncoder();
const decoder = new TextDecoder();
const ITERATIONS = 310000;
const ICON_SIZES = [16, 32];
const AUTH_EVENTS = new Set(["setup", "unlock", "lock", "import"]);
let grayscaleIconCache = null;

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  updateIcon().catch(() => {});
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then((result) => {
      sendResponse({ ok: true, ...result });
      if (AUTH_EVENTS.has(message.type)) updateIcon().catch(() => {});
    })
    .catch((error) => sendResponse({ ok: false, error: error.message }));
  return true;
});

updateIcon().catch(() => {});

async function handleMessage(message, sender) {
  switch (message.type) {
    case "status":
      return getStatus();
    case "setup":
      return setup(message.password);
    case "unlock":
      return unlock(message.password);
    case "lock":
      await chrome.storage.session.remove("key");
      return { locked: true };
    case "list":
      return { entries: await readEntries() };
    case "save":
      return { entries: await saveEntry(message.entry) };
    case "remove":
      return { entries: await removeEntry(message.id) };
    case "matching": {
      const requestedUrl = message.url || sender.tab?.url;
      let entries = (await readEntries()).filter((entry) => matchesUrl(entry.uri, requestedUrl));
      if (!entries.length && sender.tab?.url && sender.tab.url !== requestedUrl) {
        entries = (await readEntries()).filter((entry) => matchesUrl(entry.uri, sender.tab.url));
      }
      return { entries };
    }
    case "export":
      return exportVault();
    case "import":
      return importVault(message.payload, message.mode);
    case "changeMasterPassword":
      return changeMasterPassword(message.currentPassword, message.newPassword);
    default:
      throw new Error("Unknown request");
  }
}

async function getStatus() {
  const [{ vault }, { key }] = await Promise.all([
    chrome.storage.local.get("vault"),
    chrome.storage.session.get("key")
  ]);
  return { configured: Boolean(vault), locked: !key };
}

async function setup(password) {
  validateMasterPassword(password);
  const { vault } = await chrome.storage.local.get("vault");
  if (vault) throw new Error("LocalPass is already configured");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(password, salt);
  const encrypted = await encrypt([], key);
  await chrome.storage.local.set({ vault: { version: 1, iterations: ITERATIONS, salt: toBase64(salt), ...encrypted } });
  await rememberKey(key);
  return { configured: true, locked: false };
}

async function unlock(password) {
  const { vault } = await chrome.storage.local.get("vault");
  if (!vault) throw new Error("Set up LocalPass first");
  try {
    const key = await deriveKey(password, fromBase64(vault.salt), vault.iterations);
    await decrypt(vault, key);
    await rememberKey(key);
    return { configured: true, locked: false };
  } catch {
    throw new Error("Incorrect master password");
  }
}

async function readEntries() {
  const { vault, key } = await getVaultAndKey();
  return decrypt(vault, key);
}

async function writeEntries(entries) {
  const { vault, key } = await getVaultAndKey();
  const encrypted = await encrypt(entries, key);
  await chrome.storage.local.set({ vault: { ...vault, ...encrypted } });
}

async function saveEntry(entry) {
  if (!entry?.uri || !entry?.email || !entry?.password) throw new Error("URI, email, and password are required");
  const entries = await readEntries();
  const now = new Date().toISOString();
  const index = entries.findIndex((item) => item.id === entry.id);
  const normalized = {
    id: entry.id || crypto.randomUUID(),
    label: String(entry.label || new URL(normalizeUrl(entry.uri)).hostname),
    uri: normalizeUrl(entry.uri),
    email: String(entry.email).trim(),
    password: String(entry.password),
    notes: String(entry.notes || ""),
    createdAt: entry.createdAt || now,
    updatedAt: now
  };
  if (index >= 0) entries[index] = normalized;
  else entries.unshift(normalized);
  await writeEntries(entries);
  return entries;
}

async function removeEntry(id) {
  const entries = (await readEntries()).filter((entry) => entry.id !== id);
  await writeEntries(entries);
  return entries;
}

async function exportVault() {
  const { vault } = await chrome.storage.local.get("vault");
  if (!vault) throw new Error("No vault to export");
  return { payload: { format: "localpass", exportedAt: new Date().toISOString(), vault } };
}

async function importVault(payload, mode = "replace") {
  if (payload?.format !== "localpass" || !payload?.vault?.ciphertext || !payload?.vault?.salt) {
    throw new Error("This is not a valid LocalPass backup");
  }
  if (mode !== "replace") throw new Error("Unsupported import mode");
  await chrome.storage.local.set({ vault: payload.vault });
  await chrome.storage.session.remove("key");
  return { configured: true, locked: true };
}

async function changeMasterPassword(currentPassword, newPassword) {
  validateMasterPassword(newPassword);
  await unlock(currentPassword);
  const entries = await readEntries();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(newPassword, salt);
  const encrypted = await encrypt(entries, key);
  await chrome.storage.local.set({ vault: { version: 1, iterations: ITERATIONS, salt: toBase64(salt), ...encrypted } });
  await rememberKey(key);
  return { locked: false };
}

async function getVaultAndKey() {
  const [{ vault }, session] = await Promise.all([
    chrome.storage.local.get("vault"),
    chrome.storage.session.get("key")
  ]);
  if (!vault) throw new Error("LocalPass is not configured");
  if (!session.key) throw new Error("Vault is locked");
  return { vault, key: await crypto.subtle.importKey("raw", fromBase64(session.key), "AES-GCM", false, ["encrypt", "decrypt"]) };
}

async function rememberKey(key) {
  const raw = await crypto.subtle.exportKey("raw", key);
  await chrome.storage.session.set({ key: toBase64(new Uint8Array(raw)) });
}

async function deriveKey(password, salt, iterations = ITERATIONS) {
  const base = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  );
}

async function encrypt(value, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(JSON.stringify(value)));
  return { iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(ciphertext)) };
}

async function decrypt(vault, key) {
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(vault.iv) },
    key,
    fromBase64(vault.ciphertext)
  );
  return JSON.parse(decoder.decode(plaintext));
}

function normalizeUrl(value) {
  const text = String(value).trim();
  const url = new URL(/^https?:\/\//i.test(text) ? text : `http://${text}`);
  return `${url.protocol}//${url.host}${url.pathname === "/" ? "" : url.pathname}`;
}

function matchesUrl(saved, current) {
  try {
    const a = new URL(saved);
    const b = new URL(current);
    return a.hostname === b.hostname && (a.port || "") === (b.port || "");
  } catch {
    return false;
  }
}

function validateMasterPassword(password) {
  if (typeof password !== "string" || password.length < 8) throw new Error("Master password must be at least 8 characters");
}

function toBase64(bytes) {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function fromBase64(value) {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

async function updateIcon() {
  const { configured, locked } = await getStatus();
  if (configured && !locked) {
    await chrome.action.setIcon({ path: { 16: "icons/icon16.png", 32: "icons/icon32.png" } });
  } else {
    await chrome.action.setIcon({ imageData: await getGrayscaleIconData() });
  }
}

async function getGrayscaleIconData() {
  if (!grayscaleIconCache) {
    const entries = await Promise.all(ICON_SIZES.map(async (size) => [size, await toGrayscaleIcon(size)]));
    grayscaleIconCache = Object.fromEntries(entries);
  }
  return grayscaleIconCache;
}

async function toGrayscaleIcon(size) {
  const response = await fetch(chrome.runtime.getURL(`icons/icon${size}.png`));
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, size, size);
  const imageData = ctx.getImageData(0, 0, size, size);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const gray = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    data[i] = data[i + 1] = data[i + 2] = gray;
  }
  return imageData;
}

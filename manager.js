import { escapeHtml, generatePassword, send, showMessage } from "./ui.js";

const $ = (selector) => document.querySelector(selector);
let entries = [];
let configured = false;

init();

async function init() {
  try {
    const status = await send("status");
    configured = status.configured;
    if (!configured) showSetup();
    else if (!status.locked) await showVault();
  } catch (error) { showMessage($("#auth-message"), error.message, true); }
}

function showSetup() {
  $("#auth-title").textContent = "Create your local vault";
  $("#auth-help").textContent = "Choose a master password you can remember. LocalPass cannot recover it.";
  $("#confirm-field").classList.remove("hidden");
  $("#confirm").required = true;
  $("#master").autocomplete = "new-password";
  $("#auth-submit").textContent = "Create vault";
}

async function showVault() {
  entries = (await send("list")).entries;
  $("#auth").classList.add("hidden");
  $("#vault").classList.remove("hidden");
  $("#lock").classList.remove("hidden");
  $("#export").classList.remove("hidden");
  render();
  const params = new URLSearchParams(location.search);
  if (params.has("add")) openEditor(null, params.get("uri") || "");
}

function render() {
  const query = $("#search").value.trim().toLowerCase();
  const filtered = entries.filter((entry) => `${entry.label} ${entry.uri} ${entry.email}`.toLowerCase().includes(query));
  $("#entries").innerHTML = filtered.length ? filtered.map((entry) => `<article class="entry" data-id="${entry.id}">
    <div class="entry-icon">${escapeHtml((entry.label || "?")[0].toUpperCase())}</div>
    <div class="entry-main"><div class="entry-title">${escapeHtml(entry.label)}</div><div class="entry-meta">${escapeHtml(entry.uri)}</div><div class="entry-meta">${escapeHtml(entry.email)}</div></div>
    <div class="entry-actions"><button data-action="copy-email">Copy email</button><button data-action="copy-password">Copy password</button><button data-action="edit">Edit</button><button data-action="remove">Delete</button></div>
  </article>`).join("") : '<div class="empty">No matching accounts. Add one to get started.</div>';
}

function openEditor(entry, suggestedUri = "") {
  $("#edit-form").reset();
  $("#edit-title").textContent = entry ? "Edit account" : "Add account";
  $("#entry-id").value = entry?.id || "";
  $("#entry-created").value = entry?.createdAt || "";
  $("#label").value = entry?.label || "";
  $("#uri").value = entry?.uri || (/^https?:/.test(suggestedUri) ? new URL(suggestedUri).origin : "");
  $("#email").value = entry?.email || "";
  $("#password").value = entry?.password || "";
  $("#notes").value = entry?.notes || "";
  $("#edit-modal").classList.remove("hidden");
  $("#label").focus();
}

$("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const password = $("#master").value;
    if (!configured && password !== $("#confirm").value) throw new Error("Passwords do not match");
    await send(configured ? "unlock" : "setup", { password });
    configured = true;
    await showVault();
  } catch (error) { showMessage($("#auth-message"), error.message, true); }
});

$("#edit-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    entries = (await send("save", { entry: { id: $("#entry-id").value, createdAt: $("#entry-created").value, label: $("#label").value, uri: $("#uri").value, email: $("#email").value, password: $("#password").value, notes: $("#notes").value } })).entries;
    $("#edit-modal").classList.add("hidden");
    render();
    showMessage($("#vault-message"), "Account saved");
  } catch (error) { showMessage($("#edit-message"), error.message, true); }
});

$("#generate").addEventListener("click", () => { $("#password").value = generatePassword(); });
$("#add").addEventListener("click", () => openEditor(null));
$("#search").addEventListener("input", render);
document.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", () => $("#edit-modal").classList.add("hidden")));
$("#entries").addEventListener("click", async (event) => {
  const action = event.target.dataset.action;
  const entry = entries.find((item) => item.id === event.target.closest(".entry")?.dataset.id);
  if (!action || !entry) return;
  if (action === "edit") openEditor(entry);
  if (action === "copy-email" || action === "copy-password") {
    const isEmail = action === "copy-email";
    await navigator.clipboard.writeText(isEmail ? entry.email : entry.password);
    showMessage($("#vault-message"), `${isEmail ? "Email" : "Password"} copied`);
  }
  if (action === "remove" && confirm(`Delete ${entry.label}?`)) {
    try { entries = (await send("remove", { id: entry.id })).entries; render(); }
    catch (error) { showMessage($("#vault-message"), error.message, true); }
  }
});

$("#lock").addEventListener("click", async () => { await send("lock"); location.reload(); });
$("#export").addEventListener("click", async () => {
  try {
    const { payload } = await send("export");
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
    const anchor = Object.assign(document.createElement("a"), { href: url, download: `localpass-backup-${new Date().toISOString().slice(0, 10)}.json` });
    anchor.click();
    URL.revokeObjectURL(url);
  } catch (error) { showMessage($("#vault-message"), error.message, true); }
});
$("#import").addEventListener("click", () => $("#import-file").click());
$("#import-file").addEventListener("change", async (event) => {
  try {
    const payload = JSON.parse(await event.target.files[0].text());
    if (!confirm("Replace the current vault with this encrypted backup?")) return;
    await send("import", { payload, mode: "replace" });
    location.reload();
  } catch (error) { showMessage(configured ? $("#vault-message") : $("#auth-message"), error.message, true); }
});
$("#password-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await send("changeMasterPassword", { currentPassword: $("#current-password").value, newPassword: $("#new-password").value });
    event.target.reset();
    showMessage($("#password-message"), "Master password changed");
  } catch (error) { showMessage($("#password-message"), error.message, true); }
});

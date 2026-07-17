import { escapeHtml, send, showMessage } from "./ui.js";

const $ = (selector) => document.querySelector(selector);
let entries = [];
let currentUrl = "";
let configured = false;

init();

async function init() {
  try {
    const [status, tabs] = await Promise.all([send("status"), chrome.tabs.query({ active: true, currentWindow: true })]);
    configured = status.configured;
    currentUrl = tabs[0]?.url || "";
    if (!configured) showSetup();
    else if (!status.locked) await showVault();
  } catch (error) {
    showMessage($("#auth-message"), error.message, true);
  }
}

function showSetup() {
  $("#auth-title").textContent = "Create your local vault";
  $("#auth-help").textContent = "Choose a master password. It cannot be recovered if you forget it.";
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
  render();
}

function render() {
  const query = $("#search").value.trim().toLowerCase();
  const matches = entries.filter((entry) => !query || `${entry.label} ${entry.uri} ${entry.email}`.toLowerCase().includes(query));
  let hostname = "";
  try { hostname = new URL(currentUrl).hostname; } catch {}
  const siteMatches = query ? matches : matches.filter((entry) => {
    try { return new URL(entry.uri).hostname === hostname; } catch { return false; }
  });
  const visible = siteMatches.length || query ? siteMatches : matches.slice(0, 5);
  $("#site-note").textContent = !query && hostname ? (siteMatches.length ? `${siteMatches.length} account${siteMatches.length === 1 ? "" : "s"} for ${hostname}` : `No accounts for ${hostname}`) : "";
  $("#entries").innerHTML = visible.length ? visible.map(entryTemplate).join("") : '<div class="empty">No saved accounts yet.</div>';
}

function entryTemplate(entry) {
  return `<article class="entry" data-id="${entry.id}">
    <div class="entry-icon">${escapeHtml((entry.label || "?")[0].toUpperCase())}</div>
    <div class="entry-main"><div class="entry-title">${escapeHtml(entry.label)}</div><div class="entry-meta">${escapeHtml(entry.email)}</div></div>
    <div class="entry-actions"><button data-action="fill" title="Fill on page">Fill</button><button data-action="copy-email" title="Copy email">Email</button><button data-action="copy-password" title="Copy password">Password</button></div>
  </article>`;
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

$("#search").addEventListener("input", render);
$("#manage").addEventListener("click", () => chrome.runtime.openOptionsPage());
$("#add").addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL(`manager.html?add=1&uri=${encodeURIComponent(currentUrl)}`) }));
$("#lock").addEventListener("click", async () => { await send("lock"); window.close(); });
$("#entries").addEventListener("click", async (event) => {
  const action = event.target.dataset.action;
  const entry = entries.find((item) => item.id === event.target.closest(".entry")?.dataset.id);
  if (!action || !entry) return;
  try {
    if (action === "copy-email" || action === "copy-password") {
      const isEmail = action === "copy-email";
      await navigator.clipboard.writeText(isEmail ? entry.email : entry.password);
      showMessage($("#vault-message"), `${isEmail ? "Email" : "Password"} copied`);
    } else {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await chrome.tabs.sendMessage(tab.id, { type: "fill", entry });
      window.close();
    }
  } catch (error) { showMessage($("#vault-message"), "Open a normal web page to fill this account", true); }
});

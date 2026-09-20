const config = window.HOURS_APP_CONFIG || {};
const API_URL = String(config.API_URL || "").replace(/\/+$/, "");
const form = document.querySelector("#reportForm");
const message = document.querySelector("#reportMessage");
const startEl = document.querySelector("#reportStartDate");
const endEl = document.querySelector("#reportEndDate");
const rangeLabel = document.querySelector("#selectedRangeLabel");
const hoursEl = document.querySelector("#selectedHoursTotal");
const entriesEl = document.querySelector("#selectedEntryCount");
const areasEl = document.querySelector("#activityAreaCount");
const leaderboardBody = document.querySelector("#leaderboardBody");
const activityTotals = document.querySelector("#activityTotals");

function toDateInputValue(date) {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return new Date(copy.getTime() - copy.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
function setRange(kind) {
  const today = new Date();
  let start = new Date(today);
  if (kind === "month") start = new Date(today.getFullYear(), today.getMonth(), 1);
  else if (kind === "30") start.setDate(today.getDate() - 30);
  else if (kind === "90") start.setDate(today.getDate() - 90);
  else if (kind === "all") start = new Date(2000, 0, 1);
  startEl.value = toDateInputValue(start);
  endEl.value = toDateInputValue(today);
  loadDashboard();
}
async function apiFetch(path) {
  const response = await fetch(`${API_URL}${path}`);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.ok === false) throw new Error(data?.error || `Request failed (${response.status}).`);
  return data;
}
async function loadDashboard() {
  if (!startEl.value || !endEl.value || startEl.value > endEl.value) {
    message.textContent = "Choose a valid start and end date.";
    message.className = "message error";
    return;
  }
  try {
    message.textContent = "Loading public dashboard...";
    message.className = "message";
    const params = new URLSearchParams({ start: startEl.value, end: endEl.value });
    const data = await apiFetch(`/public/stats?${params}`);
    rangeLabel.textContent = `${formatDate(startEl.value)} – ${formatDate(endEl.value)}`;
    hoursEl.textContent = Number(data.totalHours || 0).toFixed(2);
    entriesEl.textContent = Number(data.totalEntries || 0);
    areasEl.textContent = (data.categoryTotals || []).length;
    renderLeaderboard(data.leaderboard || []);
    renderActivities(data.categoryTotals || []);
    message.textContent = "Dashboard updated.";
    message.className = "message success";
  } catch (error) {
    message.textContent = error.message;
    message.className = "message error";
  }
}
function renderLeaderboard(rows) {
  if (!rows.length) {
    leaderboardBody.innerHTML = `<tr><td colspan="3" class="empty">No public leaderboard hours in this range.</td></tr>`;
    return;
  }
  leaderboardBody.innerHTML = rows.map((row, i) => `<tr class="${i < 3 ? "leaderboard-top" : ""}"><td><span class="rank-badge">${i + 1}</span></td><td><strong>${escapeHtml(row.displayName)}</strong></td><td>${Number(row.totalHours || 0).toFixed(2)}</td></tr>`).join("");
}
function renderActivities(rows) {
  if (!rows.length) {
    activityTotals.innerHTML = `<p class="empty">No activity hours in this range.</p>`;
    return;
  }
  const max = Math.max(...rows.map(r => Number(r.totalHours || 0)), 1);
  activityTotals.innerHTML = rows.map(row => {
    const pct = Math.max(2, Math.round(Number(row.totalHours || 0) / max * 100));
    return `<article class="activity-total-card"><div><strong>${escapeHtml(row.activity)}</strong><span>${Number(row.totalHours || 0).toFixed(2)} hours</span></div><div class="activity-bar"><span style="width:${pct}%"></span></div></article>`;
  }).join("");
}
function formatDate(value) {
  const p = String(value).split("-");
  return p.length === 3 ? `${p[1]}/${p[2]}/${p[0]}` : value;
}
function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}
form.addEventListener("submit", e => { e.preventDefault(); loadDashboard(); });
document.querySelectorAll("[data-range]").forEach(btn => btn.addEventListener("click", () => setRange(btn.dataset.range)));
setRange("90");

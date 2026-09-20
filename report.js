const config = window.HOURS_APP_CONFIG || {};
const API_URL = String(config.API_URL || "").replace(/\/+$/, "");

const reportForm = document.querySelector("#reportForm");
const reportMessage = document.querySelector("#reportMessage");
const refreshReportBtn = document.querySelector("#refreshReportBtn");
const startDateEl = document.querySelector("#reportStartDate");
const endDateEl = document.querySelector("#reportEndDate");
const selectedRangeLabel = document.querySelector("#selectedRangeLabel");
const approvedUserCount = document.querySelector("#approvedUserCount");
const selectedEntryCount = document.querySelector("#selectedEntryCount");
const selectedHoursTotal = document.querySelector("#selectedHoursTotal");
const userTotalsBody = document.querySelector("#userTotalsBody");
const leaderboardBody = document.querySelector("#leaderboardBody");
const leaderboardRangeLabel = document.querySelector("#leaderboardRangeLabel");

function setReportMessage(text, type = "") {
  reportMessage.textContent = text;
  reportMessage.className = `message ${type}`.trim();
}

function ensureConfigured() {
  if (!API_URL || !API_URL.startsWith("https://")) {
    setReportMessage("Add the Cloudflare API URL to config.js first.", "error");
    return false;
  }
  return true;
}

async function apiFetch(path) {
  const response = await fetch(`${API_URL}${path}`);
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`The API returned an invalid response (${response.status}).`);
  }
  if (!response.ok || data.ok === false) {
    throw new Error(data.error || `Request failed (${response.status}).`);
  }
  return data;
}

function toDateInputValue(date) {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const local = new Date(copy.getTime() - copy.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function setDefaultDates() {
  const today = new Date();
  startDateEl.value = toDateInputValue(new Date(today.getFullYear(), today.getMonth(), 1));
  endDateEl.value = toDateInputValue(today);
}

function setPresetRange(range) {
  const today = new Date();
  let start = new Date(today);
  if (range === "month") start = new Date(today.getFullYear(), today.getMonth(), 1);
  else if (range === "30") start.setDate(today.getDate() - 30);
  else if (range === "90") start.setDate(today.getDate() - 90);
  startDateEl.value = toDateInputValue(start);
  endDateEl.value = toDateInputValue(today);
  loadSummary();
}

function aggregateUserTotals(users, entries) {
  const map = new Map(users.map(name => [name, { personName: name, entries: 0, totalHours: 0, latestDate: "" }]));
  for (const entry of entries) {
    const name = entry.name || "";
    if (!map.has(name)) map.set(name, { personName: name, entries: 0, totalHours: 0, latestDate: "" });
    const user = map.get(name);
    user.entries += 1;
    user.totalHours += Number(entry.totalHours || 0);
    if (!user.latestDate || String(entry.date) > user.latestDate) user.latestDate = String(entry.date || "");
  }
  return [...map.values()].map(user => ({ ...user, totalHours: Math.round(user.totalHours * 100) / 100 }));
}

function aggregateLeaderboard(entries) {
  const map = new Map();
  for (const entry of entries) {
    const name = entry.name || "";
    if (!name) continue;
    if (!map.has(name)) map.set(name, { personName: name, entries: 0, totalHours: 0 });
    const user = map.get(name);
    user.entries += 1;
    user.totalHours += Number(entry.totalHours || 0);
  }
  return [...map.values()]
    .map(user => ({ ...user, totalHours: Math.round(user.totalHours * 100) / 100 }))
    .sort((a, b) => b.totalHours - a.totalHours || a.personName.localeCompare(b.personName));
}

async function loadSummary() {
  if (!ensureConfigured()) return;
  if (!startDateEl.value || !endDateEl.value) {
    setReportMessage("Choose a start date and end date.", "error");
    return;
  }
  if (startDateEl.value > endDateEl.value) {
    setReportMessage("The start date must be before the end date.", "error");
    return;
  }

  try {
    setReportMessage("Loading report...", "");
    userTotalsBody.innerHTML = `<tr><td colspan="4" class="empty">Loading...</td></tr>`;
    leaderboardBody.innerHTML = `<tr><td colspan="4" class="empty">Loading...</td></tr>`;

    const today = new Date();
    const leaderboardStartDate = new Date(today);
    leaderboardStartDate.setDate(today.getDate() - 90);
    const leaderboardStart = toDateInputValue(leaderboardStartDate);
    const leaderboardEnd = toDateInputValue(today);

    const selectedParams = new URLSearchParams({ start: startDateEl.value, end: endDateEl.value });
    const leaderboardParams = new URLSearchParams({ start: leaderboardStart, end: leaderboardEnd });

    const [usersData, selectedData, leaderboardData] = await Promise.all([
      apiFetch("/users"),
      apiFetch(`/report?${selectedParams.toString()}`),
      apiFetch(`/report?${leaderboardParams.toString()}`)
    ]);

    const users = usersData.users || [];
    const selectedEntries = selectedData.entries || [];
    const leaderboardEntries = leaderboardData.entries || [];

    renderSummary({
      users: aggregateUserTotals(users, selectedEntries),
      leaderboard: aggregateLeaderboard(leaderboardEntries),
      startDate: startDateEl.value,
      endDate: endDateEl.value,
      leaderboardStart,
      leaderboardEnd,
      totalEntries: selectedEntries.length,
      totalHours: selectedEntries.reduce((sum, entry) => sum + Number(entry.totalHours || 0), 0)
    });

    setReportMessage("Report loaded.", "success");
  } catch (error) {
    setReportMessage(error.message, "error");
    userTotalsBody.innerHTML = `<tr><td colspan="4" class="empty">${escapeHtml(error.message)}</td></tr>`;
    leaderboardBody.innerHTML = `<tr><td colspan="4" class="empty">${escapeHtml(error.message)}</td></tr>`;
  }
}

function renderSummary(data) {
  const users = data.users || [];
  const leaderboard = data.leaderboard || [];
  selectedRangeLabel.textContent = `${formatDisplayDate(data.startDate)} – ${formatDisplayDate(data.endDate)}`;
  approvedUserCount.textContent = users.length;
  selectedEntryCount.textContent = Number(data.totalEntries || 0);
  selectedHoursTotal.textContent = Number(data.totalHours || 0).toFixed(2);
  leaderboardRangeLabel.textContent = `${formatDisplayDate(data.leaderboardStart)} – ${formatDisplayDate(data.leaderboardEnd)}`;
  renderUserTotals(users);
  renderLeaderboard(leaderboard);
}

function renderUserTotals(users) {
  if (!users.length) {
    userTotalsBody.innerHTML = `<tr><td colspan="4" class="empty">No approved users found.</td></tr>`;
    return;
  }
  userTotalsBody.innerHTML = users.map(user => `
    <tr>
      <td><strong>${escapeHtml(user.personName)}</strong></td>
      <td>${Number(user.entries || 0)}</td>
      <td>${Number(user.totalHours || 0).toFixed(2)}</td>
      <td>${escapeHtml(user.latestDate || "—")}</td>
    </tr>
  `).join("");
}

function renderLeaderboard(users) {
  if (!users.length) {
    leaderboardBody.innerHTML = `<tr><td colspan="4" class="empty">No hours recorded in the last 90 days.</td></tr>`;
    return;
  }
  leaderboardBody.innerHTML = users.map((user, index) => `
    <tr class="${index < 3 ? "leaderboard-top" : ""}">
      <td><span class="rank-badge">${index + 1}</span></td>
      <td><strong>${escapeHtml(user.personName)}</strong></td>
      <td>${Number(user.entries || 0)}</td>
      <td>${Number(user.totalHours || 0).toFixed(2)}</td>
    </tr>
  `).join("");
}

function formatDisplayDate(value) {
  if (!value) return "";
  const parts = String(value).split("-");
  return parts.length === 3 ? `${parts[1]}/${parts[2]}/${parts[0]}` : value;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

reportForm.addEventListener("submit", (event) => {
  event.preventDefault();
  loadSummary();
});
refreshReportBtn.addEventListener("click", loadSummary);
document.querySelectorAll("[data-range]").forEach(button => {
  button.addEventListener("click", () => setPresetRange(button.dataset.range));
});

setDefaultDates();
loadSummary();

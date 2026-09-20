const config = window.HOURS_APP_CONFIG || {};
const API_URL = String(config.API_URL || "").replace(/\/+$/, "");
const TOKEN_KEY = "5041-hours-admin-token";
let adminToken = sessionStorage.getItem(TOKEN_KEY) || "";
let currentAdminData = null;

const loginSection = document.querySelector("#adminLoginSection");
const adminApp = document.querySelector("#adminApp");
const loginForm = document.querySelector("#adminLoginForm");
const loginMessage = document.querySelector("#loginMessage");
const passwordEl = document.querySelector("#adminPassword");
const logoutBtn = document.querySelector("#logoutBtn");
const reportForm = document.querySelector("#adminReportForm");
const reportMessage = document.querySelector("#adminReportMessage");
const startEl = document.querySelector("#adminStartDate");
const endEl = document.querySelector("#adminEndDate");
const studentBody = document.querySelector("#adminStudentBody");
const entriesBody = document.querySelector("#adminEntriesBody");
const studentFilter = document.querySelector("#adminStudentFilter");
const activityList = document.querySelector("#activityManagementList");
const userList = document.querySelector("#userManagementList");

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
  if (adminToken) loadAdminReport();
}

async function apiFetch(path, options = {}, auth = false) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (auth) headers.Authorization = `Bearer ${adminToken}`;
  const response = await fetch(`${API_URL}${path}`, { ...options, headers });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.ok === false) {
    if (response.status === 401 && auth) logout(false);
    throw new Error(data?.error || `Request failed (${response.status}).`);
  }
  return data;
}

loginForm.addEventListener("submit", async event => {
  event.preventDefault();
  try {
    loginMessage.textContent = "Signing in...";
    loginMessage.className = "message";
    const data = await apiFetch("/admin/login", { method: "POST", body: JSON.stringify({ password: passwordEl.value }) });
    adminToken = data.token;
    sessionStorage.setItem(TOKEN_KEY, adminToken);
    passwordEl.value = "";
    showAdmin();
    await loadAllAdminData();
  } catch (error) {
    loginMessage.textContent = error.message;
    loginMessage.className = "message error";
  }
});

function showAdmin() {
  loginSection.hidden = true;
  adminApp.hidden = false;
}
function logout(showMessage = true) {
  adminToken = "";
  sessionStorage.removeItem(TOKEN_KEY);
  adminApp.hidden = true;
  loginSection.hidden = false;
  if (showMessage) {
    loginMessage.textContent = "Logged out.";
    loginMessage.className = "message success";
  }
}
logoutBtn.addEventListener("click", () => logout(true));

async function loadAllAdminData() {
  await Promise.all([loadAdminReport(), loadActivities(), loadUsers()]);
}

async function loadAdminReport() {
  if (!startEl.value || !endEl.value || startEl.value > endEl.value) return;
  try {
    reportMessage.textContent = "Loading private report...";
    reportMessage.className = "message";
    const params = new URLSearchParams({ start: startEl.value, end: endEl.value });
    currentAdminData = await apiFetch(`/admin/summary?${params}`, {}, true);
    renderStudentSummary(currentAdminData.students || [], currentAdminData.activityBreakdown || []);
    renderEntries(currentAdminData.entries || []);
    populateStudentFilter(currentAdminData.students || []);
    reportMessage.textContent = "Report loaded.";
    reportMessage.className = "message success";
  } catch (error) {
    reportMessage.textContent = error.message;
    reportMessage.className = "message error";
  }
}

function renderStudentSummary(students, breakdown) {
  const byUser = new Map();
  for (const row of breakdown) {
    if (!byUser.has(row.userId)) byUser.set(row.userId, []);
    byUser.get(row.userId).push(row);
  }
  studentBody.innerHTML = students.length ? students.map(student => {
    const details = byUser.get(student.id) || [];
    const detailText = details.length ? details.map(x => `${escapeHtml(x.activity)}: ${Number(x.totalHours).toFixed(2)}`).join("<br>") : "—";
    return `<tr><td><strong>${escapeHtml(student.name)}</strong></td><td>${Number(student.entries || 0)}</td><td>${Number(student.totalHours || 0).toFixed(2)}</td><td>${escapeHtml(student.latestDate || "—")}</td><td>${detailText}</td></tr>`;
  }).join("") : `<tr><td colspan="5" class="empty">No users found.</td></tr>`;
}

function renderEntries(entries) {
  const selectedId = Number(studentFilter.value || 0);
  const filtered = selectedId ? entries.filter(e => Number(e.userId) === selectedId) : entries;
  entriesBody.innerHTML = filtered.length ? filtered.map(entry => `<tr><td>${escapeHtml(entry.date)}</td><td><strong>${escapeHtml(entry.name)}</strong></td><td>${escapeHtml(entry.activity || "Other")}</td><td>${escapeHtml(entry.startTime)}–${escapeHtml(entry.endTime)}</td><td>${Number(entry.totalHours || 0).toFixed(2)}</td><td>${escapeHtml(entry.notes || "")}</td></tr>`).join("") : `<tr><td colspan="6" class="empty">No entries in this range.</td></tr>`;
}
function populateStudentFilter(students) {
  const previous = studentFilter.value;
  studentFilter.innerHTML = `<option value="">All students</option>` + students.map(s => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join("");
  studentFilter.value = previous;
}
studentFilter.addEventListener("change", () => currentAdminData && renderEntries(currentAdminData.entries || []));

async function loadActivities() {
  const data = await apiFetch("/admin/activities", {}, true);
  activityList.innerHTML = (data.activities || []).map(activity => `<div class="admin-list-row"><div><strong>${escapeHtml(activity.name)}</strong><span>${activity.active ? "Active" : "Inactive"}</span></div><button class="resource-button resource-button-secondary small-button" type="button" data-activity-toggle="${activity.id}" data-active="${activity.active ? 1 : 0}">${activity.active ? "Deactivate" : "Activate"}</button></div>`).join("");
}
document.querySelector("#addActivityForm").addEventListener("submit", async event => {
  event.preventDefault();
  const input = document.querySelector("#newActivityName");
  try {
    await apiFetch("/admin/activities", { method: "POST", body: JSON.stringify({ name: input.value.trim() }) }, true);
    input.value = "";
    await loadActivities();
  } catch (error) { window.alert(error.message); }
});
activityList.addEventListener("click", async event => {
  const button = event.target.closest("[data-activity-toggle]");
  if (!button) return;
  try {
    await apiFetch(`/admin/activities/${button.dataset.activityToggle}`, { method: "PATCH", body: JSON.stringify({ active: button.dataset.active !== "1" }) }, true);
    await loadActivities();
  } catch (error) { window.alert(error.message); }
});

async function loadUsers() {
  const data = await apiFetch("/admin/users", {}, true);
  userList.innerHTML = (data.users || []).map(user => `<div class="admin-user-card"><div class="admin-user-main"><strong>${escapeHtml(user.name)}</strong><span>${user.active ? "Active" : "Inactive"} • Public leaderboard: ${user.showOnLeaderboard ? "Yes" : "No"}</span></div><div class="admin-user-actions"><button class="resource-button resource-button-secondary small-button" type="button" data-user-active="${user.id}" data-active="${user.active ? 1 : 0}">${user.active ? "Deactivate" : "Activate"}</button><button class="resource-button resource-button-secondary small-button" type="button" data-user-public="${user.id}" data-public="${user.showOnLeaderboard ? 1 : 0}">${user.showOnLeaderboard ? "Hide Publicly" : "Show Publicly"}</button><button class="resource-button resource-button-secondary small-button" type="button" data-user-pin="${user.id}">Reset PIN</button></div></div>`).join("");
}
document.querySelector("#addUserForm").addEventListener("submit", async event => {
  event.preventDefault();
  const name = document.querySelector("#newUserName");
  const pin = document.querySelector("#newUserPin");
  const visible = document.querySelector("#newUserPublic");
  try {
    await apiFetch("/admin/users", { method: "POST", body: JSON.stringify({ name: name.value.trim(), pin: pin.value.trim(), showOnLeaderboard: visible.checked }) }, true);
    name.value = ""; pin.value = ""; visible.checked = true;
    await loadUsers();
  } catch (error) { window.alert(error.message); }
});
userList.addEventListener("click", async event => {
  const activeBtn = event.target.closest("[data-user-active]");
  const publicBtn = event.target.closest("[data-user-public]");
  const pinBtn = event.target.closest("[data-user-pin]");
  try {
    if (activeBtn) await apiFetch(`/admin/users/${activeBtn.dataset.userActive}`, { method: "PATCH", body: JSON.stringify({ active: activeBtn.dataset.active !== "1" }) }, true);
    else if (publicBtn) await apiFetch(`/admin/users/${publicBtn.dataset.userPublic}`, { method: "PATCH", body: JSON.stringify({ showOnLeaderboard: publicBtn.dataset.public !== "1" }) }, true);
    else if (pinBtn) {
      const newPin = window.prompt("Enter the new PIN for this user:");
      if (!newPin) return;
      await apiFetch(`/admin/users/${pinBtn.dataset.userPin}/reset-pin`, { method: "POST", body: JSON.stringify({ pin: newPin.trim() }) }, true);
    } else return;
    await loadUsers();
    await loadAdminReport();
  } catch (error) { window.alert(error.message); }
});

reportForm.addEventListener("submit", e => { e.preventDefault(); loadAdminReport(); });
document.querySelectorAll("[data-admin-range]").forEach(btn => btn.addEventListener("click", () => setRange(btn.dataset.adminRange)));

function escapeHtml(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

setRange("90");
if (adminToken) {
  showAdmin();
  loadAllAdminData().catch(() => logout(false));
}

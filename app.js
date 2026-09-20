const config = window.HOURS_APP_CONFIG || {};
const API_URL = String(config.API_URL || "").replace(/\/+$/, "");

const form = document.querySelector("#hoursForm");
const formMessage = document.querySelector("#formMessage");
const calculatedHoursEl = document.querySelector("#calculatedHours");
const refreshBtn = document.querySelector("#refreshBtn");
const entriesBody = document.querySelector("#entriesBody");
const totalEntriesEl = document.querySelector("#totalEntries");
const totalHoursEl = document.querySelector("#totalHours");
const nameFilter = document.querySelector("#nameFilter");

const fields = {
  personName: document.querySelector("#personName"),
  pin: document.querySelector("#pin"),
  workDate: document.querySelector("#workDate"),
  startTime: document.querySelector("#startTime"),
  endTime: document.querySelector("#endTime"),
  task: document.querySelector("#task"),
  notes: document.querySelector("#notes")
};

fields.workDate.valueAsDate = new Date();

function setMessage(text, type = "") {
  formMessage.textContent = text;
  formMessage.className = `message ${type}`.trim();
}

function calculateHours() {
  const date = fields.workDate.value || "2000-01-01";
  const start = fields.startTime.value;
  const end = fields.endTime.value;
  if (!start || !end) return 0;

  const startDate = new Date(`${date}T${start}`);
  let endDate = new Date(`${date}T${end}`);
  if (endDate < startDate) endDate.setDate(endDate.getDate() + 1);

  const diffMinutes = (endDate - startDate) / 60000;
  return Math.max(0, diffMinutes / 60);
}

function updateCalculatedHours() {
  calculatedHoursEl.textContent = calculateHours().toFixed(2);
}

[fields.workDate, fields.startTime, fields.endTime].forEach((input) => {
  input.addEventListener("input", updateCalculatedHours);
});

function ensureConfigured() {
  if (!API_URL || !API_URL.startsWith("https://")) {
    setMessage("Add the Cloudflare API URL to config.js first.", "error");
    return false;
  }
  return true;
}

async function apiFetch(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    }
  });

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

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!ensureConfigured()) return;

  const hours = calculateHours();
  if (hours <= 0) {
    showPopup("Check the start time and end time.", "error");
    return;
  }
  if (!fields.personName.value) {
    showPopup("Choose an approved user.", "error");
    return;
  }
  if (!fields.pin.value.trim()) {
    showPopup("Enter your PIN.", "error");
    return;
  }

  const data = {
    name: fields.personName.value.trim(),
    pin: fields.pin.value.trim(),
    date: fields.workDate.value,
    startTime: fields.startTime.value,
    endTime: fields.endTime.value,
    task: fields.task.value.trim(),
    notes: fields.notes.value.trim()
  };

  try {
    setMessage("Submitting entry...", "");
    const result = await apiFetch("/hours", {
      method: "POST",
      body: JSON.stringify(data)
    });

    const submittedHours = Number(result.totalHours ?? hours).toFixed(2);
    const successMessage = result.message || `Hours submitted for ${data.name}.`;
    setMessage(successMessage, "success");
    showPopup(`${successMessage}\n\nDate: ${data.date}\nHours: ${submittedHours}`, "success");

    const selectedName = fields.personName.value;
    form.reset();
    fields.personName.value = selectedName;
    fields.workDate.valueAsDate = new Date();
    updateCalculatedHours();
    await loadEntries();
  } catch (error) {
    setMessage(error.message, "error");
    showPopup(error.message, "error");
  }
});

function showPopup(message, type = "") {
  window.alert(type === "error" ? `Error: ${message}` : message);
}

async function loadApprovedUsers() {
  if (!ensureConfigured()) return;
  try {
    fields.personName.innerHTML = `<option value="">Loading approved users...</option>`;
    const data = await apiFetch("/users");
    renderApprovedUsers(data.users || []);
  } catch (error) {
    fields.personName.innerHTML = `<option value="">Could not load approved users</option>`;
    setMessage(error.message, "error");
  }
}

function renderApprovedUsers(users) {
  if (!users.length) {
    fields.personName.innerHTML = `<option value="">No approved users found</option>`;
    setMessage("No active users are configured in the Hours Tracker database.", "error");
    return;
  }

  fields.personName.innerHTML = [
    `<option value="">Select your name...</option>`,
    ...users.map(user => `<option value="${escapeHtml(user)}">${escapeHtml(user)}</option>`)
  ].join("");
}

function todayIso() {
  const today = new Date();
  const local = new Date(today.getTime() - today.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

async function loadEntries() {
  if (!ensureConfigured()) return;

  const filter = nameFilter.value.trim();
  const params = new URLSearchParams({ start: "2000-01-01", end: todayIso() });
  if (filter) params.set("name", filter);

  try {
    entriesBody.innerHTML = `<tr><td colspan="4" class="empty">Loading...</td></tr>`;
    const data = await apiFetch(`/report?${params.toString()}`);
    renderEntries((data.entries || []).slice(0, 50));
  } catch (error) {
    entriesBody.innerHTML = `<tr><td colspan="4" class="empty">${escapeHtml(error.message)}</td></tr>`;
  }
}

function renderEntries(entries) {
  totalEntriesEl.textContent = entries.length;
  const total = entries.reduce((sum, entry) => sum + Number(entry.totalHours || 0), 0);
  totalHoursEl.textContent = total.toFixed(2);

  if (!entries.length) {
    entriesBody.innerHTML = `<tr><td colspan="4" class="empty">No entries found.</td></tr>`;
    return;
  }

  entriesBody.innerHTML = entries.map((entry) => `
    <tr>
      <td>${escapeHtml(entry.date || "")}</td>
      <td>${escapeHtml(entry.name || "")}</td>
      <td>
        <strong>${escapeHtml(entry.task || "General")}</strong><br />
        <span class="muted small">${escapeHtml(entry.startTime || "")}–${escapeHtml(entry.endTime || "")}</span>
      </td>
      <td>${Number(entry.totalHours || 0).toFixed(2)}</td>
    </tr>
  `).join("");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

refreshBtn.addEventListener("click", () => {
  loadApprovedUsers();
  loadEntries();
});

nameFilter.addEventListener("input", () => {
  clearTimeout(nameFilter._timer);
  nameFilter._timer = setTimeout(loadEntries, 400);
});

updateCalculatedHours();
loadApprovedUsers();
loadEntries();

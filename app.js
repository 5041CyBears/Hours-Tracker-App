const config = window.HOURS_APP_CONFIG || {};
const API_URL = String(config.API_URL || "").replace(/\/+$/, "");

const form = document.querySelector("#hoursForm");
const formMessage = document.querySelector("#formMessage");
const calculatedHoursEl = document.querySelector("#calculatedHours");
const fields = {
  personName: document.querySelector("#personName"),
  pin: document.querySelector("#pin"),
  activityType: document.querySelector("#activityType"),
  workDate: document.querySelector("#workDate"),
  startTime: document.querySelector("#startTime"),
  endTime: document.querySelector("#endTime"),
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
  return Math.max(0, (endDate - startDate) / 3600000);
}

function updateCalculatedHours() {
  calculatedHoursEl.textContent = calculateHours().toFixed(2);
}

[fields.workDate, fields.startTime, fields.endTime].forEach(el => el.addEventListener("input", updateCalculatedHours));

async function apiFetch(path, options = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.ok === false) throw new Error(data?.error || `Request failed (${response.status}).`);
  return data;
}

async function loadOptions() {
  try {
    const [usersData, activitiesData] = await Promise.all([apiFetch("/users"), apiFetch("/activities")]);
    fields.personName.innerHTML = [
      `<option value="">Select your name...</option>`,
      ...(usersData.users || []).map(user => `<option value="${user.id}">${escapeHtml(user.displayName)}</option>`)
    ].join("");
    fields.activityType.innerHTML = [
      `<option value="">Select an activity...</option>`,
      ...(activitiesData.activities || []).map(activity => `<option value="${activity.id}">${escapeHtml(activity.name)}</option>`)
    ].join("");
  } catch (error) {
    setMessage(error.message, "error");
  }
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  const hours = calculateHours();
  if (hours <= 0) return showPopup("Check the start time and end time.", "error");
  if (!fields.personName.value) return showPopup("Choose your name.", "error");
  if (!fields.activityType.value) return showPopup("Choose an activity.", "error");
  if (!fields.pin.value.trim()) return showPopup("Enter your PIN.", "error");

  const payload = {
    userId: Number(fields.personName.value),
    pin: fields.pin.value.trim(),
    activityId: Number(fields.activityType.value),
    date: fields.workDate.value,
    startTime: fields.startTime.value,
    endTime: fields.endTime.value,
    notes: fields.notes.value.trim()
  };

  try {
    setMessage("Submitting entry...", "");
    const result = await apiFetch("/hours", { method: "POST", body: JSON.stringify(payload) });
    const success = result.message || "Hours recorded.";
    setMessage(success, "success");
    showPopup(`${success}\n\nHours: ${Number(result.totalHours || hours).toFixed(2)}`, "success");
    const userId = fields.personName.value;
    const activityId = fields.activityType.value;
    form.reset();
    fields.personName.value = userId;
    fields.activityType.value = activityId;
    fields.workDate.valueAsDate = new Date();
    updateCalculatedHours();
  } catch (error) {
    setMessage(error.message, "error");
    showPopup(error.message, "error");
  }
});

function showPopup(message, type = "") {
  window.alert(type === "error" ? `Error: ${message}` : message);
}

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

updateCalculatedHours();
loadOptions();

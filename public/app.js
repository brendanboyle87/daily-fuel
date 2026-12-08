import { shiftDate, weekDates } from "./date-range.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const mealNames = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snacks" };
const AUTO_REFRESH_INTERVAL_MS = 30_000;
const state = {
  selectedDate: localDateString(new Date()),
  goal: null,
  entries: [],
  favorites: [],
  email: "",
  activeTab: "today",
  loading: false
};

function localDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateFromString(value) { return new Date(`${value}T12:00:00`); }
function formatNumber(value) { return new Intl.NumberFormat().format(value || 0); }
function shortEmail(email) { const [name, domain] = email.split("@"); return domain ? `${name}@${domain}` : email; }

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("Accept", "application/json");
  if (options.body) {
    headers.set("Content-Type", "application/json");
    headers.set("X-Daily-Fuel-Request", "1");
  }
  const response = await fetch(path, { ...options, headers, credentials: "same-origin" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return { data, response };
}

function setConnected(connected, { refreshing = false } = {}) {
  const el = $("#refresh-data");
  el.classList.toggle("offline", !connected);
  el.classList.toggle("refreshing", refreshing);
  el.disabled = refreshing;
  el.setAttribute("aria-busy", String(refreshing));
  el.setAttribute("aria-label", refreshing ? "Refreshing shared data" : connected ? "Refresh shared data" : "Retry refreshing shared data");
  $("#sync-label").textContent = refreshing ? "Refreshing…" : connected ? "Refresh" : "Retry";
}

async function loadData({ quiet = false } = {}) {
  if (state.loading) return false;
  state.loading = true;
  if (!quiet) setConnected(navigator.onLine, { refreshing: true });
  try {
    const from = weekDates(state.selectedDate, localDateString(new Date()))[0];
    const { data } = await api(`/api/bootstrap?date=${encodeURIComponent(state.selectedDate)}&from=${encodeURIComponent(from)}`);
    state.goal = data.goal;
    state.entries = data.entries;
    state.favorites = data.favorites;
    state.email = data.session.email;
    setConnected(true);
    render();
    return true;
  } catch (error) {
    setConnected(false);
    if (!quiet) showToast(error.message, true);
    return false;
  } finally {
    state.loading = false;
  }
}

function selectedEntries() { return state.entries.filter((entry) => entry.local_date === state.selectedDate); }
function selectedTotal() { return selectedEntries().reduce((sum, entry) => sum + entry.calories_consumed, 0); }

function render() {
  renderDate();
  renderProgress();
  renderEntries();
  renderWeek();
  renderFavorites();
  $("#goal-input").value = state.goal ?? "";
  $("#account-email").textContent = state.email || "—";
}

function renderDate() {
  const date = dateFromString(state.selectedDate);
  const today = localDateString(new Date());
  const yesterday = shiftDate(today, -1);
  $("#date-label").textContent = state.selectedDate === today ? "Today" : state.selectedDate === yesterday ? "Yesterday" : date.toLocaleDateString(undefined, { weekday: "long" });
  $("#date-detail").textContent = date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
  $("#date-input").value = state.selectedDate;
  $("#next-date").disabled = state.selectedDate >= today;
  $("#next-date").style.opacity = state.selectedDate >= today ? ".35" : "1";
}

function renderProgress() {
  const total = selectedTotal();
  $("#consumed-total").textContent = formatNumber(total);
  if (state.goal === null) {
    $("#goal-total").textContent = "—";
    $("#progress-percent").textContent = "—";
    $("#progress-ring").style.setProperty("--progress", "0deg");
    $("#progress-message").textContent = "Choose a daily goal in Settings.";
    return;
  }
  const remaining = Math.max(0, state.goal - total);
  const percent = Math.min(100, Math.round((total / state.goal) * 100));
  $("#goal-total").textContent = formatNumber(state.goal);
  $("#progress-percent").textContent = `${percent}%`;
  $("#progress-ring").style.setProperty("--progress", `${percent * 3.6}deg`);
  if (total === 0) $("#progress-message").textContent = "Start with the first meal or snack.";
  else if (remaining > 0) $("#progress-message").textContent = `${formatNumber(remaining)} calories remaining to reach today’s goal.`;
  else if (total === state.goal) $("#progress-message").textContent = "Today’s calorie goal has been reached.";
  else $("#progress-message").textContent = `Goal reached · ${formatNumber(total - state.goal)} calories above the target.`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char]);
}

function renderEntries() {
  const entries = selectedEntries();
  const container = $("#entry-list");
  if (!entries.length) {
    container.innerHTML = `<div class="empty-state"><strong>Nothing logged yet</strong>Add what was actually consumed, including drinks and snacks.</div>`;
    return;
  }
  container.innerHTML = Object.keys(mealNames).map((meal) => {
    const mealEntries = entries.filter((entry) => entry.meal === meal);
    if (!mealEntries.length) return "";
    const subtotal = mealEntries.reduce((sum, entry) => sum + entry.calories_consumed, 0);
    return `<section class="meal-group">
      <div class="meal-heading"><span>${mealNames[meal]}</span><span>${formatNumber(subtotal)} cal</span></div>
      ${mealEntries.map((entry) => `<article class="entry-card">
        <div><h3>${escapeHtml(entry.food_name)}</h3><p class="entry-meta">${entry.consumed_percent}% consumed${entry.notes ? ` · ${escapeHtml(entry.notes)}` : ""}<br>Logged by ${escapeHtml(shortEmail(entry.logged_by))}</p></div>
        <div class="entry-calories"><strong>${formatNumber(entry.calories_consumed)}</strong><span>of ${formatNumber(entry.calories_offered)} cal</span></div>
        <div class="entry-actions"><button class="mini-button" data-edit-entry="${entry.id}">Edit</button><button class="mini-button danger" data-delete-entry="${entry.id}">Delete</button></div>
      </article>`).join("")}
    </section>`;
  }).join("");

  $$('[data-edit-entry]', container).forEach((button) => button.addEventListener("click", () => openEntryDialog(state.entries.find((entry) => entry.id === button.dataset.editEntry))));
  $$('[data-delete-entry]', container).forEach((button) => button.addEventListener("click", () => deleteEntry(button.dataset.deleteEntry)));
}

function renderWeek() {
  const today = localDateString(new Date());
  const days = weekDates(state.selectedDate, today);
  const totals = days.map((date) => state.entries.filter((entry) => entry.local_date === date).reduce((sum, entry) => sum + entry.calories_consumed, 0));
  const max = Math.max(state.goal ?? 0, ...totals, 1);
  $("#week-chart").innerHTML = days.map((date, index) => {
    const value = totals[index];
    const height = Math.max(value ? 3 : 0, Math.round((value / max) * 100));
    const day = dateFromString(date);
    return `<div class="day-column" title="${escapeHtml(date)}: ${formatNumber(value)} calories">
      <div class="bar-track"><div class="bar ${state.goal !== null && value >= state.goal ? "met" : ""}" style="height:${height}%"></div></div>
      <strong>${value ? formatNumber(value) : "—"}</strong>
      <small>${day.toLocaleDateString(undefined, { weekday: "narrow" })}</small>
    </div>`;
  }).join("");
  const average = Math.round(totals.reduce((sum, value) => sum + value, 0) / 7);
  $("#week-range-label").textContent = state.selectedDate === today ? "Last 7 completed days" : "Ending on selected date";
  $("#week-average").textContent = `${formatNumber(average)} cal`;
  $("#week-days-met").textContent = state.goal === null
    ? "—"
    : `${totals.filter((value) => value >= state.goal).length} of 7`;
}

function renderFavorites() {
  const container = $("#favorites-list");
  if (!state.favorites.length) {
    container.innerHTML = `<div class="empty-state"><strong>No favorites yet</strong>Save repeat foods to log them in a few taps.</div>`;
    return;
  }
  container.innerHTML = state.favorites.map((favorite) => `<article class="favorite-card">
    <div><strong>${escapeHtml(favorite.name)}</strong><p>${formatNumber(favorite.calories_offered)} calories${favorite.serving_label ? ` · ${escapeHtml(favorite.serving_label)}` : ""}</p></div>
    <div class="favorite-actions"><button class="secondary-button" data-use-favorite="${favorite.id}">Use</button><button class="mini-button" data-edit-favorite="${favorite.id}" aria-label="Edit ${escapeHtml(favorite.name)}">Edit</button><button class="mini-button danger" data-delete-favorite="${favorite.id}" aria-label="Delete ${escapeHtml(favorite.name)}">Delete</button></div>
  </article>`).join("");
  $$('[data-use-favorite]', container).forEach((button) => button.addEventListener("click", () => {
    const favorite = state.favorites.find((item) => item.id === button.dataset.useFavorite);
    openEntryDialog(null, favorite);
  }));
  $$('[data-edit-favorite]', container).forEach((button) => button.addEventListener("click", () => {
    const favorite = state.favorites.find((item) => item.id === button.dataset.editFavorite);
    openFavoriteDialog(favorite);
  }));
  $$('[data-delete-favorite]', container).forEach((button) => button.addEventListener("click", () => deleteFavorite(button.dataset.deleteFavorite)));
}

function defaultMeal() {
  const hour = new Date().getHours();
  if (hour < 11) return "breakfast";
  if (hour < 15) return "lunch";
  if (hour < 18) return "snack";
  return "dinner";
}

function openEntryDialog(entry = null, favorite = null) {
  const form = $("#entry-form");
  form.reset();
  $("#entry-id").value = entry?.id || "";
  $("#food-name").value = entry?.food_name || favorite?.name || "";
  $("#calories-offered").value = entry?.calories_offered || favorite?.calories_offered || "";
  $("#entry-date").value = entry?.local_date || state.selectedDate;
  $("#entry-notes").value = entry?.notes || "";
  const meal = entry?.meal || defaultMeal();
  $(`input[name="meal"][value="${meal}"]`, form).checked = true;
  const portion = entry?.consumed_percent || 100;
  $(`input[name="consumed_percent"][value="${portion}"]`, form)?.setAttribute("checked", "checked");
  $$('input[name="consumed_percent"]', form).forEach((input) => { input.checked = Number(input.value) === portion; });
  $("#save-favorite-row").hidden = Boolean(entry || favorite);
  $("#entry-dialog-eyebrow").textContent = entry ? "Update the log" : favorite ? "Using a favorite" : "Add to the log";
  $("#entry-dialog-title").textContent = entry ? "Edit entry" : "Food or drink";
  $("#save-entry").textContent = entry ? "Save changes" : "Add to today";
  $("#entry-error").textContent = "";
  updateCaloriePreview();
  $("#entry-dialog").showModal();
  setTimeout(() => $("#food-name").focus(), 80);
}

function updateCaloriePreview() {
  const calories = Number($("#calories-offered").value);
  const checked = $('input[name="consumed_percent"]:checked', $("#entry-form"));
  const percent = Number(checked?.value || 100);
  $("#calorie-preview").textContent = calories > 0 ? `${formatNumber(Math.round(calories * percent / 100))} calories` : "—";
}

async function saveEntry(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const id = $("#entry-id").value;
  const payload = {
    food_name: $("#food-name").value,
    calories_offered: Number($("#calories-offered").value),
    consumed_percent: Number($('input[name="consumed_percent"]:checked', form)?.value || 100),
    meal: $('input[name="meal"]:checked', form)?.value,
    local_date: $("#entry-date").value,
    notes: $("#entry-notes").value
  };
  const button = $("#save-entry");
  button.disabled = true;
  $("#entry-error").textContent = "";
  try {
    await api(id ? `/api/entries/${id}` : "/api/entries", { method: id ? "PUT" : "POST", body: JSON.stringify(payload) });
    if (!id && $("#save-as-favorite").checked) {
      await api("/api/favorites", { method: "POST", body: JSON.stringify({ name: payload.food_name, calories_offered: payload.calories_offered, serving_label: "" }) });
    }
    state.selectedDate = payload.local_date;
    $("#entry-dialog").close();
    showToast(id ? "Entry updated." : "Added to the log.");
    await loadData({ quiet: true });
  } catch (error) {
    $("#entry-error").textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function deleteEntry(id) {
  const entry = state.entries.find((item) => item.id === id);
  if (!entry || !confirm(`Delete “${entry.food_name}” from the log?`)) return;
  try {
    await api(`/api/entries/${id}`, { method: "DELETE", body: JSON.stringify({}) });
    showToast("Entry deleted.");
    await loadData({ quiet: true });
  } catch (error) { showToast(error.message, true); }
}

function openFavoriteDialog(favorite = null) {
  const form = $("#favorite-form");
  form.reset();
  $("#favorite-id").value = favorite?.id || "";
  $("#favorite-name").value = favorite?.name || "";
  $("#favorite-calories").value = favorite?.calories_offered || "";
  $("#serving-label").value = favorite?.serving_label || "";
  $("#favorite-dialog-eyebrow").textContent = favorite ? "Update favorite" : "Quick entry";
  $("#favorite-dialog-title").textContent = favorite ? "Edit favorite" : "New favorite";
  $("#save-favorite").textContent = favorite ? "Save changes" : "Save favorite";
  $("#favorite-error").textContent = "";
  $("#favorite-dialog").showModal();
  setTimeout(() => $("#favorite-name").focus(), 80);
}

async function saveFavorite(event) {
  event.preventDefault();
  const id = $("#favorite-id").value;
  const button = $("#save-favorite");
  button.disabled = true;
  $("#favorite-error").textContent = "";
  try {
    await api(id ? `/api/favorites/${id}` : "/api/favorites", { method: id ? "PUT" : "POST", body: JSON.stringify({
      name: $("#favorite-name").value,
      calories_offered: Number($("#favorite-calories").value),
      serving_label: $("#serving-label").value
    }) });
    $("#favorite-dialog").close();
    showToast(id ? "Favorite updated." : "Favorite saved.");
    await loadData({ quiet: true });
  } catch (error) {
    $("#favorite-error").textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function deleteFavorite(id) {
  const favorite = state.favorites.find((item) => item.id === id);
  if (!favorite || !confirm(`Delete “${favorite.name}” from favorites?`)) return;
  try {
    await api(`/api/favorites/${id}`, { method: "DELETE", body: JSON.stringify({}) });
    showToast("Favorite deleted.");
    await loadData({ quiet: true });
  } catch (error) { showToast(error.message, true); }
}

async function saveGoal(event) {
  event.preventDefault();
  try {
    const goal = Number($("#goal-input").value);
    const { data } = await api("/api/settings/goal", { method: "PUT", body: JSON.stringify({ goal }) });
    state.goal = data.goal;
    render();
    showToast("Daily goal updated.");
  } catch (error) { showToast(error.message, true); }
}

async function exportData() {
  try {
    const response = await fetch("/api/export", { credentials: "same-origin" });
    if (!response.ok) throw new Error("Could not export the data.");
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `daily-fuel-${localDateString(new Date())}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast("Export downloaded.");
  } catch (error) { showToast(error.message, true); }
}

function switchTab(tab) {
  state.activeTab = tab;
  $$('.tab').forEach((button) => button.classList.toggle("active", button.dataset.tab === tab));
  $$('.view').forEach((view) => {
    const active = view.id === `view-${tab}`;
    view.hidden = !active;
    view.classList.toggle("active", active);
  });
}

let toastTimer;
let autoRefreshTimer;
function showToast(message, isError = false) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function stopAutoRefresh() {
  if (autoRefreshTimer) window.clearInterval(autoRefreshTimer);
  autoRefreshTimer = undefined;
}

function startAutoRefresh() {
  stopAutoRefresh();
  if (document.visibilityState !== "visible") return;
  autoRefreshTimer = window.setInterval(() => {
    if (document.visibilityState === "visible" && navigator.onLine) loadData({ quiet: true });
  }, AUTO_REFRESH_INTERVAL_MS);
}

function refreshOnResume() {
  if (document.visibilityState !== "visible") return;
  startAutoRefresh();
  if (navigator.onLine) loadData({ quiet: true });
}

async function refreshManually() {
  const refreshed = await loadData();
  if (refreshed) showToast("Shared log is up to date.");
}

function bindEvents() {
  $("#previous-date").addEventListener("click", async () => { state.selectedDate = shiftDate(state.selectedDate, -1); await loadData(); });
  $("#next-date").addEventListener("click", async () => { if (state.selectedDate < localDateString(new Date())) { state.selectedDate = shiftDate(state.selectedDate, 1); await loadData(); } });
  $("#date-button").addEventListener("click", () => {
    const input = $("#date-input");
    if (typeof input.showPicker === "function") input.showPicker();
    else input.click();
  });
  $("#date-input").addEventListener("change", async (event) => { if (event.target.value <= localDateString(new Date())) { state.selectedDate = event.target.value; await loadData(); } });
  $$('.add-entry-trigger').forEach((button) => button.addEventListener("click", () => openEntryDialog()));
  $$('.close-dialog').forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
  $$('.tab').forEach((button) => button.addEventListener("click", () => switchTab(button.dataset.tab)));
  $("#entry-form").addEventListener("submit", saveEntry);
  $("#calories-offered").addEventListener("input", updateCaloriePreview);
  $$('input[name="consumed_percent"]').forEach((input) => input.addEventListener("change", updateCaloriePreview));
  $("#add-favorite").addEventListener("click", () => openFavoriteDialog());
  $("#favorite-form").addEventListener("submit", saveFavorite);
  $("#goal-form").addEventListener("submit", saveGoal);
  $("#export-data").addEventListener("click", exportData);
  $("#refresh-data").addEventListener("click", refreshManually);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refreshOnResume();
    else stopAutoRefresh();
  });
  window.addEventListener("pageshow", refreshOnResume);
  window.addEventListener("pagehide", stopAutoRefresh);
  window.addEventListener("online", () => { setConnected(true); refreshOnResume(); });
  window.addEventListener("offline", () => setConnected(false));

  const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (isIOS && !standalone && localStorage.getItem("dailyFuelInstallDismissed") !== "1") $("#install-card").hidden = false;
  $("#dismiss-install").addEventListener("click", () => { $("#install-card").hidden = true; localStorage.setItem("dailyFuelInstallDismissed", "1"); });
}

bindEvents();
startAutoRefresh();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/service-worker.js").catch(() => {});
loadData();

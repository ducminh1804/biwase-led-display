const { MODULE_PRESETS, PARAM_DEFS, createDefaultStations, createDefaultVisibleParams, scheduleAlignedInterval } =
  window.BIWASE_CONSTANTS;
const transport = window.ledTransport;

const statusBadge = document.getElementById("statusBadge");
const statusText = document.getElementById("statusText");
const btnTogglePlay = document.getElementById("btnTogglePlay");
const activeStationPill = document.getElementById("activeStationPill");
const lastUpdatedEl = document.getElementById("lastUpdated");

const stageArea = document.getElementById("stageArea");
const stageBox = document.getElementById("stageBox");
const previewFrame = document.getElementById("previewFrame");
const inlineEditor = document.getElementById("inlineEditor");

const btnSettings = document.getElementById("btnSettings");
const settingsBackdrop = document.getElementById("settingsBackdrop");
const btnCloseSettings = document.getElementById("btnCloseSettings");
const presetSelect = document.getElementById("presetSelect");
const customSizeRow = document.getElementById("customSizeRow");
const inputWidth = document.getElementById("inputWidth");
const inputHeight = document.getElementById("inputHeight");
const stationsGrid = document.getElementById("stationsGrid");
const paramsGrid = document.getElementById("paramsGrid");
const inputSwitchInterval = document.getElementById("inputSwitchInterval");
const intervalFieldLabel = document.getElementById("intervalFieldLabel");
const inputLogoFile = document.getElementById("inputLogoFile");
const btnPickLogo = document.getElementById("btnPickLogo");
const btnClearLogo = document.getElementById("btnClearLogo");
const logoStatus = document.getElementById("logoStatus");

const devActions = document.getElementById("devActions");
const btnSimulate = document.getElementById("btnSimulate");
const btnReset = document.getElementById("btnReset");

const toast = document.getElementById("toast");
const toastText = document.getElementById("toastText");
const btnToastUndo = document.getElementById("btnToastUndo");

let isPresenting = false;
let stageW = 2688;
let stageH = 384;
let previewScale = 1;
let logoDataUrl = null;
let stations = createDefaultStations();
let visibleParams = createDefaultVisibleParams();
let activeStationId = 1;
let stationLabel = "ỐNG KHÓI 5M";
let switchIntervalSec = 10;
let simIntervalSec = 5;
let currentMetrics = {};
let activeEditKey = null;
let stopSimTimer = null;
let toastTimer = null;
let undoAction = null;

function buildPresetOptions() {
  presetSelect.innerHTML = "";
  for (const m of MODULE_PRESETS) {
    const opt = document.createElement("option");
    opt.value = `${m.width}x${m.height}`;
    opt.textContent = `${m.id} (${m.width} × ${m.height})`;
    presetSelect.appendChild(opt);
  }
  const custom = document.createElement("option");
  custom.value = "custom";
  custom.textContent = "Tùy chỉnh";
  presetSelect.appendChild(custom);
}

function showToast(message, { isError = false, onUndo = null } = {}) {
  if (toastTimer) clearTimeout(toastTimer);
  toastText.textContent = message;
  toast.classList.toggle("error", isError);
  undoAction = onUndo;
  btnToastUndo.hidden = typeof onUndo !== "function";
  toast.hidden = false;
  toastTimer = setTimeout(() => {
    toast.hidden = true;
    undoAction = null;
  }, onUndo ? 6000 : 3000);
}

btnToastUndo.addEventListener("click", () => {
  if (typeof undoAction === "function") {
    const fn = undoAction;
    undoAction = null;
    toast.hidden = true;
    fn();
  }
});

function markUpdatedNow() {
  const now = new Date();
  lastUpdatedEl.textContent = `Cập nhật ${now.toLocaleTimeString("vi-VN", { hour12: false })}`;
}

function layoutPreview() {
  const availW = Math.max(240, stageArea.clientWidth);
  const availH = Math.max(120, stageArea.clientHeight - 36);
  previewScale = Math.min(availW / stageW, availH / stageH);

  stageBox.style.width = `${Math.round(stageW * previewScale)}px`;
  stageBox.style.height = `${Math.round(stageH * previewScale)}px`;

  previewFrame.style.width = `${stageW}px`;
  previewFrame.style.height = `${stageH}px`;
  previewFrame.style.transform = `scale(${previewScale})`;
}

function syncPreview() {
  if (previewFrame.contentWindow) {
    previewFrame.contentWindow.postMessage(
      {
        type: "preview-state",
        payload: {
          stageWidth: stageW,
          stageHeight: stageH,
          logoDataUrl,
          stationLabel,
          switchIntervalSec,
          visibleParams,
          metrics: currentMetrics,
        },
      },
      "*"
    );
  }
}

function renderPresentationStatus() {
  statusBadge.classList.toggle("live", isPresenting);
  statusText.textContent = isPresenting ? "Đang phát" : "Đã dừng";
  btnTogglePlay.textContent = isPresenting ? "Dừng" : "Phát";
  btnTogglePlay.classList.toggle("stopping", isPresenting);
}

function renderBrightnessControls() {
  brightnessRange.value = brightness;
  brightnessRange.disabled = autoBrightness;
  brightnessVal.textContent = autoBrightness
    ? new Date().getHours() >= 6 && new Date().getHours() < 18
      ? "100%"
      : "25%"
    : `${brightness}%`;
  btnAutoBrightness.classList.toggle("active", autoBrightness);
}

function renderStationsGrid() {
  if (!stationsGrid) return;
  const enabledCount = stations.filter((s) => s.enabled).length;
  intervalFieldLabel.textContent =
    enabledCount <= 1
      ? "Thời gian cập nhật lại dữ liệu (giây)"
      : "Thời gian chuyển màn hình (giây)";

  stationsGrid.innerHTML = "";
  for (const s of stations) {
    const row = document.createElement("label");
    row.className = "station-toggle-row";
    row.innerHTML = `
      <span class="station-toggle-label">${s.id}. ${s.code}</span>
      <span class="switch">
        <input type="checkbox" ${s.enabled ? "checked" : ""} data-station-id="${s.id}" />
        <span class="switch-slider"></span>
      </span>
    `;
    const checkbox = row.querySelector("input");
    checkbox.addEventListener("change", () => {
      const nextEnabled = checkbox.checked;
      const otherEnabled = stations.some((st) => st.id !== s.id && st.enabled);
      if (!nextEnabled && !otherEnabled) {
        checkbox.checked = true;
        showToast("Cần bật ít nhất 1 trạm", { isError: true });
        return;
      }
      s.enabled = nextEnabled;
      const enabledMap = { [s.id]: nextEnabled };
      renderStationsGrid();
      transport.updateConfig({ stationsEnabled: enabledMap });
      showToast(`${nextEnabled ? "Đã bật" : "Đã tắt"} trạm ${s.code}`);
    });
    stationsGrid.appendChild(row);
  }
}

function renderParamsGrid() {
  if (!paramsGrid) return;
  paramsGrid.innerHTML = "";
  for (const p of PARAM_DEFS) {
    const isVisible = visibleParams[p.key] !== false;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `param-chip${isVisible ? " active" : ""}`;
    btn.textContent = p.label;
    btn.title = isVisible ? `Đang hiện ${p.label} — bấm để ẩn` : `Đang ẩn ${p.label} — bấm để hiện`;
    btn.addEventListener("click", () => {
      const next = !isVisible;
      const otherVisible = PARAM_DEFS.some((other) => other.key !== p.key && visibleParams[other.key] !== false);
      if (!next && !otherVisible) {
        showToast("Cần hiển thị ít nhất 1 chỉ số", { isError: true });
        return;
      }
      visibleParams[p.key] = next;
      renderParamsGrid();
      syncPreview();
      transport.updateConfig({ visibleParams: { [p.key]: next } });
      showToast(`${next ? "Đã hiện" : "Đã ẩn"} ${p.label}`);
    });
    paramsGrid.appendChild(btn);
  }

  // Ô thứ 12 giúp lưới 3×4 cân đối, bấm để hiện lại toàn bộ chỉ số
  const allBtn = document.createElement("button");
  allBtn.type = "button";
  allBtn.className = "param-chip param-chip-all";
  allBtn.textContent = "Hiện tất cả";
  allBtn.addEventListener("click", () => {
    const patch = {};
    for (const p of PARAM_DEFS) {
      visibleParams[p.key] = true;
      patch[p.key] = true;
    }
    renderParamsGrid();
    syncPreview();
    transport.updateConfig({ visibleParams: patch });
    showToast("Đã hiện lại tất cả chỉ số");
  });
  paramsGrid.appendChild(allBtn);
}

function applyState(state) {
  isPresenting = Boolean(state.isPresenting);
  stageW = state.stageWidth || 2688;
  stageH = state.stageHeight || 384;
  logoDataUrl = state.logoDataUrl || null;
  if (Array.isArray(state.stations) && state.stations.length > 0) stations = state.stations;
  if (state.visibleParams && typeof state.visibleParams === "object") visibleParams = { ...state.visibleParams };
  if (typeof state.activeStationId === "number") activeStationId = state.activeStationId;
  if (state.stationLabel) stationLabel = state.stationLabel;
  if (typeof state.switchIntervalSec === "number") switchIntervalSec = state.switchIntervalSec;
  if (typeof state.simIntervalSec === "number") simIntervalSec = state.simIntervalSec;
  currentMetrics = { ...state.metrics };

  const activeObj = stations.find((s) => s.id === activeStationId);
  activeStationPill.textContent = activeObj ? `Trạm ${activeObj.code}` : stationLabel;
  inputSwitchInterval.value = switchIntervalSec;

  renderPresentationStatus();
  renderStationsGrid();
  renderParamsGrid();

  inputWidth.value = stageW;
  inputHeight.value = stageH;
  const presetVal = `${stageW}x${stageH}`;
  const hasPreset = Array.from(presetSelect.options).some((o) => o.value === presetVal);
  presetSelect.value = hasPreset ? presetVal : "custom";
  customSizeRow.hidden = hasPreset;

  btnClearLogo.hidden = !logoDataUrl;
  if (!logoDataUrl) {
    logoStatus.textContent = "Chưa có logo";
  } else if (logoDataUrl === "assets/biwase-logo.png") {
    logoStatus.textContent = "Logo BIWASE (mặc định)";
  }

  if (Object.values(currentMetrics).some((v) => v !== null && v !== undefined && v !== "")) {
    markUpdatedNow();
  }

  layoutPreview();
  syncPreview();
}

// --- Direct manipulation trên Preview ---
function openInlineEditor(key, rect) {
  activeEditKey = key;
  const currentVal = currentMetrics[key];
  inlineEditor.value = currentVal === null || currentVal === undefined ? "" : String(currentVal);
  inlineEditor.classList.remove("invalid");

  inlineEditor.style.left = `${Math.round(rect.left * previewScale)}px`;
  inlineEditor.style.top = `${Math.round(rect.top * previewScale)}px`;
  inlineEditor.style.width = `${Math.max(48, Math.round(rect.width * previewScale))}px`;
  inlineEditor.style.height = `${Math.max(28, Math.round(rect.height * previewScale))}px`;
  inlineEditor.hidden = false;
  inlineEditor.focus();
  inlineEditor.select();
}

function commitInlineEditor() {
  if (!activeEditKey || inlineEditor.hidden) return true;
  const raw = inlineEditor.value.trim();

  if (raw !== "" && !/^\d+(\.\d+)?$/.test(raw)) {
    inlineEditor.classList.add("invalid");
    showToast(raw.startsWith("-") ? "Số liệu không được âm" : "Chỉ nhập số hợp lệ", { isError: true });
    inlineEditor.focus();
    return false;
  }

  const nextVal = raw === "" ? null : raw;
  const key = activeEditKey;
  activeEditKey = null;
  inlineEditor.hidden = true;

  if (currentMetrics[key] !== nextVal) {
    currentMetrics[key] = nextVal;
    transport.updateMetrics({ [key]: nextVal });
    if (previewFrame.contentWindow) {
      previewFrame.contentWindow.postMessage({ type: "preview-metrics", payload: { [key]: nextVal } }, "*");
    }
    markUpdatedNow();
  }
  return true;
}

function cancelInlineEditor() {
  activeEditKey = null;
  inlineEditor.hidden = true;
}

inlineEditor.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    commitInlineEditor();
  } else if (e.key === "Escape") {
    e.preventDefault();
    cancelInlineEditor();
  }
});

inlineEditor.addEventListener("blur", () => {
  if (!inlineEditor.hidden) commitInlineEditor();
});

window.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || msg.type !== "preview-col-click") return;
  if (!commitInlineEditor()) return;
  openInlineEditor(msg.key, msg.rect);
});

// --- Nút Phát / Dừng ---
btnTogglePlay.addEventListener("click", () => {
  if (isPresenting) {
    isPresenting = false;
    renderPresentationStatus();
    transport.stopPresentation();
  } else {
    isPresenting = true;
    renderPresentationStatus();
    transport.startPresentation();
  }
});

// --- Sheet Cấu hình (Auto-apply + Undo) ---
function openSettings() {
  settingsBackdrop.hidden = false;
}

function closeSettings() {
  settingsBackdrop.hidden = true;
}

btnSettings.addEventListener("click", openSettings);
btnCloseSettings.addEventListener("click", closeSettings);
settingsBackdrop.addEventListener("click", (e) => {
  if (e.target === settingsBackdrop) closeSettings();
});

function applyConfigWithUndo(nextW, nextH, label) {
  const prevW = stageW;
  const prevH = stageH;
  stageW = nextW;
  stageH = nextH;
  layoutPreview();
  syncPreview();
  transport.updateConfig({ stageWidth: nextW, stageHeight: nextH });
  markUpdatedNow();

  showToast(`Đã chuyển sang ${label}`, {
    onUndo: () => {
      stageW = prevW;
      stageH = prevH;
      inputWidth.value = prevW;
      inputHeight.value = prevH;
      const pv = `${prevW}x${prevH}`;
      const has = Array.from(presetSelect.options).some((o) => o.value === pv);
      presetSelect.value = has ? pv : "custom";
      customSizeRow.hidden = has;
      layoutPreview();
      syncPreview();
      transport.updateConfig({ stageWidth: prevW, stageHeight: prevH });
    },
  });
}

presetSelect.addEventListener("change", () => {
  if (presetSelect.value === "custom") {
    customSizeRow.hidden = false;
    inputWidth.focus();
    return;
  }
  customSizeRow.hidden = true;
  const [w, h] = presetSelect.value.split("x").map(Number);
  inputWidth.value = w;
  inputHeight.value = h;
  const label = presetSelect.options[presetSelect.selectedIndex].textContent;
  applyConfigWithUndo(w, h, label);
});

[inputWidth, inputHeight].forEach((el) => {
  el.addEventListener("change", () => {
    const w = Math.max(320, Number(inputWidth.value) || 2688);
    const h = Math.max(64, Number(inputHeight.value) || 384);
    inputWidth.value = w;
    inputHeight.value = h;
    applyConfigWithUndo(w, h, `${w} × ${h}`);
  });
});

inputSwitchInterval.addEventListener("change", () => {
  const sec = Math.max(1, Math.min(3600, Math.round(Number(inputSwitchInterval.value) || 10)));
  const prevSec = switchIntervalSec;
  switchIntervalSec = sec;
  inputSwitchInterval.value = sec;
  transport.updateConfig({ switchIntervalSec: sec });
  showToast(`Chu kỳ: ${sec} giây`, {
    onUndo: () => {
      switchIntervalSec = prevSec;
      inputSwitchInterval.value = prevSec;
      transport.updateConfig({ switchIntervalSec: prevSec });
    },
  });
});

btnPickLogo.addEventListener("click", () => inputLogoFile.click());

inputLogoFile.addEventListener("change", () => {
  const file = inputLogoFile.files && inputLogoFile.files[0];
  if (!file) return;
  const prevLogo = logoDataUrl;
  const reader = new FileReader();
  reader.onload = () => {
    logoDataUrl = typeof reader.result === "string" ? reader.result : null;
    logoStatus.textContent = file.name;
    btnClearLogo.hidden = !logoDataUrl;
    syncPreview();
    transport.updateConfig({ logoDataUrl });
    showToast("Đã cập nhật logo", {
      onUndo: () => {
        logoDataUrl = prevLogo;
        btnClearLogo.hidden = !prevLogo;
        logoStatus.textContent = prevLogo ? "Logo trước đó" : "Mặc định";
        syncPreview();
        transport.updateConfig({ logoDataUrl: prevLogo });
      },
    });
  };
  reader.readAsDataURL(file);
});

btnClearLogo.addEventListener("click", () => {
  const prevLogo = logoDataUrl;
  inputLogoFile.value = "";
  logoDataUrl = null;
  logoStatus.textContent = "Mặc định";
  btnClearLogo.hidden = true;
  syncPreview();
  transport.updateConfig({ logoDataUrl: null });
  showToast("Đã xóa logo", {
    onUndo: () => {
      logoDataUrl = prevLogo;
      btnClearLogo.hidden = !prevLogo;
      logoStatus.textContent = "Đã khôi phục";
      syncPreview();
      transport.updateConfig({ logoDataUrl: prevLogo });
    },
  });
});

// --- Công cụ kiểm thử (phím tắt Ctrl+Shift+D) ---
function generateRandomMetrics() {
  const next = {};
  for (const p of PARAM_DEFS) {
    next[p.key] = (p.min + Math.random() * (p.max - p.min)).toFixed(p.decimals);
  }
  return next;
}

function runSimTick() {
  const byStation = {};
  for (const s of stations) {
    if (s.enabled) {
      const m = generateRandomMetrics();
      s.metrics = m;
      byStation[s.id] = m;
    }
  }
  currentMetrics = { ...(byStation[activeStationId] || generateRandomMetrics()) };
  syncPreview();
  if (typeof transport.updateAllMetrics === "function") {
    transport.updateAllMetrics(byStation);
  } else {
    transport.updateMetrics(currentMetrics);
  }
  markUpdatedNow();
}

function clearPreviewModeActive() {
  document.querySelectorAll("[data-preview-mode]").forEach((b) => b.classList.remove("active"));
}

function toggleSimulation() {
  clearPreviewModeActive();
  if (stopSimTimer) {
    stopSimTimer();
    stopSimTimer = null;
    btnSimulate.classList.remove("active");
    btnSimulate.textContent = "Giả lập dữ liệu";
    return;
  }
  btnSimulate.classList.add("active");
  btnSimulate.textContent = "Dừng giả lập";

  runSimTick();
  // Thời gian nhảy số ngầm mặc định 5 giây, độc lập với thời gian chuyển màn hình
  stopSimTimer = scheduleAlignedInterval(simIntervalSec, runSimTick);
}

document.querySelectorAll("[data-preview-mode]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (stopSimTimer) toggleSimulation();
    clearPreviewModeActive();
    btn.classList.add("active");
    const mode = btn.dataset.previewMode;
    const prevMetrics = { ...currentMetrics };
    const next = {};
    for (const p of PARAM_DEFS) {
      if (mode === "normal") {
        next[p.key] = ((p.min + p.max) / 2).toFixed(p.decimals);
      } else if (mode === "warn") {
        next[p.key] = p.warn.toFixed(p.decimals);
      } else if (mode === "alert") {
        next[p.key] = (p.limit * 1.08).toFixed(p.decimals);
      }
    }
    currentMetrics = next;
    syncPreview();
    transport.updateMetrics(next);
    markUpdatedNow();
    showToast(`Đang thử trạng thái: ${btn.textContent}`, {
      onUndo: () => {
        clearPreviewModeActive();
        currentMetrics = prevMetrics;
        syncPreview();
        transport.updateMetrics(prevMetrics);
      },
    });
  });
});

btnSimulate.addEventListener("click", toggleSimulation);

btnReset.addEventListener("click", () => {
  if (stopSimTimer) toggleSimulation();
  clearPreviewModeActive();
  const prevStations = stations.map((s) => ({ ...s, metrics: { ...s.metrics } }));
  const empty = {};
  for (const p of PARAM_DEFS) empty[p.key] = null;

  const emptyByStation = {};
  for (const s of stations) {
    s.metrics = { ...empty };
    emptyByStation[s.id] = { ...empty };
  }
  currentMetrics = empty;
  syncPreview();
  if (typeof transport.updateAllMetrics === "function") {
    transport.updateAllMetrics(emptyByStation);
  } else {
    transport.updateMetrics(empty);
  }
  lastUpdatedEl.textContent = "Chưa có dữ liệu";

  showToast("Đã xóa toàn bộ số liệu", {
    onUndo: () => {
      const restoreByStation = {};
      for (const s of prevStations) restoreByStation[s.id] = s.metrics;
      stations = prevStations;
      currentMetrics = { ...(restoreByStation[activeStationId] || empty) };
      syncPreview();
      if (typeof transport.updateAllMetrics === "function") {
        transport.updateAllMetrics(restoreByStation);
      } else {
        transport.updateMetrics(currentMetrics);
      }
      markUpdatedNow();
    },
  });
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !settingsBackdrop.hidden) {
    closeSettings();
  } else if (e.ctrlKey && e.shiftKey && e.key.toUpperCase() === "D") {
    e.preventDefault();
    toggleSimulation();
  }
});

previewFrame.addEventListener("load", syncPreview);
new ResizeObserver(layoutPreview).observe(stageArea);

buildPresetOptions();
renderStationsGrid();
renderParamsGrid();
transport.getInitState().then(applyState);
transport.onControlSync(applyState);

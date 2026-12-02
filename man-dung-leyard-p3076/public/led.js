const ledStage = document.getElementById("ledStage");
const headerLogoImg = document.getElementById("headerLogoImg");
const headerLogoText = document.getElementById("headerLogoText");
const ledStationName = document.getElementById("ledStationName");
const ledClock = document.getElementById("ledClock");
const ledDate = document.getElementById("ledDate");

const PARAM_MAP = new Map(
  ((window.BIWASE_CONSTANTS && window.BIWASE_CONSTANTS.PARAM_DEFS) || []).map((p) => [p.key, p])
);

const HEADER_FIT_SELECTORS = [
  ".title-line-1",
  ".title-line-2",
  ".title-line-3",
  ".station-name",
];

function measureFitSize(el) {
  if (!el || el.clientWidth <= 0) return null;
  el.style.fontSize = "";
  const computed = parseFloat(window.getComputedStyle(el).fontSize);
  if (!computed || Number.isNaN(computed)) return null;

  const availableW = Math.max(10, el.clientWidth - 10);
  const availableH = Math.max(10, el.clientHeight - 4);
  const overflowX = el.scrollWidth > availableW;
  const overflowY = el.scrollHeight > availableH;

  if (!overflowX && !overflowY) return Math.floor(computed);

  const ratioX = overflowX ? availableW / el.scrollWidth : 1;
  const ratioY = overflowY ? availableH / el.scrollHeight : 1;
  return Math.max(10, Math.floor(computed * Math.min(ratioX, ratioY) * 0.96));
}

function fitAllText() {
  for (const selector of HEADER_FIT_SELECTORS) {
    document.querySelectorAll(selector).forEach((el) => {
      const size = measureFitSize(el);
      if (size !== null) el.style.fontSize = `${size}px`;
    });
  }

  const valEls = Array.from(document.querySelectorAll(".metric-row:not(.hidden-col) .metric-val"));
  let uniformSize = Infinity;
  for (const el of valEls) {
    const size = measureFitSize(el);
    if (size !== null && size < uniformSize) {
      uniformSize = size;
    }
  }
  if (Number.isFinite(uniformSize)) {
    for (const el of valEls) {
      el.style.fontSize = `${uniformSize}px`;
    }
  }
}

function applyMetrics(metrics) {
  if (!metrics) return;
  for (const [key, val] of Object.entries(metrics)) {
    const el = document.querySelector(`[data-param="${key}"]`);
    if (!el) continue;

    const isEmpty = val === null || val === undefined || val === "" || val === "—";
    const text = isEmpty ? "---" : String(val).replace(/^-/, "\u2212");

    el.classList.remove("empty", "warn", "alert");
    if (isEmpty) {
      el.classList.add("empty");
    } else {
      const num = Number(val);
      const def = PARAM_MAP.get(key);
      if (def && !Number.isNaN(num)) {
        if (typeof def.limit === "number" && num >= def.limit) {
          el.classList.add("alert");
        } else if (typeof def.warn === "number" && num >= def.warn) {
          el.classList.add("warn");
        }
      }
    }

    if (el.textContent !== text) {
      el.textContent = text;
    }
  }
  requestAnimationFrame(fitAllText);
}

function applyLogo(logoDataUrl) {
  if (logoDataUrl) {
    headerLogoImg.src = logoDataUrl;
    headerLogoImg.hidden = false;
    headerLogoText.hidden = true;
  } else {
    headerLogoImg.removeAttribute("src");
    headerLogoImg.hidden = true;
    headerLogoText.hidden = false;
  }
}

function applyVisibleParams(visibleParams) {
  const rows = Array.from(document.querySelectorAll(".metric-row[data-col]"));
  let lastVisible = null;
  for (const row of rows) {
    const key = row.dataset.col;
    const isVisible = !visibleParams || visibleParams[key] !== false;
    row.classList.toggle("hidden-col", !isVisible);
    row.classList.remove("last-visible");
    if (isVisible) lastVisible = row;
  }
  if (lastVisible) lastVisible.classList.add("last-visible");
}

function applyLedState(state) {
  if (!state) return;
  ledStage.style.width = `${state.stageWidth}px`;
  ledStage.style.height = `${state.stageHeight}px`;
  ledStage.style.transform = "none";

  if (ledStationName && state.stationLabel) {
    ledStationName.textContent = `TRẠM XỬ LÝ KHÍ THẢI · ${state.stationLabel}`;
  }

  applyLogo(state.logoDataUrl);
  applyVisibleParams(state.visibleParams);
  applyMetrics(state.metrics);
  requestAnimationFrame(fitAllText);
}

const isEmbeddedPreview = window.self !== window.top;

if (isEmbeddedPreview) {
  document.body.classList.add("embedded-preview");
  document.querySelectorAll(".metric-row").forEach((row) => {
    row.addEventListener("click", () => {
      const valEl = row.querySelector(".metric-val[data-param]");
      if (!valEl) return;
      const r = valEl.getBoundingClientRect();
      window.parent.postMessage(
        {
          type: "preview-col-click",
          key: valEl.dataset.param,
          rect: { left: r.left, top: r.top, width: r.width, height: r.height },
        },
        "*"
      );
    });
  });
}

if (!isEmbeddedPreview && window.ledTransport) {
  window.ledTransport.onLedStateUpdate(applyLedState);
  window.ledTransport.onLedMetricsUpdate(applyMetrics);
}

if (!isEmbeddedPreview && !window.ledApp) {
  document.addEventListener("dblclick", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });
}

window.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "preview-state") applyLedState(msg.payload);
  if (msg.type === "preview-metrics") applyMetrics(msg.payload);
});

if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(fitAllText);
}

function updateClock() {
  if (!ledClock || !ledDate) return;
  const now = new Date();
  ledClock.textContent = now.toLocaleTimeString("vi-VN", { hour12: false });
  ledDate.textContent = now.toLocaleDateString("vi-VN");
}

function startAlignedClock() {
  updateClock();
  const delay = (1000 - (Date.now() % 1000)) + 10;
  setTimeout(startAlignedClock, delay);
}

startAlignedClock();

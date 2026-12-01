const ledStage = document.getElementById("ledStage");
const headerLogoImg = document.getElementById("headerLogoImg");
const headerLogoText = document.getElementById("headerLogoText");
const ledStationName = document.getElementById("ledStationName");
const stationProgressFill = document.getElementById("stationProgressFill");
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

/**
 * Tính cỡ chữ vừa khít khung chứa (làm tròn số nguyên px để nét chữ khớp lưới LED).
 * @param {HTMLElement} el
 * @returns {number | null}
 */
function measureFitSize(el) {
  if (!el || el.clientWidth <= 0) return null;
  el.style.fontSize = "";
  const computed = parseFloat(window.getComputedStyle(el).fontSize);
  if (!computed || Number.isNaN(computed)) return null;

  const availableW = Math.max(10, el.clientWidth - 6);
  const availableH = Math.max(10, el.clientHeight - 2);
  const overflowX = el.scrollWidth > availableW;
  const overflowY = el.scrollHeight > availableH;

  if (!overflowX && !overflowY) return Math.floor(computed);

  const ratioX = overflowX ? availableW / el.scrollWidth : 1;
  const ratioY = overflowY ? availableH / el.scrollHeight : 1;
  return Math.max(8, Math.floor(computed * Math.min(ratioX, ratioY) * 0.96));
}

function fitAllText() {
  for (const selector of HEADER_FIT_SELECTORS) {
    document.querySelectorAll(selector).forEach((el) => {
      const size = measureFitSize(el);
      if (size !== null) el.style.fontSize = `${size}px`;
    });
  }

  // Đồng nhất cỡ chữ cho toàn bộ hàng số liệu đang hiển thị (tính theo ô dài nhất như FLOW)
  const valEls = Array.from(document.querySelectorAll(".metric-col:not(.hidden-col) .metric-val"));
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
    // Dùng dấu trừ thật (−) thay cho gạch ngang ngắn (-); mất dữ liệu dùng ---
    const text = isEmpty ? "---" : String(val).replace(/^-/, "\u2212");

    const colEl = el.closest(".metric-col");

    el.classList.remove("empty", "warn", "alert");
    if (colEl) colEl.classList.remove("state-warn", "state-alert");

    if (isEmpty) {
      el.classList.add("empty");
    } else {
      const num = Number(val);
      const def = PARAM_MAP.get(key);
      if (def && !Number.isNaN(num)) {
        if (typeof def.limit === "number" && num >= def.limit) {
          el.classList.add("alert");
          if (colEl) colEl.classList.add("state-alert");
        } else if (typeof def.warn === "number" && num >= def.warn) {
          el.classList.add("warn");
          if (colEl) colEl.classList.add("state-warn");
        }
      }
    }

    if (el.textContent !== text) {
      el.textContent = text;
    }
  }
  requestAnimationFrame(fitAllText);
}

/**
 * Chọn bố cục theo chiều cao pixel thật của bảng LED:
 *  - tier-l (>= 300px): P1.86 / P2 / P2.5 / P3 — đầy đủ 3 dòng tiêu đề
 *  - tier-m (160–299px): P4 / P5 / P6 — tiêu đề rút gọn 1 dòng
 *  - tier-s (< 160px):  P8 / P10 — bỏ tiêu đề, chỉ hiển thị số liệu
 */
function getLayoutTier(stageHeight) {
  if (stageHeight >= 300) return "tier-l";
  if (stageHeight >= 160) return "tier-m";
  return "tier-s";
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

const COL_WEIGHTS = {
  so2: 0.92,
  co: 0.92,
  no: 0.92,
  no2: 0.92,
  nox: 0.92,
  hcl: 0.92,
  pm: 0.92,
  o2: 0.85,
  flow: 1.45,
  temp: 0.95,
  p: 0.95,
};

function applyVisibleParams(visibleParams) {
  const metricsSection = document.querySelector(".metrics-section");
  const unitGroup = document.getElementById("unitGroupPollutant");
  const cols = Array.from(document.querySelectorAll(".metric-col[data-col]"));
  if (!metricsSection || cols.length === 0) return;

  const visibleWeights = [];
  let visiblePollutants = 0;
  let lastVisiblePollutant = null;
  let hasVisibleOp = false;

  for (const col of cols) {
    const key = col.dataset.col;
    const isVisible = !visibleParams || visibleParams[key] !== false;
    col.classList.toggle("hidden-col", !isVisible);
    col.classList.remove("group-last");

    if (isVisible) {
      visibleWeights.push(`${COL_WEIGHTS[key] || 1}fr`);
      if (col.classList.contains("group-pollutant")) {
        visiblePollutants++;
        lastVisiblePollutant = col;
      } else {
        hasVisibleOp = true;
      }
    }

    const unitEl = document.querySelector(`[data-unit-col="${key}"]`);
    if (unitEl) {
      unitEl.classList.toggle("hidden-col", !isVisible);
    }
  }

  if (lastVisiblePollutant && hasVisibleOp) {
    lastVisiblePollutant.classList.add("group-last");
  }

  if (unitGroup) {
    unitGroup.classList.toggle("hidden-col", visiblePollutants === 0);
    if (visiblePollutants > 0) {
      unitGroup.style.gridColumn = `1 / span ${visiblePollutants}`;
      unitGroup.style.marginRight = hasVisibleOp ? "6px" : "0";
    }
  }

  if (visibleWeights.length > 0) {
    metricsSection.style.setProperty("--col-tracks", visibleWeights.join(" "));
  }
}

function applyBrightness(brightness, autoBrightness) {
  let pct = typeof brightness === "number" ? brightness : 100;
  if (autoBrightness) {
    const hour = new Date().getHours();
    // Ban ngày (06:00–17:59): 100%, ban đêm (18:00–05:59): 25% chống chói
    pct = hour >= 6 && hour < 18 ? 100 : 25;
  }
  pct = Math.min(100, Math.max(10, pct));
  ledStage.style.filter = pct >= 100 ? "" : `brightness(${pct}%)`;
}

let lastAutoBrightness = false;
let lastBrightness = 100;
let currentSwitchIntervalSec = 10;

function applyLedState(state) {
  if (!state) return;
  // Khóa cứng 1:1 pixel — không bao giờ scale (scale làm nhòe chữ trên LED)
  ledStage.style.width = `${state.stageWidth}px`;
  ledStage.style.height = `${state.stageHeight}px`;
  ledStage.style.transform = "none";
  ledStage.classList.remove("tier-l", "tier-m", "tier-s");
  ledStage.classList.add(getLayoutTier(state.stageHeight));

  lastBrightness = typeof state.brightness === "number" ? state.brightness : 100;
  lastAutoBrightness = Boolean(state.autoBrightness);
  applyBrightness(lastBrightness, lastAutoBrightness);

  if (typeof state.switchIntervalSec === "number" && state.switchIntervalSec >= 1) {
    currentSwitchIntervalSec = state.switchIntervalSec;
  }

  if (ledStationName && state.stationLabel) {
    ledStationName.textContent = `TRẠM XỬ LÝ KHÍ THẢI · ${state.stationLabel}`;
  }

  applyLogo(state.logoDataUrl);
  applyVisibleParams(state.visibleParams);
  applyMetrics(state.metrics);
  requestAnimationFrame(fitAllText);
}

function updateStationProgress() {
  if (stationProgressFill) {
    const ms = Math.max(1, currentSwitchIntervalSec) * 1000;
    const d = new Date();
    const msInDay =
      ((d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) * 1000) +
      d.getMilliseconds();
    const pct = ((msInDay % ms) / ms) * 100;
    stationProgressFill.style.width = `${pct.toFixed(2)}%`;
  }
  requestAnimationFrame(updateStationProgress);
}

requestAnimationFrame(updateStationProgress);

function updateClock() {
  if (!ledClock || !ledDate) return;
  const now = new Date();
  ledClock.textContent = now.toLocaleTimeString("vi-VN", { hour12: false });
  ledDate.textContent = now.toLocaleDateString("vi-VN");
}

function startAlignedClock() {
  updateClock();
  const delay = (1000 - (Date.now() % 1000)) + 10;
  setTimeout(() => {
    startAlignedClock();
  }, delay);
}

startAlignedClock();

setInterval(() => {
  if (lastAutoBrightness) {
    applyBrightness(lastBrightness, true);
  }
}, 60000);

const isEmbeddedPreview = window.self !== window.top;

if (isEmbeddedPreview) {
  document.body.classList.add("embedded-preview");
  document.querySelectorAll(".metric-col").forEach((col) => {
    col.addEventListener("click", () => {
      const valEl = col.querySelector(".metric-val[data-param]");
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

// Trên bản Web (tab trình chiếu độc lập), nhấp đúp chuột để bật/tắt Fullscreen
if (!isEmbeddedPreview && !window.ledApp) {
  document.addEventListener("dblclick", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });
}

// Nhận dữ liệu khi được nhúng làm khung Xem trước trong Control Window
window.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "preview-state") applyLedState(msg.payload);
  if (msg.type === "preview-metrics") applyMetrics(msg.payload);
});

if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(fitAllText);
}

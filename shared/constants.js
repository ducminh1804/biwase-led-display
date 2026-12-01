(function (root) {
  const PANEL_MM = { w: 6720, h: 960 };

  const MODULE_PRESETS = [
    { id: "P1.86", mmW: 320, mmH: 160, pxW: 172, pxH: 86 },
    { id: "P2", mmW: 320, mmH: 160, pxW: 160, pxH: 80 },
    { id: "P2.5", mmW: 320, mmH: 160, pxW: 128, pxH: 64 },
    { id: "P3", mmW: 192, mmH: 192, pxW: 64, pxH: 64 },
    { id: "P3.076", mmW: 320, mmH: 160, pxW: 104, pxH: 52 },
    { id: "P4", mmW: 320, mmH: 160, pxW: 80, pxH: 40 },
    { id: "P5", mmW: 320, mmH: 160, pxW: 64, pxH: 32 },
    { id: "P6", mmW: 192, mmH: 192, pxW: 32, pxH: 32 },
    { id: "P8", mmW: 320, mmH: 160, pxW: 40, pxH: 20 },
    { id: "P10", mmW: 320, mmH: 160, pxW: 32, pxH: 16 },
  ].map((m) => {
    const cols = Math.round(PANEL_MM.w / m.mmW);
    const rows = Math.round(PANEL_MM.h / m.mmH);
    return { ...m, cols, rows, width: cols * m.pxW, height: rows * m.pxH };
  });

  const PARAM_DEFS = [
    { key: "o2", label: "O₂", unit: "%", decimals: 2, min: 4, max: 18, warn: 19, limit: 21 },
    { key: "so2", label: "SO₂", unit: "mg/Nm³", decimals: 2, min: 5, max: 120, warn: 150, limit: 200 },
    { key: "co", label: "CO", unit: "mg/Nm³", decimals: 2, min: 10, max: 180, warn: 200, limit: 250 },
    { key: "no", label: "NO", unit: "mg/Nm³", decimals: 2, min: 15, max: 200, warn: 220, limit: 280 },
    { key: "no2", label: "NO₂", unit: "mg/Nm³", decimals: 2, min: 5, max: 90, warn: 100, limit: 130 },
    { key: "nox", label: "NOₓ", unit: "mg/Nm³", decimals: 2, min: 20, max: 260, warn: 280, limit: 350 },
    { key: "hcl", label: "HCl", unit: "mg/Nm³", decimals: 2, min: 0.5, max: 25, warn: 30, limit: 40 },
    { key: "pm", label: "PM", unit: "mg/Nm³", decimals: 2, min: 2, max: 40, warn: 45, limit: 60 },
    { key: "flow", label: "FLOW", unit: "Nm³/h", decimals: 2, min: 12000, max: 45000, warn: 50000, limit: 60000 },
    { key: "temp", label: "TEMP", unit: "°C", decimals: 2, min: 95, max: 165, warn: 180, limit: 210 },
    { key: "p", label: "P", unit: "kPa", decimals: 3, min: 0.05, max: 1.5, warn: 2.0, limit: 2.5 },
  ];

  function createDefaultMetrics() {
    const metrics = {};
    for (const p of PARAM_DEFS) {
      metrics[p.key] = null;
    }
    return metrics;
  }

  function createDefaultStations() {
    return Array.from({ length: 10 }, (_, idx) => {
      const order = idx + 1;
      const code = order === 1 ? "5M" : order === 2 ? "12M" : `(${order})`;
      return {
        id: order,
        code,
        label: `ỐNG KHÓI ${code}`,
        enabled: order <= 2,
        metrics: createDefaultMetrics(),
      };
    });
  }

  function createDefaultVisibleParams() {
    const visible = {};
    for (const p of PARAM_DEFS) {
      visible[p.key] = true;
    }
    return visible;
  }

  function createDefaultState() {
    const stations = createDefaultStations();
    return {
      isPresenting: false,
      stageWidth: 2688,
      stageHeight: 384,
      fullDisplayCover: true,
      brightness: 100,
      autoBrightness: false,
      logoDataUrl: "assets/biwase-logo.png",
      switchIntervalSec: 10,
      simIntervalSec: 5,
      activeStationId: 1,
      stations,
      visibleParams: createDefaultVisibleParams(),
      metrics: { ...stations[0].metrics },
      lastUpdatedAt: null,
    };
  }

  function getEnabledStations(state) {
    const enabled = (state.stations || []).filter((s) => s.enabled);
    return enabled.length > 0 ? enabled : state.stations.slice(0, 1);
  }

  function getActiveStation(state) {
    const enabled = getEnabledStations(state);
    return enabled.find((s) => s.id === state.activeStationId) || enabled[0];
  }

  function stepStationRotation(state) {
    const enabled = getEnabledStations(state);
    if (enabled.length >= 2) {
      const idx = enabled.findIndex((s) => s.id === state.activeStationId);
      const next = enabled[(idx + 1) % enabled.length];
      state.activeStationId = next.id;
      state.metrics = { ...next.metrics };
    } else if (enabled.length === 1) {
      state.activeStationId = enabled[0].id;
      state.metrics = { ...enabled[0].metrics };
    }
    state.lastUpdatedAt = Date.now();
    return getActiveStation(state);
  }

  function updateActiveMetrics(state, metricsPatch) {
    const active = getActiveStation(state);
    if (active) {
      active.metrics = { ...active.metrics, ...metricsPatch };
      state.metrics = { ...active.metrics };
    } else {
      state.metrics = { ...state.metrics, ...metricsPatch };
    }
    state.lastUpdatedAt = Date.now();
  }

  function updateAllStationsMetrics(state, metricsByStationId) {
    if (!metricsByStationId || typeof metricsByStationId !== "object") return;
    for (const s of state.stations) {
      if (metricsByStationId[s.id]) {
        s.metrics = { ...s.metrics, ...metricsByStationId[s.id] };
      }
    }
    const active = getActiveStation(state);
    if (active) state.metrics = { ...active.metrics };
    state.lastUpdatedAt = Date.now();
  }

  function applyVisibleParams(state, patch) {
    if (!patch || typeof patch !== "object") return;
    if (!state.visibleParams) state.visibleParams = createDefaultVisibleParams();
    for (const p of PARAM_DEFS) {
      if (typeof patch[p.key] === "boolean") {
        state.visibleParams[p.key] = patch[p.key];
      }
    }
    // Luôn giữ ít nhất 1 chỉ số hiển thị
    const anyVisible = PARAM_DEFS.some((p) => state.visibleParams[p.key]);
    if (!anyVisible && PARAM_DEFS[0]) {
      state.visibleParams[PARAM_DEFS[0].key] = true;
    }
  }

  function applyStationsEnabled(state, enabledMap) {
    if (!enabledMap || typeof enabledMap !== "object") return;
    let enabledCount = 0;
    for (const s of state.stations) {
      if (typeof enabledMap[s.id] === "boolean") {
        s.enabled = enabledMap[s.id];
      }
      if (s.enabled) enabledCount++;
    }
    // Luôn giữ ít nhất 1 trạm hoạt động
    if (enabledCount === 0 && state.stations[0]) {
      state.stations[0].enabled = true;
    }
    // Khi thay đổi danh sách trạm, reset về trạm đầu tiên đang bật
    const enabled = getEnabledStations(state);
    const first = enabled[0];
    state.activeStationId = first.id;
    state.metrics = { ...first.metrics };
  }

  /**
   * Lên lịch lặp khớp mốc thời gian thực (ví dụ 10s -> :00, :10, :20...; 60s -> :00 mỗi phút).
   * Dùng setTimeout đệ quy để không bị trôi nhịp khi chạy 24/7.
   */
  function scheduleAlignedInterval(intervalSec, callback) {
    const sec = Math.max(1, Math.round(Number(intervalSec) || 10));
    const ms = sec * 1000;
    let timerId = null;
    let stopped = false;

    const arm = () => {
      if (stopped) return;
      const d = new Date();
      const msInDay =
        ((d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) * 1000) +
        d.getMilliseconds();
      // +25ms để đảm bảo đồng hồ đã bước qua mốc :00/:10/:20 trước khi nhảy dữ liệu
      const delay = (ms - (msInDay % ms)) + 25;
      timerId = setTimeout(() => {
        if (stopped) return;
        callback();
        arm();
      }, delay);
    };

    arm();
    return () => {
      stopped = true;
      if (timerId) clearTimeout(timerId);
    };
  }

  const exported = {
    PANEL_MM,
    MODULE_PRESETS,
    PARAM_DEFS,
    createDefaultMetrics,
    createDefaultStations,
    createDefaultVisibleParams,
    createDefaultState,
    getEnabledStations,
    getActiveStation,
    stepStationRotation,
    updateActiveMetrics,
    updateAllStationsMetrics,
    applyStationsEnabled,
    applyVisibleParams,
    scheduleAlignedInterval,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  } else {
    root.BIWASE_CONSTANTS = exported;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);

/**
 * Lớp cầu nối giao tiếp dùng chung cho:
 *  1. Desktop App (Electron IPC)
 *  2. Bản Web có Node server (HTTP + SSE)
 *  3. Bản Web tĩnh trên GitHub Pages (BroadcastChannel + localStorage + tự xoay trạm tại client)
 */
(function (root) {
  if (root.ledApp) {
    root.ledTransport = {
      isElectron: true,
      ...root.ledApp,
    };
    return;
  }

  const STORAGE_KEY = "biwase_led_leyard_p3076_v1";
  const C = root.BIWASE_CONSTANTS;
  let ledPopup = null;
  let eventSource = null;
  let mode = null; // "server" | "static"
  let staticState = null;
  let staticChannel = null;
  let stopStaticRotation = null;

  const stateListeners = [];
  const metricsListeners = [];
  const controlSyncListeners = [];

  function emitState(data) {
    for (const cb of stateListeners) cb(data);
    for (const cb of controlSyncListeners) cb(data);
  }

  function emitMetrics(data) {
    for (const cb of metricsListeners) cb(data);
  }

  function buildClientState(st) {
    const active = C.getActiveStation(st);
    return {
      ...st,
      stationLabel: active ? active.label : "ỐNG KHÓI 5M",
    };
  }

  function loadStaticState() {
    if (staticState) return staticState;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        staticState = JSON.parse(saved);
      }
    } catch (_) {}
    if (!staticState || !Array.isArray(staticState.stations)) {
      staticState = C.createDefaultState();
    }
    return staticState;
  }

  function saveStaticState() {
    if (!staticState) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(staticState));
    } catch (_) {}
  }

  function restartStaticRotation() {
    if (stopStaticRotation) stopStaticRotation();
    const st = loadStaticState();
    stopStaticRotation = C.scheduleAlignedInterval(st.switchIntervalSec, () => {
      C.stepStationRotation(st);
      saveStaticState();
      const payload = buildClientState(st);
      if (staticChannel) staticChannel.postMessage({ type: "state-update", payload });
      emitState(payload);
    });
  }

  function initStaticMode() {
    if (mode === "static") return;
    mode = "static";
    loadStaticState();

    if (typeof BroadcastChannel !== "undefined") {
      staticChannel = new BroadcastChannel("biwase-led-p3076-sync");
      staticChannel.onmessage = (e) => {
        const msg = e.data;
        if (!msg) return;
        if (msg.type === "state-update") {
          staticState = msg.payload;
          emitState(msg.payload);
        } else if (msg.type === "metrics-update") {
          if (staticState) staticState.metrics = { ...staticState.metrics, ...msg.payload };
          emitMetrics(msg.payload);
        }
      };
    }

    // Chỉ tab điều khiển (không phải trang led.html độc lập) chạy bộ đếm xoay trạm
    if (!location.pathname.endsWith("/led.html")) {
      restartStaticRotation();
    }
  }

  function ensureServerEventStream() {
    if (eventSource) return;
    eventSource = new EventSource("/api/events");
    eventSource.addEventListener("state-update", (e) => {
      emitState(JSON.parse(e.data));
    });
    eventSource.addEventListener("metrics-update", (e) => {
      emitMetrics(JSON.parse(e.data));
    });
  }

  function postJson(url, body) {
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
  }

  async function detectMode() {
    if (mode) return mode;
    // GitHub Pages hoặc mở file tĩnh không có backend Node -> dùng luôn static mode
    if (location.hostname.endsWith("github.io") || location.protocol === "file:") {
      initStaticMode();
      return mode;
    }
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      const ct = res.headers.get("content-type") || "";
      if (res.ok && ct.includes("application/json")) {
        mode = "server";
        ensureServerEventStream();
        return mode;
      }
    } catch (_) {}
    initStaticMode();
    return mode;
  }

  root.ledTransport = {
    isElectron: false,

    async getInitState() {
      const m = await detectMode();
      if (m === "server") {
        const res = await fetch("/api/state", { cache: "no-store" });
        return res.json();
      }
      return buildClientState(loadStaticState());
    },

    async startPresentation() {
      if (!ledPopup || ledPopup.closed) {
        ledPopup = window.open("led.html", "biwase_led_output");
      } else {
        ledPopup.focus();
      }
      const m = await detectMode();
      if (m === "server") {
        postJson("/api/present", {});
        return;
      }
      const st = loadStaticState();
      st.isPresenting = true;
      saveStaticState();
      const payload = buildClientState(st);
      if (staticChannel) staticChannel.postMessage({ type: "state-update", payload });
      emitState(payload);
    },

    async stopPresentation() {
      if (ledPopup && !ledPopup.closed) {
        ledPopup.close();
      }
      ledPopup = null;
      const m = await detectMode();
      if (m === "server") {
        postJson("/api/stop", {});
        return;
      }
      const st = loadStaticState();
      st.isPresenting = false;
      saveStaticState();
      const payload = buildClientState(st);
      if (staticChannel) staticChannel.postMessage({ type: "state-update", payload });
      emitState(payload);
    },

    async updateConfig(config) {
      const m = await detectMode();
      if (m === "server") {
        postJson("/api/config", config);
        return;
      }
      const st = loadStaticState();
      if (typeof config.stageWidth === "number" && config.stageWidth > 0) st.stageWidth = config.stageWidth;
      if (typeof config.stageHeight === "number" && config.stageHeight > 0) st.stageHeight = config.stageHeight;
      if (config.logoDataUrl === null || typeof config.logoDataUrl === "string") {
        st.logoDataUrl = config.logoDataUrl || null;
      }
      if (typeof config.switchIntervalSec === "number" && config.switchIntervalSec >= 1) {
        st.switchIntervalSec = Math.round(config.switchIntervalSec);
        restartStaticRotation();
      }
      if (config.stationsEnabled) {
        C.applyStationsEnabled(st, config.stationsEnabled);
        restartStaticRotation();
      }
      if (config.visibleParams) {
        C.applyVisibleParams(st, config.visibleParams);
      }
      saveStaticState();
      const payload = buildClientState(st);
      if (staticChannel) staticChannel.postMessage({ type: "state-update", payload });
      emitState(payload);
    },

    async updateMetrics(metrics) {
      const m = await detectMode();
      if (m === "server") {
        postJson("/api/metrics", metrics);
        return;
      }
      const st = loadStaticState();
      C.updateActiveMetrics(st, metrics);
      saveStaticState();
      if (staticChannel) staticChannel.postMessage({ type: "metrics-update", payload: st.metrics });
      emitMetrics(st.metrics);
    },

    async updateAllMetrics(metricsByStationId) {
      const m = await detectMode();
      if (m === "server") {
        postJson("/api/metrics-all", metricsByStationId);
        return;
      }
      const st = loadStaticState();
      C.updateAllStationsMetrics(st, metricsByStationId);
      saveStaticState();
      if (staticChannel) staticChannel.postMessage({ type: "metrics-update", payload: st.metrics });
      emitMetrics(st.metrics);
    },

    onControlSync(cb) {
      controlSyncListeners.push(cb);
      detectMode();
    },

    onLedStateUpdate(cb) {
      stateListeners.push(cb);
      this.getInitState().then(cb).catch(() => {});
    },

    onLedMetricsUpdate(cb) {
      metricsListeners.push(cb);
      detectMode();
    },
  };
})(typeof window !== "undefined" ? window : globalThis);

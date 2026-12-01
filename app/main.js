const { app, BrowserWindow, ipcMain, screen, powerSaveBlocker } = require("electron");
const path = require("path");
const {
  createDefaultState,
  getActiveStation,
  stepStationRotation,
  updateActiveMetrics,
  updateAllStationsMetrics,
  applyStationsEnabled,
  applyVisibleParams,
  scheduleAlignedInterval,
} = require("../shared/constants");

const PUBLIC_DIR = path.join(__dirname, "..", "public");

let controlWin = null;
let ledWin = null;
let stopRotationTimer = null;

// Trạng thái hệ thống trình chiếu
const state = createDefaultState();

function restartRotationTimer() {
  if (stopRotationTimer) stopRotationTimer();
  stopRotationTimer = scheduleAlignedInterval(state.switchIntervalSec, () => {
    stepStationRotation(state);
    syncLedWindowState();
  });
}

function getTargetDisplay() {
  const displays = screen.getAllDisplays();
  // Luôn ưu tiên màn hình phụ (LED) nếu có 2 màn hình, ngược lại lấy màn hình chính
  const primary = screen.getPrimaryDisplay();
  const secondary = displays.find((d) => d.id !== primary.id);
  return secondary || primary;
}

function createControlWindow() {
  const primary = screen.getPrimaryDisplay();
  const { width, height } = primary.workAreaSize;

  controlWin = new BrowserWindow({
    width: Math.min(1200, width - 40),
    height: Math.min(780, height - 40),
    minWidth: 920,
    minHeight: 620,
    title: "BIWASE LED Controller — Bảng điều khiển",
    backgroundColor: "#0b1120",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  controlWin.setMenuBarVisibility(false);
  controlWin.loadFile(path.join(PUBLIC_DIR, "control.html"));

  controlWin.on("focus", () => {
    // Khi người dùng bấm mở lại Control Window trên cùng màn hình, hạ alwaysOnTop của LED để không bị che
    if (!ledWin || ledWin.isDestroyed()) return;
    const sameDisplay =
      screen.getDisplayMatching(controlWin.getBounds()).id === getTargetDisplay().id;
    if (sameDisplay) {
      ledWin.setAlwaysOnTop(false);
      if (state.isPresenting) {
        state.isPresenting = false;
        controlWin.webContents.send("control:state-sync", getControlPayload());
      }
    }
  });

  controlWin.on("closed", () => {
    controlWin = null;
    if (ledWin && !ledWin.isDestroyed()) {
      ledWin.close();
    }
    app.quit();
  });
}

/**
 * Thông tin pixel vật lý của màn hình đích.
 * Electron dùng đơn vị DIP (đã nhân Windows Scaling), còn LED cần pixel thật,
 * nên mọi phép tính khóa 1:1 phải đi qua scaleFactor.
 */
function getDisplayPixelInfo() {
  const target = getTargetDisplay();
  const scaleFactor = target.scaleFactor || 1;
  const physW = Math.round(target.bounds.width * scaleFactor);
  const physH = Math.round(target.bounds.height * scaleFactor);
  return {
    target,
    scaleFactor,
    physW,
    physH,
    fitsDisplay: state.stageWidth <= physW && state.stageHeight <= physH,
  };
}

// Ép 1 CSS px trong cửa sổ LED = đúng 1 pixel vật lý (bóng LED), bất kể Windows Scaling
function lockLedPixelRatio() {
  if (!ledWin || ledWin.isDestroyed()) return;
  const { scaleFactor } = getDisplayPixelInfo();
  ledWin.webContents.setZoomFactor(1 / scaleFactor);
  ledWin.webContents.setVisualZoomLevelLimits(1, 1);
}

function createOrUpdateLedWindow() {
  const { target, scaleFactor } = getDisplayPixelInfo();
  const { x, y, width: dispW, height: dispH } = target.bounds;

  // Bounds cửa sổ tính bằng DIP -> quy đổi kích thước stage (pixel thật) sang DIP
  const winWidth = state.fullDisplayCover ? dispW : Math.ceil(state.stageWidth / scaleFactor);
  const winHeight = state.fullDisplayCover ? dispH : Math.ceil(state.stageHeight / scaleFactor);

  if (!ledWin || ledWin.isDestroyed()) {
    ledWin = new BrowserWindow({
      x,
      y,
      width: winWidth,
      height: winHeight,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      closable: true,
      skipTaskbar: true,
      hasShadow: false,
      backgroundColor: "#000000",
      alwaysOnTop: true,
      webPreferences: {
        preload: path.join(__dirname, "preload.js"),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    ledWin.setMenuBarVisibility(false);
    ledWin.loadFile(path.join(PUBLIC_DIR, "led.html"));

    ledWin.webContents.on("did-finish-load", () => {
      lockLedPixelRatio();
      syncLedWindowState();
    });

    ledWin.on("closed", () => {
      ledWin = null;
    });
  } else {
    ledWin.setBounds({ x, y, width: winWidth, height: winHeight });
    lockLedPixelRatio();
    syncLedWindowState();
  }
}

function syncLedWindowState() {
  if (!ledWin || ledWin.isDestroyed()) return;

  // Khóa thao tác chuột lên cửa sổ LED; chỉ ép alwaysOnTop khi đang xuất sang màn hình khác Control Window
  const targetDisplay = getTargetDisplay();
  const sameDisplayAsControl =
    controlWin &&
    !controlWin.isDestroyed() &&
    screen.getDisplayMatching(controlWin.getBounds()).id === targetDisplay.id;

  ledWin.setAlwaysOnTop(!sameDisplayAsControl, "screen-saver");
  ledWin.setIgnoreMouseEvents(true, { forward: false });
  ledWin.setFocusable(false);

  const activeStation = getActiveStation(state);
  ledWin.webContents.send("led:state-update", {
    stageWidth: state.stageWidth,
    stageHeight: state.stageHeight,
    brightness: state.brightness,
    autoBrightness: state.autoBrightness,
    logoDataUrl: state.logoDataUrl,
    stationLabel: activeStation ? activeStation.label : "ỐNG KHÓI 12M",
    switchIntervalSec: state.switchIntervalSec,
    visibleParams: state.visibleParams,
    metrics: state.metrics,
  });

  if (controlWin && !controlWin.isDestroyed()) {
    controlWin.webContents.send("control:state-sync", getControlPayload());
  }
}

function getControlPayload() {
  const hasLed = ledWin && !ledWin.isDestroyed();
  const bounds = hasLed ? ledWin.getBounds() : { width: state.stageWidth, height: state.stageHeight };
  const px = getDisplayPixelInfo();
  const activeStation = getActiveStation(state);
  return {
    ...state,
    stationLabel: activeStation ? activeStation.label : "ỐNG KHÓI 12M",
    ledSourceId: hasLed ? ledWin.getMediaSourceId() : null,
    ledWinBounds: { width: bounds.width, height: bounds.height },
    ledScale: 1 / px.scaleFactor,
  };
}

function presentLedWindow() {
  createOrUpdateLedWindow();
  if (!ledWin || ledWin.isDestroyed()) return;

  const sameDisplay =
    controlWin &&
    !controlWin.isDestroyed() &&
    screen.getDisplayMatching(controlWin.getBounds()).id === getTargetDisplay().id;

  state.isPresenting = true;
  ledWin.show();
  ledWin.setIgnoreMouseEvents(true, { forward: false });
  ledWin.setFocusable(false);

  if (sameDisplay) {
    // Đang test trên 1 màn hình: chỉ đưa lên trước, không khóa đè lên thanh Taskbar để vẫn mở lại Control được
    ledWin.setAlwaysOnTop(false);
    ledWin.moveTop();
    controlWin.minimize();
  } else {
    // Đang dùng 2 màn hình (Extend): khóa cứng cửa sổ LED trên màn hình 2, giữ nguyên Control ở màn hình 1
    ledWin.setAlwaysOnTop(true, "screen-saver");
  }

  if (controlWin && !controlWin.isDestroyed()) {
    controlWin.webContents.send("control:state-sync", getControlPayload());
  }
}

function stopLedWindow() {
  state.isPresenting = false;
  if (ledWin && !ledWin.isDestroyed()) {
    ledWin.hide();
    ledWin.setAlwaysOnTop(false);
  }
  if (controlWin && !controlWin.isDestroyed()) {
    controlWin.webContents.send("control:state-sync", getControlPayload());
  }
}

// IPC Handlers
ipcMain.handle("app:get-init", () => {
  return getControlPayload();
});

ipcMain.on("control:start-presentation", () => {
  presentLedWindow();
});

ipcMain.on("control:stop-presentation", () => {
  stopLedWindow();
});

ipcMain.on("control:update-config", (_event, config) => {
  if (typeof config.stageWidth === "number" && config.stageWidth > 0) {
    state.stageWidth = config.stageWidth;
  }
  if (typeof config.stageHeight === "number" && config.stageHeight > 0) {
    state.stageHeight = config.stageHeight;
  }
  if (typeof config.fullDisplayCover === "boolean") {
    state.fullDisplayCover = config.fullDisplayCover;
  }
  if (typeof config.brightness === "number") {
    state.brightness = Math.min(100, Math.max(10, Math.round(config.brightness)));
  }
  if (typeof config.autoBrightness === "boolean") {
    state.autoBrightness = config.autoBrightness;
  }
  if (config.logoDataUrl === null || typeof config.logoDataUrl === "string") {
    state.logoDataUrl = config.logoDataUrl || null;
  }
  if (typeof config.switchIntervalSec === "number" && config.switchIntervalSec >= 1) {
    state.switchIntervalSec = Math.round(config.switchIntervalSec);
    restartRotationTimer();
  }
  if (config.stationsEnabled) {
    applyStationsEnabled(state, config.stationsEnabled);
    restartRotationTimer();
  }
  if (config.visibleParams) {
    applyVisibleParams(state, config.visibleParams);
  }
  if (typeof config.activeStationId === "number") {
    const found = state.stations.find((s) => s.id === config.activeStationId && s.enabled);
    if (found) {
      state.activeStationId = found.id;
      state.metrics = { ...found.metrics };
    }
  }

  createOrUpdateLedWindow();
});

ipcMain.on("control:update-metrics", (_event, metrics) => {
  updateActiveMetrics(state, metrics);
  if (ledWin && !ledWin.isDestroyed()) {
    ledWin.webContents.send("led:metrics-update", state.metrics);
  }
  if (controlWin && !controlWin.isDestroyed()) {
    controlWin.webContents.send("control:state-sync", getControlPayload());
  }
});

ipcMain.on("control:update-all-metrics", (_event, metricsByStationId) => {
  updateAllStationsMetrics(state, metricsByStationId);
  if (ledWin && !ledWin.isDestroyed()) {
    ledWin.webContents.send("led:metrics-update", state.metrics);
  }
  if (controlWin && !controlWin.isDestroyed()) {
    controlWin.webContents.send("control:state-sync", getControlPayload());
  }
});

app.whenReady().then(() => {
  // Bảng LED chạy 24/7: không cho Windows tắt màn hình / ngủ
  powerSaveBlocker.start("prevent-display-sleep");

  createControlWindow();
  createOrUpdateLedWindow();
  restartRotationTimer();

  screen.on("display-added", () => {
    createOrUpdateLedWindow();
  });

  screen.on("display-removed", () => {
    createOrUpdateLedWindow();
  });

  // Đổi độ phân giải / Windows Scaling khi đang chạy -> khóa lại 1:1
  screen.on("display-metrics-changed", () => {
    createOrUpdateLedWindow();
  });
});

app.on("window-all-closed", () => {
  app.quit();
});

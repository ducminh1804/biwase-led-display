const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ledApp", {
  // Dùng cho Control Window
  getInitState: () => ipcRenderer.invoke("app:get-init"),
  startPresentation: () => ipcRenderer.send("control:start-presentation"),
  stopPresentation: () => ipcRenderer.send("control:stop-presentation"),
  updateConfig: (config) => ipcRenderer.send("control:update-config", config),
  updateMetrics: (metrics) => ipcRenderer.send("control:update-metrics", metrics),
  updateAllMetrics: (metricsByStationId) => ipcRenderer.send("control:update-all-metrics", metricsByStationId),
  onControlSync: (cb) => ipcRenderer.on("control:state-sync", (_e, data) => cb(data)),

  // Dùng cho LED Output Window
  onLedStateUpdate: (cb) => ipcRenderer.on("led:state-update", (_e, data) => cb(data)),
  onLedMetricsUpdate: (cb) => ipcRenderer.on("led:metrics-update", (_e, data) => cb(data)),
});

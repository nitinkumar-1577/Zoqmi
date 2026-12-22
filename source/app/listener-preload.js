const { contextBridge, ipcRenderer: ipc } = require("electron");
contextBridge.exposeInMainWorld("listenBridge", {
  pcm: (buffer) => ipc.send("listen:pcm", buffer),
  failed: (message) => ipc.send("listen:failed", String(message).slice(0, 200)),
  onState: (fn) => ipc.on("listen:state", (_, on) => fn(on === true)),
});

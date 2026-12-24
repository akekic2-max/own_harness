// Das Einzige, was die Oberfläche von der Anwendung nutzen darf: den Agent auf diesem Gerät starten.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("desktop", {
  startAgent: () => ipcRenderer.invoke("start-agent"),
});

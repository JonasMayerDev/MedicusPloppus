import { DEFAULT_CONFIG, DirectLive } from "./direct-live.js";

const element = (id) => document.getElementById(id);
const start = element("start");
const stop = element("stop");
const key = element("key");
const config = element("config");
const events = element("events");
let client;
config.value = JSON.stringify(DEFAULT_CONFIG, null, 2);

start.onclick = () => {
  if (client) return;
  let session;
  try { session = JSON.parse(config.value); }
  catch { element("error").textContent = "Konfiguration ist kein gültiges JSON."; return; }
  element("error").textContent = "";
  element("user").textContent = "";
  element("assistant").textContent = "";
  events.textContent = "";
  start.disabled = true;
  stop.disabled = false;
  key.disabled = true;
  config.disabled = true;
  client = new DirectLive(element("audio"), {
    status: (text) => { element("status").textContent = text; },
    error: (text) => { element("error").textContent = text; },
    log: (text) => {
      const lines = events.textContent.split("\n").slice(-79);
      events.textContent = [...lines, `${new Date().toLocaleTimeString()} ${text}`].join("\n");
      events.scrollTop = events.scrollHeight;
    },
    transcript: (role, delta) => { element(role).textContent += delta; },
    finished: () => {
      client = null;
      start.disabled = false;
      stop.disabled = true;
      key.disabled = false;
      config.disabled = false;
    },
  });
  void client.start(key.value, session);
};
stop.onclick = () => client?.stop();
window.addEventListener("pagehide", () => { client?.stop(); client?.dispose(); key.value = ""; });

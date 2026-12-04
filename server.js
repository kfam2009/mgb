// Panel MGB - servidor local / Render
// Sirve la interfaz, hace de puente con la API de vMix y guarda los zócalos.
// Modos:
//   direct (por defecto): habla directo con vMix en VMIX_HOST:VMIX_PORT
//                         (127.0.0.1 en la PC del cliente, IP ZeroTier para trabajar remoto)
//   bridge:               el panel publicado (Render) encola comandos y
//                         bridge-client.js, corriendo en la PC de vMix, los ejecuta.

const http = require("http");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 3000);
const PANEL_BASE_PATH = normalizeBasePath(process.env.PANEL_BASE_PATH || "");
const VMIX_ACCESS_MODE = process.env.VMIX_ACCESS_MODE || "direct";
const USE_VMIX_BRIDGE = VMIX_ACCESS_MODE === "bridge";
const VMIX_HOST = process.env.VMIX_HOST || "127.0.0.1";
const VMIX_PORT = Number(process.env.VMIX_PORT || 8088);
const VMIX_TIMEOUT_MS = Number(process.env.VMIX_TIMEOUT_MS || 6000);
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const ZOCALO_DATA_PATH = path.join(DATA_DIR, "zocalos.json");
const ZOCALO_BACKUP_PATH = path.join(DATA_DIR, "zocalos.backup.json");
// Lista inicial (va en GitHub). La lista real (data/zocalos.json) NO se sube,
// así actualizar el panel nunca pisa los zócalos cargados.
const ZOCALO_DEFAULT_PATH = path.join(__dirname, "data", "zocalos.default.json");
const os = require("os");
const IS_LOCAL_VMIX =
  !USE_VMIX_BRIDGE &&
  (process.env.MONITOR_SNAPSHOTS === "1" || ["127.0.0.1", "localhost", "::1"].includes(VMIX_HOST.toLowerCase()));
const SNAPSHOT_DIR = path.join(os.tmpdir(), "panel-mgb-monitores");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon"
};

let bridgeCommandId = 0;
let bridgeLastSeenAt = 0;
const bridgeQueue = [];
const bridgePollers = [];
const bridgePending = new Map();

function normalizeBasePath(basePath) {
  const normalized = `/${String(basePath || "").trim().replace(/^\/+|\/+$/g, "")}`;
  return normalized === "/" ? "" : normalized;
}

function send(res, statusCode, body, contentType = "text/plain; charset=utf-8") {
  if (res.headersSent || res.writableEnded) return;
  res.writeHead(statusCode, { "Content-Type": contentType, "Cache-Control": "no-store" });
  res.end(body);
}

function sendJson(res, statusCode, data) {
  send(res, statusCode, JSON.stringify(data), "application/json; charset=utf-8");
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("El contenido es demasiado grande."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("JSON inválido."));
      }
    });
    req.on("error", reject);
  });
}

// ---------- Zócalos (lista guardada en el servidor) ----------

function readZocalos() {
  for (const file of [ZOCALO_DATA_PATH, ZOCALO_DEFAULT_PATH]) {
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      if (Array.isArray(data.items)) return data;
    } catch {}
  }
  return { items: [] };
}

function writeZocalos(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(ZOCALO_DATA_PATH)) {
    fs.copyFileSync(ZOCALO_DATA_PATH, ZOCALO_BACKUP_PATH);
  }
  const tmp = `${ZOCALO_DATA_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, ZOCALO_DATA_PATH);
}

async function serveZocalos(req, res) {
  if (req.method === "GET") {
    sendJson(res, 200, readZocalos());
    return;
  }
  if (req.method !== "PUT") {
    sendJson(res, 405, { error: "Método no permitido" });
    return;
  }
  try {
    const body = await readJsonBody(req);
    if (!Array.isArray(body.items)) {
      sendJson(res, 400, { error: "Lista inválida" });
      return;
    }
    const items = body.items
      .filter((item) => item && typeof item === "object" && item.id)
      .map((item) => ({
        id: String(item.id).slice(0, 80),
        nombre: String(item.nombre || "").slice(0, 200),
        cargo: String(item.cargo || "").slice(0, 200)
      }));
    const data = { version: 1, updatedAt: new Date().toISOString(), items };
    writeZocalos(data);
    sendJson(res, 200, data);
  } catch (error) {
    console.error("Error guardando zócalos:", error.message);
    sendJson(res, 500, { error: "No pude guardar los zócalos" });
  }
}

// ---------- Bridge (panel en Render -> PC de vMix) ----------

function bridgeStatus() {
  return {
    connected: Boolean(bridgeLastSeenAt && Date.now() - bridgeLastSeenAt < 45000),
    lastSeenAt: bridgeLastSeenAt ? new Date(bridgeLastSeenAt).toISOString() : null,
    queued: bridgeQueue.length,
    pending: bridgePending.size
  };
}

function dispatchBridgeCommands() {
  while (bridgeQueue.length && bridgePollers.length) {
    const command = bridgeQueue.shift();
    const poller = bridgePollers.shift();
    clearTimeout(poller.timer);
    sendJson(poller.res, 200, command);
  }
}

function enqueueBridgeCommand(vmixPath) {
  return new Promise((resolve, reject) => {
    const id = String(++bridgeCommandId);
    const timeout = setTimeout(() => {
      bridgePending.delete(id);
      const index = bridgeQueue.findIndex((command) => command.id === id);
      if (index >= 0) bridgeQueue.splice(index, 1);
      reject(new Error("Bridge vMix sin respuesta"));
    }, 12000);
    bridgePending.set(id, { resolve, reject, timeout });
    bridgeQueue.push({ id, path: vmixPath });
    dispatchBridgeCommands();
  });
}

function serveBridgePoll(req, res) {
  bridgeLastSeenAt = Date.now();
  if (bridgeQueue.length) {
    sendJson(res, 200, bridgeQueue.shift());
    return;
  }
  const poller = {
    res,
    timer: setTimeout(() => {
      const index = bridgePollers.indexOf(poller);
      if (index >= 0) bridgePollers.splice(index, 1);
      send(res, 204, "");
    }, 25000)
  };
  bridgePollers.push(poller);
  req.on("close", () => {
    const index = bridgePollers.indexOf(poller);
    if (index >= 0) {
      clearTimeout(poller.timer);
      bridgePollers.splice(index, 1);
    }
  });
}

async function serveBridgeResult(req, res) {
  bridgeLastSeenAt = Date.now();
  try {
    const body = await readJsonBody(req, 8 * 1024 * 1024);
    const pending = bridgePending.get(String(body.id || ""));
    if (!pending) {
      sendJson(res, 404, { error: "Comando no encontrado" });
      return;
    }
    bridgePending.delete(String(body.id));
    clearTimeout(pending.timeout);
    if (body.error) {
      pending.reject(new Error(String(body.error)));
    } else {
      pending.resolve({
        statusCode: Number(body.statusCode || 200),
        contentType: String(body.contentType || "text/xml; charset=utf-8"),
        body: Buffer.from(String(body.bodyBase64 || ""), "base64")
      });
    }
    sendJson(res, 200, { ok: true });
  } catch (error) {
    sendJson(res, 400, { error: error.message });
  }
}

// ---------- Proxy hacia vMix ----------

function requestVmixDirect(vmixPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: VMIX_HOST, port: VMIX_PORT, method: "GET", path: vmixPath, timeout: VMIX_TIMEOUT_MS },
      (vmixRes) => {
        const chunks = [];
        vmixRes.on("data", (chunk) => chunks.push(chunk));
        vmixRes.on("end", () =>
          resolve({
            statusCode: vmixRes.statusCode || 200,
            contentType: vmixRes.headers["content-type"] || "text/xml; charset=utf-8",
            body: Buffer.concat(chunks)
          })
        );
      }
    );
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("vMix no respondió a tiempo"));
    });
    req.on("error", (error) => reject(new Error(`No pude conectar con vMix (${error.code || error.message})`)));
    req.end();
  });
}

function requestVmix(vmixPath) {
  return USE_VMIX_BRIDGE ? enqueueBridgeCommand(vmixPath) : requestVmixDirect(vmixPath);
}

async function proxyVmix(req, res, pathname) {
  // /vmix/api/?Function=...  ->  /api/?Function=...
  const url = new URL(req.url, "http://panel");
  const vmixPath = `/api/${url.search}`;
  if (!/^\/vmix\/api\/?$/.test(pathname)) {
    send(res, 404, "Not found");
    return;
  }
  try {
    const result = await requestVmix(vmixPath);
    send(res, result.statusCode, result.body, result.contentType);
  } catch (error) {
    sendJson(res, 502, {
      error: error.message,
      mode: VMIX_ACCESS_MODE,
      host: USE_VMIX_BRIDGE ? null : `${VMIX_HOST}:${VMIX_PORT}`,
      bridge: USE_VMIX_BRIDGE ? bridgeStatus() : undefined
    });
  }
}

// ---------- Monitores ----------
// Previo y Program por captura (SnapshotInput / Snapshot). vMix guarda el JPG en
// disco, así que solo funciona cuando el panel corre en la misma PC que vMix.
// Remoto: Program por LiveLAN de vMix (si está activado), a través de /livelan/.

const snapshotBusy = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForFile(file, timeoutMs = 2500) {
  const started = Date.now();
  let lastSize = -1;
  while (Date.now() - started < timeoutMs) {
    try {
      const { size } = await fs.promises.stat(file);
      if (size > 0 && size === lastSize) return fs.promises.readFile(file);
      lastSize = size;
    } catch {}
    await sleep(60);
  }
  throw new Error("vMix no generó la captura");
}

async function takeSnapshot(which) {
  if (snapshotBusy.has(which)) return snapshotBusy.get(which);
  const job = (async () => {
    await fs.promises.mkdir(SNAPSHOT_DIR, { recursive: true });
    const file = path.join(SNAPSHOT_DIR, `${which}-${Date.now()}.jpg`);
    if (which === "program") {
      await requestVmixDirect(`/api/?Function=Snapshot&Value=${encodeURIComponent(file)}`);
    } else {
      const xml = (await requestVmixDirect("/api/")).body.toString("utf8");
      const preview = xml.match(/<preview>(\d+)<\/preview>/)?.[1];
      if (!preview) throw new Error("Sin previo");
      await requestVmixDirect(`/api/?Function=SnapshotInput&Input=${preview}&Value=${encodeURIComponent(file)}`);
    }
    try {
      return await waitForFile(file);
    } finally {
      fs.promises.unlink(file).catch(() => {});
    }
  })();
  snapshotBusy.set(which, job);
  try {
    return await job;
  } finally {
    snapshotBusy.delete(which);
  }
}

async function serveSnapshot(res, which) {
  if (!IS_LOCAL_VMIX) {
    send(res, 409, "Las capturas solo funcionan con el panel en la PC de vMix");
    return;
  }
  try {
    send(res, 200, await takeSnapshot(which), "image/jpeg");
  } catch (error) {
    send(res, 502, error.message);
  }
}

function proxyLiveLan(req, res, pathname) {
  if (USE_VMIX_BRIDGE) {
    send(res, 409, "LiveLAN no disponible en modo bridge");
    return;
  }
  const url = new URL(req.url, "http://panel");
  const vmixReq = http.request(
    { host: VMIX_HOST, port: VMIX_PORT, method: "GET", path: `${pathname}${url.search}`, timeout: 10000 },
    (vmixRes) => {
      res.writeHead(vmixRes.statusCode || 502, {
        "Content-Type": vmixRes.headers["content-type"] || "application/octet-stream",
        "Cache-Control": "no-store"
      });
      vmixRes.pipe(res);
    }
  );
  vmixReq.on("timeout", () => vmixReq.destroy());
  vmixReq.on("error", () => send(res, 502, "No pude conectar con LiveLAN de vMix"));
  req.on("close", () => vmixReq.destroy());
  vmixReq.end();
}

// ---------- Monitores por External (video fluido) ----------
// vMix External aparece en Windows como cámara: "vMix Video" (External 1) y
// "vMix Video External 2". ffmpeg las lee y las manda al navegador como MJPEG.

const MONITOR_DEVICES = {
  program: process.env.VMIX_PROGRAM_DEVICE || "vMix Video",
  preview: process.env.VMIX_PREVIEW_DEVICE || "vMix Video External 2"
};
const MONITOR_SIZE = process.env.MONITOR_SIZE || "640:360";
const MONITOR_FPS = Number(process.env.MONITOR_FPS || 25);
const FFMPEG_PATH = resolveFfmpegPath();
const EXTERNAL_ENABLED =
  Boolean(FFMPEG_PATH) &&
  (process.env.MONITOR_EXTERNAL === "1" || (process.platform === "win32" && process.env.MONITOR_EXTERNAL !== "0"));
const monitorStreams = new Map();

function resolveFfmpegPath() {
  const candidates = [
    process.env.FFMPEG_PATH,
    path.join(__dirname, "runtime", "ffmpeg", "ffmpeg.exe"),
    path.join(__dirname, "runtime", "ffmpeg.exe"),
    path.join(__dirname, "tools", "ffmpeg", "ffmpeg.exe"),
    path.join(__dirname, "tools", "ffmpeg.exe")
  ].filter(Boolean);
  return candidates.find((file) => fs.existsSync(file)) || null;
}

function getMonitorStream(name) {
  const existing = monitorStreams.get(name);
  if (existing && !existing.closed) {
    clearTimeout(existing.idleTimer);
    return existing;
  }
  const stream = { clients: new Set(), waiting: new Set(), lastChunk: null, closed: false, idleTimer: null, error: "" };
  stream.process = spawn(
    FFMPEG_PATH,
    [
      "-hide_banner", "-loglevel", "error",
      "-f", "dshow", "-rtbufsize", "64M",
      "-i", `video=${MONITOR_DEVICES[name]}`,
      "-an",
      "-vf", `scale=${MONITOR_SIZE},fps=${MONITOR_FPS}`,
      "-c:v", "mjpeg", "-q:v", "6",
      "-f", "mpjpeg", "pipe:1"
    ],
    { windowsHide: true }
  );
  stream.process.stdout.on("data", (chunk) => {
    stream.lastChunk = chunk;
    for (const res of stream.waiting) startMonitorResponse(stream, res);
    stream.waiting.clear();
    for (const client of stream.clients) {
      if (!client.writableEnded) client.write(chunk);
    }
  });
  stream.process.stderr.on("data", (chunk) => {
    stream.error = String(chunk).trim().slice(-300);
    console.error(`[monitor ${name}] ${stream.error}`);
  });
  const finish = () => {
    if (stream.closed) return;
    stream.closed = true;
    monitorStreams.delete(name);
    for (const client of stream.clients) client.end();
    stream.clients.clear();
    // nunca llegó imagen: avisar con error para que el panel pase a capturas
    for (const res of stream.waiting) send(res, 502, `No pude abrir "${MONITOR_DEVICES[name]}": ${stream.error}`);
    stream.waiting.clear();
  };
  stream.process.on("error", (error) => {
    stream.error = error.message;
    finish();
  });
  stream.process.on("exit", finish);
  monitorStreams.set(name, stream);
  return stream;
}

function startMonitorResponse(stream, res) {
  if (res.writableEnded || res.headersSent) return;
  res.writeHead(200, {
    "Content-Type": "multipart/x-mixed-replace; boundary=ffmpeg",
    "Cache-Control": "no-store",
    Connection: "close"
  });
  stream.clients.add(res);
}

function serveExternalMonitor(req, res, name) {
  if (!EXTERNAL_ENABLED) {
    send(res, 409, "Monitores External no disponibles (falta ffmpeg o no es Windows)");
    return;
  }
  const stream = getMonitorStream(name);
  if (stream.lastChunk) startMonitorResponse(stream, res);
  else stream.waiting.add(res);
  req.on("close", () => {
    stream.waiting.delete(res);
    stream.clients.delete(res);
    if (!stream.clients.size && !stream.waiting.size && !stream.closed) {
      // sin nadie mirando: cortar ffmpeg a los 5 s para no gastar CPU
      stream.idleTimer = setTimeout(() => {
        if (!stream.clients.size && !stream.waiting.size) stream.process.kill();
      }, 5000);
    }
  });
}

process.on("exit", () => {
  for (const stream of monitorStreams.values()) stream.process.kill();
});

// ---------- Estáticos ----------

function serveStatic(res, pathname) {
  const relative = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
  const filePath = path.normalize(path.join(PUBLIC_DIR, relative));
  if (!filePath.startsWith(PUBLIC_DIR + path.sep)) {
    send(res, 403, "Forbidden");
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      send(res, 404, "Not found");
      return;
    }
    send(res, 200, data, MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream");
  });
}

const server = http.createServer((req, res) => {
  let pathname = new URL(req.url, "http://panel").pathname;

  if (PANEL_BASE_PATH) {
    if (pathname === PANEL_BASE_PATH) {
      res.writeHead(301, { Location: `${PANEL_BASE_PATH}/` });
      res.end();
      return;
    }
    if (pathname.startsWith(`${PANEL_BASE_PATH}/`)) {
      pathname = pathname.slice(PANEL_BASE_PATH.length);
    }
  }

  if (pathname === "/status") {
    sendJson(res, 200, {
      panel: "MGB",
      mode: VMIX_ACCESS_MODE,
      vmix: USE_VMIX_BRIDGE ? null : `${VMIX_HOST}:${VMIX_PORT}`,
      bridge: USE_VMIX_BRIDGE ? bridgeStatus() : null,
      snapshots: IS_LOCAL_VMIX,
      external: EXTERNAL_ENABLED ? MONITOR_DEVICES : null,
      livelan: !USE_VMIX_BRIDGE
    });
    return;
  }
  if (pathname === "/monitor/program.mjpg") return void serveExternalMonitor(req, res, "program");
  if (pathname === "/monitor/preview.mjpg") return void serveExternalMonitor(req, res, "preview");
  if (pathname === "/monitor/program.jpg") return void serveSnapshot(res, "program");
  if (pathname === "/monitor/preview.jpg") return void serveSnapshot(res, "preview");
  if (pathname.startsWith("/livelan/")) return void proxyLiveLan(req, res, pathname);
  if (pathname === "/data/zocalos") return void serveZocalos(req, res);
  if (pathname === "/bridge/poll") return void serveBridgePoll(req, res);
  if (pathname === "/bridge/result") return void serveBridgeResult(req, res);
  if (pathname === "/bridge/status") return void sendJson(res, 200, bridgeStatus());
  if (pathname.startsWith("/vmix/")) return void proxyVmix(req, res, pathname);

  serveStatic(res, pathname);
});

server.listen(PORT, () => {
  console.log(`Panel MGB: http://localhost:${PORT}${PANEL_BASE_PATH}/`);
  console.log(
    EXTERNAL_ENABLED
      ? `Monitores: External (${MONITOR_DEVICES.program} / ${MONITOR_DEVICES.preview}) con ${FFMPEG_PATH}`
      : "Monitores: capturas (ffmpeg no encontrado)"
  );
  console.log(
    USE_VMIX_BRIDGE
      ? "vMix: modo bridge (esperando bridge-client.js en la PC de vMix)"
      : `vMix: http://${VMIX_HOST}:${VMIX_PORT}/api/`
  );
});

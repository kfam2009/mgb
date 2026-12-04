// Panel MGB - servidor local / Render
// Sirve la interfaz, hace de puente con la API de vMix y guarda los zócalos.
// Modos:
//   direct (por defecto): habla directo con vMix en VMIX_HOST:VMIX_PORT
//                         (127.0.0.1 en la PC del cliente, IP ZeroTier para trabajar remoto)
//   bridge:               el panel publicado (Render) encola comandos y
//                         bridge-client.js, corriendo en la PC de vMix, los ejecuta.

const http = require("http");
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
  try {
    const data = JSON.parse(fs.readFileSync(ZOCALO_DATA_PATH, "utf8"));
    return Array.isArray(data.items) ? data : { items: [] };
  } catch {
    return { items: [] };
  }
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
      bridge: USE_VMIX_BRIDGE ? bridgeStatus() : null
    });
    return;
  }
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
    USE_VMIX_BRIDGE
      ? "vMix: modo bridge (esperando bridge-client.js en la PC de vMix)"
      : `vMix: http://${VMIX_HOST}:${VMIX_PORT}/api/`
  );
});

/* Panel MGB - interfaz */
(() => {
  const CFG = window.MGB_CONFIG;
  const $ = (id) => document.getElementById(id);

  const state = {
    xml: null,
    inputs: new Map(), // key -> {number,title,type,state,volume,muted,position,duration,el}
    numberToKey: new Map(),
    program: null, // key
    preview: null, // key
    overlays: {}, // overlayNumber -> key
    streaming: false,
    recording: false,
    fadeToBlack: false,
    mode: "directo",
    zocalos: [],
    lastOk: 0
  };

  // ---------- vMix ----------

  function vmixUrl(params) {
    return `vmix/api/?${new URLSearchParams(params).toString()}`;
  }

  async function vmix(fn, params = {}) {
    const response = await fetch(vmixUrl({ Function: fn, ...params }), { cache: "no-store" });
    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        detail = (await response.json()).error || detail;
      } catch {}
      throw new Error(detail);
    }
    return response.text();
  }

  async function run(label, steps) {
    try {
      for (const [fn, params] of steps) {
        await vmix(fn, params);
      }
      log(label);
      refresh();
    } catch (error) {
      log(`Error (${label}): ${error.message}`, true);
    }
  }

  function log(text, isError = false) {
    const el = $("log");
    el.textContent = text;
    el.classList.toggle("is-error", isError);
  }

  // ---------- Estado ----------

  async function refresh() {
    try {
      const response = await fetch("vmix/api/", { cache: "no-store" });
      const text = await response.text();
      if (!response.ok) {
        let detail = `HTTP ${response.status}`;
        try {
          detail = JSON.parse(text).error || detail;
        } catch {}
        throw new Error(detail);
      }
      const doc = new DOMParser().parseFromString(text, "text/xml");
      if (!doc.querySelector("vmix")) throw new Error("Respuesta de vMix inválida");
      parseState(doc);
      state.lastOk = Date.now();
      setStatus(true, `vMix ${doc.querySelector("version")?.textContent || ""}`);
      render();
    } catch (error) {
      setStatus(false, error.message);
    }
  }

  function setStatus(ok, text) {
    const el = $("status");
    el.textContent = ok ? `Conectado · ${text}` : `Sin vMix · ${text}`;
    el.classList.toggle("is-ok", ok);
    el.classList.toggle("is-bad", !ok);
  }

  function parseState(doc) {
    state.xml = doc;
    state.inputs.clear();
    state.numberToKey.clear();
    doc.querySelectorAll("inputs > input").forEach((el) => {
      const key = el.getAttribute("key");
      const info = {
        key,
        el,
        number: el.getAttribute("number"),
        title: el.getAttribute("title") || "",
        type: el.getAttribute("type") || "",
        state: el.getAttribute("state") || "",
        volume: Number(el.getAttribute("volume") ?? 100),
        muted: el.getAttribute("muted") === "True",
        position: Number(el.getAttribute("position") || 0),
        duration: Number(el.getAttribute("duration") || 0)
      };
      state.inputs.set(key, info);
      state.numberToKey.set(info.number, key);
    });
    state.program = state.numberToKey.get(doc.querySelector("vmix > active")?.textContent) || null;
    state.preview = state.numberToKey.get(doc.querySelector("vmix > preview")?.textContent) || null;
    state.overlays = {};
    doc.querySelectorAll("overlays > overlay").forEach((el) => {
      const number = el.getAttribute("number");
      const inputNumber = el.textContent.trim();
      state.overlays[number] = inputNumber ? state.numberToKey.get(inputNumber) || null : null;
    });
    state.streaming = doc.querySelector("vmix > streaming")?.textContent === "True";
    state.recording = doc.querySelector("vmix > recording")?.textContent === "True";
    state.fadeToBlack = doc.querySelector("vmix > fadeToBlack")?.textContent === "True";
    const master = doc.querySelector("audio > master");
    state.masterVolume = master ? Number(master.getAttribute("volume")) : null;
  }

  function inputLabel(key) {
    if (!key) return "—";
    const all = [...CFG.camaras, ...CFG.planos, ...CFG.videos, ...CFG.placas.items, CFG.logoZocalo];
    const found = all.find((item) => item.key === key);
    if (found) return found.label;
    return state.inputs.get(key)?.title || "—";
  }

  // ---------- Botones de fuentes ----------

  function sourceButton(item, extraClass = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `src ${extraClass}`.trim();
    button.dataset.key = item.key;
    button.innerHTML = `<span class="src-label"></span><span class="src-meta"></span>`;
    button.querySelector(".src-label").textContent = item.label;
    return button;
  }

  function goToAir(item, { isVideo = false } = {}) {
    const key = item.key;
    const transition = $("transitionSelect").value;
    const pre = isVideo ? [["Restart", { Input: key }]] : [];
    if (state.mode === "previo") {
      run(`Previo: ${item.label}`, [...pre, ["PreviewInput", { Input: key }]]);
      return;
    }
    const take =
      transition === "Cut" ? ["CutDirect", { Input: key }] : [transition, { Input: key, Duration: 600 }];
    const post = isVideo ? [["Play", { Input: key }]] : [];
    run(`Al aire: ${item.label}`, [...pre, take, ...post]);
  }

  function buildSources() {
    const build = (gridId, items, opts) => {
      const grid = $(gridId);
      grid.innerHTML = "";
      items.forEach((item) => {
        const wrap = document.createElement("div");
        wrap.className = "src-wrap";
        const button = sourceButton(item);
        button.addEventListener("click", () => goToAir(item, opts));
        const pv = document.createElement("button");
        pv.type = "button";
        pv.className = "src-pv";
        pv.textContent = "AL PREVIO";
        pv.dataset.pvKey = item.key;
        pv.addEventListener("click", () => {
          const pre = opts.isVideo ? [["Restart", { Input: item.key }]] : [];
          run(`Previo: ${item.label}`, [...pre, ["PreviewInput", { Input: item.key }]]);
        });
        wrap.append(button, pv);
        grid.appendChild(wrap);
      });
    };
    build("camarasGrid", CFG.camaras, {});
    build("planosGrid", CFG.planos, {});
    build("videosGrid", CFG.videos, { isVideo: true });

    // Logo (overlay toggle)
    const logoGrid = $("logoGrid");
    logoGrid.innerHTML = "";
    const logoButton = sourceButton(CFG.logoZocalo, "is-overlay");
    logoButton.addEventListener("click", () => {
      const on = state.overlays[CFG.logoZocalo.overlay] === CFG.logoZocalo.key;
      const n = CFG.logoZocalo.overlay;
      run(on ? "Logo fuera" : "Logo adentro", [
        on ? [`OverlayInput${n}Out`, {}] : [`OverlayInput${n}In`, { Input: CFG.logoZocalo.key }]
      ]);
    });
    logoGrid.appendChild(logoButton);

    // Placas (una por vez en el overlay)
    const placasGrid = $("placasGrid");
    placasGrid.innerHTML = "";
    const n = CFG.placas.overlay;
    CFG.placas.items.forEach((item) => {
      const button = sourceButton(item, "is-overlay");
      button.addEventListener("click", () => {
        const current = state.overlays[n];
        if (current === item.key) {
          run(`Placa fuera: ${item.label}`, [[`OverlayInput${n}Out`, {}]]);
        } else {
          run(`Placa: ${item.label}`, [[`OverlayInput${n}In`, { Input: item.key }]]);
        }
      });
      placasGrid.appendChild(button);
    });
  }

  function paintSources() {
    document.querySelectorAll(".src-pv").forEach((pv) => pv.classList.toggle("on-preview", state.preview === pv.dataset.pvKey));
    document.querySelectorAll(".src[data-key]").forEach((button) => {
      const key = button.dataset.key;
      const info = state.inputs.get(key);
      const isOverlayButton = button.classList.contains("is-overlay");
      const onOverlay = Object.values(state.overlays).includes(key);
      button.classList.toggle("on-program", !isOverlayButton && state.program === key);
      button.classList.toggle("on-preview", !isOverlayButton && state.preview === key);
      button.classList.toggle("on-overlay", isOverlayButton && onOverlay);
      button.classList.toggle("is-missing", !info);
      const meta = button.querySelector(".src-meta");
      if (!info) {
        meta.textContent = "no está en vMix";
      } else if (/^Offline - /.test(info.title) || info.type === "Placeholder") {
        meta.textContent = `#${info.number} · sin señal`;
      } else if (info.duration > 0) {
        meta.textContent = `#${info.number} · ${formatTime(info.position)} / ${formatTime(info.duration)}`;
      } else {
        meta.textContent = `#${info.number}`;
      }
    });
  }

  function formatTime(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(total / 60);
    const s = String(total % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  // ---------- Cuadros de los planos ----------

  let selectedPlano = CFG.planos[0]?.key || null;
  try {
    const saved = localStorage.getItem("mgb-plano");
    if (CFG.planos.some((p) => p.key === saved)) selectedPlano = saved;
  } catch {}

  function cuadroSources() {
    const seen = new Set();
    return [...CFG.camaras, ...(CFG.cuadros.extras || [])].filter((s) => !seen.has(s.key) && seen.add(s.key));
  }

  function planoLayers(planoKey) {
    const info = state.inputs.get(planoKey);
    if (!info) return null;
    return [...info.el.querySelectorAll(":scope > overlay")]
      .map((el) => ({ index: Number(el.getAttribute("index")), key: el.getAttribute("key") || "" }))
      .filter((layer) => !CFG.cuadros.capasFijas.includes(layer.index))
      .sort((a, b) => a.index - b.index);
  }

  function buildCuadros() {
    const tabs = $("planoTabs");
    tabs.innerHTML = "";
    CFG.planos.forEach((plano) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = plano.label;
      button.dataset.key = plano.key;
      button.addEventListener("click", () => {
        selectedPlano = plano.key;
        try {
          localStorage.setItem("mgb-plano", plano.key);
        } catch {}
        $("cuadrosGrid").dataset.signature = "";
        renderCuadros();
      });
      tabs.appendChild(button);
    });
    $("cuadrosPrevio").addEventListener("click", () => {
      const plano = CFG.planos.find((p) => p.key === selectedPlano);
      if (plano) run(`Previo: ${plano.label}`, [["PreviewInput", { Input: plano.key }]]);
    });
  }

  function renderCuadros() {
    document.querySelectorAll("#planoTabs button").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.key === selectedPlano);
      b.classList.toggle("on-program", b.dataset.key === state.program);
      b.classList.toggle("on-preview", b.dataset.key === state.preview);
    });
    const grid = $("cuadrosGrid");
    if (grid.contains(document.activeElement) && document.activeElement.tagName === "SELECT") return;
    const layers = planoLayers(selectedPlano);
    const signature = JSON.stringify([selectedPlano, layers, state.inputs.size]);
    if (grid.dataset.signature === signature) return;
    grid.dataset.signature = signature;
    grid.innerHTML = "";
    if (!layers) {
      grid.innerHTML = `<p class="empty">Este plano no está en vMix.</p>`;
      return;
    }
    if (!layers.length) {
      grid.innerHTML = `<p class="empty">Este plano no tiene cuadros.</p>`;
      return;
    }
    const sources = cuadroSources();
    const plano = CFG.planos.find((p) => p.key === selectedPlano);
    layers.forEach((layer) => {
      const card = document.createElement("label");
      card.className = "cuadro";
      const name = CFG.cuadros.nombres[layer.index] || `Capa ${layer.index}`;
      card.innerHTML = `<span class="cuadro-name"></span><select></select><small></small>`;
      card.querySelector(".cuadro-name").textContent = name;
      const select = card.querySelector("select");
      const options = [...sources];
      if (layer.key && !options.some((s) => s.key === layer.key)) {
        options.unshift({ label: state.inputs.get(layer.key)?.title || "Otra fuente", key: layer.key });
      }
      options.forEach((source) => {
        const option = document.createElement("option");
        option.value = source.key;
        const info = state.inputs.get(source.key);
        option.textContent = info ? `${source.label} (#${info.number})` : `${source.label} (no está)`;
        option.disabled = !info;
        select.appendChild(option);
      });
      if (!layer.key) {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "(vacío)";
        select.prepend(option);
      }
      select.value = layer.key;
      const current = state.inputs.get(layer.key);
      card.querySelector("small").textContent = current ? current.title : "";
      select.addEventListener("change", () => {
        const source = options.find((s) => s.key === select.value);
        if (!source) return;
        run(`${plano.label} · ${name}: ${source.label}`, [
          ["SetMultiViewOverlay", { Input: selectedPlano, Value: `${layer.index},${source.key}` }]
        ]);
        select.blur();
      });
      grid.appendChild(card);
    });
  }

  // ---------- Zócalos ----------

  function zocaloText(item) {
    return [item.nombre, item.cargo].map((t) => (t || "").trim()).filter(Boolean).join(CFG.zocalo.separador);
  }

  async function loadZocalos() {
    try {
      const response = await fetch("data/zocalos", { cache: "no-store" });
      const data = await response.json();
      state.zocalos = Array.isArray(data.items) ? data.items : [];
    } catch {
      state.zocalos = [];
      log("No pude leer la lista de zócalos", true);
    }
    renderZocalos();
  }

  async function saveZocalos() {
    try {
      const response = await fetch("data/zocalos", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: state.zocalos })
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      log(`No pude guardar los zócalos: ${error.message}`, true);
    }
  }

  function zocaloIn(text) {
    const z = CFG.zocalo;
    const steps = [];
    if (typeof text === "string") {
      steps.push(["SetText", { Input: z.key, SelectedName: z.field, Value: text }]);
    }
    steps.push([`OverlayInput${z.overlay}In`, { Input: z.key }]);
    if ($("zocaloConLogo").checked) {
      steps.push([`OverlayInput${CFG.logoZocalo.overlay}In`, { Input: CFG.logoZocalo.key }]);
    }
    run(`Zócalo: ${text ?? "actual"}`, steps);
  }

  function zocaloOut() {
    const steps = [[`OverlayInput${CFG.zocalo.overlay}Out`, {}]];
    if ($("zocaloConLogo").checked) steps.push([`OverlayInput${CFG.logoZocalo.overlay}Out`, {}]);
    run("Zócalo fuera", steps);
  }

  function currentGtText() {
    const info = state.inputs.get(CFG.zocalo.key);
    if (!info) return null;
    const field = [...info.el.querySelectorAll("text")].find((t) => t.getAttribute("name") === CFG.zocalo.field);
    return field ? field.textContent : "";
  }

  function renderZocalos() {
    const list = $("zocaloList");
    list.innerHTML = "";
    if (!state.zocalos.length) {
      list.innerHTML = `<p class="empty">Todavía no hay zócalos guardados. Cargá nombre y cargo arriba.</p>`;
      return;
    }
    const gt = currentGtText();
    const zocaloOnAir = state.overlays[CFG.zocalo.overlay] === CFG.zocalo.key;
    state.zocalos.forEach((item, index) => {
      const text = zocaloText(item);
      const row = document.createElement("div");
      row.className = "zocalo-row";
      if (gt !== null && text === gt) row.classList.add(zocaloOnAir ? "is-live" : "is-loaded");
      row.innerHTML = `
        <button type="button" class="zocalo-main">
          <strong></strong><span></span>
        </button>
        <div class="zocalo-tools">
          <button type="button" data-act="up" title="Subir">▲</button>
          <button type="button" data-act="down" title="Bajar">▼</button>
          <button type="button" data-act="edit" title="Editar">✎</button>
          <button type="button" data-act="del" title="Borrar">✕</button>
        </div>`;
      row.querySelector("strong").textContent = item.nombre;
      row.querySelector("span").textContent = item.cargo || "";
      row.querySelector(".zocalo-main").addEventListener("click", () => zocaloIn(text));
      row.querySelector(".zocalo-tools").addEventListener("click", (event) => {
        const act = event.target.closest("button")?.dataset.act;
        if (!act) return;
        if (act === "up" && index > 0) {
          [state.zocalos[index - 1], state.zocalos[index]] = [state.zocalos[index], state.zocalos[index - 1]];
        } else if (act === "down" && index < state.zocalos.length - 1) {
          [state.zocalos[index + 1], state.zocalos[index]] = [state.zocalos[index], state.zocalos[index + 1]];
        } else if (act === "edit") {
          startEdit(item);
          return;
        } else if (act === "del") {
          if (row.dataset.confirm !== "1") {
            row.dataset.confirm = "1";
            event.target.textContent = "¿Borrar?";
            setTimeout(() => renderZocalos(), 3000);
            return;
          }
          state.zocalos.splice(index, 1);
        } else {
          return;
        }
        renderZocalos();
        saveZocalos();
      });
      list.appendChild(row);
    });
  }

  function startEdit(item) {
    $("zocaloEditId").value = item.id;
    $("zocaloNombre").value = item.nombre;
    $("zocaloCargo").value = item.cargo || "";
    $("zocaloGuardar").textContent = "Guardar";
    $("zocaloCancelar").hidden = false;
    $("zocaloNombre").focus();
  }

  function resetForm() {
    $("zocaloForm").reset();
    $("zocaloEditId").value = "";
    $("zocaloGuardar").textContent = "Agregar";
    $("zocaloCancelar").hidden = true;
  }

  function bindZocalos() {
    $("zocaloForm").addEventListener("submit", (event) => {
      event.preventDefault();
      const nombre = $("zocaloNombre").value.trim();
      const cargo = $("zocaloCargo").value.trim();
      if (!nombre) return;
      const editId = $("zocaloEditId").value;
      if (editId) {
        const item = state.zocalos.find((z) => z.id === editId);
        if (item) Object.assign(item, { nombre, cargo });
      } else {
        state.zocalos.push({ id: `z-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, nombre, cargo });
      }
      resetForm();
      renderZocalos();
      saveZocalos();
    });
    $("zocaloCancelar").addEventListener("click", resetForm);
    $("zocaloIn").addEventListener("click", () => zocaloIn());
    $("zocaloOut").addEventListener("click", zocaloOut);
  }

  // ---------- Música ----------

  function buildMusic() {
    const list = $("musicList");
    list.innerHTML = "";
    CFG.musica.items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "music-row";
      row.dataset.key = item.key;
      row.innerHTML = `
        <div class="music-name"><strong></strong><span class="music-time">—</span></div>
        <div class="music-bar"><div class="music-bar-fill"></div></div>
        <div class="music-actions">
          <button type="button" data-act="fadein" class="btn-on">Fade in</button>
          <button type="button" data-act="fadeout" class="btn-off">Fade out</button>
          <button type="button" data-act="play">▶ / ❚❚</button>
          <button type="button" data-act="restart">⟲</button>
          <button type="button" data-act="mute">Mute</button>
          <input type="range" min="0" max="100" data-act="vol" aria-label="Volumen">
          <span class="music-vol">—</span>
        </div>`;
      row.querySelector("strong").textContent = item.label;
      const k = item.key;
      const { volumenFade, fadeMs } = CFG.musica;
      row.addEventListener("click", (event) => {
        const act = event.target.closest("button")?.dataset.act;
        if (!act) return;
        const info = state.inputs.get(k);
        if (act === "fadein") {
          const steps = [];
          if (info?.muted) steps.push(["AudioOn", { Input: k }]);
          if (info?.state !== "Running") steps.push(["Play", { Input: k }]);
          steps.push(["SetVolumeFade", { Input: k, Value: `${volumenFade},${fadeMs}` }]);
          run(`Música entra: ${item.label}`, steps);
        } else if (act === "fadeout") {
          run(`Música sale: ${item.label}`, [["SetVolumeFade", { Input: k, Value: `0,${fadeMs}` }]]);
        } else if (act === "play") {
          run(`Música play/pausa: ${item.label}`, [["PlayPause", { Input: k }]]);
        } else if (act === "restart") {
          run(`Música desde el principio: ${item.label}`, [["Restart", { Input: k }]]);
        } else if (act === "mute") {
          run(`Música mute: ${item.label}`, [[info?.muted ? "AudioOn" : "AudioOff", { Input: k }]]);
        }
      });
      const slider = row.querySelector('input[data-act="vol"]');
      slider.addEventListener("input", () => {
        slider.dataset.dragging = "1";
        row.querySelector(".music-vol").textContent = slider.value;
      });
      slider.addEventListener("change", () => {
        delete slider.dataset.dragging;
        run(`Volumen ${item.label}: ${slider.value}`, [["SetVolume", { Input: k, Value: slider.value }]]);
      });
      list.appendChild(row);
    });

    const master = $("masterVolume");
    master.addEventListener("input", () => {
      master.dataset.dragging = "1";
      $("masterVolumeValue").textContent = master.value;
    });
    master.addEventListener("change", () => {
      delete master.dataset.dragging;
      run(`Master: ${master.value}`, [["SetMasterVolume", { Value: master.value }]]);
    });
  }

  function paintMusic() {
    document.querySelectorAll(".music-row").forEach((row) => {
      const info = state.inputs.get(row.dataset.key);
      row.classList.toggle("is-missing", !info);
      if (!info) {
        row.querySelector(".music-time").textContent = "no está en vMix";
        return;
      }
      const playing = info.state === "Running";
      const audible = playing && !info.muted && info.volume > 0;
      row.classList.toggle("is-playing", playing);
      row.classList.toggle("is-audible", audible);
      row.querySelector(".music-time").textContent =
        `${playing ? "▶" : "❚❚"} ${formatTime(info.position)} / ${formatTime(info.duration)}${info.muted ? " · MUTE" : ""}`;
      row.querySelector(".music-bar-fill").style.width = info.duration ? `${(info.position / info.duration) * 100}%` : "0";
      row.querySelector('[data-act="mute"]').classList.toggle("is-active", info.muted);
      const slider = row.querySelector('input[data-act="vol"]');
      if (!slider.dataset.dragging) {
        slider.value = Math.round(info.volume);
        row.querySelector(".music-vol").textContent = Math.round(info.volume);
      }
    });
    const master = $("masterVolume");
    if (!master.dataset.dragging && state.masterVolume != null) {
      master.value = Math.round(state.masterVolume);
      $("masterVolumeValue").textContent = Math.round(state.masterVolume);
    }
  }

  // ---------- Salida ----------

  function confirmTap(button, label, action) {
    if (button.dataset.confirm === "1") {
      delete button.dataset.confirm;
      button.classList.remove("is-confirm");
      action();
      return;
    }
    button.dataset.confirm = "1";
    button.classList.add("is-confirm");
    button.dataset.prevText = button.textContent;
    button.textContent = `¿${label}? Tocá de nuevo`;
    setTimeout(() => {
      if (button.dataset.confirm === "1") {
        delete button.dataset.confirm;
        button.classList.remove("is-confirm");
        paintSalida();
      }
    }, 3000);
  }

  function bindSalida() {
    $("streamButton").addEventListener("click", (event) => {
      const on = state.streaming;
      confirmTap(event.currentTarget, on ? "Cortar streaming" : "Iniciar streaming", () =>
        run(on ? "Streaming detenido" : "Streaming iniciado", [[on ? "StopStreaming" : "StartStreaming", {}]])
      );
    });
    $("recButton").addEventListener("click", (event) => {
      const on = state.recording;
      confirmTap(event.currentTarget, on ? "Cortar grabación" : "Iniciar grabación", () =>
        run(on ? "Grabación detenida" : "Grabación iniciada", [[on ? "StopRecording" : "StartRecording", {}]])
      );
    });
    $("ftbButton").addEventListener("click", () => run("Fundido a negro", [["FadeToBlack", {}]]));
  }

  function paintSalida() {
    const set = (id, on, onText, offText) => {
      const button = $(id);
      if (button.dataset.confirm === "1") return;
      button.classList.toggle("on-program", on);
      button.textContent = on ? onText : offText;
    };
    set("streamButton", state.streaming, "STREAMING AL AIRE · cortar", "INICIAR STREAMING");
    set("recButton", state.recording, "GRABANDO · cortar", "INICIAR GRABACIÓN");
    set("ftbButton", state.fadeToBlack, "EN NEGRO · volver", "FUNDIDO A NEGRO");
    $("flagStream").classList.toggle("is-on", state.streaming);
    $("flagRec").classList.toggle("is-on", state.recording);
    $("flagFtb").classList.toggle("is-on", state.fadeToBlack);

    const doc = state.xml;
    if (doc) {
      const info = [
        ["vMix", `${doc.querySelector("version")?.textContent || ""} ${doc.querySelector("edition")?.textContent || ""}`],
        ["Proyecto", doc.querySelector("preset")?.textContent || "—"],
        ["Inputs", String(state.inputs.size)]
      ];
      $("vmixInfo").innerHTML = info.map(([k, v]) => `<dt>${k}</dt><dd></dd>`).join("");
      $("vmixInfo").querySelectorAll("dd").forEach((dd, i) => (dd.textContent = info[i][1]));
    }
  }

  // ---------- Monitores ----------

  const monitors = { on: true, mode: null, status: null, loops: {}, snap: {} };

  function monitorMsg(which, text) {
    const msg = $(`${which}Msg`);
    msg.textContent = text || "";
    msg.hidden = !text;
  }

  function snapshotLoop(which) {
    const img = $(`${which}Img`);
    let lastUrl = null;
    const tick = async () => {
      if (!monitors.on || !monitors.snap[which]) {
        monitors.loops[which] = null;
        return;
      }
      const started = Date.now();
      try {
        const response = await fetch(`monitor/${which}.jpg?t=${started}`, { cache: "no-store" });
        if (!response.ok) throw new Error(await response.text());
        const url = URL.createObjectURL(await response.blob());
        img.src = url;
        img.hidden = false;
        if (lastUrl) URL.revokeObjectURL(lastUrl);
        lastUrl = url;
        monitorMsg(which, "");
      } catch (error) {
        monitorMsg(which, `Sin imagen: ${error.message}`);
      }
      monitors.loops[which] = setTimeout(tick, Math.max(150, 500 - (Date.now() - started)));
    };
    if (!monitors.loops[which]) tick();
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`No pude cargar ${src}`));
      document.head.appendChild(script);
    });
  }

  async function startLiveLan() {
    const screen = $("programScreen");
    $("programImg").hidden = true;
    monitorMsg("preview", "El previo se ve cuando el panel corre en la misma PC que vMix.");
    try {
      const check = await fetch("livelan/stream.m3u8", { cache: "no-store" });
      if (!check.ok) throw new Error("off");
    } catch {
      monitorMsg("program", "Para ver el Program desde acá, activá LiveLAN en vMix (Settings > Web Controller / Outputs) y recargá.");
      return;
    }
    try {
      if (!window.videojs) {
        const css = document.createElement("link");
        css.rel = "stylesheet";
        css.href = "livelan/video-js.css";
        document.head.appendChild(css);
        await loadScript("livelan/video.min.js");
      }
      monitorMsg("program", "");
      const video = document.createElement("video-js");
      video.className = "video-js monitor-video";
      video.setAttribute("muted", "");
      video.setAttribute("autoplay", "");
      video.setAttribute("playsinline", "");
      screen.appendChild(video);
      const player = window.videojs(video, { liveui: true, controls: false, muted: true, fluid: false });
      player.src({ src: "livelan/stream.m3u8", type: "application/x-mpegURL" });
      player.play()?.catch(() => {});
      monitors.player = player;
      monitorMsg("program", "");
    } catch (error) {
      monitorMsg("program", `LiveLAN: ${error.message}`);
    }
  }

  function startSnapshots(which) {
    monitors.snap[which] = true;
    snapshotLoop(which);
  }

  // Video fluido desde vMix External (MJPEG por ffmpeg); si falla, vuelve a capturas
  function startExternal(which) {
    const img = $(`${which}Img`);
    monitors.snap[which] = false;
    monitorMsg(which, "Conectando External…");
    img.onload = () => monitorMsg(which, "");
    img.onerror = () => {
      img.onerror = null;
      img.removeAttribute("src");
      if (!monitors.on) return;
      if (monitors.status?.snapshots) {
        monitorMsg(which, "");
        startSnapshots(which);
        log(`Monitor ${which === "program" ? "Program" : "Previo"}: External no disponible, uso capturas`, true);
      } else {
        monitorMsg(which, `No llega "${monitors.status.external[which]}". Activá External en vMix y tocá Monitores dos veces.`);
      }
    };
    img.hidden = false;
    img.src = `monitor/${which}.mjpg?t=${Date.now()}`;
    // el primer cuadro marca que llegó
    const firstFrame = setInterval(() => {
      if (img.naturalWidth) {
        monitorMsg(which, "");
        clearInterval(firstFrame);
      }
    }, 300);
    setTimeout(() => clearInterval(firstFrame), 15000);
  }

  function stopMonitors() {
    ["preview", "program"].forEach((which) => {
      monitors.snap[which] = false;
      const img = $(`${which}Img`);
      img.onerror = null;
      img.removeAttribute("src");
    });
  }

  async function startMonitors() {
    if (!monitors.on) return;
    if (!monitors.mode) {
      try {
        const status = await fetch("status", { cache: "no-store" }).then((r) => r.json());
        monitors.status = status;
        monitors.mode = status.external ? "external" : status.snapshots ? "snapshots" : status.livelan ? "livelan" : "none";
      } catch {
        monitors.mode = "none";
      }
    }
    if (monitors.mode === "external") {
      startExternal("preview");
      startExternal("program");
    } else if (monitors.mode === "snapshots") {
      startSnapshots("preview");
      startSnapshots("program");
    } else if (monitors.mode === "livelan") {
      if (!monitors.player) startLiveLan();
    } else {
      monitorMsg("preview", "Monitores no disponibles en este modo.");
      monitorMsg("program", "Monitores no disponibles en este modo.");
    }
  }

  function setMonitors(on) {
    monitors.on = on;
    $("monitors").hidden = !on;
    $("monitorsToggle").classList.toggle("is-active", on);
    if (!on) {
      stopMonitors();
      if (monitors.player) {
        monitors.player.dispose();
        monitors.player = null;
      }
    }
    try {
      localStorage.setItem("mgb-monitores", on ? "1" : "0");
    } catch {}
    if (on) startMonitors();
  }

  function bindMonitors() {
    $("monitorsToggle").addEventListener("click", () => setMonitors(!monitors.on));
    let on = true;
    try {
      on = localStorage.getItem("mgb-monitores") !== "0";
    } catch {}
    setMonitors(on);
  }

  // ---------- General ----------

  function render() {
    $("programName").textContent = inputLabel(state.program);
    $("previewName").textContent = inputLabel(state.preview);
    paintSources();
    renderCuadros();
    paintMusic();
    paintSalida();
    const gt = currentGtText();
    $("zocaloActual").textContent = gt === null ? "GT no encontrado" : gt || "(vacío)";
    const zocaloOnAir = state.overlays[CFG.zocalo.overlay] === CFG.zocalo.key;
    $("zocaloIn").classList.toggle("is-active", zocaloOnAir);
    // refrescar marcas de la lista sin re-armarla mientras se edita
    if (!$("zocaloEditId").value) {
      const signature = `${gt}|${zocaloOnAir}`;
      if ($("zocaloList").dataset.signature !== signature) {
        $("zocaloList").dataset.signature = signature;
        renderZocalos();
      }
    }
  }

  function bindGeneral() {
    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("is-active", t === tab));
        document.querySelectorAll(".panel").forEach((p) => (p.hidden = p.dataset.panel !== tab.dataset.tab));
        try {
          localStorage.setItem("mgb-tab", tab.dataset.tab);
        } catch {}
      });
    });
    document.querySelectorAll("[data-mode]").forEach((button) => {
      button.addEventListener("click", () => setMode(button.dataset.mode));
    });
    $("takeButton").addEventListener("click", () => {
      const transition = $("transitionSelect").value;
      run(`Pasar (${transition})`, [[transition === "Cut" ? "Cut" : transition, transition === "Cut" ? {} : { Duration: 600 }]]);
    });
    $("outAllButton").addEventListener("click", () =>
      run("Gráfica fuera", [
        [`OverlayInput${CFG.zocalo.overlay}Out`, {}],
        [`OverlayInput${CFG.logoZocalo.overlay}Out`, {}],
        [`OverlayInput${CFG.placas.overlay}Out`, {}]
      ])
    );
    try {
      const tab = localStorage.getItem("mgb-tab");
      if (tab) document.querySelector(`.tab[data-tab="${tab}"]`)?.click();
      const mode = localStorage.getItem("mgb-mode");
      if (mode) setMode(mode);
    } catch {}
  }

  function setMode(mode) {
    state.mode = mode === "previo" ? "previo" : "directo";
    document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("is-active", b.dataset.mode === state.mode));
    document.body.classList.toggle("mode-previo", state.mode === "previo");
    try {
      localStorage.setItem("mgb-mode", state.mode);
    } catch {}
  }

  buildSources();
  buildCuadros();
  buildMusic();
  bindZocalos();
  bindSalida();
  bindMonitors();
  setMode("directo");
  bindGeneral();
  loadZocalos();
  refresh();
  setInterval(refresh, CFG.refrescoMs || 1000);
})();

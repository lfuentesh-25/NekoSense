/**
 * NekoSense (Audio Pet): micrófono + archivo + sonidos de prueba.
 * Todo se calibra solo: detecta celular o laptop, ajusta la ganancia,
 * mide el ruido de fondo y carga la IA (YAMNet) automáticamente.
 */
(() => {
  const $ = (id) => document.getElementById(id);
  const audio = new AudioEngine();
  const yamnet = new YamnetAudioClassifier();
  const catState = new CatEmotionEngine();
  const catCanvas = $("catCanvas");
  const catRenderer = new CatRenderer(catCanvas);
  const visualizer = new AudioVisualizer($("energyCanvas"), $("spectrumCanvas"), $("waveCanvas"));
  const frameCanvas = $("frameCanvas");
  const frameCtx = frameCanvas.getContext("2d");

  const btnMic = $("btnMic");
  const btnDemo = $("btnDemo");
  const statusText = $("statusText");
  const levelBar = $("levelBar");
  const filePlayerBox = $("filePlayerBox");
  const btnPlayPause = $("btnPlayPause");
  let peakLedUntil = 0;
  let eventUntil = 0;

  // --- Perfil automático según dispositivo ---
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && window.innerWidth < 900);
  const profile = isMobile
    ? { micBoost: 2.0, sensitivity: 1.4, peak: 0.20, autoGainControl: false }
    // Micrófono de laptop: capta poco -> más ganancia + AGC del navegador
    : { micBoost: 5.0, sensitivity: 2.2, peak: 0.16, autoGainControl: true };
  audio.setMicBoost(profile.micBoost);
  audio.sensitivity = profile.sensitivity;
  audio.peakSensitivity = profile.peak;
  audio.setAutoGainEnabled(true);
  catState.danceSensitivity = 1.15;

  let yamnetTried = false;
  function ensureAI() {
    if (yamnetTried) return;
    yamnetTried = true;
    yamnet.load().catch(() => { /* sin internet: queda el análisis acústico */ });
  }

  function setStatus(t) { statusText.textContent = t; }

  function setMicActive(active) {
    btnMic.classList.toggle("active", active);
    btnMic.textContent = active ? "⏹ Detener micrófono" : "🎙️ Activar micrófono";
  }

  function stopOtherSources() {
    audio.stopDemoSequence?.();
    if (audio.sourceMode === "mic") { audio.stopMic(); setMicActive(false); }
    btnDemo.disabled = false;
    btnDemo.textContent = "▶ Demo del diagrama";
  }

  // --- Micrófono ---
  btnMic.addEventListener("click", async () => {
    if (audio.sourceMode === "mic") {
      audio.stopMic();
      setMicActive(false);
      setStatus("Micrófono apagado");
      return;
    }
    try {
      audio.stopDemoSequence?.();
      btnDemo.disabled = false;
      btnDemo.textContent = "▶ Demo del diagrama";
      await audio.startMic({ autoGainControl: profile.autoGainControl });
      filePlayerBox.classList.add("hidden");
      setMicActive(true);
      ensureAI();
      setStatus("Calibrando ruido de fondo (1.5 s, haz silencio)…");
      audio.startNoiseCalibration(1500, () => {
        setStatus("🎧 Escuchando… habla, aplaude o pon música");
      });
    } catch (err) {
      setMicActive(false);
      setStatus("No se pudo usar el micrófono: " + err.message);
    }
  });

  // --- Archivo de audio ---
  async function handleAudioFile(file) {
    if (!file) return;
    try {
      stopOtherSources();
      await audio.loadAudioFile(file);
      $("fileName").textContent = file.name;
      filePlayerBox.classList.remove("hidden");
      audio.playFile(0);
      btnPlayPause.textContent = "⏸ Pausar";
      ensureAI();
      setStatus("Reproduciendo: " + file.name);
    } catch (err) {
      setStatus("No se pudo leer el audio: " + err.message);
    }
  }
  $("audioFileInput").addEventListener("change", (e) => {
    handleAudioFile(e.target.files[0]);
    e.target.value = "";
  });
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    handleAudioFile(e.dataTransfer?.files?.[0]);
  });
  audio.onFileEnded = () => { btnPlayPause.textContent = "▶ Reproducir"; };
  btnPlayPause.addEventListener("click", () => {
    if (audio.isPlayingFile) {
      audio.pauseFile();
      btnPlayPause.textContent = "▶ Reproducir";
    } else {
      audio.playFile();
      btnPlayPause.textContent = "⏸ Pausar";
    }
  });

  // --- Demo del diagrama: Silencio → Voz → Música → Aplauso ---
  btnDemo.addEventListener("click", () => {
    stopOtherSources();
    filePlayerBox.classList.add("hidden");
    ensureAI();
    btnDemo.disabled = true;
    btnDemo.textContent = "⏳ Demo en curso…";
    audio.playDemoSequence((phase) => {
      if (phase) {
        setStatus("Demo: " + phase);
      } else {
        btnDemo.disabled = false;
        btnDemo.textContent = "▶ Demo del diagrama";
        setStatus("Demo terminada");
      }
    });
  });

  // --- Sonidos de prueba ---
  document.querySelectorAll("[data-sfx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      stopOtherSources();
      filePlayerBox.classList.add("hidden");
      audio.playTestSound(btn.dataset.sfx);
      ensureAI();
      setStatus("Probando: " + btn.textContent.trim());
    });
  });

  // --- Interacción con el gato (mouse y tacto) ---
  function catPoint(e) {
    const r = catCanvas.getBoundingClientRect();
    const p = e.touches ? e.touches[0] : e;
    return { x: (p.clientX - r.left) / r.width, y: (p.clientY - r.top) / r.height };
  }
  const onCat = (p) => p.x > 0.34 && p.x < 0.66 && p.y > 0.26 && p.y < 0.74;
  let lastPet = 0;
  catCanvas.addEventListener("mousemove", (e) => {
    const now = performance.now();
    if (now - lastPet > 120 && onCat(catPoint(e))) { lastPet = now; catState.pet(); }
  });
  catCanvas.addEventListener("touchmove", (e) => {
    const now = performance.now();
    if (now - lastPet > 120 && onCat(catPoint(e))) { lastPet = now; catState.pet(); }
  }, { passive: true });
  catCanvas.addEventListener("click", (e) => { if (onCat(catPoint(e))) catState.poke(); });

  // --- Normaliza la ventana para YAMNet (clave para micrófonos débiles) ---
  function normalizeForAI(samples) {
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / samples.length);
    if (rms < 0.0008) return null; // silencio real
    const gain = Math.min(40, Math.max(1, 0.08 / rms));
    if (gain === 1) return samples;
    const out = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const v = samples[i] * gain;
      out[i] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
    return out;
  }

  // --- Gráfica 2: Framing (ventanas N con salto Hop sobre la señal) ---
  function drawFraming(metrics) {
    const ctx = frameCtx;
    const w = frameCanvas.width, h = frameCanvas.height, mid = h * 0.52;
    ctx.clearRect(0, 0, w, h);

    const wf = metrics.waveform;
    ctx.strokeStyle = "#5aa9ff";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    if (wf && wf.length) {
      const n = Math.min(300, wf.length), step = Math.floor(wf.length / n);
      for (let i = 0; i < n; i++) {
        const s = Math.max(-1, Math.min(1, wf[i * step] * 1));
        const x = (i / (n - 1)) * w, y = mid - s * h * 0.34;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
    } else {
      ctx.moveTo(0, mid); ctx.lineTo(w, mid);
    }
    ctx.stroke();

    // Tres ventanas solapadas: N (ancho) y Hop (desplazamiento)
    const N = metrics.frameSize || 1024;
    const hop = Math.min(metrics.hopSize || 750, N);
    const winW = w * 0.34;
    const hopW = winW * (hop / N);
    const x0 = w * 0.05;
    const colors = [
      ["rgba(80,140,255,.28)", "#5a9bff"],
      ["rgba(255,100,120,.26)", "#ff6478"],
      ["rgba(80,200,120,.26)", "#50c878"]
    ];
    colors.forEach(([fill, stroke], i) => {
      const x = x0 + i * hopW;
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.fillRect(x, 8, winW, h - 30);
      ctx.strokeRect(x, 8, winW, h - 30);
    });
    ctx.fillStyle = "#cfd6ff";
    ctx.font = "13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("N", x0 + winW / 2, h - 8);
    ctx.fillText("Hop", x0 + hopW * 1.5, 22);
    ctx.textAlign = "left";
    ctx.fillText("…", x0 + 2 * hopW + winW + 8, mid);
    // Flecha del Hop
    ctx.strokeStyle = "#ffc857";
    ctx.beginPath();
    ctx.moveTo(x0, 30); ctx.lineTo(x0 + hopW, 30);
    ctx.moveTo(x0 + 6, 26); ctx.lineTo(x0, 30); ctx.lineTo(x0 + 6, 34);
    ctx.moveTo(x0 + hopW - 6, 26); ctx.lineTo(x0 + hopW, 30); ctx.lineTo(x0 + hopW - 6, 34);
    ctx.stroke();
  }

  // --- Mapeo de comportamiento y resultado ---
  function setOn(container, selector, attr, value) {
    container.querySelectorAll(selector).forEach((el) => {
      el.classList.toggle("on", el.getAttribute(attr) === value);
    });
  }
  const behaviorMap = $("behaviorMap");
  const results = $("results");

  function updateMapping(state, metrics, now) {
    const e = state.emotion;
    if (e === "sorpresa" || e === "susto") eventUntil = now + 500;
    const isEvent = now < eventUntil;

    let level = "low";
    if (isEvent) level = "event";
    else if (e === "baile" || e === "alegria" || e === "alerta") level = "high";
    else if (e === "curiosidad") level = "mid";
    setOn(behaviorMap, ".map-row", "data-level", level);

    let res = "silence";
    if (isEvent) res = "clap";
    else if (e === "baile" || e === "alegria") res = "music";
    else if (e === "curiosidad" || e === "alerta") res = "speech";
    setOn(results, ".res", "data-res", res);
  }

  // --- Bucle principal ---
  const pct = (v) => Math.round(Math.max(0, Math.min(1, v)) * 100);
  let prev = performance.now();
  function tick(now) {
    const dt = (now - prev) / 1000;
    prev = now;

    const metrics = audio.analyze(now);

    let yamnetRes = null;
    if (yamnet.enabled && metrics.active) {
      const win = audio.getRecentPCM(1.0);
      if (win && win.samples.length > 0) {
        const norm = normalizeForAI(win.samples);
        if (norm) yamnetRes = yamnet.classify(norm, win.sampleRate, now);
      }
    }

    const state = catState.update(metrics, dt, now, { yamnet: yamnetRes, bank: null });
    catRenderer.updateAndDraw(state, metrics, dt, now);
    visualizer.draw(metrics);
    drawFraming(metrics);
    updateMapping(state, metrics, now);

    $("emotionBadge").setAttribute("data-emotion", state.emotion);
    $("emotionLabel").textContent = state.meta.label;
    $("catActionText").textContent = state.meta.action;
    $("reasonText").textContent = state.reason;
    levelBar.style.width = pct(metrics.energy) + "%";

    $("rawEnergyReadout").textContent = metrics.rawEnergy.toFixed(3);
    $("rawRmsReadout").textContent = metrics.rawRms.toFixed(4);
    $("energyReadout").textContent = pct(metrics.energy) + "%";
    $("peakReadout").textContent = pct(metrics.peakHold) + "%";
    $("peakCountReadout").textContent = String(metrics.peaksPerMinute);
    $("bpmReadout").textContent = metrics.bpm > 0 ? metrics.bpm + " BPM" : "—";
    $("framingReadout").textContent =
      `N = ${metrics.frameSize} muestras · Hop = ${metrics.hopSize} · fs = ${(metrics.sampleRate / 1000).toFixed(1)} kHz`;
    $("sampleRateReadout").textContent = "Tiempo [s]";
    for (const [k, v] of [["bass", metrics.bass], ["mid", metrics.mid], ["high", metrics.high]]) {
      $(k + "Bar").style.width = pct(v) + "%";
      $(k + "Val").textContent = pct(v) + "%";
    }
    $("dominantBand").textContent = metrics.energy < 0.03 ? "Silencio"
      : metrics.bass >= metrics.mid && metrics.bass >= metrics.high ? "Predominan graves"
      : metrics.high >= metrics.mid ? "Predominan agudos" : "Predominan medios";
    if (metrics.isPeak) peakLedUntil = now + 180;
    $("peakLed").classList.toggle("lit", now < peakLedUntil);

    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();

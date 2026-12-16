/**
 * NekoSense (Audio Pet): micrófono + archivo + sonidos de prueba.
 * Todo se calibra solo: detecta celular o laptop, ajusta la ganancia,
 * mide el ruido de fondo y carga la IA (YAMNet) automáticamente.
 */
(() => {
  const $ = (id) => document.getElementById(id);
  const audio = new AudioEngine();
  const yamnet = new YamnetAudioClassifier();
  const trainer = new SoundBankTrainer();
  const catState = new CatEmotionEngine();
  const catCanvas = $("catCanvas");
  const catRenderer = new CatRenderer(catCanvas);
  const visualizer = new AudioVisualizer($("energyCanvas"), $("spectrumCanvas"), $("waveCanvas"));



  const btnMic = $("btnMic");

  const statusText = $("statusText");
  const levelBar = $("levelBar");
  const filePlayerBox = $("filePlayerBox");
  const btnPlayPause = $("btnPlayPause");
  let peakLedUntil = 0;


  // --- Calibración por dispositivo (laptop / celular) ---
  const PROFILES = {
    laptop: {
      label: "Laptop",
      mic: { micBoost: 4.5, sensitivity: 1.9, peak: 0.24, autoGainControl: true },
      // Micrófono débil: música con menos volumen y aplausos reconocibles
      cat: { musicMinEnergy: 0.035, onsetDelta: 0.12, onsetMin: 0.14, quietBefore: 0.13, frightCooldown: 1500 }
    },
    phone: {
      label: "Celular",
      mic: { micBoost: 2.0, sensitivity: 1.45, peak: 0.24, autoGainControl: false },
      // Micrófono sensible: detecta aplausos claros y exige ritmo/IA para bailar
      cat: {
        musicMinEnergy: 0.048,
        onsetDelta: 0.14,
        onsetMin: 0.17,
        quietBefore: 0.16,
        frightCooldown: 2200,
        requireRhythmForMusic: true
      }
    },
    // Audios cargados: ya vienen normalizados, solo importa distinguir ataques desde silencio
    file: {
      cat: { musicMinEnergy: 0.05, onsetDelta: 0.10, onsetMin: 0.12, quietBefore: 0.12, frightCooldown: 1500 }
    }
  };
  const autoDevice = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && window.innerWidth < 900) ? "phone" : "laptop";
  let device = autoDevice;
  try {
    const saved = localStorage.getItem("nekosense_device");
    if (saved === "laptop" || saved === "phone") device = saved;
  } catch (_) {}
  let profile = PROFILES[device].mic;
  let appliedCatKey = "";

  audio.setAutoGainEnabled(true);
  catState.danceSensitivity = 1.1;

  function applyDevice(key, { restartMic = false } = {}) {
    device = key;
    profile = PROFILES[key].mic;
    audio.setMicBoost(profile.micBoost);
    audio.sensitivity = profile.sensitivity;
    audio.peakSensitivity = profile.peak;
    appliedCatKey = "";
    try { localStorage.setItem("nekosense_device", key); } catch (_) {}
    document.querySelectorAll("[data-device]").forEach((b) => {
      b.classList.toggle("active", b.dataset.device === key);
    });
    $("deviceHint").textContent = key === "laptop"
      ? "Laptop: más ganancia, la música se detecta con menos volumen."
      : "Celular: micrófono sensible, el susto exige un golpe más claro.";
    if (restartMic && audio.sourceMode === "mic") {
      audio.stopMic();
      btnMic.click();
    }
  }
  document.querySelectorAll("[data-device]").forEach((b) => {
    b.addEventListener("click", () => applyDevice(b.dataset.device, { restartMic: true }));
  });
  applyDevice(device);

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

  // --- Entrenador automático con carpeta de música ---
  const musicFolderInput = $("musicFolderInput");
  const btnClearTrainer = $("btnClearTrainer");
  const trainerStatus = $("trainerStatus");

  function refreshTrainerStatus(msg = null) {
    if (msg) trainerStatus.textContent = msg;
    else if (trainer.model) {
      const acc = Math.round((trainer.model.accuracy || 0) * 100);
      const songs = trainer.model.musicCount || trainer.model.sampleCount;
      trainerStatus.textContent = `✅ Gato musical entrenado (${songs} muestras · ${acc}% precisión)`;
    } else {
      trainerStatus.textContent = "Opcional: elige tu carpeta de música y el gato se entrena solo";
    }
    btnClearTrainer.classList.toggle("hidden", !trainer.model);
  }
  if (trainer.loadFromStorage()) refreshTrainerStatus();

  musicFolderInput.addEventListener("change", async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const res = await trainer.trainWithMusicFolder(
        files,
        (buf) => audio.decodeAudioArrayBuffer(buf),
        (i, total, name) => {
          trainerStatus.textContent = `Analizando música (${i}/${total}): ${name}`;
        }
      );
      refreshTrainerStatus(
        `✅ Entrenado con ${res.added} canciones (${Math.round(res.accuracy * 100)}% precisión)`
      );
    } catch (err) {
      refreshTrainerStatus("Error al entrenar: " + err.message);
    }
    musicFolderInput.value = "";
  });

  btnClearTrainer.addEventListener("click", () => {
    trainer.clearAll();
    refreshTrainerStatus();
  });

  // --- Normaliza la ventana para YAMNet y Entrenador (clave para micrófonos débiles) ---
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

  // --- Bucle principal ---
  const pct = (v) => Math.round(Math.max(0, Math.min(1, v)) * 100);
  let prev = performance.now();
  function tick(now) {
    const dt = (now - prev) / 1000;
    prev = now;

    const metrics = audio.analyze(now);

    // Perfil de la fuente actual: archivo (normalizado) o dispositivo elegido (micrófono)
    const catKey = audio.sourceMode === "file" ? "file" : device;
    if (catKey !== appliedCatKey) {
      appliedCatKey = catKey;
      catState.setProfile(PROFILES[catKey].cat);
    }

    let yamnetRes = null;
    let bankRes = null;
    if (metrics.active && (yamnet.enabled || trainer.model)) {
      const win = audio.getRecentPCM(1.2);
      if (win && win.samples.length > 0) {
        const norm = normalizeForAI(win.samples);
        if (norm) {
          if (yamnet.enabled) yamnetRes = yamnet.classify(norm, win.sampleRate, now);
          if (trainer.model) bankRes = trainer.predict(norm, win.sampleRate, now);
        }
      }
    }

    const state = catState.update(metrics, dt, now, { yamnet: yamnetRes, bank: bankRes });
    catRenderer.updateAndDraw(state, metrics, dt, now);
    visualizer.draw(metrics);



    $("emotionBadge").setAttribute("data-emotion", state.emotion);
    $("emotionLabel").textContent = state.meta.label;
    $("catActionText").textContent = state.meta.action;

    levelBar.style.width = pct(metrics.energy) + "%";

    $("rawEnergyReadout").textContent = metrics.rawEnergy.toFixed(3);
    $("rawRmsReadout").textContent = metrics.rawRms.toFixed(4);
    $("energyReadout").textContent = pct(metrics.energy) + "%";
    $("peakReadout").textContent = pct(metrics.peakHold) + "%";
    $("peakCountReadout").textContent = String(metrics.peaksPerMinute);
    $("bpmReadout").textContent = metrics.bpm > 0 ? metrics.bpm + " BPM" : "—";
    $("framingReadout").textContent =
      `N = ${metrics.frameSize} muestras · Hop = ${metrics.hopSize} · fs = ${(metrics.sampleRate / 1000).toFixed(1)} kHz`;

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

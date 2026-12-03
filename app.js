/**
 * Controlador principal de NekoSense:
 * Conecta AudioEngine, CatEmotionEngine, CatRenderer y AudioVisualizer.
 */
(() => {
  const audio = new AudioEngine();
  const yamnet = new YamnetAudioClassifier();
  const trainer = new SoundBankTrainer();
  const catState = new CatEmotionEngine();

  const catCanvas = document.getElementById("catCanvas");
  const waveCanvas = document.getElementById("waveCanvas");
  const energyCanvas = document.getElementById("energyCanvas");
  const spectrumCanvas = document.getElementById("spectrumCanvas");

  const catRenderer = new CatRenderer(catCanvas);
  const visualizer = new AudioVisualizer(energyCanvas, spectrumCanvas, waveCanvas);

  // Elementos UI
  const btnMic = document.getElementById("btnMic");
  const audioFileInput = document.getElementById("audioFileInput");
  const filePlayerBox = document.getElementById("filePlayerBox");
  const fileNameEl = document.getElementById("fileName");
  const timeDisplayEl = document.getElementById("timeDisplay");
  const seekBar = document.getElementById("seekBar");
  const btnPlayPause = document.getElementById("btnPlayPause");
  const btnStopAudio = document.getElementById("btnStopAudio");

  const sourceTag = document.getElementById("sourceTag");
  const emotionBadge = document.getElementById("emotionBadge");
  const emotionLabel = document.getElementById("emotionLabel");
  const emotionReason = document.getElementById("emotionReason");
  const catActionText = document.getElementById("catActionText");

  const arousalBar = document.getElementById("arousalBar");
  const startleBar = document.getElementById("startleBar");
  const valenceBar = document.getElementById("valenceBar");
  const sleepBar = document.getElementById("sleepBar");
  const arousalVal = document.getElementById("arousalVal");
  const startleVal = document.getElementById("startleVal");
  const valenceVal = document.getElementById("valenceVal");
  const sleepVal = document.getElementById("sleepVal");

  const peakLed = document.getElementById("peakLed");
  const framingReadout = document.getElementById("framingReadout");
  const rawEnergyReadout = document.getElementById("rawEnergyReadout");
  const rawRmsReadout = document.getElementById("rawRmsReadout");
  const sampleRateReadout = document.getElementById("sampleRateReadout");
  const energyReadout = document.getElementById("energyReadout");
  const peakReadout = document.getElementById("peakReadout");
  const peakCountReadout = document.getElementById("peakCountReadout");
  const dominantBand = document.getElementById("dominantBand");
  const bassVal = document.getElementById("bassVal");
  const midVal = document.getElementById("midVal");
  const highVal = document.getElementById("highVal");
  const musicDetectVal = document.getElementById("musicDetectVal");
  const btnDemoSequence = document.getElementById("btnDemoSequence");

  const gainSlider = document.getElementById("gainSlider");
  const gainVal = document.getElementById("gainVal");
  const lowBoostSlider = document.getElementById("lowBoostSlider");
  const lowBoostVal = document.getElementById("lowBoostVal");
  const chkAutoGain = document.getElementById("chkAutoGain");
  const agcReadout = document.getElementById("agcReadout");
  const micBoostSlider = document.getElementById("micBoostSlider");
  const micBoostVal = document.getElementById("micBoostVal");
  const peakSensSlider = document.getElementById("peakSensSlider");
  const peakSensVal = document.getElementById("peakSensVal");
  const danceSensSlider = document.getElementById("danceSensSlider");
  const danceSensVal = document.getElementById("danceSensVal");
  const btnCalibrateNoise = document.getElementById("btnCalibrateNoise");
  const calibrationStatus = document.getElementById("calibrationStatus");

  // Elementos IA YAMNet + Entrenador por Carpetas
  const aiModeChip = document.getElementById("aiModeChip");
  const btnToggleYamnet = document.getElementById("btnToggleYamnet");
  const yamnetStatus = document.getElementById("yamnetStatus");
  const yamnetPreds = document.getElementById("yamnetPreds");

  const folderBankInput = document.getElementById("folderBankInput");
  const trainerSlots = document.getElementById("trainerSlots");
  const btnLoadBuiltInBank = document.getElementById("btnLoadBuiltInBank");
  const btnTrainBank = document.getElementById("btnTrainBank");
  const btnExportModel = document.getElementById("btnExportModel");
  const importModelInput = document.getElementById("importModelInput");
  const btnClearBank = document.getElementById("btnClearBank");
  const trainerStatus = document.getElementById("trainerStatus");
  const bankTabs = document.getElementById("bankTabs");
  const soundboardGrid = document.getElementById("soundboardGrid");

  let peakLedUntil = 0;
  let isSeeking = false;
  let lastPetMove = 0;

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "00:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function updateMicButton(active) {
    btnMic.classList.toggle("active", active);
    btnMic.innerHTML = active
      ? "<span>⏹️</span> Detener Micrófono"
      : "<span>🎙️</span> Micrófono en vivo";
  }

  function updatePlayButton(playing) {
    btnPlayPause.textContent = playing ? "⏸ Pausar" : "▶ Reproducir";
  }

  // --- Micrófono en vivo ---
  btnMic.addEventListener("click", async () => {
    if (audio.sourceMode === "mic") {
      audio.stopMic();
      updateMicButton(false);
      sourceTag.textContent = "Fuente: Sin audio";
      return;
    }

    try {
      await audio.startMic();
      filePlayerBox.classList.add("hidden");
      updateMicButton(true);
      sourceTag.textContent = "Fuente: Micrófono en vivo";
    } catch (err) {
      alert("No se pudo acceder al micrófono: " + err.message);
      updateMicButton(false);
    }
  });

  // --- Cargar archivo de audio ---
  async function handleAudioFile(file) {
    if (!file) return;
    try {
      updateMicButton(false);
      const duration = await audio.loadAudioFile(file);
      fileNameEl.textContent = file.name;
      seekBar.max = duration || 100;
      seekBar.value = 0;
      timeDisplayEl.textContent = `00:00 / ${formatTime(duration)}`;
      filePlayerBox.classList.remove("hidden");
      sourceTag.textContent = `Fuente: ${file.name}`;

      audio.playFile(0);
      updatePlayButton(true);
    } catch (err) {
      alert("No se pudo decodificar el archivo de audio: " + err.message);
    }
  }

  audioFileInput.addEventListener("change", (e) => {
    const file = e.target.files[0];
    handleAudioFile(file);
    audioFileInput.value = "";
  });

  // Arrastrar y soltar archivos de audio en cualquier parte
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (file && (file.type.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|aac|flac|opus|webm|mp4)$/i.test(file.name))) {
      handleAudioFile(file);
    }
  });

  audio.onFileEnded = () => {
    updatePlayButton(false);
    seekBar.value = 0;
  };

  btnPlayPause.addEventListener("click", () => {
    if (audio.isPlayingFile) {
      audio.pauseFile();
      updatePlayButton(false);
    } else {
      audio.playFile();
      updatePlayButton(true);
    }
  });

  btnStopAudio.addEventListener("click", () => {
    audio.stopFile(false);
    updatePlayButton(false);
    seekBar.value = 0;
    timeDisplayEl.textContent = `00:00 / ${formatTime(audio.getFileDuration())}`;
  });

  seekBar.addEventListener("input", () => {
    isSeeking = true;
    const targetSec = parseFloat(seekBar.value);
    timeDisplayEl.textContent = `${formatTime(targetSec)} / ${formatTime(audio.getFileDuration())}`;
  });

  seekBar.addEventListener("change", () => {
    const targetSec = parseFloat(seekBar.value);
    audio.seekFile(targetSec);
    isSeeking = false;
  });

  // --- Pestañas de filtro para los bancos de sonido integrados ---
  if (bankTabs && soundboardGrid) {
    bankTabs.querySelectorAll(".bank-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        bankTabs.querySelectorAll(".bank-tab").forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        const cat = tab.getAttribute("data-cat");
        soundboardGrid.querySelectorAll("[data-sfx]").forEach((btn) => {
          const btnCat = btn.getAttribute("data-cat");
          btn.classList.toggle("hidden", cat !== "all" && btnCat !== cat);
        });
      });
    });
  }

  // --- Demo Secuencia del Diagrama (Silencio → Voz → Música → Aplauso) ---
  if (btnDemoSequence) {
    btnDemoSequence.addEventListener("click", () => {
      updateMicButton(false);
      btnDemoSequence.disabled = true;
      btnDemoSequence.textContent = "⏳ Demo...";
      audio.playDemoSequence((phaseText) => {
        if (phaseText) {
          sourceTag.textContent = `Demo: ${phaseText}`;
        } else {
          btnDemoSequence.disabled = false;
          btnDemoSequence.textContent = "▶ Demo Diagrama";
          sourceTag.textContent = "Demo completada";
        }
      });
    });
  }

  // --- Botones de sonidos de prueba ---
  document.querySelectorAll("[data-sfx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (audio.sourceMode === "mic") {
        audio.stopMic();
        updateMicButton(false);
      }
      const sfx = btn.getAttribute("data-sfx");
      audio.playTestSound(sfx);
      sourceTag.textContent = `Fuente: Prueba (${btn.textContent.trim()})`;
    });
  });

  // --- Sliders y Perfiles de Calibración ---
  function applyCalibrationValues({ gain, lowBoost, autoGain, micBoost, peak, dance, note }) {
    if (gain !== undefined) {
      audio.sensitivity = gain;
      gainSlider.value = String(gain);
      gainVal.textContent = `${gain.toFixed(1)}x`;
    }
    if (lowBoost !== undefined) {
      audio.setLowAudioBoost(lowBoost);
      lowBoostSlider.value = String(lowBoost);
      lowBoostVal.textContent = `${lowBoost.toFixed(1)}x`;
    }
    if (autoGain !== undefined) {
      audio.setAutoGainEnabled(autoGain);
      chkAutoGain.checked = Boolean(autoGain);
    }
    if (micBoost !== undefined) {
      audio.setMicBoost(micBoost);
      micBoostSlider.value = String(micBoost);
      micBoostVal.textContent = `${micBoost.toFixed(1)}x`;
    }
    if (peak !== undefined) {
      audio.peakSensitivity = peak;
      peakSensSlider.value = String(peak);
      const label = peak <= 0.14 ? "Muy sensible" : peak <= 0.25 ? "Media" : "Alta (anti-susto)";
      peakSensVal.textContent = `${label} (${peak.toFixed(2)})`;
    }
    if (dance !== undefined) {
      catState.danceSensitivity = dance;
      danceSensSlider.value = String(dance);
      danceSensVal.textContent = `${dance.toFixed(2)}x`;
    }
    if (note) {
      calibrationStatus.textContent = note;
    }
  }

  chkAutoGain.addEventListener("change", () => {
    applyCalibrationValues({
      autoGain: chkAutoGain.checked,
      note: chkAutoGain.checked
        ? "Auto-Adecuar Volumen (AGC) activo: se adapta automáticamente a audios bajos y altos."
        : "Auto-Adecuar Volumen desactivado: usa los sliders manuales."
    });
  });

  lowBoostSlider.addEventListener("input", () => {
    const v = parseFloat(lowBoostSlider.value);
    applyCalibrationValues({ lowBoost: v });
  });

  gainSlider.addEventListener("input", () => {
    const v = parseFloat(gainSlider.value);
    applyCalibrationValues({ gain: v });
  });

  micBoostSlider.addEventListener("input", () => {
    const v = parseFloat(micBoostSlider.value);
    applyCalibrationValues({ micBoost: v });
  });

  peakSensSlider.addEventListener("input", () => {
    const v = parseFloat(peakSensSlider.value);
    applyCalibrationValues({ peak: v });
  });

  danceSensSlider.addEventListener("input", () => {
    const v = parseFloat(danceSensSlider.value);
    applyCalibrationValues({ dance: v });
  });

  document.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = btn.getAttribute("data-preset");
      if (p === "mic") {
        applyCalibrationValues({
          gain: 2.4,
          micBoost: 4.0,
          peak: 0.22,
          dance: 1.15,
          note: "Perfil Micrófono activo: mayor ganancia para voz y música ambiente."
        });
      } else if (p === "music") {
        applyCalibrationValues({
          gain: 1.2,
          peak: 0.34,
          dance: 1.25,
          note: "Perfil Música activo: umbral alto anti-susto y baile más fluido."
        });
      } else if (p === "startle") {
        applyCalibrationValues({
          gain: 2.0,
          micBoost: 3.4,
          peak: 0.12,
          dance: 0.90,
          note: "Perfil Sustos activo: reacciona rápido a palmadas y golpes."
        });
      }
    });
  });

  btnCalibrateNoise.addEventListener("click", () => {
    if (audio.sourceMode !== "mic") {
      calibrationStatus.textContent = "Activa primero el Micrófono en vivo para calibrar el ruido de fondo.";
      return;
    }
    btnCalibrateNoise.disabled = true;
    calibrationStatus.textContent = "Mantén silencio 1.8 segundos... midiendo ruido ambiente.";
    audio.startNoiseCalibration(1800, (floor) => {
      btnCalibrateNoise.disabled = false;
      calibrationStatus.textContent = `Silencio calibrado (piso filtrado: ${(floor * 100).toFixed(1)}%). Ya puedes hablar o poner música.`;
    });
  });

  // --- Interacción directa con el gato (acariciar / tocar) ---
  catCanvas.addEventListener("mousemove", (e) => {
    const now = performance.now();
    if (now - lastPetMove < 120) return;
    const rect = catCanvas.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;
    // Zona aproximada de la cabeza y cuerpo del gato
    if (rx > 0.34 && rx < 0.66 && ry > 0.26 && ry < 0.72) {
      lastPetMove = now;
      catState.pet();
    }
  });

  catCanvas.addEventListener("click", (e) => {
    const rect = catCanvas.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width;
    const ry = (e.clientY - rect.top) / rect.height;
    if (rx > 0.34 && rx < 0.66 && ry > 0.26 && ry < 0.75) {
      catState.poke();
    }
  });

  // --- Controles de IA YAMNet (AudioSet) ---
  function updateAiModeChip() {
    const parts = ["Acústico"];
    if (yamnet.enabled) parts.push("YAMNet");
    if (trainer.model) parts.push("Banco Propio");
    aiModeChip.textContent = "Modo: " + parts.join(" + ");
  }

  function renderYamnetPredictions(res) {
    yamnetPreds.textContent = "";
    if (!yamnet.enabled || !res || !res.categories || res.categories.length === 0) return;

    res.categories.slice(0, 3).forEach((cat) => {
      const row = document.createElement("div");
      row.className = "pred-row";

      const nameEl = document.createElement("span");
      nameEl.className = "pred-name";
      nameEl.textContent = cat.emotion ? `${cat.name} → ${cat.emotion}` : cat.name;

      const scoreEl = document.createElement("span");
      scoreEl.className = "pred-score";
      scoreEl.textContent = `${Math.round(cat.score * 100)}%`;

      const track = document.createElement("div");
      track.className = "pred-bar-track";
      const fill = document.createElement("div");
      fill.className = "pred-bar-fill";
      fill.style.width = `${Math.round(cat.score * 100)}%`;
      track.appendChild(fill);

      row.appendChild(nameEl);
      row.appendChild(scoreEl);
      row.appendChild(track);
      yamnetPreds.appendChild(row);
    });
  }

  btnToggleYamnet.addEventListener("click", async () => {
    if (yamnet.enabled) {
      yamnet.disable();
      btnToggleYamnet.textContent = "Activar YAMNet";
      btnToggleYamnet.classList.remove("active");
      yamnetStatus.textContent = "Inactivo";
      yamnetPreds.textContent = "";
      updateAiModeChip();
      return;
    }

    btnToggleYamnet.disabled = true;
    btnToggleYamnet.textContent = "Cargando...";
    yamnetStatus.textContent = "Descargando YAMNet + WASM desde CDN...";
    try {
      await yamnet.load();
      btnToggleYamnet.textContent = "Desactivar YAMNet";
      btnToggleYamnet.classList.add("active");
      yamnetStatus.textContent = "Activo — clasificando 521 sonidos de AudioSet";
    } catch (err) {
      yamnetStatus.textContent =
        "No se pudo cargar YAMNet (verifica internet o usa servidor local): " + err.message;
      btnToggleYamnet.textContent = "Activar YAMNet";
    } finally {
      btnToggleYamnet.disabled = false;
      updateAiModeChip();
    }
  });

  // --- Controles de Entrenador por Carpetas ---
  function refreshTrainerUI(customMessage = null) {
    const counts = trainer.getCounts();
    trainerSlots.querySelectorAll(".slot-pill").forEach((pill) => {
      const emo = pill.getAttribute("data-emotion");
      const count = counts[emo] || 0;
      const span = pill.querySelector(".slot-count");
      if (span) span.textContent = String(count);
      pill.classList.toggle("has-data", count > 0);
    });

    const canTrain = trainer.getActiveClassCount() >= 2;
    btnTrainBank.disabled = !canTrain;
    btnExportModel.disabled = !trainer.model;

    if (customMessage) {
      trainerStatus.textContent = customMessage;
    } else if (trainer.model) {
      const acc = Math.round((trainer.model.accuracy || 0) * 100);
      trainerStatus.textContent = `Modelo activo (${trainer.model.sampleCount} audios · Precisión LOO: ${acc}%)`;
    }
    updateAiModeChip();
  }

  // Cargar modelo guardado en localStorage si existe
  if (trainer.loadFromStorage()) {
    const m = trainer.model;
    if (m.classCounts) {
      trainerSlots.querySelectorAll(".slot-pill").forEach((pill) => {
        const emo = pill.getAttribute("data-emotion");
        const c = m.classCounts[emo] || 0;
        const span = pill.querySelector(".slot-count");
        if (span) span.textContent = String(c);
        pill.classList.toggle("has-data", c > 0);
      });
    }
    refreshTrainerUI(
      `Modelo recuperado (${m.sampleCount} audios · Precisión: ${Math.round((m.accuracy || 0) * 100)}%)`
    );
  }

  folderBankInput.addEventListener("change", async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    trainerStatus.textContent = `Analizando ${files.length} archivos de carpeta...`;
    const res = await trainer.addFolderFiles(files, (buf) => audio.decodeAudioArrayBuffer(buf));
    folderBankInput.value = "";
    refreshTrainerUI(
      `Carpeta procesada: ${res.added} audios añadidos` +
        (res.unmatched ? `, ${res.unmatched} sin emoción reconocida en nombre/carpeta` : "")
    );
  });

  trainerSlots.querySelectorAll(".slot-pill input[type='file']").forEach((input) => {
    input.addEventListener("change", async (e) => {
      const pill = input.closest(".slot-pill");
      const emo = pill.getAttribute("data-emotion");
      const files = e.target.files;
      if (!files || files.length === 0) return;
      trainerStatus.textContent = `Extrayendo características para "${emo}"...`;
      const res = await trainer.addFilesToEmotion(emo, files, (buf) => audio.decodeAudioArrayBuffer(buf));
      input.value = "";
      refreshTrainerUI(`Añadidos ${res.added} audios a "${emo}". Pulsa "Entrenar Modelo" cuando estés listo.`);
    });
  });

  btnLoadBuiltInBank.addEventListener("click", () => {
    try {
      const model = trainer.loadBuiltInBank();
      const acc = Math.round(model.accuracy * 100);
      refreshTrainerUI(`¡Banco base entrenado! ${model.sampleCount} muestras (7 emociones) · Precisión: ${acc}%`);
    } catch (err) {
      trainerStatus.textContent = "Error al generar banco base: " + err.message;
    }
  });

  btnTrainBank.addEventListener("click", () => {
    try {
      const model = trainer.train();
      const acc = Math.round(model.accuracy * 100);
      refreshTrainerUI(`¡Entrenado! ${model.sampleCount} audios · Precisión validación: ${acc}%`);
    } catch (err) {
      trainerStatus.textContent = err.message;
    }
  });

  btnExportModel.addEventListener("click", () => {
    const json = trainer.exportJSON();
    if (!json) return;
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "nekosense-modelo-gato.json";
    a.click();
    URL.revokeObjectURL(url);
  });

  importModelInput.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const m = trainer.importJSON(text);
      refreshTrainerUI(
        `Modelo importado (${m.sampleCount} audios · Precisión: ${Math.round((m.accuracy || 0) * 100)}%)`
      );
    } catch (err) {
      trainerStatus.textContent = "Error al importar modelo: " + err.message;
    }
    importModelInput.value = "";
  });

  btnClearBank.addEventListener("click", () => {
    trainer.clearAll();
    refreshTrainerUI("Banco limpiado. Carga nuevos audios por emoción o carpeta.");
  });

  // --- Bucle principal 60 FPS ---
  let prevTime = performance.now();

  function tick(now) {
    const dtSec = (now - prevTime) / 1000;
    prevTime = now;

    // 1. Analizar audio
    const metrics = audio.analyze(now);

    // 2. Clasificación IA (YAMNet + Banco Entrenado) cuando hay señal
    let yamnetRes = null;
    let bankRes = null;
    if (metrics.active && (yamnet.enabled || trainer.model)) {
      const pcmWin = audio.getRecentPCM(1.0);
      if (pcmWin && pcmWin.samples.length > 0) {
        if (yamnet.enabled) {
          yamnetRes = yamnet.classify(pcmWin.samples, pcmWin.sampleRate, now);
          renderYamnetPredictions(yamnetRes);
        }
        if (trainer.model) {
          bankRes = trainer.predict(pcmWin.samples, pcmWin.sampleRate, now);
        }
      }
    }

    // 3. Actualizar estado emocional del gato
    const state = catState.update(metrics, dtSec, now, {
      yamnet: yamnetRes,
      bank: bankRes
    });

    // 3. Dibujar gato y visualizadores
    catRenderer.updateAndDraw(state, metrics, dtSec, now);
    visualizer.draw(metrics);

    // 4. Actualizar barra de progreso del archivo si está activo
    if (audio.audioBuffer && !isSeeking) {
      const pos = audio.getFilePosition();
      const dur = audio.getFileDuration();
      seekBar.value = pos;
      timeDisplayEl.textContent = `${formatTime(pos)} / ${formatTime(dur)}`;
    }

    // 5. Actualizar UI de emoción y telemetría
    emotionBadge.setAttribute("data-emotion", state.emotion);
    emotionLabel.textContent = state.meta.label;
    emotionReason.textContent = state.reason;
    catActionText.textContent = state.meta.action;

    const toPct = (v) => `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%`;

    arousalBar.style.width = toPct(state.arousal);
    startleBar.style.width = toPct(state.startle);
    valenceBar.style.width = toPct(state.valence);
    sleepBar.style.width = toPct(state.sleepiness);

    arousalVal.textContent = toPct(state.arousal);
    startleVal.textContent = toPct(state.startle);
    valenceVal.textContent = toPct(state.valence);
    sleepVal.textContent = toPct(state.sleepiness);

    framingReadout.textContent = `${metrics.frameSize} / ${metrics.hopSize}`;
    rawEnergyReadout.textContent = metrics.rawEnergy.toFixed(3);
    rawRmsReadout.textContent = metrics.rawRms.toFixed(4);
    sampleRateReadout.textContent = `${(metrics.sampleRate / 1000).toFixed(1)} kHz`;
    if (agcReadout) {
      const g = metrics.appliedGain || 1.0;
      agcReadout.textContent = `${audio.autoGainEnabled ? "Auto" : "Manual"}: ${g.toFixed(1)}x`;
    }

    energyReadout.textContent = toPct(metrics.energy);
    peakReadout.textContent = toPct(metrics.peakHold);
    peakCountReadout.textContent = String(metrics.peaksPerMinute);

    bassVal.textContent = toPct(metrics.bass);
    midVal.textContent = toPct(metrics.mid);
    highVal.textContent = toPct(metrics.high);

    const dancePct = Math.round(Math.max(0, Math.min(1, state.danceEvidence || 0)) * 100);
    const confirmPct = state.musicConfirmPct || 0;
    if (state.emotion !== "baile" && confirmPct >= 20 && confirmPct < 100) {
      musicDetectVal.textContent = `Zona 1s: ${confirmPct}%`;
    } else {
      musicDetectVal.textContent =
        metrics.bpm > 0 && dancePct >= 25 ? `${dancePct}% · ${metrics.bpm} BPM` : `${dancePct}%`;
    }

    if (metrics.energy < 0.03) {
      dominantBand.textContent = "Silencio";
    } else if (metrics.bass >= metrics.mid && metrics.bass >= metrics.high) {
      dominantBand.textContent = "Predomina: Graves";
    } else if (metrics.high >= metrics.mid && metrics.high >= metrics.bass) {
      dominantBand.textContent = "Predomina: Agudos";
    } else {
      dominantBand.textContent = "Predomina: Medios";
    }

    if (metrics.isPeak) {
      peakLedUntil = now + 180;
    }
    peakLed.classList.toggle("lit", now < peakLedUntil);

    requestAnimationFrame(tick);
  }

  requestAnimationFrame(tick);
})();

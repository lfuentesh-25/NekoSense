/**
 * Máquina de estados emocionales felinos:
 * Analiza una ventana deslizante de secuencia (~1.2 segundos) para estabilizar
 * las reacciones en celular y laptop, evitando saltos erráticos.
 * - Silencio prolongado -> Flojera (duerme)
 * - Voz / sonido moderado -> Curiosidad (atento)
 * - Música (carpeta entrenada + YAMNet + secuencia rítmica/tonal >= 1s) -> Baile
 * - Energía alta melódica / caricias -> Alegría
 * - Aplauso / pico súbito (fuera de música) -> ¡Susto! directo
 * - Graves intensos sostenidos sin música -> Alerta / Fastidio
 */
const EMOTION_META = {
  baile: {
    label: "¡Bailando!",
    action: "Moviéndose al compás de la música y moviendo las patitas"
  },
  susto: {
    label: "¡Susto!",
    action: "Lomo arqueado, cola erizada y salto de sobresalto"
  },
  sorpresa: {
    label: "Sorpresa",
    action: "Orejas bien erguidas y pupilas dilatadas al máximo"
  },
  alegria: {
    label: "Alegría",
    action: "Cola feliz arriba, ojitos contentos y ronroneo al ritmo"
  },
  curiosidad: {
    label: "Curiosidad",
    action: "Ladeando la cabeza y orientando las orejas hacia el sonido"
  },
  alerta: {
    label: "Alerta / Fastidio",
    action: "Orejas hacia atrás y cola agitándose con tensión"
  },
  flojera: {
    label: "Flojera",
    action: "Ojos entrecerrados, respiración lenta y siesta cómoda"
  },
  calma: {
    label: "Calma",
    action: "Descansando atento al entorno"
  }
};

class CatEmotionEngine {
  constructor() {
    this.emotion = "calma";
    this.reason = "Esperando sonidos...";

    this.arousal = 0.15;
    this.startle = 0.0;
    this.valence = 0.55;
    this.sleepiness = 0.0;

    this.holdUntil = 0;
    this.stateStableUntil = 0;
    this.lastSoundTime = performance.now();
    this.recentBeatPulse = 0;
    this.petBoostUntil = 0;

    this.danceEvidence = 0;
    this.dancePhase = 0;
    this.danceSensitivity = 1.0;
    this.musicConfirmMs = 0;
    this.musicHoldUntil = 0;
    this.level = 0;
    this.slowLevel = 0;
    this.annoyance = 0;
    this.lastFright = -1e9;

    // Ventana deslizante de secuencia de 1.2 segundos
    this.seqWindow = [];
    this.energyHist = [];

    // Calibración por dispositivo (se cambia con setProfile)
    this.config = {
      musicMinEnergy: 0.04,   // energía mínima para considerar música
      onsetDelta: 0.12,       // subida rápida mínima de energía para un aplauso
      onsetMin: 0.14,         // energía mínima del aplauso
      quietBefore: 0.13,      // fondo previo debe estar tranquilo
      frightCooldown: 1500,   // ms entre sustos
      requireRhythmForMusic: false // en celular exige ritmo/IA para no confundir ruido con música
    };
  }

  setProfile(cfg) {
    this.config = Object.assign({}, this.config, cfg);
  }

  pet() {
    const now = performance.now();
    this.valence = Math.min(1, this.valence + 0.08);
    this.sleepiness = 0;
    this.petBoostUntil = now + 1500;
    this.lastSoundTime = now;
  }

  poke() {
    const now = performance.now();
    this.startle = Math.max(this.startle, 0.5);
    this.sleepiness = 0;
    this.emotion = "sorpresa";
    this.reason = "Toque inesperado en el gato";
    this.holdUntil = now + 950;
    this.lastSoundTime = now;
  }

  update(metrics, dtSec, nowMs, aiContext = null) {
    const {
      energy = 0, instantEnergy = 0, isPeak = false, peakIntensity = 0, delta = 0,
      fileIsMusic = false, suppressStartle = false,
      bass = 0, mid = 0, high = 0,
      tonality = 0, rhythmScore = 0, isBeat = false, bpm = 0, musicConfidence = 0
    } = metrics;
    const dt = Math.min(0.1, Math.max(0.001, dtSec));
    const yam = aiContext?.yamnet || null;
    const bank = aiContext?.bank || null;

    // Pulso visual de ritmo
    this.recentBeatPulse = Math.max(0, this.recentBeatPulse - dt * 3.8);
    if (isPeak || isBeat) {
      this.recentBeatPulse = Math.min(1, Math.max(this.recentBeatPulse, isBeat ? 0.85 : 0.4 + peakIntensity * 0.6));
    }

    // 1. Actualizar ventana deslizante de secuencia (1.2 segundos)
    this.seqWindow.push({
      t: nowMs,
      energy,
      instantEnergy,
      bass,
      mid,
      high,
      tonality,
      rhythmScore,
      musicConfidence
    });
    while (this.seqWindow.length > 1 && nowMs - this.seqWindow[0].t > 1200) {
      this.seqWindow.shift();
    }

    const n = this.seqWindow.length;
    let sumE = 0, maxE = 0, activeCount = 0, sumTon = 0, sumRhy = 0, sumMc = 0;
    let sumBass = 0, sumMid = 0, sumHigh = 0;
    for (let i = 0; i < n; i++) {
      const f = this.seqWindow[i];
      sumE += f.energy;
      if (f.instantEnergy > maxE) maxE = f.instantEnergy;
      if (f.energy > this.config.musicMinEnergy * 0.8) activeCount++;
      sumTon += f.tonality;
      sumRhy += f.rhythmScore;
      sumMc += f.musicConfidence;
      sumBass += f.bass;
      sumMid += f.mid;
      sumHigh += f.high;
    }
    const seqAvgEnergy = sumE / n;
    const seqActiveRatio = activeCount / n;
    const seqAvgTonality = sumTon / n;
    const seqAvgRhythm = sumRhy / n;
    const seqAvgMusicConf = sumMc / n;
    const seqAvgBass = sumBass / n;
    const seqAvgHigh = sumHigh / n;
    const seqSpanMs = n > 1 ? this.seqWindow[n - 1].t - this.seqWindow[0].t : 0;

    const backgroundBefore = this.slowLevel;
    this.level += (seqAvgEnergy - this.level) * Math.min(1, dt * 5);
    this.slowLevel += (energy - this.slowLevel) * Math.min(1, dt * 1.1);

    const isQuiet = seqAvgEnergy < Math.min(0.05, this.config.musicMinEnergy * 1.1) && seqActiveRatio < 0.25;

    // Historial de energía de ~1.4 s para detectar ataques (aplausos) desde un fondo tranquilo
    this.energyHist.push({ t: nowMs, e: instantEnergy });
    while (this.energyHist.length > 1 && nowMs - this.energyHist[0].t > 1400) this.energyHist.shift();
    let recentMin = instantEnergy;
    let priorMax = 0;
    for (const h of this.energyHist) {
      const age = nowMs - h.t;
      if (age <= 160) recentMin = Math.min(recentMin, h.e);
      else if (age >= 250) priorMax = Math.max(priorMax, h.e);
    }
    const histSpan = this.energyHist.length > 1 ? nowMs - this.energyHist[0].t : 0;
    const quietBeforeOk = histSpan >= 600 && priorMax < this.config.quietBefore;
    const isOnset =
      quietBeforeOk &&
      instantEnergy >= this.config.onsetMin &&
      instantEnergy - recentMin >= this.config.onsetDelta &&
      tonality < 0.40;
    if (!isQuiet && energy > 0.05) this.lastSoundTime = nowMs;

    // 2. Evidencia musical sobre la secuencia de 1.2s (Carpeta Entrenada + YAMNet + Acústica)
    const yamMusic = yam?.musicScore || 0;
    const yamSpeech = yam?.categories?.find((c) => c.name.toLowerCase().includes("speech"))?.score || 0;
    const speechByAI = yamSpeech > Math.max(0.28, yamMusic * 1.5);
    // El banco entrenado solo cuenta si el sonido es continuo (la voz con pausas no es música)
    const musicTrained = bank && bank.emotion === "baile" && bank.confidence >= 0.72 && seqActiveRatio >= 0.75;

    let ev = Math.max(musicConfidence, seqAvgMusicConf) * this.danceSensitivity;
    if (musicTrained) {
      ev = Math.max(ev, Math.min(1, bank.confidence * 1.15));
    }
    if (yamMusic >= 0.14 && !speechByAI) {
      ev = Math.max(ev, Math.min(1, yamMusic * 1.5 + seqAvgTonality * 0.2));
    } else if (speechByAI) {
      ev *= 0.28;
    }

    // Secuencia continua con tonalidad/ritmo (evita falsos positivos de voz con pausas)
    const tonalOnlyOk = !this.config.requireRhythmForMusic && seqAvgTonality >= 0.28;
    const seqMusic =
      !speechByAI &&
      seqAvgEnergy >= this.config.musicMinEnergy &&
      seqActiveRatio >= 0.80 &&   // la música no tiene pausas; el "michi michi" sí
      (
        seqAvgMusicConf >= (this.config.requireRhythmForMusic ? 0.18 : 0.22) ||
        (seqAvgRhythm >= (this.config.requireRhythmForMusic ? 0.18 : 0.20) && seqAvgTonality >= 0.20) ||
        tonalOnlyOk
      );

    if (seqMusic) ev = Math.max(ev, 0.58);
    if (fileIsMusic && seqAvgEnergy >= this.config.musicMinEnergy && seqActiveRatio >= 0.80 && !speechByAI) {
      ev = Math.max(ev, 0.62);
    }

    const continuous = seqActiveRatio >= 0.80;
    const confirmed =
      musicTrained || seqMusic || (yamMusic >= 0.14 && continuous) || (fileIsMusic && continuous) ||
      (seqAvgRhythm >= 0.20 && continuous);
    if (!confirmed) ev = Math.min(0.22, ev);

    if (isQuiet) {
      this.danceEvidence = Math.max(0, this.danceEvidence - dt * 1.1);
    } else {
      const rate = ev > this.danceEvidence ? dt * 1.5 : dt * 0.45;
      this.danceEvidence = Math.min(1, this.danceEvidence * (1 - rate) + ev * rate);
    }

    // Confirmación de secuencia >= 1.0 segundo antes de activar baile
    if (confirmed && ev >= 0.40 && seqAvgEnergy >= this.config.musicMinEnergy && !isQuiet) {
      this.musicConfirmMs = Math.min(1600, this.musicConfirmMs + dt * 1000);
    } else {
      this.musicConfirmMs = Math.max(0, this.musicConfirmMs - dt * 1100);
    }

    const musicOn = this.musicConfirmMs >= 1000 && this.danceEvidence >= 0.36;
    if (musicOn) {
      this.musicHoldUntil = nowMs + 2200;
    } else if (this.emotion === "baile" && this.danceEvidence >= 0.22 && !isQuiet) {
      this.musicHoldUntil = Math.max(this.musicHoldUntil, nowMs + 1200);
    }
    if (isQuiet) {
      this.musicHoldUntil = Math.min(this.musicHoldUntil, nowMs + 350);
    }

    const wantsDance = musicOn || nowMs < this.musicHoldUntil;
    const inMusic =
      this.emotion === "baile" ||
      wantsDance ||
      musicTrained ||
      (yamMusic >= 0.14 && continuous) ||
      (!this.config.requireRhythmForMusic && seqActiveRatio >= 0.85 && seqAvgTonality >= 0.30);

    const activeBpm = bpm >= 60 && bpm <= 190 ? bpm : 118;
    this.dancePhase += dt * (activeBpm / 60) * Math.PI;

    // 3. Reacción directa a Aplauso / Pico súbito -> ¡Susto! (NUNCA durante música)
    // Debe salir de un fondo tranquilo y subir rápido (aplauso/golpe); la voz y la música no cumplen.
    if (!suppressStartle && !inMusic && quietBeforeOk && nowMs - this.lastFright > this.config.frightCooldown) {
      const isClapOrBang =
        isOnset ||
        (isPeak && peakIntensity >= 0.30 && delta >= this.config.onsetDelta && tonality < 0.45);

      if (isClapOrBang) {
        this.lastSoundTime = nowMs;
        this.lastFright = nowMs;
        this.startle = 1.0;
        this.sleepiness = 0;
        this.emotion = "susto";
        this.reason = `Aplauso / pico súbito (${Math.round(instantEnergy * 100)}%) → ¡Susto!`;
        this.holdUntil = nowMs + 1600;
      }
    }

    // Si entrenado / YAMNet detecta susto directo (ej. archivo de aplausos o trueno)
    if (!inMusic && nowMs >= this.holdUntil && nowMs - this.lastFright > 2200) {
      const aiSusto =
        (bank && bank.emotion === "susto" && bank.confidence >= 0.58) ||
        (yam && yam.bestEmotion === "susto" && yam.bestScore >= 0.45 && yamSpeech < 0.25);
      if (aiSusto && quietBeforeOk && seqAvgEnergy > 0.08) {
        this.lastFright = nowMs;
        this.startle = 0.95;
        this.sleepiness = 0;
        this.emotion = "susto";
        this.reason = "Aplauso / golpe detectado → ¡Susto!";
        this.holdUntil = nowMs + 1500;
      }
    }

    // 4. Evolución de ánimo interno
    this.startle = Math.max(0, this.startle - dt * 0.5);
    this.arousal += (Math.min(0.95, 0.12 + this.level * 1.2) - this.arousal) * Math.min(1, dt * 3);
    if (isQuiet) {
      const silenceSec = (nowMs - this.lastSoundTime) / 1000;
      if (silenceSec > 1.4) this.sleepiness = Math.min(1, this.sleepiness + dt * 0.45);
    } else {
      this.sleepiness = Math.max(0, this.sleepiness - dt * 1.1);
    }

    const harsh =
      seqAvgEnergy >= 0.52 &&
      seqAvgBass > 0.42 &&
      !inMusic &&
      seqAvgRhythm < 0.32;
    this.annoyance = harsh
      ? Math.min(1, this.annoyance + dt * 0.6)
      : Math.max(0, this.annoyance - dt * 0.45);
    this.valence += ((wantsDance ? 0.9 : 0.55) - this.valence) * dt * 0.8;

    // 5. Decisión de emoción basada en la secuencia de 1.2s
    if (nowMs < this.petBoostUntil && this.startle < 0.35) {
      this.emotion = "alegria";
      this.reason = "Acariciado → ronroneando feliz";
    } else if (nowMs >= this.holdUntil) {
      let next = this.emotion;
      let why = this.reason;

      // Esperar al menos 0.9s de secuencia para reacciones continuas (excepto si ya está en calma/flojera)
      const seqReady = seqSpanMs >= 900 || isQuiet;

      if (wantsDance) {
        next = "baile";
        const srcTag = musicTrained ? "Carpeta musical" : yamMusic >= 0.14 ? "IA" : "Secuencia";
        why = `Música detectada (${srcTag} · ${activeBpm} BPM)`;
      } else if (isQuiet) {
        if (this.sleepiness > 0.55) {
          next = "flojera";
          why = "Silencio → se durmió";
        } else {
          next = "calma";
          why = "Silencio, observando secuencia…";
        }
      } else if (seqReady) {
        const aiEmo = yam && yam.bestScore >= 0.30 ? yam.bestEmotion : null;

        if (this.annoyance > 0.45) {
          next = "alerta";
          why = `Graves intensos sostenidos (${Math.round(seqAvgBass * 100)}%)`;
        } else if (bank && bank.emotion && bank.emotion !== "baile" && bank.confidence >= 0.56) {
          next = bank.emotion;
          why = `Entrenador: ${bank.emotion} (${Math.round(bank.confidence * 100)}%)`;
        } else if (
          seqAvgEnergy < 0.16 &&
          seqAvgBass >= seqAvgHigh * 0.85 &&
          seqActiveRatio >= 0.70 &&
          seqAvgRhythm < 0.25
        ) {
          next = "flojera";
          why = "Sonido suave y constante → relajado";
        } else if (aiEmo === "alerta" || aiEmo === "alegria" || aiEmo === "flojera") {
          next = aiEmo;
          why = `IA: ${yam.topLabel || aiEmo} (${Math.round(yam.bestScore * 100)}%)`;
        } else if (this.level >= 0.56 && seqAvgTonality >= 0.34) {
          next = "alegria";
          why = `Energía alta melódica (${Math.round(this.level * 100)}%) → celebra`;
        } else {
          next = "curiosidad";
          why = speechByAI
            ? "Escucha voz en la secuencia (atento)"
            : `Escuchando secuencia 1.2s (${Math.round(seqAvgEnergy * 100)}% energía)`;
        }
      }

      const urgent = next === "baile" || next === "alerta";
      if (next === this.emotion) {
        this.reason = why;
      } else if (urgent || nowMs >= this.stateStableUntil || this.emotion === "susto" || this.emotion === "sorpresa") {
        this.emotion = next;
        this.reason = why;
        // Estabilidad de 1.1s para evitar parpadeos en micrófono de celular
        this.stateStableUntil = nowMs + 1100;
      }
    }

    return {
      emotion: this.emotion,
      meta: EMOTION_META[this.emotion] || EMOTION_META.calma,
      reason: this.reason,
      arousal: this.arousal,
      startle: this.startle,
      valence: this.valence,
      sleepiness: this.sleepiness,
      beatPulse: this.recentBeatPulse,
      dancePhase: this.dancePhase,
      danceEvidence: this.danceEvidence,
      musicConfirmPct: Math.min(100, Math.round(this.musicConfirmMs / 10)),
      bpm: activeBpm,
      energy,
      high,
      bass
    };
  }
}

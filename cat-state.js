/**
 * Máquina de estados emocionales felinos:
 * Traduce métricas acústicas (energía, picos repentinos, graves/medios/agudos, silencio)
 * e interacciones táctiles en emociones realistas de gato con decaimiento natural.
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

    // Dimensiones emocionales internas (0..1)
    this.arousal = 0.15;    // Nivel de activación física
    this.startle = 0.0;     // Sobresalto por pico repentino
    this.valence = 0.55;    // Agrado vs incomodidad (0 = miedo/molestia, 1 = feliz)
    this.sleepiness = 0.20; // Acumulación de sueño/flojera
    this.curiosity = 0.15;  // Interés por sonidos suaves/agudos
    this.annoyance = 0.0;   // Fastidio por ruido grave intenso sostenido

    // Temporizadores de retención para evitar parpadeos bruscos de estado
    this.holdUntil = 0;
    this.lastSoundTime = performance.now();
    this.rhythmicEnergyAccum = 0;
    this.softAmbientAccum = 0;
    this.recentBeatPulse = 0;
    this.petBoostUntil = 0;
    this.danceEvidence = 0;
    this.dancePhase = 0;
    this.danceSensitivity = 1.0;
    this.musicHoldUntil = 0;
    this.musicConfirmMs = 0;
    this.stateStableUntil = 0;
  }

  pet() {
    const now = performance.now();
    this.valence = Math.min(1, this.valence + 0.08);
    this.sleepiness = Math.max(0.15, this.sleepiness - 0.02);
    this.startle = Math.max(0, this.startle - 0.08);
    this.annoyance = Math.max(0, this.annoyance - 0.08);
    this.arousal = Math.min(0.65, Math.max(0.32, this.arousal + 0.02));
    this.petBoostUntil = now + 1500;
    this.lastSoundTime = now;
  }

  poke() {
    const now = performance.now();
    this.startle = Math.max(this.startle, 0.52);
    this.arousal = Math.max(this.arousal, 0.65);
    this.sleepiness = Math.max(0, this.sleepiness - 0.45);
    this.emotion = "sorpresa";
    this.reason = "Toque inesperado en el gato";
    this.holdUntil = now + 950;
    this.lastSoundTime = now;
  }

  update(metrics, dtSec, nowMs, aiContext = null) {
    const {
      energy,
      instantEnergy,
      isPeak,
      peakIntensity,
      delta = 0,
      fileIsMusic = false,
      suppressStartle = false,
      bass,
      mid,
      high,
      centroid,
      tonality = 0,
      rhythmScore = 0,
      isBeat = false,
      bpm = 0,
      musicConfidence = 0
    } = metrics;

    const dt = Math.min(0.1, Math.max(0.001, dtSec));

    // Pulso de ritmo visual para animar rebotes al compás
    this.recentBeatPulse = Math.max(0, this.recentBeatPulse - dt * 3.8);
    if (isPeak || isBeat) {
      this.recentBeatPulse = Math.min(1, Math.max(this.recentBeatPulse, isBeat ? 0.85 : 0.4 + peakIntensity * 0.6));
    }

    // 1. Reacción a Picos Súbitos (protegida al iniciar archivo y durante música)
    const aiSuggestsMusic =
      (aiContext?.bank?.emotion === "baile" && aiContext?.bank?.confidence >= 0.45) ||
      (aiContext?.yamnet?.musicScore >= 0.22);
    const inMusicGroove =
      this.emotion === "baile" ||
      nowMs < this.musicHoldUntil ||
      this.danceEvidence > 0.30 ||
      musicConfidence > 0.30 ||
      rhythmScore > 0.32 ||
      tonality >= 0.48 ||
      fileIsMusic ||
      aiSuggestsMusic;

    if (isPeak && !suppressStartle) {
      this.lastSoundTime = nowMs;

      const isLoudStartle = inMusicGroove
        ? (peakIntensity > 0.90 && delta > 0.36 && tonality < 0.28)
        : (
            (peakIntensity > 0.60 && delta > 0.16 && tonality < 0.48) ||
            (peakIntensity > 0.76 && tonality < 0.40) ||
            (instantEnergy > 0.48 && delta > 0.20 && this.sleepiness > 0.55)
          );

      if (isLoudStartle) {
        // Pico fuerte y repentino o estando dormido -> SUSTO
        this.startle = Math.min(1, this.startle + 0.55 + peakIntensity * 0.45);
        this.arousal = Math.min(1, Math.max(this.arousal, 0.9));
        this.valence = Math.max(0.08, this.valence - 0.35);
        this.sleepiness = 0;
        this.danceEvidence = Math.max(0, this.danceEvidence - 0.5);
        this.emotion = "susto";
        this.reason = `Pico fuerte (${Math.round(instantEnergy * 100)}%) -> ¡Susto!`;
        this.holdUntil = nowMs + 1650;
      } else if (
        (!inMusicGroove && (peakIntensity > 0.28 || (centroid > 0.48 && delta > 0.10))) ||
        (centroid >= 0.55 && delta >= 0.22 && peakIntensity >= 0.35 && tonality < 0.45)
      ) {
        // Pico moderado o sonido brillante fuera de música -> SORPRESA
        this.startle = Math.min(1, Math.max(this.startle, 0.45 + peakIntensity * 0.3));
        this.arousal = Math.min(1, Math.max(this.arousal, 0.68));
        this.sleepiness = Math.max(0, this.sleepiness - 0.45);
        if (this.emotion !== "susto" || nowMs > this.holdUntil) {
          this.emotion = "sorpresa";
          this.reason = `Pico agudo detectado (${Math.round(instantEnergy * 100)}%)`;
          this.holdUntil = nowMs + 1050;
        }
      } else {
        // Pico rítmico -> alimenta alegría/baile
        this.rhythmicEnergyAccum = Math.min(1, this.rhythmicEnergyAccum + 0.16);
      }
    }

    // 2. Evolución continua según energía, ritmo y espectro
    const isQuiet = energy < 0.055;
    const isSoftAmbient = energy >= 0.04 && energy < 0.17 && bass >= high * 0.8 && !isPeak && musicConfidence < 0.3;
    const isCuriousHigh = high > bass * 1.35 && high > mid * 1.1 && energy < 0.32 && musicConfidence < 0.35;
    // Para distinguir voz hablada (atento/curiosidad) de melodía alegre sostenida:
    const isModerateMelodic = !isCuriousHigh && energy >= 0.22 && energy < 0.65 && mid > 0.16 && (tonality >= 0.45 || rhythmScore >= 0.28);
    const isSpeechLike = !isQuiet && !isSoftAmbient && energy < 0.45 && musicConfidence < 0.35 && (mid >= 0.08 || high >= 0.08);
    const isHarshLoud = energy >= 0.50 && bass > 0.42 && !isPeak && musicConfidence < 0.38 && rhythmScore < 0.38;

    if (!isQuiet) {
      this.lastSoundTime = nowMs;
    }

    // Decaimiento natural de sobresalto y activación
    this.startle = Math.max(0, this.startle - dt * 0.42);
    this.annoyance = Math.max(0, this.annoyance - dt * 0.28);

    if (isQuiet) {
      this.arousal = Math.max(0.05, this.arousal - dt * 0.24);
      this.curiosity = Math.max(0, this.curiosity - dt * 0.30);
      this.rhythmicEnergyAccum = Math.max(0, this.rhythmicEnergyAccum - dt * 0.24);
      this.softAmbientAccum = Math.max(0, this.softAmbientAccum - dt * 0.1);

      const silenceSec = (nowMs - this.lastSoundTime) / 1000;
      if (silenceSec > 1.5) {
        this.sleepiness = Math.min(1, this.sleepiness + dt * 0.24);
      }
      // Recuperar ánimo neutro lentamente
      this.valence += (0.55 - this.valence) * dt * 0.25;
    } else if (isSoftAmbient) {
      // Lluvia / sonido suave constante -> relaja y da flojera
      this.softAmbientAccum = Math.min(1, this.softAmbientAccum + dt * 0.35);
      this.arousal = Math.max(0.1, this.arousal - dt * 0.15);
      this.sleepiness = Math.min(1, this.sleepiness + dt * 0.22);
      this.valence = Math.min(0.75, this.valence + dt * 0.1);
    } else if (isHarshLoud) {
      // Ruido grave fuerte sostenido -> Alerta / fastidio felino
      this.arousal = Math.min(1, this.arousal + dt * 0.45);
      this.annoyance = Math.min(1, this.annoyance + dt * 0.55);
      this.valence = Math.max(0.15, this.valence - dt * 0.32);
      this.sleepiness = Math.max(0, this.sleepiness - dt * 0.6);
    } else {
      // Sonido moderado / música / voz
      this.softAmbientAccum = Math.max(0, this.softAmbientAccum - dt * 0.3);
      this.sleepiness = Math.max(0, this.sleepiness - dt * 0.55);
      this.arousal += (Math.min(0.85, 0.25 + energy * 1.1) - this.arousal) * dt * 2.4;

      if (isModerateMelodic) {
        this.rhythmicEnergyAccum = Math.min(1, this.rhythmicEnergyAccum + dt * 0.32);
        this.valence = Math.min(1, this.valence + dt * 0.28);
      } else {
        this.rhythmicEnergyAccum = Math.max(0, this.rhythmicEnergyAccum - dt * 0.22);
      }
      if (isCuriousHigh || isSpeechLike || (high > bass * 1.15 && energy < 0.36)) {
        this.curiosity = Math.min(1, this.curiosity + dt * 0.65);
      } else {
        this.curiosity = Math.max(0, this.curiosity - dt * 0.18);
      }
    }

    // 3. Fusión de evidencia musical (acústica + YAMNet + banco entrenado) con histéresis
    const bankPred = aiContext?.bank;
    const yamnetPred = aiContext?.yamnet;
    const hasAiSignal = energy > 0.035;

    const yamnetMusic = yamnetPred?.musicScore || 0;
    const yamnetSpeech =
      yamnetPred?.categories?.find((c) => c.name.toLowerCase().includes("speech"))?.score || 0;

    let rawMusicEvidence = musicConfidence * this.danceSensitivity;
    if (fileIsMusic && tonality > 0.32 && energy > 0.10) {
      rawMusicEvidence = Math.max(rawMusicEvidence, Math.min(1, (tonality * 0.65 + rhythmScore * 0.35 + 0.14) * this.danceSensitivity));
    }
    if (yamnetPred) {
      if (yamnetMusic >= 0.22) {
        rawMusicEvidence = Math.max(rawMusicEvidence, Math.min(1, yamnetMusic * 1.25 + tonality * 0.25));
      } else if (yamnetSpeech > 0.35 && yamnetMusic < 0.12) {
        // Si YAMNet detecta voz hablada clara sin música, suprimir baile
        rawMusicEvidence *= 0.25;
      }
    }
    if (bankPred && bankPred.emotion === "baile" && bankPred.confidence >= 0.46) {
      rawMusicEvidence = Math.max(rawMusicEvidence, bankPred.confidence);
    }

    // Doble seguro anti-ruido ambiente (micrófonos de celular muy sensibles):
    // sin ritmo periódico ni confirmación IA/archivo musical, limitar la evidencia por debajo del umbral de baile
    const hasConfirmedRhythmOrAi =
      rhythmScore >= 0.32 ||
      yamnetMusic >= 0.22 ||
      fileIsMusic ||
      (bankPred && bankPred.emotion === "baile" && bankPred.confidence >= 0.48);
    if (!hasConfirmedRhythmOrAi) {
      rawMusicEvidence = Math.min(0.24, rawMusicEvidence);
    }

    if (isQuiet || this.annoyance > 0.48) {
      this.danceEvidence = Math.max(0, this.danceEvidence - dt * 0.9);
    } else {
      const rate = rawMusicEvidence > this.danceEvidence ? dt * 1.45 : dt * 0.45;
      this.danceEvidence = Math.min(1, this.danceEvidence * (1 - rate) + rawMusicEvidence * rate);
    }

    // Zona de detección de ritmo de 1 segundo antes de empezar a bailar
    const rhythmFrameOk =
      hasConfirmedRhythmOrAi &&
      rawMusicEvidence >= 0.44 &&
      energy >= 0.08 &&
      this.annoyance < 0.45;
    if (rhythmFrameOk) {
      this.musicConfirmMs = Math.min(1400, this.musicConfirmMs + dt * 1000);
    } else {
      this.musicConfirmMs = Math.max(0, this.musicConfirmMs - dt * 1400);
    }
    const rhythmConfirmed = this.musicConfirmMs >= 1000;
    const inRhythmCheckZone =
      this.musicConfirmMs >= 260 && !rhythmConfirmed && this.emotion !== "baile";

    // Avanzar fase de baile al ritmo real (BPM detectado o ~118 BPM por defecto)
    const activeBpm = bpm >= 60 && bpm <= 190 ? bpm : 118;
    this.dancePhase += dt * (activeBpm / 60) * Math.PI;

    // Retención musical: una vez que confirma el ritmo (>=1s), mantiene el baile continuo hasta que pare
    if (rhythmConfirmed && this.danceEvidence >= 0.46 && energy > 0.075 && this.startle < 0.45 && this.annoyance < 0.45) {
      this.musicHoldUntil = nowMs + 1800;
    } else if (this.emotion === "baile" && energy > 0.055 && (tonality > 0.30 || rhythmScore > 0.22 || this.danceEvidence >= 0.22)) {
      this.musicHoldUntil = Math.max(this.musicHoldUntil, nowMs + 1200);
    }
    if (isQuiet) {
      this.musicHoldUntil = Math.min(this.musicHoldUntil, nowMs + 450);
    }

    const wantsDance =
      this.emotion === "baile"
        ? (nowMs < this.musicHoldUntil || (this.danceEvidence >= 0.26 && energy > 0.055))
        : (rhythmConfirmed && this.danceEvidence >= 0.46 && energy > 0.075 && this.annoyance < 0.45);

    // Si acaba de empezar música confirmada tras un susto falso, romper el bloqueo de susto de inmediato
    if (wantsDance && this.emotion === "susto" && this.danceEvidence >= 0.48 && tonality >= 0.35) {
      this.holdUntil = 0;
      this.startle = Math.min(this.startle, 0.25);
    }

    if (nowMs < this.petBoostUntil && this.startle < 0.35) {
      this.emotion = "alegria";
      this.reason = "Acariciado -> ronroneando feliz";
    } else if (nowMs >= this.holdUntil) {
      let nextEmotion = "calma";
      let nextReason = energy > 0.03 ? "Escuchando sonido ambiental" : "Esperando sonidos...";

      if (this.startle > 0.58 && !wantsDance) {
        nextEmotion = "susto";
        nextReason = "Aún recuperándose del susto";
      } else if (hasAiSignal && bankPred && bankPred.emotion && bankPred.confidence >= 0.48) {
        if (bankPred.emotion === "baile" && !rhythmConfirmed && this.emotion !== "baile") {
          nextEmotion = "curiosidad";
          nextReason = `Confirmando ritmo (1s): ${Math.round(this.musicConfirmMs / 10)}%`;
        } else {
          nextEmotion = bankPred.emotion;
          nextReason = `Banco entrenado: ${bankPred.emotion} (${Math.round(bankPred.confidence * 100)}%)`;
          this._nudgeMoodForEmotion(bankPred.emotion, dt);
        }
      } else if (wantsDance) {
        nextEmotion = "baile";
        const bpmTag = activeBpm ? `${activeBpm} BPM` : "ritmo estable";
        nextReason = yamnetMusic >= 0.22
          ? `Música confirmada (${bpmTag} · YAMNet ${Math.round(yamnetMusic * 100)}%)`
          : `Música detectada (${bpmTag} · ${Math.round(this.danceEvidence * 100)}% conf.)`;
        this._nudgeMoodForEmotion("baile", dt);
      } else if (inRhythmCheckZone) {
        nextEmotion = "curiosidad";
        nextReason = `Zona de ritmo (1s): ${Math.round(this.musicConfirmMs / 10)}%...`;
      } else if (hasAiSignal && yamnetPred && yamnetPred.bestEmotion && yamnetPred.bestScore >= 0.20) {
        nextEmotion = yamnetPred.bestEmotion === "baile" ? "curiosidad" : yamnetPred.bestEmotion;
        nextReason = `IA YAMNet: ${yamnetPred.topLabel || yamnetPred.bestEmotion} (${Math.round(yamnetPred.bestScore * 100)}%)`;
        this._nudgeMoodForEmotion(nextEmotion, dt);
      } else if (this.annoyance > 0.45) {
        nextEmotion = "alerta";
        nextReason = `Graves intensos sostenidos (${Math.round(bass * 100)}%)`;
      } else if (this.startle > 0.30) {
        nextEmotion = "sorpresa";
        nextReason = "Atento tras un pico de sonido";
      } else if ((this.rhythmicEnergyAccum > 0.38 || (energy > 0.20 && this.valence > 0.66)) && this.valence > 0.52) {
        nextEmotion = "alegria";
        nextReason = `Energía musical estable (${Math.round(energy * 100)}%)`;
      } else if (this.curiosity > 0.34 || (energy > 0.08 && high > 0.14)) {
        nextEmotion = "curiosidad";
        nextReason = "Sonido agudo o suave llamando su atención";
      } else if (this.sleepiness > 0.58 || this.softAmbientAccum > 0.45) {
        nextEmotion = "flojera";
        nextReason = this.softAmbientAccum > 0.45
          ? "Sonido suave relajante -> hora de siesta"
          : "Ambiente tranquilo -> le dio flojera";
      }

      // Estabilidad temporal: evita cambios bruscos entre estados continuos en < 750 ms
      const isUrgentOverride =
        nextEmotion === "susto" ||
        nextEmotion === "sorpresa" ||
        nextEmotion === "baile";
      if (nextEmotion === this.emotion) {
        this.reason = nextReason;
      } else if (isUrgentOverride || nowMs >= this.stateStableUntil) {
        this.emotion = nextEmotion;
        this.reason = nextReason;
        this.stateStableUntil = nowMs + 750;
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

  _nudgeMoodForEmotion(emotion, dt) {
    if (emotion === "baile") {
      this.valence = Math.min(1, this.valence + dt * 0.8);
      this.arousal = Math.min(0.88, Math.max(0.55, this.arousal + dt * 0.4));
      this.sleepiness = Math.max(0, this.sleepiness - dt * 0.8);
    } else if (emotion === "susto") {
      this.startle = Math.min(1, this.startle + dt * 1.4);
      this.arousal = Math.min(1, this.arousal + dt * 1.5);
    } else if (emotion === "sorpresa") {
      this.arousal = Math.min(0.85, this.arousal + dt * 0.9);
    } else if (emotion === "alegria") {
      this.valence = Math.min(1, this.valence + dt * 0.7);
      this.sleepiness = Math.max(0, this.sleepiness - dt * 0.6);
    } else if (emotion === "flojera") {
      this.sleepiness = Math.min(1, this.sleepiness + dt * 0.6);
      this.arousal = Math.max(0.08, this.arousal - dt * 0.4);
    } else if (emotion === "alerta") {
      this.annoyance = Math.min(1, this.annoyance + dt * 0.7);
      this.arousal = Math.min(0.9, this.arousal + dt * 0.6);
    }
  }
}

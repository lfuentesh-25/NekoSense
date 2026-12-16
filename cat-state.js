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

/**
 * Motor de comportamiento (mapeo del diagrama "Audio Pet"):
 *   Silencio  -> duerme (flojera)
 *   Voz / energía media -> atento (curiosidad)
 *   Música con ritmo    -> baila
 *   Energía alta        -> celebra (alegría)
 *   Aplauso / pico      -> sorpresa con destellos (o susto si es muy fuerte)
 */
class CatEmotionEngine {
  constructor() {
    this.emotion = "calma";
    this.reason = "Esperando sonidos...";

    this.arousal = 0.15;
    this.startle = 0.0;
    this.valence = 0.55;
    this.sleepiness = 0.0;

    this.holdUntil = 0;          // retención de eventos (susto / aplauso)
    this.stateStableUntil = 0;
    this.lastSoundTime = performance.now();
    this.recentBeatPulse = 0;
    this.petBoostUntil = 0;

    this.danceEvidence = 0;
    this.dancePhase = 0;
    this.danceSensitivity = 1.0;
    this.musicConfirmMs = 0;
    this.musicHoldUntil = 0;
    this.level = 0;              // energía suavizada
    this.annoyance = 0;
    this.slowLevel = 0;          // nivel de fondo (~1 s)
    this.activeRing = [];        // continuidad del sonido (~1.5 s)
    this.tonEma = 0;
    this.lastFright = -1e9;
    this.lastClap = -1e9;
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
      bass = 0, mid = 0, high = 0, centroid = 0,
      tonality = 0, rhythmScore = 0, isBeat = false, bpm = 0, musicConfidence = 0
    } = metrics;
    const dt = Math.min(0.1, Math.max(0.001, dtSec));
    const yam = aiContext?.yamnet || null;

    // Pulso visual de ritmo
    this.recentBeatPulse = Math.max(0, this.recentBeatPulse - dt * 3.8);
    if (isPeak || isBeat) {
      this.recentBeatPulse = Math.min(1, Math.max(this.recentBeatPulse, isBeat ? 0.85 : 0.4 + peakIntensity * 0.6));
    }

    // Energía suavizada
    const backgroundBefore = this.slowLevel;
    this.level += (energy - this.level) * Math.min(1, dt * 7);
    this.slowLevel += (energy - this.slowLevel) * Math.min(1, dt * 1.2);
    this.tonEma += (tonality - this.tonEma) * Math.min(1, dt * 0.8);
    this.activeRing.push(energy > 0.06 ? 1 : 0);
    if (this.activeRing.length > 90) this.activeRing.shift();
    const continuity = this.activeRing.length >= 60
      ? this.activeRing.reduce((a, b) => a + b, 0) / this.activeRing.length : 0;
    const isQuiet = energy < 0.05 && this.level < 0.06;
    if (!isQuiet) this.lastSoundTime = nowMs;

    // ---- Evidencia musical (acústica + IA) ----
    const yamMusic = yam?.musicScore || 0;
    const yamSpeech = yam?.categories?.find((c) => c.name.toLowerCase().includes("speech"))?.score || 0;
    let ev = musicConfidence * this.danceSensitivity;
    if (fileIsMusic && tonality > 0.3 && energy > 0.1) {
      ev = Math.max(ev, Math.min(1, (tonality * 0.65 + rhythmScore * 0.35 + 0.14) * this.danceSensitivity));
    }
    if (yamMusic >= 0.15) ev = Math.max(ev, Math.min(1, yamMusic * 1.5 + tonality * 0.2));
    else if (yamSpeech > 0.35 && yamMusic < 0.12) ev *= 0.3;

    // Música sostenida: sonido continuo (sin pausas de voz) y con tonos/armonía
    const speechByAI = yamSpeech > Math.max(0.3, yamMusic * 1.5);
    const sustainedMusic = continuity > 0.9 && this.tonEma > 0.34 && this.level > 0.08 && !speechByAI;
    if (sustainedMusic) ev = Math.max(ev, 0.6);
    const confirmed =
      sustainedMusic || rhythmScore >= 0.2 || yamMusic >= 0.15 || fileIsMusic || musicConfidence >= 0.25;
    if (!confirmed) ev = Math.min(0.24, ev);

    if (isQuiet) {
      this.danceEvidence = Math.max(0, this.danceEvidence - dt * 1.2);
    } else {
      const rate = ev > this.danceEvidence ? dt * 1.6 : dt * 0.5;
      this.danceEvidence = Math.min(1, this.danceEvidence * (1 - rate) + ev * rate);
    }

    if (ev >= 0.42 && energy >= 0.07 && !isQuiet) {
      this.musicConfirmMs = Math.min(1500, this.musicConfirmMs + dt * 1000);
    } else {
      this.musicConfirmMs = Math.max(0, this.musicConfirmMs - dt * 1500);
    }
    const musicOn = this.musicConfirmMs >= 700 && this.danceEvidence >= 0.38;
    if (musicOn) this.musicHoldUntil = nowMs + 1800;
    else if (this.emotion === "baile" && this.danceEvidence >= 0.22 && !isQuiet) {
      this.musicHoldUntil = Math.max(this.musicHoldUntil, nowMs + 1000);
    }
    if (isQuiet) this.musicHoldUntil = Math.min(this.musicHoldUntil, nowMs + 300);
    const wantsDance = musicOn || nowMs < this.musicHoldUntil;

    const activeBpm = bpm >= 60 && bpm <= 190 ? bpm : 118;
    this.dancePhase += dt * (activeBpm / 60) * Math.PI;

    // ---- Evento: aplauso / pico súbito ----
    const inGroove = this.emotion === "baile" || wantsDance || sustainedMusic || this.danceEvidence > 0.4;
    if (isPeak && !suppressStartle) {
      this.lastSoundTime = nowMs;
      // Susto: golpe muy fuerte que sale del silencio (no dentro de música, voz o ruido continuo)
      const fromQuiet = backgroundBefore < 0.12;
      const veryLoud = peakIntensity > 0.92 && delta > 0.4 && tonality < 0.3 && fromQuiet &&
        nowMs - this.lastFright > 4000;
      if (veryLoud && !inGroove) {
        this.startle = 1;
        this.emotion = "susto";
        this.reason = `Pico muy fuerte (${Math.round(instantEnergy * 100)}%) → ¡Susto!`;
        this.holdUntil = nowMs + 1600;
        this.lastFright = nowMs;
        this.sleepiness = 0;
      } else if (!inGroove && backgroundBefore < 0.2 && peakIntensity > 0.3 && nowMs - this.lastClap > 1200) {
        this.lastClap = nowMs;
        this.startle = Math.max(this.startle, 0.5 + peakIntensity * 0.4);
        if (this.emotion !== "susto" || nowMs > this.holdUntil) {
          this.emotion = "sorpresa";
          this.reason = `Aplauso / pico detectado (${Math.round(instantEnergy * 100)}%)`;
          this.holdUntil = nowMs + 1100;
        }
        this.sleepiness = 0;
      }
    }

    this.startle = Math.max(0, this.startle - dt * 0.5);
    this.arousal += (Math.min(0.95, 0.12 + this.level * 1.2) - this.arousal) * Math.min(1, dt * 3);
    if (isQuiet) {
      const silenceSec = (nowMs - this.lastSoundTime) / 1000;
      if (silenceSec > 1.2) this.sleepiness = Math.min(1, this.sleepiness + dt * 0.5);
    } else {
      this.sleepiness = Math.max(0, this.sleepiness - dt * 1.2);
    }
    const harsh = energy >= 0.5 && bass > 0.42 && !wantsDance && rhythmScore < 0.38 && musicConfidence < 0.38;
    this.annoyance = harsh ? Math.min(1, this.annoyance + dt * 0.6) : Math.max(0, this.annoyance - dt * 0.4);
    this.valence += ((wantsDance ? 0.9 : 0.55) - this.valence) * dt * 0.8;

    // ---- Elección de la emoción base ----
    if (nowMs < this.petBoostUntil && this.startle < 0.35) {
      this.emotion = "alegria";
      this.reason = "Acariciado → ronroneando feliz";
    } else if (nowMs >= this.holdUntil) {
      let next = "calma";
      let why = "Esperando sonidos...";
      const aiEmo = yam && yam.bestScore >= 0.3 ? yam.bestEmotion : null;

      if (wantsDance) {
        next = "baile";
        why = `Música con ritmo (${activeBpm} BPM · ${Math.round(this.danceEvidence * 100)}% seguridad)`;
      } else if (isQuiet) {
        if (this.sleepiness > 0.55) { next = "flojera"; why = "Silencio → se durmió"; }
        else { next = "calma"; why = "Silencio, esperando…"; }
      } else if (this.annoyance > 0.45) {
        next = "alerta";
        why = `Ruido grave fuerte sostenido (${Math.round(bass * 100)}% graves)`;
      } else if (this.level >= 0.55) {
        next = "alegria";
        why = `Energía alta (${Math.round(this.level * 100)}%) → celebra`;
      } else if (aiEmo === "flojera" || (energy < 0.17 && bass >= high * 0.8 && this.level < 0.17 && rhythmScore < 0.3)) {
        next = "flojera";
        why = "Sonido suave y constante → relajado";
      } else if (aiEmo === "alerta" || aiEmo === "alegria") {
        next = aiEmo;
        why = `IA: ${yam.topLabel || aiEmo} (${Math.round(yam.bestScore * 100)}%)`;
      } else if (this.level >= 0.30 && (tonality >= 0.5 || rhythmScore >= 0.3)) {
        next = "alegria";
        why = `Melodía animada (${Math.round(this.level * 100)}% energía)`;
      } else {
        next = "curiosidad";
        why = yamSpeech > 0.3 ? "Escucha una voz (energía media)" : `Escuchando (energía media ${Math.round(this.level * 100)}%)`;
      }

      const urgent = next === "baile" || next === "alerta";
      if (next === this.emotion) {
        this.reason = why;
      } else if (urgent || nowMs >= this.stateStableUntil || this.emotion === "sorpresa" || this.emotion === "susto") {
        this.emotion = next;
        this.reason = why;
        this.stateStableUntil = nowMs + 600;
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
      musicConfirmPct: Math.min(100, Math.round(this.musicConfirmMs / 7)),
      bpm: activeBpm,
      energy,
      high,
      bass
    };
  }
}

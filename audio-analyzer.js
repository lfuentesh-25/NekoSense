/**
 * Motor de audio en tiempo real:
 * - Captura micrófono, archivos de audio locales y efectos sintetizados.
 * - Calcula energía (RMS), bandas de frecuencia (graves/medios/agudos),
 *   umbral adaptativo y detección de picos repentinos (onset/transients).
 */
class AudioEngine {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.outputGain = null;

    // Estado de fuente actual: 'none' | 'mic' | 'file' | 'sfx'
    this.sourceMode = "none";
    this.micStream = null;
    this.micSource = null;

    // Estado de reproducción de archivo
    this.audioBuffer = null;
    this.fileSource = null;
    this.isPlayingFile = false;
    this.fileStartTime = 0;
    this.fileOffset = 0;
    this.onFileEnded = null;

    // Buffers de análisis
    this.timeData = null;
    this.freqData = null;
    this.pcmRing = null;
    this.pcmWriteIdx = 0;
    this.pcmNode = null;
    this.silentSink = null;

    // Parámetros calibrables
    this.sensitivity = 1.4;
    this.peakSensitivity = 0.20;

    // Seguimiento de energía y picos
    this.smoothedEnergy = 0;
    this.slowAvgEnergy = 0.02;
    this.prevInstantEnergy = 0;
    this.peakHold = 0;
    this.lastPeakTime = 0;
    this.peakTimestamps = [];
    this.activeSfxUntil = 0;

    // Detector de música / ritmo de alta precisión (para baile)
    this.prevSpectrum = null;
    this.fluxAvg = 0.02;
    this.beatTimes = [];
    this.lastBeatTime = 0;
    this.musicConfidence = 0;
    this.estimatedBpm = 0;
    this.envHistory = [];
    this.tonalityHistory = [];
    this.activeHistory = [];
    this.autoRhythmScore = 0;
    this.autoBpm = 0;
    this.autoCounter = 0;

    // Normalización automática para archivos cargados y preamplificación + AGC de micrófono
    this.fileNormGain = 1.0;
    this.fileWarmupUntil = 0;
    this.fileIsMusic = false;
    this.fileAnalysisGainNode = null;
    this.autoGainEnabled = true;
    this.autoGainFactor = 1.0;
    this.lowAudioBoost = 1.0;
    this.activeRmsTracker = 0.08;
    this.micPreGainNode = null;
    this.micBoost = 3.0;
    this.micAgcGain = 1.2;
    this.micActiveRms = 0.09;
    this.micAmbientFloor = 0.020;
    this.envModulationCV = 0;
    this.noiseFloor = 0.0;
    this.calibratingUntil = 0;
    this.calibrationSamples = [];
    this.onCalibrationDone = null;
    this.lastAnalyzeMs = 0;
    this.avgFrameDt = 1 / 60;
    this.demoTimers = [];

    // Historial para gráfica (últimos ~150 frames)
    this.history = [];
    this.maxHistory = 150;
    for (let i = 0; i < this.maxHistory; i++) {
      this.history.push({ energy: 0, threshold: 0.2, peak: false });
    }
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.68;
      this.analyser.minDecibels = -85;
      this.analyser.maxDecibels = -18;

      this.outputGain = this.ctx.createGain();
      this.outputGain.gain.value = 0.85;
      this.outputGain.connect(this.ctx.destination);

      this.timeData = new Float32Array(this.analyser.fftSize);
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.prevSpectrum = new Float32Array(this.analyser.frequencyBinCount);

      // Ring buffer de ~1.2 segundos para clasificación con YAMNet / Banco propio
      this.pcmRing = new Float32Array(Math.floor(this.ctx.sampleRate * 1.2));
      this.pcmWriteIdx = 0;
      this.pcmNode = this.ctx.createScriptProcessor(2048, 1, 1);
      this.silentSink = this.ctx.createGain();
      this.silentSink.gain.value = 0;
      this.pcmNode.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        const len = this.pcmRing.length;
        for (let i = 0; i < input.length; i++) {
          this.pcmRing[this.pcmWriteIdx] = input[i];
          this.pcmWriteIdx = (this.pcmWriteIdx + 1) % len;
        }
      };
      this.analyser.connect(this.pcmNode);
      this.pcmNode.connect(this.silentSink);
      this.silentSink.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume();
    }
  }

  async startMic(opts = {}) {
    this.stopFile(true);
    this.ensureContext();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Tu navegador no soporta acceso al micrófono en este contexto.");
    }

    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: Boolean(opts.autoGainControl),
        channelCount: 1
      }
    });

    this.micSource = this.ctx.createMediaStreamSource(this.micStream);
    this.micPreGainNode = this.ctx.createGain();
    this.micPreGainNode.gain.value = this.micBoost;
    // El micrófono solo va al analizador (no a los altavoces) para evitar acople
    this.micSource.connect(this.micPreGainNode);
    this.micPreGainNode.connect(this.analyser);
    this.sourceMode = "mic";
    this.slowAvgEnergy = 0.08;
    this.micAgcGain = 1.1;
    this.micActiveRms = 0.10;
    this.micAmbientFloor = 0.020;
    this.envModulationCV = 0;
    this.beatTimes = [];
    this.envHistory = [];
    this.tonalityHistory = [];
    this.activeHistory = [];
    this.musicConfidence = 0;
  }

  stopMic() {
    if (this.micPreGainNode) {
      this.micPreGainNode.disconnect();
      this.micPreGainNode = null;
    }
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.sourceMode === "mic") {
      this.sourceMode = "none";
    }
  }

  setMicBoost(val) {
    this.micBoost = Math.max(1.0, Math.min(8.0, val));
    if (this.micPreGainNode && this.ctx) {
      this.micPreGainNode.gain.setValueAtTime(this.micBoost, this.ctx.currentTime);
    }
  }

  startNoiseCalibration(durationMs = 1800, onDone = null) {
    this.calibrationSamples = [];
    this.calibratingUntil = performance.now() + durationMs;
    this.onCalibrationDone = onDone;
  }

  async loadAudioFile(file) {
    this.stopMic();
    this.stopFile(true);
    this.ensureContext();

    const arrayBuffer = await file.arrayBuffer();
    this.audioBuffer = await this.ctx.decodeAudioData(arrayBuffer);
    this.fileOffset = 0;
    this.sourceMode = "file";

    // Calcular RMS activo (percentil 80 de ventanas no silenciosas) para normalizar incluso audios muy bajos
    // sin que los tramos de silencio arruinen la estimación ni saturen las canciones fuertes
    const ch0 = this.audioBuffer.getChannelData(0);
    const winCount = 32;
    const winSize = Math.max(1, Math.floor(ch0.length / winCount));
    const windowRmsList = [];
    for (let w = 0; w < winCount; w++) {
      const start = w * winSize;
      const sampleEnd = Math.min(ch0.length, start + Math.min(winSize, 4096));
      let wSq = 0;
      let wCount = 0;
      for (let i = start; i < sampleEnd; i += 4) {
        const s = ch0[i];
        wSq += s * s;
        wCount++;
      }
      const wRms = wCount > 0 ? Math.sqrt(wSq / wCount) : 0;
      windowRmsList.push(wRms);
    }

    const activeWinRms = windowRmsList.filter((r) => r > 0.0004).sort((a, b) => a - b);
    const refRms =
      activeWinRms.length > 0
        ? activeWinRms[Math.min(activeWinRms.length - 1, Math.floor(activeWinRms.length * 0.78))]
        : 0.12;

    // Permite amplificar archivos muy bajos hasta 22x para el análisis sin deformar audios fuertes
    this.fileNormGain = refRms > 0.0003 ? Math.min(22.0, Math.max(0.22, 0.15 / refRms)) : 1.0;
    this.autoGainFactor = this.fileNormGain;
    this.activeRmsTracker = 0.12;

    // Pre-evaluar si TODO el archivo es música continua (no grabaciones mixtas con silencio/voz/aplausos)
    const continuousActive = windowRmsList.filter((r) => r > refRms * 0.42).length;
    this.fileIsMusic = this.audioBuffer.duration >= 8.0 && continuousActive >= Math.floor(winCount * 0.85);

    return this.audioBuffer.duration;
  }

  playFile(offset = this.fileOffset) {
    if (!this.audioBuffer) return;
    this.ensureContext();
    this._teardownFileSource();

    const clampedOffset = Math.max(0, Math.min(offset, this.audioBuffer.duration));
    const source = this.ctx.createBufferSource();
    source.buffer = this.audioBuffer;

    // Suave fade-in de 45 ms para evitar salto eléctrico al iniciar reproducción
    const fadeGain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    fadeGain.gain.setValueAtTime(0.001, now);
    fadeGain.gain.linearRampToValueAtTime(1.0, now + 0.045);

    // Rama de análisis amplificada para que FFT/espectro/YAMNet también reciban señal fuerte en audios bajos
    this.fileAnalysisGainNode = this.ctx.createGain();
    const effectiveAnalysisBoost = this.autoGainEnabled
      ? Math.min(24.0, Math.max(0.25, this.fileNormGain * this.lowAudioBoost))
      : Math.min(12.0, this.lowAudioBoost);
    this.fileAnalysisGainNode.gain.setValueAtTime(effectiveAnalysisBoost, now);

    // Rama de altavoces con refuerzo seguro moderado (para que el usuario escuche audios bajos sin dañar oídos)
    const speakerSafeGain = this.ctx.createGain();
    const safeBoost = Math.min(3.5, Math.max(0.85, Math.sqrt(Math.max(1, effectiveAnalysisBoost))));
    speakerSafeGain.gain.setValueAtTime(safeBoost, now);

    source.connect(fadeGain);
    fadeGain.connect(this.fileAnalysisGainNode);
    this.fileAnalysisGainNode.connect(this.analyser);

    fadeGain.connect(speakerSafeGain);
    speakerSafeGain.connect(this.outputGain);

    source.onended = () => {
      // Solo reaccionar si no fue detenido manualmente
      if (this.fileSource === source && this.isPlayingFile) {
        this.isPlayingFile = false;
        this.fileOffset = 0;
        if (typeof this.onFileEnded === "function") {
          this.onFileEnded();
        }
      }
    };

    this.fileSource = source;
    this.fileStartTime = this.ctx.currentTime - clampedOffset;
    this.fileOffset = clampedOffset;
    this.isPlayingFile = true;
    this.sourceMode = "file";
    this.fileWarmupUntil = performance.now() + 1250;
    this.prevInstantEnergy = 0;
    this.peakHold = 0;
    this.beatTimes = [];
    source.start(0, clampedOffset);
  }

  pauseFile() {
    if (!this.isPlayingFile || !this.ctx) return;
    this.fileOffset = this.getFilePosition();
    this.isPlayingFile = false;
    this._teardownFileSource();
  }

  stopFile(clearBuffer = false) {
    this.isPlayingFile = false;
    this.fileOffset = 0;
    this._teardownFileSource();
    if (clearBuffer) {
      this.audioBuffer = null;
      if (this.sourceMode === "file") {
        this.sourceMode = "none";
      }
    }
  }

  seekFile(seconds) {
    if (!this.audioBuffer) return;
    const wasPlaying = this.isPlayingFile;
    this.fileOffset = Math.max(0, Math.min(seconds, this.audioBuffer.duration));
    if (wasPlaying) {
      this.playFile(this.fileOffset);
    }
  }

  getFilePosition() {
    if (!this.audioBuffer) return 0;
    if (!this.isPlayingFile || !this.ctx) return this.fileOffset;
    return Math.min(this.audioBuffer.duration, this.ctx.currentTime - this.fileStartTime);
  }

  getFileDuration() {
    return this.audioBuffer ? this.audioBuffer.duration : 0;
  }

  _teardownFileSource() {
    if (this.fileAnalysisGainNode) {
      try {
        this.fileAnalysisGainNode.disconnect();
      } catch (_) {
        // Ignorar
      }
      this.fileAnalysisGainNode = null;
    }
    if (this.fileSource) {
      try {
        this.fileSource.onended = null;
        this.fileSource.stop();
        this.fileSource.disconnect();
      } catch (_) {
        // Ignorar si ya había terminado
      }
      this.fileSource = null;
    }
  }

  setLowAudioBoost(val) {
    this.lowAudioBoost = Math.max(0.5, Math.min(12.0, val));
    if (this.fileAnalysisGainNode && this.ctx) {
      const target = this.autoGainEnabled
        ? Math.min(24.0, Math.max(0.25, this.fileNormGain * this.lowAudioBoost))
        : Math.min(12.0, this.lowAudioBoost);
      this.fileAnalysisGainNode.gain.setValueAtTime(target, this.ctx.currentTime);
    }
  }

  setAutoGainEnabled(enabled) {
    this.autoGainEnabled = Boolean(enabled);
    this.setLowAudioBoost(this.lowAudioBoost);
  }

  /**
   * Reproduce sonidos de prueba sintetizados con Web Audio API
   * para probar susto, sorpresa, alegría, flojera, curiosidad y alerta.
   */
  playTestSound(type) {
    this.ensureContext();
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const connectOut = (node) => {
      node.connect(this.analyser);
      node.connect(this.outputGain);
    };

    if (this.isPlayingFile) {
      this.pauseFile();
    }
    this.sourceMode = "sfx";

    if (type === "thunder") {
      // Pico súbito de ruido + subgrave (Susto)
      this.activeSfxUntil = performance.now() + 1800;
      const bufSize = Math.floor(ctx.sampleRate * 1.4);
      const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const ch = noiseBuf.getChannelData(0);
      for (let i = 0; i < bufSize; i++) {
        ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.35));
      }

      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuf;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(2400, now);
      filter.frequency.exponentialRampToValueAtTime(160, now + 1.1);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(1.15, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.35);

      noise.connect(filter);
      filter.connect(g);
      connectOut(g);
      noise.start(now);

      // Subgrave de impacto
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(125, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.6);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.9, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc.connect(og);
      connectOut(og);
      osc.start(now);
      osc.stop(now + 0.7);
    } else if (type === "bell") {
      // Timbre agudo repentino (Sorpresa)
      this.activeSfxUntil = performance.now() + 1300;
      const freqs = [1180, 1770, 2360];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(f, now);
        const g = ctx.createGain();
        const amp = 0.42 / (idx + 1);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(amp, now + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0008, now + 1.1);
        osc.connect(g);
        connectOut(g);
        osc.start(now);
        osc.stop(now + 1.15);
      });
    } else if (type === "happy") {
      // Secuencia rítmica alegre (Alegría)
      this.activeSfxUntil = performance.now() + 4200;
      const notes = [523.25, 659.25, 783.99, 659.25, 880, 783.99, 1046.5, 783.99, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((freq, i) => {
        const t = now + i * 0.28;
        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, t);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.32, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

        osc.connect(g);
        connectOut(g);
        osc.start(t);
        osc.stop(t + 0.26);
      });
    } else if (type === "dance" || type === "dance_cumbia" || type === "dance_lofi" || type === "dance_techno") {
      // Banco musical para Baile con distintos géneros y BPM
      const presets = {
        dance: {
          bpm: 122,
          wave: "triangle",
          bass: [110, 110, 130.81, 146.83, 110, 110, 164.81, 146.83],
          lead: [440, 523.25, 659.25, 587.33, 440, 523.25, 783.99, 659.25],
          kickAmp: 0.50
        },
        dance_cumbia: {
          bpm: 104,
          wave: "triangle",
          bass: [98, 146.83, 130.81, 146.83, 98, 164.81, 146.83, 130.81],
          lead: [392, 493.88, 587.33, 493.88, 523.25, 659.25, 587.33, 493.88],
          kickAmp: 0.48
        },
        dance_lofi: {
          bpm: 86,
          wave: "sine",
          bass: [130.81, 130.81, 116.54, 116.54, 103.83, 103.83, 116.54, 130.81],
          lead: [523.25, 622.25, 783.99, 622.25, 466.16, 587.33, 698.46, 587.33],
          kickAmp: 0.38
        },
        dance_techno: {
          bpm: 132,
          wave: "sawtooth",
          bass: [82.41, 82.41, 98, 82.41, 110, 82.41, 98, 123.47],
          lead: [329.63, 440, 493.88, 659.25, 329.63, 440, 587.33, 659.25],
          kickAmp: 0.56
        }
      };
      const cfg = presets[type];
      this.activeSfxUntil = performance.now() + 5600;
      const beatSec = 60 / cfg.bpm;
      const beats = Math.floor(5.2 / beatSec);

      for (let i = 0; i < beats; i++) {
        const t = now + i * beatSec;

        const kick = ctx.createOscillator();
        kick.type = "sine";
        kick.frequency.setValueAtTime(135, t);
        kick.frequency.exponentialRampToValueAtTime(46, t + 0.14);
        const kg = ctx.createGain();
        kg.gain.setValueAtTime(cfg.kickAmp, t);
        kg.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
        kick.connect(kg);
        connectOut(kg);
        kick.start(t);
        kick.stop(t + 0.24);

        const bass = ctx.createOscillator();
        bass.type = "triangle";
        bass.frequency.setValueAtTime(cfg.bass[i % cfg.bass.length], t);
        const bg = ctx.createGain();
        bg.gain.setValueAtTime(0.001, t);
        bg.gain.linearRampToValueAtTime(0.24, t + 0.02);
        bg.gain.exponentialRampToValueAtTime(0.001, t + beatSec * 0.85);
        bass.connect(bg);
        connectOut(bg);
        bass.start(t);
        bass.stop(t + beatSec * 0.9);

        const lead = ctx.createOscillator();
        lead.type = cfg.wave;
        lead.frequency.setValueAtTime(cfg.lead[i % cfg.lead.length], t + beatSec * 0.5);
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = cfg.wave === "sawtooth" ? 1600 : 3200;
        const lg = ctx.createGain();
        lg.gain.setValueAtTime(0.001, t + beatSec * 0.5);
        lg.gain.linearRampToValueAtTime(0.16, t + beatSec * 0.53);
        lg.gain.exponentialRampToValueAtTime(0.001, t + beatSec * 0.95);
        lead.connect(filter);
        filter.connect(lg);
        connectOut(lg);
        lead.start(t + beatSec * 0.5);
        lead.stop(t + beatSec * 0.98);
      }
    } else if (type === "glass" || type === "slam") {
      // Otros sonidos de Susto: vidrio roto o golpe seco
      this.activeSfxUntil = performance.now() + 1200;
      const len = Math.floor(ctx.sampleRate * 0.75);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const decay = type === "slam" ? 0.08 : 0.22;
        d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * decay));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = type === "glass" ? "highpass" : "lowpass";
      filter.frequency.value = type === "glass" ? 2200 : 480;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(1.1, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
      src.connect(filter);
      filter.connect(g);
      connectOut(g);
      src.start(now);
    } else if (type === "clap" || type === "ping") {
      // Sorpresa: aplauso rápido o ping brillante
      this.activeSfxUntil = performance.now() + 1000;
      if (type === "clap") {
        [0, 0.14].forEach((off) => {
          const t = now + off;
          const len = Math.floor(ctx.sampleRate * 0.14);
          const buf = ctx.createBuffer(1, len, ctx.sampleRate);
          const d = buf.getChannelData(0);
          for (let i = 0; i < len; i++) {
            d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.03));
          }
          const src = ctx.createBufferSource();
          src.buffer = buf;
          const bp = ctx.createBiquadFilter();
          bp.type = "bandpass";
          bp.frequency.value = 1800;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.75, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
          src.connect(bp);
          bp.connect(g);
          connectOut(g);
          src.start(t);
        });
      } else {
        [1567.98, 2093].forEach((f, idx) => {
          const t = now + idx * 0.11;
          const osc = ctx.createOscillator();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, t);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(0.32, t + 0.01);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
          osc.connect(g);
          connectOut(g);
          osc.start(t);
          osc.stop(t + 0.48);
        });
      }
    } else if (type === "purr" || type === "chimes") {
      // Alegría: ronroneo felino o campanitas
      this.activeSfxUntil = performance.now() + 3400;
      if (type === "purr") {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(27, now);
        const lfo = ctx.createOscillator();
        lfo.frequency.setValueAtTime(1.2, now);
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 0.14;
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 240;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.35, now + 0.3);
        g.gain.exponentialRampToValueAtTime(0.001, now + 3.2);
        lfo.connect(lfoGain);
        lfoGain.connect(g.gain);
        osc.connect(filter);
        filter.connect(g);
        connectOut(g);
        osc.start(now);
        lfo.start(now);
        osc.stop(now + 3.3);
        lfo.stop(now + 3.3);
      } else {
        [783.99, 987.77, 1174.66, 1567.98, 1318.51, 1567.98].forEach((f, i) => {
          const t = now + i * 0.22;
          const osc = ctx.createOscillator();
          osc.type = "sine";
          osc.frequency.setValueAtTime(f, t);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(0.24, t + 0.02);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
          osc.connect(g);
          connectOut(g);
          osc.start(t);
          osc.stop(t + 0.58);
        });
      }
    } else if (type === "meow" || type === "drops") {
      // Curiosidad: maullido agudo o gotitas
      this.activeSfxUntil = performance.now() + 1800;
      if (type === "meow") {
        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(920, now + 0.18);
        osc.frequency.exponentialRampToValueAtTime(620, now + 0.52);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.26, now + 0.08);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
        osc.connect(g);
        connectOut(g);
        osc.start(now);
        osc.stop(now + 0.6);
      } else {
        [0, 0.35, 0.72, 1.15].forEach((off, idx) => {
          const t = now + off;
          const osc = ctx.createOscillator();
          osc.type = "sine";
          osc.frequency.setValueAtTime(880 + idx * 140, t);
          osc.frequency.exponentialRampToValueAtTime(1680 + idx * 140, t + 0.06);
          const g = ctx.createGain();
          g.gain.setValueAtTime(0.001, t);
          g.gain.linearRampToValueAtTime(0.20, t + 0.01);
          g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
          osc.connect(g);
          connectOut(g);
          osc.start(t);
          osc.stop(t + 0.16);
        });
      }
    } else if (type === "siren") {
      // Alerta: sirena continua oscilante
      this.activeSfxUntil = performance.now() + 2500;
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(380, now);
      osc.frequency.linearRampToValueAtTime(680, now + 0.6);
      osc.frequency.linearRampToValueAtTime(360, now + 1.2);
      osc.frequency.linearRampToValueAtTime(680, now + 1.8);
      osc.frequency.linearRampToValueAtTime(360, now + 2.3);
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 1100;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.32, now + 0.08);
      g.gain.setValueAtTime(0.30, now + 2.0);
      g.gain.exponentialRampToValueAtTime(0.001, now + 2.4);
      osc.connect(filter);
      filter.connect(g);
      connectOut(g);
      osc.start(now);
      osc.stop(now + 2.45);
    } else if (type === "clock") {
      // Flojera: reloj lento tic-tac relajante
      this.activeSfxUntil = performance.now() + 4200;
      for (let i = 0; i < 6; i++) {
        const t = now + i * 0.65;
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(i % 2 === 0 ? 740 : 580, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.08, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
        osc.connect(g);
        connectOut(g);
        osc.start(t);
        osc.stop(t + 0.06);
      }
    } else if (type === "lullaby") {
      // Lluvia suave y constante (Flojera / Calma)
      this.activeSfxUntil = performance.now() + 5000;
      const len = Math.floor(ctx.sampleRate * 4.8);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.96 * b0 + white * 0.04;
        data[i] = b0 * 0.45;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 650;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.8);
      g.gain.setValueAtTime(0.18, now + 3.6);
      g.gain.exponentialRampToValueAtTime(0.001, now + 4.8);

      src.connect(filter);
      filter.connect(g);
      connectOut(g);
      src.start(now);
    } else if (type === "chirp") {
      // Gorjeo agudo juguetón (Curiosidad)
      this.activeSfxUntil = performance.now() + 1600;
      [0, 0.26, 0.62].forEach((offset, idx) => {
        const t = now + offset;
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(1400 + idx * 180, t);
        osc.frequency.exponentialRampToValueAtTime(2400 + idx * 200, t + 0.09);
        osc.frequency.exponentialRampToValueAtTime(1600, t + 0.16);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.22, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

        osc.connect(g);
        connectOut(g);
        osc.start(t);
        osc.stop(t + 0.2);
      });
    } else if (type === "alarm") {
      // Bocina grave sostenida (Alerta / Fastidio)
      this.activeSfxUntil = performance.now() + 2100;
      [0, 0.45, 0.9, 1.35].forEach((offset) => {
        const t = now + offset;
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(165, t);

        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 700;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.45, t + 0.03);
        g.gain.setValueAtTime(0.42, t + 0.26);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);

        osc.connect(filter);
        filter.connect(g);
        connectOut(g);
        osc.start(t);
        osc.stop(t + 0.36);
      });
    } else if (type === "speech_sim") {
      // Voz simulada moderada (banda media 180-550 Hz con pausas silábicas -> Curiosidad / Atento)
      this.activeSfxUntil = performance.now() + 2400;
      const syllables = [
        { t: 0.0, d: 0.28, f: 210 },
        { t: 0.34, d: 0.22, f: 260 },
        { t: 0.70, d: 0.32, f: 230 },
        { t: 1.15, d: 0.25, f: 290 },
        { t: 1.52, d: 0.35, f: 220 },
        { t: 1.98, d: 0.26, f: 245 }
      ];
      syllables.forEach((s) => {
        const st = now + s.t;
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(s.f, st);
        osc.frequency.linearRampToValueAtTime(s.f * 1.12, st + s.d * 0.5);
        osc.frequency.linearRampToValueAtTime(s.f * 0.92, st + s.d);

        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 650;
        bp.Q.value = 1.4;

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, st);
        g.gain.linearRampToValueAtTime(0.18, st + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, st + s.d);

        osc.connect(bp);
        bp.connect(g);
        connectOut(g);
        osc.start(st);
        osc.stop(st + s.d + 0.02);
      });
    }
  }

  /**
   * Ejecuta la secuencia exacta del diagrama Audio Pet:
   * Silence -> Speech -> Music -> Clap
   */
  playDemoSequence(onPhaseChange = null) {
    this.stopDemoSequence();
    this.stopMic();
    this.stopFile(false);
    this.ensureContext();
    this.sourceMode = "sfx";

    if (onPhaseChange) onPhaseChange("1/4 Silencio (Low energy → Dormido)");

    this.demoTimers.push(
      setTimeout(() => {
        if (onPhaseChange) onPhaseChange("2/4 Voz / Speech (Medium energy → Atento)");
        this.playTestSound("speech_sim");
      }, 2400)
    );

    this.demoTimers.push(
      setTimeout(() => {
        if (onPhaseChange) onPhaseChange("3/4 Música (Beat detected → Baile)");
        this.playTestSound("dance");
      }, 5000)
    );

    this.demoTimers.push(
      setTimeout(() => {
        if (onPhaseChange) onPhaseChange("4/4 Aplauso / Clap (Peak → Sorpresa)");
        this.playTestSound("clap");
      }, 9400)
    );

    this.demoTimers.push(
      setTimeout(() => {
        if (onPhaseChange) onPhaseChange(null);
      }, 11000)
    );
  }

  stopDemoSequence() {
    this.demoTimers.forEach((id) => clearTimeout(id));
    this.demoTimers = [];
  }

  /**
   * Analiza el frame actual de audio y retorna métricas de energía, picos y frecuencias.
   */
  analyze(nowMs) {
    if (this.sourceMode === "sfx" && nowMs > this.activeSfxUntil && !this.isPlayingFile && !this.micStream) {
      // Mantener modo sfx hasta que caiga el nivel
    }

    if (!this.analyser || !this.timeData || !this.freqData) {
      return this._emptyMetrics();
    }

    this.analyser.getFloatTimeDomainData(this.timeData);
    this.analyser.getByteFrequencyData(this.freqData);

    // 1. RMS (Energía real de la señal) y pico de muestra
    let sumSq = 0;
    let samplePeak = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      const v = this.timeData[i];
      sumSq += v * v;
      const absV = Math.abs(v);
      if (absV > samplePeak) samplePeak = absV;
    }
    const rawRms = Math.sqrt(sumSq / this.timeData.length);

    // Calibración de ruido ambiente (cuando el usuario la solicita)
    if (this.calibratingUntil > 0) {
      if (nowMs <= this.calibratingUntil) {
        this.calibrationSamples.push(rawRms);
      } else {
        this.calibratingUntil = 0;
        if (this.calibrationSamples.length > 0) {
          const avgNoise =
            this.calibrationSamples.reduce((a, b) => a + b, 0) / this.calibrationSamples.length;
          this.noiseFloor = Math.min(0.12, avgNoise * 1.15);
          if (typeof this.onCalibrationDone === "function") {
            this.onCalibrationDone(this.noiseFloor);
          }
        }
      }
    }

    // Piso automático de ruido ambiente para micrófonos sensibles (como celulares):
    // sigue lentamente la base estacionaria de la habitación para que el silencio/ruido de fondo no dispare baile
    if (this.sourceMode === "mic") {
      if (rawRms < this.micAmbientFloor) {
        this.micAmbientFloor = this.micAmbientFloor * 0.90 + rawRms * 0.10;
      } else if (rawRms < this.micAmbientFloor * 2.2) {
        this.micAmbientFloor = this.micAmbientFloor * 0.992 + rawRms * 0.008;
      }
      this.micAmbientFloor = Math.min(0.14, Math.max(0.004, this.micAmbientFloor));
    }

    const activeFloor =
      this.sourceMode === "mic" ? Math.max(this.noiseFloor, this.micAmbientFloor * 1.25) : 0;
    const effectiveRms =
      this.sourceMode === "mic" ? Math.max(0, rawRms - activeFloor) : rawRms;

    // AGC adaptativo en tiempo real (solo amplifica señales claramente por encima del ruido ambiente)
    if (this.sourceMode === "mic") {
      if (effectiveRms > 0.016) {
        const agcAlpha = effectiveRms > this.micActiveRms ? 0.08 : 0.015;
        this.micActiveRms = this.micActiveRms * (1 - agcAlpha) + effectiveRms * agcAlpha;
      }
      const targetAgc = this.autoGainEnabled
        ? Math.min(3.8, Math.max(0.55, 0.13 / Math.max(0.026, this.micActiveRms)))
        : 1.0;
      this.micAgcGain = this.micAgcGain * 0.94 + targetAgc * 0.06;
      this.autoGainFactor = this.micAgcGain * this.lowAudioBoost;
    } else if (this.sourceMode === "file") {
      // fileAnalysisGainNode ya preamplifica el archivo a ~0.15 RMS; solo ajuste fino suave
      if (this.autoGainEnabled && effectiveRms > 0.004) {
        const alpha = effectiveRms > this.activeRmsTracker ? 0.05 : 0.012;
        this.activeRmsTracker = this.activeRmsTracker * (1 - alpha) + effectiveRms * alpha;
      }
      const fineAgc = this.autoGainEnabled
        ? Math.min(1.45, Math.max(0.70, 0.15 / Math.max(0.04, this.activeRmsTracker)))
        : 1.0;
      this.autoGainFactor = fineAgc;
    } else {
      this.autoGainFactor = this.lowAudioBoost;
    }

    const sourceNorm =
      this.sourceMode === "file"
        ? this.autoGainFactor
        : this.sourceMode === "mic"
          ? this.micAgcGain * this.lowAudioBoost
          : this.lowAudioBoost;
    // La sensibilidad extra es para micrófonos débiles; los archivos ya vienen normalizados
    const activeSens = this.sourceMode === "file" ? 1.15 : this.sensitivity;
    const rawScaled = effectiveRms * activeSens * 2.0 * sourceNorm;
    // Compresión suave (soft-knee) para que música fuerte no sature en 100%
    const instantEnergy = Math.min(1.05, rawScaled / (1 + rawScaled * 0.42));

    const inFileWarmup = this.sourceMode === "file" && nowMs < this.fileWarmupUntil;

    // Suavizado rápido para lectura visual
    this.smoothedEnergy = this.smoothedEnergy * 0.68 + instantEnergy * 0.32;

    // Media móvil lenta para umbral adaptativo (se adapta rápido al arrancar archivo)
    const avgRate = inFileWarmup ? 0.25 : instantEnergy > this.slowAvgEnergy ? 0.06 : 0.025;
    this.slowAvgEnergy = this.slowAvgEnergy * (1 - avgRate) + instantEnergy * avgRate;

    const dynamicThreshold = Math.min(0.92, Math.max(0.10, this.slowAvgEnergy + this.peakSensitivity));
    const delta = instantEnergy - this.prevInstantEnergy;
    this.prevInstantEnergy = instantEnergy;

    // 2. Detección de picos repentinos (onset)
    let isPeak = false;
    let peakIntensity = 0;
    const cooldownOk = nowMs - this.lastPeakTime > 180;

    if (!inFileWarmup && cooldownOk && instantEnergy > dynamicThreshold && delta > this.peakSensitivity * 0.38) {
      isPeak = true;
      this.lastPeakTime = nowMs;
      this.peakTimestamps.push(nowMs);
      peakIntensity = Math.min(1, (instantEnergy - dynamicThreshold) / 0.42 + delta * 1.15);
    }

    // Limpiar picos mayores a 60s
    while (this.peakTimestamps.length > 0 && nowMs - this.peakTimestamps[0] > 60000) {
      this.peakTimestamps.shift();
    }

    // Peak hold con caída gradual
    if (instantEnergy > this.peakHold) {
      this.peakHold = instantEnergy;
    } else {
      this.peakHold = Math.max(0, this.peakHold - 0.008);
    }

    // 3. Bandas de frecuencia (Graves, Medios, Agudos) y centroide espectral
    const nyquist = this.ctx.sampleRate / 2;
    const binCount = this.freqData.length;
    const binHz = nyquist / binCount;

    let bassSum = 0, bassCount = 0;
    let midSum = 0, midCount = 0;
    let highSum = 0, highCount = 0;
    let weightedFreqSum = 0;
    let totalMag = 0;

    // Métricas para detección de música (planitud espectral + flujo rítmico)
    let logFlatSum = 0;
    let arithFlatSum = 0;
    let flatBins = 0;
    let musicalFlux = 0;
    let maxBinMag = 0;

    for (let i = 0; i < binCount; i++) {
      const hz = i * binHz;
      const rawNorm = this.freqData[i] / 255;
      const mag = rawNorm * Math.min(1.6, this.sensitivity * 0.85);
      weightedFreqSum += hz * mag;
      totalMag += mag;

      if (hz >= 50 && hz <= 3500) {
        const prev = this.prevSpectrum ? this.prevSpectrum[i] : 0;
        const diff = rawNorm - prev;
        if (diff > 0) {
          // Dar mayor peso al flujo rítmico en graves/medios-graves (bombo/bajo/caja)
          const weight = hz < 300 ? 1.6 : 1.0;
          musicalFlux += diff * weight;
        }
      }
      if (this.prevSpectrum) {
        this.prevSpectrum[i] = rawNorm;
      }

      if (hz >= 80 && hz <= 5000) {
        const safeMag = rawNorm + 1e-4;
        logFlatSum += Math.log(safeMag);
        arithFlatSum += safeMag;
        if (rawNorm > maxBinMag) maxBinMag = rawNorm;
        flatBins++;
      }

      if (hz < 250) {
        bassSum += mag;
        bassCount++;
      } else if (hz < 2000) {
        midSum += mag;
        midCount++;
      } else if (hz < 9000) {
        highSum += mag;
        highCount++;
      }
    }

    const bass = Math.min(1, bassCount ? bassSum / bassCount : 0);
    const mid = Math.min(1, midCount ? midSum / midCount : 0);
    const high = Math.min(1, highCount ? highSum / highCount : 0);
    const centroidHz = totalMag > 0.01 ? weightedFreqSum / totalMag : 0;
    const centroid = Math.min(1, centroidHz / 4500);

    // 3b. Detector de Música de Alta Precisión (Tonalidad + Regularidad del Beat)
    const meanFlat = flatBins > 0 ? arithFlatSum / flatBins : 0;
    const geomFlat = flatBins > 0 ? Math.exp(logFlatSum / flatBins) : 0;
    const spectralFlatness = meanFlat > 0.002 ? Math.min(1, geomFlat / meanFlat) : 1;
    const harmonicPeakiness = meanFlat > 0.004 ? Math.min(1, (maxBinMag / meanFlat) / 8.5) : 0;
    const tonality = Math.max(0, Math.min(1, (1 - spectralFlatness * 1.45) * 0.65 + harmonicPeakiness * 0.35));

    // Detección de pulsos rítmicos (beats) por flujo espectral
    const normFlux = musicalFlux / Math.max(1, flatBins * 0.25);
    this.fluxAvg = this.fluxAvg * 0.86 + normFlux * 0.14;
    let isBeat = false;
    if (
      instantEnergy > 0.105 &&
      normFlux > Math.max(0.036, this.fluxAvg * 1.35) &&
      nowMs - this.lastBeatTime > 250
    ) {
      isBeat = true;
      this.lastBeatTime = nowMs;
      this.beatTimes.push(nowMs);
    }
    while (this.beatTimes.length > 0 && nowMs - this.beatTimes[0] > 5200) {
      this.beatTimes.shift();
    }

    // Calcular regularidad de intervalos entre beats (IOI) y BPM (exige >= 5 beats para no confundir clics aleatorios)
    let ioiRhythmScore = 0;
    let bpm = 0;
    if (this.beatTimes.length >= 5) {
      const intervals = [];
      for (let i = 1; i < this.beatTimes.length; i++) {
        const ioi = (this.beatTimes[i] - this.beatTimes[i - 1]) / 1000;
        if (ioi >= 0.25 && ioi <= 1.15) {
          intervals.push(ioi);
        }
      }
      if (intervals.length >= 4) {
        const meanIoi = intervals.reduce((a, b) => a + b, 0) / intervals.length;
        const variance =
          intervals.reduce((a, b) => a + (b - meanIoi) * (b - meanIoi), 0) / intervals.length;
        const cv = Math.sqrt(variance) / (meanIoi || 1); // Coeficiente de variación
        if (cv < 0.25) {
          ioiRhythmScore = Math.max(0, Math.min(1, 1 - cv / 0.25));
          bpm = Math.round(60 / meanIoi);
        }
      }
    }

    // Autocorrelación de envolvente + continuidad + tonalidad promedio (funciona incluso con eco de sala/micrófono)
    const envPoint = bass * 0.45 + mid * 0.40 + normFlux * 0.6;
    this.envHistory.push(envPoint);
    if (this.envHistory.length > 150) this.envHistory.shift();

    this.tonalityHistory.push(tonality);
    if (this.tonalityHistory.length > 60) this.tonalityHistory.shift();

    this.activeHistory.push(instantEnergy > 0.08 ? 1 : 0);
    if (this.activeHistory.length > 90) this.activeHistory.shift();

    const activeRatio =
      this.activeHistory.length > 0
        ? this.activeHistory.reduce((a, b) => a + b, 0) / this.activeHistory.length
        : 0;
    const avgTonality =
      this.tonalityHistory.length > 0
        ? this.tonalityHistory.reduce((a, b) => a + b, 0) / this.tonalityHistory.length
        : tonality;

    this.autoCounter++;
    if (this.autoCounter % 4 === 0 && this.envHistory.length >= 90) {
      const N = this.envHistory.length;
      const meanEnv = this.envHistory.reduce((a, b) => a + b, 0) / N;
      let varEnv = 0;
      for (let i = 0; i < N; i++) {
        const d = this.envHistory[i] - meanEnv;
        varEnv += d * d;
      }
      let bestCorr = 0;
      let bestLag = 0;
      const envStd = Math.sqrt(varEnv / N);
      this.envModulationCV = meanEnv > 0.008 ? envStd / meanEnv : 0;
      if (varEnv > 2e-4 && this.envModulationCV >= 0.12) {
        const minLag = 18; // ~200 BPM
        const maxLag = Math.min(64, Math.floor(N * 0.55)); // ~56 BPM
        for (let lag = minLag; lag <= maxLag; lag++) {
          let num = 0;
          let denA = 0;
          let denB = 0;
          for (let i = lag; i < N; i++) {
            const a = this.envHistory[i] - meanEnv;
            const b = this.envHistory[i - lag] - meanEnv;
            num += a * b;
            denA += a * a;
            denB += b * b;
          }
          const corr = denA > 0 && denB > 0 ? num / Math.sqrt(denA * denB) : 0;
          if (corr > bestCorr) {
            bestCorr = corr;
            bestLag = lag;
          }
        }
      }
      this.autoRhythmScore =
        this.envModulationCV >= 0.12 && bestCorr > 0.36
          ? Math.min(1, (bestCorr - 0.28) / 0.44)
          : 0;
      if (bestLag > 0 && bestCorr > 0.36 && this.envModulationCV >= 0.12) {
        const fps = 1 / Math.max(0.008, this.avgFrameDt || 1 / 60);
        this.autoBpm = Math.round((60 * fps) / bestLag);
      }
    }

    const rhythmScore = Math.max(ioiRhythmScore, this.autoRhythmScore);
    if (!bpm && this.autoBpm >= 55 && this.autoBpm <= 200) {
      bpm = this.autoBpm;
    }

    // Confianza combinada de música:
    // Exige ritmo periódico real, modulación dinámica de envolvente (no ruido estático) y picos armónicos
    const balancedSpectrum = mid > 0.06 && (bass > 0.05 || high > 0.04);
    const hasMusicalDynamics = this.envModulationCV >= 0.12 || ioiRhythmScore >= 0.40;
    const hasHarmonicPeaks = harmonicPeakiness >= 0.18 || avgTonality >= 0.54;

    let instantMusicScore = 0;
    if (instantEnergy > 0.09 && spectralFlatness < 0.50 && balancedSpectrum) {
      if (rhythmScore >= 0.34 && hasMusicalDynamics && hasHarmonicPeaks) {
        instantMusicScore = Math.min(1, rhythmScore * 0.48 + avgTonality * 0.34 + activeRatio * 0.18);
      } else {
        // Ruido ambiente estacionario o murmullo sin ritmo claro: límite bajo para no activar baile
        instantMusicScore = Math.min(0.20, rhythmScore * 0.22 + avgTonality * 0.16);
      }
    }

    const musicAlpha = instantMusicScore > this.musicConfidence ? 0.15 : activeRatio < 0.35 ? 0.16 : 0.035;
    this.musicConfidence = this.musicConfidence * (1 - musicAlpha) + instantMusicScore * musicAlpha;
    if (bpm > 0 && this.musicConfidence > 0.25) {
      this.estimatedBpm = this.estimatedBpm ? Math.round(this.estimatedBpm * 0.8 + bpm * 0.2) : bpm;
    } else if (this.musicConfidence < 0.18) {
      this.estimatedBpm = 0;
    }

    // 4. Registrar en historial para gráfica de energía y picos
    this.history.push({
      energy: Math.min(1, this.smoothedEnergy),
      threshold: Math.min(1, dynamicThreshold),
      peak: isPeak
    });
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }

    const dtAnalyzeSec = this.lastAnalyzeMs ? Math.min(0.1, Math.max(0.005, (nowMs - this.lastAnalyzeMs) / 1000)) : 1 / 60;
    this.avgFrameDt = this.avgFrameDt * 0.9 + dtAnalyzeSec * 0.1;
    this.lastAnalyzeMs = nowMs;
    const frameSize = this.analyser.fftSize;
    const sampleRate = this.ctx.sampleRate;
    const hopSize = Math.max(128, Math.round(sampleRate * dtAnalyzeSec));

    return {
      active: instantEnergy > 0.025 || this.isPlayingFile || this.sourceMode === "mic",
      energy: Math.min(1, this.smoothedEnergy),
      instantEnergy: Math.min(1, instantEnergy),
      rawEnergy: sumSq,
      rawRms,
      frameSize,
      hopSize,
      sampleRate,
      waveform: this.timeData,
      samplePeak: Math.min(1, samplePeak * this.sensitivity),
      peakHold: Math.min(1, this.peakHold),
      dynamicThreshold: Math.min(1, dynamicThreshold),
      isPeak,
      peakIntensity,
      delta,
      fileIsMusic: this.sourceMode === "file" && this.fileIsMusic,
      suppressStartle: inFileWarmup,
      peaksPerMinute: this.peakTimestamps.length,
      bass,
      mid,
      high,
      centroid,
      tonality,
      spectralFlatness,
      rhythmScore,
      isBeat,
      bpm: this.estimatedBpm,
      musicConfidence: this.musicConfidence,
      appliedGain:
        this.sourceMode === "file"
          ? (this.fileAnalysisGainNode ? this.fileAnalysisGainNode.gain.value : this.fileNormGain) * this.autoGainFactor
          : this.sourceMode === "mic"
            ? this.micBoost * this.micAgcGain * this.lowAudioBoost
            : this.lowAudioBoost,
      spectrum: this.freqData,
      history: this.history
    };
  }

  async decodeAudioArrayBuffer(arrayBuffer) {
    this.ensureContext();
    return this.ctx.decodeAudioData(arrayBuffer);
  }

  /**
   * Devuelve una ventana mono Float32Array reciente (ej. 1.0 s) para clasificación IA.
   */
  getRecentPCM(seconds = 1.0) {
    if (!this.ctx) return null;

    if (this.isPlayingFile && this.audioBuffer) {
      const sr = this.audioBuffer.sampleRate;
      const winLen = Math.min(this.audioBuffer.length, Math.floor(sr * seconds));
      const endIdx = Math.min(this.audioBuffer.length, Math.floor(this.getFilePosition() * sr));
      const startIdx = Math.max(0, endIdx - winLen);
      const ch0 = this.audioBuffer.getChannelData(0);
      return {
        samples: ch0.slice(startIdx, endIdx),
        sampleRate: sr
      };
    }

    if (!this.pcmRing) return null;
    const sr = this.ctx.sampleRate;
    const count = Math.min(this.pcmRing.length, Math.floor(sr * seconds));
    const out = new Float32Array(count);
    const total = this.pcmRing.length;
    let readIdx = (this.pcmWriteIdx - count + total) % total;
    for (let i = 0; i < count; i++) {
      out[i] = this.pcmRing[readIdx];
      readIdx = (readIdx + 1) % total;
    }
    return { samples: out, sampleRate: sr };
  }

  _emptyMetrics() {
    return {
      active: false,
      energy: 0,
      instantEnergy: 0,
      rawEnergy: 0,
      rawRms: 0,
      frameSize: 1024,
      hopSize: 800,
      sampleRate: 48000,
      waveform: null,
      samplePeak: 0,
      peakHold: 0,
      dynamicThreshold: 0.2,
      isPeak: false,
      peakIntensity: 0,
      delta: 0,
      fileIsMusic: false,
      suppressStartle: false,
      peaksPerMinute: 0,
      bass: 0,
      mid: 0,
      high: 0,
      centroid: 0,
      tonality: 0,
      spectralFlatness: 1,
      rhythmScore: 0,
      isBeat: false,
      bpm: 0,
      musicConfidence: 0,
      appliedGain: 1.0,
      spectrum: null,
      history: this.history
    };
  }
}

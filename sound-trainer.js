/**
 * Entrenador local por carpetas / bancos de sonido (ESC-50, Freesound, audios propios):
 * - Extrae huellas acústicas de 20 dimensiones directamente en el navegador.
 * - Entrena un clasificador k-NN estandarizado con validación cruzada (LOO-CV).
 * - Persiste en localStorage y permite exportar/importar el modelo entrenado en JSON.
 */
class SoundBankTrainer {
  constructor() {
    this.emotions = ["baile", "susto", "sorpresa", "alegria", "curiosidad", "alerta", "flojera"];
    this.samples = {
      baile: [],
      susto: [],
      sorpresa: [],
      alegria: [],
      curiosidad: [],
      alerta: [],
      flojera: []
    };

    this.model = null; // { means, stds, items: [{ emotion, vec }], accuracy, sampleCount }
    this.lastPrediction = null;
    this.lastPredictedAt = 0;
    this.storageKey = "nekosense_trained_bank_v1";

    this.pathKeywords = {
      baile: [
        "baile", "dance", "disco", "music", "musica", "song", "cancion",
        "beat", "ritmo", "pop", "rock", "electronic", "salsa", "funk", "hiphop"
      ],
      susto: [
        "susto", "scare", "thunder", "explosion", "gun", "scream", "dog",
        "bark", "bang", "crash", "glass", "breaking", "firework", "trueno"
      ],
      sorpresa: [
        "sorpresa", "surprise", "bell", "doorbell", "clap", "knock", "whistle",
        "snap", "chime", "ring", "timbre", "aplauso"
      ],
      alegria: [
        "alegria", "happy", "joy", "laugh", "purr", "ronroneo", "risa"
      ],
      curiosidad: [
        "curiosidad", "curious", "bird", "chirp", "cat", "meow", "voice",
        "speech", "typing", "mouse", "cricket", "water_drops", "footsteps",
        "pajaro", "maullido"
      ],
      alerta: [
        "alerta", "alert", "siren", "horn", "car_horn", "vacuum", "drill",
        "engine", "alarm", "saw", "traffic", "bocina", "sirena"
      ],
      flojera: [
        "flojera", "sleep", "rain", "wind", "sea", "waves", "snor", "clock",
        "tick", "ambient", "lullaby", "calm", "lluvia", "siesta"
      ]
    };
  }

  inferEmotionFromFile(file) {
    const rawPath = ((file.webkitRelativePath || "") + "/" + (file.name || "")).toLowerCase();
    // 1. Coincidencia exacta de carpeta con el nombre de la emoción
    const parts = rawPath.split(/[\\/]/);
    for (const part of parts) {
      if (this.emotions.includes(part)) return part;
    }
    // 2. Coincidencia por palabras clave (ESC-50 / Freesound / nombres descriptivos)
    for (const emo of this.emotions) {
      for (const kw of this.pathKeywords[emo]) {
        if (rawPath.includes(kw)) return emo;
      }
    }
    return null;
  }

  async addFilesToEmotion(emotion, fileList, decodeAudioFn) {
    if (!this.emotions.includes(emotion)) return { added: 0, skipped: 0 };
    let added = 0;
    let skipped = 0;

    for (const file of Array.from(fileList)) {
      if (!file.type.startsWith("audio/") && !/\.(wav|mp3|ogg|flac|m4a|aac|opus|webm|mp4)$/i.test(file.name)) {
        skipped++;
        continue;
      }
      try {
        const arrayBuf = await file.arrayBuffer();
        const audioBuf = await decodeAudioFn(arrayBuf);
        const pcm = this._mixToMono(audioBuf);
        const vec = this.extractFeatures(pcm, audioBuf.sampleRate);
        this.samples[emotion].push({ name: file.name, vec });
        added++;
      } catch (_) {
        skipped++;
      }
    }
    return { added, skipped };
  }

  async addFolderFiles(fileList, decodeAudioFn) {
    const counts = { added: 0, unmatched: 0, skipped: 0 };
    for (const file of Array.from(fileList)) {
      if (!file.type.startsWith("audio/") && !/\.(wav|mp3|ogg|flac|m4a|aac|opus|webm|mp4)$/i.test(file.name)) {
        counts.skipped++;
        continue;
      }
      const emo = this.inferEmotionFromFile(file);
      if (!emo) {
        counts.unmatched++;
        continue;
      }
      const res = await this.addFilesToEmotion(emo, [file], decodeAudioFn);
      counts.added += res.added;
      counts.skipped += res.skipped;
    }
    return counts;
  }

  getCounts() {
    const out = {};
    for (const emo of this.emotions) {
      out[emo] = this.samples[emo].length;
    }
    return out;
  }

  getActiveClassCount() {
    return this.emotions.filter((e) => this.samples[e].length > 0).length;
  }

  clearAll() {
    for (const emo of this.emotions) {
      this.samples[emo] = [];
    }
    this.model = null;
    this.lastPrediction = null;
    try {
      localStorage.removeItem(this.storageKey);
    } catch (_) {
      // Ignorar si localStorage no está disponible
    }
  }

  /**
   * Genera un banco base integrado de 28 muestras sintéticas (4 por emoción)
   * para entrenar al gato en 1 clic sin necesitar archivos externos.
   */
  loadBuiltInBank() {
    const sr = 16000;
    const len = sr * 2; // 2 segundos por muestra

    const makeClip = (fn) => {
      const a = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        a[i] = fn(i / sr, i);
      }
      return a;
    };

    const presets = {
      baile: [
        (t) => {
          const b = t % 0.50;
          return Math.exp(-b * 14) * Math.sin(2 * Math.PI * 110 * b) * 0.52 + Math.sin(2 * Math.PI * 440 * t) * 0.18;
        },
        (t) => {
          const b = t % 0.57;
          return Math.exp(-b * 13) * Math.sin(2 * Math.PI * 98 * b) * 0.50 + Math.sin(2 * Math.PI * 392 * t) * 0.18;
        },
        (t) => {
          const b = t % 0.46;
          return Math.exp(-b * 15) * Math.sin(2 * Math.PI * 116 * b) * 0.54 + Math.sin(2 * Math.PI * 523 * t) * 0.17;
        },
        (t) => {
          const b = t % 0.62;
          return Math.exp(-b * 12) * Math.sin(2 * Math.PI * 104 * b) * 0.48 + Math.sin(2 * Math.PI * 466 * t) * 0.19;
        }
      ],
      susto: [
        (t) => (t < 0.7 ? (Math.random() * 2 - 1) * Math.exp(-t * 5.5) * 0.95 : 0),
        (t) => (t < 0.6 ? (Math.random() * 2 - 1) * Math.exp(-t * 6.5) * 0.90 : 0),
        (t) => (t < 0.8 ? (Math.random() * 2 - 1) * Math.exp(-t * 4.8) * 0.92 : 0),
        (t) => (t < 0.5 ? (Math.random() * 2 - 1) * Math.exp(-t * 7.2) * 0.96 : 0)
      ],
      sorpresa: [
        (t) => Math.sin(2 * Math.PI * 1240 * t) * Math.exp(-t * 4.0) * 0.46,
        (t) => Math.sin(2 * Math.PI * 1480 * t) * Math.exp(-t * 4.5) * 0.44,
        (t) => Math.sin(2 * Math.PI * 1680 * t) * Math.exp(-t * 5.0) * 0.42,
        (t) => Math.sin(2 * Math.PI * 1360 * t) * Math.exp(-t * 4.2) * 0.45
      ],
      alegria: [
        (t) => Math.sin(2 * Math.PI * (523 + Math.floor(t * 4) * 90) * t) * 0.24,
        (t) => Math.sin(2 * Math.PI * (587 + Math.floor(t * 4) * 100) * t) * 0.25,
        (t) => Math.sin(2 * Math.PI * (659 + Math.floor(t * 3) * 110) * t) * 0.23,
        (t) => Math.sin(2 * Math.PI * (494 + Math.floor(t * 4) * 95) * t) * 0.24
      ],
      curiosidad: [
        (t) => Math.sin(2 * Math.PI * (1500 + 500 * Math.sin(2 * Math.PI * 5 * t)) * t) * 0.20 * (t % 0.6 < 0.25 ? 1 : 0),
        (t) => Math.sin(2 * Math.PI * (1700 + 550 * Math.sin(2 * Math.PI * 6 * t)) * t) * 0.21 * (t % 0.55 < 0.25 ? 1 : 0),
        (t) => Math.sin(2 * Math.PI * (1400 + 480 * Math.sin(2 * Math.PI * 4.5 * t)) * t) * 0.19 * (t % 0.65 < 0.28 ? 1 : 0),
        (t) => Math.sin(2 * Math.PI * (1600 + 520 * Math.sin(2 * Math.PI * 5.5 * t)) * t) * 0.20 * (t % 0.58 < 0.24 ? 1 : 0)
      ],
      alerta: [
        (t) => (Math.sin(2 * Math.PI * 170 * t) + 0.55 * Math.sin(2 * Math.PI * 340 * t)) * 0.48,
        (t) => (Math.sin(2 * Math.PI * 150 * t) + 0.60 * Math.sin(2 * Math.PI * 300 * t)) * 0.50,
        (t) => (Math.sin(2 * Math.PI * 185 * t) + 0.50 * Math.sin(2 * Math.PI * 370 * t)) * 0.46,
        (t) => (Math.sin(2 * Math.PI * 160 * t) + 0.58 * Math.sin(2 * Math.PI * 320 * t)) * 0.49
      ],
      flojera: [
        (t) => (Math.random() * 2 - 1) * 0.045,
        (t) => (Math.random() * 2 - 1) * 0.055,
        (t) => (Math.random() * 2 - 1) * 0.040,
        (t) => (Math.random() * 2 - 1) * 0.050
      ]
    };

    for (const emo of this.emotions) {
      const fns = presets[emo] || [];
      fns.forEach((fn, idx) => {
        const vec = this.extractFeatures(makeClip(fn), sr);
        this.samples[emo].push({ name: `base_${emo}_${idx + 1}.synth`, vec });
      });
    }

    return this.train();
  }

  /**
   * Entrena el modelo k-NN estandarizado sobre las muestras cargadas.
   */
  train() {
    const allItems = [];
    for (const emo of this.emotions) {
      for (const s of this.samples[emo]) {
        allItems.push({ emotion: emo, vec: s.vec });
      }
    }

    const activeClasses = this.getActiveClassCount();
    if (activeClasses < 2 || allItems.length < 2) {
      throw new Error("Necesitas audios en al menos 2 emociones para entrenar.");
    }

    const dim = allItems[0].vec.length;
    const means = new Array(dim).fill(0);
    const stds = new Array(dim).fill(0);

    for (const item of allItems) {
      for (let d = 0; d < dim; d++) means[d] += item.vec[d];
    }
    for (let d = 0; d < dim; d++) means[d] /= allItems.length;

    for (const item of allItems) {
      for (let d = 0; d < dim; d++) {
        const diff = item.vec[d] - means[d];
        stds[d] += diff * diff;
      }
    }
    for (let d = 0; d < dim; d++) {
      stds[d] = Math.sqrt(stds[d] / allItems.length) || 1;
    }

    const standardizedItems = allItems.map((item) => ({
      emotion: item.emotion,
      vec: item.vec.map((v, d) => (v - means[d]) / stds[d])
    }));

    // Validación cruzada Leave-One-Out para medir precisión real
    let correct = 0;
    for (let i = 0; i < standardizedItems.length; i++) {
      const target = standardizedItems[i];
      const pred = this._knnPredict(target.vec, standardizedItems, i);
      if (pred && pred.emotion === target.emotion) {
        correct++;
      }
    }
    const accuracy = standardizedItems.length > 0 ? correct / standardizedItems.length : 0;

    this.model = {
      version: 1,
      means,
      stds,
      items: standardizedItems,
      accuracy,
      sampleCount: standardizedItems.length,
      classCounts: this.getCounts()
    };

    this.saveToStorage();
    return this.model;
  }

  predict(pcm, sampleRate, nowMs) {
    if (!this.model || !pcm || pcm.length < 1024) return null;
    if (nowMs - this.lastPredictedAt < 220) {
      return this.lastPrediction;
    }
    this.lastPredictedAt = nowMs;

    const rawVec = this.extractFeatures(pcm, sampleRate);
    // Si está en silencio casi total, no forzar etiqueta del banco
    if (rawVec[0] < 0.012) {
      this.lastPrediction = null;
      return null;
    }

    const zVec = rawVec.map((v, d) => (v - this.model.means[d]) / this.model.stds[d]);
    this.lastPrediction = this._knnPredict(zVec, this.model.items, -1);
    return this.lastPrediction;
  }

  _knnPredict(zVec, items, skipIndex) {
    const dists = [];
    for (let i = 0; i < items.length; i++) {
      if (i === skipIndex) continue;
      const other = items[i].vec;
      let sumSq = 0;
      for (let d = 0; d < zVec.length; d++) {
        const diff = zVec[d] - other[d];
        sumSq += diff * diff;
      }
      dists.push({ emotion: items[i].emotion, dist: Math.sqrt(sumSq / zVec.length) });
    }

    if (dists.length === 0) return null;
    dists.sort((a, b) => a.dist - b.dist);

    const k = Math.min(3, dists.length);
    const votes = {};
    let totalWeight = 0;
    for (let i = 0; i < k; i++) {
      const w = 1 / (dists[i].dist * dists[i].dist + 0.03);
      votes[dists[i].emotion] = (votes[dists[i].emotion] || 0) + w;
      totalWeight += w;
    }

    let bestEmotion = null;
    let bestWeight = 0;
    for (const [emo, w] of Object.entries(votes)) {
      if (w > bestWeight) {
        bestWeight = w;
        bestEmotion = emo;
      }
    }

    const confidence = totalWeight > 0 ? bestWeight / totalWeight : 0;
    return {
      emotion: bestEmotion,
      confidence,
      nearestDist: dists[0].dist
    };
  }

  exportJSON() {
    if (!this.model) return null;
    return JSON.stringify(this.model, null, 2);
  }

  importJSON(jsonText) {
    const parsed = JSON.parse(jsonText);
    if (!parsed || !Array.isArray(parsed.means) || !Array.isArray(parsed.stds) || !Array.isArray(parsed.items)) {
      throw new Error("Archivo de modelo inválido.");
    }
    this.model = parsed;
    this.saveToStorage();
    return this.model;
  }

  saveToStorage() {
    if (!this.model) return;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.model));
    } catch (_) {
      // Ignorar si excede cuota
    }
  }

  loadFromStorage() {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items) && parsed.items.length >= 2) {
        this.model = parsed;
        return this.model;
      }
    } catch (_) {
      // Ignorar errores de lectura
    }
    return null;
  }

  _mixToMono(audioBuffer) {
    const len = audioBuffer.length;
    const chCount = audioBuffer.numberOfChannels;
    if (chCount === 1) return audioBuffer.getChannelData(0);
    const mono = new Float32Array(len);
    for (let c = 0; c < chCount; c++) {
      const ch = audioBuffer.getChannelData(c);
      for (let i = 0; i < len; i++) {
        mono[i] += ch[i] / chCount;
      }
    }
    return mono;
  }

  /**
   * Extrae un vector de 20 características acústicas de un clip PCM mono.
   */
  extractFeatures(pcm, sampleRate) {
    const fftSize = 512;
    const maxSamples = Math.min(pcm.length, sampleRate * 5); // Analizar hasta 5 segundos representativos
    const step = Math.max(fftSize, Math.floor((maxSamples - fftSize) / 14));

    const frameRms = [];
    let zcrSum = 0;
    let centroidSum = 0;
    let flatnessSum = 0;
    const bandSums = new Array(12).fill(0);
    let frames = 0;

    // Límites de 12 bandas logarítmicas (80 Hz -> 8000 Hz)
    const minFreq = 80;
    const maxFreq = Math.min(8000, sampleRate / 2);
    const bandEdges = [];
    for (let b = 0; b <= 12; b++) {
      bandEdges.push(minFreq * Math.pow(maxFreq / minFreq, b / 12));
    }

    const re = new Float32Array(fftSize);
    const im = new Float32Array(fftSize);

    for (let pos = 0; pos + fftSize <= maxSamples; pos += step) {
      let sumSq = 0;
      let crossings = 0;
      for (let i = 0; i < fftSize; i++) {
        const s = pcm[pos + i];
        sumSq += s * s;
        if (i > 0 && ((s >= 0 && pcm[pos + i - 1] < 0) || (s < 0 && pcm[pos + i - 1] >= 0))) {
          crossings++;
        }
        // Ventana Hann
        const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
        re[i] = s * win;
        im[i] = 0;
      }

      const rms = Math.sqrt(sumSq / fftSize);
      frameRms.push(rms);
      zcrSum += crossings / fftSize;

      this._fft(re, im);

      const half = fftSize / 2;
      const binHz = sampleRate / fftSize;
      let magSum = 0;
      let weightedFreq = 0;
      let logMagSum = 0;
      const frameBands = new Array(12).fill(0);

      for (let k = 1; k < half; k++) {
        const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]) + 1e-9;
        const hz = k * binHz;
        magSum += mag;
        weightedFreq += hz * mag;
        logMagSum += Math.log(mag);

        for (let b = 0; b < 12; b++) {
          if (hz >= bandEdges[b] && hz < bandEdges[b + 1]) {
            frameBands[b] += mag;
            break;
          }
        }
      }

      const bandTotal = frameBands.reduce((a, b) => a + b, 0) + 1e-9;
      for (let b = 0; b < 12; b++) {
        bandSums[b] += frameBands[b] / bandTotal;
      }

      const centroid = magSum > 0 ? (weightedFreq / magSum) / maxFreq : 0;
      const geomMean = Math.exp(logMagSum / (half - 1));
      const arithMean = magSum / (half - 1);
      const flatness = arithMean > 0 ? Math.min(1, geomMean / arithMean) : 0;

      centroidSum += centroid;
      flatnessSum += flatness;
      frames++;
    }

    if (frames === 0) return new Array(20).fill(0);

    let rmsMean = 0;
    let rmsMax = 0;
    let maxAttack = 0;
    for (let i = 0; i < frameRms.length; i++) {
      rmsMean += frameRms[i];
      if (frameRms[i] > rmsMax) rmsMax = frameRms[i];
      if (i > 0) {
        const jump = frameRms[i] - frameRms[i - 1];
        if (jump > maxAttack) maxAttack = jump;
      }
    }
    rmsMean /= frameRms.length;

    let rmsVar = 0;
    for (let i = 0; i < frameRms.length; i++) {
      const d = frameRms[i] - rmsMean;
      rmsVar += d * d;
    }
    const rmsStd = Math.sqrt(rmsVar / frameRms.length);
    const crest = rmsMax / (rmsMean + 1e-4);

    const vec = [
      rmsMean,
      rmsMax,
      Math.min(10, crest),
      maxAttack,
      rmsStd / (rmsMean + 1e-4),
      zcrSum / frames,
      centroidSum / frames,
      flatnessSum / frames
    ];
    for (let b = 0; b < 12; b++) {
      vec.push(bandSums[b] / frames);
    }
    return vec;
  }

  _fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const wlenRe = Math.cos(ang);
      const wlenIm = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let wRe = 1;
        let wIm = 0;
        for (let j = 0; j < len / 2; j++) {
          const uRe = re[i + j];
          const uIm = im[i + j];
          const vRe = re[i + j + len / 2] * wRe - im[i + j + len / 2] * wIm;
          const vIm = re[i + j + len / 2] * wIm + im[i + j + len / 2] * wRe;
          re[i + j] = uRe + vRe;
          im[i + j] = uIm + vIm;
          re[i + j + len / 2] = uRe - vRe;
          im[i + j + len / 2] = uIm - vIm;
          const nextWRe = wRe * wlenRe - wIm * wlenIm;
          wIm = wRe * wlenIm + wIm * wlenRe;
          wRe = nextWRe;
        }
      }
    }
  }
}

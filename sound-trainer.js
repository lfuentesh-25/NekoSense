/**
 * Entrenador automático de "Gato Musical" (k-NN local en el navegador):
 * - El usuario selecciona una carpeta con canciones.
 * - Extrae huellas acústicas de 20 dimensiones del tramo central de cada canción.
 * - Las combina con una base integrada (voz, aplausos/golpes, ambiente suave, alerta)
 *   para distinguir música real de otros sonidos y guarda el modelo en localStorage.
 */
class SoundBankTrainer {
  constructor() {
    this.emotions = ["baile", "susto", "curiosidad", "alegria", "flojera"];
    this.samples = { baile: [], susto: [], curiosidad: [], alegria: [], flojera: [] };
    this.model = null;
    this.lastPrediction = null;
    this.lastPredictedAt = 0;
    this.storageKey = "nekosense_music_trainer_v2";
  }

  clearAll() {
    for (const emo of this.emotions) this.samples[emo] = [];
    this.model = null;
    this.lastPrediction = null;
    try { localStorage.removeItem(this.storageKey); } catch (_) {}
  }

  /**
   * Entrena automáticamente con una carpeta (o lista) de archivos de música.
   */
  async trainWithMusicFolder(fileList, decodeAudioFn, onProgress = null) {
    this.clearAll();
    this._addBaselineNonMusic();

    const audioFiles = Array.from(fileList).filter(
      (f) => f.type.startsWith("audio/") || /\.(wav|mp3|ogg|flac|m4a|aac|opus|webm|mp4)$/i.test(f.name)
    );
    const maxFiles = Math.min(audioFiles.length, 30);
    let added = 0;
    let skipped = 0;

    for (let i = 0; i < maxFiles; i++) {
      const file = audioFiles[i];
      if (onProgress) onProgress(i + 1, maxFiles, file.name);
      try {
        const buf = await file.arrayBuffer();
        const audioBuf = await decodeAudioFn(buf);
        const pcm = this._mixToMono(audioBuf);
        // Tomar hasta 2 fragmentos representativos (centro y 25%) para evitar intros silenciosas
        const sr = audioBuf.sampleRate;
        const winLen = Math.min(pcm.length, sr * 5);
        const offsets = pcm.length > sr * 12
          ? [Math.floor(pcm.length * 0.25), Math.floor(pcm.length * 0.5)]
          : [Math.max(0, Math.floor((pcm.length - winLen) / 2))];

        for (const off of offsets) {
          const slice = pcm.subarray(off, Math.min(pcm.length, off + winLen));
          const vec = this.extractFeatures(slice, sr);
          this.samples.baile.push({ name: file.name, vec });
        }
        added++;
      } catch (_) {
        skipped++;
      }
    }

    if (added === 0) {
      throw new Error("No se pudieron leer archivos de audio válidos en esa carpeta.");
    }

    const model = this.train();
    return { added, skipped, accuracy: model.accuracy, sampleCount: model.sampleCount };
  }

  _addBaselineNonMusic() {
    const sr = 16000;
    const len = sr * 2;
    const makeClip = (fn) => {
      const a = new Float32Array(len);
      for (let i = 0; i < len; i++) a[i] = fn(i / sr, i);
      return a;
    };

    const baseline = {
      susto: [
        (t) => (t > 0.3 && t < 0.45 ? (Math.random() * 2 - 1) * Math.exp(-(t - 0.3) * 28) * 0.95 : 0.005),
        (t) => (t > 0.6 && t < 0.72 ? (Math.random() * 2 - 1) * Math.exp(-(t - 0.6) * 35) * 0.9 : 0.004),
        (t) => ((t % 0.9) < 0.08 ? (Math.random() * 2 - 1) * 0.85 : 0.005)
      ],
      curiosidad: [
        (t) => ((t % 0.7) < 0.42 ? Math.sin(2 * Math.PI * (190 + Math.sin(t * 9) * 55) * t) * 0.24 : 0.008),
        (t) => ((t % 0.55) < 0.3 ? (Math.sin(2 * Math.PI * 240 * t) + Math.sin(2 * Math.PI * 480 * t) * 0.5) * 0.16 : 0.006),
        (t) => (Math.sin(2 * Math.PI * (1400 + Math.sin(t * 14) * 300) * t) * 0.14 * ((t % 0.5) < 0.2 ? 1 : 0.1))
      ],
      alegria: [
        (t) => (Math.sin(2 * Math.PI * 523 * t) + Math.sin(2 * Math.PI * 659 * t) * 0.6) * 0.25,
        (t) => Math.sin(2 * Math.PI * 392 * t) * 0.22 * (0.6 + 0.4 * Math.sin(t * 6))
      ],
      flojera: [
        (t) => (Math.random() * 2 - 1) * 0.04,
        (t) => Math.sin(2 * Math.PI * 95 * t) * 0.03 + (Math.random() * 2 - 1) * 0.025
      ]
    };

    for (const [emo, fns] of Object.entries(baseline)) {
      fns.forEach((fn, idx) => {
        const vec = this.extractFeatures(makeClip(fn), sr);
        this.samples[emo].push({ name: `base_${emo}_${idx}`, vec });
      });
    }
  }

  train() {
    const allItems = [];
    for (const emo of this.emotions) {
      for (const s of this.samples[emo]) allItems.push({ emotion: emo, vec: s.vec });
    }
    if (allItems.length < 4) throw new Error("Faltan muestras para entrenar.");

    const dims = allItems[0].vec.length;
    const means = new Array(dims).fill(0);
    const stds = new Array(dims).fill(0);

    for (const it of allItems) {
      for (let d = 0; d < dims; d++) means[d] += it.vec[d];
    }
    for (let d = 0; d < dims; d++) means[d] /= allItems.length;

    for (const it of allItems) {
      for (let d = 0; d < dims; d++) {
        const diff = it.vec[d] - means[d];
        stds[d] += diff * diff;
      }
    }
    for (let d = 0; d < dims; d++) stds[d] = Math.sqrt(stds[d] / allItems.length) || 1;

    const items = allItems.map((it) => ({
      emotion: it.emotion,
      vec: it.vec.map((v, d) => (v - means[d]) / stds[d])
    }));

    let correct = 0;
    for (let i = 0; i < items.length; i++) {
      const pred = this._knnPredict(items[i].vec, items, i);
      if (pred.emotion === items[i].emotion) correct++;
    }

    this.model = {
      means,
      stds,
      items,
      accuracy: items.length > 0 ? correct / items.length : 0,
      sampleCount: items.length,
      musicCount: this.samples.baile.length,
      trainedAt: new Date().toISOString()
    };
    this.saveToStorage();
    return this.model;
  }

  predict(pcm, sampleRate, nowMs) {
    if (!this.model || !pcm || pcm.length < 1024) return this.lastPrediction;
    if (nowMs - this.lastPredictedAt < 280) return this.lastPrediction;
    this.lastPredictedAt = nowMs;

    const rawVec = this.extractFeatures(pcm, sampleRate);
    const zVec = rawVec.map((v, d) => (v - this.model.means[d]) / (this.model.stds[d] || 1));
    this.lastPrediction = this._knnPredict(zVec, this.model.items, -1);
    return this.lastPrediction;
  }

  _knnPredict(zVec, items, skipIndex) {
    const dists = [];
    for (let i = 0; i < items.length; i++) {
      if (i === skipIndex) continue;
      let sumSq = 0;
      const v = items[i].vec;
      for (let d = 0; d < zVec.length; d++) {
        const diff = zVec[d] - v[d];
        sumSq += diff * diff;
      }
      dists.push({ emotion: items[i].emotion, dist: Math.sqrt(sumSq) });
    }
    dists.sort((a, b) => a.dist - b.dist);

    const k = Math.min(5, dists.length);
    const votes = {};
    let totalW = 0;
    for (let i = 0; i < k; i++) {
      const w = 1 / (dists[i].dist + 0.25);
      votes[dists[i].emotion] = (votes[dists[i].emotion] || 0) + w;
      totalW += w;
    }

    let bestEmo = null;
    let bestScore = 0;
    for (const [emo, w] of Object.entries(votes)) {
      if (w > bestScore) { bestScore = w; bestEmo = emo; }
    }
    return { emotion: bestEmo, confidence: totalW > 0 ? bestScore / totalW : 0 };
  }

  saveToStorage() {
    try {
      if (this.model) localStorage.setItem(this.storageKey, JSON.stringify(this.model));
    } catch (_) {}
  }

  loadFromStorage() {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed?.items?.length) return false;
      this.model = parsed;
      return true;
    } catch (_) {
      return false;
    }
  }

  _mixToMono(audioBuffer) {
    const ch0 = audioBuffer.getChannelData(0);
    if (audioBuffer.numberOfChannels === 1) return ch0;
    const ch1 = audioBuffer.getChannelData(1);
    const mono = new Float32Array(ch0.length);
    for (let i = 0; i < ch0.length; i++) mono[i] = 0.5 * (ch0[i] + ch1[i]);
    return mono;
  }

  extractFeatures(pcm, sampleRate) {
    const fftSize = 512;
    const maxSamples = Math.min(pcm.length, sampleRate * 5);
    const step = Math.max(fftSize, Math.floor(Math.max(1, maxSamples - fftSize) / 14));

    const frameRms = [];
    let zcrSum = 0, centroidSum = 0, flatnessSum = 0;
    const bandSums = new Array(12).fill(0);
    let frames = 0;

    const minFreq = 80;
    const maxFreq = Math.min(8000, sampleRate / 2);
    const bandEdges = [];
    for (let b = 0; b <= 12; b++) bandEdges.push(minFreq * Math.pow(maxFreq / minFreq, b / 12));

    const re = new Float32Array(fftSize);
    const im = new Float32Array(fftSize);

    for (let pos = 0; pos + fftSize <= maxSamples; pos += step) {
      let sumSq = 0, crossings = 0;
      for (let i = 0; i < fftSize; i++) {
        const s = pcm[pos + i];
        sumSq += s * s;
        if (i > 0 && ((s >= 0 && pcm[pos + i - 1] < 0) || (s < 0 && pcm[pos + i - 1] >= 0))) crossings++;
        const win = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
        re[i] = s * win;
        im[i] = 0;
      }
      frameRms.push(Math.sqrt(sumSq / fftSize));
      zcrSum += crossings / fftSize;
      this._fft(re, im);

      const half = fftSize / 2;
      const binHz = sampleRate / fftSize;
      let magSum = 0, weightedFreq = 0, logMagSum = 0;
      const frameBands = new Array(12).fill(0);

      for (let k = 1; k < half; k++) {
        const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]) + 1e-9;
        const hz = k * binHz;
        magSum += mag;
        weightedFreq += hz * mag;
        logMagSum += Math.log(mag);
        for (let b = 0; b < 12; b++) {
          if (hz >= bandEdges[b] && hz < bandEdges[b + 1]) { frameBands[b] += mag; break; }
        }
      }
      const bandTotal = frameBands.reduce((a, b) => a + b, 0) + 1e-9;
      for (let b = 0; b < 12; b++) bandSums[b] += frameBands[b] / bandTotal;

      const centroid = magSum > 0 ? (weightedFreq / magSum) / maxFreq : 0;
      const geomMean = Math.exp(logMagSum / (half - 1));
      const arithMean = magSum / (half - 1);
      centroidSum += centroid;
      flatnessSum += arithMean > 0 ? Math.min(1, geomMean / arithMean) : 0;
      frames++;
    }

    if (frames === 0) return new Array(20).fill(0);
    let rmsMean = 0, rmsMax = 0, maxAttack = 0;
    for (let i = 0; i < frameRms.length; i++) {
      rmsMean += frameRms[i];
      if (frameRms[i] > rmsMax) rmsMax = frameRms[i];
      if (i > 0 && frameRms[i] - frameRms[i - 1] > maxAttack) maxAttack = frameRms[i] - frameRms[i - 1];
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
      rmsMean, rmsMax, Math.min(10, crest), maxAttack, rmsStd / (rmsMean + 1e-4),
      zcrSum / frames, centroidSum / frames, flatnessSum / frames
    ];
    for (let b = 0; b < 12; b++) vec.push(bandSums[b] / frames);
    return vec;
  }

  _fft(re, im) {
    const n = re.length;
    let j = 0;
    for (let i = 0; i < n; i++) {
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
      let m = n >> 1;
      while (m >= 1 && j >= m) { j -= m; m >>= 1; }
      j += m;
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const step = (-2 * Math.PI) / size;
      for (let i = 0; i < n; i += size) {
        for (let k = 0; k < half; k++) {
          const angle = k * step;
          const wr = Math.cos(angle), wi = Math.sin(angle);
          const tr = wr * re[i + k + half] - wi * im[i + k + half];
          const ti = wr * im[i + k + half] + wi * re[i + k + half];
          re[i + k + half] = re[i + k] - tr;
          im[i + k + half] = im[i + k] - ti;
          re[i + k] += tr;
          im[i + k] += ti;
        }
      }
    }
  }
}

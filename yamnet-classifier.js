/**
 * Clasificador semántico de sonidos usando MediaPipe AudioClassifier + YAMNet (AudioSet 521 clases).
 * Se carga bajo demanda desde CDN cuando el usuario activa la IA.
 */
class YamnetAudioClassifier {
  constructor() {
    this.classifier = null;
    this.enabled = false;
    this.loading = false;
    this.lastResult = null;
    this.lastClassifiedAt = 0;

    // Mapeo de categorías de AudioSet -> emociones del gato
    this.emotionRules = [
      {
        emotion: "susto",
        keywords: [
          "thunder", "explosion", "gunshot", "fireworks", "shatter", "glass",
          "bang", "slam", "crash", "scream", "shout", "bark", "growl", "roar",
          "boom", "gunfire", "smash"
        ]
      },
      {
        emotion: "sorpresa",
        keywords: [
          "doorbell", "bell", "ringtone", "knock", "clap", "applause",
          "finger snapping", "whistle", "alarm clock", "ding", "chime",
          "telephone", "pop", "snap", "cough", "sneeze"
        ]
      },
      {
        emotion: "baile",
        keywords: [
          "music", "dance", "disco", "electronic", "pop", "rock", "hip hop",
          "funk", "techno", "house", "salsa", "reggae", "jazz", "drum",
          "beatboxing", "singing", "song", "guitar", "piano", "ukulele",
          "violin", "flute", "saxophone", "trumpet", "orchestra", "synthesizer",
          "bass guitar", "musical instrument"
        ]
      },
      {
        emotion: "alegria",
        keywords: [
          "laughter", "giggle", "chuckle", "purr", "belly laugh", "snicker",
          "happy", "cheering"
        ]
      },
      {
        emotion: "curiosidad",
        keywords: [
          "bird", "chirp", "tweet", "meow", "cat", "speech", "whisper",
          "typing", "keyboard", "water tap", "faucet", "rustle", "cricket",
          "frog", "footsteps", "keys", "zipper", "mouse"
        ]
      },
      {
        emotion: "alerta",
        keywords: [
          "siren", "car horn", "honk", "vacuum", "hair dryer", "drill",
          "sawing", "engine", "motorcycle", "truck", "traffic", "buzzer",
          "alarm", "air horn", "chainsaw", "blender"
        ]
      },
      {
        emotion: "flojera",
        keywords: [
          "rain", "stream", "ocean", "waves", "wind", "white noise",
          "pink noise", "snoring", "lullaby", "tick", "clock", "waterfall",
          "silence", "breathing", "ambient"
        ]
      }
    ];
  }

  async load() {
    if (this.classifier) {
      this.enabled = true;
      return;
    }
    this.loading = true;
    try {
      const mp = await import(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio/audio_bundle.mjs"
      );
      const audioFileset = await mp.FilesetResolver.forAudioTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio/wasm"
      );
      this.classifier = await mp.AudioClassifier.createFromOptions(audioFileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite"
        },
        maxResults: 5,
        scoreThreshold: 0.12
      });
      this.enabled = true;
    } finally {
      this.loading = false;
    }
  }

  disable() {
    this.enabled = false;
    this.lastResult = null;
  }

  mapCategoryToEmotion(categoryName) {
    const lower = (categoryName || "").toLowerCase();
    for (const rule of this.emotionRules) {
      for (const kw of rule.keywords) {
        if (lower.includes(kw)) {
          return rule.emotion;
        }
      }
    }
    return null;
  }

  /**
   * Clasifica una ventana PCM Float32Array mono (ideal ~1 segundo).
   */
  classify(pcmSamples, sampleRate, nowMs) {
    if (!this.enabled || !this.classifier || !pcmSamples || pcmSamples.length < 2048) {
      return this.lastResult;
    }

    // Ejecutar YAMNet cada ~380 ms para mantener 60 FPS fluidos en el canvas
    if (nowMs - this.lastClassifiedAt < 380) {
      return this.lastResult;
    }
    this.lastClassifiedAt = nowMs;

    try {
      const results = this.classifier.classify(pcmSamples, sampleRate);
      if (!results || results.length === 0) return this.lastResult;

      // Tomar la última ventana clasificada
      const latest = results[results.length - 1];
      const categories = latest?.classifications?.[0]?.categories || [];

      const emotionScores = {
        baile: 0,
        susto: 0,
        sorpresa: 0,
        alegria: 0,
        curiosidad: 0,
        alerta: 0,
        flojera: 0
      };

      const mappedCategories = categories.map((cat) => {
        const name = cat.displayName || cat.categoryName || "Desconocido";
        const mapped = this.mapCategoryToEmotion(name);
        if (mapped) {
          emotionScores[mapped] += cat.score;
        }
        return {
          name,
          score: cat.score,
          emotion: mapped
        };
      });

      let bestEmotion = null;
      let bestScore = 0;
      for (const [emo, sc] of Object.entries(emotionScores)) {
        if (sc > bestScore) {
          bestScore = sc;
          bestEmotion = emo;
        }
      }

      this.lastResult = {
        categories: mappedCategories,
        bestEmotion: bestScore >= 0.16 ? bestEmotion : null,
        bestScore,
        musicScore: emotionScores.baile,
        topLabel: mappedCategories[0] ? mappedCategories[0].name : null
      };
    } catch (err) {
      console.warn("Error clasificando con YAMNet:", err);
    }

    return this.lastResult;
  }
}

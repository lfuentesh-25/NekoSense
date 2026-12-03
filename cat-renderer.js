/**
 * Renderizador del Gato Digital y Visualizadores de Energía/Picos.
 */
function lerp(a, b, t) {
  return a + (b - a) * Math.min(1, t);
}

class CatRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");

    // Estado visual interpolado para movimientos orgánicos y suaves
    this.pose = {
      headTilt: 0,
      headY: 0,
      bodyY: 0,
      backArch: 0,
      earLeftAngle: 0,
      earRightAngle: 0,
      earPin: 0,       // 0 = erguidas, 1 = aplastadas ("airplane ears")
      eyeOpen: 1,
      pupilSize: 0.45, // 0.25 = rendija, 1.0 = dilatada
      happyEyes: 0,    // 0..1 arcos felices
      mouthMode: "normal",
      tailWagSpeed: 1.8,
      tailHeight: 0.4,
      tailFluff: 0,    // 0 = normal, 1 = erizada
      furSpike: 0,
      blush: 0.15,
      shakeX: 0,
      danceSwayX: 0,
      danceLean: 0,
      leftPawLift: 0,
      rightPawLift: 0
    };

    this.tailPhase = 0;
    this.breathPhase = 0;
    this.blinkTimer = 3.0;
    this.isBlinking = false;
    this.blinkProgress = 0;
    this.particles = [];
    this.lastParticleAt = 0;
    this.lastEmotion = "calma";
    this.yawnTimer = 0;
  }

  spawnParticle(text, color, xOffset = 0, yOffset = 0) {
    const cx = this.canvas.width * 0.5;
    const cy = this.canvas.height * 0.42;
    this.particles.push({
      text,
      color,
      x: cx + xOffset + (Math.random() - 0.5) * 40,
      y: cy + yOffset,
      vx: (Math.random() - 0.5) * 24,
      vy: -38 - Math.random() * 25,
      life: 1.0,
      scale: 0.9 + Math.random() * 0.35
    });
  }

  updateAndDraw(catState, audioMetrics, dtSec, nowMs) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const dt = Math.min(0.06, Math.max(0.001, dtSec));

    this.breathPhase += dt * (catState.emotion === "flojera" ? 1.4 : 2.6 + catState.arousal * 2.2);

    // Parpadeo natural
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0 && !this.isBlinking) {
      this.isBlinking = true;
      this.blinkProgress = 0;
      this.blinkTimer = catState.emotion === "flojera" ? 1.8 + Math.random() * 2 : 2.5 + Math.random() * 3.5;
    }
    let blinkFactor = 1;
    if (this.isBlinking) {
      this.blinkProgress += dt * 7.5;
      blinkFactor = Math.abs(Math.cos(this.blinkProgress * Math.PI));
      if (this.blinkProgress >= 1) {
        this.isBlinking = false;
        blinkFactor = 1;
      }
    }

    // Bostezo ocasional en flojera
    if (catState.emotion === "flojera") {
      this.yawnTimer += dt;
    } else {
      this.yawnTimer = 0;
    }
    const isYawning = catState.emotion === "flojera" && (this.yawnTimer % 7.5) > 5.8;

    // Objetivos de pose según emoción
    let target = {
      headTilt: 0,
      headY: 0,
      bodyY: 0,
      backArch: 0,
      earPin: 0,
      eyeOpen: 1,
      pupilSize: 0.42,
      happyEyes: 0,
      tailWagSpeed: 1.8,
      tailHeight: 0.4,
      tailFluff: 0,
      furSpike: 0,
      blush: 0.15,
      shakeAmp: 0,
      danceSwayX: 0,
      danceLean: 0,
      leftPawLift: 0,
      rightPawLift: 0
    };

    const e = catState.emotion;
    const beat = catState.beatPulse;
    const dp = catState.dancePhase || 0;

    if (e === "baile") {
      // ¡Baile expresivo al ritmo de la música! Balanceo amplio + salto al beat + patitas alternadas
      const sway = Math.sin(dp);
      const bounce = Math.abs(Math.sin(dp));
      target.danceSwayX = sway * 34;
      target.danceLean = sway * 0.18;
      target.bodyY = -bounce * 24 - beat * 12;
      target.headY = -bounce * 12 - beat * 6;
      target.headTilt = sway * 0.25;
      target.earPin = -0.10 + bounce * 0.10;
      target.eyeOpen = 1.02;
      target.pupilSize = 0.80;
      target.happyEyes = bounce > 0.72 ? 0.92 : 0.25;
      target.tailWagSpeed = 7.5 + (catState.bpm ? catState.bpm / 40 : 2.5);
      target.tailHeight = 0.98;
      target.blush = 0.78;
      target.leftPawLift = Math.max(0, sway) * 48 + beat * 10;
      target.rightPawLift = Math.max(0, -sway) * 48 + beat * 10;
    } else if (e === "susto") {
      target.bodyY = -36 - catState.startle * 18;
      target.headY = -12;
      target.backArch = 1.0;
      target.earPin = 0.95;
      target.eyeOpen = 1.22;
      target.pupilSize = 0.95;
      target.tailWagSpeed = 9.0;
      target.tailHeight = 0.95;
      target.tailFluff = 1.0;
      target.furSpike = 1.0;
      target.shakeAmp = 5.5 * catState.startle;
      target.blush = 0.05;
    } else if (e === "sorpresa") {
      target.bodyY = -12 - beat * 12;
      target.headY = -8;
      target.headTilt = 0.06;
      target.backArch = 0.25;
      target.earPin = -0.18; // Orejas bien paradas hacia adelante
      target.eyeOpen = 1.18;
      target.pupilSize = 0.88;
      target.tailWagSpeed = 4.2;
      target.tailHeight = 0.78;
      target.tailFluff = 0.25;
      target.furSpike = 0.2;
    } else if (e === "alegria") {
      target.bodyY = -beat * 14;
      target.headY = -beat * 6;
      target.headTilt = Math.sin(this.breathPhase * 0.9) * 0.12;
      target.earPin = -0.05;
      target.eyeOpen = 0.95;
      target.pupilSize = 0.72;
      target.happyEyes = beat > 0.35 || catState.valence > 0.78 ? 0.95 : 0.45;
      target.tailWagSpeed = 5.2 + audioMetrics.energy * 3;
      target.tailHeight = 0.92;
      target.blush = 0.65;
    } else if (e === "curiosidad") {
      target.headTilt = 0.26 * Math.sin(this.breathPhase * 0.35 >= 0 ? 1 : -1);
      target.headY = -4;
      target.earPin = -0.12;
      target.eyeOpen = 1.08;
      target.pupilSize = 0.76;
      target.tailWagSpeed = 2.6;
      target.tailHeight = 0.68;
      target.blush = 0.22;
    } else if (e === "alerta") {
      target.bodyY = 4;
      target.headY = 5;
      target.earPin = 0.82;
      target.eyeOpen = 0.68;
      target.pupilSize = 0.28;
      target.tailWagSpeed = 7.5;
      target.tailHeight = 0.22;
      target.tailFluff = 0.35;
      target.furSpike = 0.35;
      target.blush = 0;
    } else if (e === "flojera") {
      target.bodyY = 18;
      target.headY = 16;
      target.headTilt = 0.07;
      target.earPin = 0.22;
      target.eyeOpen = isYawning ? 0.15 : 0.28;
      target.pupilSize = 0.35;
      target.tailWagSpeed = 0.7;
      target.tailHeight = 0.08;
      target.blush = 0.28;
    } else {
      // Calma
      target.bodyY = 4;
      target.eyeOpen = 0.94;
      target.pupilSize = 0.44 + audioMetrics.energy * 0.2;
      target.tailWagSpeed = 1.6;
      target.tailHeight = 0.38;
    }

    // Reacción instantánea de orejas al sonido agudo o rebote al bailar
    const earTwitch =
      e === "baile"
        ? Math.sin((catState.dancePhase || 0) * 2) * 0.20
        : audioMetrics.high > 0.2
          ? Math.sin(nowMs * 0.03) * 0.14
          : 0;

    // Interpolación suave
    const speed = e === "susto" || e === "sorpresa" ? dt * 16 : dt * 7;
    this.pose.headTilt = lerp(this.pose.headTilt, target.headTilt, speed);
    this.pose.headY = lerp(this.pose.headY, target.headY, speed);
    this.pose.bodyY = lerp(this.pose.bodyY, target.bodyY, speed);
    this.pose.backArch = lerp(this.pose.backArch, target.backArch, speed);
    this.pose.earPin = lerp(this.pose.earPin, target.earPin, speed);
    this.pose.earLeftAngle = earTwitch;
    this.pose.earRightAngle = -earTwitch * 0.7;
    this.pose.eyeOpen = lerp(this.pose.eyeOpen, target.eyeOpen * blinkFactor, dt * 14);
    this.pose.pupilSize = lerp(this.pose.pupilSize, target.pupilSize, dt * 8);
    this.pose.happyEyes = lerp(this.pose.happyEyes, target.happyEyes, dt * 6);
    this.pose.tailWagSpeed = lerp(this.pose.tailWagSpeed, target.tailWagSpeed, dt * 5);
    this.pose.tailHeight = lerp(this.pose.tailHeight, target.tailHeight, dt * 6);
    this.pose.tailFluff = lerp(this.pose.tailFluff, target.tailFluff, dt * 10);
    this.pose.furSpike = lerp(this.pose.furSpike, target.furSpike, dt * 10);
    this.pose.blush = lerp(this.pose.blush, target.blush, dt * 5);
    this.pose.shakeX = (Math.random() - 0.5) * 2 * target.shakeAmp;
    this.pose.danceSwayX = lerp(this.pose.danceSwayX, target.danceSwayX, dt * 12);
    this.pose.danceLean = lerp(this.pose.danceLean, target.danceLean, dt * 12);
    this.pose.leftPawLift = lerp(this.pose.leftPawLift, target.leftPawLift, dt * 14);
    this.pose.rightPawLift = lerp(this.pose.rightPawLift, target.rightPawLift, dt * 14);

    this.tailPhase += dt * this.pose.tailWagSpeed;

    // Partículas expresivas según emoción o picos
    if (e !== this.lastEmotion) {
      if (e === "baile") this.spawnParticle("♫", "#ff77e9", 72, -92);
      if (e === "susto") this.spawnParticle("¡!", "#ff4769", 78, -95);
      if (e === "sorpresa") {
        this.spawnParticle("!?", "#ffc857", 75, -90);
        this.spawnParticle("✨", "#ffe57f", -68, -78);
        this.spawnParticle("✨", "#ffe57f", 68, -62);
      }
      if (e === "curiosidad") this.spawnParticle("?", "#7c8cff", 75, -88);
      this.lastEmotion = e;
    }

    if (nowMs - this.lastParticleAt > (e === "baile" ? 420 : e === "alegria" ? 550 : 1200)) {
      if (e === "baile") {
        const syms = ["♫", "♪", "✨"];
        const sym = syms[Math.floor(Math.random() * syms.length)];
        const col = sym === "♫" ? "#ff77e9" : sym === "♪" ? "#4de2c5" : "#ffc857";
        this.spawnParticle(sym, col, (Math.random() - 0.5) * 130, -90);
        this.lastParticleAt = nowMs;
      } else if (e === "flojera") {
        this.spawnParticle("Zzz", "#b8a1ff", 68, -75);
        this.lastParticleAt = nowMs;
      } else if (e === "alegria" && (audioMetrics.energy > 0.14 || beat > 0.25)) {
        const sym = Math.random() > 0.45 ? "♪" : "♥";
        this.spawnParticle(sym, sym === "♥" ? "#ff77a9" : "#4de2c5", (Math.random() - 0.5) * 90, -85);
        this.lastParticleAt = nowMs;
      }
    }
    if (audioMetrics.isPeak && audioMetrics.peakIntensity > 0.5) {
      this.spawnParticle("⚡", "#ffc857", (Math.random() - 0.5) * 110, -95);
    }

    // Actualizar partículas
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt * 0.72;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    // === DIBUJO EN CANVAS ===
    ctx.clearRect(0, 0, w, h);
    this._drawStage(ctx, w, h, catState, audioMetrics);
    this._drawCat(ctx, w, h, catState, isYawning);
    this._drawParticles(ctx);
  }

  _drawStage(ctx, w, h, catState, audioMetrics) {
    // Aura reactiva al audio detrás del gato
    const cx = w * 0.5;
    const cy = h * 0.56;
    const auraRadius = 150 + audioMetrics.energy * 135 + catState.beatPulse * 45;

    const palette = {
      baile: "rgba(255, 110, 224, 0.30)",
      susto: "rgba(255, 71, 105, 0.28)",
      sorpresa: "rgba(255, 200, 87, 0.24)",
      alegria: "rgba(77, 226, 197, 0.24)",
      curiosidad: "rgba(124, 140, 255, 0.22)",
      alerta: "rgba(255, 138, 76, 0.22)",
      flojera: "rgba(169, 140, 255, 0.16)",
      calma: "rgba(124, 140, 255, 0.14)"
    };
    const auraColor = palette[catState.emotion] || palette.calma;

    const grad = ctx.createRadialGradient(cx, cy, 20, cx, cy, auraRadius);
    grad.addColorStop(0, auraColor);
    grad.addColorStop(1, "rgba(16, 20, 36, 0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, auraRadius, 0, Math.PI * 2);
    ctx.fill();

    // Anillo de ondas sonoras alrededor del gato
    if (audioMetrics.energy > 0.03) {
      ctx.save();
      ctx.strokeStyle = auraColor.replace(/[\d.]+\)$/, `${Math.min(0.65, 0.18 + audioMetrics.energy * 0.6)})`);
      ctx.lineWidth = audioMetrics.isPeak ? 3.5 : 2;
      ctx.beginPath();
      const ringR = 138 + audioMetrics.energy * 65 + catState.beatPulse * 24;
      ctx.ellipse(cx, h * 0.62, ringR * 1.15, ringR * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Luces disco / pista musical cuando el gato está bailando
    if (catState.emotion === "baile") {
      ctx.save();
      const dp = catState.dancePhase || 0;
      const beam1X = cx + Math.sin(dp * 0.7) * 140;
      const beam2X = cx + Math.cos(dp * 0.9) * 140;
      [
        { bx: beam1X, col: "rgba(255, 110, 224, 0.16)" },
        { bx: beam2X, col: "rgba(77, 226, 197, 0.16)" }
      ].forEach(({ bx, col }) => {
        const bGrad = ctx.createLinearGradient(bx, 0, cx, h * 0.82);
        bGrad.addColorStop(0, col);
        bGrad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = bGrad;
        ctx.beginPath();
        ctx.moveTo(bx - 22, 0);
        ctx.lineTo(bx + 22, 0);
        ctx.lineTo(cx + 95, h * 0.80);
        ctx.lineTo(cx - 95, h * 0.80);
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();
    }

    // Cojín / alfombra donde se sienta el gato
    ctx.save();
    const cushionGrad = ctx.createLinearGradient(0, h * 0.74, 0, h * 0.9);
    cushionGrad.addColorStop(0, "#272f52");
    cushionGrad.addColorStop(1, "#181d34");
    ctx.fillStyle = cushionGrad;
    ctx.beginPath();
    ctx.ellipse(cx, h * 0.80, 175, 42, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  _drawCat(ctx, w, h, catState, isYawning) {
    const p = this.pose;
    const breath = Math.sin(this.breathPhase) * 3;
    const baseX = w * 0.5 + p.shakeX + p.danceSwayX;
    const baseY = h * 0.68 + p.bodyY;

    const furMain = "#f2a65a";     // Pelaje naranja atigrado cálido
    const furDark = "#c97a34";     // Rayas / sombras
    const furCream = "#ffe8cc";    // Pecho / hocico

    // Sombra en el cojín (se achica cuando salta por susto)
    const jumpScale = Math.max(0.55, 1 - Math.max(0, -p.bodyY) / 110);
    ctx.save();
    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.79, 98 * jumpScale, 20 * jumpScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // --- 1. COLA (detrás del cuerpo) ---
    ctx.save();
    const tailBaseX = baseX + 52;
    const tailBaseY = baseY + 22 - p.backArch * 14;
    const wag = Math.sin(this.tailPhase) * (24 + catState.arousal * 26);
    const tailLift = p.tailHeight * 115;

    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    const tipX = tailBaseX + 68 + wag * 0.9;
    const tipY = tailBaseY - tailLift + Math.cos(this.tailPhase * 1.2) * 12;
    const ctrl1X = tailBaseX + 60 + wag * 0.25;
    const ctrl1Y = tailBaseY - tailLift * 0.35;
    const ctrl2X = tailBaseX + 90 + wag * 0.7;
    const ctrl2Y = tailBaseY - tailLift * 0.9;

    // Pelo erizado en la cola si hay susto
    const tailWidth = 18 + p.tailFluff * 16;
    ctx.strokeStyle = furMain;
    ctx.lineWidth = tailWidth;
    ctx.beginPath();
    ctx.moveTo(tailBaseX, tailBaseY);
    ctx.bezierCurveTo(ctrl1X, ctrl1Y, ctrl2X, ctrl2Y, tipX, tipY);
    ctx.stroke();

    // Punta crema de la cola
    ctx.strokeStyle = furCream;
    ctx.lineWidth = tailWidth * 0.72;
    ctx.beginPath();
    ctx.moveTo(tipX - (tipX - ctrl2X) * 0.22, tipY - (tipY - ctrl2Y) * 0.22);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.restore();

    // --- 2. CUERPO Y LOMO ARQUEADO ---
    ctx.save();
    ctx.translate(baseX, baseY + 20);
    ctx.rotate(p.danceLean);
    ctx.translate(-baseX, -(baseY + 20));
    const arch = p.backArch * 34;
    const bodyWidth = 74 - p.backArch * 8;
    const bodyTop = baseY - 68 - arch + breath * 0.5;

    ctx.fillStyle = furMain;
    ctx.beginPath();
    ctx.moveTo(baseX - bodyWidth, baseY + 34);
    ctx.quadraticCurveTo(baseX - bodyWidth - 6, bodyTop + 12, baseX, bodyTop);
    ctx.quadraticCurveTo(baseX + bodyWidth + 8, bodyTop + 10, baseX + bodyWidth, baseY + 34);
    ctx.quadraticCurveTo(baseX, baseY + 46, baseX - bodyWidth, baseY + 34);
    ctx.closePath();
    ctx.fill();

    // Púas de pelo erizado en el lomo si hay susto/alerta
    if (p.furSpike > 0.1) {
      ctx.fillStyle = furDark;
      for (let i = -3; i <= 3; i++) {
        const sx = baseX + i * 16;
        const sy = bodyTop + Math.abs(i) * 4;
        const spikeH = (12 + Math.sin(i * 3 + this.breathPhase * 4) * 3) * p.furSpike;
        ctx.beginPath();
        ctx.moveTo(sx - 6, sy + 6);
        ctx.lineTo(sx, sy - spikeH);
        ctx.lineTo(sx + 6, sy + 6);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Pecho crema
    ctx.fillStyle = furCream;
    ctx.beginPath();
    ctx.ellipse(baseX, baseY + 8 - arch * 0.3, 36, 42, 0, 0, Math.PI * 2);
    ctx.fill();

    // Patitas delanteras (alternan arriba/abajo cuando baila)
    const pawStretch = p.backArch * 14;
    const paws = [
      { px: -28, lift: p.leftPawLift, tilt: -0.25 },
      { px: 28, lift: p.rightPawLift, tilt: 0.25 }
    ];
    paws.forEach(({ px, lift, tilt }) => {
      ctx.save();
      const pawX = baseX + px;
      const pawY = baseY + 36 + pawStretch * 0.25 - lift;
      ctx.translate(pawX, pawY);
      if (lift > 2) {
        ctx.rotate((lift / 35) * tilt);
        // Brazo visible cuando levanta la patita para bailar
        ctx.fillStyle = furMain;
        ctx.beginPath();
        ctx.roundRect(-9, 0, 18, lift * 0.65 + 8, 9);
        ctx.fill();
      }
      ctx.fillStyle = furCream;
      ctx.beginPath();
      ctx.ellipse(0, 0, 16, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(180, 110, 50, 0.28)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Huellitas rosadas visibles cuando levanta la patita bailando
      if (lift > 10) {
        ctx.fillStyle = "#ff9db5";
        ctx.beginPath();
        ctx.ellipse(0, 1, 5.5, 4.2, 0, 0, Math.PI * 2);
        ctx.arc(-5.5, -4, 2.2, 0, Math.PI * 2);
        ctx.arc(0, -5.5, 2.2, 0, Math.PI * 2);
        ctx.arc(5.5, -4, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });
    ctx.restore();

    // --- 3. CABEZA, OREJAS Y CARA ---
    ctx.save();
    const headX = baseX + p.danceLean * 42;
    const headY = baseY - 94 + p.headY - arch * 0.45 + breath;
    ctx.translate(headX, headY);
    ctx.rotate(p.headTilt);

    // Orejas (rotan hacia los lados cuando earPin > 0 -> airplane ears)
    this._drawEar(ctx, -46, -42, -0.25 - p.earPin * 0.85 + p.earLeftAngle, -1, furMain, furDark);
    this._drawEar(ctx, 46, -42, 0.25 + p.earPin * 0.85 + p.earRightAngle, 1, furMain, furDark);

    // Cráneo / mejillas
    ctx.fillStyle = furMain;
    ctx.beginPath();
    ctx.ellipse(0, 0, 68, 56, 0, 0, Math.PI * 2);
    ctx.fill();

    // Mejillas un poco más anchas para silueta felina
    ctx.beginPath();
    ctx.ellipse(-34, 14, 34, 26, 0.15, 0, Math.PI * 2);
    ctx.ellipse(34, 14, 34, 26, -0.15, 0, Math.PI * 2);
    ctx.fill();

    // Rayas atigradas en la frente y mejillas
    ctx.strokeStyle = furDark;
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    [-14, 0, 14].forEach((rx, idx) => {
      ctx.beginPath();
      ctx.moveTo(rx, -48 + Math.abs(idx - 1) * 4);
      ctx.lineTo(rx * 0.85, -31);
      ctx.stroke();
    });

    // Hocico crema
    ctx.fillStyle = furCream;
    ctx.beginPath();
    ctx.ellipse(-13, 18, 17, 13, 0, 0, Math.PI * 2);
    ctx.ellipse(13, 18, 17, 13, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rubor (alegría / acariciado)
    if (p.blush > 0.05) {
      ctx.fillStyle = `rgba(255, 120, 150, ${p.blush * 0.45})`;
      ctx.beginPath();
      ctx.ellipse(-38, 14, 12, 7, 0, 0, Math.PI * 2);
      ctx.ellipse(38, 14, 12, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ojos
    this._drawEye(ctx, -26, -4, p, catState.emotion);
    this._drawEye(ctx, 26, -4, p, catState.emotion);

    // Nariz rosita
    ctx.fillStyle = "#ff7c9c";
    ctx.beginPath();
    ctx.moveTo(-6, 9);
    ctx.lineTo(6, 9);
    ctx.lineTo(0, 16);
    ctx.closePath();
    ctx.fill();

    // Boca según emoción
    this._drawMouth(ctx, catState.emotion, isYawning);

    // Bigotes reactivos
    this._drawWhiskers(ctx, p, catState.emotion);

    ctx.restore();
  }

  _drawEar(ctx, x, y, angle, side, furMain, furDark) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Oreja externa
    ctx.fillStyle = furMain;
    ctx.beginPath();
    ctx.moveTo(-22, 22);
    ctx.quadraticCurveTo(-8, -32, 0, -40);
    ctx.quadraticCurveTo(16, -24, 22, 22);
    ctx.closePath();
    ctx.fill();

    // Borde oscuro sutil
    ctx.strokeStyle = furDark;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Interior rosado
    ctx.fillStyle = "#ffb5c5";
    ctx.beginPath();
    ctx.moveTo(-12, 16);
    ctx.quadraticCurveTo(-4, -18, 0, -24);
    ctx.quadraticCurveTo(9, -15, 12, 16);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  _drawEye(ctx, x, y, pose, emotion) {
    ctx.save();
    ctx.translate(x, y);

    // Ojos felices en arco ^ ^
    if (pose.happyEyes > 0.65) {
      ctx.strokeStyle = "#2b1d14";
      ctx.lineWidth = 4.2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, 4, 13, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      ctx.restore();
      return;
    }

    const open = Math.max(0.06, pose.eyeOpen);
    const radiusX = 15.5;
    const radiusY = 14.5 * Math.min(1.22, open);

    if (open < 0.22) {
      // Ojo cerrado (flojera / parpadeo)
      ctx.strokeStyle = "#2b1d14";
      ctx.lineWidth = 3.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, -1, 13, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Esclerótica / iris dorado-verde felino
    const irisGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, radiusX);
    irisGrad.addColorStop(0, "#ffe57f");
    irisGrad.addColorStop(1, "#7cc95c");

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 0, radiusX, radiusY, 0, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = irisGrad;
    ctx.fillRect(-radiusX - 2, -radiusY - 2, radiusX * 2 + 4, radiusY * 2 + 4);

    // Pupila: varía entre rendija vertical y círculo enorme dilatado
    const pupilW = 3.2 + pose.pupilSize * 10.5;
    const pupilH = Math.min(radiusY * 0.92, 11 + pose.pupilSize * 4);
    ctx.fillStyle = "#14141d";
    ctx.beginPath();
    ctx.ellipse(0, 0, pupilW, pupilH, 0, 0, Math.PI * 2);
    ctx.fill();

    // Brillos en los ojos
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(-4.5, -4.5, 3.2, 0, Math.PI * 2);
    ctx.arc(4, 3, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Contorno del ojo y párpado de actitud
    ctx.strokeStyle = "#3a2518";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, radiusX, radiusY, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Ceño en alerta/fastidio
    if (emotion === "alerta") {
      const slant = x < 0 ? 5 : -5;
      ctx.strokeStyle = "#8a4d1d";
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(-14, -12 - slant * 0.4);
      ctx.lineTo(14, -12 + slant * 0.4);
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawMouth(ctx, emotion, isYawning) {
    ctx.save();
    ctx.strokeStyle = "#4d2f22";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";

    if (emotion === "susto") {
      // Boca abierta bufando (hiss) con colmillitos
      ctx.fillStyle = "#7a2335";
      ctx.beginPath();
      ctx.ellipse(0, 26, 13, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Colmillos
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.moveTo(-8, 17);
      ctx.lineTo(-5, 24);
      ctx.lineTo(-2, 17);
      ctx.moveTo(2, 17);
      ctx.lineTo(5, 24);
      ctx.lineTo(8, 17);
      ctx.fill();
    } else if (emotion === "baile") {
      // Sonrisa feliz cantando al ritmo ':D'
      ctx.beginPath();
      ctx.moveTo(0, 16);
      ctx.lineTo(0, 20);
      ctx.moveTo(-11, 21);
      ctx.quadraticCurveTo(-5, 25, 0, 20);
      ctx.quadraticCurveTo(5, 25, 11, 21);
      ctx.stroke();

      ctx.fillStyle = "#b83b5e";
      ctx.beginPath();
      ctx.arc(0, 23, 8.5, 0, Math.PI, false);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Lengüita rosada
      ctx.fillStyle = "#ff8fa3";
      ctx.beginPath();
      ctx.ellipse(0, 28, 4.5, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (emotion === "sorpresa" || isYawning) {
      ctx.fillStyle = "#8f3246";
      ctx.beginPath();
      ctx.ellipse(0, 25, isYawning ? 10 : 6.5, isYawning ? 12 : 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      // Boquita clásica ':3'
      ctx.beginPath();
      ctx.moveTo(0, 16);
      ctx.lineTo(0, 21);
      ctx.moveTo(-12, 22);
      ctx.quadraticCurveTo(-6, 28, 0, 21);
      ctx.quadraticCurveTo(6, 28, 12, 22);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawWhiskers(ctx, pose, emotion) {
    ctx.save();
    ctx.strokeStyle = "rgba(255, 248, 240, 0.85)";
    ctx.lineWidth = 1.9;
    ctx.lineCap = "round";

    const spread = emotion === "susto" ? -0.18 : emotion === "flojera" ? 0.18 : 0.04;
    [-1, 1].forEach((dir) => {
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        const startX = dir * 24;
        const startY = 16 + i * 5;
        const endX = dir * (66 + (emotion === "curiosidad" ? 4 : 0));
        const endY = 14 + i * 11 + spread * 25;
        ctx.moveTo(startX, startY);
        ctx.quadraticCurveTo(dir * 45, startY + i * 2, endX, endY);
        ctx.stroke();
      }
    });
    ctx.restore();
  }

  _drawParticles(ctx) {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.font = `bold ${Math.round(24 * p.scale)}px "Segoe UI", sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    }
  }
}

/**
 * Visualizador en tiempo real de Onda x[n], Energía (RMS), Umbral Adaptativo, Picos y Espectro.
 */
class AudioVisualizer {
  constructor(energyCanvas, spectrumCanvas, waveCanvas = null) {
    this.energyCanvas = energyCanvas;
    this.energyCtx = energyCanvas.getContext("2d");
    this.specCanvas = spectrumCanvas;
    this.specCtx = spectrumCanvas.getContext("2d");
    this.waveCanvas = waveCanvas;
    this.waveCtx = waveCanvas ? waveCanvas.getContext("2d") : null;
    this.barCaps = new Array(40).fill(0);
  }

  draw(metrics) {
    this._drawWaveform(metrics);
    this._drawEnergyHistory(metrics);
    this._drawSpectrum(metrics);
  }

  _drawWaveform(metrics) {
    if (!this.waveCtx || !this.waveCanvas) return;
    const ctx = this.waveCtx;
    const w = this.waveCanvas.width;
    const h = this.waveCanvas.height;
    const midY = h * 0.5;

    ctx.clearRect(0, 0, w, h);

    // Línea base 0 y guías ±0.5
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    [0.25, 0.5, 0.75].forEach((r) => {
      ctx.beginPath();
      ctx.moveTo(0, h * r);
      ctx.lineTo(w, h * r);
      ctx.stroke();
    });

    const wf = metrics.waveform;
    if (!wf || wf.length === 0) {
      ctx.strokeStyle = "#4f8cff";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();
      return;
    }

    // Dibujar señal x[n] en el dominio del tiempo (muestreo uniforme para claridad a 60 FPS)
    const samplesToPlot = Math.min(256, wf.length);
    const step = Math.floor(wf.length / samplesToPlot);
    ctx.strokeStyle = "#5aa9ff";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i < samplesToPlot; i++) {
      const sample = Math.max(-1, Math.min(1, wf[i * step]));
      const x = (i / (samplesToPlot - 1)) * w;
      const y = midY - sample * (h * 0.44);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  _drawEnergyHistory(metrics) {
    const ctx = this.energyCtx;
    const w = this.energyCanvas.width;
    const h = this.energyCanvas.height;
    const history = metrics.history;

    ctx.clearRect(0, 0, w, h);

    // Rejilla sutil
    ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
    ctx.lineWidth = 1;
    [0.25, 0.5, 0.75].forEach((ratio) => {
      const y = h - ratio * (h - 16) - 6;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    });

    if (!history || history.length < 2) return;

    const stepX = w / (history.length - 1);
    const plotH = h - 16;

    // 1. Área rellena de energía
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, "rgba(77, 226, 197, 0.48)");
    grad.addColorStop(1, "rgba(77, 226, 197, 0.02)");

    ctx.beginPath();
    ctx.moveTo(0, h);
    history.forEach((pt, idx) => {
      const x = idx * stepX;
      const y = h - 6 - Math.min(1, pt.energy) * plotH;
      ctx.lineTo(x, y);
    });
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // 2. Línea principal de energía (RMS)
    ctx.beginPath();
    history.forEach((pt, idx) => {
      const x = idx * stepX;
      const y = h - 6 - Math.min(1, pt.energy) * plotH;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "#4de2c5";
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // 3. Línea punteada de umbral dinámico para picos
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    history.forEach((pt, idx) => {
      const x = idx * stepX;
      const y = h - 6 - Math.min(1, pt.threshold) * plotH;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = "rgba(255, 200, 87, 0.78)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();

    // 4. Marcadores verticales y puntos brillantes donde ocurrió un PICO
    history.forEach((pt, idx) => {
      if (!pt.peak) return;
      const x = idx * stepX;
      const y = h - 6 - Math.min(1, pt.energy) * plotH;

      ctx.strokeStyle = "rgba(255, 91, 127, 0.65)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, h - 6);
      ctx.lineTo(x, y);
      ctx.stroke();

      ctx.fillStyle = "#ff4769";
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  _drawSpectrum(metrics) {
    const ctx = this.specCtx;
    const w = this.specCanvas.width;
    const h = this.specCanvas.height;

    ctx.clearRect(0, 0, w, h);

    const bars = 40;
    const gap = 3;
    const barW = (w - gap * (bars + 1)) / bars;
    const spectrum = metrics.spectrum;

    for (let i = 0; i < bars; i++) {
      let val = 0;
      if (spectrum) {
        // Escala logarítmica aproximada para dar buen detalle a graves y medios
        const start = Math.floor(Math.pow(i / bars, 1.55) * (spectrum.length * 0.65));
        const end = Math.max(start + 1, Math.floor(Math.pow((i + 1) / bars, 1.55) * (spectrum.length * 0.65)));
        let sum = 0;
        for (let b = start; b < end && b < spectrum.length; b++) {
          sum += spectrum[b];
        }
        val = Math.min(1, (sum / ((end - start) * 255)) * 1.25);
      }

      if (val > this.barCaps[i]) {
        this.barCaps[i] = val;
      } else {
        this.barCaps[i] = Math.max(0, this.barCaps[i] - 0.025);
      }

      const x = gap + i * (barW + gap);
      const barH = Math.max(2, val * (h - 14));
      const y = h - 4 - barH;

      // Color por banda: graves (azul/violeta), medios (turquesa), agudos (amarillo/rosa)
      if (i < 11) ctx.fillStyle = "#7c8cff";
      else if (i < 26) ctx.fillStyle = "#4de2c5";
      else ctx.fillStyle = "#ffc857";

      ctx.fillRect(x, y, barW, barH);

      // Cap de pico por banda
      const capY = h - 4 - this.barCaps[i] * (h - 14) - 2;
      ctx.fillStyle = "#ff5b7f";
      ctx.fillRect(x, capY, barW, 2);
    }
  }
}

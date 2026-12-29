(() => {
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  const levelInfoEl = document.getElementById('level-info');
  const winBannerEl = document.getElementById('win-banner');
  const winSubtitleEl = document.getElementById('win-subtitle');
  const btnPrev = document.getElementById('btn-prev');
  const btnNext = document.getElementById('btn-next');
  const btnReset = document.getElementById('btn-reset');
  const btnSound = document.getElementById('btn-sound');
  const btnContinue = document.getElementById('btn-continue');

  // Logical coordinate space (1000 x 620) scaled cleanly to any viewport
  const WORLD_W = 1000;
  const WORLD_H = 620;
  const MAX_BOUNCES = 14;
  const MIRROR_HALF_LEN = 36;

  let viewScale = 1;
  let viewOffsetX = 0;
  let viewOffsetY = 0;

  let soundEnabled = true;
  let audioCtx = null;

  function playTone(freq, duration = 0.12, type = 'sine', gainVal = 0.08) {
    if (!soundEnabled) return;
    try {
      if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(gainVal, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (_) {
      // Ignore audio errors if blocked
    }
  }

  // Handcrafted levels in 1000x620 world coordinates
  const LEVELS = [
    {
      name: 'First Reflection',
      emitter: { x: 140, y: 310, angle: 0 },
      mirrors: [
        { x: 500, y: 310, angle: Math.PI / 4, locked: false }
      ],
      nodes: [
        { x: 500, y: 120, r: 22 }
      ],
      walls: []
    },
    {
      name: 'Double Bounce',
      emitter: { x: 120, y: 480, angle: 0 },
      mirrors: [
        { x: 480, y: 480, angle: Math.PI / 4, locked: false },
        { x: 480, y: 150, angle: Math.PI / 4, locked: false }
      ],
      nodes: [
        { x: 820, y: 150, r: 22 }
      ],
      walls: [
        { x: 260, y: 260, w: 40, h: 160 }
      ]
    },
    {
      name: 'Mycelial Triad',
      emitter: { x: 120, y: 140, angle: 0 },
      mirrors: [
        { x: 440, y: 140, angle: Math.PI / 2, locked: false },
        { x: 440, y: 480, angle: 0, locked: false },
        { x: 800, y: 480, angle: Math.PI / 4, locked: false }
      ],
      nodes: [
        { x: 440, y: 310, r: 20 },
        { x: 800, y: 200, r: 24 }
      ],
      walls: [
        { x: 580, y: 230, w: 120, h: 36 }
      ]
    },
    {
      name: 'Obsidian Cavern',
      emitter: { x: 110, y: 310, angle: -Math.PI / 4 },
      mirrors: [
        { x: 280, y: 140, angle: 0, locked: false },
        { x: 720, y: 140, angle: Math.PI / 2, locked: false },
        { x: 720, y: 480, angle: Math.PI / 4, locked: false },
        { x: 460, y: 480, angle: 0, locked: false }
      ],
      nodes: [
        { x: 500, y: 140, r: 20 },
        { x: 460, y: 310, r: 24 }
      ],
      walls: [
        { x: 360, y: 220, w: 40, h: 180 },
        { x: 580, y: 240, w: 40, h: 160 }
      ]
    },
    {
      name: 'The Catoptric Labyrinth',
      emitter: { x: 100, y: 500, angle: -Math.PI / 4 },
      mirrors: [
        { x: 260, y: 340, angle: Math.PI / 2, locked: false },
        { x: 260, y: 120, angle: 0, locked: false },
        { x: 600, y: 120, angle: Math.PI / 4, locked: false },
        { x: 600, y: 460, angle: Math.PI / 2, locked: false },
        { x: 860, y: 460, angle: 0, locked: false }
      ],
      nodes: [
        { x: 260, y: 230, r: 19 },
        { x: 600, y: 290, r: 19 },
        { x: 860, y: 160, r: 25 }
      ],
      walls: [
        { x: 390, y: 180, w: 40, h: 240 },
        { x: 710, y: 140, w: 36, h: 220 }
      ]
    }
  ];

  let currentLevelIdx = 0;
  let state = null;
  let hoveredMirrorIdx = -1;
  let particles = [];
  let ambientSpores = [];
  let beamSegments = [];
  let levelWon = false;
  let time = 0;

  // Initialize ambient floating spores
  for (let i = 0; i < 65; i++) {
    ambientSpores.push({
      x: Math.random() * WORLD_W,
      y: Math.random() * WORLD_H,
      r: 1 + Math.random() * 2.2,
      vx: (Math.random() - 0.5) * 12,
      vy: -4 - Math.random() * 10,
      alpha: 0.15 + Math.random() * 0.45,
      phase: Math.random() * Math.PI * 2
    });
  }

  function loadLevel(idx) {
    currentLevelIdx = (idx + LEVELS.length) % LEVELS.length;
    const def = LEVELS[currentLevelIdx];
    state = {
      emitter: { ...def.emitter },
      mirrors: def.mirrors.map(m => ({ ...m, targetAngle: m.angle })),
      nodes: def.nodes.map(n => ({ ...n, lit: false, bloom: 0 })),
      walls: def.walls.map(w => ({ ...w }))
    };
    levelWon = false;
    winBannerEl.classList.add('hidden');
    levelInfoEl.textContent = `Level ${currentLevelIdx + 1}: ${def.name}`;
    recomputeBeam();
  }

  function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const scaleX = window.innerWidth / WORLD_W;
    const scaleY = window.innerHeight / WORLD_H;
    viewScale = Math.min(scaleX, scaleY);
    viewOffsetX = (window.innerWidth - WORLD_W * viewScale) / 2;
    viewOffsetY = (window.innerHeight - WORLD_H * viewScale) / 2;
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - viewOffsetX) / viewScale,
      y: (sy - viewOffsetY) / viewScale
    };
  }

  // Ray-segment intersection
  function intersectRaySegment(ox, oy, dx, dy, x1, y1, x2, y2) {
    const v1x = ox - x1;
    const v1y = oy - y1;
    const v2x = x2 - x1;
    const v2y = y2 - y1;
    const v3x = -dy;
    const v3y = dx;

    const dot = v2x * v3x + v2y * v3y;
    if (Math.abs(dot) < 1e-6) return null;

    const t1 = (v2x * v1y - v2y * v1x) / dot;
    const t2 = (v1x * v3x + v1y * v3y) / dot;

    if (t1 > 0.5 && t2 >= 0 && t2 <= 1) {
      return { t: t1, x: ox + dx * t1, y: oy + dy * t1 };
    }
    return null;
  }

  // Ray-circle intersection (for Mycelium Nodes, which allow beam to pass through or light up)
  function intersectRayCircle(ox, oy, dx, dy, cx, cy, r) {
    const fx = ox - cx;
    const fy = oy - cy;
    const b = 2 * (fx * dx + fy * dy);
    const c = fx * fx + fy * fy - r * r;
    const disc = b * b - 4 * c;
    if (disc < 0) return null;
    const sqrtDisc = Math.sqrt(disc);
    const t1 = (-b - sqrtDisc) / 2;
    const t2 = (-b + sqrtDisc) / 2;
    if (t1 > 0.5) return t1;
    if (t2 > 0.5) return t2;
    return null;
  }

  function recomputeBeam() {
    beamSegments = [];
    for (const n of state.nodes) n.lit = false;

    let ox = state.emitter.x;
    let oy = state.emitter.y;
    let dx = Math.cos(state.emitter.angle);
    let dy = Math.sin(state.emitter.angle);

    for (let bounce = 0; bounce < MAX_BOUNCES; bounce++) {
      let closestT = Infinity;
      let hitType = 'bounds';
      let hitNormal = null;

      // 1. World bounds
      const bounds = [
        [0, 0, WORLD_W, 0],
        [WORLD_W, 0, WORLD_W, WORLD_H],
        [WORLD_W, WORLD_H, 0, WORLD_H],
        [0, WORLD_H, 0, 0]
      ];
      for (const [x1, y1, x2, y2] of bounds) {
        const hit = intersectRaySegment(ox, oy, dx, dy, x1, y1, x2, y2);
        if (hit && hit.t < closestT) {
          closestT = hit.t;
          hitType = 'bounds';
        }
      }

      // 2. Walls (absorb light)
      for (const w of state.walls) {
        const edges = [
          [w.x, w.y, w.x + w.w, w.y],
          [w.x + w.w, w.y, w.x + w.w, w.y + w.h],
          [w.x + w.w, w.y + w.h, w.x, w.y + w.h],
          [w.x, w.y + w.h, w.x, w.y]
        ];
        for (const [x1, y1, x2, y2] of edges) {
          const hit = intersectRaySegment(ox, oy, dx, dy, x1, y1, x2, y2);
          if (hit && hit.t < closestT) {
            closestT = hit.t;
            hitType = 'wall';
          }
        }
      }

      // 3. Mirrors (reflect light)
      for (const m of state.mirrors) {
        const mx = Math.cos(m.angle) * MIRROR_HALF_LEN;
        const my = Math.sin(m.angle) * MIRROR_HALF_LEN;
        const hit = intersectRaySegment(ox, oy, dx, dy, m.x - mx, m.y - my, m.x + mx, m.y + my);
        if (hit && hit.t < closestT) {
          closestT = hit.t;
          hitType = 'mirror';
          // Normal perpendicular to mirror
          let nx = -Math.sin(m.angle);
          let ny = Math.cos(m.angle);
          if (dx * nx + dy * ny > 0) {
            nx = -nx;
            ny = -ny;
          }
          hitNormal = { x: nx, y: ny };
        }
      }

      // Check which Mycelium Nodes this segment passes through
      for (const n of state.nodes) {
        const nt = intersectRayCircle(ox, oy, dx, dy, n.x, n.y, n.r);
        if (nt !== null && nt <= closestT) {
          if (!n.lit) {
            n.lit = true;
          }
        }
      }

      const endX = ox + dx * closestT;
      const endY = oy + dy * closestT;
      beamSegments.push({ x1: ox, y1: oy, x2: endX, y2: endY });

      if (hitType === 'mirror' && hitNormal) {
        const dot = dx * hitNormal.x + dy * hitNormal.y;
        dx = dx - 2 * dot * hitNormal.x;
        dy = dy - 2 * dot * hitNormal.y;
        const len = Math.hypot(dx, dy) || 1;
        dx /= len;
        dy /= len;
        ox = endX;
        oy = endY;
      } else {
        break;
      }
    }

    // Check win condition
    const allLit = state.nodes.length > 0 && state.nodes.every(n => n.lit);
    if (allLit && !levelWon) {
      levelWon = true;
      playTone(523.25, 0.18, 'triangle', 0.1);
      setTimeout(() => playTone(659.25, 0.22, 'triangle', 0.1), 110);
      setTimeout(() => playTone(783.99, 0.35, 'sine', 0.1), 220);

      if (currentLevelIdx === LEVELS.length - 1) {
        winSubtitleEl.textContent = 'You have illuminated the entire subterranean network!';
        btnContinue.textContent = 'Play Again ↺';
      } else {
        winSubtitleEl.textContent = 'All mycelium nodes are in bloom.';
        btnContinue.textContent = 'Next Cavern →';
      }
      setTimeout(() => {
        if (levelWon) winBannerEl.classList.remove('hidden');
      }, 450);
    }
  }

  function spawnSparkles(x, y, color = '#74f9cc', count = 8) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 30 + Math.random() * 80;
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.4 + Math.random() * 0.4,
        maxLife: 0.8,
        r: 1.5 + Math.random() * 2.5,
        color
      });
    }
  }

  // Input handling
  canvas.addEventListener('mousemove', (e) => {
    const p = screenToWorld(e.clientX, e.clientY);
    hoveredMirrorIdx = -1;
    state.mirrors.forEach((m, i) => {
      if (Math.hypot(p.x - m.x, p.y - m.y) <= MIRROR_HALF_LEN + 10) {
        hoveredMirrorIdx = i;
      }
    });
    canvas.style.cursor = hoveredMirrorIdx !== -1 ? 'pointer' : 'crosshair';
  });

  function rotateMirrorAt(clientX, clientY, dir) {
    if (levelWon) return;
    const p = screenToWorld(clientX, clientY);
    for (const m of state.mirrors) {
      if (Math.hypot(p.x - m.x, p.y - m.y) <= MIRROR_HALF_LEN + 12) {
        m.targetAngle += dir * (Math.PI / 4);
        m.angle = m.targetAngle;
        playTone(dir > 0 ? 440 : 370, 0.08, 'sine', 0.06);
        spawnSparkles(m.x, m.y, '#9ef0f0', 6);
        recomputeBeam();
        break;
      }
    }
  }

  canvas.addEventListener('click', (e) => {
    const dir = e.shiftKey ? -1 : 1;
    rotateMirrorAt(e.clientX, e.clientY, dir);
  });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    rotateMirrorAt(e.clientX, e.clientY, -1);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'r' || e.key === 'R') {
      loadLevel(currentLevelIdx);
    }
  });

  btnPrev.addEventListener('click', () => loadLevel(currentLevelIdx - 1));
  btnNext.addEventListener('click', () => loadLevel(currentLevelIdx + 1));
  btnReset.addEventListener('click', () => loadLevel(currentLevelIdx));
  btnContinue.addEventListener('click', () => loadLevel(currentLevelIdx + 1));
  btnSound.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    btnSound.textContent = soundEnabled ? '🔊' : '🔇';
  });

  // Rendering helpers
  function drawBackground() {
    ctx.fillStyle = '#05080d';
    ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);

    ctx.save();
    ctx.translate(viewOffsetX, viewOffsetY);
    ctx.scale(viewScale, viewScale);

    // Subtle cavern radial glow
    const grad = ctx.createRadialGradient(WORLD_W / 2, WORLD_H / 2, 60, WORLD_W / 2, WORLD_H / 2, 620);
    grad.addColorStop(0, '#0c1824');
    grad.addColorStop(1, '#05080d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Faint organic mycelial background grid
    ctx.strokeStyle = 'rgba(116, 249, 204, 0.04)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= WORLD_W; x += 50) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, WORLD_H);
      ctx.stroke();
    }
    for (let y = 0; y <= WORLD_H; y += 50) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(WORLD_W, y);
      ctx.stroke();
    }

    // World border
    ctx.strokeStyle = 'rgba(116, 249, 204, 0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, WORLD_W, WORLD_H);

    ctx.restore();
  }

  function drawWorld(dt) {
    ctx.save();
    ctx.translate(viewOffsetX, viewOffsetY);
    ctx.scale(viewScale, viewScale);

    // Ambient spores
    for (const s of ambientSpores) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.y < -10) s.y = WORLD_H + 10;
      if (s.x < -10) s.x = WORLD_W + 10;
      if (s.x > WORLD_W + 10) s.x = -10;
      const pulse = 0.6 + 0.4 * Math.sin(time * 2 + s.phase);
      ctx.fillStyle = `rgba(116, 249, 204, ${s.alpha * pulse})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Walls (Obsidian blocks)
    for (const w of state.walls) {
      ctx.fillStyle = '#111822';
      ctx.strokeStyle = '#2b3a4a';
      ctx.lineWidth = 2;
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeRect(w.x, w.y, w.w, w.h);
    }

    // Light / Spore Beam
    for (const seg of beamSegments) {
      // Outer glow
      ctx.strokeStyle = 'rgba(116, 249, 204, 0.22)';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke();

      // Inner core
      ctx.strokeStyle = '#a8ffea';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke();
    }

    // Mycelium Nodes
    for (const n of state.nodes) {
      n.bloom += ((n.lit ? 1 : 0) - n.bloom) * Math.min(1, dt * 8);
      const glowR = n.r + 14 * n.bloom;

      if (n.bloom > 0.02) {
        const g = ctx.createRadialGradient(n.x, n.y, 4, n.x, n.y, glowR);
        g.addColorStop(0, `rgba(116, 249, 204, ${0.55 * n.bloom})`);
        g.addColorStop(1, 'rgba(116, 249, 204, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(n.x, n.y, glowR, 0, Math.PI * 2);
        ctx.fill();
      }

      // Outer ring
      ctx.strokeStyle = n.lit ? '#74f9cc' : '#3a5a68';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.stroke();

      // Inner mushroom/spore cap
      ctx.fillStyle = n.lit ? '#74f9cc' : '#162430';
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r * (0.45 + 0.2 * n.bloom), 0, Math.PI * 2);
      ctx.fill();
    }

    // Emitter (Bioluminescent Spore Core)
    const em = state.emitter;
    const emGrad = ctx.createRadialGradient(em.x, em.y, 4, em.x, em.y, 34);
    emGrad.addColorStop(0, 'rgba(168, 255, 234, 0.9)');
    emGrad.addColorStop(1, 'rgba(116, 249, 204, 0)');
    ctx.fillStyle = emGrad;
    ctx.beginPath();
    ctx.arc(em.x, em.y, 34, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#74f9cc';
    ctx.beginPath();
    ctx.arc(em.x, em.y, 12, 0, Math.PI * 2);
    ctx.fill();

    // Mirrors (Catoptric Chitin Crystals)
    state.mirrors.forEach((m, idx) => {
      const hovered = idx === hoveredMirrorIdx;
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.angle);

      // Hover halo
      if (hovered) {
        ctx.strokeStyle = 'rgba(116, 249, 204, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, MIRROR_HALF_LEN + 6, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Mirror backing
      ctx.fillStyle = '#1b2b3a';
      ctx.strokeStyle = hovered ? '#a8ffea' : '#56cfe1';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(-MIRROR_HALF_LEN, -5, MIRROR_HALF_LEN * 2, 10, 4);
      ctx.fill();
      ctx.stroke();

      // Center pivot
      ctx.fillStyle = '#74f9cc';
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    });

    // Sparkle particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    time += dt;

    drawBackground();
    drawWorld(dt);
    requestAnimationFrame(loop);
  }

  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
  loadLevel(0);
  requestAnimationFrame(loop);
})();

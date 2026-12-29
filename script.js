(() => {
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d');

  const menuOverlay = document.getElementById('menu-overlay');
  const hudEl = document.getElementById('hud');
  const instructionsEl = document.getElementById('instructions');
  const levelInfoEl = document.getElementById('level-info');
  const angleReadoutEl = document.getElementById('angle-readout');
  const energyAEl = document.getElementById('energy-a');
  const energyBEl = document.getElementById('energy-b');
  const energySupplyEl = document.getElementById('energy-supply');
  const timerReadoutEl = document.getElementById('timer-readout');
  const scoreReadoutEl = document.getElementById('score-readout');
  const timerBadgeEl = timerReadoutEl.parentElement;
  const winBannerEl = document.getElementById('win-banner');
  const winSubtitleEl = document.getElementById('win-subtitle');

  const btnStart = document.getElementById('btn-start');
  const btnLvl1 = document.getElementById('btn-lvl1');
  const btnLvl2 = document.getElementById('btn-lvl2');
  const btnMenu = document.getElementById('btn-menu');
  const btnReset = document.getElementById('btn-reset');
  const btnSound = document.getElementById('btn-sound');
  const btnContinue = document.getElementById('btn-continue');
  const btnWinMenu = document.getElementById('btn-win-menu');

  const WORLD_W = 1000;
  const WORLD_H = 620;
  const MAX_BOUNCES = 14;
  const MIRROR_HALF_LEN = 38;

  let viewScale = 1;
  let viewOffsetX = 0;
  let viewOffsetY = 0;

  let soundEnabled = true;
  let audioCtx = null;
  let inMenu = true;
  let selectedLevelIdx = 0;
  let currentLevelIdx = 0;
  let state = null;
  let hoveredMirrorIdx = -1;
  let selectedMirrorIdx = 0;
  let particles = [];
  let beamSegments = [];
  let levelWon = false;
  let levelLost = false;
  let timeRemaining = 60;
  let score = 0;
  let time = 0;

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
    } catch (_) {}
  }

  // 2 Colorful Arcade Levels with Directional Solar Receivers
  // receiver.angle = outward normal of the receiving surface (radians)
  const LEVELS = [
    {
      name: 'Spore Awakening (Tutorial)',
      tutorialHint: 'TUTORIAL: Tilt the reflector (Click or A/D) to bounce sunlight UP into the Solar Receiver!',
      emitter: { x: 140, y: 310, angle: 0 },
      mirrors: [
        { x: 500, y: 310, angle: 0 }
      ],
      nodes: [
        { x: 500, y: 130, r: 24, angle: Math.PI / 2, color: '#ff66d9' } // Receiving face points DOWN
      ],
      walls: [],
      sporeZones: []
    },
    {
      name: 'Prism Grove (Split Lanes)',
      emitter: { x: 110, y: 150, angle: 0 },
      mirrors: [
        { x: 340, y: 150, angle: Math.PI / 4 },
        { x: 340, y: 470, angle: 0 },
        { x: 660, y: 470, angle: Math.PI / 4 },
        { x: 660, y: 210, angle: 0 }
      ],
      nodes: [
        { x: 340, y: 310, r: 22, angle: -Math.PI / 2, color: '#ffb703' }, // Upper-to-lower lane, faces UP
        { x: 660, y: 340, r: 24, angle: Math.PI / 2, color: '#ff66d9' }   // Lower-to-upper lane, faces DOWN
      ],
      walls: [
        { x: 480, y: 100, w: 38, h: 220 },
        { x: 480, y: 360, w: 38, h: 160 }
      ],
      sporeZones: [
        { x: 780, y: 210, r: 26, period: 8.0, warnDur: 1.8, activeDur: 2.4, offset: 1.5 }
      ]
    }
  ];

  // Central underground fungal-grove decorative mushrooms & ambient spores
  const GROVE_MUSHROOMS = [
    { x: 80, y: 615, stemH: 55, capR: 30, color: '#ff4dd2', glow: 'rgba(255,77,210,0.45)' },
    { x: 145, y: 615, stemH: 36, capR: 20, color: '#38f9d7', glow: 'rgba(56,249,215,0.45)' },
    { x: 860, y: 615, stemH: 62, capR: 34, color: '#ffb703', glow: 'rgba(255,183,3,0.45)' },
    { x: 925, y: 615, stemH: 40, capR: 22, color: '#4cc9f0', glow: 'rgba(76,201,240,0.45)' },
    { x: 350, y: 615, stemH: 28, capR: 16, color: '#9ef01a', glow: 'rgba(158,240,26,0.4)' },
    { x: 650, y: 615, stemH: 32, capR: 18, color: '#ff66d9', glow: 'rgba(255,102,217,0.4)' }
  ];

  const ambientSpores = Array.from({ length: 70 }, () => ({
    x: Math.random() * WORLD_W,
    y: Math.random() * WORLD_H,
    r: 1.5 + Math.random() * 2.8,
    vx: (Math.random() - 0.5) * 14,
    vy: -6 - Math.random() * 12,
    color: ['#38f9d7', '#ff66d9', '#ffb703', '#9ef01a'][Math.floor(Math.random() * 4)],
    phase: Math.random() * Math.PI * 2
  }));

  function loadLevel(idx) {
    currentLevelIdx = (idx + LEVELS.length) % LEVELS.length;
    const def = LEVELS[currentLevelIdx];
    state = {
      emitter: { ...def.emitter },
      mirrors: def.mirrors.map(m => ({ ...m, targetAngle: m.angle })),
      nodes: def.nodes.map(n => ({ ...n, lit: false, bloom: 0 })),
      walls: def.walls.map(w => ({ ...w })),
      sporeZones: (def.sporeZones || []).map(sz => ({ ...sz, phase: 'dormant', active: false, warnProgress: 0 })),
      chutes: [
        { id: 'A', label: 'CHUTE A', x: 920, y: 170, w: 54, h: 74, color: '#38f9d7', energy: 0, active: false },
        { id: 'B', label: 'CHUTE B', x: 920, y: 410, w: 54, h: 74, color: '#ff66d9', energy: 0, active: false }
      ]
    };
    levelWon = false;
    levelLost = false;
    timeRemaining = currentLevelIdx === 0 ? 60 : 75;
    timerReadoutEl.textContent = `${Math.ceil(timeRemaining)}s`;
    timerBadgeEl.classList.remove('urgent');
    selectedMirrorIdx = 0;
    winBannerEl.classList.add('hidden');
    levelInfoEl.textContent = `LEVEL ${currentLevelIdx + 1} • ${def.name}`;
    updateAngleReadout();
    recomputeBeam();
    updateHUD();
  }

  function updateHUD() {
    if (!state || !state.chutes) return;
    const eA = state.chutes[0].energy;
    const eB = state.chutes[1].energy;
    const supply = (eA + eB) / 2;
    energyAEl.textContent = `${Math.round(eA)}%`;
    energyBEl.textContent = `${Math.round(eB)}%`;
    energySupplyEl.textContent = `${Math.round(supply)}%`;
    timerReadoutEl.textContent = `${Math.ceil(timeRemaining)}s`;
    timerBadgeEl.classList.toggle('urgent', timeRemaining <= 12);
    scoreReadoutEl.textContent = `${Math.floor(score)}`;
  }

  function formatDeg(rad) {
    let deg = Math.round((rad * 180) / Math.PI) % 360;
    if (deg < 0) deg += 360;
    return deg;
  }

  function updateAngleReadout() {
    if (!state || !state.mirrors.length) return;
    const m = state.mirrors[selectedMirrorIdx] || state.mirrors[0];
    angleReadoutEl.textContent = `Reflector ${selectedMirrorIdx + 1}/${state.mirrors.length}: ${formatDeg(m.targetAngle)}°`;
  }

  function startGame(levelIdx) {
    inMenu = false;
    menuOverlay.classList.add('hidden');
    hudEl.classList.remove('hidden');
    instructionsEl.classList.remove('hidden');
    loadLevel(levelIdx);
    playTone(523.25, 0.12, 'triangle', 0.08);
  }

  function showMenu() {
    inMenu = true;
    menuOverlay.classList.remove('hidden');
    hudEl.classList.add('hidden');
    instructionsEl.classList.add('hidden');
    winBannerEl.classList.add('hidden');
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
    if (state.chutes) {
      for (const c of state.chutes) c.active = false;
    }

    let ox = state.emitter.x;
    let oy = state.emitter.y;
    let dx = Math.cos(state.emitter.angle);
    let dy = Math.sin(state.emitter.angle);

    for (let bounce = 0; bounce < MAX_BOUNCES; bounce++) {
      let closestT = Infinity;
      let hitType = 'bounds';
      let hitNormal = null;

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

      // 3.5 Active Dormant Spore Dead-End Zones (block sunlight when active)
      if (state.sporeZones) {
        for (const sz of state.sporeZones) {
          if (!sz.active) continue;
          const st = intersectRayCircle(ox, oy, dx, dy, sz.x, sz.y, sz.r);
          if (st !== null && st < closestT) {
            closestT = st;
            hitType = 'wall';
          }
        }
      }

      // 4. Mirrors (reflect light)
        const mx = Math.cos(m.angle) * MIRROR_HALF_LEN;
        const my = Math.sin(m.angle) * MIRROR_HALF_LEN;
        const hit = intersectRaySegment(ox, oy, dx, dy, m.x - mx, m.y - my, m.x + mx, m.y + my);
        if (hit && hit.t < closestT) {
          closestT = hit.t;
          hitType = 'mirror';
          let nx = -Math.sin(m.angle);
          let ny = Math.cos(m.angle);
          if (dx * nx + dy * ny > 0) {
            nx = -nx;
            ny = -ny;
          }
          hitNormal = { x: nx, y: ny };
        }
      }

      for (const n of state.nodes) {
        const nt = intersectRayCircle(ox, oy, dx, dy, n.x, n.y, n.r);
        if (nt !== null && nt <= closestT) {
          // Activate only when reflected sunlight (bounce >= 1) hits the receiver's front surface
          const rx = Math.cos(n.angle);
          const ry = Math.sin(n.angle);
          const facingBeam = (dx * rx + dy * ry) < -0.35;
          if (bounce >= 1 && facingBeam) {
            n.lit = true;
          }
        }
      }

      // Check if reflected sunlight hits either competing output chute
      if (bounce >= 1 && state.chutes) {
        for (const c of state.chutes) {
          const ct = intersectRayCircle(ox, oy, dx, dy, c.x + c.w / 2, c.y + c.h / 2, c.w * 0.6);
          if (ct !== null && ct <= closestT) {
            c.active = true;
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

    // Win condition is evaluated in update(dt) once chute energy throughput is balanced
  }

  function spawnSparkles(x, y, color = '#38f9d7', count = 10) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 35 + Math.random() * 85;
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.4 + Math.random() * 0.4,
        maxLife: 0.8,
        r: 2 + Math.random() * 2.5,
        color
      });
    }
  }

  canvas.addEventListener('mousemove', (e) => {
    if (inMenu) return;
    const p = screenToWorld(e.clientX, e.clientY);
    hoveredMirrorIdx = -1;
    state.mirrors.forEach((m, i) => {
      if (Math.hypot(p.x - m.x, p.y - m.y) <= MIRROR_HALF_LEN + 10) {
        hoveredMirrorIdx = i;
      }
    });
    canvas.style.cursor = hoveredMirrorIdx !== -1 ? 'pointer' : 'crosshair';
  });

  function adjustMirrorAngle(idx, deltaRad) {
    if (inMenu || levelWon || !state || !state.mirrors[idx]) return;
    selectedMirrorIdx = idx;
    const m = state.mirrors[idx];
    m.targetAngle += deltaRad;
    updateAngleReadout();
    playTone(deltaRad > 0 ? 480 : 390, 0.06, 'sine', 0.05);
    spawnSparkles(m.x, m.y, '#ffb703', 6);
  }

  function rotateMirrorAt(clientX, clientY, dir) {
    if (inMenu || levelWon) return;
    const p = screenToWorld(clientX, clientY);
    for (let i = 0; i < state.mirrors.length; i++) {
      const m = state.mirrors[i];
      if (Math.hypot(p.x - m.x, p.y - m.y) <= MIRROR_HALF_LEN + 12) {
        adjustMirrorAngle(i, dir * (Math.PI / 4));
        break;
      }
    }
  }

  canvas.addEventListener('click', (e) => {
    rotateMirrorAt(e.clientX, e.clientY, e.shiftKey ? -1 : 1);
  });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    rotateMirrorAt(e.clientX, e.clientY, -1);
  });

  canvas.addEventListener('wheel', (e) => {
    if (inMenu || levelWon) return;
    e.preventDefault();
    const idx = hoveredMirrorIdx !== -1 ? hoveredMirrorIdx : selectedMirrorIdx;
    const step = (e.deltaY > 0 ? 1 : -1) * (Math.PI / 36); // 5 deg
    adjustMirrorAngle(idx, step);
  }, { passive: false });

  window.addEventListener('keydown', (e) => {
    if (inMenu) return;
    if (e.key === 'r' || e.key === 'R') {
      loadLevel(currentLevelIdx);
      return;
    }
    if (levelWon) return;

    const step = (e.shiftKey ? 15 : 5) * (Math.PI / 180);
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A' || e.key === 'q' || e.key === 'Q') {
      e.preventDefault();
      adjustMirrorAngle(selectedMirrorIdx, -step);
    } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D' || e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      adjustMirrorAngle(selectedMirrorIdx, step);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      selectedMirrorIdx = (selectedMirrorIdx + 1) % state.mirrors.length;
      updateAngleReadout();
    }
  });

  // UI Listeners
  [btnLvl1, btnLvl2].forEach(btn => {
    btn.addEventListener('click', () => {
      selectedLevelIdx = Number(btn.dataset.level);
      btnLvl1.classList.toggle('active', selectedLevelIdx === 0);
      btnLvl2.classList.toggle('active', selectedLevelIdx === 1);
      startGame(selectedLevelIdx);
    });
  });

  btnStart.addEventListener('click', () => startGame(selectedLevelIdx));
  btnMenu.addEventListener('click', showMenu);
  btnWinMenu.addEventListener('click', showMenu);
  btnReset.addEventListener('click', () => loadLevel(currentLevelIdx));
  btnContinue.addEventListener('click', () => {
    if (levelLost) {
      loadLevel(currentLevelIdx);
    } else {
      loadLevel(currentLevelIdx + 1);
    }
  });
  btnSound.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    btnSound.textContent = soundEnabled ? '🔊' : '🔇';
  });

  // Glowing hyphae network paths (subtle, framed around the edges to keep playfield clear)
  const HYPHAE_BRANCHES = [
    [[40, 602], [110, 560], [190, 575], [270, 595]],
    [[110, 560], [140, 500], [95, 440]],
    [[960, 602], [880, 555], [790, 570], [710, 598]],
    [[880, 555], [855, 485], [910, 420]],
    [[35, 180], [85, 225], [65, 290]],
    [[965, 210], [915, 260], [935, 330]]
  ];

  // Draw central underground fungal-grove environment
  function drawFungalGrove() {
    // Dark soil & subterranean cavern backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, 0, WORLD_H);
    bgGrad.addColorStop(0, '#161129');
    bgGrad.addColorStop(0.35, '#0e0a1c');
    bgGrad.addColorStop(1, '#090612');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Sunlight entering from the top cavern opening
    const sunGrad = ctx.createLinearGradient(WORLD_W * 0.5, 0, WORLD_W * 0.5, WORLD_H * 0.78);
    sunGrad.addColorStop(0, 'rgba(255, 225, 130, 0.22)');
    sunGrad.addColorStop(0.45, 'rgba(255, 210, 110, 0.08)');
    sunGrad.addColorStop(1, 'rgba(255, 210, 110, 0)');
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.moveTo(WORLD_W * 0.36, 0);
    ctx.lineTo(WORLD_W * 0.64, 0);
    ctx.lineTo(WORLD_W * 0.80, WORLD_H * 0.78);
    ctx.lineTo(WORLD_W * 0.20, WORLD_H * 0.78);
    ctx.closePath();
    ctx.fill();

    // Dark soil ceiling & floor layers
    ctx.fillStyle = '#1b1118';
    ctx.fillRect(0, 0, WORLD_W, 18);
    ctx.fillStyle = '#181016';
    ctx.fillRect(0, WORLD_H - 22, WORLD_W, 22);
    ctx.fillStyle = '#2ec4b6';
    ctx.fillRect(0, WORLD_H - 22, WORLD_W, 3);

    // Glowing hyphae networks in the dark soil/edges
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 249, 215, 0.24)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (const branch of HYPHAE_BRANCHES) {
      ctx.beginPath();
      ctx.moveTo(branch[0][0], branch[0][1]);
      for (let i = 1; i < branch.length; i++) {
        ctx.lineTo(branch[i][0], branch[i][1]);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Hanging fungal tendrils from the top soil
    ctx.strokeStyle = 'rgba(56, 249, 215, 0.22)';
    ctx.lineWidth = 2.5;
    for (let x = 70; x < WORLD_W; x += 130) {
      const sway = Math.sin(time * 1.4 + x) * 6;
      ctx.beginPath();
      ctx.moveTo(x, 18);
      ctx.quadraticCurveTo(x + sway, 48, x + sway * 1.3, 74 + (x % 30));
      ctx.stroke();
    }

    // Fungal structures along the bottom soil (leaving center playfield clear)
    for (const m of GROVE_MUSHROOMS) {
      ctx.fillStyle = '#e0fbfc';
      ctx.fillRect(m.x - 5, m.y - m.stemH, 10, m.stemH);

      const g = ctx.createRadialGradient(m.x, m.y - m.stemH, 4, m.x, m.y - m.stemH, m.capR * 1.5);
      g.addColorStop(0, m.glow);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(m.x, m.y - m.stemH, m.capR * 1.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(m.x, m.y - m.stemH, m.capR, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
    }

    // Arcade frame border
    ctx.strokeStyle = '#38f9d7';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, WORLD_W - 3, WORLD_H - 3);
  }

  function drawWorld(dt) {
    ctx.fillStyle = '#070412';
    ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);

    ctx.save();
    ctx.translate(viewOffsetX, viewOffsetY);
    ctx.scale(viewScale, viewScale);

    // Tutorial hint banner on canvas for Level 1
    if (!inMenu && LEVELS[currentLevelIdx].tutorialHint) {
      ctx.save();
      ctx.fillStyle = 'rgba(18, 12, 40, 0.82)';
      ctx.strokeStyle = '#38f9d7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(WORLD_W / 2 - 310, 32, 620, 34, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#fff3b0';
      ctx.font = 'bold 14px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(LEVELS[currentLevelIdx].tutorialHint, WORLD_W / 2, 54);
      ctx.restore();
    }

    drawFungalGrove();

    // Hyphae guide pathways connecting emitter -> reflectors -> receivers -> chutes
    if (!inMenu && state) {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 249, 215, 0.22)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 7]);
      ctx.lineDashOffset = -time * 18;

      const pts = [
        { x: state.emitter.x, y: state.emitter.y },
        ...state.mirrors.map(m => ({ x: m.x, y: m.y }))
      ];

      // Connect emitter through reflector positions
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();

      // Branch hyphae pathways from reflectors to receivers and output chutes
      const lastMirror = state.mirrors[state.mirrors.length - 1];
      if (lastMirror) {
        for (const n of state.nodes) {
          ctx.beginPath();
          ctx.moveTo(lastMirror.x, lastMirror.y);
          ctx.lineTo(n.x, n.y);
          ctx.stroke();
        }
        if (state.chutes) {
          for (const c of state.chutes) {
            ctx.beginPath();
            ctx.moveTo(lastMirror.x, lastMirror.y);
            ctx.lineTo(c.x, c.y + c.h / 2);
            ctx.stroke();
          }
        }
      }
      ctx.restore();
    }

    // Ambient colorful spores
    for (const s of ambientSpores) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.y < -10) s.y = WORLD_H + 10;
      if (s.x < -10) s.x = WORLD_W + 10;
      if (s.x > WORLD_W + 10) s.x = -10;
      ctx.globalAlpha = 0.45 + 0.45 * Math.sin(time * 2.5 + s.phase);
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Walls
    for (const w of state.walls) {
      ctx.fillStyle = '#1b1438';
      ctx.strokeStyle = '#7209b7';
      ctx.lineWidth = 3;
      ctx.fillRect(w.x, w.y, w.w, w.h);
      ctx.strokeRect(w.x, w.y, w.w, w.h);
    }

    // Sunbeams (with animated directional flow & chevrons)
    for (const seg of beamSegments) {
      const dx = seg.x2 - seg.x1;
      const dy = seg.y2 - seg.y1;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const angle = Math.atan2(dy, dx);

      // Outer golden-cyan sunbeam glow
      ctx.strokeStyle = 'rgba(255, 224, 102, 0.28)';
      ctx.lineWidth = 15;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke();

      // Inner bright core
      ctx.strokeStyle = '#fff3b0';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(seg.x1, seg.y1);
      ctx.lineTo(seg.x2, seg.y2);
      ctx.stroke();

      // Animated directional photon pulses & chevrons moving along the beam
      const spacing = 42;
      const speed = 110;
      const offset = (time * speed) % spacing;
      ctx.save();
      for (let d = offset; d < len - 6; d += spacing) {
        const px = seg.x1 + (dx / len) * d;
        const py = seg.y1 + (dy / len) * d;

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(angle);

        // Glowing photon dot
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, 3, 0, Math.PI * 2);
        ctx.fill();

        // Directional chevron (>)
        ctx.strokeStyle = '#38f9d7';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-5, -5);
        ctx.lineTo(3, 0);
        ctx.lineTo(-5, 5);
        ctx.stroke();

        ctx.restore();
      }
      ctx.restore();
    }

    // Solar Receivers (with directional receiving surface)
    for (const n of state.nodes) {
      n.bloom += ((n.lit ? 1 : 0) - n.bloom) * Math.min(1, dt * 8);
      if (n.bloom > 0.02) {
        const g = ctx.createRadialGradient(n.x, n.y, 4, n.x, n.y, n.r + 20 * n.bloom);
        g.addColorStop(0, n.color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = 0.7 * n.bloom;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + 20 * n.bloom, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      ctx.save();
      ctx.translate(n.x, n.y);
      ctx.rotate(n.angle);

      // Armored back casing
      ctx.fillStyle = n.lit ? '#2b194d' : '#1b1438';
      ctx.strokeStyle = '#5a4a78';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, n.r, Math.PI * 0.45, Math.PI * 1.55);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Active receiving surface (front arc facing outward along +X in local space)
      ctx.strokeStyle = n.lit ? '#ffffff' : n.color;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(0, 0, n.r, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.stroke();

      // Inner core
      ctx.fillStyle = n.lit ? n.color : '#291e4a';
      ctx.beginPath();
      ctx.arc(0, 0, n.r * (0.42 + 0.22 * n.bloom), 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    // Sunlight Source (Emitter)
    const em = state.emitter;
    const emPulse = 34 + Math.sin(time * 4) * 4;
    const emGrad = ctx.createRadialGradient(em.x, em.y, 4, em.x, em.y, emPulse);
    emGrad.addColorStop(0, 'rgba(255, 243, 176, 0.98)');
    emGrad.addColorStop(0.5, 'rgba(255, 200, 87, 0.55)');
    emGrad.addColorStop(1, 'rgba(255, 200, 87, 0)');
    ctx.fillStyle = emGrad;
    ctx.beginPath();
    ctx.arc(em.x, em.y, emPulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffe066';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(em.x, em.y, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Parabolic Reflectors
    state.mirrors.forEach((m, idx) => {
      const hovered = !inMenu && idx === hoveredMirrorIdx;
      const selected = !inMenu && idx === selectedMirrorIdx;
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.angle);

      if (hovered || selected) {
        ctx.strokeStyle = selected ? 'rgba(56, 249, 215, 0.7)' : 'rgba(255, 183, 3, 0.55)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, MIRROR_HALF_LEN + 8, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Parabolic dish curve
      ctx.strokeStyle = selected ? '#38f9d7' : (hovered ? '#ffb703' : '#4cc9f0');
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-MIRROR_HALF_LEN, -6);
      ctx.quadraticCurveTo(0, 10, MIRROR_HALF_LEN, -6);
      ctx.stroke();

      // Inner reflective rim
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-MIRROR_HALF_LEN + 4, -4);
      ctx.quadraticCurveTo(0, 8, MIRROR_HALF_LEN - 4, -4);
      ctx.stroke();

      // Center hyphae-mount pivot
      ctx.fillStyle = '#ffb703';
      ctx.beginPath();
      ctx.arc(0, 2, 4.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();

      if (!inMenu && (selected || hovered)) {
        ctx.fillStyle = '#a8ffea';
        ctx.font = 'bold 12px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${formatDeg(m.angle)}°`, m.x, m.y - MIRROR_HALF_LEN - 14);
      }
    });

    // Competing Output Chutes
    if (state.chutes) {
      for (const c of state.chutes) {
        ctx.save();
        ctx.fillStyle = '#140f29';
        ctx.strokeStyle = c.active ? '#ffffff' : c.color;
        ctx.lineWidth = c.active ? 3.5 : 2.5;
        ctx.beginPath();
        ctx.roundRect(c.x, c.y, c.w, c.h, 10);
        ctx.fill();
        ctx.stroke();

        // Energy fill bar inside chute
        const fillH = ((c.h - 10) * c.energy) / 100;
        if (fillH > 0) {
          ctx.fillStyle = c.color;
          ctx.beginPath();
          ctx.roundRect(c.x + 5, c.y + c.h - 5 - fillH, c.w - 10, fillH, 6);
          ctx.fill();
        }

        // Chute label & percentage
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11px "Trebuchet MS", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(c.label, c.x + c.w / 2, c.y - 8);
        ctx.fillStyle = c.color;
        ctx.fillText(`${Math.round(c.energy)}%`, c.x + c.w / 2, c.y + c.h + 15);
        ctx.restore();
      }
    }

    // Dormant Spore Dead-End Zones (with clear warning effects)
    if (state.sporeZones) {
      for (const sz of state.sporeZones) {
        ctx.save();
        if (sz.phase === 'active') {
          const g = ctx.createRadialGradient(sz.x, sz.y, 4, sz.x, sz.y, sz.r * 1.4);
          g.addColorStop(0, 'rgba(255, 51, 102, 0.9)');
          g.addColorStop(1, 'rgba(255, 51, 102, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(sz.x, sz.y, sz.r * 1.4, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#ff3366';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(sz.x, sz.y, sz.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 11px "Trebuchet MS", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('BLOCKED', sz.x, sz.y + 4);
        } else if (sz.phase === 'warning') {
          const pulse = 0.5 + 0.5 * Math.sin(time * 18);
          ctx.strokeStyle = `rgba(255, 183, 3, ${0.4 + 0.6 * pulse})`;
          ctx.lineWidth = 3;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.arc(sz.x, sz.y, sz.r + (1 - sz.warnProgress) * 14, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = `rgba(255, 183, 3, ${0.18 + 0.22 * pulse})`;
          ctx.beginPath();
          ctx.arc(sz.x, sz.y, sz.r, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#ffb703';
          ctx.font = 'bold 12px "Trebuchet MS", sans-serif';
          ctx.textAlign = 'center';
          const secsLeft = Math.max(0.1, sz.warnDur * (1 - sz.warnProgress)).toFixed(1);
          ctx.fillText(`⚠ ${secsLeft}s`, sz.x, sz.y + 4);
        } else {
          ctx.strokeStyle = 'rgba(155, 93, 229, 0.35)';
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 6]);
          ctx.beginPath();
          ctx.arc(sz.x, sz.y, sz.r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.restore();
      }
    }

    // Sparkles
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

  function update(dt) {
    let mirrorsMoving = false;
    for (const m of state.mirrors) {
      const diff = m.targetAngle - m.angle;
      if (Math.abs(diff) > 0.001) {
        m.angle += diff * Math.min(1, dt * 16);
        mirrorsMoving = true;
      } else {
        m.angle = m.targetAngle;
      }
    }
    if (mirrorsMoving) {
      recomputeBeam();
    }

    // Update periodic Dormant Spore Dead-End Zones
    if (!inMenu && state.sporeZones) {
      let zoneChanged = false;
      for (const sz of state.sporeZones) {
        const t = (time + sz.offset) % sz.period;
        const warnStart = sz.period - sz.activeDur - sz.warnDur;
        const activeStart = sz.period - sz.activeDur;

        let newPhase = 'dormant';
        let newActive = false;
        if (t >= activeStart) {
          newPhase = 'active';
          newActive = true;
          sz.warnProgress = 1;
        } else if (t >= warnStart) {
          newPhase = 'warning';
          sz.warnProgress = (t - warnStart) / sz.warnDur;
        } else {
          sz.warnProgress = 0;
        }

        if (sz.active !== newActive) {
          sz.active = newActive;
          zoneChanged = true;
        }
        sz.phase = newPhase;
      }
      if (zoneChanged) {
        recomputeBeam();
      }
    }

    // Update competing output chute energy throughput
    if (!inMenu && state.chutes) {
      const isLevel2 = currentLevelIdx === 1;
      const drainRate = isLevel2 ? 14 : 8;
      for (const c of state.chutes) {
        if (c.active) {
          c.energy = Math.min(100, c.energy + dt * 28);
        } else {
          c.energy = Math.max(0, c.energy - dt * drainRate);
        }
      }
      const eA = state.chutes[0].energy;
      const eB = state.chutes[1].energy;

      // Accumulate score when chutes receive energy
      if (!levelWon && !levelLost && (state.chutes[0].active || state.chutes[1].active)) {
        score += dt * 15;
      }

      // Countdown timer
      if (!levelWon && !levelLost) {
        timeRemaining = Math.max(0, timeRemaining - dt);
        updateHUD();

        if (timeRemaining <= 0) {
          levelLost = true;
          playTone(220, 0.25, 'sawtooth', 0.08);
          winSubtitleEl.textContent = 'Time expired before the fungal network was balanced!';
          btnContinue.textContent = 'RETRY LEVEL ↺';
          winBannerEl.classList.remove('hidden');
          return;
        }
      }
      // Level 2 requires tighter balance (both >= 55% and within 15%)
      const allLit = state.nodes.length > 0 && state.nodes.every(n => n.lit);
      const minEnergy = isLevel2 ? 55 : 40;
      const maxDiff = isLevel2 ? 15 : 20;
      const balanced = eA >= minEnergy && eB >= minEnergy && Math.abs(eA - eB) <= maxDiff;

      if (allLit && balanced && !levelWon) {
        levelWon = true;
        playTone(523.25, 0.16, 'triangle', 0.1);
        setTimeout(() => playTone(659.25, 0.2, 'triangle', 0.1), 110);
        setTimeout(() => playTone(783.99, 0.3, 'sine', 0.1), 220);

        if (currentLevelIdx === LEVELS.length - 1) {
          winSubtitleEl.textContent = 'Balanced energy achieved across the entire Fungal Grove!';
          btnContinue.textContent = 'PLAY AGAIN ↺';
        } else {
          winSubtitleEl.textContent = 'Solar receivers lit & chute energy balanced!';
          btnContinue.textContent = 'NEXT LEVEL →';
        }
        setTimeout(() => {
          if (levelWon && !inMenu) winBannerEl.classList.remove('hidden');
        }, 420);
      }
    }
  }

  let lastTime = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    time += dt;
    update(dt);
    drawWorld(dt);
    requestAnimationFrame(loop);
  }

  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
  loadLevel(0);
  requestAnimationFrame(loop);
})();

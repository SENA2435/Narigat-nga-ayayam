const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const deathCountEl = document.getElementById("deathCount");
const bestTimeEl = document.getElementById("bestTime");
const runTimeEl = document.getElementById("runTime");
const levelValueEl = document.getElementById("levelValue");
const messageEl = document.getElementById("message");
const gameShellEl = document.querySelector(".game-shell");

const quips = [
  "You died. Again.",
  "Pain is progress.",
  "That trap had your name on it.",
  "One more run.",
  "Learning by exploding.",
  "Almost looked intentional.",
];

const input = {
  left: false,
  right: false,
  jump: false,
  down: false,
};

const TOTAL_LEVELS = 15;

function getInitialLevel() {
  const configured = Number(window.GAME_CONFIG?.startLevel || 1);
  if (Number.isNaN(configured)) {
    return 1;
  }
  return Math.max(1, Math.min(TOTAL_LEVELS, Math.floor(configured)));
}

const world = {
  gravity: 1800,
  platforms: [],
  collapsingPlatforms: [],
  spikes: [],
  proximitySpikes: [],
  movingHazards: [],
  fallingHazards: [],
  chasers: [],
  items: [],
  floorSplit: {
    enabled: false,
    x: 300,
    w: 120,
    state: "idle",
    stateUntil: 0,
    nextEventAt: 0,
  },
  fallingConfig: {
    enabled: false,
    activated: false,
    minDelayMs: 1500,
    maxDelayMs: 2500,
    maxActive: 0,
    fallAccel: 1200,
    maxSpeed: 860,
    size: 24,
    nextSpawnAt: 0,
  },
  checkpoint: { x: 0, y: 0, w: 18, h: 36, active: false },
  checkpointMotion: {
    enabled: false,
    baseX: 0,
    baseY: 0,
    rangeX: 0,
    rangeY: 0,
    speed: 0,
    phaseX: 0,
    phaseY: 0,
  },
  goal: { x: 0, y: 0, w: 20, h: 36 },
};

const player = {
  x: 40,
  y: 460,
  w: 22,
  h: 30,
  vx: 0,
  vy: 0,
  speed: 260,
  jumpPower: 650,
  onGround: false,
  coyoteTimer: 0,
  jumpBuffer: 0,
};

const gameState = {
  deaths: 0,
  runStart: performance.now(),
  levelStart: performance.now(),
  won: false,
  isGameOver: false,
  level: getInitialLevel(),
  totalLevels: TOTAL_LEVELS,
  bestTime: Number(localStorage.getItem("dieAgainBest") || NaN),
  respawn: { x: 40, y: 460 },
  checkpointRespawn: { x: 40, y: 460 },
  lastTime: performance.now(),
  shakeTime: 0,
  shakeMagnitude: 0,
  itemRemaining: 0,
  audioCtx: null,
  musicOsc: null,
  musicGain: null,
  musicNextNoteAt: 0,
  musicNoteIndex: 0,
  moveSfxNextAt: 0,
};

let gameOverOverlayEl = null;
let gameOverRestartBtnEl = null;
let winOverlayEl = null;
let winRestartBtnEl = null;

function ensureGameOverUI() {
  if (gameOverOverlayEl) {
    return;
  }

  gameOverOverlayEl = document.createElement("div");
  gameOverOverlayEl.className = "game-over-overlay";
  gameOverOverlayEl.innerHTML = `
    <div class="game-over-panel" role="dialog" aria-live="assertive" aria-label="Game over dialog">
      <h2>Game Over</h2>
      <p>You got eliminated. Try again.</p>
      <button type="button" id="restartBtn">Restart</button>
    </div>
  `;

  gameShellEl?.appendChild(gameOverOverlayEl);
  gameOverRestartBtnEl = gameOverOverlayEl.querySelector("#restartBtn");
  gameOverRestartBtnEl?.addEventListener("click", () => {
    restartAfterGameOver();
  });
}

function showGameOverUI() {
  ensureGameOverUI();
  if (!gameOverOverlayEl) return;
  gameOverOverlayEl.classList.add("visible");
  gameOverRestartBtnEl?.focus();
}

function hideGameOverUI() {
  if (!gameOverOverlayEl) return;
  gameOverOverlayEl.classList.remove("visible");
}

function ensureWinUI() {
  if (winOverlayEl) {
    return;
  }

  winOverlayEl = document.createElement("div");
  winOverlayEl.className = "win-overlay";
  winOverlayEl.innerHTML = `
    <div class="win-panel" role="dialog" aria-live="assertive" aria-label="Win dialog">
      <h2>yo bet da gim</h2>
      <p>Level 10 completed.</p>
      <button type="button" id="winRestartBtn">Play Again</button>
    </div>
  `;

  gameShellEl?.appendChild(winOverlayEl);
  winRestartBtnEl = winOverlayEl.querySelector("#winRestartBtn");
  winRestartBtnEl?.addEventListener("click", () => {
    resetRun();
  });
}

function showWinUI() {
  ensureWinUI();
  if (!winOverlayEl) return;
  winOverlayEl.classList.add("visible");
  winRestartBtnEl?.focus();
}

function hideWinUI() {
  if (!winOverlayEl) return;
  winOverlayEl.classList.remove("visible");
}

function restartAfterGameOver() {
  gameState.isGameOver = false;
  hideGameOverUI();
  hideWinUI();
  loadLevel(gameState.level, false);
  showMessage(`Level ${gameState.level} restarted.`, "success", 700);
}

if (!Number.isNaN(gameState.bestTime)) {
  bestTimeEl.textContent = gameState.bestTime.toFixed(1);
}

function rectsOverlap(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function randomRange(min, max) {
  return min + Math.random() * (max - min);
}

function tuneRouteByLevel(route, level) {
  const tuned = route.map((segment) => ({ ...segment }));

  if (level === 2) {
    for (let i = 0; i < tuned.length; i += 1) {
      tuned[i].y = clamp(tuned[i].y + (i % 2 === 0 ? 16 : -18), 110, 450);
      tuned[i].x = clamp(tuned[i].x + (i % 2 === 0 ? -12 : 16), 24, 920 - tuned[i].w);
    }
  } else if (level === 3) {
    for (let i = 0; i < tuned.length; i += 1) {
      tuned[i].w = clamp(tuned[i].w - (i % 3 === 0 ? 8 : 0), 66, 160);
      if (i >= 3 && i <= 6) {
        tuned[i].y = clamp(tuned[i].y + 24, 110, 450);
      }
    }
  } else if (level === 4) {
    for (let i = 0; i < tuned.length; i += 1) {
      tuned[i].y = clamp(tuned[i].y + Math.sin(i * 1.25) * 26, 110, 450);
      tuned[i].w = clamp(tuned[i].w - (i % 2 === 1 ? 10 : 0), 62, 150);
    }
  } else if (level === 5) {
    for (let i = 0; i < tuned.length; i += 1) {
      tuned[i].x = clamp(tuned[i].x + (i % 3 === 1 ? 22 : -10), 24, 920 - tuned[i].w);
      tuned[i].w = clamp(tuned[i].w - 8, 60, 150);
    }
  } else if (level === 6) {
    for (let i = 0; i < tuned.length; i += 1) {
      const zig = i % 4;
      tuned[i].y = clamp(tuned[i].y + (zig < 2 ? 20 : -14), 106, 452);
      tuned[i].x = clamp(tuned[i].x + (zig === 1 || zig === 2 ? 18 : -12), 24, 920 - tuned[i].w);
    }
  } else if (level === 7) {
    for (let i = 0; i < tuned.length; i += 1) {
      tuned[i].w = clamp(tuned[i].w - 12, 54, 140);
      if (i % 2 === 0) {
        tuned[i].y = clamp(tuned[i].y - 14, 100, 448);
      }
    }
  } else if (level === 8) {
    for (let i = 0; i < tuned.length; i += 1) {
      tuned[i].x = clamp(tuned[i].x + Math.cos(i * 0.9) * 26, 24, 920 - tuned[i].w);
      tuned[i].y = clamp(tuned[i].y + (i % 3 === 0 ? -18 : 14), 96, 448);
      tuned[i].w = clamp(tuned[i].w - 14, 52, 136);
    }
  } else if (level === 9) {
    for (let i = 0; i < tuned.length; i += 1) {
      tuned[i].w = clamp(tuned[i].w - 16, 50, 130);
      tuned[i].x = clamp(tuned[i].x + (i % 2 === 0 ? -16 : 20), 24, 920 - tuned[i].w);
      tuned[i].y = clamp(tuned[i].y + (i % 4 === 0 ? 18 : -8), 96, 446);
    }
  } else if (level === 10) {
    for (let i = 0; i < tuned.length; i += 1) {
      tuned[i].w = clamp(tuned[i].w - 18, 46, 126);
      tuned[i].x = clamp(tuned[i].x + Math.sin(i * 1.3) * 30, 24, 920 - tuned[i].w);
      tuned[i].y = clamp(tuned[i].y + Math.cos(i * 0.8) * 20, 94, 444);
    }
  }

  return tuned;
}

function getExtraPlatformsForLevel(level) {
  if (level === 1) {
    return [{ x: 520, y: 410, w: 78, h: 12 }];
  }
  if (level === 2) {
    return [{ x: 600, y: 332, w: 70, h: 12 }];
  }
  if (level === 3) {
    return [
      { x: 248, y: 294, w: 66, h: 12 },
      { x: 700, y: 152, w: 72, h: 12 },
    ];
  }
  if (level === 4) {
    return [{ x: 150, y: 260, w: 64, h: 12 }];
  }
  if (level === 5) {
    return [
      { x: 438, y: 230, w: 60, h: 12 },
      { x: 770, y: 284, w: 56, h: 12 },
    ];
  }
  if (level === 6) {
    return [
      { x: 322, y: 174, w: 54, h: 12 },
      { x: 822, y: 132, w: 52, h: 12 },
    ];
  }
  if (level === 7) {
    return [
      { x: 124, y: 318, w: 52, h: 12 },
      { x: 524, y: 152, w: 48, h: 12 },
    ];
  }
  if (level === 8) {
    return [
      { x: 286, y: 134, w: 46, h: 12 },
      { x: 668, y: 118, w: 46, h: 12 },
    ];
  }
  if (level === 9) {
    return [
      { x: 178, y: 170, w: 44, h: 12 },
      { x: 814, y: 154, w: 44, h: 12 },
    ];
  }
  return [
    { x: 244, y: 128, w: 42, h: 12 },
    { x: 608, y: 116, w: 42, h: 12 },
    { x: 804, y: 96, w: 40, h: 12 },
  ];
}

function triggerScreenShake(duration, magnitude) {
  gameState.shakeTime = Math.max(gameState.shakeTime, duration);
  gameState.shakeMagnitude = Math.max(gameState.shakeMagnitude, magnitude);
}

function ensureAudioContext() {
  if (!gameState.audioCtx) {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) {
      return null;
    }
    gameState.audioCtx = new AudioContextCtor();
  }

  if (gameState.audioCtx.state === "suspended") {
    gameState.audioCtx.resume().catch(() => {});
  }

  if (!gameState.musicOsc) {
    const musicGain = gameState.audioCtx.createGain();
    musicGain.gain.setValueAtTime(0.025, gameState.audioCtx.currentTime);
    musicGain.connect(gameState.audioCtx.destination);

    const musicOsc = gameState.audioCtx.createOscillator();
    musicOsc.type = "triangle";
    musicOsc.frequency.setValueAtTime(220, gameState.audioCtx.currentTime);
    musicOsc.connect(musicGain);
    musicOsc.start();

    gameState.musicGain = musicGain;
    gameState.musicOsc = musicOsc;
    gameState.musicNextNoteAt = gameState.audioCtx.currentTime;
    gameState.musicNoteIndex = 0;
  }

  return gameState.audioCtx;
}

function updateAudio(moveDir, verticalDir) {
  if (!gameState.audioCtx || !gameState.musicOsc) {
    return;
  }

  const audioCtx = gameState.audioCtx;
  const melody = [220, 261.63, 293.66, 329.63, 392, 329.63, 293.66, 261.63];

  while (gameState.musicNextNoteAt <= audioCtx.currentTime + 0.05) {
    const freq = melody[gameState.musicNoteIndex % melody.length];
    gameState.musicOsc.frequency.setValueAtTime(freq, gameState.musicNextNoteAt);
    gameState.musicNoteIndex += 1;
    gameState.musicNextNoteAt += 0.32;
  }

  const isMoving = moveDir !== 0 || verticalDir !== 0;
  if (!isMoving || audioCtx.currentTime < gameState.moveSfxNextAt) {
    return;
  }

  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  const now = audioCtx.currentTime;
  const baseFreq = gameState.level === 10 ? 240 : 180;

  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(baseFreq, now);
  osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.8, now + 0.06);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.03, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);

  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.09);
  gameState.moveSfxNextAt = now + 0.13;
}

function playWarningBeep() {
  const audioCtx = ensureAudioContext();
  if (!audioCtx) {
    return;
  }

  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  osc.type = "square";
  osc.frequency.setValueAtTime(880, now);
  osc.frequency.exponentialRampToValueAtTime(520, now + 0.12);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.12, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);

  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.14);
}

function scheduleSplitEvent(now, level) {
  world.floorSplit.nextEventAt = now + randomRange(2200, 4200) - level * 80;
}

function scheduleFallingSpawn(now) {
  const cfg = world.fallingConfig;
  cfg.nextSpawnAt = now + randomRange(cfg.minDelayMs, cfg.maxDelayMs);
}

const LEVEL_BLUEPRINTS = [
  {
    route: [
      { x: 96, y: 430, w: 150, h: 16 },
      { x: 272, y: 385, w: 132, h: 16 },
      { x: 430, y: 340, w: 128, h: 16 },
      { x: 586, y: 292, w: 120, h: 16 },
      { x: 730, y: 245, w: 116, h: 16 },
      { x: 816, y: 196, w: 104, h: 16 },
    ],
    groundSpikes: [
      { x: 252, w: 72 },
      { x: 410, w: 84 },
    ],
    routeSpikes: [2],
    movers: [
      { routeIndex: 3, size: 24, range: 44, speed: 1.6, phase: 0.2, offsetY: 8 },
    ],
    checkpoint: { routeIndex: 5, dx: 78, dy: 0 },
  },
  {
    route: [
      { x: 80, y: 416, w: 124, h: 16 },
      { x: 248, y: 410, w: 92, h: 16 },
      { x: 380, y: 360, w: 112, h: 16 },
      { x: 528, y: 355, w: 88, h: 16 },
      { x: 662, y: 298, w: 118, h: 16 },
      { x: 802, y: 246, w: 102, h: 16 },
      { x: 660, y: 200, w: 96, h: 16 },
    ],
    groundSpikes: [
      { x: 190, w: 68 },
      { x: 324, w: 62 },
      { x: 510, w: 74 },
    ],
    routeSpikes: [2, 4],
    movers: [
      { routeIndex: 1, size: 24, range: 54, speed: 1.9, phase: 0.7, offsetY: 8 },
    ],
    checkpoint: { routeIndex: 6, dx: 70, dy: 0 },
  },
  {
    route: [
      { x: 110, y: 430, w: 120, h: 16 },
      { x: 290, y: 378, w: 118, h: 16 },
      { x: 505, y: 334, w: 104, h: 16 },
      { x: 690, y: 286, w: 112, h: 16 },
      { x: 530, y: 242, w: 94, h: 16 },
      { x: 350, y: 210, w: 104, h: 16 },
      { x: 170, y: 178, w: 100, h: 16 },
      { x: 318, y: 142, w: 96, h: 16 },
      { x: 530, y: 116, w: 104, h: 16 },
    ],
    groundSpikes: [
      { x: 250, w: 80 },
      { x: 438, w: 94 },
      { x: 700, w: 92 },
    ],
    routeSpikes: [3, 5],
    movers: [
      { routeIndex: 2, size: 25, range: 62, speed: 2.0, phase: 1.0, offsetY: 10 },
      { routeIndex: 6, size: 24, range: 42, speed: 2.2, phase: 2.0, offsetY: 10 },
    ],
    checkpoint: { routeIndex: 8, dx: 74, dy: 0 },
  },
  {
    route: [
      { x: 92, y: 432, w: 120, h: 16 },
      { x: 250, y: 398, w: 84, h: 16 },
      { x: 374, y: 358, w: 80, h: 16 },
      { x: 496, y: 322, w: 78, h: 16 },
      { x: 620, y: 286, w: 78, h: 16 },
      { x: 744, y: 244, w: 82, h: 16 },
      { x: 824, y: 198, w: 92, h: 16 },
      { x: 670, y: 168, w: 90, h: 16 },
    ],
    groundSpikes: [
      { x: 212, w: 66 },
      { x: 334, w: 66 },
      { x: 454, w: 66 },
      { x: 578, w: 66 },
    ],
    routeSpikes: [2, 3, 4],
    movers: [
      { routeIndex: 5, size: 24, range: 66, speed: 2.1, phase: 0.6, offsetY: 12 },
      { routeIndex: 1, size: 24, range: 42, speed: 2.0, phase: 2.3, offsetY: 8 },
    ],
    checkpoint: { routeIndex: 7, dx: 68, dy: 0 },
  },
  {
    route: [
      { x: 84, y: 424, w: 104, h: 16 },
      { x: 226, y: 372, w: 104, h: 16 },
      { x: 366, y: 326, w: 104, h: 16 },
      { x: 510, y: 280, w: 104, h: 16 },
      { x: 656, y: 236, w: 104, h: 16 },
      { x: 808, y: 192, w: 96, h: 16 },
      { x: 646, y: 148, w: 82, h: 16 },
      { x: 486, y: 178, w: 76, h: 16 },
      { x: 322, y: 206, w: 76, h: 16 },
    ],
    groundSpikes: [
      { x: 176, w: 70 },
      { x: 328, w: 84 },
      { x: 484, w: 84 },
      { x: 640, w: 84 },
    ],
    routeSpikes: [2, 4, 7],
    movers: [
      { routeIndex: 0, size: 24, range: 56, speed: 2.1, phase: 0.4, offsetY: 12 },
      { routeIndex: 4, size: 25, range: 74, speed: 2.3, phase: 1.4, offsetY: 10 },
    ],
    checkpoint: { routeIndex: 5, dx: 66, dy: 0 },
  },
  {
    route: [
      { x: 94, y: 438, w: 92, h: 16 },
      { x: 230, y: 392, w: 86, h: 16 },
      { x: 354, y: 348, w: 82, h: 16 },
      { x: 476, y: 304, w: 78, h: 16 },
      { x: 600, y: 260, w: 74, h: 16 },
      { x: 728, y: 218, w: 74, h: 16 },
      { x: 838, y: 174, w: 80, h: 16 },
      { x: 706, y: 140, w: 72, h: 16 },
      { x: 562, y: 168, w: 72, h: 16 },
      { x: 418, y: 198, w: 72, h: 16 },
    ],
    groundSpikes: [
      { x: 168, w: 64 },
      { x: 286, w: 64 },
      { x: 404, w: 64 },
      { x: 522, w: 64 },
      { x: 640, w: 64 },
    ],
    routeSpikes: [3, 5, 8],
    movers: [
      { routeIndex: 2, size: 24, range: 64, speed: 2.3, phase: 1.1, offsetY: 10 },
      { routeIndex: 6, size: 26, range: 72, speed: 2.4, phase: 2.1, offsetY: 8 },
      { routeIndex: 8, size: 25, range: 46, speed: 2.5, phase: 3.0, offsetY: 8 },
    ],
    checkpoint: { routeIndex: 7, dx: 54, dy: 0 },
  },
  {
    route: [
      { x: 84, y: 430, w: 96, h: 16 },
      { x: 226, y: 398, w: 74, h: 16 },
      { x: 342, y: 360, w: 74, h: 16 },
      { x: 456, y: 322, w: 70, h: 16 },
      { x: 570, y: 286, w: 70, h: 16 },
      { x: 688, y: 250, w: 70, h: 16 },
      { x: 804, y: 212, w: 82, h: 16 },
      { x: 670, y: 174, w: 74, h: 16 },
      { x: 526, y: 202, w: 66, h: 16 },
      { x: 390, y: 232, w: 66, h: 16 },
      { x: 262, y: 262, w: 66, h: 16 },
    ],
    groundSpikes: [
      { x: 150, w: 60 },
      { x: 264, w: 60 },
      { x: 378, w: 60 },
      { x: 492, w: 60 },
      { x: 606, w: 60 },
      { x: 720, w: 60 },
    ],
    routeSpikes: [2, 4, 6, 8],
    movers: [
      { routeIndex: 1, size: 24, range: 74, speed: 2.5, phase: 0.4, offsetY: 8 },
      { routeIndex: 5, size: 26, range: 84, speed: 2.6, phase: 1.8, offsetY: 8 },
      { routeIndex: 10, size: 24, range: 58, speed: 2.5, phase: 2.8, offsetY: 10 },
    ],
    checkpoint: { routeIndex: 6, dx: 58, dy: 0 },
  },
  {
    route: [
      { x: 102, y: 434, w: 88, h: 16 },
      { x: 234, y: 404, w: 72, h: 16 },
      { x: 344, y: 370, w: 68, h: 16 },
      { x: 454, y: 332, w: 64, h: 16 },
      { x: 560, y: 296, w: 62, h: 16 },
      { x: 662, y: 258, w: 62, h: 16 },
      { x: 764, y: 220, w: 70, h: 16 },
      { x: 846, y: 178, w: 74, h: 16 },
      { x: 720, y: 146, w: 66, h: 16 },
      { x: 592, y: 172, w: 60, h: 16 },
      { x: 468, y: 198, w: 60, h: 16 },
    ],
    groundSpikes: [
      { x: 196, w: 58 },
      { x: 300, w: 58 },
      { x: 404, w: 58 },
      { x: 508, w: 58 },
      { x: 612, w: 58 },
      { x: 716, w: 58 },
    ],
    routeSpikes: [1, 3, 5, 7, 9],
    movers: [
      { routeIndex: 2, size: 26, range: 76, speed: 2.6, phase: 0.8, offsetY: 8 },
      { routeIndex: 6, size: 27, range: 86, speed: 2.7, phase: 1.9, offsetY: 8 },
      { routeIndex: 9, size: 26, range: 58, speed: 2.8, phase: 3.1, offsetY: 8 },
      { routeIndex: 10, size: 25, range: 52, speed: 2.7, phase: 4.0, offsetY: 10 },
    ],
    checkpoint: { routeIndex: 7, dx: 52, dy: 0 },
  },
  {
    route: [
      { x: 92, y: 434, w: 84, h: 16 },
      { x: 216, y: 404, w: 66, h: 16 },
      { x: 324, y: 376, w: 62, h: 16 },
      { x: 430, y: 348, w: 58, h: 16 },
      { x: 536, y: 318, w: 56, h: 16 },
      { x: 640, y: 288, w: 56, h: 16 },
      { x: 742, y: 256, w: 58, h: 16 },
      { x: 840, y: 224, w: 76, h: 16 },
      { x: 716, y: 188, w: 56, h: 16 },
      { x: 604, y: 212, w: 54, h: 16 },
      { x: 494, y: 236, w: 54, h: 16 },
      { x: 388, y: 262, w: 56, h: 16 },
    ],
    groundSpikes: [
      { x: 164, w: 56 },
      { x: 262, w: 56 },
      { x: 360, w: 56 },
      { x: 458, w: 56 },
      { x: 556, w: 56 },
      { x: 654, w: 56 },
      { x: 752, w: 56 },
    ],
    routeSpikes: [2, 4, 6, 8, 10],
    movers: [
      { routeIndex: 1, size: 26, range: 84, speed: 2.8, phase: 0.3, offsetY: 8 },
      { routeIndex: 5, size: 28, range: 92, speed: 2.9, phase: 1.4, offsetY: 8 },
      { routeIndex: 8, size: 27, range: 62, speed: 2.9, phase: 2.4, offsetY: 8 },
      { routeIndex: 11, size: 26, range: 58, speed: 3.0, phase: 3.6, offsetY: 10 },
    ],
    checkpoint: { routeIndex: 7, dx: 50, dy: 0 },
  },
  {
    route: [
      { x: 86, y: 436, w: 78, h: 16 },
      { x: 198, y: 410, w: 62, h: 16 },
      { x: 300, y: 382, w: 58, h: 16 },
      { x: 402, y: 354, w: 54, h: 16 },
      { x: 502, y: 326, w: 52, h: 16 },
      { x: 602, y: 298, w: 52, h: 16 },
      { x: 700, y: 268, w: 54, h: 16 },
      { x: 796, y: 238, w: 62, h: 16 },
      { x: 864, y: 204, w: 62, h: 16 },
      { x: 742, y: 172, w: 52, h: 16 },
      { x: 636, y: 194, w: 50, h: 16 },
      { x: 530, y: 216, w: 50, h: 16 },
      { x: 426, y: 240, w: 50, h: 16 },
    ],
    groundSpikes: [
      { x: 140, w: 54 },
      { x: 232, w: 54 },
      { x: 324, w: 54 },
      { x: 416, w: 54 },
      { x: 508, w: 54 },
      { x: 600, w: 54 },
      { x: 692, w: 54 },
      { x: 784, w: 54 },
    ],
    routeSpikes: [1, 3, 5, 7, 9, 11],
    movers: [
      { routeIndex: 0, size: 26, range: 88, speed: 2.9, phase: 0.2, offsetY: 8 },
      { routeIndex: 4, size: 28, range: 98, speed: 3.1, phase: 1.2, offsetY: 8 },
      { routeIndex: 8, size: 28, range: 72, speed: 3.2, phase: 2.2, offsetY: 8 },
      { routeIndex: 10, size: 27, range: 70, speed: 3.2, phase: 3.2, offsetY: 8 },
      { routeIndex: 12, size: 26, range: 66, speed: 3.3, phase: 4.1, offsetY: 10 },
    ],
    checkpoint: { routeIndex: 8, dx: 40, dy: 0 },
  },
];

function buildLevel(level) {
  const d = level - 1;
  const start = { x: 40, y: 460 };
  const blueprint = LEVEL_BLUEPRINTS[Math.max(0, Math.min(TOTAL_LEVELS - 1, d))];
  const route = tuneRouteByLevel(blueprint.route, level);
  const extraPlatforms = getExtraPlatformsForLevel(level);
  const isLevelTen = level === 10;
  const activeRoute = isLevelTen ? [] : route;
  const activeExtraPlatforms = isLevelTen ? [] : extraPlatforms;

  const platforms = [
    { x: 0, y: 500, w: 960, h: 40 },
    { x: 0, y: 0, w: 16, h: 540 },
    { x: 944, y: 0, w: 16, h: 540 },
    ...activeRoute,
    ...activeExtraPlatforms,
  ];

  const collapsingPlatforms = [];
  const trapCandidates = (level >= 6 && level <= 9)
    ? activeExtraPlatforms.slice(0, 2)
    : [];
  const collapseDifficultyByLevel = {
    6: { initialFallVy: 120, maxFallVy: 1040, resetDelayMs: 1000, riseSpeed: 520, triggerPadding: 0 },
    7: { initialFallVy: 145, maxFallVy: 1120, resetDelayMs: 900, riseSpeed: 510, triggerPadding: 8 },
    8: { initialFallVy: 175, maxFallVy: 1220, resetDelayMs: 820, riseSpeed: 500, triggerPadding: 16 },
    9: { initialFallVy: 240, maxFallVy: 1480, resetDelayMs: 620, riseSpeed: 440, triggerPadding: 28 },
  };
  const collapseDifficulty = collapseDifficultyByLevel[level] || collapseDifficultyByLevel[6];

  if (level === 9) {
    const extraTrap = route[9];
    if (extraTrap) {
      trapCandidates.push(extraTrap);
    }
  }

  if (trapCandidates.length > 0) {

    for (const trap of trapCandidates) {
      collapsingPlatforms.push({
        x: trap.x,
        y: trap.y,
        baseY: trap.y,
        w: trap.w,
        h: trap.h,
        state: "idle",
        oneShot: false,
        initialFallVy: collapseDifficulty.initialFallVy,
        maxFallVy: collapseDifficulty.maxFallVy,
        resetDelayMs: collapseDifficulty.resetDelayMs,
        riseSpeed: collapseDifficulty.riseSpeed,
        triggerPadding: collapseDifficulty.triggerPadding,
        resetAt: 0,
        vy: 0,
      });
    }

    for (const trap of trapCandidates) {
      const index = platforms.findIndex(
        (p) => p.x === trap.x && p.y === trap.y && p.w === trap.w && p.h === trap.h,
      );
      if (index >= 0) {
        platforms.splice(index, 1);
      }
    }
  }

  const spikes = [];
  const proximitySpikes = [];
  if (level >= 6 && level <= 9) {
    const spikeDifficultyByLevel = {
      6: { triggerRangeX: 48, triggerRangeY: 40, widthScale: 0.7, targets: [4] },
      7: { triggerRangeX: 54, triggerRangeY: 44, widthScale: 0.74, targets: [4] },
      8: { triggerRangeX: 60, triggerRangeY: 48, widthScale: 0.78, targets: [4, 7] },
      9: { triggerRangeX: 74, triggerRangeY: 58, widthScale: 0.88, targets: [2, 4, 7, 10] },
    };
    const spikeDifficulty = spikeDifficultyByLevel[level] || spikeDifficultyByLevel[6];
    for (const targetIndex of spikeDifficulty.targets) {
      const lane = route[targetIndex];
      if (!lane) {
        continue;
      }

      const spikeWidth = clamp(Math.floor(lane.w * spikeDifficulty.widthScale), 30, 68);
      proximitySpikes.push({
        x: lane.x + lane.w * 0.5 - spikeWidth / 2,
        y: lane.y - 16,
        w: spikeWidth,
        h: 16,
        active: false,
        used: false,
        activeUntil: 0,
        durationMs: level === 9 ? 1000 : 700,
        hideAfterDuration: level === 9,
        triggerRangeX: spikeDifficulty.triggerRangeX,
        triggerRangeY: spikeDifficulty.triggerRangeY,
      });
    }
  }

  if (level <= 5) {
    for (const base of blueprint.groundSpikes) {
      spikes.push({ x: base.x, y: 484, w: base.w, h: 16 });
    }

    for (const routeIndex of blueprint.routeSpikes) {
      const target = route[routeIndex % route.length];
      const width = 34 + Math.floor(d / 3) * 2;
      spikes.push({
        x: target.x + target.w * 0.5 - width / 2,
        y: target.y - 16,
        w: width,
        h: 16,
      });
    }

    const extraRouteSpikes = Math.floor(d / 2);
    for (let i = 0; i < extraRouteSpikes; i += 1) {
      const target = route[(i * 2 + d) % route.length];
      const width = 28 + (i % 3) * 6;
      spikes.push({
        x: target.x + target.w * (0.35 + (i % 2) * 0.3) - width / 2,
        y: target.y - 16,
        w: width,
        h: 16,
      });
    }
  }

  const movingHazards = [];
  if (level <= 5) {
    for (const mover of blueprint.movers) {
      const lane = route[mover.routeIndex % route.length];
      const size = mover.size + Math.floor(d / 3);
      const baseX = lane.x + lane.w * 0.5 - size / 2;
      movingHazards.push({
        x: baseX,
        y: lane.y - size - mover.offsetY,
        w: size,
        h: size,
        baseX,
        range: mover.range + d * 4,
        speed: mover.speed + d * 0.08,
        phase: mover.phase + d * 0.15,
      });
    }
  }

  const chasers = [];
  if (level === 10) {
    chasers.push({ x: 120, y: 140, w: 26, h: 26, speed: 210 });
  }

  const checkpointLane = isLevelTen
    ? { x: 860, y: 500, w: 40, h: 40 }
    : route[blueprint.checkpoint.routeIndex % route.length];
  const checkpointX = checkpointLane.x + clamp(blueprint.checkpoint.dx, 0, checkpointLane.w - 18);
  const checkpoint = {
    x: isLevelTen ? 870 : checkpointX,
    y: isLevelTen ? 464 : checkpointLane.y - 36 + blueprint.checkpoint.dy,
    w: 18,
    h: 36,
    active: level !== 11,
  };

  const items = [];
  if (level === 11) {
    const itemRouteIndexes = [2, 4, 6, 8, 10];
    for (const routeIndex of itemRouteIndexes) {
      const lane = route[routeIndex % route.length];
      const size = 14;
      items.push({
        x: lane.x + lane.w * 0.5 - size / 2,
        y: lane.y - size - 8,
        w: size,
        h: size,
      });
    }
  }

  const checkpointMotion = {
    enabled: level === 11,
    baseX: checkpoint.x,
    baseY: checkpoint.y,
    rangeX: level === 11 ? 84 : 0,
    rangeY: level === 11 ? 24 : 0,
    speed: level === 11 ? 1.7 : 0,
    phaseX: 0.3,
    phaseY: 1.2,
    teleportNear: level === 10,
    teleportTriggerX: level === 10 ? 120 : 0,
    teleportTriggerY: level === 10 ? 90 : 0,
    teleportCooldownMs: level === 10 ? 450 : 0,
    nextTeleportAt: 0,
    teleportMinX: 28,
    teleportMaxX: 914,
    teleportMinY: level === 10 ? 24 : checkpoint.y,
    teleportMaxY: level === 10 ? 464 : checkpoint.y,
  };

  const checkpointRespawn = {
    x: checkpoint.x - 6,
    y: checkpoint.y - 34,
  };

  const floorSplit = {
    enabled: false,
    x: clamp(220 + ((d * 73) % 420), 160, 690),
    w: clamp(92 + d * 5, 92, 146),
  };

  const fallingConfig = {
    enabled: false,
    minDelayMs: clamp(1700 - d * 95, 680, 1700),
    maxDelayMs: clamp(2600 - d * 120, 1100, 2600),
    maxActive: clamp(1 + Math.floor((d - 3) / 2), 1, 4),
    fallAccel: 1050 + d * 90,
    maxSpeed: 760 + d * 52,
    size: clamp(24 + Math.floor(d / 2), 24, 32),
  };

  const goal = {
    x: route[0].x + 10,
    y: route[0].y - 36,
    w: 20,
    h: 36,
  };

  return {
    gravity: 1660 + d * 92,
    playerSpeed: clamp(274 - d * 4, 228, 274),
    jumpPower: 648 + d * 10,
    start,
    checkpointRespawn,
    floorSplit,
    fallingConfig,
    platforms,
    collapsingPlatforms,
    spikes,
    proximitySpikes,
    movingHazards,
    chasers,
    items,
    checkpoint,
    checkpointMotion,
    goal,
  };
}

function loadLevel(level, announce = true) {
  const data = buildLevel(level);
  const now = performance.now();
  world.gravity = data.gravity;
  world.platforms = data.platforms.map((p) => ({ ...p }));
  world.collapsingPlatforms = data.collapsingPlatforms.map((p) => ({ ...p }));
  world.spikes = data.spikes.map((s) => ({ ...s }));
  world.proximitySpikes = data.proximitySpikes.map((s) => ({ ...s }));
  world.movingHazards = data.movingHazards.map((h) => ({ ...h }));
  world.fallingHazards = [];
  world.chasers = data.chasers.map((c) => ({ ...c }));
  world.items = data.items.map((item) => ({ ...item }));

  world.floorSplit.enabled = data.floorSplit.enabled;
  world.floorSplit.x = data.floorSplit.x;
  world.floorSplit.w = data.floorSplit.w;
  world.floorSplit.state = "idle";
  world.floorSplit.stateUntil = 0;
  scheduleSplitEvent(now, level);

  world.fallingConfig.enabled = data.fallingConfig.enabled;
  world.fallingConfig.activated = false;
  world.fallingConfig.minDelayMs = data.fallingConfig.minDelayMs;
  world.fallingConfig.maxDelayMs = data.fallingConfig.maxDelayMs;
  world.fallingConfig.maxActive = data.fallingConfig.maxActive;
  world.fallingConfig.fallAccel = data.fallingConfig.fallAccel;
  world.fallingConfig.maxSpeed = data.fallingConfig.maxSpeed;
  world.fallingConfig.size = data.fallingConfig.size;
  world.fallingConfig.nextSpawnAt = Number.POSITIVE_INFINITY;

  world.checkpoint = { ...data.checkpoint, active: false };
  world.checkpoint.active = world.items.length === 0;
  world.checkpointMotion = { ...data.checkpointMotion };
  world.goal = { ...data.goal };

  player.speed = data.playerSpeed;
  player.jumpPower = data.jumpPower;

  gameState.respawn = { ...data.start };
  gameState.checkpointRespawn = { ...data.checkpointRespawn };
  gameState.itemRemaining = world.items.length;
  gameState.levelStart = now;

  levelValueEl.textContent = `${gameState.level} / ${gameState.totalLevels}`;
  resetPlayer(false);

  if (announce) {
    showMessage(`Level ${gameState.level}`, "success", 900);
  }
}

function showMessage(text, kind = "danger", ms = 900) {
  messageEl.textContent = text;
  messageEl.classList.remove("hidden", "success");
  if (kind === "success") {
    messageEl.classList.add("success");
  }

  clearTimeout(showMessage._timer);
  showMessage._timer = setTimeout(() => {
    messageEl.classList.add("hidden");
  }, ms);
}

function resetRun() {
  gameState.deaths = 0;
  gameState.won = false;
  gameState.isGameOver = false;
  gameState.level = getInitialLevel();
  gameState.runStart = performance.now();
  deathCountEl.textContent = "0";
  hideGameOverUI();
  hideWinUI();
  loadLevel(gameState.level, false);
  showMessage("Fresh run started.", "success", 700);
}

function resetPlayer(forceSpawn = false) {
  const spawn = forceSpawn ? { x: 40, y: 460 } : gameState.respawn;
  player.x = spawn.x;
  player.y = spawn.y;
  player.vx = 0;
  player.vy = 0;
  player.onGround = false;
  player.coyoteTimer = 0;
  player.jumpBuffer = 0;
}

function killPlayer() {
  if (gameState.won || gameState.isGameOver) return;
  gameState.deaths += 1;
  deathCountEl.textContent = String(gameState.deaths);
  const quip = quips[Math.floor(Math.random() * quips.length)];
  showMessage(quip, "danger", 1200);
  gameState.isGameOver = true;
  showGameOverUI();
}

function resolveObstacleContact(now) {
  if (gameState.level === 10) {
    const levelSeconds = (now - gameState.levelStart) / 1000;
    if (levelSeconds >= 20) {
      showMessage("20s survived! Contact grants level clear.", "success", 1300);
      completeLevel();
      return;
    }
  }

  killPlayer();
}

function completeRun() {
  if (gameState.won) return;
  gameState.won = true;
  const seconds = (performance.now() - gameState.runStart) / 1000;
  if (Number.isNaN(gameState.bestTime) || seconds < gameState.bestTime) {
    gameState.bestTime = seconds;
    localStorage.setItem("dieAgainBest", String(seconds));
    bestTimeEl.textContent = seconds.toFixed(1);
    showMessage(`All 15 clear! New best: ${seconds.toFixed(1)}s`, "success", 2300);
  } else {
    showMessage(`All 15 clear! Time: ${seconds.toFixed(1)}s`, "success", 2000);
  }
}

function completeLevel() {
  hideGameOverUI();
  if (gameState.level === 10) {
    gameState.won = true;
    showWinUI();
    return;
  }

  if (gameState.level >= gameState.totalLevels) {
    completeRun();
    return;
  }

  gameState.level += 1;
  loadLevel(gameState.level, false);
  showMessage(`Level ${gameState.level} starts`, "success", 1050);
}

function getSolidPlatforms() {
  const solids = [...world.platforms];
  for (const platform of world.collapsingPlatforms) {
    if (platform.state === "idle" || platform.state === "locked") {
      solids.push(platform);
    }
  }
  return solids;
}

function resolveHorizontalCollision(nextX) {
  const box = { x: nextX, y: player.y, w: player.w, h: player.h };
  for (const p of getSolidPlatforms()) {
    if (!rectsOverlap(box, p)) continue;
    if (player.vx > 0) {
      nextX = p.x - player.w;
    } else if (player.vx < 0) {
      nextX = p.x + p.w;
    }
    player.vx = 0;
    box.x = nextX;
  }
  return nextX;
}

function resolveVerticalCollision(nextY) {
  let grounded = false;
  const box = { x: player.x, y: nextY, w: player.w, h: player.h };

  for (const p of getSolidPlatforms()) {
    const isGround = p.y === 500 && p.h === 40;
    if (isGround && world.floorSplit.enabled && world.floorSplit.state === "open") {
      const splitBox = { x: world.floorSplit.x, y: p.y, w: world.floorSplit.w, h: p.h };
      if (rectsOverlap(box, splitBox)) {
        continue;
      }
    }

    if (!rectsOverlap(box, p)) continue;

    if (player.vy > 0) {
      nextY = p.y - player.h;
      grounded = true;
    } else if (player.vy < 0) {
      nextY = p.y + p.h;
    }

    player.vy = 0;
    box.y = nextY;
  }

  player.onGround = grounded;
  return nextY;
}

function updateFloorSplit(now) {
  if (!world.floorSplit.enabled) {
    return;
  }

  const split = world.floorSplit;
  if (split.state === "idle" && now >= split.nextEventAt) {
    split.state = "warning";
    split.stateUntil = now + 650;
    playWarningBeep();
    triggerScreenShake(0.18, 6);
  } else if (split.state === "warning" && now >= split.stateUntil) {
    split.state = "open";
    split.stateUntil = now + randomRange(900, 1500);
  } else if (split.state === "open" && now >= split.stateUntil) {
    split.state = "idle";
    split.stateUntil = 0;
    scheduleSplitEvent(now, gameState.level);
  }
}

function updateCollapsingPlatforms(dt, now) {
  for (const platform of world.collapsingPlatforms) {
    if (platform.state === "idle") {
      const triggerPadding = platform.triggerPadding ?? 0;
      const inLineX =
        player.x + player.w >= platform.x - triggerPadding &&
        player.x <= platform.x + platform.w + triggerPadding;

      if (inLineX) {
        platform.state = "falling";
        platform.vy = platform.initialFallVy ?? 120;
        platform.resetAt = now + (platform.resetDelayMs ?? 1000);
        playWarningBeep();
      }
    } else if (platform.state === "falling") {
      platform.vy = Math.min(platform.maxFallVy ?? 1040, platform.vy + world.gravity * dt * 0.95);
      platform.y += platform.vy * dt;

      if (now >= platform.resetAt) {
        platform.state = "rising";
      }
    } else if (platform.state === "rising") {
      platform.y -= (platform.riseSpeed ?? 520) * dt;
      if (platform.y <= platform.baseY) {
        platform.y = platform.baseY;
        platform.vy = 0;
        platform.state = platform.oneShot ? "locked" : "idle";
      }
    }
  }
}

function updateProximitySpikes(now) {
  for (const spike of world.proximitySpikes) {
    if (spike.active) {
      if (spike.hideAfterDuration && now >= spike.activeUntil) {
        spike.active = false;
      }
      continue;
    }

    if (spike.used) {
      continue;
    }

    const px = player.x + player.w / 2;
    const py = player.y + player.h / 2;
    const sx = spike.x + spike.w / 2;
    const sy = spike.y + spike.h / 2;
    const nearX = Math.abs(px - sx) <= spike.triggerRangeX;
    const nearY = Math.abs(py - sy) <= spike.triggerRangeY;

    if (nearX && nearY) {
      spike.active = true;
      spike.used = true;
      spike.activeUntil = now + (spike.durationMs ?? 700);
    }
  }
}

function spawnFallingHazard(now) {
  const cfg = world.fallingConfig;
  if (!cfg.enabled) {
    return;
  }

  if (world.fallingHazards.length >= cfg.maxActive) {
    scheduleFallingSpawn(now + 260);
    return;
  }

  const size = cfg.size;
  const x = clamp(player.x + randomRange(-120, 170), 30, canvas.width - size - 30);
  world.fallingHazards.push({
    x,
    y: -size - randomRange(20, 110),
    w: size,
    h: size,
    vy: randomRange(120, 210),
    spin: randomRange(0, Math.PI * 2),
  });
  scheduleFallingSpawn(now);
}

function updateFallingHazards(dt, now) {
  const cfg = world.fallingConfig;
  if (!cfg.enabled || !cfg.activated) {
    world.fallingHazards = [];
    return;
  }

  if (now >= cfg.nextSpawnAt) {
    spawnFallingHazard(now);
  }

  for (let i = world.fallingHazards.length - 1; i >= 0; i -= 1) {
    const hazard = world.fallingHazards[i];
    hazard.vy = Math.min(cfg.maxSpeed, hazard.vy + cfg.fallAccel * dt);
    hazard.y += hazard.vy * dt;
    hazard.spin += dt * 3;

    if (hazard.y > canvas.height + 40) {
      world.fallingHazards.splice(i, 1);
    }
  }
}

function update(dt, now) {
  if (gameState.isGameOver) {
    return;
  }

  if (gameState.won) {
    if (input.jump) {
      resetRun();
    }
    return;
  }

  const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const flightVerticalDir = (input.down ? 1 : 0) - (input.jump ? 1 : 0);

  if (world.fallingConfig.enabled && !world.fallingConfig.activated) {
    const movedFromSpawn =
      Math.abs(player.x - gameState.respawn.x) > 2 ||
      Math.abs(player.y - gameState.respawn.y) > 2;

    if (moveDir !== 0 || input.jump || movedFromSpawn) {
      world.fallingConfig.activated = true;
      scheduleFallingSpawn(now + 120);
    }
  }

  updateAudio(moveDir, gameState.level === 10 ? flightVerticalDir : 0);

  for (const hazard of world.movingHazards) {
    hazard.x = hazard.baseX + Math.sin(now * 0.001 * hazard.speed + hazard.phase) * hazard.range;
  }

  for (const chaser of world.chasers) {
    const targetX = player.x + player.w / 2 - chaser.w / 2;
    const targetY = player.y + player.h / 2 - chaser.h / 2;
    const dx = targetX - chaser.x;
    const dy = targetY - chaser.y;
    const distance = Math.hypot(dx, dy);
    if (distance > 0.001) {
      const step = Math.min(chaser.speed * dt, distance);
      chaser.x += (dx / distance) * step;
      chaser.y += (dy / distance) * step;
    }
    chaser.x = clamp(chaser.x, 16, canvas.width - 16 - chaser.w);
    chaser.y = clamp(chaser.y, 16, 500 - chaser.h);
  }

  updateCollapsingPlatforms(dt, now);
  updateProximitySpikes(now);
  updateFloorSplit(now);
  updateFallingHazards(dt, now);

  if (world.checkpointMotion.enabled) {
    world.checkpoint.x = world.checkpointMotion.baseX + Math.sin(now * 0.001 * world.checkpointMotion.speed + world.checkpointMotion.phaseX) * world.checkpointMotion.rangeX;
    world.checkpoint.y = world.checkpointMotion.baseY + Math.cos(now * 0.001 * world.checkpointMotion.speed + world.checkpointMotion.phaseY) * world.checkpointMotion.rangeY;
  }

  if (world.checkpoint.active && world.checkpointMotion.teleportNear && now >= world.checkpointMotion.nextTeleportAt) {
    const playerCenterX = player.x + player.w / 2;
    const playerCenterY = player.y + player.h / 2;
    const checkpointCenterX = world.checkpoint.x + world.checkpoint.w / 2;
    const checkpointCenterY = world.checkpoint.y + world.checkpoint.h / 2;
    const isNearX = Math.abs(playerCenterX - checkpointCenterX) <= world.checkpointMotion.teleportTriggerX;
    const isNearY = Math.abs(playerCenterY - checkpointCenterY) <= world.checkpointMotion.teleportTriggerY;

    if (isNearX && isNearY) {
      const maxX = Math.max(world.checkpointMotion.teleportMinX, world.checkpointMotion.teleportMaxX - world.checkpoint.w);
      const maxY = Math.max(world.checkpointMotion.teleportMinY, world.checkpointMotion.teleportMaxY - world.checkpoint.h);
      world.checkpoint.x = randomRange(world.checkpointMotion.teleportMinX, maxX);
      world.checkpoint.y = randomRange(world.checkpointMotion.teleportMinY, maxY);
      world.checkpointMotion.nextTeleportAt = now + world.checkpointMotion.teleportCooldownMs;
    }
  }

  if (gameState.shakeTime > 0) {
    gameState.shakeTime = Math.max(0, gameState.shakeTime - dt);
    if (gameState.shakeTime === 0) {
      gameState.shakeMagnitude = 0;
    }
  }

  if (gameState.level === 10) {
    const horizontalDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const verticalDir = flightVerticalDir;
    const flightSpeed = player.speed * 1.05;

    player.vx = horizontalDir * flightSpeed;
    player.vy = verticalDir * flightSpeed;
    player.x = clamp(player.x + player.vx * dt, 16, canvas.width - 16 - player.w);
    player.y = clamp(player.y + player.vy * dt, 16, 500 - player.h);
    player.onGround = false;
    player.coyoteTimer = 0;
    player.jumpBuffer = 0;
  } else {

  player.vx = moveDir * player.speed;

  if (player.onGround) {
    player.coyoteTimer = 0.08;
  } else {
    player.coyoteTimer -= dt;
  }

  if (input.jump) {
    player.jumpBuffer = 0.11;
  } else {
    player.jumpBuffer -= dt;
  }

  if (player.jumpBuffer > 0 && player.coyoteTimer > 0) {
    player.vy = -player.jumpPower;
    player.jumpBuffer = 0;
    player.coyoteTimer = 0;
    player.onGround = false;
  }

  player.vy += world.gravity * dt;

  let nextX = player.x + player.vx * dt;
  nextX = resolveHorizontalCollision(nextX);
  player.x = nextX;

  let nextY = player.y + player.vy * dt;
  nextY = resolveVerticalCollision(nextY);
  player.y = nextY;
  }

  if (player.y > canvas.height + 50) {
    killPlayer();
    return;
  }

  for (const spike of world.spikes) {
    if (rectsOverlap(player, spike)) {
      resolveObstacleContact(now);
      return;
    }
  }

  for (const spike of world.proximitySpikes) {
    if (spike.active && rectsOverlap(player, spike)) {
      resolveObstacleContact(now);
      return;
    }
  }

  for (const hazard of world.movingHazards) {
    if (rectsOverlap(player, hazard)) {
      resolveObstacleContact(now);
      return;
    }
  }

  for (const platform of world.collapsingPlatforms) {
    if (platform.state === "falling" && rectsOverlap(player, platform)) {
      resolveObstacleContact(now);
      return;
    }
  }

  for (const hazard of world.fallingHazards) {
    if (rectsOverlap(player, hazard)) {
      resolveObstacleContact(now);
      return;
    }
  }

  for (const chaser of world.chasers) {
    if (rectsOverlap(player, chaser)) {
      resolveObstacleContact(now);
      return;
    }
  }

  for (let i = world.items.length - 1; i >= 0; i -= 1) {
    if (!rectsOverlap(player, world.items[i])) {
      continue;
    }

    world.items.splice(i, 1);
    gameState.itemRemaining = world.items.length;

    if (gameState.itemRemaining === 0) {
      world.checkpoint.active = true;
      showMessage("All items collected. Catch the moving portal!", "success", 1200);
    } else {
      showMessage(`${gameState.itemRemaining} items left`, "success", 700);
    }
  }

  if (world.checkpoint.active && rectsOverlap(player, world.checkpoint)) {
    completeLevel();
  }

  const runSeconds = (now - gameState.runStart) / 1000;
  runTimeEl.textContent = runSeconds.toFixed(1);
}

function drawBackground(now) {
  const t = now * 0.001;

  for (let i = 0; i < 6; i += 1) {
    const x = ((i * 170 + t * 30) % 1200) - 120;
    const y = 85 + Math.sin(t + i) * 12;
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(x, y, 80, 14);
  }

  ctx.fillStyle = "rgba(0,0,0,0.18)";
  ctx.fillRect(0, 500, canvas.width, 40);

  if (world.floorSplit.enabled && world.floorSplit.state !== "idle") {
    ctx.fillStyle = world.floorSplit.state === "warning" ? "rgba(255, 183, 3, 0.5)" : "rgba(12, 18, 27, 0.95)";
    ctx.fillRect(world.floorSplit.x, 500, world.floorSplit.w, 40);
  }
}

function drawPlatforms() {
  for (const p of world.platforms) {
    const grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
    grad.addColorStop(0, "#ffd166");
    grad.addColorStop(0.52, "#f4a261");
    grad.addColorStop(1, "#d17a2a");

    ctx.fillStyle = grad;
    ctx.fillRect(p.x, p.y, p.w, p.h);

    ctx.fillStyle = "rgba(255, 255, 255, 0.26)";
    ctx.fillRect(p.x + 3, p.y + 2, Math.max(0, p.w - 6), 3);

    ctx.strokeStyle = "rgba(85, 47, 15, 0.5)";
    ctx.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);
  }

  for (const p of world.collapsingPlatforms) {
    if (p.y > canvas.height + 60) {
      continue;
    }

    const grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
    if (p.state === "warning") {
      grad.addColorStop(0, "#ffe066");
      grad.addColorStop(1, "#ff922b");
    } else {
      grad.addColorStop(0, "#f7b267");
      grad.addColorStop(1, "#d17a2a");
    }

    ctx.fillStyle = grad;
    ctx.fillRect(p.x, p.y, p.w, p.h);

    ctx.strokeStyle = p.state === "warning" ? "rgba(255, 60, 60, 0.9)" : "rgba(85, 47, 15, 0.6)";
    ctx.strokeRect(p.x + 0.5, p.y + 0.5, p.w - 1, p.h - 1);
  }
}

function drawSpikeStrip(s) {
  const steps = Math.max(2, Math.floor(s.w / 12));
  const stepW = s.w / steps;
  ctx.shadowColor = "rgba(230, 57, 70, 0.55)";
  ctx.shadowBlur = 8;
  for (let i = 0; i < steps; i += 1) {
    const x = s.x + i * stepW;

    const spikeGrad = ctx.createLinearGradient(x, s.y, x, s.y + s.h);
    spikeGrad.addColorStop(0, "#ff7b89");
    spikeGrad.addColorStop(0.45, "#ff4d6d");
    spikeGrad.addColorStop(1, "#b30f2e");
    ctx.fillStyle = spikeGrad;

    ctx.beginPath();
    ctx.moveTo(x, s.y + s.h);
    ctx.lineTo(x + stepW / 2, s.y);
    ctx.lineTo(x + stepW, s.y + s.h);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.24)";
    ctx.beginPath();
    ctx.moveTo(x + stepW / 2, s.y + 2);
    ctx.lineTo(x + stepW * 0.75, s.y + s.h - 1);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
}

function drawSpikes() {
  for (const s of world.spikes) {
    drawSpikeStrip(s);
  }

  for (const s of world.proximitySpikes) {
    if (s.active) {
      drawSpikeStrip(s);
    }
  }
}

function drawMovingHazards(now) {
  const pulse = 0.25 + Math.sin(now * 0.007) * 0.15;
  for (const h of world.movingHazards) {
    const cx = h.x + h.w / 2;
    const cy = h.y + h.h / 2;

    const outer = ctx.createRadialGradient(cx, cy, 2, cx, cy, h.w / 2);
    outer.addColorStop(0, "rgba(255, 230, 109, 1)");
    outer.addColorStop(0.36, "rgba(255, 125, 95, 0.98)");
    outer.addColorStop(1, `rgba(230,57,70,${0.75 + pulse})`);

    ctx.shadowColor = "rgba(255, 90, 72, 0.6)";
    ctx.shadowBlur = 10;
    ctx.fillStyle = outer;
    ctx.beginPath();
    ctx.arc(cx, cy, h.w / 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255,255,255,0.35)";
    ctx.beginPath();
    ctx.arc(cx - h.w * 0.16, cy - h.h * 0.16, h.w * 0.14, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawFallingHazards() {
  for (const h of world.fallingHazards) {
    const cx = h.x + h.w / 2;
    const cy = h.y + h.h / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(h.spin);

    ctx.shadowColor = "rgba(251, 133, 0, 0.45)";
    ctx.shadowBlur = 12;
    const meteorGrad = ctx.createLinearGradient(-h.w / 2, -h.h / 2, h.w / 2, h.h / 2);
    meteorGrad.addColorStop(0, "#ffd166");
    meteorGrad.addColorStop(0.45, "#fb8500");
    meteorGrad.addColorStop(1, "#a64b00");
    ctx.fillStyle = meteorGrad;
    ctx.fillRect(-h.w / 2, -h.h / 2, h.w, h.h);

    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.strokeRect(-h.w / 2 + 1, -h.h / 2 + 1, h.w - 2, h.h - 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.24)";
    ctx.fillRect(-h.w / 2 + 3, -h.h / 2 + 3, h.w - 7, 4);
    ctx.restore();
  }
}

function drawChasers(now) {
  const pulse = 0.45 + Math.sin(now * 0.01) * 0.2;
  for (const chaser of world.chasers) {
    const cx = chaser.x + chaser.w / 2;
    const cy = chaser.y + chaser.h / 2;
    const radius = chaser.w / 2;

    const outer = ctx.createRadialGradient(cx, cy, radius * 0.2, cx, cy, radius * 1.5);
    outer.addColorStop(0, "rgba(255, 214, 165, 0.95)");
    outer.addColorStop(0.45, `rgba(255, 107, 53, ${0.88 + pulse * 0.06})`);
    outer.addColorStop(1, "rgba(156, 39, 6, 0.95)");

    ctx.shadowColor = "rgba(255, 96, 41, 0.65)";
    ctx.shadowBlur = 14;
    ctx.fillStyle = outer;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(255, 240, 218, 0.9)";
    ctx.beginPath();
    ctx.arc(cx - radius * 0.22, cy - radius * 0.22, radius * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawItems(now) {
  const bob = Math.sin(now * 0.006) * 1.6;

  for (const item of world.items) {
    const cx = item.x + item.w / 2;
    const cy = item.y + item.h / 2 + bob;
    const r = item.w * 0.46;

    const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, r * 2.2);
    glow.addColorStop(0, "rgba(255, 239, 166, 0.95)");
    glow.addColorStop(0.7, "rgba(255, 183, 3, 0.46)");
    glow.addColorStop(1, "rgba(255, 183, 3, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#ffd166";
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx + r * 0.46, cy - r * 0.2);
    ctx.lineTo(cx + r, cy - r * 0.2);
    ctx.lineTo(cx + r * 0.6, cy + r * 0.22);
    ctx.lineTo(cx + r * 0.8, cy + r);
    ctx.lineTo(cx, cy + r * 0.5);
    ctx.lineTo(cx - r * 0.8, cy + r);
    ctx.lineTo(cx - r * 0.6, cy + r * 0.22);
    ctx.lineTo(cx - r, cy - r * 0.2);
    ctx.lineTo(cx - r * 0.46, cy - r * 0.2);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.7)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawCheckpointAndGoal(now) {
  const cx = world.checkpoint.x + world.checkpoint.w / 2;
  const cy = world.checkpoint.y + world.checkpoint.h / 2;
  const pulse = 1 + Math.sin(now * 0.009) * 0.08;
  const innerR = (world.checkpoint.w * 0.35) * pulse;
  const outerR = (world.checkpoint.w * 1.12) * pulse;

  ctx.save();
  ctx.translate(cx, cy);

  const halo = ctx.createRadialGradient(0, 0, innerR * 0.6, 0, 0, outerR * 1.25);
  halo.addColorStop(0, "rgba(76, 201, 240, 0.46)");
  halo.addColorStop(1, "rgba(76, 201, 240, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, outerR * 1.25, 0, Math.PI * 2);
  ctx.fill();

  const ring = ctx.createRadialGradient(0, 0, innerR, 0, 0, outerR);
  ring.addColorStop(0, "rgba(9, 25, 42, 0.2)");
  ring.addColorStop(0.55, world.checkpoint.active ? "rgba(76, 201, 240, 0.92)" : "rgba(255, 159, 28, 0.78)");
  ring.addColorStop(1, world.checkpoint.active ? "rgba(110, 231, 255, 0.96)" : "rgba(255, 196, 61, 0.88)");
  ctx.fillStyle = ring;
  ctx.beginPath();
  ctx.arc(0, 0, outerR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(6, 20, 36, 0.95)";
  ctx.beginPath();
  ctx.arc(0, 0, innerR * 1.05, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = world.checkpoint.active ? "rgba(196, 248, 255, 0.9)" : "rgba(255, 241, 196, 0.9)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, outerR * 0.82, now * 0.003, now * 0.003 + Math.PI * 1.5);
  ctx.stroke();

  ctx.strokeStyle = world.checkpoint.active ? "rgba(76, 201, 240, 0.85)" : "rgba(255, 183, 3, 0.92)";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, innerR * 0.62, -now * 0.0036, -now * 0.0036 + Math.PI * 1.45);
  ctx.stroke();

  ctx.fillStyle = "rgba(229, 250, 255, 0.85)";
  ctx.beginPath();
  ctx.arc(innerR * 0.22, -innerR * 0.24, 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawPlayer() {
  const bodyGrad = ctx.createLinearGradient(player.x, player.y, player.x, player.y + player.h);
  bodyGrad.addColorStop(0, "#7cf3e8");
  bodyGrad.addColorStop(0.55, "#2ec4b6");
  bodyGrad.addColorStop(1, "#0f8f85");

  ctx.shadowColor = "rgba(46, 196, 182, 0.55)";
  ctx.shadowBlur = 10;
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(player.x, player.y, player.w, player.h);
  ctx.shadowBlur = 0;

  ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
  ctx.fillRect(player.x + 2, player.y + 2, player.w - 4, 3);

  ctx.fillStyle = "#0b2f44";
  ctx.fillRect(player.x + 4, player.y + 11, player.w - 8, 6);
  ctx.fillStyle = "#f1faee";
  ctx.fillRect(player.x + 6, player.y + 7, 4, 4);
  ctx.fillRect(player.x + 12, player.y + 7, 4, 4);

  ctx.strokeStyle = "rgba(4, 42, 56, 0.7)";
  ctx.strokeRect(player.x + 0.5, player.y + 0.5, player.w - 1, player.h - 1);
}

function draw(now) {
  if (gameState.shakeTime > 0) {
    const damping = gameState.shakeTime / 0.18;
    const offsetX = randomRange(-gameState.shakeMagnitude, gameState.shakeMagnitude) * damping;
    const offsetY = randomRange(-gameState.shakeMagnitude, gameState.shakeMagnitude) * damping;
    ctx.save();
    ctx.translate(offsetX, offsetY);
  }

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawBackground(now);
  drawPlatforms();
  drawSpikes();
  drawMovingHazards(now);
  drawFallingHazards();
  drawChasers(now);
  drawItems(now);
  drawCheckpointAndGoal(now);
  drawPlayer();

  if (gameState.won) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.52)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#f1faee";
    ctx.font = "700 42px 'Bebas Neue', sans-serif";
    ctx.fillText("All Levels Clear", 350, 220);
    ctx.font = "700 24px 'Space Grotesk', sans-serif";
    ctx.fillText("Press jump to run again", 352, 266);
  }

  if (gameState.shakeTime > 0) {
    ctx.restore();
  }
}

function frame(now) {
  const dt = Math.min(0.033, (now - gameState.lastTime) / 1000);
  gameState.lastTime = now;

  update(dt, now);
  draw(now);
  requestAnimationFrame(frame);
}

function setKeyState(code, pressed) {
  if (code === "ArrowLeft" || code === "KeyA") {
    input.left = pressed;
  } else if (code === "ArrowRight" || code === "KeyD") {
    input.right = pressed;
  } else if (code === "ArrowUp" || code === "KeyW" || code === "Space") {
    input.jump = pressed;
  } else if (code === "ArrowDown" || code === "KeyS") {
    input.down = pressed;
  } else if (code === "KeyR" && pressed) {
    if (gameState.won) {
      resetRun();
    } else if (gameState.isGameOver) {
      restartAfterGameOver();
    } else {
      loadLevel(gameState.level, false);
      showMessage(`Level ${gameState.level} restarted.`, "success", 700);
    }
  }
}

window.addEventListener("keydown", (e) => {
  ensureAudioContext();
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(e.code)) {
    e.preventDefault();
  }
  setKeyState(e.code, true);
});

window.addEventListener("keyup", (e) => {
  setKeyState(e.code, false);
});

for (const button of document.querySelectorAll(".controls button")) {
  const code = button.dataset.key;

  button.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    ensureAudioContext();
    setKeyState(code, true);
  });

  button.addEventListener("pointerup", () => setKeyState(code, false));
  button.addEventListener("pointercancel", () => setKeyState(code, false));
  button.addEventListener("pointerleave", () => setKeyState(code, false));
}

loadLevel(gameState.level, false);
ensureGameOverUI();
ensureWinUI();
showMessage("Touch checkpoint to reach next level.", "success", 1600);
requestAnimationFrame(frame);

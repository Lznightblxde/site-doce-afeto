/* =========================================================================
   DRONE DELIVERY DASH
   Vanilla HTML/CSS/JS arcade delivery game. No frameworks, no backend.
   ========================================================================= */
(function () {
  "use strict";

  /* ---------------------------------------------------------------------
     UTILITIES
  --------------------------------------------------------------------- */
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function hash(n) {
    var x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }
  function rand(a, b) { return a + Math.random() * (b - a); }

  /* ---------------------------------------------------------------------
     REFERENCE / CANVAS SETUP
  --------------------------------------------------------------------- */
  var REF_H = 540;
  var GROUND_H = 62;
  var CEIL_MARGIN = 8;

  var canvas = document.getElementById("game-canvas");
  var ctx = canvas.getContext("2d");
  var scaleFactor = 1;
  var refW = 960;

  function resizeMainCanvas() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cw = canvas.clientWidth, ch = canvas.clientHeight;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    scaleFactor = canvas.height / REF_H;
    refW = canvas.width / scaleFactor;
  }

  window.addEventListener("resize", resizeMainCanvas);
  window.addEventListener("orientationchange", function () {
    setTimeout(resizeMainCanvas, 200);
  });

  /* ---------------------------------------------------------------------
     GAME CONSTANTS
  --------------------------------------------------------------------- */
  var GRAVITY = 1500;
  var LIFT_ACCEL = 2750;
  var MAX_VY = 640;
  var MIN_VY = -560;
  var DRONE_W = 56, DRONE_H = 32;
  var PILLAR_W = 78;

  var NUM_OBSTACLES = 13;
  var GAP_START = 195, GAP_END = 112;
  var SPACING_START = 340, SPACING_END = 210;
  var FINAL_STRETCH = 560;
  var SPEED_BASE = 160, SPEED_MAX = 305;

  var OBST_TYPES = [
    "pillar", "building", "chimney", "pillar", "wall",
    "chimney", "pillar", "building", "wall", "pillar",
    "chimney", "wall", "pillar"
  ];

  /* ---------------------------------------------------------------------
     GAME STATE
  --------------------------------------------------------------------- */
  var Phase = {
    START: "start",
    PLAYING: "playing",
    ENDING: "ending",
    WIN: "win",
    LOSE: "lose"
  };

  var state = {
    phase: Phase.START,
    distance: 0,
    speed: SPEED_BASE,
    isPressing: false,
    invincible: false,
    time: 0,
    propAngle: 0,
    level: null,
    drone: { x: 200, y: 250, vy: 0, rot: 0 },
    box: { attached: true, y: 0, doorProgress: 0 },
    ending: {
      t: 0,
      startX: 0,
      startY: 0,
      targetX: 0,
      targetY: 0,
      houseScreenX: 0
    },
    lastObstacleCleared: false
  };

  /* ---------------------------------------------------------------------
     LEVEL GENERATION
  --------------------------------------------------------------------- */
  function generateLevel() {
    var droneX = refW * 0.24;
    var groundY = REF_H - GROUND_H;
    var obstacles = [];
    var worldX = droneX + 400;
    var prevCenter = null;

    for (var i = 0; i < NUM_OBSTACLES; i++) {
      var t = i / (NUM_OBSTACLES - 1);
      var gap = lerp(GAP_START, GAP_END, t) + rand(-8, 8);
      var spacing = lerp(SPACING_START, SPACING_END, t);
      var minCenter = CEIL_MARGIN + 75 + gap / 2;
      var maxCenter = groundY - 75 - gap / 2;
      var center;

      if (prevCenter === null) {
        center = lerp(minCenter, maxCenter, 0.5);
      } else {
        var maxDelta = 165;
        var lo = Math.max(minCenter, prevCenter - maxDelta);
        var hi = Math.min(maxCenter, prevCenter + maxDelta);

        if (hi < lo) {
          var m = (minCenter + maxCenter) / 2;
          lo = m;
          hi = m;
        }

        center = rand(lo, hi);
      }

      obstacles.push({
        worldX: worldX,
        gap: gap,
        center: center,
        type: OBST_TYPES[i % OBST_TYPES.length],
        seed: Math.floor(rand(0, 9999)),
        passed: false
      });

      prevCenter = center;
      worldX += spacing;
    }

    var lastObstacleX = obstacles.length
      ? obstacles[obstacles.length - 1].worldX
      : droneX + 400;

    var houseWorldX = lastObstacleX + FINAL_STRETCH;

    return {
      droneX: droneX,
      groundY: groundY,
      obstacles: obstacles,
      lastObstacleX: lastObstacleX,
      house: { worldX: houseWorldX }
    };
  }

  /* ---------------------------------------------------------------------
     INPUT
  --------------------------------------------------------------------- */
  var root = document.getElementById("game-root");

  function pressStart(e) {
    if (state.phase !== Phase.PLAYING) return;

    state.isPressing = true;

    if (e && e.cancelable) {
      e.preventDefault();
    }
  }

  function pressEnd(e) {
    state.isPressing = false;
  }

  root.addEventListener("pointerdown", function (e) {
    if (
      e.target.closest("#top-controls") ||
      e.target.closest("#code-tab") ||
      e.target.closest("#code-panel")
    ) {
      return;
    }

    pressStart(e);
  });

  root.addEventListener("pointerup", pressEnd);
  root.addEventListener("pointercancel", pressEnd);
  root.addEventListener("pointerleave", pressEnd);

  window.addEventListener("keydown", function (e) {
    if (e.code === "Space" || e.code === "ArrowUp") {
      pressStart(e);
    }
  });

  window.addEventListener("keyup", function (e) {
    if (e.code === "Space" || e.code === "ArrowUp") {
      pressEnd(e);
    }
  });

  /* ---------------------------------------------------------------------
     AUDIO
  --------------------------------------------------------------------- */
  var soundOn = true;
  var actx = null;

  function ensureAudio() {
    if (!actx) {
      try {
        actx = new (window.AudioContext || window.webkitAudioContext)();
      } catch (e) {
        actx = null;
      }
    }
  }

  function tone(freq, dur, type, vol, delay) {
    if (!soundOn || !actx) return;

    try {
      var t0 = actx.currentTime + (delay || 0);
      var osc = actx.createOscillator();
      var gain = actx.createGain();

      osc.type = type || "sine";
      osc.frequency.setValueAtTime(freq, t0);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(
        vol || 0.12,
        t0 + 0.02
      );

      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        t0 + dur
      );

      osc.connect(gain).connect(actx.destination);

      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    } catch (e) {}
  }

  function sfxStart() {
    tone(520, 0.16, "triangle", 0.14);
    tone(720, 0.14, "triangle", 0.1, 0.06);
  }

  function sfxLift() {
    tone(340, 0.06, "square", 0.03);
  }

  function sfxHit() {
    tone(120, 0.28, "sawtooth", 0.18);
    tone(70, 0.3, "sawtooth", 0.14, 0.03);
  }

  function sfxDeliver() {
    tone(660, 0.14, "triangle", 0.14);
    tone(880, 0.18, "triangle", 0.12, 0.1);
  }

  function sfxWin() {
    [523, 659, 784, 1046].forEach(function (f, i) {
      tone(f, 0.22, "triangle", 0.13, i * 0.11);
    });
  }

  var soundBtn = document.getElementById("sound-btn");
  var soundIcon = document.getElementById("sound-icon");

  soundBtn.addEventListener("click", function () {
    soundOn = !soundOn;
    soundIcon.textContent = soundOn ? "🔊" : "🔇";
  });

  /* ---------------------------------------------------------------------
     FULLSCREEN
  --------------------------------------------------------------------- */
  document.getElementById("fullscreen-btn").addEventListener("click", function () {
    try {
      if (!document.fullscreenElement) {
        (
          root.requestFullscreen ||
          root.webkitRequestFullscreen ||
          function () {}
        ).call(root);
      } else {
        (
          document.exitFullscreen ||
          document.webkitExitFullscreen ||
          function () {}
        ).call(document);
      }
    } catch (e) {}
  });

  /* ---------------------------------------------------------------------
     SECRET CODE
  --------------------------------------------------------------------- */
  var codeTab = document.getElementById("code-tab");
  var codePanel = document.getElementById("code-panel");
  var codeInput = document.getElementById("code-input");
  var codeSubmit = document.getElementById("code-submit");
  var invincibleBanner = document.getElementById("invincible-banner");

  codeTab.addEventListener("click", function () {
    codePanel.classList.toggle("hidden");

    if (!codePanel.classList.contains("hidden")) {
      codeInput.focus();
    }
  });

  function trySubmitCode() {
    if (codeInput.value.trim().toLowerCase() === "zxz") {
      state.invincible = true;

      invincibleBanner.classList.remove("hidden");

      setTimeout(function () {
        invincibleBanner.classList.add("hidden");
      }, 2600);

      codePanel.classList.add("hidden");
    }

    codeInput.value = "";
  }

  codeSubmit.addEventListener("click", trySubmitCode);

  codeInput.addEventListener("keydown", function (e) {
    if (e.key === "Enter") {
      trySubmitCode();
    }
  });

  /* ---------------------------------------------------------------------
     SCREENS
  --------------------------------------------------------------------- */
  var screenStart = document.getElementById("screen-start");
  var screenLose = document.getElementById("screen-lose");
  var screenWin = document.getElementById("screen-win");
  var hud = document.getElementById("hud");
  var hudProgress = document.getElementById("hud-progress");

  function showScreen(el) {
    [screenStart, screenLose, screenWin].forEach(function (s) {
      s.classList.add("hidden");
    });

    if (el) {
      el.classList.remove("hidden");
    }
  }

  /* ---------------------------------------------------------------------
     GAME LIFECYCLE
  --------------------------------------------------------------------- */
  function startGame() {
    ensureAudio();

    if (actx && actx.state === "suspended") {
      actx.resume();
    }

    resizeMainCanvas();

    state.level = generateLevel();
    state.phase = Phase.PLAYING;
    state.distance = 0;
    state.speed = SPEED_BASE;
    state.isPressing = false;
    state.invincible = false;
    state.time = 0;

    state.drone.x = state.level.droneX;
    state.drone.y = REF_H / 2;
    state.drone.vy = 0;
    state.drone.rot = 0;

    state.box.attached = true;
    state.box.doorProgress = 0;

    state.lastObstacleCleared = false;

    showScreen(null);

    hud.classList.remove("hidden");
    hudProgress.style.width = "0%";

    sfxStart();
  }

  function loseGame() {
    if (state.phase !== Phase.PLAYING) return;

    state.phase = Phase.LOSE;

    hud.classList.add("hidden");

    sfxHit();

    var pct = clamp(
      (state.distance / state.level.house.worldX) * 100,
      4,
      100
    );

    document.getElementById("lose-distance-fill").style.width = pct + "%";

    setTimeout(function () {
      showScreen(screenLose);
    }, 550);
  }

  function beginEnding() {
    state.phase = Phase.ENDING;
    state.isPressing = false;

    var houseScreenX =
      state.level.house.worldX - state.distance;

    state.ending.t = 0;
    state.ending.houseScreenX = houseScreenX;
    state.ending.startX = state.drone.x;
    state.ending.startY = state.drone.y;
    state.ending.targetX = houseScreenX + 96;
    state.ending.targetY = state.level.groundY - 58;
  }

  function winGame() {
    state.phase = Phase.WIN;

    hud.classList.add("hidden");

    sfxWin();

    showScreen(screenWin);

    startConfetti();
  }

  document.getElementById("start-btn").addEventListener("click", startGame);
  document.getElementById("retry-btn").addEventListener("click", startGame);
  document.getElementById("play-again-btn").addEventListener("click", startGame);

  /* ---------------------------------------------------------------------
     UPDATE
  --------------------------------------------------------------------- */
  function updatePlaying(dt) {
    var lvl = state.level;
    var d = state.drone;

    // speed ramps up until the last obstacle, then holds steady
    var speedT = clamp(
      state.distance / lvl.lastObstacleX,
      0,
      1
    );

    state.speed = lerp(
      SPEED_BASE,
      SPEED_MAX,
      speedT
    );

    state.distance += state.speed * dt;

    // physics
    d.vy += GRAVITY * dt;

    if (state.isPressing) {
      d.vy -= LIFT_ACCEL * dt;
    }

    d.vy = clamp(
      d.vy,
      MIN_VY,
      MAX_VY
    );

    d.y += d.vy * dt;

    var ceil = CEIL_MARGIN + DRONE_H / 2;
    var floor = lvl.groundY - DRONE_H / 2;

    if (d.y < ceil) {
      d.y = ceil;

      if (!state.invincible) {
        return loseGame();
      }

      d.vy = 0;
    }

    if (d.y > floor) {
      d.y = floor;

      if (!state.invincible) {
        return loseGame();
      }

      d.vy = 0;
    }

    d.rot = clamp(
      -d.vy * 0.045,
      -30,
      34
    );

    // obstacle collisions
    var allCleared = true;

    for (var i = 0; i < lvl.obstacles.length; i++) {
      var o = lvl.obstacles[i];

      var sx = o.worldX - state.distance;

      if (sx + PILLAR_W < lvl.droneX) {
        o.passed = true;
        continue;
      }

      allCleared = false;

      var dx0 = d.x - DRONE_W / 2;
      var dx1 = d.x + DRONE_W / 2;

      var dy0 = d.y - DRONE_H / 2;
      var dy1 = d.y + DRONE_H / 2;

      var overlapX =
        dx1 > sx &&
        dx0 < sx + PILLAR_W;

      if (overlapX) {
        var gapTop =
          o.center - o.gap / 2;

        var gapBot =
          o.center + o.gap / 2;

        var hitsTop = dy0 < gapTop;
        var hitsBot = dy1 > gapBot;

        if (
          (hitsTop || hitsBot) &&
          !state.invincible
        ) {
          loseGame();
          return;
        }
      }
    }

    if (allCleared) {
      state.lastObstacleCleared = true;
    }

    // HUD progress
    var pct = clamp(
      (state.distance / lvl.house.worldX) * 100,
      0,
      100
    );

    hudProgress.style.width = pct + "%";

    // trigger ending once the house arrives near the drone
    var houseScreenX =
      lvl.house.worldX - state.distance;

    if (
      state.lastObstacleCleared &&
      houseScreenX <= lvl.droneX + 40
    ) {
      beginEnding();
    }
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function easeInOutQuad(t) {
    return t < 0.5
      ? 2 * t * t
      : 1 - Math.pow(-2 * t + 2, 2) / 2;
  }

  function updateEnding(dt) {
    var e = state.ending;

    e.t += dt;

    var APPROACH = 1.35;
    var LAND = 0.55;
    var DELIVER = 1.1;
    var PAUSE = 0.7;

    var d = state.drone;

    if (e.t <= APPROACH) {
      var t = easeInOutQuad(
        clamp(e.t / APPROACH, 0, 1)
      );

      d.x = lerp(
        e.startX,
        e.targetX,
        t
      );

      d.y = lerp(
        e.startY,
        e.targetY - 34,
        t
      );

      d.rot = lerp(
        d.rot,
        -6,
        0.08
      );

      state.speed = lerp(
        state.speed,
        40,
        0.03
      );

    } else if (e.t <= APPROACH + LAND) {
      var t2 = easeOutCubic(
        clamp(
          (e.t - APPROACH) / LAND,
          0,
          1
        )
      );

      d.x = e.targetX;

      d.y = lerp(
        e.targetY - 34,
        e.targetY,
        t2
      );

      d.rot = lerp(
        d.rot,
        0,
        0.15
      );

      state.speed = lerp(
        state.speed,
        0,
        0.15
      );

    } else if (
      e.t <=
      APPROACH + LAND + DELIVER
    ) {
      d.x = e.targetX;
      d.y = e.targetY;
      d.rot = 0;

      state.speed = 0;

      var t3 = clamp(
        (e.t - APPROACH - LAND) / DELIVER,
        0,
        1
      );

      if (
        state.box.doorProgress === 0 &&
        t3 > 0.02
      ) {
        sfxDeliver();
      }

      state.box.doorProgress =
        easeOutCubic(t3);

      if (t3 >= 1) {
        state.box.attached = false;
      }

    } else if (
      e.t <=
      APPROACH + LAND + DELIVER + PAUSE
    ) {
      // small settle pause before win screen
    } else {
      winGame();
    }
  }

  /* ---------------------------------------------------------------------
     RENDERING — BACKGROUND
  --------------------------------------------------------------------- */
  function drawSky() {
    var g = ctx.createLinearGradient(
      0,
      0,
      0,
      REF_H
    );

    g.addColorStop(0, "#6ec6f2");
    g.addColorStop(0.55, "#9fdcf2");
    g.addColorStop(1, "#cdeef0");

    ctx.fillStyle = g;
    ctx.fillRect(
      0,
      0,
      refW,
      REF_H
    );

    // sun
    var sx = refW * 0.84;
    var sy = 90;

    var sg = ctx.createRadialGradient(
      sx,
      sy,
      4,
      sx,
      sy,
      70
    );

    sg.addColorStop(
      0,
      "rgba(255,244,200,0.95)"
    );

    sg.addColorStop(
      1,
      "rgba(255,244,200,0)"
    );

    ctx.fillStyle = sg;

    ctx.beginPath();
    ctx.arc(
      sx,
      sy,
      70,
      0,
      Math.PI * 2
    );
    ctx.fill();

    ctx.fillStyle = "#fff4d0";

    ctx.beginPath();
    ctx.arc(
      sx,
      sy,
      28,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  function drawCloudShape(cx, cy, s) {
    ctx.save();

    ctx.translate(cx, cy);
    ctx.scale(s, s);

    ctx.fillStyle =
      "rgba(255,255,255,0.92)";

    ctx.beginPath();

    ctx.ellipse(
      0,
      0,
      34,
      16,
      0,
      0,
      Math.PI * 2
    );

    ctx.ellipse(
      26,
      -6,
      22,
      14,
      0,
      0,
      Math.PI * 2
    );

    ctx.ellipse(
      -24,
      -2,
      20,
      13,
      0,
      0,
      Math.PI * 2
    );

    ctx.ellipse(
      8,
      -14,
      18,
      12,
      0,
      0,
      Math.PI * 2
    );

    ctx.fill();

    ctx.restore();
  }

  function drawClouds(dt) {
    var speed = 0.4;
    var spacing = 260;

    var offset =
      (state.distance * speed) % spacing;

    var startIndex = Math.floor(
      (
        state.distance * speed -
        refW -
        100
      ) / spacing
    );

    var endIndex = Math.ceil(
      (
        state.distance * speed +
        refW +
        100
      ) / spacing
    );

    for (
      var i = startIndex;
      i <= endIndex;
      i++
    ) {
      var baseX =
        i * spacing -
        state.distance * speed;

      var h1 = hash(i * 3.1);
      var h2 = hash(i * 7.7);

      var cy = 55 + h1 * 90;
      var s = 0.55 + h2 * 0.55;

      drawCloudShape(
        baseX + h2 * 60,
        cy,
        s
      );
    }
  }

  function drawTree(x, groundY, seed) {
    var h1 = hash(seed);
    var h2 = hash(seed + 1.7);

    var scale = 0.75 + h1 * 0.5;
    var trunkH = 26 * scale;

    ctx.save();

    ctx.translate(
      x,
      groundY
    );

    ctx.fillStyle = "#8a5a34";

    ctx.fillRect(
      -4 * scale,
      -trunkH,
      8 * scale,
      trunkH
    );

    ctx.fillStyle =
      "rgba(20,50,20,0.18)";

    ctx.beginPath();

    ctx.ellipse(
      0,
      2,
      26 * scale,
      6,
      0,
      0,
      Math.PI * 2
    );

    ctx.fill();

    var greens = [
      "#4f9a52",
      "#3f8a45",
      "#5aab5d"
    ];

    for (var k = 0; k < 4; k++) {
      var hk =
        hash(seed + k * 2.3);

      var ox =
        (hk - 0.5) *
        26 *
        scale;

      var oy =
        -trunkH -
        hk * 14 * scale -
        6;

      var r =
        (
          16 +
          hash(seed + k) * 10
        ) *
        scale;

      ctx.fillStyle =
        greens[k % greens.length];

      ctx.beginPath();

      ctx.arc(
        ox,
        oy,
        r,
        0,
        Math.PI * 2
      );

      ctx.fill();
    }

    ctx.restore();
  }

  function drawMidBuilding(x, groundY, seed) {
    var h1 = hash(seed);
    var h2 = hash(seed + 4.2);

    var w = 70 + h1 * 55;
    var height = 90 + h2 * 150;

    var y =
      groundY - height;

    var hue =
      200 +
      Math.floor(
        hash(seed + 1) * 40
      );

    ctx.fillStyle =
      "hsl(" +
      hue +
      ",28%," +
      (78 - h2 * 18) +
      "%)";

    ctx.fillRect(
      x,
      y,
      w,
      height
    );

    ctx.fillStyle =
      "rgba(255,255,255,0.35)";

    ctx.fillRect(
      x,
      y,
      w,
      4
    );

    ctx.fillStyle =
      "rgba(255,255,255,0.55)";

    var cols =
      Math.max(
        2,
        Math.floor(w / 16)
      );

    var rows =
      Math.max(
        2,
        Math.floor(height / 20)
      );

    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        if (
          hash(
            seed +
            r * 13.1 +
            c * 7.7
          ) > 0.32
        ) {
          ctx.fillRect(
            x +
              6 +
              c * (w / cols),
            y +
              10 +
              r * (height / rows),
            (w / cols) * 0.5,
            (height / rows) * 0.45
          );
        }
      }
    }
  }

  function drawBakery(x, groundY) {
    var w = 168;
    var h = 118;
    var y = groundY - h;

    ctx.save();

    ctx.fillStyle = "#f4e0bd";

    ctx.fillRect(
      x,
      y + 24,
      w,
      h - 24
    );

    ctx.fillStyle = "#e1553b";

    ctx.beginPath();

    ctx.moveTo(
      x - 8,
      y + 30
    );

    ctx.lineTo(
      x + w + 8,
      y + 30
    );

    ctx.lineTo(
      x + w - 4,
      y + 4
    );

    ctx.lineTo(
      x + 4,
      y + 4
    );

    ctx.closePath();
    ctx.fill();

    for (var i = 0; i < 6; i++) {
      ctx.fillStyle =
        i % 2 === 0
          ? "#c8412a"
          : "#f6d9c9";

      ctx.beginPath();

      var sx0 =
        x - 8 +
        (i * (w + 16)) / 6;

      var sx1 =
        x - 8 +
        ((i + 1) * (w + 16)) / 6;

      ctx.moveTo(
        sx0,
        y + 30
      );

      ctx.lineTo(
        sx1,
        y + 30
      );

      ctx.lineTo(
        sx1,
        y + 42
      );

      ctx.lineTo(
        sx0,
        y + 42
      );

      ctx.closePath();
      ctx.fill();
    }

    ctx.fillStyle = "#7fd0e6";

    ctx.fillRect(
      x + 14,
      y + 52,
      w - 28,
      44
    );

    ctx.strokeStyle = "#c98a3f";
    ctx.lineWidth = 4;

    ctx.strokeRect(
      x + 14,
      y + 52,
      w - 28,
      44
    );

    ctx.fillStyle = "#d9a441";

    for (var b = 0; b < 5; b++) {
      ctx.beginPath();

      ctx.ellipse(
        x + 26 + b * 24,
        y + 84,
        9,
        6,
        0,
        0,
        Math.PI * 2
      );

      ctx.fill();
    }

    ctx.fillStyle = "#8a5a34";

    ctx.fillRect(
      x + w / 2 - 14,
      y + 78,
      28,
      40
    );

    ctx.fillStyle = "#fff6e6";

    ctx.fillRect(
      x + w / 2 - 46,
      y - 4,
      92,
      22
    );

    ctx.strokeStyle = "#c8412a";
    ctx.lineWidth = 2;

    ctx.strokeRect(
      x + w / 2 - 46,
      y - 4,
      92,
      22
    );

    ctx.fillStyle = "#c8412a";

    ctx.font =
      'bold 12px "Segoe UI"';

    ctx.textAlign = "center";

    ctx.fillText(
      "PADARIA",
      x + w / 2,
      y + 12
    );

    ctx.restore();
  }

  var BAKERY_TILE_INDEX = 2;

  function drawMidLayer() {
    var speed = 0.62;
    var spacing = 210;

    var groundY =
      state.level
        ? state.level.groundY
        : REF_H - GROUND_H;

    var startIndex =
      Math.floor(
        (
          state.distance * speed -
          refW -
          200
        ) / spacing
      );

    var endIndex =
      Math.ceil(
        (
          state.distance * speed +
          refW +
          200
        ) / spacing
      );

    for (
      var i = startIndex;
      i <= endIndex;
      i++
    ) {
      var baseX =
        i * spacing -
        state.distance * speed;

      if (i === BAKERY_TILE_INDEX) {
        drawBakery(
          baseX,
          groundY
        );
      } else if (
        hash(i * 5.5) > 0.6
      ) {
        drawTree(
          baseX + spacing * 0.5,
          groundY,
          i * 9.1
        );
      } else {
        drawMidBuilding(
          baseX,
          groundY,
          i * 3.7
        );
      }
    }
  }

  function drawPole(x, groundY) {
    ctx.save();

    ctx.strokeStyle = "#5c5548";
    ctx.fillStyle = "#5c5548";
    ctx.lineWidth = 5;

    ctx.beginPath();

    ctx.moveTo(
      x,
      groundY
    );

    ctx.lineTo(
      x,
      groundY - 92
    );

    ctx.stroke();

    ctx.beginPath();

    ctx.moveTo(
      x - 22,
      groundY - 86
    );

    ctx.lineTo(
      x + 22,
      groundY - 86
    );

    ctx.lineWidth = 4;
    ctx.stroke();

    [-16, -2, 12].forEach(function (ox) {
      ctx.beginPath();

      ctx.arc(
        x + ox,
        groundY - 90,
        2.6,
        0,
        Math.PI * 2
      );

      ctx.fill();
    });

    ctx.restore();
  }

  function drawFrontLayer() {
    var groundY =
      state.level
        ? state.level.groundY
        : REF_H - GROUND_H;

    // road
    var rg = ctx.createLinearGradient(
      0,
      groundY,
      0,
      REF_H
    );

    rg.addColorStop(
      0,
      "#5a6472"
    );

    rg.addColorStop(
      1,
      "#3d4652"
    );

    ctx.fillStyle = rg;

    ctx.fillRect(
      0,
      groundY,
      refW,
      REF_H - groundY
    );

    ctx.fillStyle = "#4a5460";

    ctx.fillRect(
      0,
      groundY,
      refW,
      6
    );

    // lane dashes
    var dashSpacing = 46;

    var dashOffset =
      state.distance %
      dashSpacing;

    ctx.fillStyle =
      "rgba(255,255,255,0.55)";

    for (
      var x = -dashOffset;
      x < refW + dashSpacing;
      x += dashSpacing
    ) {
      ctx.fillRect(
        x,
        groundY +
          (REF_H - groundY) * 0.55,
        22,
        4
      );
    }

    // sidewalk edge
    ctx.fillStyle = "#8f98a3";

    ctx.fillRect(
      0,
      groundY - 6,
      refW,
      6
    );

    // postes + fios cobrindo toda a tela e também a área depois do destino
    var poleSpacing = 200;

    var startWorld =
      state.distance -
      refW -
      300;

    var endWorld =
      state.distance +
      refW +
      700;

    var startIndex =
      Math.floor(
        startWorld /
        poleSpacing
      );

    var endIndex =
      Math.ceil(
        endWorld /
        poleSpacing
      );

    var poleXs = [];

    for (
      var i = startIndex;
      i <= endIndex;
      i++
    ) {
      poleXs.push(
        i * poleSpacing -
        state.distance
      );
    }

    // fios
    ctx.strokeStyle =
      "rgba(40,40,40,0.55)";

    ctx.lineWidth = 1.4;

    for (var w = 0; w < 3; w++) {
      ctx.beginPath();

      for (
        var p = 0;
        p < poleXs.length;
        p++
      ) {
        var px = poleXs[p];

        var py =
          groundY -
          86 +
          w * 7;

        if (p === 0) {
          ctx.moveTo(
            px - 22,
            py
          );
        } else {
          var prevX =
            poleXs[p - 1] +
            22;

          var midX =
            (
              prevX +
              (px - 22)
            ) / 2;

          ctx.quadraticCurveTo(
            midX,
            py + 10,
            px - 22,
            py
          );
        }
      }

      ctx.stroke();
    }

    for (
      var pp = 0;
      pp < poleXs.length;
      pp++
    ) {
      drawPole(
        poleXs[pp],
        groundY
      );
    }
  }

  /* ---------------------------------------------------------------------
     RENDERING — OBSTACLES
  --------------------------------------------------------------------- */
  function drawPillar(x, top, bottom) {
    var w = PILLAR_W;

    function seg(y0, y1) {
      if (y1 <= y0) return;

      var g = ctx.createLinearGradient(
        x,
        0,
        x + w,
        0
      );

      g.addColorStop(
        0,
        "#e9ecef"
      );

      g.addColorStop(
        0.5,
        "#ffffff"
      );

      g.addColorStop(
        1,
        "#c7ccd2"
      );

      ctx.fillStyle = g;

      ctx.fillRect(
        x,
        y0,
        w,
        y1 - y0
      );

      ctx.fillStyle =
        "rgba(0,0,0,0.08)";

      ctx.fillRect(
        x,
        y0,
        6,
        y1 - y0
      );

      ctx.fillRect(
        x + w - 6,
        y0,
        6,
        y1 - y0
      );

      ctx.strokeStyle =
        "rgba(0,0,0,0.06)";

      for (
        var yy = y0 + 14;
        yy < y1;
        yy += 22
      ) {
        ctx.beginPath();

        ctx.moveTo(
          x + 4,
          yy
        );

        ctx.lineTo(
          x + w - 4,
          yy
        );

        ctx.stroke();
      }

      ctx.fillStyle = "#dfe3e7";

      var capH = 10;

      if (y0 === 0) {
        ctx.fillRect(
          x - 4,
          y1 - capH,
          w + 8,
          capH
        );
      } else {
        ctx.fillRect(
          x - 4,
          y0,
          w + 8,
          capH
        );
      }
    }

    seg(0, top);
    seg(
      bottom,
      REF_H - GROUND_H
    );
  }

  function drawBuildingObstacle(
    x,
    top,
    bottom,
    seed
  ) {
    var w = PILLAR_W;

    function seg(y0, y1) {
      if (y1 <= y0) return;

      ctx.fillStyle = "#c9d3dc";

      ctx.fillRect(
        x,
        y0,
        w,
        y1 - y0
      );

      ctx.fillStyle =
        "rgba(120,140,160,0.5)";

      var cols = 3;

      var rows =
        Math.max(
          2,
          Math.floor(
            (y1 - y0) / 22
          )
        );

      for (
        var r = 0;
        r < rows;
        r++
      ) {
        for (
          var c = 0;
          c < cols;
          c++
        ) {
          if (
            hash(
              seed +
              r * 4.1 +
              c * 2.3
            ) > 0.35
          ) {
            ctx.fillRect(
              x +
                6 +
                c * (w / cols),
              y0 +
                8 +
                r *
                  (
                    (y1 - y0) /
                    rows
                  ),
              (w / cols) * 0.55,
              (
                (y1 - y0) /
                rows
              ) * 0.5
            );
          }
        }
      }

      ctx.fillStyle =
        "#aeb9c4";

      ctx.fillRect(
        x - 3,
        y0 === 0
          ? y1 - 8
          : y0,
        w + 6,
        8
      );
    }

    seg(0, top);

    seg(
      bottom,
      REF_H - GROUND_H
    );
  }

  function drawChimneyObstacle(
    x,
    top,
    bottom
  ) {
    var w = PILLAR_W;

    function seg(y0, y1) {
      if (y1 <= y0) return;

      var brick = "#b5502f";
      var mortar =
        "rgba(255,255,255,0.18)";

      ctx.fillStyle = brick;

      ctx.fillRect(
        x,
        y0,
        w,
        y1 - y0
      );

      ctx.strokeStyle = mortar;
      ctx.lineWidth = 2;

      for (
        var yy = y0;
        yy < y1;
        yy += 12
      ) {
        ctx.beginPath();

        ctx.moveTo(
          x,
          yy
        );

        ctx.lineTo(
          x + w,
          yy
        );

        ctx.stroke();
      }

      var offset = 0;

      for (
        var yy2 = y0;
        yy2 < y1;
        yy2 += 12
      ) {
        for (
          var xx = x - 14 + offset;
          xx < x + w;
          xx += 26
        ) {
          ctx.beginPath();

          ctx.moveTo(
            xx,
            yy2
          );

          ctx.lineTo(
            xx,
            yy2 + 12
          );

          ctx.stroke();
        }

        offset =
          offset === 0
            ? 13
            : 0;
      }

      ctx.fillStyle = "#8a3c22";

      ctx.fillRect(
        x - 4,
        y0 === 0
          ? y1 - 10
          : y0,
        w + 8,
        10
      );
    }

    seg(0, top);

    seg(
      bottom,
      REF_H - GROUND_H
    );
  }

  function drawWallObstacle(
    x,
    top,
    bottom
  ) {
    var w = PILLAR_W;

    function seg(y0, y1) {
      if (y1 <= y0) return;

      var g =
        ctx.createLinearGradient(
          x,
          y0,
          x,
          y1
        );

      g.addColorStop(
        0,
        "#9aa4ad"
      );

      g.addColorStop(
        1,
        "#7c8790"
      );

      ctx.fillStyle = g;

      ctx.fillRect(
        x,
        y0,
        w,
        y1 - y0
      );

      ctx.strokeStyle =
        "rgba(0,0,0,0.12)";

      ctx.lineWidth = 1;

      for (
        var yy = y0 + 10;
        yy < y1;
        yy += 26
      ) {
        ctx.beginPath();

        ctx.moveTo(
          x,
          yy
        );

        ctx.lineTo(
          x + w,
          yy
        );

        ctx.stroke();
      }

      ctx.fillStyle =
        "#6a747d";

      ctx.fillRect(
        x - 4,
        y0 === 0
          ? y1 - 9
          : y0,
        w + 8,
        9
      );
    }

    seg(0, top);

    seg(
      bottom,
      REF_H - GROUND_H
    );
  }

  function drawObstacles() {
    var lvl = state.level;

    for (
      var i = 0;
      i < lvl.obstacles.length;
      i++
    ) {
      var o = lvl.obstacles[i];

      var sx =
        o.worldX -
        state.distance;

      if (
        sx > refW + 40 ||
        sx < -PILLAR_W - 40
      ) {
        continue;
      }

      var top =
        o.center -
        o.gap / 2;

      var bottom =
        o.center +
        o.gap / 2;

      if (o.type === "pillar") {
        drawPillar(
          sx,
          top,
          bottom
        );
      } else if (
        o.type === "building"
      ) {
        drawBuildingObstacle(
          sx,
          top,
          bottom,
          o.seed
        );
      } else if (
        o.type === "chimney"
      ) {
        drawChimneyObstacle(
          sx,
          top,
          bottom
        );
      } else {
        drawWallObstacle(
          sx,
          top,
          bottom
        );
      }
    }
  }

  /* ---------------------------------------------------------------------
     RENDERING — HOUSE
  --------------------------------------------------------------------- */
  function drawHouse() {
    var lvl = state.level;

    if (!lvl) return;

    var sx =
      lvl.house.worldX -
      state.distance;

    if (
      sx > refW + 260 ||
      sx < -260
    ) {
      return;
    }

    var groundY = lvl.groundY;

    var w = 210;
    var h = 132;

    var x = sx;
    var y =
      groundY - h;

    ctx.save();

    // landing pad
    ctx.fillStyle =
      "rgba(40,40,40,0.18)";

    ctx.beginPath();

    ctx.ellipse(
      x + 96,
      groundY + 4,
      70,
      10,
      0,
      0,
      Math.PI * 2
    );

    ctx.fill();

    ctx.strokeStyle = "#f2a73b";
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);

    ctx.beginPath();

    ctx.ellipse(
      x + 96,
      groundY - 2,
      58,
      14,
      0,
      0,
      Math.PI * 2
    );

    ctx.stroke();

    ctx.setLineDash([]);

    // path
    ctx.fillStyle = "#d7c9a8";

    ctx.fillRect(
      x + 74,
      groundY - 6,
      44,
      6
    );

    // plants
    ctx.fillStyle = "#3f8a45";

    [
      x - 8,
      x + w + 10
    ].forEach(function (px) {
      ctx.beginPath();

      ctx.arc(
        px,
        groundY - 8,
        10,
        0,
        Math.PI * 2
      );

      ctx.fill();

      ctx.beginPath();

      ctx.arc(
        px + 8,
        groundY - 4,
        7,
        0,
        Math.PI * 2
      );

      ctx.fill();
    });

    // garage
    ctx.fillStyle = "#cfd6dc";

    ctx.fillRect(
      x - 46,
      groundY - 60,
      46,
      60
    );

    ctx.fillStyle = "#9aa4ad";

    ctx.fillRect(
      x - 42,
      groundY - 40,
      38,
      36
    );

    // main body
    var bodyGrad =
      ctx.createLinearGradient(
        x,
        y + 40,
        x,
        groundY
      );

    bodyGrad.addColorStop(
      0,
      "#fdf1de"
    );

    bodyGrad.addColorStop(
      1,
      "#f3ddb8"
    );

    ctx.fillStyle = bodyGrad;

    ctx.fillRect(
      x,
      y + 40,
      w,
      h - 40
    );

    // roof
    ctx.fillStyle = "#3f5a72";

    ctx.beginPath();

    ctx.moveTo(
      x - 14,
      y + 44
    );

    ctx.lineTo(
      x + w / 2,
      y - 8
    );

    ctx.lineTo(
      x + w + 14,
      y + 44
    );

    ctx.closePath();

    ctx.fill();

    ctx.fillStyle = "#2f4457";

    ctx.fillRect(
      x + w / 2 - 8,
      y - 34,
      14,
      30
    );

    // windows
    ctx.fillStyle = "#8fd8ee";

    ctx.fillRect(
      x + 22,
      y + 62,
      40,
      34
    );

    ctx.fillRect(
      x + w - 62,
      y + 62,
      40,
      34
    );

    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;

    ctx.strokeRect(
      x + 22,
      y + 62,
      40,
      34
    );

    ctx.strokeRect(
      x + w - 62,
      y + 62,
      40,
      34
    );

    if (
      state.phase === Phase.WIN ||
      state.phase === Phase.ENDING
    ) {
      ctx.fillStyle =
        "rgba(255, 214, 130, 0.55)";

      ctx.fillRect(
        x + 22,
        y + 62,
        40,
        34
      );

      ctx.fillRect(
        x + w - 62,
        y + 62,
        40,
        34
      );
    }

    // door
    var doorW = 46;
    var doorH = 62;

    ctx.fillStyle = "#c8412a";

    ctx.fillRect(
      x + w / 2 - doorW / 2,
      groundY - doorH,
      doorW,
      doorH
    );

    ctx.fillStyle = "#f2a73b";

    ctx.beginPath();

    ctx.arc(
      x + w / 2 +
        doorW / 2 -
        8,
      groundY -
        doorH / 2,
      2.6,
      0,
      Math.PI * 2
    );

    ctx.fill();

    // porch light
    ctx.fillStyle =
      "rgba(255,220,140,0.9)";

    ctx.beginPath();

    ctx.arc(
      x + w / 2 -
        doorW / 2 -
        10,
      groundY -
        doorH +
        6,
      4,
      0,
      Math.PI * 2
    );

    ctx.fill();

    // sign
    ctx.save();

    ctx.translate(
      x + w + 34,
      groundY - 46
    );

    ctx.rotate(-0.02);

    ctx.fillStyle = "#0e1e30";

    ctx.fillRect(
      -4,
      0,
      6,
      46
    );

    ctx.fillStyle = "#fff6e6";

    ctx.fillRect(
      -58,
      -14,
      118,
      30
    );

    ctx.strokeStyle = "#e1553b";
    ctx.lineWidth = 2;

    ctx.strokeRect(
      -58,
      -14,
      118,
      30
    );

    ctx.fillStyle = "#e1553b";

    ctx.font =
      "bold 11px Segoe UI";

    ctx.textAlign = "center";

    ctx.fillText(
      "DESTINO DE",
      1,
      -1
    );

    ctx.fillText(
      "ENTREGA",
      1,
      10
    );

    ctx.restore();

    ctx.restore();
  }

  /* ---------------------------------------------------------------------
     RENDERING — DRONE + BOX
  --------------------------------------------------------------------- */
  function drawDrone(dt) {
    var d = state.drone;

    state.propAngle +=
      dt *
      (
        10 +
        Math.abs(d.vy) * 0.02
      );

    ctx.save();

    ctx.translate(
      d.x,
      d.y
    );

    ctx.rotate(
      (d.rot * Math.PI) / 180
    );

    // arms
    ctx.strokeStyle = "#2c3a45";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";

    [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1]
    ].forEach(function (s) {
      ctx.beginPath();

      ctx.moveTo(
        0,
        0
      );

      ctx.lineTo(
        s[0] * 22,
        s[1] * 10
      );

      ctx.stroke();
    });

    // propellers
    [
      [-22, -10],
      [22, -10],
      [-22, 10],
      [22, 10]
    ].forEach(function (p) {
      ctx.save();

      ctx.translate(
        p[0],
        p[1]
      );

      ctx.rotate(
        state.propAngle
      );

      ctx.fillStyle =
        "rgba(60,70,80,0.55)";

      ctx.beginPath();

      ctx.ellipse(
        0,
        0,
        13,
        3.4,
        0,
        0,
        Math.PI * 2
      );

      ctx.fill();

      ctx.rotate(
        Math.PI / 2
      );

      ctx.beginPath();

      ctx.ellipse(
        0,
        0,
        13,
        3.4,
        0,
        0,
        Math.PI * 2
      );

      ctx.fill();

      ctx.restore();

      ctx.fillStyle = "#1f2a33";

      ctx.beginPath();

      ctx.arc(
        p[0],
        p[1],
        3,
        0,
        Math.PI * 2
      );

      ctx.fill();
    });

    // legs
    ctx.strokeStyle = "#3a4750";
    ctx.lineWidth = 3;

    ctx.beginPath();

    ctx.moveTo(
      -14,
      12
    );

    ctx.lineTo(
      -16,
      22
    );

    ctx.stroke();

    ctx.beginPath();

    ctx.moveTo(
      14,
      12
    );

    ctx.lineTo(
      16,
      22
    );

    ctx.stroke();

    // body
    var bg =
      ctx.createLinearGradient(
        -26,
        -12,
        26,
        14
      );

    bg.addColorStop(
      0,
      "#3f6b8a"
    );

    bg.addColorStop(
      0.5,
      "#f2a73b"
    );

    bg.addColorStop(
      1,
      "#2f5470"
    );

    ctx.fillStyle = bg;

    roundRect(
      ctx,
      -26,
      -12,
      52,
      24,
      9
    );

    ctx.fill();

    ctx.fillStyle =
      "rgba(255,255,255,0.25)";

    roundRect(
      ctx,
      -22,
      -10,
      44,
      7,
      4
    );

    ctx.fill();

    // camera
    ctx.fillStyle = "#182228";

    ctx.beginPath();

    ctx.arc(
      -2,
      4,
      7,
      0,
      Math.PI * 2
    );

    ctx.fill();

    ctx.fillStyle = "#6fd8ff";

    ctx.beginPath();

    ctx.arc(
      -3,
      3,
      3,
      0,
      Math.PI * 2
    );

    ctx.fill();

    // status lights
    ctx.fillStyle =
      state.invincible
        ? "#33c48d"
        : "#e1553b";

    ctx.beginPath();

    ctx.arc(
      22,
      -6,
      2.6,
      0,
      Math.PI * 2
    );

    ctx.fill();

    ctx.fillStyle = "#7cf0c4";

    ctx.beginPath();

    ctx.arc(
      -22,
      -6,
      2.2,
      0,
      Math.PI * 2
    );

    ctx.fill();

    ctx.restore();

    drawBox(dt);
  }

  function drawBox(dt) {
    var d = state.drone;

    ctx.save();

    if (state.box.attached) {
      var bx = d.x;
      var by = d.y + 24;

      ctx.strokeStyle = "#8a6a3f";
      ctx.lineWidth = 2;

      ctx.beginPath();

      ctx.moveTo(
        d.x - 8,
        d.y + 12
      );

      ctx.lineTo(
        bx - 8,
        by - 8
      );

      ctx.stroke();

      ctx.beginPath();

      ctx.moveTo(
        d.x + 8,
        d.y + 12
      );

      ctx.lineTo(
        bx + 8,
        by - 8
      );

      ctx.stroke();

      paintBox(
        bx,
        by,
        1
      );

    } else {
      var lvl = state.level;

      var houseSx =
        lvl.house.worldX -
        state.distance;

      var doorX =
        houseSx + 105;

      var doorY =
        lvl.groundY - 30;

      var t =
        state.box.doorProgress;

      var bx2 =
        lerp(
          d.x,
          doorX,
          Math.min(
            1,
            t * 1.3
          )
        );

      var by2 =
        lerp(
          d.y + 24,
          doorY,
          t
        );

      paintBox(
        bx2,
        by2,
        1 - t * 0.12
      );
    }

    ctx.restore();
  }

  function paintBox(
    x,
    y,
    scale
  ) {
    ctx.save();

    ctx.translate(
      x,
      y
    );

    ctx.scale(
      scale,
      scale
    );

    ctx.fillStyle = "#cf9a5c";

    roundRect(
      ctx,
      -16,
      -10,
      32,
      22,
      3
    );

    ctx.fill();

    ctx.fillStyle = "#b87f43";

    ctx.fillRect(
      -16,
      -1,
      32,
      4
    );

    ctx.fillRect(
      -2,
      -10,
      4,
      22
    );

    ctx.fillStyle = "#fff6e6";

    ctx.fillRect(
      -13,
      3,
      16,
      8
    );

    ctx.strokeStyle = "#e1553b";
    ctx.lineWidth = 1.4;

    ctx.strokeRect(
      -13,
      3,
      16,
      8
    );

    ctx.fillStyle = "#e1553b";

    ctx.font =
      "bold 6px Segoe UI";

    ctx.textAlign = "left";

    ctx.fillText(
      "PADARIA",
      -12,
      8.5
    );

    ctx.restore();
  }

  function drawDroneShadow() {
    var lvl = state.level;

    if (!lvl) return;

    var d = state.drone;

    var t = clamp(
      1 -
        (
          lvl.groundY -
          d.y
        ) / 260,
      0.12,
      0.5
    );

    ctx.save();

    ctx.fillStyle =
      "rgba(10,20,32," +
      (0.28 * t) +
      ")";

    ctx.beginPath();

    ctx.ellipse(
      d.x,
      lvl.groundY + 3,
      26 * t + 8,
      6 * t + 2,
      0,
      0,
      Math.PI * 2
    );

    ctx.fill();

    ctx.restore();
  }

  function roundRect(
    c,
    x,
    y,
    w,
    h,
    r
  ) {
    c.beginPath();

    c.moveTo(
      x + r,
      y
    );

    c.arcTo(
      x + w,
      y,
      x + w,
      y + h,
      r
    );

    c.arcTo(
      x + w,
      y + h,
      x,
      y + h,
      r
    );

    c.arcTo(
      x,
      y + h,
      x,
      y,
      r
    );

    c.arcTo(
      x,
      y,
      x + w,
      y,
      r
    );

    c.closePath();
  }

  /* ---------------------------------------------------------------------
     MAIN LOOP
  --------------------------------------------------------------------- */
  var lastT = null;

  function frame(ts) {
    if (lastT === null) {
      lastT = ts;
    }

    var dt = Math.min(
      (ts - lastT) / 1000,
      0.033
    );

    lastT = ts;

    state.time += dt;

    if (
      state.phase === Phase.PLAYING
    ) {
      updatePlaying(dt);
    } else if (
      state.phase === Phase.ENDING
    ) {
      updateEnding(dt);
    }

    if (!state.level) {
      state.level =
        generateLevel();
    }

    ctx.save();

    ctx.scale(
      scaleFactor,
      scaleFactor
    );

    ctx.clearRect(
      0,
      0,
      refW,
      REF_H
    );

    drawSky();
    drawClouds(dt);
    drawMidLayer();
    drawFrontLayer();
    drawObstacles();
    drawHouse();
    drawDroneShadow();
    drawDrone(dt);

    ctx.restore();

    requestAnimationFrame(frame);
  }

  /* ---------------------------------------------------------------------
     PREVIEW CANVAS
  --------------------------------------------------------------------- */
  (function previewLoop() {
    var pcanvas =
      document.getElementById(
        "preview-canvas"
      );

    var pctx =
      pcanvas.getContext("2d");

    var pW = 480;
    var pH = 240;

    function resizeP() {
      var dpr =
        Math.min(
          window.devicePixelRatio || 1,
          2
        );

      pcanvas.width =
        pcanvas.clientWidth * dpr;

      pcanvas.height =
        pcanvas.clientHeight * dpr;
    }

    window.addEventListener(
      "resize",
      resizeP
    );

    resizeP();

    var t0 = null;

    function pframe(ts) {
      requestAnimationFrame(
        pframe
      );

      if (
        screenStart.classList.contains(
          "hidden"
        )
      ) {
        return;
      }

      if (t0 === null) {
        t0 = ts;
      }

      var t =
        (ts - t0) / 1000;

      var s =
        pcanvas.height / pH;

      var w =
        pcanvas.width / s;

      pctx.save();

      pctx.scale(
        s,
        s
      );

      pctx.clearRect(
        0,
        0,
        w,
        pH
      );

      // sky
      var g =
        pctx.createLinearGradient(
          0,
          0,
          0,
          pH
        );

      g.addColorStop(
        0,
        "#6ec6f2"
      );

      g.addColorStop(
        1,
        "#cdeef0"
      );

      pctx.fillStyle = g;

      pctx.fillRect(
        0,
        0,
        w,
        pH
      );

      var scroll =
        t * 55;

      // clouds
      for (
        var i = -1;
        i < 5;
        i++
      ) {
        var cx =
          (
            i * 170 -
            scroll * 0.5
          ) %
          (w + 300);

        pctx.save();

        pctx.globalAlpha = 0.9;
        pctx.fillStyle = "#fff";

        pctx.beginPath();

        pctx.ellipse(
          cx + 40,
          30 +
            (i % 3) * 14,
          22,
          10,
          0,
          0,
          Math.PI * 2
        );

        pctx.ellipse(
          cx + 60,
          26 +
            (i % 3) * 14,
          15,
          8,
          0,
          0,
          Math.PI * 2
        );

        pctx.fill();

        pctx.restore();
      }

      var groundY =
        pH - 34;

      pctx.fillStyle =
        "#4a5460";

      pctx.fillRect(
        0,
        groundY,
        w,
        pH - groundY
      );

      // spaced-out pillars
      for (
        var k = 0;
        k < 4;
        k++
      ) {
        var px =
          (
            k * 190 +
            60 -
            scroll
          ) %
            (w + 220) -
          40;

        var gapY =
          90 +
          ((k * 37) % 60);

        var gap = 60;

        pctx.fillStyle =
          "#eef1f3";

        pctx.fillRect(
          px,
          0,
          30,
          gapY - gap / 2
        );

        pctx.fillRect(
          px,
          gapY + gap / 2,
          30,
          groundY -
            (gapY + gap / 2)
        );
      }

      // house
      var houseX =
        w -
        70 +
        Math.sin(t * 0.6) * 4;

      pctx.fillStyle =
        "#f3ddb8";

      pctx.fillRect(
        houseX,
        groundY - 46,
        60,
        46
      );

      pctx.fillStyle =
        "#3f5a72";

      pctx.beginPath();

      pctx.moveTo(
        houseX - 6,
        groundY - 46
      );

      pctx.lineTo(
        houseX + 30,
        groundY - 66
      );

      pctx.lineTo(
        houseX + 66,
        groundY - 46
      );

      pctx.fill();

      // drone
      var dy =
        100 +
        Math.sin(t * 3) * 26;

      var dx = 90;

      pctx.save();

      pctx.translate(
        dx,
        dy
      );

      var rot =
        Math.sin(t * 3) * 0.18;

      pctx.rotate(rot);

      pctx.strokeStyle =
        "#2c3a45";

      pctx.lineWidth = 4;

      [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1]
      ].forEach(function (sgn) {
        pctx.beginPath();

        pctx.moveTo(
          0,
          0
        );

        pctx.lineTo(
          sgn[0] * 16,
          sgn[1] * 7
        );

        pctx.stroke();
      });

      var propA =
        t * 26;

      [
        [-16, -7],
        [16, -7],
        [-16, 7],
        [16, 7]
      ].forEach(function (p) {
        pctx.save();

        pctx.translate(
          p[0],
          p[1]
        );

        pctx.rotate(
          propA
        );

        pctx.fillStyle =
          "rgba(60,70,80,0.5)";

        pctx.beginPath();

        pctx.ellipse(
          0,
          0,
          9,
          2.4,
          0,
          0,
          Math.PI * 2
        );

        pctx.fill();

        pctx.restore();
      });

      var bgrad =
        pctx.createLinearGradient(
          -18,
          -8,
          18,
          10
        );

      bgrad.addColorStop(
        0,
        "#3f6b8a"
      );

      bgrad.addColorStop(
        1,
        "#f2a73b"
      );

      pctx.fillStyle =
        bgrad;

      roundRect(
        pctx,
        -18,
        -8,
        36,
        16,
        6
      );

      pctx.fill();

      // box
      pctx.fillStyle =
        "#cf9a5c";

      pctx.fillRect(
        -8,
        12,
        16,
        12
      );

      pctx.restore();
      pctx.restore();
    }

    requestAnimationFrame(
      pframe
    );
  })();

  /* ---------------------------------------------------------------------
     CONFETTI / FIREWORKS
  --------------------------------------------------------------------- */
  var confettiCanvas =
    document.getElementById(
      "confetti-canvas"
    );

  var cctx =
    confettiCanvas.getContext(
      "2d"
    );

  var confettiParticles = [];
  var fireworks = [];
  var confettiRunning = false;

  function resizeConfetti() {
    var dpr =
      Math.min(
        window.devicePixelRatio || 1,
        2
      );

    confettiCanvas.width =
      confettiCanvas.clientWidth * dpr;

    confettiCanvas.height =
      confettiCanvas.clientHeight * dpr;
  }

  window.addEventListener(
    "resize",
    resizeConfetti
  );

  var CONFETTI_COLORS = [
    "#e1553b",
    "#f2a73b",
    "#33c48d",
    "#4de3ff",
    "#fff6e6"
  ];

  function startConfetti() {
    resizeConfetti();

    confettiParticles = [];
    fireworks = [];

    // aumentado para preencher a tela toda
    var count = 260;

    for (
      var i = 0;
      i < count;
      i++
    ) {
      confettiParticles.push({
        x:
          Math.random() *
          confettiCanvas.width,

        y:
          Math.random() *
          confettiCanvas.height,

        vx:
          (Math.random() - 0.5) *
          60,

        vy:
          60 +
          Math.random() * 90,

        size:
          4 +
          Math.random() * 6,

        color:
          CONFETTI_COLORS[
            i %
            CONFETTI_COLORS.length
          ],

        rot:
          Math.random() *
          Math.PI,

        vrot:
          (Math.random() - 0.5) *
          6
      });
    }

    confettiRunning = true;
    lastConfettiT = null;

    requestAnimationFrame(
      confettiFrame
    );

    scheduleFirework();
  }

  function scheduleFirework() {
    if (!confettiRunning) return;

    spawnFirework();

    setTimeout(
      scheduleFirework,
      700 +
        Math.random() * 700
    );
  }

  function spawnFirework() {
    var dpr =
      Math.min(
        window.devicePixelRatio || 1,
        2
      );

    // fogos agora podem aparecer pela tela inteira
    var x =
      Math.random() *
      confettiCanvas.width;

    var y =
      (
        0.05 +
        Math.random() * 0.8
      ) *
      confettiCanvas.height;

    var color =
      CONFETTI_COLORS[
        Math.floor(
          Math.random() *
          CONFETTI_COLORS.length
        )
      ];

    var parts = [];
    var n = 26;

    for (
      var i = 0;
      i < n;
      i++
    ) {
      var ang =
        (i / n) *
        Math.PI *
        2;

      var spd =
        (
          60 +
          Math.random() * 60
        ) *
        dpr;

      parts.push({
        x: x,
        y: y,
        vx:
          Math.cos(ang) *
          spd,
        vy:
          Math.sin(ang) *
          spd,
        life: 1
      });
    }

    fireworks.push({
      parts: parts,
      color: color
    });
  }

  var lastConfettiT = null;

  function confettiFrame(ts) {
    if (!confettiRunning) return;

    if (lastConfettiT === null) {
      lastConfettiT = ts;
    }

    var dt = Math.min(
      (ts - lastConfettiT) / 1000,
      0.033
    );

    lastConfettiT = ts;

    cctx.clearRect(
      0,
      0,
      confettiCanvas.width,
      confettiCanvas.height
    );

    for (
      var i = 0;
      i < confettiParticles.length;
      i++
    ) {
      var p =
        confettiParticles[i];

      p.x +=
        p.vx * dt;

      p.y +=
        p.vy * dt;

      p.rot +=
        p.vrot * dt;

      if (
        p.y >
        confettiCanvas.height + 20
      ) {
        p.y = -20;

        p.x =
          Math.random() *
          confettiCanvas.width;
      }

      cctx.save();

      cctx.translate(
        p.x,
        p.y
      );

      cctx.rotate(
        p.rot
      );

      cctx.fillStyle =
        p.color;

      cctx.fillRect(
        -p.size / 2,
        -p.size / 2,
        p.size,
        p.size * 0.6
      );

      cctx.restore();
    }

    for (
      var f =
        fireworks.length - 1;
      f >= 0;
      f--
    ) {
      var fw =
        fireworks[f];

      var alive = false;

      cctx.save();

      cctx.fillStyle =
        fw.color;

      for (
        var j = 0;
        j < fw.parts.length;
        j++
      ) {
        var pt =
          fw.parts[j];

        if (
          pt.life <= 0
        ) {
          continue;
        }

        pt.x +=
          pt.vx * dt;

        pt.y +=
          pt.vy * dt;

        pt.vy +=
          90 * dt;

        pt.life -=
          dt * 0.7;

        if (
          pt.life > 0
        ) {
          alive = true;

          cctx.globalAlpha =
            clamp(
              pt.life,
              0,
              1
            );

          cctx.beginPath();

          cctx.arc(
            pt.x,
            pt.y,
            2.6,
            0,
            Math.PI * 2
          );

          cctx.fill();
        }
      }

      cctx.restore();

      if (!alive) {
        fireworks.splice(
          f,
          1
        );
      }
    }

    if (
      state.phase === Phase.WIN
    ) {
      requestAnimationFrame(
        confettiFrame
      );
    } else {
      confettiRunning = false;
    }
  }

  /* ---------------------------------------------------------------------
     BOOT
  --------------------------------------------------------------------- */
  resizeMainCanvas();

  state.level =
    generateLevel();

  requestAnimationFrame(
    frame
  );

})();
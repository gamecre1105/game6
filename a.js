(() => {
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const grid = 40;
  const cells = 12; // 12x12

  const msg = document.getElementById('msg');
  const controlKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyR']);
  const pending = { dir: null, togglePause: false, reset: false };

  function scheduleDir(nx, ny) {
    if (!dir) return;
    if (nx === -dir.x && ny === -dir.y) return; // prevent 180
    pending.dir = { x: nx, y: ny };
  }

  addEventListener('keydown', e => {
    if (controlKeys.has(e.code)) e.preventDefault();
    if (e.code === 'ArrowUp') scheduleDir(0, -1);
    if (e.code === 'ArrowDown') scheduleDir(0, 1);
    if (e.code === 'ArrowLeft') scheduleDir(-1, 0);
    if (e.code === 'ArrowRight') scheduleDir(1, 0);
    if (e.code === 'Space') pending.togglePause = true;
    if (e.code === 'KeyR') pending.reset = true;
  });
  // フォーカスが外れているとキーが届かないため、キャンバスにフォーカスを当てる
  canvas.tabIndex = 0;
  window.addEventListener('load', () => canvas.focus());
  canvas.addEventListener('pointerdown', () => canvas.focus());

  const HIGH_SCORE_KEY = 'snake_high_score';
  let snake, dir, apple, score, paused, over, speed, tick, lastTs, highScore;
  const revealed = new Set(); // "x,y" of cells already revealed

  // オフスクリーン: 背景、グリッド、マスク（未開封マス）
  const bg = document.createElement('canvas');
  bg.width = W; bg.height = H;
  const bgctx = bg.getContext('2d');

  const gridLayer = document.createElement('canvas');
  gridLayer.width = W; gridLayer.height = H;
  const gridctx = gridLayer.getContext('2d');

  const mask = document.createElement('canvas');
  mask.width = W; mask.height = H;
  const maskctx = mask.getContext('2d');

  let photoReady = false;

  function buildGrid() {
    gridctx.clearRect(0, 0, W, H);
    gridctx.strokeStyle = 'rgba(255,255,255,0.08)';
    gridctx.lineWidth = 1;
    for (let i = 0; i <= cells; i++) {
      gridctx.beginPath(); gridctx.moveTo(i * grid, 0); gridctx.lineTo(i * grid, H); gridctx.stroke();
      gridctx.beginPath(); gridctx.moveTo(0, i * grid); gridctx.lineTo(W, i * grid); gridctx.stroke();
    }
  }

  function fillGradient() {
    const grad = bgctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#f1c40f');
    grad.addColorStop(0.5, '#e67e22');
    grad.addColorStop(1, '#e74c3c');
    bgctx.fillStyle = grad;
    bgctx.fillRect(0, 0, W, H);
    photoReady = true;
  }

  // 写真（オフスクリーン）を image.png から読み込み
  const img = new Image();
  img.src = 'image.png';
  img.onload = () => {
    bgctx.clearRect(0, 0, W, H);
    bgctx.drawImage(img, 0, 0, W, H);
    photoReady = true;
  };
  img.onerror = fillGradient;

  buildGrid();

  function resetMask() {
    maskctx.fillStyle = '#000';
    maskctx.fillRect(0, 0, W, H);
  }

  function clearMaskCell(x, y) {
    maskctx.clearRect(x * grid, y * grid, grid, grid);
  }

  function loadHighScore() {
    try {
      const v = localStorage.getItem(HIGH_SCORE_KEY);
      const n = v ? Number(v) : 0;
      highScore = Number.isFinite(n) && n > 0 ? n : 0;
    } catch {
      highScore = 0;
    }
  }

  function saveHighScore() {
    try {
      localStorage.setItem(HIGH_SCORE_KEY, String(highScore));
    } catch {
      // ignore storage errors (private mode, etc.)
    }
  }

  function reset() {
    snake = [{ x: 3, y: 6 }];
    dir = { x: 1, y: 0 };
    apple = spawnApple();
    score = 0;
    paused = false;
    over = false;
    speed = 8; // ticks per second
    tick = 0;
    lastTs = 0;
    revealed.clear();
    resetMask();
    // 初期位置をめくる
    revealed.add(`${snake[0].x},${snake[0].y}`);
    clearMaskCell(snake[0].x, snake[0].y);
    msg.textContent = 'リンゴを食べよう！';
  }

  function spawnApple() {
    const bottom = [];
    const top = [];
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const key = `${x},${y}`;
        if (revealed.has(key)) continue; // 既に出現したマスは除外
        if (snake.some(s => s.x === x && s.y === y)) continue;
        if (y >= cells / 2) bottom.push({ x, y });
        else top.push({ x, y });
      }
    }
    if (!bottom.length && !top.length) return null;

    const pickBottom = bottom.length && (Math.random() < 2 / 3 || !top.length);
    const pool = pickBottom ? bottom : top;
    const pos = pool[Math.floor(Math.random() * pool.length)];
    const r = Math.random();
    const type = r < 1 / 100
      ? 'blue'
      : r < 1 / 100 + 1 / 5
      ? 'orange'
      : 'red'; // 1% blue, 1/5 orange, otherwise red
    return { ...pos, type };
  }

  function update(dt) {
    if (paused || over) return;
    tick += dt;
    const interval = 1000 / speed;
    if (tick < interval) return;
    tick = 0;

    const head = { x: snake[0].x + dir.x, y: snake[0].y + dir.y };
    // 壁判定: はみ出したらゲームオーバー
    if (head.x < 0 || head.x >= cells || head.y < 0 || head.y >= cells) {
      over = true;
      msg.textContent = `ゲームオーバー 壁に衝突 スコア:${score} (Rで再開)`;
      return;
    }

    // self collision
    if (snake.some(s => s.x === head.x && s.y === head.y)) {
      over = true;
      msg.textContent = `ゲームオーバー スコア:${score} (Rで再開)`;
      return;
    }

    snake.unshift(head);
    if (apple && head.x === apple.x && head.y === apple.y) {
      score += 10;
      if (score > highScore) {
        highScore = score;
        saveHighScore();
      }
      revealed.add(`${head.x},${head.y}`);
      clearMaskCell(head.x, head.y);
      if (apple.type === 'orange') {
        // Orange apple shortens the snake by 2, but keep at least 1 segment (the head)
        const keep = Math.max(1, snake.length - 2);
        while (snake.length > keep) snake.pop();
      }
      if (apple.type === 'blue') {
        // Blue apple resets snake length to 1 (head only)
        snake = [snake[0]];
      }
      apple = spawnApple();
      if (!apple) {
        over = true;
        msg.textContent = `全マスめくり達成！ スコア:${score} (Rで再開)`;
        return;
      }
      speed = Math.min(20, speed + 0.03); // slightly faster
    } else {
      snake.pop();
    }
  }

  function draw() {
    if (photoReady) ctx.drawImage(bg, 0, 0, W, H);
    else ctx.clearRect(0, 0, W, H);
    ctx.drawImage(mask, 0, 0, W, H);     // 未開封マスの黒レイヤ
    ctx.drawImage(gridLayer, 0, 0, W, H); // グリッド線

    // apple
    if (apple) {
      ctx.fillStyle = apple.type === 'orange'
        ? '#e67e22'
        : apple.type === 'blue'
        ? '#3498db'
        : '#e74c3c';
      ctx.beginPath();
      ctx.arc(apple.x * grid + grid / 2, apple.y * grid + grid / 2, grid * 0.35, 0, Math.PI * 2);
      ctx.fill();
    }
    // snake
    if (!over) {
      snake.forEach((s, idx) => {
        ctx.fillStyle = idx === 0 ? '#2ecc71' : '#27ae60';
        ctx.fillRect(s.x * grid + 2, s.y * grid + 2, grid - 4, grid - 4);
      });
    }
    // HUD
    ctx.fillStyle = '#fff';
    ctx.fillText(`Score: ${score}`, 10, 16);
    ctx.fillText(`Speed: ${speed.toFixed(1)}`, 10, 32);
    ctx.fillText(`開封: ${revealed.size} / ${cells * cells}`, 10, 48);
    ctx.fillText(`Best: ${highScore}`, 10, 64);
    if (paused) ctx.fillText('一時停止中 (Space)', W / 2 - 60, H / 2);
    if (over) ctx.fillText('ゲームオーバー (Rで再開)', W / 2 - 80, H / 2);
  }

  function loop(ts) {
    if (pending.reset) { reset(); pending.reset = false; }
    if (pending.togglePause && !over) { paused = !paused; }
    pending.togglePause = false;
    if (pending.dir) { dir = pending.dir; pending.dir = null; }

    const dt = lastTs ? ts - lastTs : 16;
    lastTs = ts;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  loadHighScore();
  reset();
  loop(0);
})();

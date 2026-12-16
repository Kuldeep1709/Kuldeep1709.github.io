/* ==========================================================================
   Animated background (canvas behind the page content)
   - Circuit board: chips, PCB traces and signal pulses travelling along them.
     Traces near the cursor light up; clicking sends a burst of pulses.
   - Snippets: math, C/C++, LLVM IR, MLIR and assembly drifting upward over
     the board. They step out of the cursor's way and fade behind page text.
   Respects prefers-reduced-motion (draws one still frame, no animation).
   ========================================================================== */
(() => {
  'use strict';

  const root = document.documentElement;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TAU = Math.PI * 2;
  const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  const SERIF = "'Source Serif 4', Georgia, serif";

  const canvas = document.createElement('canvas');
  canvas.id = 'bg';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let W = 0, H = 0, dpr = 1, offX = 0, offY = 0;
  let INK = '36, 38, 43', ACC = '180, 83, 42', K = 1;
  const ink = (a) => `rgba(${INK}, ${Math.min(1, a * K).toFixed(3)})`;
  const acc = (a) => `rgba(${ACC}, ${Math.min(1, a * K).toFixed(3)})`;
  const mouse = { x: -1e4, y: -1e4, t: 0 };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // Seeded PRNG (mulberry32) so the board looks the same on every page.
  function rng(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function readColors() {
    const cs = getComputedStyle(root);
    INK = cs.getPropertyValue('--fx-ink').trim() || INK;
    ACC = cs.getPropertyValue('--fx-accent').trim() || ACC;
    K = parseFloat(cs.getPropertyValue('--fx-strength')) || 1;
  }

  function measure() {
    const box = canvas.getBoundingClientRect();
    offX = box.left; offY = box.top; // canvas starts right of the sidebar on desktop
    W = canvas.clientWidth || window.innerWidth;
    H = canvas.clientHeight || window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /* ------------------------------------------------------------------------
     Circuit board
     ------------------------------------------------------------------------ */
  function createBoard() {
    const rand = rng(1709);
    const G = W < 720 ? 24 : 28;
    const cols = Math.ceil(W / G) + 1, rows = Math.ceil(H / G) + 1;
    const ox = (W - (cols - 1) * G) / 2, oy = (H - (rows - 1) * G) / 2;
    const used = new Uint8Array(cols * rows);
    const diagUsed = new Uint8Array(cols * rows);
    const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
    const free = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && !used[r * cols + c];
    const traces = [], chips = [];

    // Random walk on the grid: mostly straight runs with short 45° joints.
    function walk(c, r, d, maxLen, straight) {
      const pts = [[c, r]];
      used[r * cols + c] = 1;
      for (let i = 0; i < maxLen; i++) {
        if (i >= straight && rand() < (d % 2 ? 0.5 : 0.12)) d = (d + (rand() < 0.5 ? 1 : 7)) % 8;
        const [dx, dy] = DIRS[d];
        const nc = c + dx, nr = r + dy;
        if (!free(nc, nr)) break;
        if (dx && dy) {
          const cell = Math.min(r, nr) * cols + Math.min(c, nc);
          if (diagUsed[cell]) break; // don't let two diagonals cross
          diagUsed[cell] = 1;
        }
        c = nc; r = nr;
        used[r * cols + c] = 1;
        pts.push([c, r]);
      }
      return pts;
    }

    function addTrace(pts, fromChip) {
      if (pts.length < (fromChip ? 3 : 4)) return;
      const P = pts.map(([c, r]) => ({ x: ox + c * G, y: oy + r * G }));
      const len = [0];
      for (let i = 1; i < P.length; i++) len.push(len[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y));
      const xs = P.map((p) => p.x), ys = P.map((p) => p.y);
      traces.push({
        P, len, total: len[len.length - 1], fromChip,
        minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys),
      });
    }

    // Chips first, so traces can fan out from their pins.
    const labels = ['CPU', 'GPU', 'FPGA', 'RISC-V', 'ALU', 'MMU', 'DMA', 'SRAM'];
    for (let i = labels.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [labels[i], labels[j]] = [labels[j], labels[i]]; }
    const wantChips = W < 720 ? 1 : clamp(Math.round((W * H) / 320000), 2, 6);
    for (let tries = 0; tries < 100 && chips.length < wantChips; tries++) {
      const cw = 3 + Math.floor(rand() * 3), ch = 3 + Math.floor(rand() * 2);
      const c0 = 3 + Math.floor(rand() * Math.max(1, cols - cw - 6));
      const r0 = 3 + Math.floor(rand() * Math.max(1, rows - ch - 6));
      let ok = true;
      for (let r = r0 - 3; r <= r0 + ch + 3 && ok; r++) {
        for (let c = c0 - 3; c <= c0 + cw + 3; c++) if (!free(c, r)) { ok = false; break; }
      }
      if (!ok) continue;
      for (let r = r0; r <= r0 + ch; r++) for (let c = c0; c <= c0 + cw; c++) used[r * cols + c] = 1;
      chips.push({ c0, r0, cw, ch, x: ox + c0 * G, y: oy + r0 * G, w: cw * G, h: ch * G, label: labels[chips.length % labels.length] });
    }
    const pinLen = () => (4 + rand() * 14) | 0;
    for (const k of chips) {
      for (let c = k.c0 + 1; c < k.c0 + k.cw; c++) {
        if (rand() < 0.75) addTrace(walk(c, k.r0, 6, pinLen(), 2), true);
        if (rand() < 0.75) addTrace(walk(c, k.r0 + k.ch, 2, pinLen(), 2), true);
      }
      for (let r = k.r0 + 1; r < k.r0 + k.ch; r++) {
        if (rand() < 0.75) addTrace(walk(k.c0, r, 4, pinLen(), 2), true);
        if (rand() < 0.75) addTrace(walk(k.c0 + k.cw, r, 0, pinLen(), 2), true);
      }
    }
    const want = Math.round((W * H) / 12000);
    for (let tries = 0; tries < want * 6 && traces.length < want; tries++) {
      const c = Math.floor(rand() * cols), r = Math.floor(rand() * rows);
      if (free(c, r)) addTrace(walk(c, r, Math.floor(rand() * 4) * 2, 3 + Math.floor(rand() * 12), 1), false);
    }

    // The static board is drawn once into an offscreen layer.
    const layer = document.createElement('canvas');
    function renderLayer() {
      layer.width = canvas.width;
      layer.height = canvas.height;
      const g = layer.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.lineWidth = 1.2;
      g.strokeStyle = ink(0.11);
      g.beginPath();
      for (const t of traces) {
        g.moveTo(t.P[0].x, t.P[0].y);
        for (let i = 1; i < t.P.length; i++) g.lineTo(t.P[i].x, t.P[i].y);
      }
      g.stroke();
      for (const t of traces) {
        const e = t.P[t.P.length - 1];
        g.beginPath(); g.arc(e.x, e.y, 2.8, 0, TAU);
        g.strokeStyle = ink(0.17); g.stroke();
        if (!t.fromChip) {
          g.beginPath(); g.arc(t.P[0].x, t.P[0].y, 2, 0, TAU);
          g.fillStyle = ink(0.17); g.fill();
        }
      }
    }
    renderLayer();

    // Chips are drawn every frame so they can fade while page text is over them.
    const box = (x, y, w, h, r) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); };
    function drawChips(dt, tb) {
      for (const k of chips) {
        const behindText = tb && k.x < tb.x1 && k.x + k.w > tb.x0 && k.y < tb.y1 && k.y + k.h > tb.y0;
        const target = behindText ? 0.35 : 1;
        k.dim = dt && k.dim != null ? k.dim + (target - k.dim) * Math.min(1, dt * 3) : target;
        const m = k.dim;
        box(k.x, k.y, k.w, k.h, 6);
        ctx.fillStyle = ink(0.035 * m); ctx.fill();
        ctx.lineWidth = 1.3; ctx.strokeStyle = ink(0.2 * m); ctx.stroke();
        box(k.x + 10, k.y + 10, k.w - 20, k.h - 20, 3); // the die
        ctx.lineWidth = 1; ctx.strokeStyle = ink(0.09 * m); ctx.stroke();
        ctx.beginPath(); ctx.arc(k.x + 6.5, k.y + 6.5, 1.8, 0, TAU); // pin-1 marker
        ctx.fillStyle = ink(0.24 * m); ctx.fill();
        ctx.font = `500 11px ${MONO}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = ink(0.36 * m);
        ctx.fillText(k.label, k.x + k.w / 2, k.y + k.h / 2);
      }
    }

    function pointAt(t, d) {
      d = clamp(d, 0, t.total);
      let i = 1;
      while (i < t.len.length - 1 && t.len[i] < d) i++;
      const a = t.P[i - 1], b = t.P[i], u = (d - t.len[i - 1]) / (t.len[i] - t.len[i - 1] || 1);
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
    }

    const pulses = [], flashes = [];
    const maxPulses = clamp(Math.round(traces.length / 8), 3, 18);
    let spawnIn = 0.3, mouseSpawnAt = 0, clock = 0;

    function spawn(t, rev) {
      t = t || traces[Math.floor(Math.random() * traces.length)];
      if (!t || t.total < 50) return;
      pulses.push({ t, s: 0, v: 70 + Math.random() * 90, rev: rev ?? Math.random() < 0.5, tail: 34 + Math.random() * 16 });
    }

    function drawPulse(p) {
      const t = p.t, tailEnd = p.s - p.tail;
      const head = Math.min(p.s, t.total), start = Math.max(0, tailEnd);
      if (head <= start) return;
      const at = (d) => pointAt(t, p.rev ? t.total - d : d);
      const steps = Math.max(2, Math.ceil((head - start) / 4));
      let prev = at(start);
      ctx.lineWidth = 2;
      for (let i = 1; i <= steps; i++) {
        const d = start + ((head - start) * i) / steps, q = at(d);
        ctx.strokeStyle = acc(0.6 * ((d - tailEnd) / p.tail));
        ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(q.x, q.y); ctx.stroke();
        prev = q;
      }
      if (p.s <= t.total) {
        ctx.fillStyle = acc(0.14); ctx.beginPath(); ctx.arc(prev.x, prev.y, 6, 0, TAU); ctx.fill();
        ctx.fillStyle = acc(0.9); ctx.beginPath(); ctx.arc(prev.x, prev.y, 2.1, 0, TAU); ctx.fill();
      }
    }

    // Traces near the cursor light up; moving the cursor fires pulses along them.
    function drawHover() {
      if (mouse.x < -1e3) return;
      const R = 120;
      let nearest = null, nearestD = Infinity;
      ctx.lineWidth = 1.4;
      for (const t of traces) {
        if (mouse.x < t.minX - R || mouse.x > t.maxX + R || mouse.y < t.minY - R || mouse.y > t.maxY + R) continue;
        let dmin = Infinity;
        for (const p of t.P) dmin = Math.min(dmin, Math.hypot(p.x - mouse.x, p.y - mouse.y));
        if (dmin > R) continue;
        if (dmin < nearestD) { nearestD = dmin; nearest = t; }
        ctx.strokeStyle = acc(0.3 * (1 - dmin / R));
        ctx.beginPath(); ctx.moveTo(t.P[0].x, t.P[0].y);
        for (let i = 1; i < t.P.length; i++) ctx.lineTo(t.P[i].x, t.P[i].y);
        ctx.stroke();
      }
      const moving = performance.now() - mouse.t < 120;
      if (nearest && moving && clock - mouseSpawnAt > 0.35 && pulses.length < maxPulses + 6) {
        mouseSpawnAt = clock;
        spawn(nearest);
      }
    }

    return {
      retheme: renderLayer,
      draw(dt, tb) {
        clock += dt;
        ctx.drawImage(layer, 0, 0, W, H);
        drawChips(dt, tb);
        if (reduced) return;
        ctx.lineCap = 'round';
        drawHover();
        spawnIn -= dt;
        if (spawnIn <= 0 && pulses.length < maxPulses) { spawn(); spawnIn = 0.15 + Math.random() * 0.5; }
        for (let i = pulses.length - 1; i >= 0; i--) {
          const p = pulses[i], before = p.s < p.t.total;
          p.s += p.v * dt;
          if (before && p.s >= p.t.total) {
            const e = pointAt(p.t, p.rev ? 0 : p.t.total);
            flashes.push({ x: e.x, y: e.y, age: 0 });
          }
          if (p.s - p.tail >= p.t.total) { pulses.splice(i, 1); continue; }
          drawPulse(p);
        }
        ctx.lineWidth = 1.5;
        for (let i = flashes.length - 1; i >= 0; i--) {
          const f = flashes[i];
          f.age += dt;
          if (f.age > 0.7) { flashes.splice(i, 1); continue; }
          const u = f.age / 0.7;
          ctx.strokeStyle = acc(0.5 * (1 - u));
          ctx.beginPath(); ctx.arc(f.x, f.y, 3 + 9 * u, 0, TAU); ctx.stroke();
        }
      },
      // Click: a burst of pulses leaving the click point along the closest traces.
      click(x, y) {
        const near = traces
          .map((t) => {
            const a = t.P[0], b = t.P[t.P.length - 1];
            const da = Math.hypot(a.x - x, a.y - y), db = Math.hypot(b.x - x, b.y - y);
            return { t, d: Math.min(da, db), rev: db < da };
          })
          .sort((m, n) => m.d - n.d)
          .slice(0, 5);
        for (const m of near) spawn(m.t, m.rev);
      },
    };
  }

  /* ------------------------------------------------------------------------
     Snippets: math, C/C++, LLVM IR, MLIR, assembly
     ------------------------------------------------------------------------ */
  const MATH_GLYPHS = ['∑', '∫', '∂', '∇', 'π', 'λ', '∞', '√', '∈', '∀', '∃', '⊕', '⊗', 'Δ', 'ℤ', 'ℝ', 'φ', 'ε', '∏', '≡'];
  const MATH = [
    'Ax = b', '∇f(x) = 0', 'det(A) ≠ 0', 'e^(iπ) + 1 = 0', 'xᵀAx ≥ 0', '‖x‖₂ ≤ 1', 'a^(p−1) ≡ 1 (mod p)',
    'gcd(a, b) = gcd(b, a mod b)', 'φ(n)', 'C(n, k)', 'λ₁ ≥ λ₂ ≥ … ≥ λₙ', 'P(A | B)', 'T(n) = 2T(n/2) + O(n)',
    '∑ 1/k² = π²/6', 'A = QR', 'E[X] = ∑ x·p(x)', 'ℤ/pℤ', 'O(n log n)', 'n! ≈ √(2πn)(n/e)ⁿ', '∂L/∂w',
  ];
  const CPP = [
    '#include <bits/stdc++.h>', 'std::vector<int> adj[N];', 'constexpr int MOD = 1e9 + 7;', 'template <typename T>',
    'uint64_t', 'alignas(64)', 'volatile', '__restrict__', 'nullptr', 'std::move(x)', 'int main() {', 'i & -i',
    'x & (x - 1)', '1LL << 62', '~0ULL', 'dp[i][j]', 'while (lo < hi)', 'sort(a.begin(), a.end());',
    'ios::sync_with_stdio(false);', 'dfs(v, u);', 'seg[2 * i + 1]', 'std::atomic<int>', 'reinterpret_cast<char*>',
    '#pragma omp parallel for', '__global__ void kernel()', '__syncthreads();', 'std::unique_ptr<T>', 'memcpy(dst, src, n);',
  ];
  const LLVM = [
    'define i32 @main()', '%2 = load i32, ptr %1', '%3 = add nsw i32 %2, 1', 'br label %loop', 'phi i64 [ 0, %entry ]',
    'getelementptr inbounds', 'alloca i32, align 4', 'ret void', 'call float @llvm.fma.f32', 'opt -O3 -S',
    'clang -emit-llvm', 'llc -march=riscv64', 'icmp slt i32 %i, %n', 'SSA', '!tbaa',
  ];
  const MLIR = [
    'func.func @matmul', '%0 = arith.addi %a, %b : i32', 'scf.for %i = %c0 to %n', 'affine.for %i = 0 to 1024',
    'memref<16x16xf32>', 'tensor<4x4xf32>', 'linalg.matmul', 'mlir-opt --lower-affine', 'gpu.launch', 'vector.fma',
    'llvm.mlir.constant', 'builtin.module',
  ];
  const ASM = [
    'mov rax, [rbp-8]', 'xor eax, eax', 'syscall', 'lock cmpxchg', 'vfmadd231ps', 'lw a0, 0(sp)', 'addi sp, sp, -16',
    'jmp .L2', '0xDEADBEEF', '0x7ffd5c3e', 'AVX-512', 'L1d miss', 'TLB', 'NAND', 'XOR', 'CLK', 'RISC-V', 'x86-64', 'mfence',
  ];

  function createSnippets() {
    const rand = rng(1729);
    const decks = new Map();
    const draw = (list, r) => { // shuffled deck per list: no repeats until it runs out
      let deck = decks.get(list);
      if (!deck || !deck.length) {
        deck = list.slice();
        for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
        decks.set(list, deck);
      }
      return deck.pop();
    };

    function assign(s, r, initial) {
      const k = r();
      const depth = 0.5 + r() * 0.5;
      if (k < 0.22) {
        s.text = draw(MATH_GLYPHS, r); s.font = `italic 400 ${(16 + r() * 13) | 0}px ${SERIF}`; s.rot = (r() - 0.5) * 0.4;
      } else if (k < 0.4) {
        s.text = draw(MATH, r); s.font = `italic 400 ${(13 + r() * 3) | 0}px ${SERIF}`; s.rot = (r() - 0.5) * 0.12;
      } else {
        s.text = draw([CPP, LLVM, MLIR, ASM][Math.floor(r() * 4)], r);
        s.font = `400 ${(11 + r() * 2.5) | 0}px ${MONO}`; s.rot = 0;
      }
      ctx.font = s.font;
      s.width = ctx.measureText(s.text).width;
      s.y = initial ? r() * H : H + 30;
      s.x = placeX(s, r);
      s.vy = -(5 + 10 * depth);
      s.sway = 5 + r() * 12; s.ph = r() * TAU; s.w = 0.2 + r() * 0.4;
      s.alpha = 0.09 + 0.09 * depth;
      s.tint = r() < 0.18; // a few snippets take the accent colour
    }

    // Keep snippets fully on screen and try a few spots to avoid overlapping neighbours.
    const items = [];
    function placeX(s, r) {
      const half = s.width / 2, lo = Math.min(half + 8, W / 2), hi = Math.max(W - half - 8, W / 2);
      let best = lo + r() * (hi - lo), bestPen = Infinity;
      for (let k = 0; k < 6 && bestPen > 0; k++) {
        const x = lo + r() * (hi - lo);
        let pen = 0;
        for (const o of items) {
          if (o !== s && Math.abs(o.y - s.y) < 34) pen += Math.max(0, half + o.width / 2 + 16 - Math.abs(x - o.x));
        }
        if (pen < bestPen) { bestPen = pen; best = x; }
      }
      return best;
    }

    const n = clamp(Math.round((W * H) / 26000), 12, 48);
    for (let i = 0; i < n; i++) {
      const s = { ox: 0, oy: 0, dim: 1 };
      assign(s, rand, true);
      items.push(s);
    }
    let clock = 0;

    return {
      // tb: the page text's box in canvas coordinates; snippets fade while behind it.
      draw(dt, tb) {
        clock += dt;
        const R = 140, ease = Math.min(1, dt * 6);
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const s of items) {
          s.y += s.vy * dt;
          if (s.y < -30) assign(s, Math.random, false);
          const bx = s.x + Math.sin(clock * s.w + s.ph) * s.sway, by = s.y;
          let tx = 0, ty = 0, near = 0;
          if (mouse.x > -1e3) { // step out of the cursor's way
            const dx = bx - mouse.x, dy = by - mouse.y, d = Math.hypot(dx, dy);
            if (d < R && d > 0.1) { near = 1 - d / R; tx = (dx / d) * near * 36; ty = (dy / d) * near * 36; }
          }
          s.ox += (tx - s.ox) * ease; s.oy += (ty - s.oy) * ease;
          const x = bx + s.ox, y = by + s.oy, half = s.width / 2;
          const behindText = tb && x + half > tb.x0 && x - half < tb.x1 && y > tb.y0 && y < tb.y1;
          const target = behindText ? 0.4 : 1;
          s.dim = dt ? s.dim + (target - s.dim) * Math.min(1, dt * 3) : target;
          const a = s.alpha * s.dim;
          ctx.fillStyle = near > 0.05 ? acc(a + near * 0.5) : s.tint ? acc(a * 1.15) : ink(a);
          ctx.font = s.font;
          if (s.rot) {
            ctx.save(); ctx.translate(x, y); ctx.rotate(s.rot);
            ctx.fillText(s.text, 0, 0);
            ctx.restore();
          } else {
            ctx.fillText(s.text, x, y);
          }
        }
      },
    };
  }

  /* ------------------------------------------------------------------------
     Wiring
     ------------------------------------------------------------------------ */
  let board = null, snippets = null, raf = 0, last = 0;
  const textEl = document.querySelector('.content section') || document.querySelector('.content');

  function textBox() {
    if (!textEl) return null;
    const r = textEl.getBoundingClientRect();
    return { x0: r.left - offX - 12, x1: r.right - offX + 12, y0: r.top - offY - 12, y1: r.bottom - offY + 12 };
  }

  function frame(dt) {
    const tb = textBox();
    ctx.clearRect(0, 0, W, H);
    board.draw(dt, tb);
    snippets.draw(dt, tb);
  }

  function loop(t) {
    raf = requestAnimationFrame(loop);
    const dt = last ? Math.min((t - last) / 1000, 0.05) : 0;
    last = t;
    frame(dt);
  }

  function start() {
    cancelAnimationFrame(raf);
    board = createBoard();
    snippets = createSnippets();
    if (reduced) { frame(0); return; }
    last = 0;
    raf = requestAnimationFrame(loop);
  }

  new MutationObserver(() => {
    readColors();
    if (board) board.retheme();
    if (reduced && board) frame(0);
  }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (canvas.clientWidth === W && canvas.clientHeight === H && canvas.getBoundingClientRect().left === offX) return;
      measure();
      start();
    }, 200);
  });

  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    mouse.x = e.clientX - offX; mouse.y = e.clientY - offY; mouse.t = performance.now();
  }, { passive: true });
  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) mouse.x = mouse.y = -1e4; });

  window.addEventListener('click', (e) => {
    if (!board || reduced) return;
    if (e.target.closest('a, button, .sidebar')) return;
    if (String(window.getSelection ? window.getSelection() : '').length) return; // user is selecting text
    board.click(e.clientX - offX, e.clientY - offY);
  });

  readColors();
  measure();
  start();
  requestAnimationFrame(() => canvas.classList.add('on'));
})();

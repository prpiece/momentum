/*
 * Momentum ASCII rocket. A 3D rocket drawn as text: nose, porthole, bands, panel seams, four swept fins and a
 * flickering flame. It spins on its own axis; you set where it points.
 *
 * Plain script (works from a file:// page) or CommonJS:
 *   <script src="ascii-rocket.js"></script>
 *   const rocket = AsciiRocket.mount(document.getElementById('hero-rocket'), { rows: 84, size: 7 });
 *   rocket.set({ tilt: 45 });   // degrees, 0 = nose up, + = clockwise. Any angle works, so it can loop.
 *   rocket.stop();
 *
 *   AsciiRocket.render({ time: 0, tilt: 0, rows: 60 })  // -> { body, flame } strings, no DOM
 *
 * Options: rows (detail, 20–120; width is rows / 0.6 columns), size (font px), color, flameColor, weight,
 * tilt, lean (degrees the nose tips toward you), spin (false = hold still), flame (false = no exhaust).
 * Under prefers-reduced-motion it draws one still frame and only redraws when you call set().
 */
(function (root) {
  'use strict';

  function draw(t, tiltDeg, leanDeg, COLS, ROWS, flameOn) {
    const N = COLS * ROWS;
    const zb = new Float32Array(N).fill(-1e9), lum = new Float32Array(N), nxs = new Float32Array(N), nys = new Float32Array(N), mat = new Uint8Array(N);
    const heat = new Float32Array(N);
    const rpu = ROWS * 0.34, cpu = rpu / 0.6, PIV = -0.28; // pivot near the middle of rocket + flame // rows/cols per model unit (char cell is 0.6 wide)
    const cx = COLS / 2, cy = ROWS / 2;
    const spin = t * 0.9, ti = -tiltDeg * Math.PI / 180, le = leanDeg * Math.PI / 180;
    const cs = Math.cos(spin), ss = Math.sin(spin), ct = Math.cos(ti), st = Math.sin(ti), cl = Math.cos(le), sl = Math.sin(le);
    // light: upper left, in front
    let Lx = -0.55, Ly = 0.6, Lz = 0.6; const Ll = Math.hypot(Lx, Ly, Lz); Lx /= Ll; Ly /= Ll; Lz /= Ll;
    const rot = (x, y, z, o) => { // spin about y, tilt about z, lean about x
      const x1 = x * cs + z * ss, z1 = -x * ss + z * cs;
      const x2 = x1 * ct - y * st, y2 = x1 * st + y * ct;
      o[0] = x2; o[1] = y2 * cl - z1 * sl; o[2] = y2 * sl + z1 * cl;
    };
    const P = [0, 0, 0], Nn = [0, 0, 0];
    const splat = (x, y, z, nx, ny, nz, m) => {
      rot(nx, ny, nz, Nn);
      if (Nn[2] < -0.05) return; // facing away
      rot(x, y - PIV, z, P);
      const c = Math.round(cx + P[0] * cpu), r = Math.round(cy - P[1] * rpu);
      if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return;
      const i = r * COLS + c;
      if (P[2] <= zb[i]) return;
      zb[i] = P[2];
      const d = Math.max(0, Nn[0] * Lx + Nn[1] * Ly + Nn[2] * Lz);
      const hz = Nn[2] + Lz, hx = Nn[0] + Lx, hy = Nn[1] + Ly; // blinn half-vector approx
      const spec = Math.pow(Math.max(0, (hx * 0 + hy * 0 + hz) / Math.hypot(hx, hy, hz)) * Math.max(0, Nn[2]), 24);
      let l = 0.1 + 0.8 * d + 0.5 * spec;
      if (m === 1) l *= 0.42; else if (m === 2) l = 0.25 + 0.75 * l; else if (m === 3) l = 0.08 + 0.5 * spec + 0.15 * d; else if (m === 4) l *= 0.7;
      lum[i] = Math.min(1, l); nxs[i] = Nn[0]; nys[i] = -Nn[1]; mat[i] = m;
    };
    // profile: y from -1 (nozzle exit) to 1 (tip)
    const R = 0.24;
    const prof = (y) => {
      if (y > 0.3) { const u = (y - 0.3) / 0.7; return R * Math.pow(1 - u * u, 0.62) * (1 - 0.18 * u); }
      if (y > -0.72) return R;
      if (y > -0.8) return R - (R - 0.17) * ((-0.72 - y) / 0.08);
      if (y > -0.83) return 0.17 - 0.08 * ((-0.8 - y) / 0.03);
      const u = (-0.83 - y) / 0.17; return 0.09 + 0.06 * Math.pow(u, 1.4); // nozzle bell
    };
    const dy = 1 / (rpu * 2.4);
    const win = { y: 0.1, r: 0.1 };
    for (let y = -1; y <= 1; y += dy) {
      const r = prof(y), r2 = prof(y + 0.002), dr = (r2 - r) / 0.002;
      const nozzle = y < -0.83;
      const steps = Math.max(12, Math.ceil(2 * Math.PI * r * cpu * 2.2));
      for (let k = 0; k < steps; k++) {
        const a = (k / steps) * 2 * Math.PI;
        const sa = Math.sin(a), ca = Math.cos(a);
        let nx = sa, ny = -dr, nz = ca; const nl = Math.hypot(nx, ny, nz);
        let m = 0;
        if ((y > 0.26 && y < 0.33) || (y > -0.62 && y < -0.55)) m = 1; // bands
        if (nozzle) m = 4;
        // window (porthole) facing a=0
        const wd = Math.hypot(a > Math.PI ? (a - 2 * Math.PI) * r : a * r, y - win.y);
        if (wd < win.r) m = wd > win.r * 0.72 ? 2 : 3;
        // panel seams
        if (m === 0 && Math.abs(((a / (Math.PI / 2)) % 1) - 0.5) < 0.02 && y < 0.26 && y > -0.55) m = 1;
        splat(r * sa, y, r * ca, nx / nl, ny / nl, nz / nl, m);
        if (nozzle) splat(r * 0.96 * sa, y, r * 0.96 * ca, -nx / nl, -ny / nl, -nz / nl, 1); // inside of the bell
      }
    }
    // fins: 4, swept, at 45deg + k*90deg
    for (let f = 0; f < 4; f++) {
      const a = Math.PI / 4 + f * Math.PI / 2, sa = Math.sin(a), ca = Math.cos(a);
      const tx = ca, tz = -sa; // fin face normal (tangent to body)
      const span = 0.34, steps = Math.ceil(span * cpu * 2.2);
      for (let s = 0; s <= steps; s++) {
        const u = s / steps, d = R + u * span;
        const y0 = -0.76 - u * 0.2, y1 = -0.2 - u * 0.48; // bottom and top edges
        for (let y = y0; y <= y1; y += dy) {
          const m = u > 0.86 ? 1 : 0;
          splat(d * sa + tx * 0.012, y, d * ca + tz * 0.012, tx, 0, tz, m);
          splat(d * sa - tx * 0.012, y, d * ca - tz * 0.012, -tx, 0, -tz, m);
        }
      }
    }
    // flame: particles below the nozzle along the axis
    if (flameOn) {
      let seed = Math.floor(t * 30) * 9301 + 49297;
      const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
      const len = 0.62 + 0.12 * Math.sin(t * 11) + 0.08 * Math.sin(t * 23.7);
      for (let k = 0; k < 1400; k++) {
        const u = Math.pow(rnd(), 0.8), ang = rnd() * 2 * Math.PI, rr = 0.13 * Math.pow(1 - u, 0.7) * Math.sqrt(rnd()) + 0.02;
        rot(rr * Math.sin(ang), -1.0 - u * len - PIV, rr * Math.cos(ang), P);
        const c = Math.round(cx + P[0] * cpu), r = Math.round(cy - P[1] * rpu);
        if (c < 0 || c >= COLS || r < 0 || r >= ROWS) continue;
        const i = r * COLS + c;
        if (zb[i] > P[2]) continue;
        heat[i] += (1 - u) * 0.22;
      }
    }
    const ramp = '.,:;-=+*#%@', fr = ' .:-=+*#%@';
    let body = '', flame = '';
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const i = r * COLS + c;
        if (zb[i] > -1e9) {
          const edge = (c === 0 || zb[i - 1] === -1e9) || (c === COLS - 1 || zb[i + 1] === -1e9) || (r === 0 || zb[i - COLS] === -1e9) || (r === ROWS - 1 || zb[i + COLS] === -1e9);
          let ch;
          if (edge && mat[i] !== 3) {
            const nx = nxs[i], ny = nys[i], ax = Math.abs(nx), ay = Math.abs(ny);
            ch = ax > ay * 2.4 ? '|' : ay > ax * 2.4 ? (ny > 0 ? '_' : '-') : ((nx > 0) === (ny < 0) ? '\\' : '/');
          } else if (mat[i] === 2) ch = lum[i] > 0.6 ? '@' : 'O';
          else ch = ramp[Math.min(ramp.length - 1, Math.floor(lum[i] * ramp.length))];
          body += ch; flame += ' ';
        } else {
          body += ' ';
          const h = heat[i];
          flame += h > 0 ? fr[Math.min(fr.length - 1, 1 + Math.floor(h * 2.2))] : ' ';
        }
      }
      body += '\n'; flame += '\n';
    }
    return { body, flame };
  }

  function render(o) {
    o = o || {};
    const rows = Math.max(8, Math.round(o.rows || 84));
    return draw(o.time || 0, o.tilt || 0, o.lean == null ? 12 : o.lean, Math.round(rows / 0.6), rows, o.flame !== false);
  }

  function mount(el, opts) {
    const o = Object.assign({ rows: 84, size: 7, color: '#CFC8FF', flameColor: '#FFB547', weight: 700, tilt: 0, lean: 12, spin: true, flame: true }, opts);
    const font = (o) => o.weight + ' ' + o.size + "px/1 'JetBrains Mono', ui-monospace, monospace";
    const box = document.createElement('div');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'position:relative;display:inline-block;user-select:none';
    const pre = (top) => {
      const p = document.createElement('pre');
      p.style.cssText = 'margin:0;letter-spacing:0;white-space:pre;font-variant-ligatures:none' + (top ? ';position:absolute;left:0;top:0' : '');
      box.appendChild(p);
      return p;
    };
    const body = pre(false), flame = pre(true);
    el.appendChild(box);
    const still = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const start = performance.now();
    let raf = 0, last = 0;
    const paint = (now) => {
      body.style.font = flame.style.font = font(o);
      body.style.color = o.color;
      flame.style.color = o.flameColor;
      const out = render(Object.assign({}, o, { time: o.spin && !still ? (now - start) / 1000 : 0 }));
      body.textContent = out.body;
      flame.textContent = out.flame;
    };
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 1000 / 24) return; // 24 fps is plenty for text and keeps it cheap
      last = now;
      paint(now);
    };
    paint(start);
    if (!still) raf = requestAnimationFrame(loop);
    return {
      set(patch) { Object.assign(o, patch); if (still || !o.spin) paint(performance.now()); },
      stop() { cancelAnimationFrame(raf); box.remove(); },
      el: box
    };
  }

  const api = { render, mount };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AsciiRocket = api;
})(typeof window !== 'undefined' ? window : globalThis);

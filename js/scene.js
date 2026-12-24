/* A small perspective renderer on a 2D canvas: Florida as an extruded slab, vertiport pads, weather, flight arcs and
   air taxis. World units are kilometers (x east, y north, z up); heights are exaggerated for legibility. */
(function (root) {
  "use strict";
  const U = root.U, C = U.C;
  const K = 1.45;                 // camera distance over the span in view: larger is flatter
  const SLAB = 7;                 // thickness of the land slab
  const FONT = "Bahnschrift, 'DIN Alternate', 'Roboto Condensed', 'Segoe UI', system-ui, sans-serif";

  function Scene(canvas, florida) {
    const S = this;
    S.canvas = canvas;
    S.ctx = canvas.getContext("2d");
    S.cam = { tx: -30, ty: -20, span: 800, az: 0, el: .95 };
    S.from = null; S.to = null; S.t0 = 0; S.ms = 0;
    S.inset = { left: 0, right: 0, top: 0, bottom: 0 };
    S.queue = []; S.labels = [];
    const k = florida.unit_km;
    function ring(r) {
      const a = new Float32Array(r.length);
      for (let i = 0; i < r.length; i++) a[i] = r[i] * k;
      return a;
    }
    S.counties = florida.counties.map(function (c) { return { phase1a: c.phase1a, name: c.name, rings: c.rings.map(ring) }; });
    S.outline = florida.outline.map(ring).map(function (r) {
      let area = 0;
      for (let i = 0, n = r.length / 2; i < n; i++) {
        const j = (i + 1) % n;
        area += r[2 * i] * r[2 * j + 1] - r[2 * j] * r[2 * i + 1];
      }
      return { pts: r, ccw: area > 0 };
    });
    const KX = 111.320 * Math.cos(florida.lat0 * Math.PI / 180), KY = 110.574;
    S.grat = [];
    for (let lon = -88; lon <= -78; lon++) S.grat.push([(lon - florida.lon0) * KX, (23.5 - florida.lat0) * KY, (lon - florida.lon0) * KX, (31.5 - florida.lat0) * KY]);
    for (let lat = 24; lat <= 31; lat++) S.grat.push([(-88.5 - florida.lon0) * KX, (lat - florida.lat0) * KY, (-77.5 - florida.lon0) * KX, (lat - florida.lat0) * KY]);
    S.resize();
  }

  Scene.prototype.resize = function () {
    const S = this, r = S.canvas.getBoundingClientRect(), dpr = Math.min(root.devicePixelRatio || 1, 2);
    S.w = Math.max(50, r.width); S.h = Math.max(50, r.height); S.dpr = dpr;
    S.canvas.width = Math.round(S.w * dpr); S.canvas.height = Math.round(S.h * dpr);
  };

  /* Move the camera to a pose {tx, ty, span, az, el} over ms milliseconds. */
  Scene.prototype.pose = function (p, ms) {
    const S = this;
    if (!ms || U.reduced()) { Object.assign(S.cam, p); S.to = null; return; }
    S.from = Object.assign({}, S.cam); S.to = Object.assign({}, S.cam, p); S.t0 = performance.now(); S.ms = ms;
  };

  Scene.prototype.setup = function (now) {
    const S = this, c = S.cam;
    if (S.to) {
      const f = U.ease((now - S.t0) / S.ms);
      ["tx", "ty", "span", "az", "el"].forEach(function (k) { c[k] = U.lerp(S.from[k], S.to[k], f); });
      if (f >= 1) S.to = null;
    }
    const iw = S.w - S.inset.left - S.inset.right, ih = S.h - S.inset.top - S.inset.bottom;
    const m = Math.max(120, Math.min(iw, ih * 1.25));
    S.f = K * m; S.d = K * c.span;
    S.cx = S.inset.left + iw / 2; S.cy = S.inset.top + ih / 2;
    S.ca = Math.cos(c.az); S.sa = Math.sin(c.az); S.ce = Math.cos(c.el); S.se = Math.sin(c.el);
    S.near = S.d * .06;
    // position of the camera on the ground plane, for facing tests
    S.camx = c.tx + S.sa * S.d * S.ce; S.camy = c.ty - S.ca * S.d * S.ce;
  };

  /* World -> screen. Returns [sx, sy, pixels per km, depth] or null behind the near plane. */
  Scene.prototype.P = function (x, y, z) {
    const S = this, px = x - S.cam.tx, py = y - S.cam.ty;
    const x1 = px * S.ca + py * S.sa, y1 = -px * S.sa + py * S.ca;
    const depth = y1 * S.ce - z * S.se + S.d;
    if (depth < S.near) return null;
    const s = S.f / depth;
    return [S.cx + x1 * s, S.cy - (y1 * S.se + z * S.ce) * s, s, depth];
  };

  /* A ring on a horizontal plane as a path, clipped at the near plane. */
  Scene.prototype.ringPath = function (pts, z) {
    const S = this, ctx = S.ctx, n = pts.length / 2, tx = S.cam.tx, ty = S.cam.ty;
    let started = false, drawn = 0;
    let ax = 0, av = 0, ad = 0, ain = false;
    function cam(i) {
      const px = pts[2 * i] - tx, py = pts[2 * i + 1] - ty;
      const x1 = px * S.ca + py * S.sa, y1 = -px * S.sa + py * S.ca;
      return [x1, y1 * S.se + z * S.ce, y1 * S.ce - z * S.se + S.d];
    }
    function emit(x1, v, d) {
      const s = S.f / d, sx = S.cx + x1 * s, sy = S.cy - v * s;
      if (started) ctx.lineTo(sx, sy); else { ctx.moveTo(sx, sy); started = true; }
      drawn++;
    }
    const first = cam(n - 1);
    ax = first[0]; av = first[1]; ad = first[2]; ain = ad >= S.near;
    for (let i = 0; i < n; i++) {
      const b = cam(i), bin = b[2] >= S.near;
      if (ain !== bin) {
        const f = (S.near - ad) / (b[2] - ad);
        emit(ax + f * (b[0] - ax), av + f * (b[1] - av), S.near);
      }
      if (bin) emit(b[0], b[1], b[2]);
      ax = b[0]; av = b[1]; ad = b[2]; ain = bin;
    }
    if (drawn > 2) ctx.closePath();
    return drawn > 2;
  };

  Scene.prototype.line = function (x0, y0, z0, x1, y1, z1) {
    const a = this.P(x0, y0, z0), b = this.P(x1, y1, z1);
    if (!a || !b) return;
    this.ctx.moveTo(a[0], a[1]); this.ctx.lineTo(b[0], b[1]);
  };

  /* Sea, graticule and the land slab. */
  Scene.prototype.ground = function (now) {
    const S = this, ctx = S.ctx;
    S.setup(now);
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    ctx.clearRect(0, 0, S.w, S.h);
    ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.beginPath();
    S.grat.forEach(function (g) { S.line(g[0], g[1], -SLAB, g[2], g[3], -SLAB); });
    ctx.strokeStyle = C.seaLine; ctx.lineWidth = 1; ctx.stroke();

    // underside and walls of the slab
    ctx.beginPath();
    S.outline.forEach(function (o) { S.ringPath(o.pts, -SLAB); });
    ctx.fillStyle = C.landBottom; ctx.fill();
    ctx.beginPath();
    S.outline.forEach(function (o) {
      const p = o.pts, n = p.length / 2;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, x0 = p[2 * i], y0 = p[2 * i + 1], x1 = p[2 * j], y1 = p[2 * j + 1];
        let nx = y1 - y0, ny = x0 - x1;                          // outward normal of a counterclockwise ring
        if (!o.ccw) { nx = -nx; ny = -ny; }
        if (nx * (S.camx - x0) + ny * (S.camy - y0) <= 0) continue;
        const a = S.P(x0, y0, 0), b = S.P(x1, y1, 0), c = S.P(x1, y1, -SLAB), d = S.P(x0, y0, -SLAB);
        if (!a || !b || !c || !d) continue;
        ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.closePath();
      }
    });
    ctx.fillStyle = C.landSide; ctx.fill();

    // top faces: the counties, Phase 1A in the deeper green
    [false, true].forEach(function (phase) {
      ctx.beginPath();
      S.counties.forEach(function (c) { if (c.phase1a === phase) c.rings.forEach(function (r) { S.ringPath(r, 0); }); });
      ctx.fillStyle = phase ? C.land1a : C.land; ctx.fill();
      ctx.strokeStyle = C.landEdge; ctx.lineWidth = phase ? .9 : .6; ctx.stroke();
    });
    ctx.beginPath();
    S.outline.forEach(function (o) { S.ringPath(o.pts, 0); });
    ctx.strokeStyle = "#8fb383"; ctx.lineWidth = 1.1; ctx.stroke();
    S.queue.length = 0; S.labels.length = 0;
  };

  /* A horizontal disc as a path. */
  Scene.prototype.disc = function (x, y, z, r, seg) {
    const S = this, ctx = S.ctx; seg = seg || 22;
    let ok = true;
    for (let i = 0; i < seg; i++) {
      const a = i / seg * 2 * Math.PI, p = S.P(x + r * Math.cos(a), y + r * Math.sin(a), z);
      if (!p) { ok = false; break; }
      if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]);
    }
    if (ok) ctx.closePath();
    return ok;
  };

  /* A route as an arc above the ground. Returns the function (f) -> [x, y, z] of the arc. */
  Scene.arcAt = function (a, b, height, f) {
    return [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, height * 4 * f * (1 - f)];
  };
  Scene.prototype.arc = function (a, b, height, style) {
    const S = this, ctx = S.ctx, n = 28;
    if (style.track !== false) {
      ctx.beginPath(); S.line(a.x, a.y, .2, b.x, b.y, .2);
      ctx.strokeStyle = "rgba(15,42,54,.13)"; ctx.lineWidth = 1; ctx.setLineDash([]); ctx.stroke();
    }
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i <= n; i++) {
      const q = Scene.arcAt(a, b, height, i / n), p = S.P(q[0], q[1], q[2]);
      if (!p) { pen = false; continue; }
      if (pen) ctx.lineTo(p[0], p[1]); else { ctx.moveTo(p[0], p[1]); pen = true; }
    }
    ctx.strokeStyle = style.color; ctx.lineWidth = style.width || 1.4; ctx.globalAlpha = style.alpha == null ? 1 : style.alpha;
    ctx.setLineDash(style.dash || []); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  };

  Scene.prototype.push = function (x, y, z, draw) {
    const p = this.P(x, y, z);
    if (p) this.queue.push({ d: p[3], p: p, draw: draw });
  };

  /* Radius in km of something that should be at least px pixels on screen. */
  Scene.prototype.atLeast = function (km, px, p) { return Math.max(km, px / p[2]); };

  /* A vertiport pad. code: 0 available, 1 to 3 the cause, 4 not observed. */
  Scene.prototype.pad = function (st, code, opt) {
    const S = this, ctx = S.ctx;
    S.push(st.x, st.y, 0, function (p) {
      const r = S.atLeast(2.6, opt.focus ? 9 : 6.5, p), h = r * .28;
      ctx.beginPath(); S.disc(st.x, st.y, .05, r * 1.02);
      ctx.fillStyle = "rgba(15,42,54,.75)"; ctx.fill();
      ctx.beginPath(); S.disc(st.x, st.y, h, r);
      ctx.fillStyle = code === 0 ? "#ffffff" : code === 4 ? "#e4e7e9" : U.CAUSE[code];
      ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = opt.focus ? 1.8 : 1.1; ctx.stroke();
      if (opt.hub) {                                            // the nine representative hubs carry a second ring
        ctx.beginPath(); S.disc(st.x, st.y, h, r * .58);
        ctx.strokeStyle = code === 0 || code === 4 ? C.ink : "#ffffff"; ctx.lineWidth = 1; ctx.stroke();
      }
      if (code === 4) {                                         // not observed: hatched
        ctx.save(); ctx.beginPath(); S.disc(st.x, st.y, h, r); ctx.clip();
        ctx.beginPath();
        const c = S.P(st.x, st.y, h), R = r * c[2] * 1.2;
        for (let k = -3; k <= 3; k++) { ctx.moveTo(c[0] + k * R / 3 - R, c[1] + R); ctx.lineTo(c[0] + k * R / 3 + R, c[1] - R); }
        ctx.strokeStyle = C.none; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
      }
      if (opt.ring) {                                           // a pulse on the pad
        ctx.beginPath(); S.disc(st.x, st.y, h, r * (1.3 + 1.6 * opt.ring));
        ctx.strokeStyle = U.rgba(opt.ringColor || C.storm, 1 - opt.ring); ctx.lineWidth = 2.2; ctx.stroke();
      }
    });
  };

  function rnd(seed) { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  /* Weather above a site: 1 thunderstorm (cloud, rain, lightning), 2 wind (streaks), 3 low cloud (a stratus layer). */
  Scene.prototype.weather = function (st, code, alpha, time, seed) {
    const S = this, ctx = S.ctx;
    if (alpha <= .01 || code < 1 || code > 3) return;
    const still = U.reduced();
    S.push(st.x, st.y, code === 1 ? 6 : 2, function (p0) {
      const s = S.atLeast(3.4, 10, p0);
      ctx.globalAlpha = alpha;
      if (code === 1) {
        const zc = s * 3.1;
        // rain
        ctx.beginPath();
        for (let i = 0; i < 12; i++) {
          const ph = still ? rnd(seed + i) : (time * .9 + rnd(seed + i * 3.1)) % 1;
          const ox = (rnd(seed + i * 1.7) - .5) * s * 2.6, oy = (rnd(seed + i * 2.3) - .5) * s * 1.6;
          const z0 = zc * (1 - ph), z1 = Math.max(0, z0 - zc * .16);
          S.line(st.x + ox + (zc - z0) * .12, st.y + oy, z0, st.x + ox + (zc - z1) * .12, st.y + oy, z1);
        }
        ctx.strokeStyle = "#4f86a0"; ctx.lineWidth = 1.4; ctx.stroke();
        // lightning: a short flash now and then
        const period = 1.7 + rnd(seed) * 1.6, cyc = Math.floor((time + seed) / period), ph = (time + seed) / period - cyc;
        const flash = !still && ph < .085;
        if (flash) {
          ctx.beginPath();
          const bx = (rnd(cyc + seed) - .5) * s;
          let last = S.P(st.x + bx, st.y, zc * .95);
          if (last) {
            ctx.moveTo(last[0], last[1]);
            for (let j = 1; j <= 4; j++) {
              const q = S.P(st.x + bx * (1 - j / 4) + (j < 4 ? (rnd(cyc * 7 + j) - .5) * s * .9 : 0), st.y, zc * .95 * (1 - j / 4));
              if (q) ctx.lineTo(q[0], q[1]);
            }
            ctx.strokeStyle = "#ffd84a"; ctx.lineWidth = 4; ctx.globalAlpha = alpha * .55; ctx.stroke();
            ctx.strokeStyle = "#fffbe0"; ctx.lineWidth = 1.6; ctx.globalAlpha = alpha; ctx.stroke();
          }
        }
        // cloud: a cluster of puffs, the belly darker
        const puffs = [[-1.05, 0, 0, .85], [0, .1, .25, 1.15], [1.0, 0, .02, .8], [.45, -.2, .55, .82], [-.5, .15, .5, .78]];
        [C.cloudBelly, flash ? "#e9e9e9" : C.cloud].forEach(function (fill, pass) {
          ctx.beginPath();
          puffs.forEach(function (q) {
            const c = S.P(st.x + q[0] * s, st.y + q[1] * s, zc + q[2] * s + (pass ? s * .22 : 0));
            if (c) { const r = q[3] * s * c[2] * (pass ? .93 : 1); ctx.moveTo(c[0] + r, c[1]); ctx.arc(c[0], c[1], r, 0, 2 * Math.PI); }
          });
          ctx.fillStyle = fill; ctx.fill();
        });
        ctx.beginPath();
        [[-.1, .1, .62, .62], [.55, -.2, .9, .42]].forEach(function (q) {
          const c = S.P(st.x + q[0] * s, st.y + q[1] * s, zc + q[2] * s);
          if (c) { const r = q[3] * s * c[2]; ctx.moveTo(c[0] + r, c[1]); ctx.arc(c[0], c[1], r, 0, 2 * Math.PI); }
        });
        ctx.fillStyle = flash ? "#ffffff" : C.cloudLight; ctx.fill();
      } else if (code === 2) {
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const ph = still ? rnd(seed + i) : (time * .55 + rnd(seed + i * 5.3)) % 1;
          const z = s * (.5 + i * .38), y = st.y + (rnd(seed + i * 2.9) - .5) * s * 2.4, x0 = st.x + (ph - .5) * s * 5, len = s * (1.3 + rnd(seed + i) * .8);
          let pen = false;
          for (let j = 0; j <= 6; j++) {
            const q = S.P(x0 + len * j / 6, y + Math.sin((j / 6 + ph) * 6.28) * s * .16, z);
            if (!q) continue;
            if (pen) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); pen = true; }
          }
        }
        ctx.strokeStyle = C.wind; ctx.lineWidth = 1.8; ctx.globalAlpha = alpha * .9; ctx.stroke();
      } else {
        const z = s * 1.9, drift = still ? 0 : Math.sin(time * .35 + seed) * s * .25;
        [[-.6, .2, 1.2, C.stratus], [.55, -.15, 1.35, "#e6e6e6"], [0, .4, 1.0, "#cfcfcf"]].forEach(function (q, i) {
          ctx.beginPath(); S.disc(st.x + q[0] * s + drift * (i - 1), st.y + q[1] * s, z + i * s * .16, q[2] * s, 18);
          ctx.fillStyle = q[3]; ctx.globalAlpha = alpha * .8; ctx.fill();
          ctx.strokeStyle = "#b3b3b3"; ctx.lineWidth = .8; ctx.stroke();
        });
      }
      ctx.globalAlpha = 1;
    });
  };

  /* An air taxi seen in perspective: fuselage, wing, four rotors and a tail, flat at height z, heading (hx, hy). */
  Scene.prototype.aircraft = function (x, y, z, hx, hy, opt) {
    const S = this, ctx = S.ctx;
    const hl = Math.hypot(hx, hy) || 1; hx /= hl; hy /= hl;
    S.push(x, y, z, function (p0) {
      const L = S.atLeast(opt.km || 3.6, opt.px || 12, p0) * (opt.scale || 1), rx = hy, ry = -hx;
      function Q(f, r, dz) { return S.P(x + (hx * f + rx * r) * L, y + (hy * f + ry * r) * L, z + (dz || 0)); }
      function poly(pts) {
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) { const q = Q(pts[i][0], pts[i][1]); if (!q) return false; if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }
        ctx.closePath(); return true;
      }
      const a = opt.alpha == null ? 1 : opt.alpha;
      // shadow on the ground
      ctx.globalAlpha = a * .16; ctx.beginPath();
      if (S.disc(x, y, .15, L * .5, 12)) { ctx.fillStyle = C.ink; ctx.fill(); }
      ctx.globalAlpha = a;
      if (opt.halo) {
        ctx.beginPath(); ctx.arc(p0[0], p0[1], L * p0[2] * 1.15, 0, 2 * Math.PI);
        ctx.strokeStyle = opt.halo; ctx.lineWidth = 1.6; ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]);
      }
      const body = opt.fill || "#ffffff", edge = opt.edge || C.ink;
      ctx.lineWidth = 1; ctx.strokeStyle = edge;
      // booms and rotors
      ctx.beginPath();
      [-.42, .42].forEach(function (r) { const q0 = Q(.36, r), q1 = Q(-.26, r); if (q0 && q1) { ctx.moveTo(q0[0], q0[1]); ctx.lineTo(q1[0], q1[1]); } });
      ctx.stroke();
      [[.36, -.42], [.36, .42], [-.26, -.42], [-.26, .42]].forEach(function (c, i) {
        ctx.beginPath();
        const cx = x + (hx * c[0] + rx * c[1]) * L, cy = y + (hy * c[0] + ry * c[1]) * L;
        if (S.disc(cx, cy, z + L * .04, L * .21, 12)) { ctx.fillStyle = "rgba(255,255,255,.55)"; ctx.fill(); ctx.strokeStyle = U.rgba("#0f2a36", .5); ctx.lineWidth = .7; ctx.stroke(); }
        const ang = (opt.time || 0) * 26 + i * 1.3, q0 = S.P(cx + Math.cos(ang) * L * .2, cy + Math.sin(ang) * L * .2, z + L * .04),
              q1 = S.P(cx - Math.cos(ang) * L * .2, cy - Math.sin(ang) * L * .2, z + L * .04);
        if (q0 && q1) { ctx.beginPath(); ctx.moveTo(q0[0], q0[1]); ctx.lineTo(q1[0], q1[1]); ctx.strokeStyle = U.rgba("#0f2a36", .6); ctx.lineWidth = .8; ctx.stroke(); }
      });
      ctx.strokeStyle = edge; ctx.lineWidth = 1;
      if (poly([[.17, -.62], [.17, .62], [.03, .62], [.0, 0], [.03, -.62]])) { ctx.fillStyle = body; ctx.fill(); ctx.stroke(); }
      if (poly([[-.52, -.22], [-.52, .22], [-.62, .2], [-.62, -.2]])) { ctx.fillStyle = body; ctx.fill(); ctx.stroke(); }
      if (poly([[.64, 0], [.5, .1], [.18, .125], [-.25, .08], [-.62, .03], [-.62, -.03], [-.25, -.08], [.18, -.125], [.5, -.1]])) { ctx.fillStyle = body; ctx.fill(); ctx.stroke(); }
      if (poly([[.52, 0], [.42, .06], [.26, .06], [.26, -.06], [.42, -.06]])) { ctx.fillStyle = opt.glass || "#9fcbe0"; ctx.fill(); }
      ctx.globalAlpha = 1;
    });
  };

  /* A column on a pad: height h km, colored by a share. */
  Scene.prototype.column = function (st, h, fill, opt) {
    const S = this, ctx = S.ctx;
    S.push(st.x, st.y, h / 2, function (p0) {
      const r = S.atLeast(3.4, opt.focus ? 9 : 7, p0), ux = S.ca, uy = S.sa;
      ctx.beginPath(); S.disc(st.x, st.y, .05, r * 1.25);
      ctx.fillStyle = "#ffffff"; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = opt.hub ? 1.6 : 1; ctx.stroke();
      if (h <= .01) return;
      const bl = S.P(st.x - ux * r, st.y - uy * r, 0), br = S.P(st.x + ux * r, st.y + uy * r, 0),
            tl = S.P(st.x - ux * r, st.y - uy * r, h), tr = S.P(st.x + ux * r, st.y + uy * r, h);
      if (!bl || !br || !tl || !tr) return;
      ctx.beginPath(); S.disc(st.x, st.y, 0, r);
      ctx.fillStyle = opt.side; ctx.fill();
      ctx.beginPath(); ctx.moveTo(bl[0], bl[1]); ctx.lineTo(br[0], br[1]); ctx.lineTo(tr[0], tr[1]); ctx.lineTo(tl[0], tl[1]); ctx.closePath();
      const g = ctx.createLinearGradient(bl[0], 0, br[0], 0);
      g.addColorStop(0, opt.side); g.addColorStop(.45, fill); g.addColorStop(1, opt.side);
      ctx.fillStyle = g; ctx.fill();
      ctx.beginPath(); ctx.moveTo(bl[0], bl[1]); ctx.lineTo(tl[0], tl[1]); ctx.moveTo(br[0], br[1]); ctx.lineTo(tr[0], tr[1]);
      ctx.strokeStyle = "rgba(15,42,54,.55)"; ctx.lineWidth = .8; ctx.stroke();
      ctx.beginPath(); S.disc(st.x, st.y, h, r);
      ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = opt.focus ? 1.8 : 1; ctx.stroke();
    });
  };

  /* Labels are drawn last, the most important first; a label that would overlap an earlier one is left out. */
  Scene.prototype.label = function (x, y, z, text, opt) {
    const p = this.P(x, y, z);
    if (p) this.labels.push({ x: p[0], y: p[1], text: text, pr: opt.priority || 0, bold: opt.bold, sub: opt.sub, color: opt.color, dy: opt.dy || 0, force: opt.force });
  };

  Scene.prototype.flush = function () {
    const S = this, ctx = S.ctx;
    S.queue.sort(function (a, b) { return b.d - a.d; });
    S.queue.forEach(function (q) { q.draw(q.p); });
    const taken = [];
    S.labels.sort(function (a, b) { return b.pr - a.pr; });
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic"; ctx.lineJoin = "round";
    S.labels.forEach(function (l) {
      ctx.font = (l.bold ? "600 " : "500 ") + "12.5px " + FONT;
      const w = Math.max(ctx.measureText(l.text).width, l.sub ? ctx.measureText(l.sub).width : 0) + 8, h = l.sub ? 28 : 15;
      const box = [l.x - w / 2, l.y - l.dy - h, l.x + w / 2, l.y - l.dy + 2];
      if (!l.force && taken.some(function (t) { return box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]; })) return;
      if (box[2] < 0 || box[0] > S.w || box[1] < S.inset.top - 6 || box[3] > S.h - S.inset.bottom + 2) return;
      taken.push(box);
      const y = l.y - l.dy - (l.sub ? 15 : 2);
      ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 3.2; ctx.strokeText(l.text, l.x, y);
      ctx.fillStyle = l.color || C.ink; ctx.fillText(l.text, l.x, y);
      if (l.sub) {
        ctx.font = "500 11.5px " + FONT;
        ctx.strokeText(l.sub, l.x, y + 13); ctx.fillStyle = C.ink2; ctx.fillText(l.sub, l.x, y + 13);
      }
    });
  };

  Scene.FONT = FONT;
  root.Scene = Scene;
})(window);

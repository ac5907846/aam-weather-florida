/* The map view: one real service day replayed by the minute at the four levels of the paper, and twelve years by
   month and hour. Everything shown is read from data/core.json and data/climate.json. */
(function (root) {
  "use strict";
  const U = root.U, M = root.M, Scene = root.Scene, C = U.C;
  const ROWS = ["TLH", "DAB", "ORL", "MCO", "ISM", "MLB", "VRB", "GIF", "LAL", "TPA", "PIE", "SRQ", "SEF", "DJT", "BCT", "FLL", "OPF", "MIA", "TMB"];
  const DEG = Math.PI / 180;
  const POSE = [
    { tx: -86, ty: 6, span: 150, az: -24 * DEG, el: 31 * DEG },
    { tx: -30, ty: 34, span: 250, az: 16 * DEG, el: 35 * DEG },
    { tx: -50, ty: 28, span: 165, az: -30 * DEG, el: 29 * DEG },
    { tx: -8, ty: 36, span: 400, az: 8 * DEG, el: 44 * DEG },
    { tx: -40, ty: 5, span: 600, az: -8 * DEG, el: 38 * DEG }
  ];
  const LEVELS = ["Site", "Route", "Arrival", "Network", "Twelve years"];
  const TITLE = ["Site availability", "Route availability", "Destination upon arrival", "Network of nine hubs", "Twelve years of record"];
  // the stretch of the day of Figure 3 that each level plays: [first minute, last minute, minutes of the day per second]
  const STRETCH = [[285, 425, 9], [270, 455, 11.5], [304, 364, 3.6], [240, 665, 26]];
  const HOLD = 9;                 // minutes an air taxi is shown holding at an unavailable destination

  function MapView(el, core, florida) {
    const V = this;
    V.el = el; V.core = core;
    V.st = {}; core.stations.forEach(function (s, i) { V.st[s.id] = Object.assign({ i: i }, s, { x: s.x / 10, y: s.y / 10 }); });
    V.days = core.days.map(function (d) { return M.day(core, d); });
    V.day = V.days[0];
    V.level = 0; V.t = STRETCH[0][0]; V.playing = false; V.focus = "TPA"; V.focusRoute = 0;
    V.month = 6; V.hour = 15; V.scenario = "visual"; V.climate = null; V.sweep = 0;
    V.alpha = {}; V.last = {}; V.hover = null; V.lastNow = 0; V.running = false; V.simTime = 0;
    V.named = core.named_routes.map(function (r) { return { a: r.a, b: r.b, tau: r.min, km: r.km, label: r.label }; });
    V.hubPairs = core.hub_pairs.map(function (r) { return { a: r[0], b: r[1], km: r[2], tau: r[3] }; });
    V.build();
    V.scene = new Scene(V.canvas, florida);
    V.scene.pose(POSE[0], 0);
    V.flightCache = {};
    V.bind();
    V.setLevel(0, true);
    V.layout();
  }

  MapView.prototype.build = function () {
    const V = this, q = V.core.quoted;
    V.canvas = U.el("canvas", { class: "scene", "aria-label": "Florida in perspective with the state of each site by the minute" });
    V.steps = U.choice(LEVELS.map(function (l, i) { return { key: i, label: l }; }), 0, function (k) { V.setLevel(+k); }, "Level");
    V.steps.el.classList.add("steps");
    V.title = U.el("h1", { class: "lv-title" });
    V.time = U.el("span", { class: "lv-time" });
    V.dateEl = U.el("span", { class: "lv-date" });
    V.rows = U.el("dl", { class: "lv-rows" });
    V.ref = U.el("p", { class: "lv-ref" });
    V.card = U.el("div", { class: "card card-level" }, [V.steps.el, V.title, U.el("div", { class: "lv-clock" }, [V.time, V.dateEl]), V.rows, V.ref]);

    V.dayPick = U.choice(V.days.map(function (d) { return { key: d.key, label: d.title, title: U.date(d.date) }; }), V.day.key, function (k) { V.setDay(k); }, "Day");
    V.dayPick.el.classList.add("stack");
    V.scnPick = U.choice(V.core.scenarios.map(function (s) { return { key: s.key, label: s.label }; }), "visual", function (k) { V.scenario = k; V.stripDirty = true; }, "Operating scenario");
    V.scnPick.el.classList.add("stack");
    V.monthIn = U.el("input", { type: "range", min: 0, max: 11, value: V.month, "aria-label": "Month", oninput: function () { V.month = +V.monthIn.value; } });
    V.hourIn = U.el("input", { type: "range", min: 0, max: 23, value: V.hour, "aria-label": "Local hour", oninput: function () { V.hour = +V.hourIn.value; } });
    V.boxDay = U.el("div", { class: "side-box" }, [U.el("h2", { text: "Service day, visual flight" }), V.dayPick.el]);
    V.boxYears = U.el("div", { class: "side-box", hidden: "" }, [
      U.el("h2", { text: "Operating scenario" }), V.scnPick.el,
      U.el("label", { class: "slider" }, [U.el("span", { text: "Month" }), V.monthIn]),
      U.el("label", { class: "slider" }, [U.el("span", { text: "Hour" }), V.hourIn])]);
    function key(color, text, cls) { return U.el("li", {}, [U.el("i", { class: "sw " + (cls || ""), style: color ? "background:" + color : null }), text]); }
    V.legendDay = U.el("ul", { class: "legend" }, [key("#ffffff", "Available"), key(C.storm, "Thunderstorm"), key(C.wind, "Wind or gust of 25 kt or more"),
      key(C.low, "Ceiling under 1,000 ft or visibility under 3 mi"), key(null, "Not observed", "hatch"), key(null, "Representative hub", "hubring")]);
    V.legendYears = U.el("div", { class: "ramp", hidden: "" }, [U.el("span", { text: "0%" }), U.el("i", {}), U.el("span", { text: "40% of minutes unavailable" })]);
    V.side = U.el("div", { class: "card card-side" }, [V.boxDay, V.boxYears, V.legendDay, V.legendYears]);

    V.pill = U.el("button", { type: "button", class: "pill", text: "Play", onclick: function (e) { e.stopPropagation(); V.toggle(); } });
    V.stripCanvas = U.el("canvas", { class: "strip-canvas", "aria-label": "State of each station through the service day" });
    V.stripTitle = U.el("span", { class: "strip-title" });
    V.strip = U.el("div", { class: "strip" }, [U.el("div", { class: "strip-head" }, [V.pill, V.stripTitle]), V.stripCanvas]);
    V.tip = U.el("div", { class: "tip", hidden: "" });
    V.stage = U.el("div", { class: "stage" }, [V.canvas, V.tip]);
    [V.stage, V.card, V.side, V.strip].forEach(function (n) { V.el.appendChild(n); });

    V.refText = [
      "January 2015 to November 2026: the 15 study sites are unavailable " + U.pct(q.site_day[0]) + " to " + U.pct(q.site_day[1]) + " of the service day.",
      "January 2015 to November 2026: the four initial routes are unavailable " + U.pct(q.route_day[0]) + " to " + U.pct(q.route_day[1]) +
        " of the service day and " + U.pct(q.route_aft[0]) + " to " + U.pct(q.route_aft[1]) + " of June to September afternoons.",
      "January 2015 to November 2026, June to September afternoons: " + U.pct(q.arrive_aft[0]) + " to " + U.pct(q.arrive_aft[1]) +
        " of dispatches on the initial routes arrive at an unavailable destination.",
      "January 2015 to November 2026: one or more of the nine hubs are unavailable " + U.pct(q.network_any) + " of the service day, two or more " + U.pct(q.network_two) + ".",
      "Share of minutes unavailable in each local month and hour, January 2015 to November 2026."
    ];
  };

  MapView.prototype.layout = function () {
    const V = this, wide = V.el.clientWidth >= 980;
    V.scene.inset = wide ? { left: V.card.offsetWidth + 20, right: V.side.offsetWidth + 20, top: 8, bottom: V.strip.offsetHeight + 8 } : { left: 0, right: 0, top: 0, bottom: 0 };
    V.scene.resize();
    V.stripDirty = true;
  };

  MapView.prototype.bind = function () {
    const V = this, cv = V.canvas;
    let drag = null, moved = false;
    cv.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY, az: V.scene.cam.az, el: V.scene.cam.el }; moved = false; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", function (e) {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        if (!moved) { moved = true; V.pause(); V.scene.to = null; }
        V.scene.cam.az = drag.az - dx * .006;
        V.scene.cam.el = U.clamp(drag.el + dy * .005, 18 * DEG, 80 * DEG);
        V.tip.hidden = true;
      } else V.pointer(e);
    });
    cv.addEventListener("pointerup", function (e) {
      if (!moved && drag) {                                     // a click inside the figure stops the tour
        V.pause();
        const id = V.nearest(e);
        if (id) { V.focus = id; V.stripDirty = true; const r = V.named.findIndex(function (n) { return n.a === id || n.b === id; }); if (r >= 0 && V.level === 1) V.focusRoute = r; }
      }
      drag = null;
    });
    cv.addEventListener("pointercancel", function () { drag = null; });
    cv.addEventListener("pointerleave", function () { V.hover = null; V.tip.hidden = true; });
    cv.addEventListener("wheel", function (e) {
      e.preventDefault(); V.pause(); V.scene.to = null;
      V.scene.cam.span = U.clamp(V.scene.cam.span * Math.exp(e.deltaY * .0012), 60, 1100);
    }, { passive: false });
    const sc = V.stripCanvas;
    let scrub = false;
    function seek(e) {
      const r = sc.getBoundingClientRect(), g = V.gutter, f = U.clamp((e.clientX - r.left - g) / (r.width - g - 8), 0, 1);
      if (V.level === 4) {
        V.hour = Math.min(23, Math.floor(f * 24)); V.month = U.clamp(Math.floor((e.clientY - r.top - 4) / V.rowH), 0, 11);
        V.monthIn.value = V.month; V.hourIn.value = V.hour;
      } else V.t = f * (M.SERVICE - 1);
    }
    sc.addEventListener("pointerdown", function (e) { scrub = true; sc.setPointerCapture(e.pointerId); V.pause(); seek(e); });
    sc.addEventListener("pointermove", function (e) { if (scrub) seek(e); });
    sc.addEventListener("pointerup", function () { scrub = false; });
    root.addEventListener("resize", function () { V.layout(); });
  };

  MapView.prototype.nearest = function (e) {
    const V = this, r = V.canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 18;
    for (const id in V.st) {
      const p = V.scene.P(V.st[id].x, V.st[id].y, 0);
      if (!p) continue;
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < bd) { bd = d; best = id; }
    }
    return best;
  };

  MapView.prototype.pointer = function (e) {
    const V = this, id = V.nearest(e);
    V.hover = id;
    if (!id) { V.tip.hidden = true; V.canvas.style.cursor = "grab"; return; }
    V.canvas.style.cursor = "pointer";
    const s = V.st[id], r = V.stage.getBoundingClientRect();
    const lines = [U.el("strong", { text: s.name })];
    if (V.level === 4) {
      lines.push(U.el("span", { text: U.MONTHS[V.month] + ", " + U.hourLabel(V.hour) + ": " + U.pct(V.share(id, V.month, V.hour)) + " of minutes unavailable" }));
      lines.push(U.el("span", { text: "Service day, all year: " + U.pct(s.year[V.scenario]) }));
    } else {
      const c = V.day.row[id][Math.floor(V.t)];
      lines.push(U.el("span", { text: U.clock(420 + V.t) + ": " + (c === 0 ? "available" : c === 4 ? "not observed" : "unavailable, " + U.CAUSE_NAME[c]) }));
      lines.push(U.el("span", { text: "Service day, 2015 to 2026: unavailable " + U.pct(s.year.visual) }));
    }
    V.tip.replaceChildren.apply(V.tip, lines);
    V.tip.hidden = false;
    V.tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 250) + "px";
    V.tip.style.top = (e.clientY - r.top + 14) + "px";
  };

  MapView.prototype.share = function (id, month, hour) {
    const V = this;
    return V.climate ? V.climate[V.scenario][(V.st[id].i * 12 + month) * 24 + hour] : NaN;
  };

  MapView.prototype.setClimate = function (cl) {
    const V = this; V.climate = {};
    for (const k in cl.share) V.climate[k] = U.shares(cl.share[k]);
    V.stripDirty = true;
  };

  MapView.prototype.setDay = function (key) {
    const V = this;
    V.day = V.days.find(function (d) { return d.key === key; });
    V.dayPick.set(key); V.flightCache = {}; V.stripDirty = true; V.alpha = {};
    if (V.level === 4) V.setLevel(0); else V.t = V.stretch()[0];
  };

  MapView.prototype.stretch = function () {
    const V = this;
    return V.day.key === "storms" ? STRETCH[V.level] : [0, M.SERVICE - 1, 45];
  };

  MapView.prototype.setLevel = function (k, instant) {
    const V = this;
    V.level = k; V.steps.set(k);
    V.title.textContent = TITLE[k]; V.ref.textContent = V.refText[k];
    const years = k === 4;
    V.boxDay.hidden = years; V.legendDay.hidden = years; V.boxYears.hidden = !years; V.legendYears.hidden = !years;
    if (years) { V.sweep = 0; V.month = 6; V.hour = 7; V.monthIn.value = 6; V.hourIn.value = 7; } else V.t = V.stretch()[0];
    if (k === 0 && !V.st[V.focus]) V.focus = "TPA";
    V.scene.pose(POSE[k], instant ? 0 : 1500);
    V.stripDirty = true; V.rowKey = null;
    if (V.scene.w) V.layout();
  };

  MapView.prototype.play = function () { this.playing = true; this.pill.textContent = "Pause"; };
  MapView.prototype.pause = function () { this.playing = false; this.pill.textContent = "Play"; };
  MapView.prototype.toggle = function () { if (this.playing) this.pause(); else this.play(); };

  MapView.prototype.show = function (autoplay) {
    const V = this;
    V.layout();
    if (autoplay && !U.reduced()) V.play();
    if (U.reduced() && V.day.figure3) V.t = V.day.figure3.minute;
    if (!V.running) { V.running = true; V.lastNow = 0; requestAnimationFrame(function f(now) { if (!V.running) return; V.frame(now); requestAnimationFrame(f); }); }
  };
  MapView.prototype.hide = function () { this.running = false; };

  /* The air taxis of a set of routes on this day: one dispatch every gap minutes on each route, alternating directions. */
  MapView.prototype.flights = function () {
    const V = this, hub = V.level === 3, key = hub ? "hub" : "named";
    if (V.flightCache[key]) return V.flightCache[key];
    const out = [], routes = hub ? V.hubPairs : V.named, gap = hub ? 24 : 12;
    routes.forEach(function (r, ri) {
      for (let k = 0, t0 = hub ? (ri * 5) % gap : 0; t0 < M.SERVICE; k++, t0 += gap) {
        const a = k % 2 ? r.b : r.a, b = k % 2 ? r.a : r.b, arr = M.dispatch(V.day, a, b, t0, r.tau);
        if (arr !== null) out.push({ a: a, b: b, t0: t0, tau: r.tau, km: r.km, arr: arr, phase: ri * 1.7 + k });
      }
    });
    return (V.flightCache[key] = out);
  };

  function arcHeight(km) { return U.clamp(4 + .085 * km, 7, 30); }

  MapView.prototype.frame = function (now) {
    const V = this, S = V.scene, dt = V.lastNow ? Math.min(.1, (now - V.lastNow) / 1000) : 0;
    V.lastNow = now; V.simTime += dt;
    // the clock of the tour
    if (V.playing) {
      if (V.level === 4) {
        V.sweep += dt;
        const step = Math.floor(V.sweep / 1.05);
        if (step < 13) { V.month = 6; V.hour = 7 + step; }
        else if (step < 26) { V.hour = 15; V.month = step - 13 < 12 ? step - 13 : 11; }
        else V.setLevel(0);
        V.monthIn.value = V.month; V.hourIn.value = V.hour;
      } else {
        const s = V.stretch();
        V.t += dt * s[2];
        if (V.t >= s[1]) { V.t = s[1]; V.setLevel(V.level + 1); }
      }
      S.cam.az += Math.cos(V.simTime / 6) * .00035;
    }
    const years = V.level === 4, t = Math.floor(U.clamp(V.t, 0, M.SERVICE - 1)), day = V.day, time = V.simTime;
    S.ground(now);

    if (!years) {
      // routes as arcs, by their state in this minute
      const hub = V.level === 3, routes = hub ? V.hubPairs : V.named;
      routes.forEach(function (r, i) {
        const c = M.route(day, r.a, r.b, t), on = !hub && V.level >= 1 && i === V.focusRoute;
        S.arc(V.st[r.a], V.st[r.b], arcHeight(r.km), c === 0 ? { color: C.ink, width: on ? 2 : hub ? 1 : 1.3, alpha: hub ? .38 : on ? .9 : .55 }
          : c === 4 ? { color: C.none, width: 1.2, dash: [2, 4], alpha: .8 } : { color: U.CAUSE[c], width: on ? 2.4 : hub ? 1.5 : 1.8, dash: [6, 4], alpha: .95 });
      });
      // air taxis
      const pulses = {};
      V.flights().forEach(function (fl) {
        if (V.t < fl.t0) return;
        const A = V.st[fl.a], B = V.st[fl.b], f = (V.t - fl.t0) / fl.tau, H = arcHeight(fl.km);
        const tracked = day.figure3 && V.level === 2 && fl.a === "MCO" && fl.b === "TPA" && fl.t0 === day.figure3.minute - day.figure3.tau;
        if (f <= 1) {
          const q = Scene.arcAt(A, B, H, f);
          S.aircraft(q[0], q[1], q[2], B.x - A.x, B.y - A.y, { time: time, halo: tracked ? C.ink : null, scale: tracked ? 1.2 : 1, px: hub ? 13 : 21, km: hub ? 4 : 6 });
          if (tracked) S.label(q[0], q[1], q[2], "Dispatched " + U.clock(420 + fl.t0), { priority: 20, bold: true, dy: 20, force: true });
        } else if (fl.arr && V.t < fl.t0 + fl.tau + HOLD) {
          const u = (V.t - fl.t0 - fl.tau) / HOLD, ang = fl.phase + (V.t - fl.t0 - fl.tau) * .55, R = Math.max(6, 22 / (S.P(B.x, B.y, 0) || [0, 0, 1])[2]);
          S.aircraft(B.x + R * Math.cos(ang), B.y + R * Math.sin(ang), 4.5, -Math.sin(ang), Math.cos(ang),
            { time: time, fill: U.shade(U.CAUSE[fl.arr], .72), edge: U.CAUSE[fl.arr], alpha: 1 - Math.max(0, u - .7) / .3, px: hub ? 13 : 21, km: hub ? 4 : 6, scale: tracked ? 1.2 : 1 });
          pulses[fl.b] = { u: (u * 3) % 1, c: U.CAUSE[fl.arr] };
          if (tracked) S.label(B.x, B.y, 9, "Destination unavailable upon arrival", { priority: 20, bold: true, dy: 34, force: true, color: C.storm });
        }
      });
      // pads and weather
      for (const id in V.st) {
        const s = V.st[id], c = day.row[id][t], bad = M.unavailable(c);
        if (bad) V.last[id] = c;
        V.alpha[id] = U.clamp((V.alpha[id] || 0) + (bad ? 1 : -1) * dt * 3.2, 0, 1);
        const focus = (V.level === 0 && id === V.focus) || id === V.hover;
        S.pad(s, c, { hub: s.hub, focus: focus, ring: pulses[id] ? pulses[id].u : 0, ringColor: pulses[id] ? pulses[id].c : null });
        S.weather(s, V.last[id] || 1, V.alpha[id], time, s.i * 3.7 + 1);
        const pr = id === V.hover ? 30 : focus ? 12 : V.level === 3 ? (s.hub ? 8 : 1) : (V.level >= 1 && V.named.some(function (n) { return n.a === id || n.b === id; })) ? 9 : s.hub ? 5 : 3;
        S.label(s.x, s.y, 0, s.short, { priority: pr, bold: focus || pr >= 8, dy: -16 });
      }
    } else {
      const vals = [];
      for (const id in V.st) {
        const s = V.st[id], target = V.share(id, V.month, V.hour) || 0;
        s.h = s.h == null ? target : s.h + (target - s.h) * Math.min(1, dt * 6);
        vals.push(s.h);
        const focus = id === V.focus || id === V.hover;
        S.column(s, s.h * 210, U.ramp(s.h, .4), { side: U.ramp(s.h * 1.35 + .02, .4), hub: s.hub, focus: focus });
        S.label(s.x, s.y, s.h * 210, U.pct(s.h, 0), { priority: id === V.hover ? 30 : focus ? 12 : 4 + s.h * 10, bold: true, dy: 8 });
        S.label(s.x, s.y, 0, s.short, { priority: focus ? 11 : s.hub ? 3 : 2, dy: -16 });
      }
    }
    S.flush();
    V.readout(t);
    V.drawStrip(t);
  };

  function row(label, value, cls) { return [U.el("dt", { text: label }), U.el("dd", { text: value, class: cls || null })]; }
  function state(c) { return c === 0 ? "available" : c === 4 ? "not observed" : "unavailable, " + U.CAUSE_NAME[c]; }
  function cls(c) { return c === 0 || c === 4 ? null : "c" + c; }

  MapView.prototype.readout = function (t) {
    const V = this, day = V.day, key = V.level + "|" + (V.level === 4 ? V.month + "," + V.hour + V.scenario + (V.climate ? 1 : 0) : day.key + t) + V.focus + V.focusRoute;
    if (key === V.rowKey) return;
    V.rowKey = key;
    let rows = [];
    if (V.level === 4) {
      V.time.textContent = U.MONTHS[V.month] + ", " + U.hourLabel(V.hour);
      V.dateEl.textContent = "local time";
      const ids = Object.keys(V.st), vals = ids.map(function (id) { return V.share(id, V.month, V.hour); });
      const hi = vals.indexOf(Math.max.apply(null, vals)), sorted = vals.slice().sort(function (a, b) { return a - b; });
      rows = [row("Highest station", V.st[ids[hi]].name + ", " + U.pct(vals[hi])), row("Median of the 19 stations", U.pct(sorted[9])),
              row(V.st[V.focus].name, U.pct(V.share(V.focus, V.month, V.hour)))];
    } else {
      V.time.textContent = U.clock(420 + t);
      V.dateEl.textContent = U.date(day.date);
      if (V.level === 0) {
        const c = day.row[V.focus][t], n = M.siteMinutes(day, V.focus, t + 1);
        let down = 0, seen = 0;
        for (const id in V.st) { const k = day.row[id][t]; if (k !== 4) seen++; if (M.unavailable(k)) down++; }
        rows = [row(V.st[V.focus].name, state(c), cls(c)), row("Unavailable since 7:00 AM", n.unavailable + " min"),
                row("Stations unavailable now", down + " of " + seen + " observed")];
      } else if (V.level === 1) {
        const r = V.named[V.focusRoute], c = M.route(day, r.a, r.b, t), n = M.routeCounts(day, r.a, r.b, r.tau, t + 1);
        const down = V.named.filter(function (q) { return M.unavailable(M.route(day, q.a, q.b, t)); }).length;
        rows = [row(r.label, state(c), cls(c)), row("Unavailable since 7:00 AM", n.unavailable + " min"), row("Initial routes unavailable now", down + " of 4")];
      } else if (V.level === 2) {
        const r = V.named[V.focusRoute], n = M.routeCounts(day, r.a, r.b, r.tau, t + 1);
        rows = [row(r.label + ", flight duration", r.tau + " min"),
                row("Minutes with both endpoints available since 7:00 AM", String(n.dispatched)),
                row("Dispatches arriving at an unavailable destination", n.dispatched ? U.pct(n.arriveUnavailable / n.dispatched) : "none dispatched")];
      } else {
        const h = M.hubs(day, V.core.hubs, t);
        let any = 0;
        for (let i = 0; i <= t; i++) if (M.hubs(day, V.core.hubs, i).unavailable) any++;
        rows = [row("Hubs unavailable now", h.unavailable + " of 9", h.unavailable ? "c1x" : null),
                row("Connections with an endpoint unavailable", h.pairsUnavailable + " of 36"),
                row("Minutes with one or more hubs unavailable since 7:00 AM", String(any))];
      }
    }
    V.rows.replaceChildren.apply(V.rows, [].concat.apply([], rows));
  };

  /* The strip under the map: every station through the service day, or the months and hours of one station. */
  MapView.prototype.drawStrip = function (t) {
    const V = this, cv = V.stripCanvas, r = cv.getBoundingClientRect(), dpr = Math.min(root.devicePixelRatio || 1, 2);
    if (r.width < 50) return;
    if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); V.stripDirty = true; }
    const ctx = cv.getContext("2d"), W = r.width, H = r.height, years = V.level === 4;
    const g = V.gutter = W < 560 ? 0 : 104, x0 = g, x1 = W - 8, axis = 15;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (V.stripDirty || !V.stripImg) {
      const off = V.stripImg = document.createElement("canvas"); off.width = cv.width; off.height = cv.height;
      const c = off.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.font = "500 10.5px " + Scene.FONT; c.textBaseline = "middle";
      const tile = document.createElement("canvas"); tile.width = tile.height = 6;
      const tc = tile.getContext("2d"); tc.fillStyle = "#e4e7e9"; tc.fillRect(0, 0, 6, 6); tc.strokeStyle = C.none; tc.lineWidth = 1;
      tc.beginPath(); tc.moveTo(-1, 7); tc.lineTo(7, -1); tc.moveTo(-4, 4); tc.lineTo(4, -4); tc.moveTo(2, 10); tc.lineTo(10, 2); tc.stroke();
      const hatch = c.createPattern(tile, "repeat");
      if (!years) {
        const rh = V.rowH = Math.floor((H - axis - 4) / ROWS.length * 2) / 2, cw = (x1 - x0) / M.SERVICE;
        ROWS.forEach(function (id, k) {
          const y = 4 + k * rh, codes = V.day.row[id];
          c.fillStyle = "#ffffff"; c.fillRect(x0, y, x1 - x0, rh - 1);
          let start = 0;
          for (let i = 1; i <= M.SERVICE; i++) {
            if (i === M.SERVICE || codes[i] !== codes[start]) {
              const code = codes[start];
              if (code) { c.fillStyle = code === 4 ? hatch : U.CAUSE[code]; c.fillRect(x0 + start * cw, y, Math.max(.6, (i - start) * cw), rh - 1); }
              start = i;
            }
          }
          if (g) {
            const s = V.st[id], strong = id === V.focus || s.hub;
            c.font = (strong ? "600 " : "400 ") + "10px " + Scene.FONT;
            c.fillStyle = strong ? C.ink : C.ink2; c.textAlign = "right"; c.fillText(s.short, g - 8, y + rh / 2 - .5);
          }
        });
        c.textAlign = "center"; c.fillStyle = C.ink2; c.font = "400 10.5px " + Scene.FONT;
        for (let h = 7; h <= 19; h += W < 700 ? 2 : 1) c.fillText(U.hourLabel(h), U.clamp(x0 + (h - 7) * 60 * cw, x0 + 14, x1 - 14), H - axis / 2);
      } else if (V.climate) {
        const rh = V.rowH = Math.floor((H - axis - 4) / 12 * 2) / 2, cw = (x1 - x0) / 24;
        for (let m = 0; m < 12; m++) {
          for (let h = 0; h < 24; h++) { c.fillStyle = U.ramp(V.share(V.focus, m, h), .4); c.fillRect(x0 + h * cw, 4 + m * rh, cw - 1, rh - 1); }
          if (g) { c.fillStyle = C.ink2; c.textAlign = "right"; c.fillText(U.MONTHS[m], g - 8, 4 + m * rh + rh / 2 - .5); }
        }
        c.textAlign = "center"; c.fillStyle = C.ink2;
        for (let h = 0; h < 24; h += W < 700 ? 3 : 2) c.fillText(U.hourLabel(h), x0 + (h + .5) * cw, H - axis / 2);
      }
      V.stripDirty = false;
      V.stripTitle.textContent = years ? V.st[V.focus].name + ", " + V.core.scenarios.find(function (s) { return s.key === V.scenario; }).label.toLowerCase()
        : V.day.title + ", " + U.date(V.day.date);
    }
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(V.stripImg, 0, 0, W, H);
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5;
    if (!years) {
      const x = x0 + (V.t + .5) * (x1 - x0) / M.SERVICE;
      ctx.beginPath(); ctx.moveTo(x, 1); ctx.lineTo(x, H - axis); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 4, 0); ctx.lineTo(x + 4, 0); ctx.lineTo(x, 5); ctx.closePath(); ctx.fillStyle = C.ink; ctx.fill();
    } else {
      const cw = (x1 - x0) / 24;
      ctx.strokeRect(x0 + V.hour * cw - .5, 4 + V.month * V.rowH - .5, cw, V.rowH);
    }
  };

  root.MapView = MapView;
})(window);

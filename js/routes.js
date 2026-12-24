/* Routes: any two of the 19 stations. The 171 pairs by distance, and the indicators of the chosen pair. */
(function (root) {
  "use strict";
  const U = root.U, Ch = root.Ch, C = U.C;
  const MEASURES = [
    { key: "D", label: "Spatial dependence", axis: "Spatial dependence D", log: true, fmt: function (v) { return U.num(v, 1); } },
    { key: "alt", label: "Alternate site", axis: "Other site unavailable when one is (%)", fmt: function (v) { return U.pct(v); } },
    { key: "arr", label: "Upon arrival", axis: "Destination unavailable upon arrival (%)", fmt: function (v) { return U.pct(v); } },
    { key: "day", label: "Route", axis: "Route unavailable, service day (%)", fmt: function (v) { return U.pct(v); } }
  ];

  function RoutesView(el, core, routes, florida, need) {
    const V = this;
    V.el = el; V.core = core; V.pairs = routes.pairs; V.need = need; V.florida = florida;
    V.st = {}; core.stations.forEach(function (s) { V.st[s.id] = s; });
    V.scenario = "visual"; V.measure = "D"; V.a = "MCO"; V.b = "TPA"; V.mh = {};
    V.index = {}; V.pairs.forEach(function (p, i) { V.index[p.a + p.b] = i; });
    V.build();
    V.update(true);
  }

  RoutesView.prototype.pair = function () {
    const k = [this.a, this.b].sort();
    return this.pairs[this.index[k[0] + k[1]]];
  };

  RoutesView.prototype.build = function () {
    const V = this, names = V.core.stations.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
    function select(value, on) {
      const s = U.el("select", { onchange: function () { on(s.value); } }, names.map(function (n) { return U.el("option", { value: n.id, text: n.name }); }));
      s.value = value; return s;
    }
    V.selA = select(V.a, function (v) { if (v === V.b) V.b = V.a; V.a = v; V.update(); });
    V.selB = select(V.b, function (v) { if (v === V.a) V.a = V.b; V.b = v; V.update(); });
    V.scn = U.choice(V.core.scenarios.map(function (s) { return { key: s.key, label: s.label }; }), V.scenario, function (k) { V.scenario = k; V.update(); }, "Operating scenario");
    V.mea = U.choice(MEASURES, V.measure, function (k) { V.measure = k; V.update(); }, "Indicator");
    V.title = U.el("h2");
    V.figs = U.el("dl", { class: "figures" });
    V.scatter = U.el("div");
    V.heatBox = U.el("div");
    V.mapBox = U.el("div", { class: "locator" });
    V.heatTitle = U.el("h2");
    V.el.replaceChildren(
      U.el("h1", { text: "Routes between any two sites" }),
      U.el("p", { class: "lede", text: "A route is unavailable in a minute when either endpoint is. Distances are great circle distances; flight duration assumes a cruise speed of 240 km/h and 6 minutes for takeoff and landing." }),
      U.el("div", { class: "controls" }, [
        U.el("label", { class: "field" }, ["Endpoint", V.selA]), U.el("label", { class: "field" }, ["Endpoint", V.selB]),
        U.el("div", { class: "field" }, ["Operating scenario", V.scn.el])]),
      U.el("div", { class: "grid2" }, [
        U.el("div", { class: "panel" }, [U.el("h2", { text: "The 171 pairs of stations by distance" }), U.el("div", { class: "controls tight" }, [V.mea.el]), V.scatter,
          U.el("p", { class: "note", text: "Filled marks: the four initial routes. Ringed marks: the 36 connections of the nine representative hubs." })]),
        U.el("div", { class: "stackcol" }, [
          U.el("div", { class: "panel" }, [V.title, U.el("div", { class: "split" }, [V.figs, V.mapBox])]),
          U.el("div", { class: "panel" }, [V.heatTitle, V.heatBox])])
      ]));
    V.heat = Ch.heat(V.heatBox, { label: "Route unavailability by month and hour", what: "of minutes unavailable", top: .5 });
    V.buildScatter(); V.buildMap();
  };

  RoutesView.prototype.buildMap = function () {
    const V = this, m = Ch.flat(V.florida, [-300, -260, 160, 300], 230);
    V.mapLine = m.svg.appendChild(U.svg("line", { stroke: C.ink, "stroke-width": 2 }));
    V.mapDots = {};
    V.core.stations.forEach(function (s) {
      const c = m.svg.appendChild(U.svg("circle", { cx: m.x(s), cy: m.y(s), r: 4, fill: "#fff", stroke: C.ink, "stroke-width": 1, style: "cursor:pointer" }));
      c.addEventListener("click", function () { if (s.id === V.a || s.id === V.b) return; V.a = V.b; V.b = s.id; V.update(); });
      c.addEventListener("pointermove", function (e) { Ch.tip(e, [s.name]); });
      c.addEventListener("pointerleave", function () { Ch.tip(); });
      V.mapDots[s.id] = c;
    });
    V.map = m; V.mapBox.appendChild(m.svg);
  };

  RoutesView.prototype.buildScatter = function () {
    const V = this, W = 640, H = 470, gl = 52, gb = 44, gt = 14, gr = 16;
    const svg = V.svg = U.svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "The pairs of stations by distance" });
    V.geom = { W: W, H: H, gl: gl, gb: gb, gt: gt, gr: gr };
    V.x = function (km) { return gl + (Math.log10(km) - 1) / (Math.log10(800) - 1) * (W - gl - gr); };
    [10, 20, 50, 100, 200, 400, 800].forEach(function (k) {
      svg.appendChild(U.svg("line", { x1: V.x(k), x2: V.x(k), y1: gt, y2: H - gb, stroke: "#e3ecef" }));
      svg.appendChild(U.svg("text", { x: V.x(k), y: H - gb + 15, "text-anchor": "middle", text: String(k) }));
    });
    svg.appendChild(U.svg("text", { x: (gl + W - gr) / 2, y: H - 8, "text-anchor": "middle", text: "Distance between the two sites (km, logarithmic)" }));
    V.yAxis = svg.appendChild(U.svg("g"));
    V.yLabel = svg.appendChild(U.svg("text", { x: 12, y: gt + 2, "text-anchor": "start", style: "font-weight:600" }));
    V.refLine = svg.appendChild(U.svg("line", { x1: gl, x2: W - gr, stroke: C.ink, "stroke-dasharray": "4 3", "stroke-width": 1 }));
    V.refText = svg.appendChild(U.svg("text", { x: W - gr, "text-anchor": "end", text: "independent endpoints" }));
    V.dots = V.pairs.map(function (p, i) {
      const c = svg.appendChild(U.svg("circle", { r: p.label ? 5 : 3.6, style: "cursor:pointer" }));
      c.addEventListener("click", function () { V.a = p.a; V.b = p.b; V.update(); });
      c.addEventListener("pointermove", function (e) {
        const m = V.m();
        Ch.tip(e, [V.st[p.a].name + " - " + V.st[p.b].name, U.int(p.km) + " km, " + p.min + " min", m.axis.replace(" (%)", "") + ": " + m.fmt(p.s[V.scenario][m.key])]);
      });
      c.addEventListener("pointerleave", function () { Ch.tip(); });
      return { el: c, p: p, y: null };
    });
    V.sel = svg.appendChild(U.svg("circle", { r: 9, fill: "none", stroke: C.ink, "stroke-width": 2, "pointer-events": "none" }));
    V.selText = svg.appendChild(U.svg("text", { style: "font-weight:600;fill:" + C.ink + ";paint-order:stroke;stroke:#fff;stroke-width:4px", "pointer-events": "none" }));
    V.scatter.appendChild(svg);
  };

  RoutesView.prototype.m = function () { const V = this; return MEASURES.find(function (m) { return m.key === V.measure; }); };

  RoutesView.prototype.update = function (instant) {
    const V = this, g = V.geom, m = V.m(), s = V.scenario, p = V.pair();
    V.selA.value = V.a; V.selB.value = V.b; V.scn.set(s); V.mea.set(V.measure);
    // vertical scale of the chosen indicator
    const vals = V.pairs.map(function (q) { return q.s[s][m.key]; }), hi = Math.max.apply(null, vals);
    let y, ticks;
    if (m.log) {
      const top = Math.max(8, Math.ceil(hi));
      y = function (v) { return g.H - g.gb - (Math.log10(v) - Math.log10(.8)) / (Math.log10(top) - Math.log10(.8)) * (g.H - g.gb - g.gt - 14); };
      ticks = [1, 2, 3, 4, 6, 8, 12, 16].filter(function (t) { return t <= top; });
    } else {
      const top = Ch.ticks(0, hi * 1.08, 5).pop() + (hi > Ch.ticks(0, hi * 1.08, 5).pop() ? hi * .1 : 0);
      y = function (v) { return g.H - g.gb - v / top * (g.H - g.gb - g.gt - 14); };
      ticks = Ch.ticks(0, top, 5);
    }
    V.yAxis.replaceChildren.apply(V.yAxis, [].concat.apply([], ticks.map(function (t) {
      return [U.svg("line", { x1: g.gl, x2: g.W - g.gr, y1: y(t), y2: y(t), stroke: "#e3ecef" }),
              U.svg("text", { x: g.gl - 7, y: y(t) + 4, "text-anchor": "end", text: m.log ? String(t) : U.num(t * 100, 0) })];
    })));
    V.yLabel.textContent = m.axis;
    V.refLine.style.display = V.refText.style.display = m.key === "D" ? "" : "none";
    if (m.key === "D") { V.refLine.setAttribute("y1", y(1)); V.refLine.setAttribute("y2", y(1)); V.refText.setAttribute("y", y(1) - 5); }
    // marks move to their new places
    const t0 = performance.now(), dur = instant || U.reduced() ? 0 : 650;
    V.dots.forEach(function (d) {
      d.from = d.y == null ? y(d.p.s[s][m.key]) : d.y; d.to = y(d.p.s[s][m.key]);
      const on = d.p === p;
      d.el.setAttribute("cx", V.x(d.p.km));
      d.el.setAttribute("fill", d.p.label ? C.ink : d.p.hub ? "#ffffff" : "#9fb4bd");
      d.el.setAttribute("stroke", d.p.label || d.p.hub ? C.ink : "none");
      d.el.setAttribute("fill-opacity", d.p.label || d.p.hub || on ? 1 : .75);
    });
    cancelAnimationFrame(V.raf || 0);
    (function step(now) {
      const f = dur ? U.ease((now - t0) / dur) : 1;
      V.dots.forEach(function (d) { d.y = d.from + (d.to - d.from) * f; d.el.setAttribute("cy", d.y); if (d.p === p) { V.sel.setAttribute("cx", V.x(d.p.km)); V.sel.setAttribute("cy", d.y); V.selText.setAttribute("y", d.y - 14); } });
      if (f < 1) V.raf = requestAnimationFrame(step);
    })(t0);
    const left = V.x(p.km) > g.W * .6;
    V.selText.setAttribute("x", V.x(p.km) + (left ? -12 : 12)); V.selText.setAttribute("text-anchor", left ? "end" : "start");
    V.selText.textContent = V.st[p.a].short + " - " + V.st[p.b].short;

    // the chosen pair
    const q = p.s[s], vis = s === "visual", A = V.st[p.a], B = V.st[p.b];
    V.title.textContent = (p.label || A.name + " - " + B.name) + ", " + V.core.scenarios.find(function (k) { return k.key === s; }).label.toLowerCase();
    function fig(label, value, small) { return U.el("div", {}, [U.el("dt", { text: label }), U.el("dd", {}, [value, small ? U.el("small", { text: small }) : null])]); }
    V.figs.replaceChildren(
      fig("Distance", U.int(p.km) + " km", "flight duration " + p.min + " min"),
      fig("Unavailable, service day", U.pct(q.day), "7 AM to 7 PM, all year"),
      fig("Unavailable, summer afternoons", U.pct(q.aft), "June to September, 2 PM to 7 PM"),
      fig("Unavailable, all hours", U.pct(q.all), U.pct(q.indep) + " if the endpoints were independent"),
      fig("Destination unavailable upon arrival", U.pct(q.arr), U.pct(q.arr_aft) + " on summer afternoons"),
      fig("Spatial dependence D", U.num(q.D, 1), vis ? U.num(p.D_star, 1) + " beyond common timing (D*)" : "1 = independent endpoints"),
      fig("Other endpoint unavailable when one is", U.pct(q.alt), vis ? U.pct(p.alt_timing) + " from common timing alone, " + U.pct(p.alt_indep) + " if independent" : null));
    for (const id in V.mapDots) {
      const on = id === p.a || id === p.b;
      V.mapDots[id].setAttribute("r", on ? 6 : 3.6); V.mapDots[id].setAttribute("fill", on ? C.ink : "#fff");
    }
    V.mapLine.setAttribute("x1", V.map.x(A)); V.mapLine.setAttribute("y1", V.map.y(A)); V.mapLine.setAttribute("x2", V.map.x(B)); V.mapLine.setAttribute("y2", V.map.y(B));
    V.heatTitle.textContent = "Route unavailability by local month and hour";
    const idx = V.index[p.a + p.b];
    (V.mh[s] || (V.mh[s] = V.need("route_mh_" + s).then(function (d) { return U.shares(d.share); }))).then(function (all) {
      if (V.scenario === s && V.pair() === p) V.heat.set(all.subarray(idx * 288, idx * 288 + 288), .5);
    });
  };

  RoutesView.prototype.show = function () {};
  root.RoutesView = RoutesView;
})(window);

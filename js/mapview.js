/* The whole app is one map: a flat map of Florida with what stands on it drawn in three dimensions, and buttons that
   choose what it shows. Seven views: one real service day replayed by the minute at the four levels of the paper (site,
   route, arrival, network), then twelve years by local month and hour for the sites, for the route between any two
   sites, and for the nine hubs with their connections weighted by forecast demand. Everything shown is read from data/. */
(function (root) {
  "use strict";
  const U = root.U, M = root.M, Scene = root.Scene, C = U.C;
  const ROWS = ["TLH", "DAB", "ORL", "MCO", "ISM", "MLB", "VRB", "GIF", "LAL", "TPA", "PIE", "SRQ", "SEF", "DJT", "BCT", "FLL", "OPF", "MIA", "TMB"];
  // each view: its button, its title, and where the map is centered and how many kilometers it shows across
  const VIEWS = [
    { label: "Site", title: "Site availability", pose: { tx: -8, ty: 14, span: 250 } },
    { label: "Route", title: "Route availability", pose: { tx: 0, ty: 34, span: 260 } },
    { label: "Arrival", title: "Destination upon arrival", pose: { tx: -40, ty: 36, span: 190 } },
    { label: "Network", title: "Network of nine hubs", pose: { tx: -6, ty: 46, span: 320 } },
    { label: "Sites", title: "Sites by month and hour", pose: { tx: -62, ty: 18, span: 800 } },
    { label: "Routes", title: "Routes by month and hour", pose: { tx: -62, ty: 18, span: 800 } },
    { label: "Hubs", title: "Hubs by month and hour", pose: { tx: -6, ty: 40, span: 350 } }
  ];
  const SITES = 4, ROUTES = 5, HUBS = 6;
  // the stretch of the day of Figure 3 that each level plays: [first minute, last minute, minutes of the day per second]
  const STRETCH = [[285, 425, 9], [270, 455, 11.5], [304, 364, 3.6], [240, 665, 26]];
  const HOLD = 9;                 // minutes an air taxi is shown holding at an unavailable destination
  // what the color of a route can show in the view of the routes
  const PAIR = [
    { key: "mh", label: "Route unavailable", top: .5, lo: "0%", hi: "50%", caption: "Share of minutes with an endpoint unavailable, in the month and hour chosen" },
    { key: "arr_aft", label: "Upon arrival", top: .16, lo: "0%", hi: "16%", caption: "Dispatches that arrive at an unavailable destination, June to September, 2 PM to 7 PM" },
    { key: "D", label: "Spatial dependence", log: 16, lo: "1", hi: "16", caption: "Spatial dependence D of the two endpoints (1: independent endpoints)" },
    { key: "alt", label: "Alternate site", top: .7, lo: "0%", hi: "70%", caption: "Share of the time one endpoint is unavailable in which the other is too" }
  ];
  // what the table of months and hours shows in the view of the hubs
  const HEAT = [
    { key: "any", label: "One or more hubs", top: .8, long: "One or more of the nine hubs unavailable" },
    { key: "two", label: "Two or more hubs", top: .6, long: "Two or more of the nine hubs unavailable" },
    { key: "pairs", label: "Share of connections", top: .4, long: "Share of the 36 connections with an endpoint unavailable" }
  ];

  // the weights of the connections as their buttons name them; the readout gives the full name
  const WEIGHT = { "equal": "Equal weights", "all modes business": "Business trips", "all modes business, over 25 km": "Business trips over 25 km",
                   "all modes all trips": "All trips", "AAM business high": "AAM business trips", "AAM all trips high": "AAM trips, all purposes" };

  const SCENARIO = { visual: "Visual flight", instrument: "Instrument flight", cautious: "Conservative operation", drone: "Small commercial drone" };

  function MapView(el, core, florida, need) {
    const V = this;
    V.el = el; V.core = core; V.need = need;
    V.st = {}; core.stations.forEach(function (s, i) { V.st[s.id] = Object.assign({ i: i }, s, { x: s.x / 10, y: s.y / 10 }); });
    V.days = core.days.map(function (d) { return M.day(core, d); });
    V.day = V.days[0]; V.res = "minute"; V.sample = 55; V.sampled = {};
    V.level = 0; V.t = STRETCH[0][0]; V.playing = false; V.focus = "TPA"; V.focusRoute = 0;
    V.month = 6; V.hour = 15; V.scenario = "visual"; V.sweep = 0; V.tick = 0;
    V.a = "MCO"; V.b = "TPA"; V.pairKey = "mh"; V.heatKey = "any"; V.weight = "all modes business";
    V.climate = null; V.pairs = null; V.net = null; V.resol = null; V.mh = {};
    V.alpha = {}; V.last = {}; V.grow = {}; V.hover = null; V.lastNow = 0; V.running = false; V.simTime = 0;
    V.named = core.named_routes.map(function (r) { return { a: r.a, b: r.b, tau: r.min, km: r.km, label: r.label }; });
    V.hubPairs = core.hub_pairs.map(function (r) { return { a: r[0], b: r[1], km: r[2], tau: r[3] }; });
    V.build();
    V.scene = new Scene(V.canvas, florida);
    V.scene.pose(VIEWS[0].pose, 0);
    V.flightCache = {};
    V.bind();
    V.setLevel(0, true);
    V.layout();
  }

  function head(text) { return U.el("h2", { text: text }); }

  MapView.prototype.build = function () {
    const V = this, q = V.core.quoted;
    V.canvas = U.el("canvas", { class: "scene", "aria-label": "Map of Florida with the sites, the routes and the hubs" });
    V.title = U.el("h1", { class: "lv-title" });
    V.time = U.el("span", { class: "lv-time" });
    V.dateEl = U.el("span", { class: "lv-date" });
    V.rows = U.el("dl", { class: "lv-rows" });
    V.ref = U.el("p", { class: "lv-ref" });
    V.card = U.el("div", { class: "card card-level" }, [V.title, U.el("div", { class: "lv-clock" }, [V.time, V.dateEl]), V.rows, V.ref]);

    // the buttons
    V.viewDay = U.choice(VIEWS.slice(0, 4).map(function (v, i) { return { key: i, label: v.label }; }), 0, function (k) { V.setLevel(+k); }, "One service day by the minute");
    V.viewYears = U.choice(VIEWS.slice(4).map(function (v, i) { return { key: i + 4, label: v.label }; }), -1, function (k) { V.setLevel(+k); }, "Twelve years by month and hour");
    V.viewDay.el.classList.add("views"); V.viewYears.el.classList.add("views");
    V.dayPick = U.choice(V.days.map(function (d) { return { key: d.key, label: d.title, title: U.date(d.date) }; }), V.day.key, function (k) { V.setDay(k); }, "Service day");
    V.dayPick.el.classList.add("stack");
    V.resPick = U.choice([{ key: "minute", label: "By the minute" }, { key: "hourly", label: "Hourly sample" }], V.res, function (k) { V.setRes(k); }, "Weather record");
    V.sampleOut = U.el("output", { text: ":55" });
    V.sampleIn = U.el("input", { type: "range", min: 0, max: 55, step: 5, value: V.sample, "aria-label": "Minute of the hour at which the sample is taken",
      oninput: function () { V.sample = +V.sampleIn.value; V.sampleOut.textContent = ":" + (V.sample < 10 ? "0" : "") + V.sample; V.flightCache = {}; V.rowKey = null; } });
    V.sampleBox = U.el("label", { class: "slider", hidden: "" }, [U.el("span", {}, ["Minute ", V.sampleOut]), V.sampleIn]);
    V.boxDay = U.el("div", { class: "side-box" }, [head("Service day, air taxi, visual flight"), V.dayPick.el, head("Weather record"), V.resPick.el, V.sampleBox]);

    V.scnPick = U.choice(V.core.scenarios.map(function (s) { return { key: s.key, label: SCENARIO[s.key] || s.label, title: s.label }; }), V.scenario,
      function (k) { V.scenario = k; V.rowKey = null; }, "Operating scenario");
    V.scnPick.el.classList.add("grid2");
    V.monthPick = U.choice(U.MONTHS.map(function (m, i) { return { key: i, label: m }; }), V.month, function (k) { V.month = +k; }, "Month");
    V.monthPick.el.classList.add("grid6");
    V.hourOut = U.el("output", { text: U.hourLabel(V.hour) });
    V.hourIn = U.el("input", { type: "range", min: 0, max: 23, value: V.hour, "aria-label": "Local hour", oninput: function () { V.setMH(V.month, +V.hourIn.value); } });
    V.boxYears = U.el("div", { class: "side-box", hidden: "" }, [head("Operating scenario"), V.scnPick.el, head("Month"), V.monthPick.el,
      U.el("label", { class: "slider" }, [U.el("span", {}, ["Hour ", V.hourOut]), V.hourIn])]);

    const names = V.core.stations.slice().sort(function (a, b) { return a.short.localeCompare(b.short); });
    function select(label, on) {
      const s = U.el("select", { "aria-label": label, onchange: function () { on(s.value); } }, names.map(function (n) { return U.el("option", { value: n.id, text: n.short }); }));
      return s;
    }
    V.selA = select("First endpoint", function (v) { V.setPair(v, v === V.b ? V.a : V.b); });
    V.selB = select("Second endpoint", function (v) { V.setPair(v === V.a ? V.b : V.a, v); });
    V.pairPick = U.choice(PAIR, V.pairKey, function (k) { V.setPairKey(k); }, "Color of the routes");
    V.boxRoutes = U.el("div", { class: "side-box", hidden: "" }, [head("Endpoints of the route"), U.el("div", { class: "pairsel" }, [V.selA, V.selB]), head("Color of the routes"), V.pairPick.el]);

    V.heatPick = U.choice(HEAT, V.heatKey, function (k) { V.heatKey = k; V.rowKey = null; }, "Network indicator");
    V.weightBox = U.el("div");
    V.boxHubs = U.el("div", { class: "side-box", hidden: "" }, [head("Network indicator"), V.heatPick.el, head("Weight of the connections"), V.weightBox]);

    function key(color, text, cls) { return U.el("li", {}, [U.el("i", { class: "sw " + (cls || ""), style: color ? "background:" + color : null }), text]); }
    V.legendDay = U.el("ul", { class: "legend" }, [key("#ffffff", "Available"), key(C.storm, "Thunderstorm"), key(C.wind, "Wind or gust of 25 kt or more"),
      key(C.low, "Ceiling under 1,000 ft or visibility under 3 mi"), key(null, "Not observed", "hatch"), key(null, "Representative hub", "hubring")]);
    V.rampCap = U.el("span", { class: "cap" }); V.rampLo = U.el("span"); V.rampHi = U.el("span");
    V.legendYears = U.el("div", { class: "ramp", hidden: "" }, [V.rampCap, V.rampLo, U.el("i", {}), V.rampHi]);
    V.side = U.el("div", { class: "card card-side" }, [head("One service day by the minute"), V.viewDay.el, head("Twelve years by month and hour"), V.viewYears.el,
      V.boxDay, V.boxYears, V.boxRoutes, V.boxHubs, V.legendDay, V.legendYears]);

    V.pill = U.el("button", { type: "button", class: "pill", text: "Play", onclick: function (e) { e.stopPropagation(); V.toggle(); } });
    V.stripCanvas = U.el("canvas", { class: "strip-canvas", "aria-label": "The service day by station, or the months and hours of what is chosen on the map" });
    V.stripTitle = U.el("span", { class: "strip-title" });
    V.strip = U.el("div", { class: "strip" }, [U.el("div", { class: "strip-head" }, [V.pill, V.stripTitle]), V.stripCanvas]);
    V.tip = U.el("div", { class: "tip", hidden: "" });
    V.stage = U.el("div", { class: "stage" }, [V.canvas, V.tip]);
    [V.stage, V.card, V.side, V.strip].forEach(function (n) { V.el.appendChild(n); });
    V.selA.value = V.a; V.selB.value = V.b;

    const period = V.core.period;
    V.refText = [
      period + ": the 15 study sites are unavailable " + U.pct(q.site_day[0]) + " to " + U.pct(q.site_day[1]) + " of the service day.",
      period + ": the four initial routes are unavailable " + U.pct(q.route_day[0]) + " to " + U.pct(q.route_day[1]) +
        " of the service day and " + U.pct(q.route_aft[0]) + " to " + U.pct(q.route_aft[1]) + " of June to September afternoons.",
      period + ", June to September afternoons: " + U.pct(q.arrive_aft[0]) + " to " + U.pct(q.arrive_aft[1]) +
        " of dispatches on the initial routes arrive at an unavailable destination.",
      period + ": one or more of the nine hubs are unavailable " + U.pct(q.network_any) + " of the service day, two or more " + U.pct(q.network_two) + ".",
      "Share of minutes unavailable in each local month and hour, " + period + ".",
      "Air taxi, visual flight, pairs of sites less than 100 km apart: when one site is unavailable, the other is too in " + U.pct(q.alt_under_100) + " of that time (median).",
      "One airport stands for each of the nine counties of the first phase of the state plan. The 36 connections are potential connections, not planned services; trips are those forecast for 2027."
    ];
  };

  /* The data that the map does not need at once arrive later, one file at a time. */
  MapView.prototype.setData = function (name, d) {
    const V = this;
    if (name === "climate") { V.climate = {}; for (const k in d.share) V.climate[k] = U.shares(d.share[k]); }
    if (name === "routes") { V.pairs = d.pairs; V.index = {}; d.pairs.forEach(function (p, i) { V.index[p.a + p.b] = i; }); }
    if (name === "network") {
      V.net = d; V.netMH = {}; V.county = {};
      for (const s in d.month_hour) { V.netMH[s] = {}; for (const k in d.month_hour[s]) V.netMH[s][k] = U.shares(d.month_hour[s][k]); }
      d.hubs.forEach(function (h) { V.county[h.id] = h.county; });
      V.weightPick = U.choice(d.demand.weights.map(function (w) { return { key: w.key, label: WEIGHT[w.key] || w.label, title: w.label }; }), V.weight,
        function (k) { V.weight = k; V.rowKey = null; }, "Weight of the connections");
      V.weightBox.replaceChildren(V.weightPick.el);
    }
    if (name === "resolution") {
      V.resol = d;
      const m = d.median;
      V.refText[SITES] = "Air taxi, visual flight, median station: an hourly sample keeps the share of the service day unavailable (" + U.pct(m.share_year.hourly[0]) + " against " +
        U.pct(m.share_year.minute[0]) + " by the minute) but shows " + U.pct(m.hours_any_year.hourly[0]) + " of service hours affected against " + U.pct(m.hours_any_year.minute[0]) + ".";
      if (V.level === SITES) V.ref.textContent = V.refText[SITES];
    }
    V.rowKey = null;
    if (V.scene && V.scene.w) V.layout();
  };

  MapView.prototype.layout = function () {
    const V = this, wide = V.el.clientWidth >= 980;
    V.scene.inset = wide ? { left: V.card.offsetWidth + 20, right: V.side.offsetWidth + 20, top: 8, bottom: V.strip.offsetHeight + 8 } : { left: 0, right: 0, top: 0, bottom: 0 };
    V.scene.resize();
    V.stripKey = null;
  };

  MapView.prototype.bind = function () {
    const V = this, cv = V.canvas;
    let drag = null, moved = false;
    cv.addEventListener("pointerdown", function (e) { drag = { x: e.clientX, y: e.clientY, tx: V.scene.cam.tx, ty: V.scene.cam.ty }; moved = false; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener("pointermove", function (e) {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        if (!moved) { moved = true; V.pause(); V.scene.to = null; }
        V.scene.cam.tx = U.clamp(drag.tx - dx / V.scene.s, -620, 200);          // dragging moves the map
        V.scene.cam.ty = U.clamp(drag.ty + dy / V.scene.s, -400, 380);
        V.tip.hidden = true;
      } else V.pointer(e);
    });
    cv.addEventListener("pointerup", function (e) {
      if (!moved && drag) {                                     // a click inside the figure stops the tour
        V.pause();
        const id = V.nearest(e);
        if (id) V.pick(id);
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
      if (V.level >= SITES) V.setMH(U.clamp(Math.floor((e.clientY - r.top - 4) / V.rowH), 0, 11), Math.min(23, Math.floor(f * 24)));
      else V.t = f * (M.SERVICE - 1);
    }
    sc.addEventListener("pointerdown", function (e) { scrub = true; sc.setPointerCapture(e.pointerId); V.pause(); seek(e); });
    sc.addEventListener("pointermove", function (e) { if (scrub) seek(e); });
    sc.addEventListener("pointerup", function () { scrub = false; });
    sc.addEventListener("pointercancel", function () { scrub = false; });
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

  /* A site clicked on the map. */
  MapView.prototype.pick = function (id) {
    const V = this;
    if (V.level === ROUTES) { if (id === V.a) V.setPair(V.b, V.a); else V.setPair(V.a, id); return; }
    V.focus = id; V.rowKey = null;
    const r = V.named.findIndex(function (n) { return n.a === id || n.b === id; });
    if (r >= 0 && (V.level === 1 || V.level === 2)) V.focusRoute = r;
  };

  MapView.prototype.pointer = function (e) {
    const V = this, id = V.nearest(e);
    V.hover = id;
    if (!id) { V.tip.hidden = true; V.canvas.style.cursor = "grab"; return; }
    V.canvas.style.cursor = "pointer";
    const s = V.st[id], r = V.stage.getBoundingClientRect();
    const lines = [U.el("strong", { text: s.name })];
    function add(text) { lines.push(U.el("span", { text: text })); }
    if (V.level === SITES) {
      add(U.MONTHS[V.month] + ", " + U.hourLabel(V.hour) + ": " + U.pct(V.share(id, V.month, V.hour)) + " of minutes unavailable");
      add("Service day, all year: " + U.pct(s.year[V.scenario]));
    } else if (V.level === ROUTES) {
      const p = id === V.a ? null : V.pair(V.a, id), ind = V.ind();
      if (p) { add("From " + V.st[V.a].short + ": " + U.int(p.km) + " km, " + p.min + " min"); add(ind.label + ": " + V.pairText(V.pairValue(p, ind), ind)); }
    } else if (V.level === HUBS) {
      if (s.hub && V.net) add(V.county[id] + " County: an endpoint of " + U.pct(V.net.demand.hub_share[V.weight][id], 0) + " of the trips");
      add(U.MONTHS[V.month] + ", " + U.hourLabel(V.hour) + ": " + U.pct(V.share(id, V.month, V.hour)) + " of minutes unavailable");
    } else {
      const c = V.dayNow().row[id][Math.floor(V.t)];
      add(U.clock(420 + V.t) + ": " + state(c));
      add("Service day, 2015 to 2026: unavailable " + U.pct(s.year.visual));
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

  /* The service day in effect: the record by the minute, or what one sample per hour, held for the hour, shows of it. */
  MapView.prototype.dayNow = function () {
    const V = this;
    if (V.res === "minute") return V.day;
    const k = V.day.key + V.sample;
    return V.sampled[k] || (V.sampled[k] = M.sampled(V.day, V.sample));
  };

  /* Pairs of sites: any two of the 19 stations, their indicators, and their months and hours under a scenario. */
  MapView.prototype.pairIndex = function (a, b) { return this.pairs ? this.index[a < b ? a + b : b + a] : undefined; };
  MapView.prototype.pair = function (a, b) { const i = this.pairIndex(a, b); return i == null ? null : this.pairs[i]; };
  MapView.prototype.pairName = function (p) { return p ? p.label || this.st[p.a].short + " - " + this.st[p.b].short : this.st[this.a].short + " - " + this.st[this.b].short; };
  MapView.prototype.mhOf = function () {
    const V = this, s = V.scenario;
    if (V.mh[s] === undefined) {
      V.mh[s] = null;
      V.need("route_mh_" + s).then(function (d) { V.mh[s] = U.shares(d.share); V.rowKey = null; }).catch(function () {});
    }
    return V.mh[s];
  };
  MapView.prototype.pairShare = function (a, b) {
    const mh = this.mhOf(), i = this.pairIndex(a, b);
    return mh && i != null ? mh[i * 288 + this.month * 24 + this.hour] : NaN;
  };
  MapView.prototype.ind = function () { const V = this; return PAIR.find(function (p) { return p.key === V.pairKey; }); };
  MapView.prototype.pairValue = function (p, ind) { return ind.key === "mh" ? this.pairShare(p.a, p.b) : p.s[this.scenario][ind.key]; };
  MapView.prototype.pairText = function (v, ind) { return ind.log ? U.num(v, 1) : U.pct(v); };
  function pairColor(v, ind) { return ind.log ? U.ramp(isNaN(v) ? v : Math.log(Math.max(1, v)) / Math.log(ind.log), 1) : U.ramp(v, ind.top); }

  MapView.prototype.setPair = function (a, b) {
    const V = this;
    V.a = a; V.b = b; V.selA.value = a; V.selB.value = b; V.rowKey = null;
  };
  MapView.prototype.setPairKey = function (k) { const V = this; V.pairKey = k; V.pairPick.set(k); V.rowKey = null; V.legend(); };
  MapView.prototype.setWeight = function (k) { const V = this; V.weight = k; if (V.weightPick) V.weightPick.set(k); V.rowKey = null; };
  MapView.prototype.setMH = function (month, hour) {
    const V = this;
    if (month !== V.month) { V.month = month; V.monthPick.set(month); }
    if (hour !== V.hour) { V.hour = hour; V.hourIn.value = hour; }
    V.hourOut.textContent = U.hourLabel(V.hour);
  };
  MapView.prototype.setRes = function (k) {
    const V = this;
    V.res = k; V.resPick.set(k); V.sampleBox.hidden = k !== "hourly"; V.flightCache = {}; V.alpha = {}; V.rowKey = null;
    if (V.scene.w) V.layout();
  };

  MapView.prototype.setDay = function (key) {
    const V = this;
    V.day = V.days.find(function (d) { return d.key === key; });
    V.dayPick.set(key); V.flightCache = {}; V.alpha = {}; V.rowKey = null;
    if (V.level >= SITES) V.setLevel(0); else V.t = V.stretch()[0];
  };

  MapView.prototype.stretch = function () {
    const V = this;
    return V.day.key === "storms" ? STRETCH[V.level] : [0, M.SERVICE - 1, 45];
  };

  /* What the colors mean in the views of the twelve years. */
  MapView.prototype.legend = function () {
    const V = this, ind = V.ind();
    const k = V.level === ROUTES ? ind : V.level === HUBS
      ? { lo: "0%", hi: "50%", caption: "Color: share of minutes with an endpoint unavailable. Width of a connection, size of a hub: share of the trips." }
      : { lo: "0%", hi: "40%", caption: "Share of minutes unavailable, in the month and hour chosen" };
    V.rampCap.textContent = k.caption; V.rampLo.textContent = k.lo; V.rampHi.textContent = k.hi;
  };

  MapView.prototype.setLevel = function (k, instant) {
    const V = this, years = k >= SITES;
    V.level = k; V.viewDay.set(years ? -1 : k); V.viewYears.set(years ? k : -1);
    V.title.textContent = VIEWS[k].title; V.ref.textContent = V.refText[k];
    V.boxDay.hidden = years; V.legendDay.hidden = years; V.boxYears.hidden = !years; V.legendYears.hidden = !years;
    V.boxRoutes.hidden = k !== ROUTES; V.boxHubs.hidden = k !== HUBS;
    V.sweep = 0; V.tick = 0;
    if (!years) V.t = V.stretch()[0];
    if (k === 0 && !V.st[V.focus]) V.focus = "TPA";
    V.legend();
    V.scene.pose(VIEWS[k].pose, instant ? 0 : 1500);
    V.rowKey = null;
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
    const out = [], routes = hub ? V.hubPairs : V.named, gap = hub ? 24 : 12, day = V.dayNow();
    routes.forEach(function (r, ri) {
      for (let k = 0, t0 = hub ? (ri * 5) % gap : 0; t0 < M.SERVICE; k++, t0 += gap) {
        const a = k % 2 ? r.b : r.a, b = k % 2 ? r.a : r.b, arr = M.dispatch(day, a, b, t0, r.tau);
        if (arr !== null) out.push({ a: a, b: b, t0: t0, tau: r.tau, km: r.km, arr: arr, phase: ri * 1.7 + k });
      }
    });
    return (V.flightCache[key] = out);
  };

  function arcHeight(km) { return U.clamp(4 + .085 * km, 7, 30); }

  /* The tour: the service day at each level, then the hours and months of the sites, the indicators of the routes and
     the weights of the connections. It goes on from wherever the buttons have put the map. */
  MapView.prototype.advance = function (dt) {
    const V = this;
    if (V.level < SITES) {
      const s = V.stretch();
      V.t += dt * s[2];
      if (V.t >= s[1]) { V.t = s[1]; V.setLevel(V.level + 1); }
      return;
    }
    V.sweep += dt;
    if (V.level === SITES) {
      const step = Math.floor(V.sweep / 1.05);
      if (step < 13) V.setMH(6, 7 + step); else if (step < 26) V.setMH(Math.min(11, step - 13), 15);
      else { V.setMH(6, 15); V.setPairKey("mh"); V.setPair(V.named[0].a, V.named[0].b); V.setLevel(ROUTES); }      // on to the routes, on a July afternoon
      return;
    }
    if (V.sweep < 3) return;
    V.sweep = 0; V.tick++;
    if (V.level === ROUTES) {
      if (V.tick < 4) V.setPairKey(PAIR[(PAIR.indexOf(V.ind()) + 1) % PAIR.length].key);
      else if (V.tick < 7) { const r = V.named[V.tick - 3]; V.setPairKey("D"); V.setPair(r.a, r.b); }
      else V.setLevel(HUBS);
    } else {
      const W = V.net ? V.net.demand.weights : [];
      if (V.tick < W.length) V.setWeight(W[(W.findIndex(function (w) { return w.key === V.weight; }) + 1) % W.length].key);
      else V.setLevel(0);
    }
  };

  MapView.prototype.frame = function (now) {
    const V = this, S = V.scene, dt = V.lastNow ? Math.min(.1, (now - V.lastNow) / 1000) : 0;
    V.lastNow = now; V.simTime += dt;
    if (V.playing) V.advance(dt);
    const t = Math.floor(U.clamp(V.t, 0, M.SERVICE - 1)), day = V.dayNow(), time = V.simTime, ease = Math.min(1, dt * 6);
    S.ground(now);

    if (V.level < SITES) {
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
    } else if (V.level === SITES) {
      // a column on every site: the share of minutes unavailable in the month and hour chosen
      for (const id in V.st) {
        const s = V.st[id], target = V.share(id, V.month, V.hour) || 0;
        s.h = s.h == null ? target : s.h + (target - s.h) * ease;
        const focus = id === V.focus || id === V.hover;
        S.column(s, s.h * 210, U.ramp(s.h, .4), { side: U.ramp(s.h * 1.35 + .02, .4), hub: s.hub, focus: focus });
        S.label(s.x, s.y, s.h * 210, U.pct(s.h, 0), { priority: id === V.hover ? 30 : focus ? 12 : 4 + s.h * 10, bold: true, dy: 8 });
        S.label(s.x, s.y, 0, s.short, { priority: focus ? 11 : s.hub ? 3 : 2, dy: -16 });
      }
    } else if (V.level === ROUTES) {
      // the routes from one site to each of the 18 others, colored by the indicator chosen; the chosen route stands out
      const ind = V.ind(), A = V.st[V.a], value = {};
      if (V.pairs) {
        Object.keys(V.st).filter(function (id) { return id !== V.a; }).sort(function (x, y) { return (x === V.b) - (y === V.b); }).forEach(function (id) {
          const p = V.pair(V.a, id), v = value[id] = V.pairValue(p, ind), on = id === V.b;
          S.arc(A, V.st[id], arcHeight(p.km), { color: pairColor(v, ind), width: on ? 5 : 2.8, casing: on ? C.ink : "rgba(43,50,58,.5)", track: on });
        });
      }
      for (const id in V.st) {
        const s = V.st[id], end = id === V.a || id === V.b, sub = id === V.a || !V.pairs ? null : V.pairText(value[id], ind);
        S.pad(s, 0, { hub: s.hub, focus: end || id === V.hover });
        S.label(s.x, s.y, 0, s.short, { sub: sub, priority: id === V.hover ? 30 : end ? 12 : s.hub ? 5 : 4, bold: end, dy: sub ? -30 : -16 });
      }
    } else {
      // the nine hubs and their 36 connections: width by the share of the trips, color by the month and hour chosen
      const share = V.net ? V.net.demand.hub_share[V.weight] : {};
      if (V.net) {
        const D = V.net.demand, tot = D.pairs.reduce(function (a, p) { return a + p.w[V.weight]; }, 0);
        D.pairs.slice().sort(function (x, y) { return x.w[V.weight] - y.w[V.weight]; }).forEach(function (p) {
          const k = p.a + p.b, target = p.w[V.weight] > 0 ? Math.max(1.3, Math.sqrt(p.w[V.weight] / tot) * 24) : 0;
          const w = V.grow[k] = V.grow[k] == null ? target : V.grow[k] + (target - V.grow[k]) * ease;
          if (w > .3) S.arc(V.st[p.a], V.st[p.b], arcHeight(p.km), { color: U.ramp(V.pairShare(p.a, p.b), .5), width: w, casing: "rgba(43,50,58,.55)", track: false, alpha: Math.min(1, w / 1.3) });
        });
      }
      for (const id in V.st) {
        const s = V.st[id], target = s.hub ? .9 + 2.4 * Math.sqrt(share[id] || 0) : .7;
        const k = V.grow[id] = V.grow[id] == null ? target : V.grow[id] + (target - V.grow[id]) * ease;
        S.pad(s, 0, { hub: s.hub, focus: id === V.hover, scale: k, alpha: s.hub ? 1 : .4 });
        if (s.hub || id === V.hover) S.label(s.x, s.y, 0, s.short, { priority: id === V.hover ? 30 : 5 + 10 * (share[id] || 0), bold: true, dy: -16 - 6 * k });
      }
    }
    S.flush();
    V.readout(t);
    V.drawStrip();
  };

  function row(label, value, cls) { return [U.el("dt", { text: label }), U.el("dd", { text: value, class: cls || null })]; }
  function wide(text) { return [U.el("dt", { text: text, class: "wide" })]; }
  function sub(label, value) { return [U.el("dt", { text: label, class: "sub" }), U.el("dd", { text: value })]; }
  function state(c) { return c === 0 ? "available" : c === 4 ? "not observed" : "unavailable, " + U.CAUSE_NAME[c]; }
  function cls(c) { return c === 0 || c === 4 ? null : "c" + c; }
  function lower(s) { return s.charAt(0).toLowerCase() + s.slice(1); }

  MapView.prototype.scnLabel = function () { const V = this; return V.core.scenarios.find(function (s) { return s.key === V.scenario; }).label; };

  MapView.prototype.readout = function (t) {
    const V = this, years = V.level >= SITES, mh = years && V.level !== SITES ? V.mhOf() : null;
    const key = years ? [V.level, V.month, V.hour, V.scenario, V.focus, V.a, V.b, V.pairKey, V.heatKey, V.weight, !!V.climate, !!V.pairs, !!V.net, !!V.resol, !!mh].join("|")
      : [V.level, V.day.key, V.res, V.sample, t, V.focus, V.focusRoute].join("|");
    if (key === V.rowKey) return;
    V.rowKey = key;
    let rows = [];
    const when = U.MONTHS[V.month] + ", " + U.hourLabel(V.hour);
    if (V.level === SITES) {
      V.time.textContent = when; V.dateEl.textContent = lower(V.scnLabel());
      const ids = Object.keys(V.st), vals = ids.map(function (id) { return V.share(id, V.month, V.hour); });
      const hi = vals.indexOf(Math.max.apply(null, vals)), sorted = vals.slice().sort(function (a, b) { return a - b; }), f = V.st[V.focus];
      rows = [row(f.name, U.pct(V.share(V.focus, V.month, V.hour))), row("Highest station: " + V.st[ids[hi]].short, U.pct(vals[hi])),
              row("Median of the 19 stations", U.pct(sorted[9])), row(f.short + ", service day, all year", U.pct(f.year[V.scenario]))];
      if (V.resol && V.scenario === "visual") {
        const r = V.resol.stations[V.focus];
        rows.push(sub("in an hourly sample", U.pct(r.hourly.share_year)),
                  row("Service hours with an unavailable minute", U.pct(r.minute.hours_any_year)), sub("in an hourly sample", U.pct(r.hourly.hours_any_year)));
      }
    } else if (V.level === ROUTES) {
      V.time.textContent = when; V.dateEl.textContent = lower(V.scnLabel());
      const p = V.pair(V.a, V.b);
      if (p) {
        const q = p.s[V.scenario], vis = V.scenario === "visual";
        rows = [wide(V.pairName(p) + ": " + U.int(p.km) + " km, flight duration " + p.min + " min"), row("Unavailable in this month and hour", U.pct(V.pairShare(V.a, V.b))),
                row("Unavailable, service day", U.pct(q.day)), sub("June to September, 2 PM to 7 PM", U.pct(q.aft)),
                row("Destination unavailable upon arrival", U.pct(q.arr)), sub("June to September, 2 PM to 7 PM", U.pct(q.arr_aft)),
                row("Spatial dependence D", U.num(q.D, 1))];
        if (vis) rows.push(sub("beyond common timing (D*)", U.num(p.D_star, 1)));
        rows.push(row("Other endpoint unavailable when one is", U.pct(q.alt)));
        if (vis) rows.push(sub("if the endpoints were independent", U.pct(p.alt_indep)));
      }
    } else if (V.level === HUBS) {
      V.time.textContent = when; V.dateEl.textContent = lower(V.scnLabel());
      if (V.net) {
        const heat = HEAT.find(function (h) { return h.key === V.heatKey; }), sum = V.net.summary[V.scenario]["service day"], D = V.net.demand, sh = D.hub_share[V.weight];
        const w = D.weights.find(function (x) { return x.key === V.weight; }), mean = D.weighted[V.scenario][V.weight];
        const top = Object.keys(sh).sort(function (a, b) { return sh[b] - sh[a]; })[0];
        rows = [row(heat.long + " in this month and hour", U.pct(V.netMH[V.scenario][V.heatKey][V.month * 24 + V.hour])),
                row("One or more hubs unavailable, service day", U.pct(sum.one_or_more_closed)), sub("two or more hubs", U.pct(sum.two_or_more_closed)),
                wide("Weight: " + lower(w.label) + ", " + D.connections[V.weight] + " of the 36 connections"),
                row("Connections with an endpoint unavailable, weighted mean, service day", U.pct(mean[0])),
                sub("June to September, 2 PM to 7 PM", U.pct(mean[1])),
                V.weight === "equal" ? row("Each hub is an endpoint of 8 of the 36 connections", U.pct(sh[top], 0)) : row("Largest share of the trips: " + V.county[top] + " County", U.pct(sh[top], 0))];
      }
    } else {
      const day = V.dayNow(), real = V.day, hourly = V.res === "hourly";
      V.time.textContent = U.clock(420 + t);
      V.dateEl.textContent = U.date(day.date) + (hourly ? ", hourly sample" : "");
      if (V.level === 0) {
        const c = day.row[V.focus][t], n = M.siteMinutes(day, V.focus, t + 1);
        let down = 0, seen = 0;
        for (const id in V.st) { const k = day.row[id][t]; if (k !== 4) seen++; if (M.unavailable(k)) down++; }
        rows = [row(V.st[V.focus].name, state(c), cls(c)), row("Unavailable since 7:00 AM", n.unavailable + " min")];
        if (hourly) rows.push(sub("by the minute", M.siteMinutes(real, V.focus, t + 1).unavailable + " min"));
        rows.push(row("Stations unavailable now", down + " of " + seen + " observed"));
      } else if (V.level === 1) {
        const r = V.named[V.focusRoute], c = M.route(day, r.a, r.b, t), n = M.routeCounts(day, r.a, r.b, r.tau, t + 1);
        const down = V.named.filter(function (q) { return M.unavailable(M.route(day, q.a, q.b, t)); }).length;
        rows = [row(r.label, state(c), cls(c)), row("Unavailable since 7:00 AM", n.unavailable + " min")];
        if (hourly) rows.push(sub("by the minute", M.routeCounts(real, r.a, r.b, r.tau, t + 1).unavailable + " min"));
        rows.push(row("Initial routes unavailable now", down + " of 4"));
      } else if (V.level === 2) {
        const r = V.named[V.focusRoute], n = M.routeCounts(day, r.a, r.b, r.tau, t + 1);
        const share = function (k) { return k.dispatched ? U.pct(k.arriveUnavailable / k.dispatched) : "none dispatched"; };
        rows = [row(r.label + ", flight duration", r.tau + " min"),
                row("Minutes with both endpoints available since 7:00 AM", String(n.dispatched)),
                row("Dispatches arriving at an unavailable destination", share(n))];
        if (hourly) rows.push(sub("by the minute", share(M.routeCounts(real, r.a, r.b, r.tau, t + 1))));
      } else {
        const h = M.hubs(day, V.core.hubs, t);
        const any = function (d) { let k = 0; for (let i = 0; i <= t; i++) if (M.hubs(d, V.core.hubs, i).unavailable) k++; return k + " min"; };
        rows = [row("Hubs unavailable now", h.unavailable + " of 9", h.unavailable ? "c1x" : null),
                row("Connections with an endpoint unavailable", h.pairsUnavailable + " of 36"),
                row("One or more hubs unavailable since 7:00 AM", any(day))];
        if (hourly) rows.push(sub("by the minute", any(real)));
      }
    }
    V.rows.replaceChildren.apply(V.rows, [].concat.apply([], rows));
  };

  /* The months and hours that the strip shows in the views of the twelve years: 288 shares, the share drawn darkest, a title. */
  MapView.prototype.heat = function () {
    const V = this, scn = lower(V.scnLabel());
    if (V.level === SITES) {
      const i = V.st[V.focus].i * 288;
      return { v: V.climate && V.climate[V.scenario].subarray(i, i + 288), top: .4, title: V.st[V.focus].name + ", " + scn + ": share of minutes unavailable" };
    }
    if (V.level === ROUTES) {
      const mh = V.mhOf(), i = V.pairIndex(V.a, V.b);
      return { v: mh && i != null ? mh.subarray(i * 288, i * 288 + 288) : null, top: .5, title: V.pairName(V.pair(V.a, V.b)) + ", " + scn + ": share of minutes with an endpoint unavailable" };
    }
    const h = HEAT.find(function (x) { return x.key === V.heatKey; });
    return { v: V.netMH ? V.netMH[V.scenario][V.heatKey] : null, top: h.top, title: h.long + ", " + scn };
  };

  /* The strip under the map: every station through the service day, or the months and hours of what is chosen on the map. */
  MapView.prototype.drawStrip = function () {
    const V = this, cv = V.stripCanvas, r = cv.getBoundingClientRect(), dpr = Math.min(root.devicePixelRatio || 1, 2);
    if (r.width < 50) return;
    const years = V.level >= SITES, heat = years ? V.heat() : null;
    const key = (years ? [V.level, V.scenario, V.focus, V.a, V.b, V.heatKey, !!heat.v] : [V.day.key, V.res, V.sample, V.focus]).join("|") + "|" + Math.round(r.width) + "x" + Math.round(r.height);
    const W = r.width, H = r.height, g = V.gutter = W < 560 ? 0 : 104, x0 = g, x1 = W - 8, axis = 15;
    const ctx = cv.getContext("2d");
    if (key !== V.stripKey || !V.stripImg) {
      V.stripKey = key;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      const off = V.stripImg = document.createElement("canvas"); off.width = cv.width; off.height = cv.height;
      const c = off.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.font = "500 10.5px " + Scene.FONT; c.textBaseline = "middle";
      if (!years) {
        const tile = document.createElement("canvas"); tile.width = tile.height = 6;
        const tc = tile.getContext("2d"); tc.fillStyle = "#e4e7e9"; tc.fillRect(0, 0, 6, 6); tc.strokeStyle = C.none; tc.lineWidth = 1;
        tc.beginPath(); tc.moveTo(-1, 7); tc.lineTo(7, -1); tc.moveTo(-4, 4); tc.lineTo(4, -4); tc.moveTo(2, 10); tc.lineTo(10, 2); tc.stroke();
        const hatch = c.createPattern(tile, "repeat"), day = V.dayNow();
        const rh = V.rowH = Math.floor((H - axis - 4) / ROWS.length * 2) / 2, cw = (x1 - x0) / M.SERVICE;
        ROWS.forEach(function (id, k) {
          const y = 4 + k * rh, codes = day.row[id];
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
        if (V.res === "hourly") {                               // the hours of the sample
          c.strokeStyle = "rgba(43,50,58,.3)"; c.lineWidth = 1; c.beginPath();
          for (let h = 1; h < 12; h++) { c.moveTo(Math.round(x0 + h * 60 * cw) + .5, 4); c.lineTo(Math.round(x0 + h * 60 * cw) + .5, 4 + ROWS.length * rh); }
          c.stroke();
        }
        c.textAlign = "center"; c.fillStyle = C.ink2; c.font = "400 10.5px " + Scene.FONT;
        for (let h = 7; h <= 19; h += W < 700 ? 2 : 1) c.fillText(U.hourLabel(h), U.clamp(x0 + (h - 7) * 60 * cw, x0 + 14, x1 - 14), H - axis / 2);
        V.stripTitle.textContent = V.day.title + ", " + U.date(V.day.date) + (V.res === "hourly" ? ": one sample per hour, held for the hour" : ": every station by the minute");
      } else {
        const rh = V.rowH = Math.floor((H - axis - 4) / 12 * 2) / 2, cw = (x1 - x0) / 24;
        for (let m = 0; m < 12; m++) {
          for (let h = 0; h < 24; h++) { c.fillStyle = U.ramp(heat.v ? heat.v[m * 24 + h] : NaN, heat.top); c.fillRect(x0 + h * cw, 4 + m * rh, cw - 1, rh - 1); }
          if (g) { c.fillStyle = C.ink2; c.textAlign = "right"; c.fillText(U.MONTHS[m], g - 8, 4 + m * rh + rh / 2 - .5); }
        }
        c.textAlign = "center"; c.fillStyle = C.ink2;
        for (let h = 0; h < 24; h += W < 700 ? 3 : 2) c.fillText(U.hourLabel(h), x0 + (h + .5) * cw, H - axis / 2);
        V.stripTitle.textContent = heat.title + " (darkest: " + Math.round(heat.top * 100) + "%)";
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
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

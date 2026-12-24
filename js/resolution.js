/* Resolution: one station on one day by the minute, as one sample per hour, and as a seasonal average; then the
   same comparison over twelve years at the 19 stations. */
(function (root) {
  "use strict";
  const U = root.U, M = root.M, Ch = root.Ch, C = U.C;
  const MEASURES = [
    { key: "share_year", label: "Share of the service day", long: "Share of the service day unavailable, all year" },
    { key: "hours_any_year", label: "Service hours affected", long: "Service hours with an unavailable minute, all year" },
    { key: "days60_jja", label: "Days with 60 min or more", long: "June to August days with 60 minutes or more unavailable" },
    { key: "days120_jja", label: "Days with 120 min or more", long: "June to August days with 120 minutes or more unavailable" }
  ];
  const ORDER = ["TPA", "MCO", "SRQ", "PIE", "LAL", "ISM", "DAB", "MLB", "SEF"];

  function ResolutionView(el, core, res) {
    const V = this;
    V.el = el; V.core = core; V.res = res;
    V.st = {}; core.stations.forEach(function (s) { V.st[s.id] = s; });
    V.days = core.days.map(function (d) { return M.day(core, d); });
    V.day = V.days[0]; V.station = "TPA"; V.minute = res.sample_minute; V.measure = "hours_any_year";
    V.playing = false; V.clock = 0; V.last = 0; V.running = false;
    V.build(); V.update(); V.updateYears();
  }

  ResolutionView.prototype.build = function () {
    const V = this, names = V.core.stations.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
    V.sel = U.el("select", { onchange: function () { V.station = V.sel.value; V.update(); V.updateYears(); } }, names.map(function (n) { return U.el("option", { value: n.id, text: n.name }); }));
    V.dayPick = U.choice(V.days.map(function (d) { return { key: d.key, label: d.title + ", " + U.date(d.date) }; }), V.day.key, function (k) { V.day = V.days.find(function (d) { return d.key === k; }); V.update(); }, "Day");
    V.minOut = U.el("output");
    V.minIn = U.el("input", { type: "range", min: 0, max: 55, step: 5, value: V.minute, "aria-label": "Minute of the hourly sample", oninput: function () { V.minute = +V.minIn.value; V.update(); V.updateYears(); } });
    V.pill = U.el("button", { type: "button", class: "pill", text: "Play", onclick: function (e) { e.stopPropagation(); V.playing ? V.pause() : V.play(); } });
    V.rowsBox = U.el("div", { class: "scroll wide", onclick: function () { V.pause(); } });
    V.figs = U.el("dl", { class: "figures" });
    V.mea = U.choice(MEASURES, V.measure, function (k) { V.measure = k; V.updateYears(); }, "Measure");
    V.yearsTitle = U.el("h2"); V.yearsBox = U.el("div"); V.yearsFigs = U.el("dl", { class: "figures" });
    V.offTitle = U.el("h2"); V.offBox = U.el("div");
    V.el.replaceChildren(
      U.el("h1", { text: "Temporal resolution and temporal aggregation" }),
      U.el("p", { class: "lede", text: "One station read three ways: every minute, one sample per hour held for the hour, and the average of a season by hour. Visual flight, service day from 7 AM to 7 PM." }),
      U.el("div", { class: "controls" }, [
        U.el("label", { class: "field" }, ["Station", V.sel]), U.el("div", { class: "field" }, ["Day", V.dayPick.el]),
        U.el("label", { class: "field" }, [U.el("span", {}, ["Minute of the hourly sample ", V.minOut]), V.minIn])]),
      U.el("div", { class: "panel" }, [U.el("h2", { text: "One service day at three resolutions" }), V.pill, V.rowsBox, V.figs]),
      U.el("div", { class: "controls" }, [U.el("div", { class: "field" }, ["Measure over January 2015 to November 2026", V.mea.el])]),
      U.el("div", { class: "grid2" }, [
        U.el("div", { class: "panel" }, [V.yearsTitle, V.yearsBox, V.yearsFigs]),
        U.el("div", { class: "panel" }, [V.offTitle, V.offBox,
          U.el("p", { class: "note", text: "Median of the 19 stations with the hourly sample taken at each fifth minute of the hour; the band spans the lowest and the highest station." })])]));
    V.sel.value = V.station;
  };

  ResolutionView.prototype.update = function () {
    const V = this, id = V.station, day = V.day, r = M.resolution(day, id, V.minute), jja = V.res.jja_hour[id].slice(7, 19);
    V.sel.value = id; V.minIn.value = V.minute; V.minOut.textContent = ":" + (V.minute < 10 ? "0" : "") + V.minute; V.dayPick.set(day.key);
    const W = 1120, gl = 190, gr = 10, rh = 30, gap = 26, top = 22, cw = (W - gl - gr) / 720, H = top + 3 * rh + 2 * gap + 26;
    const svg = U.svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "One service day at three resolutions" });
    const ys = [top, top + rh + gap, top + 2 * (rh + gap)];
    ["By the minute", "Hourly sample at minute " + V.minOut.textContent, "June to August average by hour"].forEach(function (t, i) {
      svg.appendChild(U.svg("text", { x: gl - 12, y: ys[i] + rh / 2 + 4, "text-anchor": "end", text: t, style: "font-size:13px;font-weight:600;fill:" + C.ink }));
      svg.appendChild(U.svg("rect", { x: gl, y: ys[i], width: W - gl - gr, height: rh, fill: "#fff", stroke: "#b9cdd5" }));
    });
    svg.appendChild(U.svg("text", { x: gl - 12, y: ys[2] + rh / 2 + 18, "text-anchor": "end", text: "2015 to 2026" }));
    const codes = day.row[id];
    let start = 0;
    for (let i = 1; i <= 720; i++) {
      if (i === 720 || codes[i] !== codes[start]) {
        const c = codes[start];
        if (c) svg.appendChild(U.svg("rect", { x: gl + start * cw, y: ys[0], width: (i - start) * cw, height: rh, fill: c === 4 ? "#dfe3e5" : U.CAUSE[c] }));
        start = i;
      }
    }
    for (let h = 0; h < 12; h++) {
      const x = gl + h * 60 * cw, c = r.samples[h], xs = gl + (h * 60 + V.minute + .5) * cw;
      if (c) svg.appendChild(U.svg("rect", { x: x + .5, y: ys[1], width: 60 * cw - 1, height: rh, fill: c === 4 ? "#dfe3e5" : U.CAUSE[c] }));
      svg.appendChild(U.svg("path", { d: "M" + xs + " " + (ys[0] + rh) + "V" + ys[1], stroke: C.ink, "stroke-width": 1.2 }));
      svg.appendChild(U.svg("circle", { cx: xs, cy: ys[0] + rh + gap / 2, r: 3, fill: C.ink }));
      svg.appendChild(U.svg("rect", { x: x + .5, y: ys[2], width: 60 * cw - 1, height: rh, fill: U.ramp(jja[h], .4) }));
      svg.appendChild(U.svg("text", { x: x + 30 * cw, y: ys[2] + rh / 2 + 4, "text-anchor": "middle", text: U.pct(jja[h]), style: "font-weight:600;fill:" + U.rampInk(jja[h], .4) }));
      if (h) [0, 1, 2].forEach(function (k) { svg.appendChild(U.svg("line", { x1: x, x2: x, y1: ys[k], y2: ys[k] + rh, stroke: k ? "#b9cdd5" : "rgba(15,42,54,.18)" })); });
    }
    for (let h = 0; h <= 12; h++) svg.appendChild(U.svg("text", { x: gl + h * 60 * cw, y: H - 6, "text-anchor": h === 12 ? "end" : h ? "middle" : "start", text: U.hourLabel(7 + h) }));
    V.rowsBox.replaceChildren(svg);
    function fig(label, value, small) { return U.el("div", {}, [U.el("dt", { text: label }), U.el("dd", {}, [value, small ? U.el("small", { text: small }) : null])]); }
    const hi = jja.indexOf(Math.max.apply(null, jja));
    V.figs.replaceChildren(
      fig("Unavailable minutes, by the minute", r.minutes + " of " + r.observed, r.observed ? U.pct(r.minutes / r.observed) + " of the observed service day" : "not observed"),
      fig("Hours with an unavailable minute", r.hoursAny + " of " + r.hoursObserved),
      fig("Hours unavailable in the hourly sample", r.sampleHours + " of " + r.sampleObserved, r.sampleObserved ? U.pct(r.sampleHours / r.sampleObserved) + " of the sampled service day" : "not observed"),
      fig("Highest hour of the seasonal average", U.pct(jja[hi]), U.hourLabel(7 + hi) + " to " + U.hourLabel(8 + hi) + ", June to August"));
  };

  ResolutionView.prototype.updateYears = function () {
    const V = this, m = MEASURES.find(function (q) { return q.key === V.measure; }), S = V.res.stations, med = V.res.median[m.key];
    V.mea.set(m.key);
    V.yearsTitle.textContent = m.long;
    const ids = Object.keys(S).sort(function (a, b) { return S[b].minute[m.key] - S[a].minute[m.key]; });
    const hi = Math.max.apply(null, ids.map(function (id) { return Math.max(S[id].minute[m.key], S[id].hourly[m.key]); }));
    const W = 620, gl = 132, gr = 18, rh = 19, top = 26, H = top + ids.length * rh + 30, tk = Ch.ticks(0, hi * 1.05, 5), max = Math.max(tk[tk.length - 1], hi * 1.02);
    function X(v) { return gl + v / max * (W - gl - gr); }
    const svg = U.svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": m.long });
    tk.forEach(function (t) {
      svg.appendChild(U.svg("line", { x1: X(t), x2: X(t), y1: top - 4, y2: H - 26, stroke: "#e3ecef" }));
      svg.appendChild(U.svg("text", { x: X(t), y: H - 12, "text-anchor": "middle", text: U.num(t * 100, 0) + "%" }));
    });
    svg.appendChild(U.svg("circle", { cx: gl + 6, cy: 10, r: 4.5, fill: C.ink }));
    svg.appendChild(U.svg("text", { x: gl + 16, y: 14, text: "by the minute" }));
    svg.appendChild(U.svg("circle", { cx: gl + 112, cy: 10, r: 4.5, fill: "#fff", stroke: C.ink, "stroke-width": 1.5 }));
    svg.appendChild(U.svg("text", { x: gl + 122, y: 14, text: "hourly sample at minute :55" }));
    ids.forEach(function (id, k) {
      const y = top + k * rh + rh / 2, a = S[id].minute[m.key], b = S[id].hourly[m.key], on = id === V.station;
      const g = svg.appendChild(U.svg("g", { style: "cursor:pointer" }));
      g.appendChild(U.svg("rect", { x: 0, y: y - rh / 2, width: W, height: rh, fill: on ? "#e6f0f3" : "transparent" }));
      g.appendChild(U.svg("text", { x: gl - 10, y: y + 4, "text-anchor": "end", text: V.st[id].short, style: on ? "font-weight:600;fill:" + C.ink : "" }));
      g.appendChild(U.svg("line", { x1: X(a), x2: X(b), y1: y, y2: y, stroke: C.ink, "stroke-width": 1.4 }));
      g.appendChild(U.svg("circle", { cx: X(b), cy: y, r: 4.5, fill: "#fff", stroke: C.ink, "stroke-width": 1.5 }));
      g.appendChild(U.svg("circle", { cx: X(a), cy: y, r: 4.5, fill: C.ink }));
      g.addEventListener("pointermove", function (e) { Ch.tip(e, [V.st[id].name, "By the minute: " + U.pct(a), "Hourly sample: " + U.pct(b)]); });
      g.addEventListener("pointerleave", function () { Ch.tip(); });
      g.addEventListener("click", function () { V.station = id; V.update(); V.updateYears(); });
    });
    V.yearsBox.replaceChildren(svg);
    function fig(label, value, small) { return U.el("div", {}, [U.el("dt", { text: label }), U.el("dd", {}, [value, small ? U.el("small", { text: small }) : null])]); }
    V.yearsFigs.replaceChildren(
      fig("Median station, by the minute", U.pct(med.minute[0]), U.pct(med.minute[1]) + " to " + U.pct(med.minute[2])),
      fig("Median station, hourly sample", U.pct(med.hourly[0]), U.pct(med.hourly[1]) + " to " + U.pct(med.hourly[2])));

    // the minute of the hourly sample
    const off = V.res.offsets[m.key], W2 = 560, H2 = 330, l = 46, b = 40, t = 16, r2 = 14;
    const top2 = Math.max.apply(null, off.map(function (o) { return o[3]; }).concat([med.minute[0]])) * 1.08, tk2 = Ch.ticks(0, top2, 5);
    function X2(o) { return l + o / 55 * (W2 - l - r2); }
    function Y2(v) { return H2 - b - v / top2 * (H2 - b - t); }
    const s2 = U.svg("svg", { viewBox: "0 0 " + W2 + " " + H2, role: "img", "aria-label": "The measure by the minute of the hourly sample" });
    tk2.forEach(function (v) {
      s2.appendChild(U.svg("line", { x1: l, x2: W2 - r2, y1: Y2(v), y2: Y2(v), stroke: "#e3ecef" }));
      s2.appendChild(U.svg("text", { x: l - 7, y: Y2(v) + 4, "text-anchor": "end", text: U.num(v * 100, 0) + "%" }));
    });
    s2.appendChild(U.svg("path", { d: off.map(function (o, i) { return (i ? "L" : "M") + X2(o[0]) + " " + Y2(o[3]); }).join("") +
      off.slice().reverse().map(function (o) { return "L" + X2(o[0]) + " " + Y2(o[2]); }).join("") + "Z", fill: "#e6f0f3" }));
    s2.appendChild(U.svg("line", { x1: l, x2: W2 - r2, y1: Y2(med.minute[0]), y2: Y2(med.minute[0]), stroke: C.ink, "stroke-dasharray": "4 3" }));
    s2.appendChild(U.svg("text", { x: W2 - r2, y: Y2(med.minute[0]) - 6, "text-anchor": "end", text: "median by the minute, " + U.pct(med.minute[0]), style: "paint-order:stroke;stroke:#fff;stroke-width:4px" }));
    s2.appendChild(U.svg("path", { d: off.map(function (o, i) { return (i ? "L" : "M") + X2(o[0]) + " " + Y2(o[1]); }).join(""), fill: "none", stroke: C.ink, "stroke-width": 1.6 }));
    off.forEach(function (o) {
      const on = o[0] === V.minute;
      const c = s2.appendChild(U.svg("circle", { cx: X2(o[0]), cy: Y2(o[1]), r: on ? 6 : 4, fill: on ? C.ink : "#fff", stroke: C.ink, "stroke-width": 1.5, style: "cursor:pointer" }));
      c.addEventListener("pointermove", function (e) { Ch.tip(e, ["Sample at minute :" + (o[0] < 10 ? "0" : "") + o[0], "Median station: " + U.pct(o[1]), "Stations: " + U.pct(o[2]) + " to " + U.pct(o[3])]); });
      c.addEventListener("pointerleave", function () { Ch.tip(); });
      c.addEventListener("click", function () { V.minute = o[0]; V.update(); V.updateYears(); });
      s2.appendChild(U.svg("text", { x: X2(o[0]), y: H2 - b + 16, "text-anchor": "middle", text: ":" + (o[0] < 10 ? "0" : "") + o[0] }));
    });
    s2.appendChild(U.svg("text", { x: (l + W2 - r2) / 2, y: H2 - 6, "text-anchor": "middle", text: "Minute of the hour at which the sample is taken" }));
    V.offTitle.textContent = "Hourly sample: " + m.long.charAt(0).toLowerCase() + m.long.slice(1);
    V.offBox.replaceChildren(s2);
  };

  /* The tour: the minute of the sample moves through the hour, then the next hub. */
  ResolutionView.prototype.play = function () { this.playing = true; this.pill.textContent = "Pause"; };
  ResolutionView.prototype.pause = function () { this.playing = false; this.pill.textContent = "Play"; };
  ResolutionView.prototype.show = function () {
    const V = this;
    if (V.running) return;
    V.running = true; V.last = 0;
    if (!V.started && !U.reduced()) { V.started = true; V.play(); }
    requestAnimationFrame(function f(now) {
      if (!V.running) return;
      const dt = V.last ? Math.min(.1, (now - V.last) / 1000) : 0; V.last = now;
      if (V.playing) {
        V.clock += dt;
        if (V.clock > 1.1) {
          V.clock = 0;
          if (V.minute >= 55) { V.minute = 0; V.station = ORDER[(ORDER.indexOf(V.station) + 1) % ORDER.length]; V.updateYears(); } else V.minute += 5;
          V.update(); V.updateYears();
        }
      }
      requestAnimationFrame(f);
    });
  };
  ResolutionView.prototype.hide = function () { this.running = false; };

  root.ResolutionView = ResolutionView;
})(window);

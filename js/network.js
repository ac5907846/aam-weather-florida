/* Network: the nine representative hubs by month and hour, their 36 connections weighted by forecast demand, and the
   sensitivity of the indicators to the assumptions. */
(function (root) {
  "use strict";
  const U = root.U, Ch = root.Ch, C = U.C;
  const HEAT = [{ key: "any", label: "One or more hubs" }, { key: "two", label: "Two or more hubs" }, { key: "pairs", label: "Share of connections" }];
  const WHAT = { any: "of minutes with one or more hubs unavailable", two: "of minutes with two or more hubs unavailable", pairs: "of connections with an endpoint unavailable" };

  function NetworkView(el, core, net, florida) {
    const V = this;
    V.el = el; V.core = core; V.net = net; V.florida = florida;
    V.st = {}; core.stations.forEach(function (s) { V.st[s.id] = s; });
    V.county = {}; net.hubs.forEach(function (h) { V.county[h.id] = h.county; });
    V.scenario = "visual"; V.heatKey = "any"; V.weight = "all modes business"; V.win = 0; V.setting = 0;
    V.playing = false; V.clock = 0; V.running = false;
    V.mh = {};
    for (const s in net.month_hour) { V.mh[s] = {}; for (const k in net.month_hour[s]) V.mh[s][k] = U.shares(net.month_hour[s][k]); }
    V.build(); V.update();
  }

  NetworkView.prototype.build = function () {
    const V = this, D = V.net.demand;
    V.scn = U.choice(V.core.scenarios.map(function (s) { return { key: s.key, label: s.label }; }), V.scenario, function (k) { V.scenario = k; V.update(); }, "Operating scenario");
    V.heatPick = U.choice(HEAT, V.heatKey, function (k) { V.heatKey = k; V.update(); }, "Indicator");
    V.heatBox = U.el("div"); V.heatFigs = U.el("dl", { class: "figures" });
    V.wSel = U.el("select", { onchange: function () { V.weight = V.wSel.value; V.update(); } }, D.weights.map(function (w) { return U.el("option", { value: w.key, text: w.label }); }));
    V.winPick = U.choice([{ key: 0, label: "Service day" }, { key: 1, label: "June to September, 2 PM to 7 PM" }], 0, function (k) { V.win = +k; V.update(); }, "Window");
    V.pill = U.el("button", { type: "button", class: "pill", text: "Play", onclick: function (e) { e.stopPropagation(); V.playing ? V.pause() : V.play(); } });
    V.mapBox = U.el("div", { onclick: function () { V.pause(); } }); V.demFigs = U.el("dl", { class: "figures" });
    V.table = U.el("div", { class: "scroll" }); V.sub = U.el("div", { class: "scroll" }); V.subTitle = U.el("h2");
    V.el.replaceChildren(
      U.el("h1", { text: "Nine representative hubs and their 36 connections" }),
      U.el("p", { class: "lede", text: "One airport stands for each of the nine counties of the first phase of the state plan. The connections between them are potential connections, not planned services; minutes count when all nine hubs are observed." }),
      U.el("div", { class: "controls" }, [U.el("div", { class: "field" }, ["Operating scenario", V.scn.el])]),
      U.el("div", { class: "grid2" }, [
        U.el("div", { class: "panel" }, [U.el("h2", { text: "Hubs unavailable by local month and hour" }), U.el("div", { class: "controls tight" }, [V.heatPick.el]), V.heatBox, V.heatFigs]),
        U.el("div", { class: "panel" }, [U.el("h2", { text: "Connections weighted by the passenger trips forecast for 2027" }), V.pill,
          U.el("div", { class: "controls tight" }, [U.el("label", { class: "field" }, ["Weight of the connections", V.wSel]), U.el("div", { class: "field" }, ["Window", V.winPick.el])]),
          V.mapBox, V.demFigs,
          U.el("p", { class: "note", text: "Line width: share of the trips. Line color: share of the window in which the connection has an endpoint unavailable. Circle area: share of the trips with an endpoint in the county of the hub. Trips: FDOT business plan for advanced air mobility, forecast for 2027." })])]),
      U.el("div", { class: "panel", style: "margin-top:16px" }, [U.el("h2", { text: "Sensitivity of the indicators to the assumptions, visual flight" }), V.table, V.subTitle, V.sub]));
    V.heat = Ch.heat(V.heatBox, { label: "Hubs unavailable by month and hour", what: "", top: .8 });
    V.wSel.value = V.weight;

    // the demand map
    const m = V.map = Ch.flat(V.florida, [-150, -95, 135, 175], 560), svg = m.svg, D2 = V.net.demand;
    V.links = D2.pairs.map(function (p) {
      const A = V.st[p.a], B = V.st[p.b];
      const l = svg.appendChild(U.svg("line", { x1: m.x(A), y1: m.y(A), x2: m.x(B), y2: m.y(B), "stroke-linecap": "round", style: "transition:stroke-width .6s, stroke .6s, opacity .6s" }));
      l.addEventListener("pointermove", function (e) {
        const w = p.w[V.weight], tot = V.total();
        Ch.tip(e, [V.county[p.a] + " - " + V.county[p.b], U.int(p.km) + " km", V.weight === "equal" ? "Equal weight" : U.int(w) + " trips, " + U.pct(w / tot) + " of the total",
          "Endpoint unavailable: " + U.pct(p.U[V.scenario][V.win])]);
      });
      l.addEventListener("pointerleave", function () { Ch.tip(); });
      return { el: l, p: p };
    });
    V.hubDots = V.net.hubs.map(function (h) {
      const s = V.st[h.id];
      const c = svg.appendChild(U.svg("circle", { cx: m.x(s), cy: m.y(s), fill: "#fff", stroke: C.ink, "stroke-width": 1.5, style: "transition:r .6s" }));
      const dx = { PIE: -1, SRQ: -1, TPA: -1 }[h.id] || 1;
      const t = svg.appendChild(U.svg("text", { "text-anchor": dx < 0 ? "end" : "start", text: h.county, style: "font-size:12.5px;font-weight:600;fill:" + C.ink + ";paint-order:stroke;stroke:#fff;stroke-width:3.5px" }));
      c.addEventListener("pointermove", function (e) { Ch.tip(e, [h.county + " (" + s.name + ")", U.pct(V.net.demand.hub_share[V.weight][h.id]) + " of the trips have an endpoint here"]); });
      c.addEventListener("pointerleave", function () { Ch.tip(); });
      return { el: c, text: t, id: h.id, x: m.x(s), y: m.y(s), dx: dx };
    });
    V.mapBox.appendChild(svg);
  };

  NetworkView.prototype.total = function () { const V = this; return V.net.demand.pairs.reduce(function (a, p) { return a + p.w[V.weight]; }, 0); };

  NetworkView.prototype.update = function () {
    const V = this, s = V.scenario, sum = V.net.summary[s]["service day"], D = V.net.demand;
    V.scn.set(s); V.heatPick.set(V.heatKey); V.wSel.value = V.weight; V.winPick.set(V.win);
    V.heat.set(V.mh[s][V.heatKey], V.heatKey === "any" ? .8 : V.heatKey === "two" ? .6 : .4, WHAT[V.heatKey]);
    function fig(label, value, small) { return U.el("div", {}, [U.el("dt", { text: label }), U.el("dd", {}, [value, small ? U.el("small", { text: small }) : null])]); }
    V.heatFigs.replaceChildren(
      fig("All nine hubs available", U.pct(sum.all_open), "of the service day"),
      fig("One or more hubs unavailable", U.pct(sum.one_or_more_closed)),
      fig("Two or more hubs unavailable", U.pct(sum.two_or_more_closed)),
      fig("Connections with an endpoint unavailable", U.pct(1 - sum.mean_share_routes_open), "mean of the 36 connections"));
    // demand
    const tot = V.total(), share = D.hub_share[V.weight];
    V.links.forEach(function (l) {
      const w = l.p.w[V.weight] / tot, u = l.p.U[s][V.win];
      l.el.setAttribute("stroke", U.ramp(u, V.win ? .5 : .28));
      l.el.style.strokeWidth = (w > 0 ? Math.max(1, Math.sqrt(w) * 34) : 0) + "px";
      l.el.style.opacity = w > 0 ? .92 : 0;
    });
    V.links.slice().sort(function (a, b) { return b.p.w[V.weight] - a.p.w[V.weight]; }).forEach(function (l) { V.map.svg.insertBefore(l.el, V.hubDots[0].el); });
    V.hubDots.forEach(function (h) {
      const r = 4 + Math.sqrt(share[h.id]) * 19;
      h.el.style.r = r + "px"; h.el.setAttribute("r", r);
      h.text.setAttribute("x", h.x + h.dx * (r + 5)); h.text.setAttribute("y", h.y + 4 + ({ TPA: -9, PIE: 11, MCO: -6, ISM: 9 }[h.id] || 0));
    });
    const top = Object.keys(share).sort(function (a, b) { return share[b] - share[a]; })[0];
    V.demFigs.replaceChildren(
      fig("Weighted mean unavailability", U.pct(D.weighted[s][V.weight][V.win]), "connections with an endpoint unavailable"),
      fig("With equal weights", U.pct(D.weighted[s].equal[V.win])),
      fig("Connections with trips", D.connections[V.weight] + " of 36"),
      V.weight === "equal" ? fig("Share of each hub", U.pct(share[top], 0), "each hub is an endpoint of 8 of the 36 connections")
        : fig("Largest share of the trips", U.pct(share[top], 0), V.county[top] + " County, an endpoint of 8 of the 36 connections"));
    V.drawTable();
  };

  /* The change from the baseline: a triangle up or down and the size of the change. */
  function delta(d, digits) {
    return U.el("span", { class: "delta", title: "change from the baseline" }, [d > 0 ? "\u25B2 " : "\u25BC ", U.num(Math.abs(d), digits)]);
  }

  NetworkView.prototype.drawTable = function () {
    const V = this, S = V.net.settings, base = S[0];
    const cols = [["Site unavailability, median site (%)", "site", 100, 1], ["Disruption duration, median (min)", "duration", 1, 0], ["D, pairs under 100 km, median", "D", 1, 1],
                  ["Other site unavailable when one is, pairs under 100 km (%)", "alt", 100, 1], ["Destination unavailable upon arrival, pairs 200 to 400 km (%)", "arrive", 100, 1],
                  ["All nine hubs available (%)", "all_open", 100, 1]];
    const body = S.map(function (r, i) {
      return U.el("tr", { class: i === V.setting ? "on" : null, onclick: function () { V.setting = i; V.drawTable(); } },
        [U.el("td", { text: r.label })].concat(cols.map(function (c) {
          const v = r[c[1]] * c[2], d = v - base[c[1]] * c[2], show = i && Math.abs(d) >= (c[3] ? .05 : .5);
          return U.el("td", {}, [U.num(v, c[3]), show ? delta(d, c[3]) : null]);
        })));
    });
    V.table.replaceChildren(U.el("table", { class: "data" }, [
      U.el("thead", {}, [U.el("tr", {}, [U.el("th", { text: "Specification" })].concat(cols.map(function (c) { return U.el("th", { text: c[0] }); })))]), U.el("tbody", {}, body)]));
    const cur = S[V.setting];
    V.subTitle.textContent = "The four initial routes: " + cur.label.charAt(0).toLowerCase() + cur.label.slice(1);
    V.subTitle.style.marginTop = "16px";
    const rc = [["Flight duration (min)", "min", 1, 0], ["Unavailable, service day (%)", "day", 100, 1], ["Unavailable, June to September, 2 PM to 7 PM (%)", "aft", 100, 1],
                ["June to September days with 60 min or more (%)", "d60", 100, 1], ["with 120 min or more (%)", "d120", 100, 1],
                ["Destination unavailable upon arrival, all hours (%)", "arr", 100, 1], ["June to September, 2 PM to 7 PM (%)", "arr_aft", 100, 1]];
    V.sub.replaceChildren(U.el("table", { class: "data plain" }, [
      U.el("thead", {}, [U.el("tr", {}, [U.el("th", { text: "Route" })].concat(rc.map(function (c) { return U.el("th", { text: c[0] }); })))]),
      U.el("tbody", {}, cur.routes.map(function (r, k) {
        return U.el("tr", {}, [U.el("td", { text: r.route })].concat(rc.map(function (c) {
          const v = r[c[1]] * c[2], d = v - base.routes[k][c[1]] * c[2], show = V.setting && Math.abs(d) >= (c[3] ? .05 : .5);
          return U.el("td", {}, [U.num(v, c[3]), show ? delta(d, c[3]) : null]);
        })));
      }))]));
  };

  /* The tour steps through the weights. */
  NetworkView.prototype.play = function () { this.playing = true; this.pill.textContent = "Pause"; };
  NetworkView.prototype.pause = function () { this.playing = false; this.pill.textContent = "Play"; };
  NetworkView.prototype.show = function () {
    const V = this, W = V.net.demand.weights;
    if (V.running) return;
    V.running = true; V.last = 0;
    if (!V.started && !U.reduced()) { V.started = true; V.play(); }
    requestAnimationFrame(function f(now) {
      if (!V.running) return;
      const dt = V.last ? Math.min(.1, (now - V.last) / 1000) : 0; V.last = now;
      if (V.playing) {
        V.clock += dt;
        if (V.clock > 3.4) { V.clock = 0; V.weight = W[(W.findIndex(function (w) { return w.key === V.weight; }) + 1) % W.length].key; V.update(); }
      }
      requestAnimationFrame(f);
    });
  };
  NetworkView.prototype.hide = function () { this.running = false; };

  root.NetworkView = NetworkView;
})(window);

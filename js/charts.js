/* Small SVG charts shared by the views: a tooltip, a month by hour heat map, a flat map of Florida. */
(function (root) {
  "use strict";
  const U = root.U, C = U.C, Ch = {};
  let tipEl = null;

  Ch.tip = function (e, lines) {
    if (!tipEl) { tipEl = document.body.appendChild(U.el("div", { class: "tip", hidden: "" })); tipEl.style.position = "fixed"; }
    if (!lines) { tipEl.hidden = true; return; }
    tipEl.replaceChildren.apply(tipEl, lines.map(function (l, i) { return U.el(i ? "span" : "strong", { text: l }); }));
    tipEl.hidden = false;
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    tipEl.style.left = Math.max(6, Math.min(e.clientX + 14, innerWidth - w - 8)) + "px";
    tipEl.style.top = (e.clientY + 16 + h > innerHeight ? e.clientY - h - 10 : e.clientY + 16) + "px";
  };

  /* Twelve months by twenty-four local hours. values: 288 shares; opt.top: the share drawn darkest; opt.what: tooltip text. */
  Ch.heat = function (box, opt) {
    const W = 620, gl = 34, gt = 16, cw = (W - gl - 4) / 24, ch = 17, H = gt + 12 * ch + 44;
    const svg = U.svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": opt.label });
    const cells = [];
    for (let m = 0; m < 12; m++) {
      svg.appendChild(U.svg("text", { x: gl - 6, y: gt + m * ch + ch / 2 + 4, "text-anchor": "end", text: U.MONTHS[m] }));
      for (let h = 0; h < 24; h++) {
        const r = svg.appendChild(U.svg("rect", { x: gl + h * cw, y: gt + m * ch, width: cw - 1, height: ch - 1, fill: "#e9ecee" }));
        r.addEventListener("pointermove", function (e) { Ch.tip(e, [U.MONTHS[m] + ", " + U.hourLabel(h) + " to " + U.hourLabel(h + 1), U.pct(state.v[m * 24 + h]) + " " + state.what]); });
        r.addEventListener("pointerleave", function () { Ch.tip(); });
        cells.push(r);
      }
    }
    for (let h = 0; h < 24; h += 2) svg.appendChild(U.svg("text", { x: gl + h * cw + cw / 2, y: gt + 12 * ch + 13, "text-anchor": "middle", text: U.hourLabel(h) }));
    // the service day, 7 AM to 7 PM
    svg.appendChild(U.svg("path", { d: "M" + (gl + 7 * cw) + " " + (gt - 4) + "v-4H" + (gl + 19 * cw - 1) + "v4", fill: "none", stroke: C.ink, "stroke-width": 1 }));
    svg.appendChild(U.svg("text", { x: gl + 13 * cw, y: gt - 11, "text-anchor": "middle", text: "service day", style: "paint-order:stroke;stroke:#fff;stroke-width:4px" }));
    // key
    const kx = gl, ky = gt + 12 * ch + 26, kw = 150, id = "g" + Math.random().toString(36).slice(2);
    const grad = U.svg("linearGradient", { id: id }, [0, .04, .08, .16, .26, .4, .52, .66, .82, 1].map(function (t) {
      const c = U.rampRGB(t); return U.svg("stop", { offset: t, "stop-color": "rgb(" + c.join(",") + ")" });
    }));
    svg.appendChild(U.svg("defs", {}, [grad]));
    svg.appendChild(U.svg("rect", { x: kx, y: ky, width: kw, height: 9, fill: "url(#" + id + ")", stroke: "#b9cdd5" }));
    svg.appendChild(U.svg("text", { x: kx, y: ky + 21, text: "0%" }));
    const topText = svg.appendChild(U.svg("text", { x: kx + kw, y: ky + 21, "text-anchor": "end" }));
    const state = { v: new Float32Array(288), top: opt.top || .5, what: opt.what };
    box.appendChild(svg);
    return {
      set: function (v, top, what) {
        state.v = v; if (top) state.top = top; if (what) state.what = what;
        topText.textContent = Math.round(state.top * 100) + "% " + state.what;
        topText.setAttribute("x", kx + kw + 8); topText.setAttribute("text-anchor", "start");
        for (let i = 0; i < 288; i++) cells[i].setAttribute("fill", U.ramp(v[i], state.top));
      }
    };
  };

  /* Florida flat, from the outline. Returns {svg, xy(station)}; frame = [x0, y0, x1, y1] in km. */
  Ch.flat = function (florida, frame, W) {
    const k = florida.unit_km, sc = W / (frame[2] - frame[0]), H = Math.round((frame[3] - frame[1]) * sc);
    function X(x) { return ((x * k - frame[0]) * sc).toFixed(1); }
    function Y(y) { return ((frame[3] - y * k) * sc).toFixed(1); }
    function path(rings) {
      return rings.map(function (r) {
        let d = "";
        for (let i = 0; i < r.length; i += 2) d += (i ? "L" : "M") + X(r[i]) + " " + Y(r[i + 1]);
        return d + "Z";
      }).join("");
    }
    const svg = U.svg("svg", { viewBox: "0 0 " + W + " " + H, role: "img", style: "overflow:hidden;border-radius:4px" });
    svg.appendChild(U.svg("rect", { width: W, height: H, fill: C.sea }));
    svg.appendChild(U.svg("path", { d: path(florida.outline), fill: C.land, stroke: "#8fb383", "stroke-width": .8 }));
    const p1 = [].concat.apply([], florida.counties.filter(function (c) { return c.phase1a; }).map(function (c) { return c.rings; }));
    svg.appendChild(U.svg("path", { d: path(p1), fill: C.land1a, stroke: C.landEdge, "stroke-width": .6 }));
    return { svg: svg, H: H, x: function (s) { return +X(s.x); }, y: function (s) { return +Y(s.y); } };
  };

  /* Linear ticks. */
  Ch.ticks = function (lo, hi, n) {
    const span = hi - lo, step0 = Math.pow(10, Math.floor(Math.log10(span / n))), err = span / n / step0;
    const step = step0 * (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1), out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  };

  root.Ch = Ch;
})(window);

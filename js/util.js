/* Shared helpers: data loading, packed arrays, number formats, colors, small DOM and SVG builders. */
(function (root) {
  "use strict";
  const U = {};
  const V = "1";

  U.json = function (name) {
    return fetch("data/" + name + ".json?v=" + V).then(function (r) {
      if (!r.ok) throw new Error("data/" + name + ".json: " + r.status);
      return r.json();
    });
  };

  U.bytes = function (b64) {
    if (typeof atob === "function") {
      const s = atob(b64), out = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, "base64"));
  };

  /* share x 10,000 as uint16, little endian; 65535 = no record -> NaN */
  U.shares = function (b64) {
    const b = U.bytes(b64), out = new Float32Array(b.length / 2);
    for (let i = 0; i < out.length; i++) {
      const v = b[2 * i] | (b[2 * i + 1] << 8);
      out[i] = v === 65535 ? NaN : v / 10000;
    }
    return out;
  };

  /* House style: 5% not 5 percent; .6 not 0.6; the plain hyphen as the only dash. */
  U.num = function (x, digits) {
    if (x == null || isNaN(x)) return "no record";
    let s = x.toFixed(digits == null ? 1 : digits);
    if (s.startsWith("0.")) s = s.slice(1);
    else if (s.startsWith("-0.")) s = "-" + s.slice(2);
    return s === "-.0" || s === ".0" ? "0" : s;
  };
  U.pct = function (x, digits) {
    return x == null || isNaN(x) ? "no record" : U.num(100 * x, digits) + "%";
  };
  U.int = function (x) { return Math.round(x).toLocaleString("en-US"); };

  U.clock = function (minuteOfDay) {
    const m = Math.floor(minuteOfDay), h = Math.floor(m / 60) % 24, mm = m % 60;
    return ((h + 11) % 12 + 1) + ":" + (mm < 10 ? "0" : "") + mm + (h < 12 ? " AM" : " PM");
  };
  U.hourLabel = function (h) { return ((h + 11) % 12 + 1) + (h % 24 < 12 ? " AM" : " PM"); };
  U.MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  U.date = function (iso) {
    const p = iso.split("-");
    return (+p[2]) + " " + U.MONTHS[+p[1] - 1] + " " + p[0];
  };

  /* Colors of the paper figures. */
  U.C = {
    storm: "#a50f15", wind: "#2c7fb8", low: "#d4a020", none: "#8a8a8a", ink: "#0f2a36", ink2: "#4d626c",
    sea: "#d4ebf2", seaLine: "#bcdce7", land: "#dcebd6", land1a: "#c6dfbb", landEdge: "#b4cfaa", landSide: "#a3c097",
    landBottom: "#8cae81", cloud: "#a3a3a3", cloudBelly: "#7f7f7f", cloudLight: "#c9c9c9", stratus: "#d9d9d9", rain: "#8fb8cc"
  };
  U.CAUSE = [null, U.C.storm, U.C.wind, U.C.low, U.C.none];
  U.CAUSE_NAME = ["available", "thunderstorm", "wind or gust", "ceiling or visibility", "not observed"];

  /* Share unavailable: white, then the OrRd steps to dark red (the ramp of Figures 4 and 7). */
  const RAMP = [[0, "#ffffff"], [.04, "#fff7ec"], [.08, "#fee8c8"], [.16, "#fdd49e"], [.26, "#fdbb84"], [.40, "#fc8d59"],
                [.52, "#ef6548"], [.66, "#d7301f"], [.82, "#b30000"], [1, "#7f0000"]];
  function rgb(hex) { return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]; }
  const RAMP_RGB = RAMP.map(function (s) { return [s[0], rgb(s[1])]; });
  U.rampRGB = function (t) {
    t = Math.max(0, Math.min(1, t));
    for (let i = 1; i < RAMP_RGB.length; i++) {
      if (t <= RAMP_RGB[i][0]) {
        const a = RAMP_RGB[i - 1], b = RAMP_RGB[i], f = (t - a[0]) / (b[0] - a[0]);
        return [0, 1, 2].map(function (k) { return Math.round(a[1][k] + f * (b[1][k] - a[1][k])); });
      }
    }
    return RAMP_RGB[RAMP_RGB.length - 1][1];
  };
  /* share -> color; top = the share drawn in the darkest color */
  U.ramp = function (share, top) {
    if (share == null || isNaN(share)) return "#e9ecee";
    const c = U.rampRGB(share / (top || .5));
    return "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")";
  };
  U.rampInk = function (share, top) {
    if (share == null || isNaN(share)) return U.C.ink2;
    const c = U.rampRGB(share / (top || .5));
    return (.299 * c[0] + .587 * c[1] + .114 * c[2]) < 140 ? "#ffffff" : U.C.ink;
  };
  U.shade = function (hex, f) {
    const c = rgb(hex).map(function (v) { return Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f); });
    return "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")";
  };
  U.rgba = function (hex, a) { const c = rgb(hex); return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + a + ")"; };

  U.ease = function (t) { t = Math.max(0, Math.min(1, t)); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
  U.lerp = function (a, b, t) { return a + (b - a) * t; };
  U.clamp = function (x, a, b) { return Math.max(a, Math.min(b, x)); };
  U.reduced = function () { return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches; };

  U.el = function (tag, attrs, children) {
    const e = document.createElement(tag);
    for (const k in attrs || {}) {
      if (k === "class") e.className = attrs[k];
      else if (k === "text") e.textContent = attrs[k];
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    }
    [].concat(children || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  };
  U.svg = function (tag, attrs, children) {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const k in attrs || {}) {
      if (k === "text") e.textContent = attrs[k];
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    }
    [].concat(children || []).forEach(function (c) { if (c != null) e.appendChild(c); });
    return e;
  };

  /* A row of buttons of which one is on. options: [{key, label}]; returns {el, set(key)} */
  U.choice = function (options, value, onPick, label) {
    const box = U.el("div", { class: "choice", role: "group", "aria-label": label || null });
    const buttons = {};
    options.forEach(function (o) {
      buttons[o.key] = box.appendChild(U.el("button", { type: "button", text: o.label, title: o.title || null, onclick: function () { set(o.key); onPick(o.key); } }));
    });
    function set(key) { for (const k in buttons) buttons[k].setAttribute("aria-pressed", String(k === String(key))); }
    set(value);
    return { el: box, set: set };
  };

  /* Count a number from its last shown value to a new one. */
  U.count = function (node, to, format, ms) {
    const from = node._v == null ? to : node._v;
    node._v = to;
    if (U.reduced() || from === to || isNaN(from) || isNaN(to)) { node.textContent = format(to); return; }
    const t0 = performance.now(), dur = ms || 500;
    cancelAnimationFrame(node._raf || 0);
    (function step(now) {
      const f = U.ease((now - t0) / dur);
      node.textContent = format(from + (to - from) * f);
      if (f < 1) node._raf = requestAnimationFrame(step);
    })(t0);
  };

  root.U = U;
  if (typeof module !== "undefined") module.exports = U;
})(typeof window !== "undefined" ? window : globalThis);

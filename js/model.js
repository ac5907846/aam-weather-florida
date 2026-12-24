/* The definitions of the paper applied to one service day by the minute (visual flight).
   Codes: 0 available, 1 thunderstorm, 2 wind, 3 ceiling or visibility, 4 not observed. */
(function (root) {
  "use strict";
  const U = root.U || require("./util.js");
  const M = {};
  M.SERVICE = 720;

  M.day = function (core, d) {
    const n = core.stations.length, len = M.SERVICE + core.tail_minutes, bytes = U.bytes(d.codes);
    const row = {};
    core.stations.forEach(function (s, i) { row[s.id] = bytes.subarray(i * len, (i + 1) * len); });
    return { key: d.key, date: d.date, title: d.title, figure3: d.figure3 || null, row: row, len: len, n: n };
  };

  M.unavailable = function (code) { return code >= 1 && code <= 3; };

  /* A route in a minute: unavailable when either endpoint is (the first cause in the order thunderstorm, wind, ceiling
     or visibility); not observed when either endpoint is not observed. */
  M.route = function (day, a, b, t) {
    const ca = day.row[a][t], cb = day.row[b][t];
    if (ca === 4 || cb === 4) return 4;
    if (!ca && !cb) return 0;
    return Math.min(ca || 9, cb || 9);
  };

  /* A flight from a to b leaving in minute t with flight duration tau: dispatched when both endpoints are available and
     observed at t and observed at t + tau. Returns null (not dispatched) or the code of the destination upon arrival. */
  M.dispatch = function (day, a, b, t, tau) {
    if (t + tau >= day.len) return null;
    if (day.row[a][t] !== 0 || day.row[b][t] !== 0) return null;
    if (day.row[a][t + tau] === 4 || day.row[b][t + tau] === 4) return null;
    return day.row[b][t + tau];
  };

  /* Counts from the start of the service day to minute t (exclusive), both directions of a route. */
  M.routeCounts = function (day, a, b, tau, t) {
    let observed = 0, unavailable = 0, dispatched = 0, arriveUnavailable = 0;
    for (let i = 0; i < t; i++) {
      const r = M.route(day, a, b, i);
      if (r !== 4) { observed++; if (r) unavailable++; }
      const ab = M.dispatch(day, a, b, i, tau), ba = M.dispatch(day, b, a, i, tau);
      if (ab !== null) { dispatched++; if (ab) arriveUnavailable += .5; }
      if (ba !== null && ba) arriveUnavailable += .5;
    }
    return { observed: observed, unavailable: unavailable, dispatched: dispatched, arriveUnavailable: arriveUnavailable };
  };

  /* The hubs in a minute: how many are unavailable, how many observed, and the 36 connections with an endpoint unavailable. */
  M.hubs = function (day, hubs, t) {
    let down = 0, seen = 0;
    hubs.forEach(function (h) { const c = day.row[h][t]; if (c !== 4) seen++; if (M.unavailable(c)) down++; });
    const up = hubs.length - down;
    return { unavailable: down, observed: seen, pairsUnavailable: hubs.length * (hubs.length - 1) / 2 - up * (up - 1) / 2 };
  };

  M.siteMinutes = function (day, id, t) {
    let n = 0, seen = 0;
    for (let i = 0; i < t; i++) { const c = day.row[id][i]; if (c !== 4) seen++; if (M.unavailable(c)) n++; }
    return { unavailable: n, observed: seen };
  };

  /* Disruptions of a site within the service day: runs of unavailable minutes. */
  M.disruptions = function (day, id) {
    const out = []; let start = -1;
    for (let i = 0; i <= M.SERVICE; i++) {
      const on = i < M.SERVICE && M.unavailable(day.row[id][i]);
      if (on && start < 0) start = i;
      if (!on && start >= 0) { out.push([start, i - start]); start = -1; }
    }
    return out;
  };

  /* Hourly resolution: the state at one minute of each hour, held for the hour. Returns 12 codes. */
  M.hourly = function (day, id, minuteOfHour) {
    const out = [];
    for (let h = 0; h < 12; h++) out.push(day.row[id][h * 60 + minuteOfHour]);
    return out;
  };

  /* The same day as an hourly record would show it: the state at one minute of each hour, held for the whole hour. */
  M.sampled = function (day, minuteOfHour) {
    const row = {};
    for (const id in day.row) {
      const src = day.row[id], out = new Uint8Array(day.len);
      for (let t = 0; t < day.len; t++) out[t] = src[Math.min(day.len - 1, Math.floor(t / 60) * 60 + minuteOfHour)];
      row[id] = out;
    }
    return { key: day.key, date: day.date, title: day.title, figure3: day.figure3, row: row, len: day.len, n: day.n, sample: minuteOfHour };
  };

  /* Measures of one station on one day at both resolutions. */
  M.resolution = function (day, id, minuteOfHour) {
    let obs = 0, un = 0, hoursAny = 0, hoursObs = 0;
    for (let h = 0; h < 12; h++) {
      let any = false, seen = 0;
      for (let m = 0; m < 60; m++) {
        const c = day.row[id][h * 60 + m];
        if (c !== 4) { obs++; seen++; if (c) { un++; any = true; } }
      }
      if (seen >= 45) { hoursObs++; if (any) hoursAny++; }
    }
    const samples = M.hourly(day, id, minuteOfHour);
    let sObs = 0, sUn = 0;
    samples.forEach(function (c) { if (c !== 4) { sObs++; if (c) sUn++; } });
    return { minutes: un, observed: obs, hoursAny: hoursAny, hoursObserved: hoursObs, samples: samples,
             sampleHours: sUn, sampleObserved: sObs };
  };

  root.M = M;
  if (typeof module !== "undefined") module.exports = M;
})(typeof window !== "undefined" ? window : globalThis);

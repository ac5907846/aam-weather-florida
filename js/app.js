/* Router and start-up: four views behind a hash; the map view is the landing view. */
(function () {
  "use strict";
  const U = window.U, names = ["map", "routes", "resolution", "network"], views = {}, data = {};
  let current = null, landed = false;

  function panel(name) { return document.getElementById("p-" + name); }

  function need(file) { return data[file] || (data[file] = U.json(file)); }

  const make = {
    map: function () {
      return Promise.all([need("core"), need("florida")]).then(function (d) {
        panel("map").replaceChildren();
        const v = new window.MapView(panel("map"), d[0], d[1]);
        need("climate").then(function (c) { v.setClimate(c); });
        return v;
      });
    },
    routes: function () { return Promise.all([need("core"), need("routes"), need("florida")]).then(function (d) { return new window.RoutesView(panel("routes"), d[0], d[1], d[2], need); }); },
    resolution: function () { return Promise.all([need("core"), need("resolution")]).then(function (d) { return new window.ResolutionView(panel("resolution"), d[0], d[1]); }); },
    network: function () { return Promise.all([need("core"), need("network"), need("florida")]).then(function (d) { return new window.NetworkView(panel("network"), d[0], d[1], d[2]); }); }
  };

  function go() {
    const hash = location.hash.replace("#", ""), name = names.indexOf(hash) >= 0 ? hash : "map";
    const first = !landed && name === "map";
    landed = true;
    if (current && views[current] && views[current].hide) views[current].hide();
    names.forEach(function (n) { panel(n).hidden = n !== name; });
    document.querySelectorAll(".bar nav a").forEach(function (a) {
      if (a.getAttribute("href") === "#" + name) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    current = name;
    window.scrollTo(0, 0);
    (views[name] ? Promise.resolve(views[name]) : make[name]().then(function (v) { return (views[name] = v); }))
      .then(function (v) { if (current === name && v.show) v.show(first); })
      .catch(function (e) {
        panel(name).replaceChildren(U.el("p", { class: "boot", text: "The data of this view could not be loaded (" + e.message + "). Reload the page to try again." }));
      });
  }

  window.addEventListener("hashchange", go);
  go();
  window.App = { views: views };
})();

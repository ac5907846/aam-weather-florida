/* Start-up: the map opens on the two files it needs; the other data arrive behind it. */
(function () {
  "use strict";
  const U = window.U, data = {}, panel = document.getElementById("map");

  function need(file) { return data[file] || (data[file] = U.json(file)); }

  Promise.all([need("core"), need("florida")]).then(function (d) {
    panel.replaceChildren();
    const view = new window.MapView(panel, d[0], d[1], need);
    window.App = { view: view };
    view.show(true);
    ["climate", "routes", "network", "resolution"].forEach(function (name) {
      need(name).then(function (x) { view.setData(name, x); }).catch(function () {});
    });
  }).catch(function (e) {
    panel.replaceChildren(U.el("p", { class: "boot", text: "The data could not be loaded (" + e.message + "). Reload the page to try again." }));
  });
})();

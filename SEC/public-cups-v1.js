/* Public SEC data only. No Supabase requests from cup/statistics pages. */
(function () {
  "use strict";
  let pending;
  async function json(url, cache = "no-cache") {
    const response = await fetch(url, {cache});
    if (!response.ok) throw new Error("HTTP " + response.status);
    return response.json();
  }
  function validate(cups, minimum) {
    if (!Array.isArray(cups) || cups.length < minimum || cups.some(cup =>
      !cup || typeof cup !== "object" || !(cup.id || cup.code || cup.name) ||
      (cup.matches != null && !Array.isArray(cup.matches)))) {
      throw new Error("Ogiltig eller ofullständig SEC-export.");
    }
    return cups;
  }
  async function read() {
    try {
      const data = await json("/SEC/data/cups-v1.json");
      if (data.version !== 1 || data.dataset !== "sec-cups" ||
          !Number.isFinite(Date.parse(data.exported_at))) throw new Error("Ogiltig SEC-export.");
      return {cups: validate(data.cups, 40), exportedAt: data.exported_at, archive: false};
    } catch (error) {
      console.warn("SEC: public snapshot unavailable; using historical archive.", error);
      const files = ["database-cups-1-13.json", "database-cups-14-20.json", "database-cups.json"];
      const data = await Promise.all(files.map(name => json("/SEC/data/archive/" + name, "force-cache")));
      return {cups: data.flatMap(doc => validate(doc.cups, 1)), exportedAt: "2026-09-05", archive: true};
    }
  }
  window.SEC_publicCups = function () {
    if (!pending) pending = read().catch(error => {
      pending = null;
      throw new Error("Ingen sparad SEC-data kunde laddas. Försök igen senare.");
    });
    return pending;
  };
})();

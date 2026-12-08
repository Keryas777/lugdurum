(() => {
  "use strict";

  const PREPROD_PAGES_ROOT = "lugdurum-v3-preprod.pages.dev";
  const hostname = String(window.location.hostname || "").toLowerCase();
  const isPreprodPagesHost = hostname === PREPROD_PAGES_ROOT ||
    hostname.endsWith("." + PREPROD_PAGES_ROOT);
  if (!isPreprodPagesHost) return;

  const url = new URL(window.location.href);
  if (url.searchParams.get("backend") === "v3") return;
  url.searchParams.set("backend", "v3");
  window.history.replaceState(window.history.state, "", url.href);
})();

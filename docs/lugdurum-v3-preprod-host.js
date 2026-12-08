(() => {
  "use strict";

  const PREPROD_HOST = "v3-preprod.lugdurum-v3-preprod.pages.dev";
  if (String(window.location.hostname || "").toLowerCase() !== PREPROD_HOST) return;

  const url = new URL(window.location.href);
  if (url.searchParams.get("backend") === "v3") return;
  url.searchParams.set("backend", "v3");
  window.history.replaceState(window.history.state, "", url.href);
})();

(() => {
  "use strict";

  const PREPROD_PAGES_ROOT = "lugdurum-v3-preprod.pages.dev";
  const hostname = String(window.location.hostname || "").toLowerCase();
  const suffix = "." + PREPROD_PAGES_ROOT;
  const subdomain = hostname.endsWith(suffix) ? hostname.slice(0, -suffix.length) : "";
  const oneLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  const isPreprodPagesHost = hostname === PREPROD_PAGES_ROOT || oneLabel.test(subdomain);
  if (!isPreprodPagesHost) return;

  window.LugdurumV3PreprodHost = true;
  const url = new URL(window.location.href);
  if (url.searchParams.get("backend") === "v3") return;
  url.searchParams.set("backend", "v3");
  window.history.replaceState(window.history.state, "", url.href);
})();

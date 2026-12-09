const { test, expect } = require("@playwright/test");

test("l’accueil de préproduction est neutre et ne charge que des ressources locales", async ({ page }) => {
  const externalRequests = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("http://127.0.0.1:4174/")) externalRequests.push(request.url());
  });
  await page.goto("/index.html");
  await expect(page.getByRole("heading", { name: "Parcours V3" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Modules V3" }).getByRole("link")).toHaveCount(11);
  expect(externalRequests).toEqual([]);
});

test("la shell V3 s’installe et recharge les modules hors ligne sans servir l’API du cache", async ({ page, context }) => {
  await page.goto("/dashboard-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Dashboard V3" })).toBeVisible();
  await expect.poll(() => page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration("./");
    return Boolean(registration?.active);
  })).toBe(true);

  const cachedRequests = await page.evaluate(async () => {
    const cache = await caches.open("lugdurum-v3-preprod-shell-v1");
    return (await cache.keys()).map((request) => new URL(request.url).pathname);
  });
  expect(cachedRequests).toContain("/vente-rapide-v3.html");
  expect(cachedRequests.some((url) => url.includes("/api/"))).toBe(false);

  await context.setOffline(true);
  await page.goto("/vente-rapide-v3.html?backend=v3");
  await expect(page.getByRole("heading", { name: "Vente rapide V3" })).toBeVisible();
});

const { test, expect } = require("@playwright/test");

test("PWA directe hors ligne, réouverture et synchronisation sans doublon", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "Le service worker est qualifié ici sur Chromium.");
  const context = await browser.newContext({ serviceWorkers:"allow" });
  const products = ["VP","AT"].map(code => ({
    sku_id:code+"_50", parfum_code:code, parfum_nom:code, format_cl:50, gamme_tarif:"standard",
    vendable_seul:true, composable_coffret:true, actif:true, visible_webapp:true
  }));
  const offers = [{offre_id:"B50",type_offre:"bouteille",format_cl:50,gamme_tarif:"standard",prix_ttc:30,prix_ht:30,actif:true}];
  const received = [];
  await context.addInitScript(() => localStorage.setItem("lugdurum_current_user_id","U_WILL"));
  await context.route("https://script.google.com/**", async route => {
    const req = route.request(), url = new URL(req.url());
    if (req.method() === "POST") {
      const body = JSON.parse(req.postData());
      if (body.action !== "batchActions") return route.abort();
      received.push(...body.actions);
      return route.fulfill({ contentType:"application/json", headers:{"access-control-allow-origin":"*"},
        body:JSON.stringify({ok:true,data:{results:body.actions.map(a=>({ok:true,queue_id:a.queue_id,action:a.action}))}}) });
    }
    const action = url.searchParams.get("action"), cb = url.searchParams.get("callback");
    const data = action === "getCoreData" ? {catalogue:products,offresVente:offers} :
      action === "getVentesDirectes" ? {ready:true,ventes:[],lignes:[],reglements:[]} :
      action === "getUtilisateurs" ? [{user_id:"U_WILL",nom:"William",role:"vendeur",actif:true}] :
      action === "ping" ? {capabilities:{mixed_payment:true}} : [];
    return route.fulfill({contentType:"application/javascript",body:cb+"("+JSON.stringify({ok:true,data})+");"});
  });
  const page = await context.newPage();
  try {
    await page.goto("/docs/vente-rapide.html?context=direct");
    await expect(page.locator('.productBtn[data-sku="VP_50"]')).toBeVisible();
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.productBtn[data-sku="VP_50"]')).toBeVisible({timeout:15000});
    await page.locator('.productBtn[data-sku="VP_50"]').click();
    await page.locator('.productBtn[data-sku="AT_50"]').click();
    await page.locator("#directRecording").selectOption("unpaid");
    await page.locator("#saveTicketBtn").click();
    await expect(page.locator("#directConfirmation")).toBeVisible();
    const before = await page.evaluate(()=>JSON.parse(localStorage.getItem("lugdurum_pending_writes") || "[]"));
    expect(before).toHaveLength(1);
    expect(before[0].action).toBe("saveVenteDirecte");
    await page.goto("/docs/ventes-directes.html");
    await expect(page.locator("#directList")).toContainText("En attente de synchronisation");
    await context.setOffline(false);
    await expect.poll(()=>received.length,{timeout:20000}).toBeGreaterThan(0);
    await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem("lugdurum_pending_writes") || "[]").length),{timeout:20000}).toBe(0);
    expect(received.filter(a=>a.action==="saveVenteDirecte")).toHaveLength(1);
  } finally { await context.close(); }
});

test("correction hors ligne synchronisée une seule fois après reconnexion", async ({browser,browserName}) => {
  test.skip(browserName !== "chromium", "Le service worker est qualifié ici sur Chromium.");
  test.setTimeout(60000);
  const context=await browser.newContext({serviceWorkers:"allow"});
  const products=["VP","AT"].map(code=>({sku_id:code+"_50",parfum_code:code,parfum_nom:code,format_cl:50,
    gamme_tarif:"standard",vendable_seul:true,composable_coffret:true,actif:true,visible_webapp:true}));
  const offers=[{offre_id:"B50",type_offre:"bouteille",format_cl:50,gamme_tarif:"standard",prix_ttc:30,prix_ht:30,actif:true}];
  const received=[];
  await context.addInitScript(()=>localStorage.setItem("lugdurum_current_user_id","U_WILL"));
  await context.route("https://script.google.com/**",async route=>{
    const req=route.request(), url=new URL(req.url());
    if(req.method()==="POST"){
      const body=JSON.parse(req.postData());
      if(body.action!=="batchActions") return route.abort();
      received.push(...body.actions);
      return route.fulfill({contentType:"application/json",headers:{"access-control-allow-origin":"*"},
        body:JSON.stringify({ok:true,data:{results:body.actions.map(a=>({ok:true,queue_id:a.queue_id,action:a.action}))}})});
    }
    const action=url.searchParams.get("action"), cb=url.searchParams.get("callback");
    const data=action==="getCoreData"?{catalogue:products,offresVente:offers}:
      action==="getVentesDirectes"?{ready:true,ventes:[],lignes:[],reglements:[]}:
      action==="getUtilisateurs"?[{user_id:"U_WILL",nom:"William",role:"vendeur",actif:true}]:
      action==="ping"?{capabilities:{mixed_payment:true}}:[];
    return route.fulfill({contentType:"application/javascript",body:cb+"("+JSON.stringify({ok:true,data})+");"});
  });
  const page=await context.newPage();
  try {
    await page.goto("/docs/vente-rapide.html?context=direct");
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await page.locator('.productBtn[data-sku="VP_50"]').click();
    await page.locator("#directRecording").selectOption("unpaid");
    await page.locator("#saveTicketBtn").click();
    await expect.poll(()=>received.filter(a=>a.action==="saveVenteDirecte").length).toBe(1);
    const sale=received.find(a=>a.action==="saveVenteDirecte").payload.sale;
    await page.evaluate(s=>sessionStorage.setItem("lugdurum_direct_edit_v1",JSON.stringify(s)),sale);
    await page.goto("/docs/vente-rapide.html?context=direct&edit="+sale.transaction_id);
    await page.locator('[data-action="increment"]').click();
    await page.locator("#directReason").fill("Quantité corrigée");
    await context.setOffline(true);
    await page.locator("#saveTicketBtn").click();
    await expect(page).toHaveURL(/ventes-directes.html/);
    const pending=await page.evaluate(()=>JSON.parse(localStorage.getItem("lugdurum_pending_writes")||"[]"));
    expect(pending.some(w=>w.action==="corrigerVenteDirecte")).toBe(true);
    await context.setOffline(false);
    await expect.poll(()=>received.filter(a=>a.action==="corrigerVenteDirecte").length,{timeout:20000}).toBe(1);
    const correction=received.find(a=>a.action==="corrigerVenteDirecte").payload.correction;
    expect(correction).toMatchObject({transaction_id:sale.transaction_id,total_vente_ttc:60});
    expect(received.filter(a=>a.action==="saveVenteDirecte")).toHaveLength(1);
    expect(received.filter(a=>a.action==="saveReglementVenteDirecte")).toHaveLength(0);
  } finally { await context.close(); }
});

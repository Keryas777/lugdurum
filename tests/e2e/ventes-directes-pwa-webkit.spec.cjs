const { test, expect } = require("@playwright/test");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

test.describe.configure({ mode: "serial" });
test.skip(({ browserName }) => browserName !== "webkit", "Qualification PWA WebKit avec API locale.");
const root = path.resolve(__dirname, "../..");
const products = ["VP","AT"].map(code => ({
  sku_id:code+"_50", parfum_code:code, parfum_nom:code, format_cl:50,
  gamme_tarif:"standard", vendable_seul:true, composable_coffret:true, actif:true, visible_webapp:true
}));
const offers = [{offre_id:"B50",type_offre:"bouteille",format_cl:50,gamme_tarif:"standard",prix_ttc:30,prix_ht:30,actif:true}];
const types = {".html":"text/html",".js":"text/javascript",".css":"text/css",".json":"application/json",
  ".webmanifest":"application/manifest+json",".png":"image/png",".webp":"image/webp",".svg":"image/svg+xml"};
let server, origin, incidentPrices = false;
const received = [];

test.beforeAll(async () => {
  server = http.createServer((req,res) => {
    const url = new URL(req.url, origin);
    if (url.pathname === "/__test_api") {
      res.setHeader("Cache-Control","no-store");
      if (req.method === "POST") {
        let body = "";
        req.on("data",chunk => { body += chunk; });
        req.on("end",() => {
          try {
            const payload = JSON.parse(body);
            if (payload.action !== "batchActions") throw new Error("Action inattendue");
            received.push(...payload.actions);
            res.setHeader("Content-Type","application/json");
            res.end(JSON.stringify({ok:true,data:{results:payload.actions.map(a=>({ok:true,queue_id:a.queue_id,action:a.action}))}}));
          } catch { res.writeHead(400).end(); }
        });
        return;
      }
      const action = url.searchParams.get("action"), callback = url.searchParams.get("callback") || "";
      if (!/^[\w.]+$/.test(callback)) { res.writeHead(400).end(); return; }
      const catalogue = incidentPrices ? products.map(p=>({...p,...(p.parfum_code==="AT"?{sku_id:"VB_50",parfum_code:"VB",parfum_nom:"Vanille Bleue"}:{}),gamme_tarif:p.parfum_code==="VP"?"standard":"premium"})) : products;
      const tarifs = incidentPrices ? [
        {...offers[0],prix_ttc:29.99,prix_ht:29.99},
        {...offers[0],offre_id:"P50",gamme_tarif:"premium",prix_ttc:33.99,prix_ht:33.99}
      ] : offers;
      const data = action === "getCoreData" ? {catalogue,offresVente:tarifs} :
        action === "getVentesDirectes" ? {ready:true,ventes:[],lignes:[],reglements:[]} :
        action === "getUtilisateurs" ? [{user_id:"U_WILL",nom:"William",role:"vendeur",actif:true}] :
        action === "ping" ? {capabilities:{mixed_payment:true}} : [];
      res.setHeader("Content-Type","text/javascript");
      res.end(callback+"("+JSON.stringify({ok:true,data})+");");
      return;
    }
    let file;
    try { file = path.resolve(root, "." + decodeURIComponent(url.pathname)); } catch { res.writeHead(400).end(); return; }
    if (!file.startsWith(path.join(root,"docs")+path.sep)) { res.writeHead(403).end(); return; }
    fs.readFile(file,(error,content) => {
      if (error) { res.writeHead(404).end(); return; }
      res.setHeader("Content-Type",types[path.extname(file)] || "application/octet-stream");
      res.setHeader("Cache-Control","no-store");
      if (file === path.join(root,"docs/lugdurum-api.js")) {
        content = content.toString().replace(/https:\/\/script\.google\.com\/macros\/s\/[^"]+/, origin+"/__test_api");
      }
      res.end(content);
    });
  });
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  origin = "http://127.0.0.1:" + server.address().port;
});
test.afterAll(async () => { if (server) await new Promise(resolve=>server.close(resolve)); });

async function openPwa(browser) {
  const context = await browser.newContext({serviceWorkers:"allow"});
  await context.addInitScript(()=>localStorage.setItem("lugdurum_current_user_id","U_WILL"));
  const page = await context.newPage();
  await page.goto(origin+"/docs/vente-rapide.html?context=direct");
  await expect(page.locator('.productBtn[data-sku="VP_50"]')).toBeVisible();
  await page.evaluate(async()=>{ await navigator.serviceWorker.ready; });
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  return {context,page};
}

test("PWA WebKit : vente hors ligne, réouverture et rejeu unique",async({browser})=>{
  test.setTimeout(60000);
  received.length=0;
  incidentPrices=false;
  const {context,page}=await openPwa(browser);
  try {
    await context.setOffline(true);
    await page.reload();
    await page.locator('.productBtn[data-sku="VP_50"]').click();
    await page.locator('.productBtn[data-sku="AT_50"]').click();
    await page.locator("#directRecording").selectOption("unpaid");
    await page.locator("#saveTicketBtn").click();
    await expect(page.locator("#directConfirmation")).toBeVisible();
    const queued=await page.evaluate(()=>JSON.parse(localStorage.getItem("lugdurum_pending_writes")||"[]"));
    expect(queued).toHaveLength(1);
    await page.goto(origin+"/docs/ventes-directes.html");
    await expect(page.locator("#directList")).toContainText("En attente de synchronisation");
    await context.setOffline(false);
    await expect.poll(()=>received.filter(a=>a.action==="saveVenteDirecte").length,{timeout:20000}).toBe(1);
    await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem("lugdurum_pending_writes")||"[]").length),{timeout:20000}).toBe(0);
  } finally { await context.close(); }
});

test("PWA WebKit : correction hors ligne rejouée une seule fois",async({browser})=>{
  test.setTimeout(60000);
  received.length=0;
  incidentPrices=false;
  const {context,page}=await openPwa(browser);
  try {
    await page.locator('.productBtn[data-sku="VP_50"]').click();
    await page.locator("#directRecording").selectOption("unpaid");
    await page.locator("#saveTicketBtn").click();
    await expect.poll(()=>received.filter(a=>a.action==="saveVenteDirecte").length,{timeout:20000}).toBe(1);
    const sale=received.find(a=>a.action==="saveVenteDirecte").payload.sale;
    await page.evaluate(s=>sessionStorage.setItem("lugdurum_direct_edit_v1",JSON.stringify(s)),sale);
    await page.goto(origin+"/docs/vente-rapide.html?context=direct&edit="+sale.transaction_id);
    await page.locator('[data-action="increment"]').click();
    await page.locator("#directReason").fill("Quantité corrigée");
    await context.setOffline(true);
    await page.locator("#saveTicketBtn").click();
    await expect(page).toHaveURL(/ventes-directes.html/);
    const queued=await page.evaluate(()=>JSON.parse(localStorage.getItem("lugdurum_pending_writes")||"[]"));
    expect(queued.some(w=>w.action==="corrigerVenteDirecte")).toBe(true);
    await context.setOffline(false);
    await expect.poll(()=>received.filter(a=>a.action==="corrigerVenteDirecte").length,{timeout:20000}).toBe(1);
    expect(received.find(a=>a.action==="corrigerVenteDirecte").payload.correction).toMatchObject({transaction_id:sale.transaction_id,total_vente_ttc:60});
    expect(received.filter(a=>a.action==="saveVenteDirecte")).toHaveLength(1);
    expect(received.filter(a=>a.action==="saveReglementVenteDirecte")).toHaveLength(0);
  } finally { await context.close(); }
});

test("PWA WebKit : remise de 63,98 € à 60 € synchronisée une seule fois",async({browser})=>{
  test.setTimeout(60000);
  received.length=0;
  incidentPrices=true;
  const {context,page}=await openPwa(browser);
  try {
    await page.locator('.productBtn[data-sku="VP_50"]').click();
    await page.locator('.productBtn[data-sku="VB_50"]').click();
    await page.locator("#directRecording").selectOption("recorded");
    await page.locator('[data-payment="ESP"]').click();
    await page.locator("#amountPaidInput").fill("60,00");
    await page.locator("#saveTicketBtn").click();
    await expect(page.locator("#directConfirmation")).toBeVisible();
    await expect.poll(()=>received.filter(a=>a.action==="saveVenteDirecte").length,{timeout:20000}).toBe(1);
    const payload=received.find(a=>a.action==="saveVenteDirecte").payload;
    expect(payload.sale).toMatchObject({total_catalogue_ttc:63.98,total_vente_ttc:60,remise_totale:3.98});
    expect(payload.lines).toHaveLength(2);
    expect(payload.payments).toHaveLength(1);
    expect(payload.payments[0]).toMatchObject({montant:60,mode_paiement:"ESP",transaction_id:payload.sale.transaction_id});
    await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem("lugdurum_pending_writes")||"[]").length),{timeout:20000}).toBe(0);
    expect(received.filter(a=>a.action==="saveVenteDirecte")).toHaveLength(1);
  } finally { await context.close(); }
});

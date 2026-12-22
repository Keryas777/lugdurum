const { test, expect } = require("@playwright/test");

async function fixture(page, userId = "U_WILL") {
  await page.addInitScript((userId) => {
    const NativeDate=Date, now=NativeDate.parse("2026-12-22T11:00:00Z");
    globalThis.Date=class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    };
    localStorage.setItem("lugdurum_current_user_id",userId);
  }, userId);
  await page.route("**/lugdurum-api.js*", route => route.fulfill({ contentType:"application/javascript", body:`(() => {
    const products = ["VP","AT"].flatMap((code,i) => [50,20].map(format => ({
      sku_id:code+"_"+format, parfum_code:code, parfum_nom:code, format_cl:format, gamme_tarif:"standard",
      vendable_seul:true, composable_coffret:true, actif:true, visible_webapp:true, ordre_affichage:i
    })));
    const offers = [
      {offre_id:"B50",type_offre:"bouteille",format_cl:50,gamme_tarif:"standard",prix_ttc:30,prix_ht:30,actif:true},
      {offre_id:"COFFRET_3_20",type_offre:"coffret",format_cl:20,quantite_bouteilles:3,prix_ttc:40,prix_ht:40,actif:true}
    ];
    const missionsStock=[{mission_id:"MS_TEST",nom:"Stock",statut:"pret",stock_prepare:true}];
    const journees=[{journee_id:"J_TEST",mission_id:"EV_TEST",stock_mission_id:"MS_TEST",date:"2026-12-22",
      statut:"en_cours",vendeurs_autorises:'[{"user_id":"U_WILL"}]'}];
    const missions=[{mission_id:"EV_TEST",nom:"Marché test"}];
    window.__directWrites=[];
    window.LugdurumAPI={
      getCurrentUserId:()=> "U_WILL", setCurrentUserId(){},
      getVenteRapideData:async()=>({catalogue:products,offresVente:offers}),
      getCoreData:async()=>({missionsStock,journees,missions,transactions:[],mouvementsStock:[]}),
      getTransactions:async()=>[], getPendingWritesCount:()=>0, getPendingWrites:()=>[],
      getVentesDirectes:async()=>window.__fixtureDirectData || ({ready:true,ventes:[],lignes:[],reglements:[]}),
      queueVenteDirecte:async(action,payload)=>{window.__directWrites.push({action,payload});sessionStorage.setItem("__lastDirectWrite",JSON.stringify({action,payload}));return {queued:true};},
      saveVenteRapideBundle:async()=>({queued:true}), supportsMixedPayment:()=>true, ping:async()=>({capabilities:{mixed_payment:true}})
    };
  })();` }));
}


test("correction du prix et de la quantité sans paiement", async ({page}) => {
  test.setTimeout(60000);
  await fixture(page);
  await page.goto("vente-rapide.html?context=direct");
  await page.locator('.productBtn[data-sku="VP_50"]').click();
  await page.locator("#directRecording").selectOption("unpaid");
  await page.locator("#saveTicketBtn").click();
  await expect(page.locator("#directConfirmation")).toBeVisible();
  const sale=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("__lastDirectWrite")).payload.sale);
  await page.evaluate(s=>sessionStorage.setItem("lugdurum_direct_edit_v1",JSON.stringify(s)),
    {...sale,paid:30});
  await page.goto("vente-rapide.html?context=direct&edit="+sale.transaction_id);
  await page.locator('[data-action="increment"]').click();
  const price=page.locator("[data-item-price]");
  await price.fill("35"); await price.blur();
  await page.locator("#directReason").fill("Prix et quantité");
  await page.locator("#saveTicketBtn").click();
  await expect(page).toHaveURL(/ventes-directes.html/);
  const c=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("__lastDirectWrite")).payload.correction);
  expect(c.total_vente_ttc).toBe(70);
  expect(c.lines[0]).toMatchObject({sku_id:"VP_50",quantite:2,prix_unitaire_ttc:35,transaction_id:sale.transaction_id});
  expect(JSON.parse(c.detail_ticket)[0].prix_unitaire_ttc).toBe(35);
});

test("correction du prix du coffret sans paiement", async ({page}) => {
  test.setTimeout(60000);
  await fixture(page);
  await page.goto("vente-rapide.html?context=direct");
  await page.locator('[data-sale-mode="BOX_3_20"]').click();
  await page.locator('.productBtn[data-sku="VP_20"]').click();
  await page.locator('.productBtn[data-sku="AT_20"]').click();
  await page.locator('.productBtn[data-sku="AT_20"]').click();
  await page.locator("#addPackBtn").click();
  await page.locator("#directRecording").selectOption("unpaid");
  await page.locator("#saveTicketBtn").click();
  await expect(page.locator("#directConfirmation")).toBeVisible();
  const sale=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("__lastDirectWrite")).payload.sale);
  await page.evaluate(s=>sessionStorage.setItem("lugdurum_direct_edit_v1",JSON.stringify(s)),sale);
  await page.goto("vente-rapide.html?context=direct&edit="+sale.transaction_id);
  const price=page.locator("[data-box-price]");
  await price.fill("37.50"); await price.blur();
  await page.locator("#directReason").fill("Prix coffret");
  await page.locator("#saveTicketBtn").click();
  await expect(page).toHaveURL(/ventes-directes.html/);
  const c=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("__lastDirectWrite")).payload.correction);
  expect(c.total_vente_ttc).toBe(37.5);
  expect(c.lines.reduce((n,l)=>n+l.total_catalogue_ligne_ttc,0)).toBeCloseTo(37.5);
});

test("correction du parfum et du format dans le moteur partagé", async ({page}) => {
  test.setTimeout(60000);
  await fixture(page);
  await page.goto("vente-rapide.html?context=direct");
  await page.locator('.productBtn[data-sku="VP_50"]').click();
  await page.locator("#directRecording").selectOption("unpaid");
  await page.locator("#saveTicketBtn").click();
  await expect(page.locator("#directConfirmation")).toBeVisible();
  const sale=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("__lastDirectWrite")).payload.sale);
  await page.evaluate(s=>sessionStorage.setItem("lugdurum_direct_edit_v1",JSON.stringify(s)),sale);
  await page.goto("vente-rapide.html?context=direct&edit="+sale.transaction_id);
  await page.locator('[data-action="decrement"]').click();
  await page.locator('[data-sale-mode="BOTTLE_20"]').click();
  await page.locator('.productBtn[data-sku="AT_20"]').click();
  const price=page.locator("[data-item-price]");
  await price.fill("12"); await price.blur();
  await page.locator("#directReason").fill("Parfum et format");
  await page.locator("#saveTicketBtn").click();
  await expect(page).toHaveURL(/ventes-directes.html/);
  const c=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("__lastDirectWrite")).payload.correction);
  expect(c.lines).toHaveLength(1);
  expect(c.lines[0]).toMatchObject({sku_id:"AT_20",parfum_code:"AT",format_cl:20,quantite:1,prix_unitaire_ttc:12});
  expect(c.total_vente_ttc).toBe(12);
});

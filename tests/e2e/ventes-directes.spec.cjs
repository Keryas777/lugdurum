const { test, expect } = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");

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

test("même interface et panier, vente directe sans journée", async ({ page, context }) => {
  await fixture(page);
  await page.goto("vente-rapide.html?context=direct");
  await expect(page.locator('.productBtn[data-sku="VP_50"]')).toBeVisible();
  await page.locator('.productBtn[data-sku="VP_50"]').click();
  await page.locator('.productBtn[data-sku="AT_50"]').click();
  await expect(page.locator("#ticketPanelTotal")).toContainText("60");
  await page.locator("#directDate").fill("2026-12-21");
  await page.locator("#directClient").fill("Client test");
  await page.locator("#directRecording").selectOption("unpaid");
  const directGrid = await page.locator("#productGrid").innerText();
  const directCart = await page.locator("#ticketLines").innerText();
  if (process.env.LUGDURUM_CAPTURE_DIR) {
    fs.mkdirSync(process.env.LUGDURUM_CAPTURE_DIR,{recursive:true});
    await page.locator("#productGrid").screenshot({path:path.join(process.env.LUGDURUM_CAPTURE_DIR,"direct-produits.jpg"),type:"jpeg",quality:65});
    await page.locator("#ticketLines").screenshot({path:path.join(process.env.LUGDURUM_CAPTURE_DIR,"direct-panier.jpg"),type:"jpeg",quality:65});
  }
  await page.locator("#saveTicketBtn").click();
  await expect(page.locator("#directConfirmation")).toBeVisible();
  const writes=await page.evaluate(()=>window.__directWrites);
  expect(writes).toHaveLength(1);
  expect(writes[0].payload.sale).toMatchObject({date_vente:"2026-12-21",user_id:"U_WILL",total_vente_ttc:60,canal:"DIRECT"});
  expect(writes[0].payload.payments).toHaveLength(0);
  expect(writes[0].payload.sale.mission_id).toBeUndefined();
  await page.goto("vente-rapide.html?journee_id=J_TEST&stock_mission_id=MS_TEST");
  await expect(page.locator('.productBtn[data-sku="VP_50"]')).toBeVisible();
  await page.locator('.productBtn[data-sku="VP_50"]').click();
  await page.locator('.productBtn[data-sku="AT_50"]').click();
  expect(await page.locator("#productGrid").innerText()).toBe(directGrid);
  expect(await page.locator("#ticketLines").innerText()).toBe(directCart);
  await expect(page.locator("#ticketPanelTotal")).toContainText("60");
  if (process.env.LUGDURUM_CAPTURE_DIR) {
    await page.locator("#productGrid").screenshot({path:path.join(process.env.LUGDURUM_CAPTURE_DIR,"evenement-produits.jpg"),type:"jpeg",quality:65});
    await page.locator("#ticketLines").screenshot({path:path.join(process.env.LUGDURUM_CAPTURE_DIR,"evenement-panier.jpg"),type:"jpeg",quality:65});
  }
});

test("CB déjà reçue ne lance pas SumUp et panier restauré", async ({ page }) => {
  await fixture(page);
  await page.goto("vente-rapide.html?context=direct");
  await page.locator('.productBtn[data-sku="VP_50"]').click();
  await page.reload();
  await expect(page.locator("#ticketPanelTotal")).toContainText("30");
  await page.locator("#directRecording").selectOption("recorded");
  await page.locator('[data-payment="CB"]').click();
  await page.locator("#saveTicketBtn").click();
  await expect(page.locator("#externalCbOverlay")).toBeVisible();
  await page.locator("#externalCbConfirmBtn").click();
  await expect(page.locator("#directConfirmation")).toBeVisible();
  const writes=await page.evaluate(()=>window.__directWrites);
  expect(writes[0].payload.payments[0].provider).toBe("EXTERNE");
  expect(await page.evaluate(()=>localStorage.getItem("lugdurum_pending_sumup_ticket"))).toBeNull();
});

test("règlement partiel et coffret utilisent le compositeur partagé", async ({ page }) => {
  await fixture(page);
  await page.goto("vente-rapide.html?context=direct");
  await page.locator('[data-sale-mode="BOX_3_20"]').click();
  const vp=page.locator('.productBtn[data-sku="VP_20"]');
  await vp.click(); await vp.click(); await page.locator('.productBtn[data-sku="AT_20"]').click();
  await page.locator("#addPackBtn").click();
  await expect(page.locator("#ticketPanelTotal")).toContainText("40");
  await page.locator("#directRecording").selectOption("partial");
  await page.locator("#directPartialAmount").fill("15");
  await page.locator("#directPartialMode").selectOption("VIR");
  await page.locator("#saveTicketBtn").click();
  await expect(page.locator("#directConfirmation")).toBeVisible();
  const writes=await page.evaluate(()=>window.__directWrites);
  expect(writes[0].payload.payments[0]).toMatchObject({montant:15,mode_paiement:"VIR"});
  expect(writes[0].payload.lines.reduce((a,l)=>a+l.quantite,0)).toBe(3);
});

for (const width of [320,375,390,430]) {
  test("vente directe lisible à " + width + " px", async ({page}) => {
    await page.setViewportSize({width,height:844});
    await fixture(page);
    await page.goto("vente-rapide.html?context=direct");
    await expect(page.locator('.productBtn[data-sku="VP_50"]')).toBeVisible();
    await page.locator('.productBtn[data-sku="VP_50"]').click();
    await expect(page.locator("#directDate")).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator("#directRecording").selectOption("unpaid");
    await page.locator("#saveTicketBtn").click();
    await expect(page.locator("#directConfirmation")).toBeVisible();
  });
}

test("historique, filtres et règlement ultérieur sans nouvelle vente", async ({page}) => {
  await page.addInitScript(() => {
    window.__fixtureDirectData={ready:true,ventes:[
      {transaction_id:"VD1",date_vente:"2026-12-22",user_id:"U_WILL",total_vente_ttc:60,total_catalogue_ttc:60,revision:1},
      {transaction_id:"VD2",date_vente:"2026-11-20",user_id:"U_WILL",total_vente_ttc:30,total_catalogue_ttc:30,revision:1}
    ],lignes:[{transaction_id:"VD1",parfum_code:"VP",parfum_nom:"Vanille",format_cl:50,quantite:2}],reglements:[]};
  });
  await fixture(page);
  await page.goto("ventes-directes.html");
  await expect(page.locator("#directList .directRow")).toHaveCount(1);
  await page.locator("#filterPayment").selectOption("Réglée");
  await expect(page.locator("#directList")).toContainText("Aucune vente");
  await page.locator("#filterPayment").selectOption("À régler");
  await page.locator('[data-sale="VD1"]').click();
  await page.locator("#addPayment").click();
  await page.locator('#paymentForm [name="amount"]').fill("20");
  await page.locator('#paymentForm [name="mode"]').selectOption("VIR");
  await page.locator('#paymentForm button[type="submit"]').click();
  const writes=await page.evaluate(()=>window.__directWrites);
  expect(writes).toHaveLength(1);
  expect(writes[0].action).toBe("saveReglementVenteDirecte");
  expect(writes[0].payload.payment).toMatchObject({transaction_id:"VD1",montant:20,mode_paiement:"VIR"});
  await page.locator("#allMonths").click();
  await expect(page.locator("#directList .directRow")).toHaveCount(2);
});

test("paiement mixte déjà reçu sans lancement SumUp",async({page})=>{
  await fixture(page);
  await page.goto("vente-rapide.html?context=direct");
  await page.locator('.productBtn[data-sku="VP_50"]').click();
  await page.locator("#directRecording").selectOption("recorded");
  await page.locator('[data-payment="MIXTE"]').click();
  await expect(page.locator("#mixedPaymentOverlay")).toBeVisible();
  await page.locator("#mixedCashInput").fill("10");
  await page.locator("#mixedPaymentConfirmBtn").click();
  await expect(page.locator("#externalCbOverlay")).toBeVisible();
  await page.locator("#externalCbConfirmBtn").click();
  await expect(page.locator("#directConfirmation")).toBeVisible();
  const writes=await page.evaluate(()=>window.__directWrites);
  const payment=writes[0].payload.payments[0];
  expect(payment).toMatchObject({mode_paiement:"MIXTE",montant:30,provider:"EXTERNE"});
  expect(JSON.parse(payment.repartition_json)).toMatchObject({ESP:10,CB:20});
  expect(await page.evaluate(()=>localStorage.getItem("lugdurum_pending_sumup_ticket"))).toBeNull();
});

test("vente pour William par un administrateur avec remise et virement reçu",async({page})=>{
  await fixture(page,"U_JEROME");
  await page.goto("vente-rapide.html?context=direct");
  await expect(page.locator("#directSeller")).toHaveValue("U_JEROME");
  await page.locator("#directSeller").selectOption("U_WILL");
  await page.locator('.productBtn[data-sku="VP_50"]').click();
  await page.locator("#amountPaidInput").fill("25");
  await page.locator("#directRecording").selectOption("recorded");
  await page.locator('[data-payment="VIR"]').click();
  await page.locator("#saveTicketBtn").click();
  await expect(page.locator("#directConfirmation")).toBeVisible();
  const writes=await page.evaluate(()=>window.__directWrites);
  expect(writes[0].payload.sale).toMatchObject({user_id:"U_WILL",recorded_by:"U_JEROME",total_vente_ttc:25,remise_totale:5});
  expect(writes[0].payload.payments[0]).toMatchObject({mode_paiement:"VIR",montant:25});
});

test("correction d’un coffret synchronisé avec le compositeur partagé", async ({page}) => {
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
  await page.evaluate(s=>sessionStorage.setItem("lugdurum_direct_edit_v1",JSON.stringify(s)),
    {...sale,revision:1,paid:0,transaction_id:"TX_EDIT"});
  await page.goto("vente-rapide.html?context=direct&edit=TX_EDIT");
  await expect(page.locator("#directReason")).toBeVisible();
  await expect(page.locator("#ticketPanelTotal")).toContainText("40");
  await expect(page.locator(".paymentBlock")).toBeHidden();
  await page.locator("[data-remove-item]").first().click();
  await page.locator('[data-sale-mode="BOX_3_20"]').click();
  await page.locator('.productBtn[data-sku="VP_20"]').click();
  await page.locator('.productBtn[data-sku="VP_20"]').click();
  await page.locator('.productBtn[data-sku="AT_20"]').click();
  await page.locator("#addPackBtn").click();
  await page.locator("#directReason").fill("Composition erronée");
  await page.locator("#saveTicketBtn").click();
  await expect(page).toHaveURL(/ventes-directes.html/);
  const write=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("__lastDirectWrite")));
  expect(write.action).toBe("corrigerVenteDirecte");
  expect(write.payload.correction).toMatchObject({transaction_id:"TX_EDIT",revision:1,total_vente_ttc:40,motif:"Composition erronée"});
  expect(write.payload.correction.lines.reduce((n,l)=>n+l.quantite,0)).toBe(3);
  expect(write.payload.correction.payments).toBeUndefined();
  expect(await page.evaluate(()=>localStorage.getItem("lugdurum_pending_sumup_ticket"))).toBeNull();
});

test("parité des coffrets et des moyens de paiement", async ({page}) => {
  test.setTimeout(60000);
  await fixture(page);
  let reference;
  for (const context of ["direct","evenement"]) {
    await page.goto(context === "direct" ? "vente-rapide.html?context=direct" :
      "vente-rapide.html?journee_id=J_TEST&stock_mission_id=MS_TEST");
    await page.locator('[data-sale-mode="BOX_3_20"]').click();
    await page.locator('.productBtn[data-sku="VP_20"]').click();
    await page.locator('.productBtn[data-sku="AT_20"]').click();
    const composer=await page.locator("#packComposer").innerText();
    if (process.env.LUGDURUM_CAPTURE_DIR) {
      fs.mkdirSync(process.env.LUGDURUM_CAPTURE_DIR,{recursive:true});
      await page.locator("#packComposer").screenshot({path:path.join(process.env.LUGDURUM_CAPTURE_DIR,context+"-coffret.jpg"),type:"jpeg",quality:65});
    }
    await page.locator('.productBtn[data-sku="AT_20"]').click();
    await page.locator("#addPackBtn").click();
    const cart=await page.locator("#ticketLines").innerText();
    const methods=await page.locator('.paymentTabs [data-payment]').evaluateAll(nodes=>nodes.map(n=>n.dataset.payment).filter(m=>m!=="VIR"));
    const result={composer,cart,methods,total:await page.locator("#ticketPanelTotal").innerText()};
    if (reference) expect(result).toEqual(reference); else reference=result;
    if (process.env.LUGDURUM_CAPTURE_DIR) {
      await page.locator(".paymentBlock").screenshot({path:path.join(process.env.LUGDURUM_CAPTURE_DIR,context+"-reglement.jpg"),type:"jpeg",quality:65});
    }
    await page.locator('[data-payment="MIXTE"]').click();
    await expect(page.locator("#mixedPaymentOverlay")).toBeVisible();
    if (process.env.LUGDURUM_CAPTURE_DIR) {
      await page.locator("#mixedPaymentOverlay .sumupDialog").screenshot({path:path.join(process.env.LUGDURUM_CAPTURE_DIR,context+"-mixte.jpg"),type:"jpeg",quality:65});
    }
  }
});

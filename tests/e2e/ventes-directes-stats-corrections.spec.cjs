const {test,expect}=require("@playwright/test");

test("les statistiques utilisent uniquement les lignes corrigées sans recompter le règlement",async({page})=>{
  await page.addInitScript(()=>{
    const D=Date, now=D.parse("2026-12-22T11:00:00Z");
    globalThis.Date=class extends D { constructor(...a){super(...(a.length?a:[now]));} static now(){return now;} };
  });
  await page.route("**/lugdurum-api.js*",route=>route.fulfill({contentType:"application/javascript",body:`
    const tx=[{transaction_id:"E1",date_heure:"2026-12-22T10:00:00Z",total_encaisse_ttc:30,statut:"validee",journee_id:"J1"}];
    const days=[{journee_id:"J1",date:"2026-12-22",statut:"cloture"}];
    const pro=[{commande_id:"P1",date_commande:"2026-12-22",statut:"facturee",montant_total_ttc:120}];
    const wix=[{commande_wix_id:"W1",date_commande:"2026-12-22",statut_paiement:"paid",montant_regle_ttc:50}];
    const direct={ready:true,ventes:[{transaction_id:"D1",date_vente:"2026-12-22",user_id:"U_WILL",total_vente_ttc:75}],
      lignes:[{transaction_id:"D1",ligne_id:"L1",sku_id:"VP_50",parfum_code:"VP",parfum_nom:"Vanille",format_cl:50,quantite:2,total_catalogue_ligne_ttc:45},
      {transaction_id:"D1",ligne_id:"L2",sku_id:"AT_50",parfum_code:"AT",parfum_nom:"Ananas",format_cl:50,quantite:1,total_catalogue_ligne_ttc:30}],reglements:[{paiement_id:"P1",transaction_id:"D1",montant:30}]};
    const core={transactions:tx,journees:days,ventesLignes:[],catalogue:[],missions:[],missionsStock:[],mouvementsStock:[],frais:[],commandesPro:pro,commandesLignes:[],ventesSiteWix:wix};
    window.LugdurumAPI={getCoreData:async()=>core,getCoreTable:async k=>core[k]||[],getVentesDirectes:async()=>direct,
      getTransactions:async()=>tx,getJournees:async()=>days,getFrais:async()=>[],getMissionsStock:async()=>[],getMissions:async()=>[],
      getVentesLignes:async()=>[],getMouvementsStock:async()=>[],getPendingWritesCount:()=>0};
  `}));
  await page.goto("dashboard.html");
  await expect(page.locator("#dashboardRevenue")).toContainText("275");
  await page.goto("stats-annee.html");
  await expect(page.locator("#yearTotalRevenue")).toContainText("275");
  await page.goto("stats-produits.html");
  await page.locator('[data-sales-channel-filter="DIRECT"]').click();
  await expect(page.locator("#productTotalQty")).toHaveText("3");
  await expect(page.locator("#productTotalRevenue")).toContainText("75");
});

test("remise directe de 3,98 € : le CA global retient 60 € sans recompter le règlement",async({page})=>{
  await page.addInitScript(()=>{
    const D=Date, now=D.parse("2026-12-22T11:00:00Z");
    globalThis.Date=class extends D { constructor(...a){super(...(a.length?a:[now]));} static now(){return now;} };
  });
  await page.route("**/lugdurum-api.js*",route=>route.fulfill({contentType:"application/javascript",body:`
    const tx=[{transaction_id:"E1",date_heure:"2026-12-22T10:00:00Z",total_encaisse_ttc:30,statut:"validee",journee_id:"J1"}];
    const days=[{journee_id:"J1",date:"2026-12-22",statut:"cloture"}];
    const pro=[{commande_id:"P1",date_commande:"2026-12-22",statut:"facturee",montant_total_ttc:120}];
    const wix=[{commande_wix_id:"W1",date_commande:"2026-12-22",statut_paiement:"paid",montant_regle_ttc:50}];
    const direct={ready:true,ventes:[{transaction_id:"D1",date_vente:"2026-12-22",user_id:"U_WILL",total_vente_ttc:60}],
      lignes:[{transaction_id:"D1",ligne_id:"L1",sku_id:"VP_50",parfum_code:"VP",parfum_nom:"Vanille",format_cl:50,quantite:1,total_catalogue_ligne_ttc:29.99},
      {transaction_id:"D1",ligne_id:"L2",sku_id:"VB_50",parfum_code:"VB",parfum_nom:"Vanille Bleue",format_cl:50,quantite:1,total_catalogue_ligne_ttc:33.99}],reglements:[{paiement_id:"P1",transaction_id:"D1",montant:60}]};
    const core={transactions:tx,journees:days,ventesLignes:[],catalogue:[],missions:[],missionsStock:[],mouvementsStock:[],frais:[],commandesPro:pro,commandesLignes:[],ventesSiteWix:wix};
    window.LugdurumAPI={getCoreData:async()=>core,getCoreTable:async k=>core[k]||[],getVentesDirectes:async()=>direct,
      getTransactions:async()=>tx,getJournees:async()=>days,getFrais:async()=>[],getMissionsStock:async()=>[],getMissions:async()=>[],
      getVentesLignes:async()=>[],getMouvementsStock:async()=>[],getPendingWritesCount:()=>0};
  `}));
  await page.goto("dashboard.html");
  await expect(page.locator("#dashboardRevenue")).toContainText("260");
  await page.goto("stats-annee.html");
  await expect(page.locator("#yearTotalRevenue")).toContainText("260");
  await page.goto("stats-produits.html");
  await page.locator('[data-sales-channel-filter="DIRECT"]').click();
  await expect(page.locator("#productTotalQty")).toHaveText("2");
  await expect(page.locator("#productTotalRevenue")).toContainText("60");
});

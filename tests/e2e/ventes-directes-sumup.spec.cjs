const {test,expect}=require("@playwright/test");

async function pendingReturn(page) {
  await page.addInitScript(()=>{
    localStorage.setItem("lugdurum_current_user_id","U_WILL");
    if (sessionStorage.getItem("test_sumup_seeded")) return;
    sessionStorage.setItem("test_sumup_seeded","1");
    const tx={transaction_id:"TX_RETURN",source:"VENTE_DIRECTE",user_id:"U_WILL",
      date_heure:"2026-12-22T11:00:00Z",created_at:"2026-12-22T11:00:00Z",updated_at:"2026-12-22T11:00:00Z",
      mode_paiement:"CB",paiement_provider:"SUMUP",sumup_foreign_tx_id:"LUG_TEST",
      total_catalogue_ttc:30,total_encaisse_ttc:30,
      direct_meta:{date:"2026-12-22",paymentDate:"2026-12-22",seller:"U_WILL",actor:"U_WILL",recording:"live"},
      detail_ticket:JSON.stringify([{type:"bottle",sku_id:"VP_50",parfum_code:"VP",parfum_nom:"Vanille",format_cl:50,quantite:1,prix_unitaire_ttc:30}]),
      lignes:[{ligne_id:"L1",transaction_id:"TX_RETURN",sku_id:"VP_50",parfum_code:"VP",parfum_nom:"Vanille",format_cl:50,
        quantite:1,prix_unitaire_ttc:30,total_catalogue_ligne_ttc:30,created_at:"2026-12-22T11:00:00Z"}]};
    localStorage.setItem("lugdurum_pending_sumup_ticket",JSON.stringify({
      foreign_tx_id:"LUG_TEST",sumup_url:"sumupmerchant://payment",transaction:tx,created_at:tx.created_at
    }));
  });
  await page.route("**/lugdurum-api.js*",route=>route.fulfill({contentType:"application/javascript",body:`
    window.__writes=[];
    window.LugdurumAPI={
      getCurrentUserId:()=> "U_WILL",setCurrentUserId(){},
      getVenteRapideData:async()=>({catalogue:[],offresVente:[]}),
      queueVenteDirecte:async(action,payload)=>{window.__writes.push({action,payload});return {queued:true};},
      getPendingWritesCount:()=>1
    };
  `}));
}

test("retour SumUp confirmé conserve une seule vente directe",async({page})=>{
  await pendingReturn(page);
  await page.goto("vente-rapide.html?context=direct&sumup_callback=success&foreign_tx_id=LUG_TEST");
  await expect(page.locator("#sumupConfirmOverlay")).toBeVisible();
  await page.locator("#sumupConfirmSuccessBtn").click();
  await expect(page.locator("#directConfirmation")).toBeVisible();
  const writes=await page.evaluate(()=>window.__writes);
  expect(writes).toHaveLength(1);
  expect(writes[0].action).toBe("saveVenteDirecte");
  expect(writes[0].payload.payments[0]).toMatchObject({provider:"SUMUP",reference:"LUG_TEST",montant:30});
  expect(await page.evaluate(()=>localStorage.getItem("lugdurum_pending_sumup_ticket"))).toBeNull();
});

test("retour SumUp annulé restaure le panier sans créer de vente",async({page})=>{
  await pendingReturn(page);
  await page.goto("vente-rapide.html?context=direct&sumup_callback=failed&foreign_tx_id=LUG_TEST");
  await expect(page.locator("#sumupConfirmOverlay")).toBeVisible();
  await page.locator("#sumupConfirmFailBtn").click();
  expect(await page.evaluate(()=>window.__writes)).toHaveLength(0);
  expect(await page.evaluate(()=>localStorage.getItem("lugdurum_pending_sumup_ticket"))).toBeNull();
  await expect(page.locator("#ticketPanelTotal")).toContainText("30");
});

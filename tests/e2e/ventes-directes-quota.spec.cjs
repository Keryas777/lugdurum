const {test,expect}=require("@playwright/test");

test("quota local saturé : panier conservé et aucune confirmation mensongère",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("lugdurum_current_user_id","U_WILL"));
  await page.route("https://script.google.com/**",async route=>{
    const url=new URL(route.request().url()), action=url.searchParams.get("action"), cb=url.searchParams.get("callback");
    if (route.request().method()!=="GET") return route.abort();
    const data=action==="getCoreData" ? {
      catalogue:[{sku_id:"VP_50",parfum_code:"VP",parfum_nom:"Vanille",format_cl:50,gamme_tarif:"standard",vendable_seul:true,actif:true,visible_webapp:true}],
      offresVente:[{offre_id:"B50",type_offre:"bouteille",format_cl:50,gamme_tarif:"standard",prix_ttc:30,prix_ht:30,actif:true}]
    } : action==="ping" ? {capabilities:{mixed_payment:true}} : [];
    return route.fulfill({contentType:"application/javascript",body:cb+"("+JSON.stringify({ok:true,data})+");"});
  });
  await page.goto("vente-rapide.html?context=direct");
  await page.locator('.productBtn[data-sku="VP_50"]').click();
  await page.locator("#directRecording").selectOption("unpaid");
  await page.evaluate(()=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value) {
      if (key==="lugdurum_pending_writes") throw new DOMException("Quota exceeded","QuotaExceededError");
      return set.call(this,key,value);
    };
  });
  await page.locator("#saveTicketBtn").click();
  await expect(page.locator("#saveStatus")).toContainText("Enregistrement incertain");
  await expect(page.locator("#directConfirmation")).toBeHidden();
  await expect(page.locator("#ticketPanelTotal")).toContainText("30");
  expect(await page.evaluate(()=>localStorage.getItem("lugdurum_direct_draft_v1"))).toBeTruthy();
});

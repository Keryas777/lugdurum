const { test, expect } = require('@playwright/test');
const data = {
  missions:[{mission_id:'E1',type_evenement:'MARCHE_DE_NOEL',type_evenement_label:'Marché de Noël'},{mission_id:'E2',type_evenement:'FOIRE',type_evenement_label:'Foire'}],
  journees:[{journee_id:'J1',mission_id:'E1',date:'2026-12-13'},{journee_id:'J2',mission_id:'E2',date:'2026-12-13'}],
  transactions:[
    ['A','J1','2026-12-13T15:10:00Z',20,'validee'],
    ['B','J1','2026-12-13T16:30:00Z',40,'validee'],
    ['C','J1','2026-12-13T16:50:00Z',10,'annulee'],
    ['D','J2','2026-12-13T16:10:00Z',80,'validee']
  ].map(([transaction_id,journee_id,date_heure,total_encaisse_ttc,statut])=>({transaction_id,journee_id,date_heure,total_encaisse_ttc,statut,paiement_statut:'PAYE',source:'SUMUP'}))
};
test('graphique vertical, filtres, deux bornes sans tiret et détail au toucher',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.route('**/lugdurum-api.js*',route=>route.fulfill({contentType:'application/javascript',body:'window.LugdurumAPI={getCoreData:async()=>('+JSON.stringify(data)+')};'}));
  await page.goto('stats-horaires.html');
  await expect(page.locator('#hoursStatus')).toContainText('3 transactions');
  await page.getByRole('button',{name:'Noël 2026'}).click();
  await expect(page.locator('#hoursStatus')).toContainText('2 transactions');
  await expect(page.locator('#hoursTotal')).toHaveText(/60,00/);
  const bars=page.locator('#hoursChart .hoursBar');
  await expect(bars).toHaveCount(2);
  await expect(bars.nth(1).locator('text').nth(0)).toHaveText('17h');
  await expect(bars.nth(1).locator('text').nth(1)).toHaveText('18h');
  await expect(bars.nth(1).locator('.hoursRect')).toHaveAttribute('fill','#3f6f4f');
  await bars.nth(1).click();
  await expect(page.locator('#hoursDetail')).toContainText('40,00');
  await page.getByRole('button',{name:'Transactions',exact:true}).click();
  await expect(page.locator('#hoursTotal')).toHaveText('2');
  await page.locator('#hoursFrom').fill('2026-12-14');
  await expect(page.locator('#hoursPanel')).toBeHidden();
  await page.locator('#hoursTo').fill('2026-12-15');
  await expect(page.locator('#hoursChart')).toContainText('Aucune vente horodatée');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
});
test('affiche une erreur explicite sans inventer des ventes si l’API échoue',async({page})=>{
  await page.route('**/lugdurum-api.js*',route=>route.fulfill({contentType:'application/javascript',body:'window.LugdurumAPI={getCoreData:async()=>{throw Error("offline")}};'}));
  await page.goto('stats-horaires.html');
  await expect(page.locator('#hoursStatus')).toContainText('Historique complet indisponible');
  await expect(page.locator('#hoursPanel')).toBeHidden();
});

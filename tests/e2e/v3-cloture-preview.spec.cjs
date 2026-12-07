const { test, expect } = require('@playwright/test');
const workerOrigin='https://lugdurum-api-v3-dev.lugdurum-v3-test.workers.dev';
const appOrigin='http://127.0.0.1:4173';
const userId='TEST_USER_CLOSURE_PREVIEW',dayId='TEST_DAY_CLOSURE_PREVIEW',nextDayId='TEST_DAY_CLOSURE_NEXT';
const eventId='TEST_EVENT_CLOSURE_PREVIEW',nextEventId='TEST_EVENT_CLOSURE_NEXT',stockId='TEST_STOCK_CLOSURE_PREVIEW',skuId='TEST_SKU_OC_50';
const accessKey='C'.repeat(43),accessToken='synthetic.closure.signature';

test('clôture V3 calcule le stock partagé et reste en file IndexedDB sans POST',async({page})=>{
  const calls=[],cors={'access-control-allow-origin':appOrigin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type','access-control-max-age':'600',vary:'Origin'};
  await page.route('**/*',async route=>{const origin=new URL(route.request().url()).origin;if(origin!==appOrigin&&origin!==workerOrigin){await route.abort('blockedbyclient');return;}await route.fallback();});
  await page.route(workerOrigin+'/**',async route=>{
    const req=route.request(),url=new URL(req.url());if(req.method()==='OPTIONS'){await route.fulfill({status:204,headers:cors});return;}
    calls.push({method:req.method(),pathname:url.pathname});
    if(url.pathname==='/api/v3/auth/login'){expect(JSON.parse(req.postData()||'{}')).toEqual({user_id:userId,access_key:accessKey});await route.fulfill({status:200,headers:{...cors,'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify({ok:true,access_token:accessToken,token_type:'Bearer',expires_at:new Date(Date.now()+3600000).toISOString(),authenticated_user:{user_id:userId,nom:'Clôture test',role:'vendeur'}})});return;}
    if(url.pathname==='/api/v3/cloture-data'){expect(req.method()).toBe('GET');expect(req.headers().authorization).toBe('Bearer '+accessToken);expect(url.searchParams.get('journee_id')).toBe(dayId);expect(url.searchParams.get('stock_mission_id')).toBe(stockId);
      await route.fulfill({status:200,headers:{...cors,'content-type':'application/json','cache-control':'private, no-store'},body:JSON.stringify({
        ok:true,api_mode:'getClotureData',journee_id:dayId,stock_mission_id:stockId,
        missions:[{mission_id:eventId,nom:'Marché de test'}],
        missionsStock:[{mission_id:stockId,nom:'Stock partagé test',statut:'pret',ca_total_ttc:'100.00',total_frais_ttc:'20.00',_server_revision:4}],
        journees:[{journee_id:dayId,mission_id:eventId,stock_mission_id:stockId,date:'2026-12-06',jour_label:'J1',statut:'en_cours',_server_revision:2},{journee_id:nextDayId,mission_id:nextEventId,stock_mission_id:stockId,date:'2026-12-07',jour_label:'J2',statut:'en_cours',_server_revision:3}],
        transactions:[{transaction_id:'TEST_TX_CLOSURE_1',journee_id:dayId,statut:'valide',paiement_statut:'paye',mode_paiement:'ESP',total_encaisse_ttc:'18.00',lignes:[],detail_ticket:[{type:'bottle',sku_id:skuId,parfum_code:'OC',parfum_nom:'Orange Cannelle',format_cl:50,quantite:2}]}],
        ventesLignes:[],frais:[{frais_id:'TEST_FEE_CLOSURE_1',journee_id:dayId,stock_mission_id:stockId,montant_ttc:'3.50',statut:'valide'}],
        mouvementsStock:[{mouvement_stock_id:'TEST_PREP_CLOSURE_1',mission_id:eventId,stock_mission_id:stockId,journee_id:dayId,type_mouvement:'PREPARATION',sku_id:skuId,parfum_code:'OC',parfum_nom:'Orange Cannelle',format_cl:50,quantite:6,statut:'valide'}],clotures:[{salon_id:dayId,journee_id:dayId,cloture_id:'TEST_CLOSURE_OLD',statut:'brouillon',ca_total_ttc:'8.00',total_frais_ttc:'1.00',stock_lignes:[],_server_revision:1}]
      })});return;}
    await route.fulfill({status:404,headers:{...cors,'content-type':'application/json'},body:'{"ok":false,"error":"not_found"}'});
  });
  await page.goto('cloture-v3.html?backend=v3&journee_id='+dayId+'&mission_id='+eventId+'&stock_mission_id='+stockId+'&user_id='+userId);
  await expect(page.locator('#v3AuthPanel')).toBeVisible();await page.locator('#v3AuthUserId').fill(userId);await page.locator('#v3AuthAccessKey').fill(accessKey);await page.locator('#v3AuthSubmit').click();
  await expect(page.locator('#v3ClosureTitle')).toHaveText('Marché de test');await expect(page.locator('#v3ClosureRevenue')).toContainText('18,00');await expect(page.locator('#v3ClosureFees')).toContainText('3,50');
  const product=page.locator('#v3ClosureRows tr[data-sku="'+skuId+'"]');await expect(product).toContainText('6');await expect(product).toContainText('2');await expect(product).toContainText('4');
  await page.locator('#v3ClosureRows input[data-count-sku="'+skuId+'"]').fill('3');await page.locator('#v3ClosureSave').click();await expect(page.locator('#v3ClosureStatus')).toContainText('non confirmée dans D1');await expect(page.locator('#v3ClosureSave')).toBeDisabled();
  const stored=await page.evaluate(async()=>{const db=window.LugdurumStorageV3.create();const [closures,movements,days,missions,operations]=await Promise.all([db.getAll('clotures_journees'),db.getAll('mouvements_stock'),db.getAll('journees_vente'),db.getAll('missions_stock'),db.getAll('pending_operations')]);return{closures,movements,days,missions,operations,localKeys:Object.keys(localStorage)};});
  expect(stored.closures).toHaveLength(1);expect(stored.closures[0]).toMatchObject({salon_id:dayId,cloture_id:'TEST_CLOSURE_OLD',statut:'cloturee',total_reel:'18.00',total_tickets_calcule:'18.00',total_frais_ttc:'3.50'});
  expect(stored.closures[0].stock_lignes.find(x=>x.sku_id===skuId)).toMatchObject({stock_initial:6,quantite_vendue:2,stock_theorique:4,stock_compte:3,ecart:-1});
  expect(stored.movements.find(x=>x.type_mouvement==='CLOTURE_COMPTE')).toMatchObject({mission_id:eventId,stock_mission_id:stockId,journee_id:dayId,quantite:3,ecart:-1});
  expect(stored.days.find(x=>x.journee_id===dayId)).toMatchObject({mission_id:eventId,stock_mission_id:stockId,statut:'cloture',cloture_id:'TEST_CLOSURE_OLD'});
  expect(stored.missions[0]).toMatchObject({mission_id:stockId,statut:'en_cours',ca_total_ttc:'110.00',total_frais_ttc:'22.50',stock_initial_total:6,stock_vendu_total:2,stock_theorique_total:4,stock_compte_total:3,stock_ecart_total:-1});expect(stored.operations).toHaveLength(1);expect(stored.operations[0]).toMatchObject({type:'closure.save',state:'pending'});expect(stored.localKeys).toEqual([]);
  expect(calls.some(x=>x.pathname==='/api/v3/sync/closures'||(x.method==='POST'&&x.pathname!=='/api/v3/auth/login'))).toBe(false);
  await page.reload();await page.locator('#v3AuthUserId').fill(userId);await page.locator('#v3AuthAccessKey').fill(accessKey);await page.locator('#v3AuthSubmit').click();
  await expect(page.locator('#v3ClosureRows input[data-count-sku="'+skuId+'"]')).toHaveValue('3');await expect(page.locator('#v3ClosureRows input[data-count-sku="'+skuId+'"]')).toBeDisabled();await expect(page.locator('#v3ClosureStatus')).toContainText('non confirmée dans D1');
  expect(calls.some(x=>x.pathname==='/api/v3/sync/closures')).toBe(false);
});

test('clôture V3 relit son cache IndexedDB hors ligne sans croiser les utilisateurs ni les opérations pendantes',async({page})=>{
  const calls=[],otherUser='TEST_USER_CLOSURE_OTHER',otherKey='D'.repeat(43),keys={[userId]:accessKey,[otherUser]:otherKey},tokens=new Map(),day='TEST_DAY_CLOSURE_OFFLINE',event='TEST_EVENT_CLOSURE_OFFLINE',stock='TEST_STOCK_CLOSURE_OFFLINE',sku='TEST_SKU_OC_50';
  const cors={'access-control-allow-origin':appOrigin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type','access-control-max-age':'600',vary:'Origin'};let online=true;
  await page.route('**/*',async route=>{const origin=new URL(route.request().url()).origin;if(origin!==appOrigin&&origin!==workerOrigin){await route.abort('blockedbyclient');return;}await route.fallback();});
  await page.route(workerOrigin+'/**',async route=>{
    const req=route.request(),url=new URL(req.url());if(req.method()==='OPTIONS'){await route.fulfill({status:204,headers:cors});return;}calls.push({method:req.method(),pathname:url.pathname});
    if(url.pathname==='/api/v3/auth/login'){const body=JSON.parse(req.postData()||'{}');expect(keys[body.user_id]).toBe(body.access_key);const token='synthetic.offline.'+body.user_id;tokens.set(body.user_id,token);await route.fulfill({status:200,headers:{...cors,'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify({ok:true,access_token:token,token_type:'Bearer',expires_at:new Date(Date.now()+3600000).toISOString(),authenticated_user:{user_id:body.user_id,nom:'Test cache',role:'vendeur'}})});return;}
    if(url.pathname==='/api/v3/cloture-data'){if(!online){await route.abort('internetdisconnected');return;}const token=String(req.headers().authorization||'').replace(/^Bearer\s+/i,'');expect([...tokens.values()]).toContain(token);expect(url.searchParams.get('journee_id')).toBe(day);expect(url.searchParams.get('stock_mission_id')).toBe(stock);await route.fulfill({status:200,headers:{...cors,'content-type':'application/json','cache-control':'private, no-store'},body:JSON.stringify({ok:true,api_mode:'getClotureData',journee_id:day,stock_mission_id:stock,missions:[{mission_id:event,nom:'Clôture cache test'}],missionsStock:[{mission_id:stock,nom:'Stock cache test',statut:'en_cours',ca_total_ttc:'8.00',total_frais_ttc:'0.00',_server_revision:1}],journees:[{journee_id:day,mission_id:event,stock_mission_id:stock,date:'2026-12-07',statut:'en_cours',_server_revision:1}],transactions:[{transaction_id:'TEST_TX_CLOSURE_OFFLINE',journee_id:day,statut:'valide',paiement_statut:'paye',mode_paiement:'ESP',total_encaisse_ttc:'8.00',lignes:[],detail_ticket:[{type:'bottle',sku_id:sku,parfum_code:'OC',parfum_nom:'Orange Cannelle',format_cl:50,quantite:1}]}],ventesLignes:[],frais:[],mouvementsStock:[{mouvement_stock_id:'TEST_PREP_CLOSURE_OFFLINE',mission_id:event,stock_mission_id:stock,journee_id:day,type_mouvement:'PREPARATION',sku_id:sku,parfum_code:'OC',parfum_nom:'Orange Cannelle',format_cl:50,quantite:2,statut:'valide'}],clotures:[]})});return;}
    await route.fulfill({status:404,headers:{...cors,'content-type':'application/json'},body:'{"ok":false,"error":"not_found"}'});
  });
  const login=async(uid,key)=>{await page.locator('#v3AuthUserId').fill(uid);await page.locator('#v3AuthAccessKey').fill(key);await page.locator('#v3AuthSubmit').click();};
  const logout=async()=>{await page.evaluate(()=>window.LugdurumV3Auth.logout());await expect(page.locator('#v3AuthPanel')).toBeVisible();};
  await page.goto('cloture-v3.html?backend=v3&journee_id='+day+'&mission_id='+event+'&stock_mission_id='+stock);await expect(page.locator('#v3AuthPanel')).toBeVisible();await login(userId,accessKey);await expect(page.locator('#v3ClosureTitle')).toHaveText('Clôture cache test');
  online=false;await logout();await login(otherUser,otherKey);await expect(page.locator('#v3ClosureApp')).toBeHidden();await expect(page.locator('#v3ClosureStatus')).toContainText('Aucun cache de clôture disponible');
  await logout();await login(userId,accessKey);await expect(page.locator('#v3ClosureTitle')).toHaveText('Clôture cache test');await expect(page.locator('#v3ClosureStatus')).toContainText('Worker indisponible');
  await page.evaluate(async({userId,day,stock})=>{const db=window.LugdurumStorageV3.create();await db.enqueueOperation({operation_id:'TEST_PENDING_SALE_CLOSURE',type:'sale.create',user_id:userId,state:'pending',payload:{transaction:{transaction_id:'TEST_TX_PENDING_CLOSURE',journee_id:day,stock_mission_id:stock}},created_at:new Date().toISOString()});}, {userId,day,stock});
  await logout();await login(userId,accessKey);await expect(page.locator('#v3ClosureStatus')).toContainText('opération(s) locale(s)');await expect(page.locator('#v3ClosureSave')).toBeDisabled();
  await page.evaluate(async()=>window.LugdurumStorageV3.create().updateOperation('TEST_PENDING_SALE_CLOSURE',{state:'confirmed'}));await logout();await login(userId,accessKey);await expect(page.locator('#v3ClosureStatus')).toContainText('Worker indisponible');await expect(page.locator('#v3ClosureSave')).toBeEnabled();
  await page.locator('#v3ClosureRows input[data-count-sku="'+sku+'"]').fill('1');await page.locator('#v3ClosureSave').click();await expect(page.locator('#v3ClosureStatus')).toContainText('non confirmée dans D1');
  const stored=await page.evaluate(async()=>{const db=window.LugdurumStorageV3.create();const [meta,closures,operations]=await Promise.all([db.getAll('sync_meta'),db.getAll('clotures_journees'),db.getAll('pending_operations')]);return{meta,closures,operations,localKeys:Object.keys(localStorage)};});
  expect(stored.meta.some(x=>x.key.startsWith('v3:cloture-cache:')&&x.value.user_id===userId&&x.value.journee_id===day&&x.value.stock_mission_id===stock)).toBe(true);expect(stored.closures).toHaveLength(1);expect(stored.operations.some(x=>x.type==='closure.save'&&x.user_id===userId&&x.state==='pending')).toBe(true);expect(stored.localKeys).toEqual([]);
  expect(calls.some(x=>x.method==='POST'&&x.pathname!=='/api/v3/auth/login')).toBe(false);
});
test.describe('Clôture V3 — shell PWA hors ligne',()=>{
  test.use({serviceWorkers:'allow'});
  test('clôture V3 reprend le cache et la file locale après rechargement hors ligne',async({page})=>{
  let offline=false;const calls=[],offlineCalls=[];
  const cors={'access-control-allow-origin':appOrigin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type','access-control-max-age':'600',vary:'Origin'};
  await page.route('**/*',async route=>{const origin=new URL(route.request().url()).origin;if(origin!==appOrigin&&origin!==workerOrigin){await route.abort('blockedbyclient');return;}await route.fallback();});
  await page.route(workerOrigin+'/**',async route=>{
    const req=route.request(),url=new URL(req.url());if(req.method()==='OPTIONS'){await route.fulfill({status:204,headers:cors});return;}
    if(offline){offlineCalls.push({method:req.method(),pathname:url.pathname});await route.abort('internetdisconnected');return;}
    calls.push({method:req.method(),pathname:url.pathname});
    if(url.pathname==='/api/v3/auth/login'){await route.fulfill({status:200,headers:{...cors,'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify({ok:true,access_token:accessToken,token_type:'Bearer',expires_at:new Date(Date.now()+3600000).toISOString(),authenticated_user:{user_id:userId,nom:'Clôture test',role:'vendeur'}})});return;}
    if(url.pathname==='/api/v3/cloture-data'){expect(req.method()).toBe('GET');await route.fulfill({status:200,headers:{...cors,'content-type':'application/json','cache-control':'private, no-store'},body:JSON.stringify({ok:true,api_mode:'getClotureData',journee_id:dayId,stock_mission_id:stockId,missions:[{mission_id:eventId,nom:'Marché hors ligne'}],missionsStock:[{mission_id:stockId,nom:'Stock partagé',statut:'pret',ca_total_ttc:'0.00',total_frais_ttc:'0.00',_server_revision:1}],journees:[{journee_id:dayId,mission_id:eventId,stock_mission_id:stockId,date:'2026-12-06',statut:'en_cours',_server_revision:1}],transactions:[],ventesLignes:[],frais:[],mouvementsStock:[{mouvement_stock_id:'TEST_PREP_OFFLINE',mission_id:eventId,stock_mission_id:stockId,journee_id:dayId,type_mouvement:'PREPARATION',sku_id:skuId,parfum_code:'OC',parfum_nom:'Orange Cannelle',format_cl:50,quantite:4,statut:'valide'}],clotures:[]})});return;}
    await route.fulfill({status:404,headers:{...cors,'content-type':'application/json'},body:'{"ok":false,"error":"not_found"}'});
  });
  await page.goto('cloture-v3.html?backend=v3&journee_id='+dayId+'&mission_id='+eventId+'&stock_mission_id='+stockId+'&user_id='+userId);
  await expect(page.locator('#v3AuthPanel')).toBeVisible();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
  const precachedShell = await page.evaluate(async () => {
    const cache = await caches.open('lugdurum-cache-v3-closure-v1');
    const urls = await cache.keys();
    const paths = new Set(urls.map((request) => new URL(request.url).pathname));
    return [
      'cloture-v3.html',
      'style.css',
      'vente-rapide-v3.css',
      'cloture-v3.css',
      'manifest.webmanifest',
      'assets/icons/icon-180.png',
      'lugdurum-storage-v3.js',
      'lugdurum-v3-auth.js',
      'lugdurum-api.js',
      'lugdurum-payment.js',
      'cloture-v3.js'
    ].every((path) => paths.has(new URL(path, location.href).pathname));
  });
  expect(precachedShell).toBe(true);
  await page.locator('#v3AuthUserId').fill(userId);await page.locator('#v3AuthAccessKey').fill(accessKey);await page.locator('#v3AuthSubmit').click();
  await expect.poll(() => calls.filter(x=>x.pathname==='/api/v3/auth/login').length).toBe(1);
  await expect.poll(() => calls.filter(x=>x.pathname==='/api/v3/cloture-data').length).toBe(1);
  await expect(page.locator('#v3ClosureTitle')).toHaveText('Marché hors ligne');
  await page.addInitScript(()=>Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false}));
  offline=true;
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator('#v3AuthOffline')).toBeVisible();
  await page.locator('#v3AuthOffline').click();
  await expect(page.locator('#v3AuthSession')).toContainText('Mode hors ligne');
  await expect(page.locator('#v3ClosureTitle')).toHaveText('Marché hors ligne');
  await expect(page.locator('#v3ClosureRows tr[data-sku="'+skuId+'"]')).toContainText('4');
  expect(calls.filter(x=>x.pathname==='/api/v3/cloture-data')).toHaveLength(1);
  expect(offlineCalls).toHaveLength(0);
  const persisted=await page.evaluate(async()=>{const db=window.LugdurumStorageV3.create();const entries=await db.getAll('sync_meta');return JSON.stringify(entries);});
  expect(persisted).not.toContain(accessToken);expect(persisted).not.toContain(accessKey);
  await page.locator('#v3ClosureRows input[data-count-sku="'+skuId+'"]').fill('3');
  await page.locator('#v3ClosureSave').click();
  await expect(page.locator('#v3ClosureStatus')).toContainText('non confirmée dans D1');
  const posts=calls.filter(x=>x.method==='POST');expect(posts).toHaveLength(1);expect(posts[0].pathname).toBe('/api/v3/auth/login');
  });
});

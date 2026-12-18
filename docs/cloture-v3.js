(() => {
"use strict";
const params = new URLSearchParams(window.location.search || "");
const config = window.LugdurumV3Config || {};
const enabled = config.environment === "development" && config.modules?.closure === "v3" &&
  params.get("backend") === "v3" && (window.LugdurumV3PreprodHost === true || ["localhost","127.0.0.1"].includes(String(window.location.hostname || "").toLowerCase()));
const state = { data:null, day:null, stock:null, transactions:[], fees:[], rows:[], payments:[],
  closure:null, pending:null, blockingOperations:[], isServerClosed:false, hasOpening:false, busy:false, user:null };
const qs = (s) => document.querySelector(s);
const text = (s,v) => { const e=qs(s); if(e)e.textContent=String(v ?? ""); };
const normalize = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
const number = (v,d=0) => { if(typeof v==="number")return Number.isFinite(v)?v:d; const s=String(v??"").trim().replace(/\s/g,"").replace(",","."); if(!s)return d; const n=Number(s); return Number.isFinite(n)?n:d; };
const cents = (v) => Math.round(number(v)*100);
const money = (v) => new Intl.NumberFormat("fr-FR",{style:"currency",currency:"EUR"}).format((Number(v)||0)/100);
const amount = (v) => ((Number(v)||0)/100).toFixed(2);
const rows = (a) => Array.isArray(a)?a.filter(x=>x&&typeof x==="object"&&!Array.isArray(x)):[];
const arr = (v) => { if(Array.isArray(v))return v; if(typeof v==="string"&&v.trim()){try{const x=JSON.parse(v);return Array.isArray(x)?x:[];}catch{}} return []; };
const canceled = (x) => ["annule","annulee","refuse","refusee","rembourse","remboursee"].includes(normalize(x?.statut||x?.paiement_statut));
const invalidSale = (x) => [normalize(x?.statut),normalize(x?.paiement_statut)].some(s=>["annul","refus","rembours","attente","partiellement_paye","lance"].some(t=>s.includes(t)));
const eventId = (d) => String(d?.mission_id||d?.evenement_id||d?.mission_vente_id||"").trim();
const sku = (x) => String(x?.sku_id||x?.sku||"").trim();
const qty = (x) => number(x?.quantite,number(x?.qty,number(x?.quantity,0)));
const movementQty = (x) => number(x?.quantite,number(x?.quantite_preparee,number(x?.stock_initial,number(x?.quantity,number(x?.qty,0)))));
const getStorage = () => window.LugdurumStorageV3?.create?.();
const setStatus = (msg,error=false) => {const e=qs("#v3ClosureStatus");if(e){e.textContent=String(msg||"");e.classList.toggle("error",!!error);}};

function soldMap(data,transactions) {
  const linesById=new Map();
  rows(data.ventesLignes).filter(x=>!canceled(x)).forEach(line=>{const id=String(line.transaction_id||"").trim();if(!id)return;if(!linesById.has(id))linesById.set(id,[]);linesById.get(id).push(line);});
  const map=new Map();
  const add=(line)=>{const id=sku(line);if(!id)return;const item=map.get(id)||{sku_id:id,parfum_code:String(line.parfum_code||line.code||id.split("_")[0]||"").toUpperCase(),parfum_nom:String(line.parfum_nom||line.nom||line.name||line.parfum_code||id.split("_")[0]||"Produit").trim(),format_cl:number(line.format_cl,number(id.split("_")[1],0)),quantite_vendue:0};item.quantite_vendue+=qty(line);map.set(id,item);};
  for(const tx of transactions){const id=String(tx.transaction_id||tx.id||"").trim(), detailed=linesById.get(id)||[];if(detailed.length){detailed.forEach(add);continue;}let detail=Array.isArray(tx.lignes)&&tx.lignes.length?tx.lignes:arr(tx.detail_ticket);for(const item of detail){if(!item||typeof item!=="object"||Array.isArray(item))continue;const type=normalize(item.type);if(type==="bottle"||type==="bouteille"){add(item);continue;}if(type==="box"||type==="coffret"){if(Array.isArray(item.composition))item.composition.forEach(p=>add({...p,quantite:1}));continue;}if(sku(item)&&qty(item))add(item);}}
  return map;
}

function buildStock(data,day,stock,transactions) {
  const dayId=String(day.journee_id||""),stockId=String(stock.mission_id||"");
  const moves=rows(data.mouvementsStock).filter(x=>!canceled(x));
  const matches=x=>String(x.stock_mission_id||x.mission_id||"").trim()===stockId;
  const reports=moves.filter(x=>matches(x)&&["REPORT_CLOTURE","REPORT","STOCK_REPORT"].includes(String(x.type_mouvement||x.type||"").toUpperCase())&&(String(x.to_journee_id||x.journee_destination_id||"")===dayId||String(x.journee_id||"")===dayId));
  const prep=moves.filter(x=>matches(x)&&String(x.type_mouvement||x.type||"").toUpperCase()==="PREPARATION"&&(!String(x.journee_id||"").trim()||String(x.journee_id||"")===dayId));
  const reappro=moves.filter(x=>matches(x)&&["REAPPRO","REAPPROVISIONNEMENT"].includes(String(x.type_mouvement||x.type||"").toUpperCase())&&(!String(x.journee_id||"").trim()||String(x.journee_id||"")===dayId));
  const base=new Map();
  const add=(x,field)=>{const id=sku(x);if(!id)return;const item=base.get(id)||{sku_id:id,parfum_code:String(x.parfum_code||x.code||id.split("_")[0]||"").toUpperCase(),parfum_nom:String(x.parfum_nom||x.nom||x.name||x.parfum_code||id.split("_")[0]||"Produit").trim(),format_cl:number(x.format_cl,number(id.split("_")[1],0)),ordre_affichage:number(x.ordre_affichage,9999),stock_initial:0,reappro:0};item[field]+=movementQty(x);item.ordre_affichage=Math.min(item.ordre_affichage,number(x.ordre_affichage,item.ordre_affichage));base.set(id,item);};
  const opening=reports.length?reports:prep;opening.forEach(x=>add(x,"stock_initial"));reappro.forEach(x=>add(x,"reappro"));
  const sold=soldMap(data,transactions), merged=new Map();
  base.forEach((x,id)=>merged.set(id,{...x,quantite_vendue:sold.get(id)?.quantite_vendue||0}));
  sold.forEach((x,id)=>{if(!merged.has(id))merged.set(id,{...x,ordre_affichage:9999,stock_initial:0,reappro:0});});
  return {rows:[...merged.values()].map(x=>({...x,stock_theorique:x.stock_initial+x.reappro-x.quantite_vendue})).sort((a,b)=>b.format_cl-a.format_cl||a.ordre_affichage-b.ordre_affichage||String(a.parfum_code).localeCompare(String(b.parfum_code))),hasOpening:opening.length>0||reappro.length>0};
}

function payments(transactions) {
  const m=new Map(), add=(key,label,value)=>{if(value<=0)return;const x=m.get(key)||{key,label,total_cents:0,count:0};x.total_cents+=value;x.count++;m.set(key,x);};
  for(const tx of transactions){const total=cents(tx.total_encaisse_ttc??tx.total_encaisse??tx.total_catalogue_ttc??0),mode=String(tx.mode_paiement||tx.paiement_provider||tx.source||"MANUEL").trim().toUpperCase();if(mode==="MIXTE"&&window.LugdurumPayment?.getBreakdown){const b=window.LugdurumPayment.getBreakdown(tx);[["ESP","Espèces",b.ESP],["CB","Carte bancaire",b.CB],["CHQ","Chèque",b.CHQ]].forEach(x=>add(x[0],x[1],Number(x[2])||0));}else{const key=["ESP","ESPECES","WEBAPP_ESPECES"].includes(mode)?"ESP":["CB","SUMUP","WEBAPP_CB_MANUEL","EXTERNE","CB_EXT"].includes(mode)?"CB":["CHQ","CHEQUE","WEBAPP_CHEQUE"].includes(mode)?"CHQ":"AUTRE";add(key,{ESP:"Espèces",CB:"Carte bancaire",CHQ:"Chèque",AUTRE:"Autre paiement"}[key],total);}}
  return [...m.values()];
}
function feesFor(data,day){const d=String(day.journee_id||"").trim(),s=String(day.stock_mission_id||"").trim(),e=eventId(day);return rows(data.frais).filter(x=>{if(canceled(x))return false;const fd=String(x.journee_id||"").trim(),fs=String(x.stock_mission_id||"").trim(),fe=String(x.mission_id||x.evenement_id||"").trim();if(fd&&fd!==d)return false;if(fs)return fs===s;if(fd)return true;return Boolean(fe&&(fe===e||fe===s));});}
function countValues(){const m=new Map();document.querySelectorAll("#v3ClosureRows [data-count-sku]").forEach(x=>{const v=String(x.value||"").trim();if(v!=="")m.set(x.dataset.countSku,Number(v));});return m;}
function updateStockTotals(){const counts=countValues();let total=0,gap=0,n=0;state.rows.forEach(x=>{if(!counts.has(x.sku_id))return;total+=counts.get(x.sku_id);gap+=counts.get(x.sku_id)-x.stock_theorique;n++;});text("#v3ClosureCounted",n?total+" bouteille(s)":"Non saisi");text("#v3ClosureGap",n?(gap>0?"+":"")+gap+" bouteille(s)":"Non calculé");}

function renderRows(){
  const body=qs("#v3ClosureRows");body.textContent="";
  if(!state.rows.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=5;td.textContent="Aucune ligne de stock disponible.";tr.append(td);body.append(tr);return;}
  const oldLines=arr(state.pending?.payload?.cloture?.stock_lignes??state.closure?.stock_lignes),old=new Map(oldLines.map(x=>[String(x.sku_id||""),x]));
  const closureId=String(state.pending?.payload?.cloture?.cloture_id||state.closure?.cloture_id||"");
  const moves=rows(state.data.mouvementsStock).filter(x=>!canceled(x)&&String(x.type_mouvement||x.type||"").toUpperCase()==="CLOTURE_COMPTE"&&String(x.stock_mission_id||x.mission_id||"")===String(state.stock.mission_id||"")&&String(x.journee_id||"")===String(state.day.journee_id||"")&&(!closureId||String(x.source_id||"")===closureId));
  const moveCounts=new Map(moves.map(x=>[sku(x),movementQty(x)]));
  state.rows.forEach(x=>{const tr=document.createElement("tr");tr.dataset.sku=x.sku_id;const name=document.createElement("td");name.textContent=String(x.parfum_nom||x.parfum_code||x.sku_id);const small=document.createElement("small");small.textContent=String(x.format_cl||"—")+" cL · "+x.sku_id;name.append(small);tr.append(name);[String(x.stock_initial+x.reappro),String(x.quantite_vendue),String(x.stock_theorique)].forEach(v=>{const td=document.createElement("td");td.textContent=v;tr.append(td);});const td=document.createElement("td"),input=document.createElement("input");input.type="number";input.min="0";input.step="1";input.inputMode="numeric";input.dataset.countSku=x.sku_id;input.setAttribute("aria-label","Stock compté "+String(x.parfum_nom||x.sku_id));const oldLine=old.get(x.sku_id),v=oldLine&&oldLine.stock_compte!==""&&oldLine.stock_compte!=null?oldLine.stock_compte:moveCounts.get(x.sku_id);if(v!==undefined&&v!==null&&v!=="")input.value=String(v);input.disabled=Boolean(state.pending||state.isServerClosed);input.addEventListener("input",updateStockTotals);td.append(input);tr.append(td);body.append(tr);});
  updateStockTotals();
}

function render(){
  const d=state.data,day=state.day,stock=state.stock,eid=eventId(day),event=rows(d.missions).find(x=>String(x.mission_id||"")===eid);
  text("#v3ClosureTitle",String(event?.nom||event?.libelle||day.jour_label||"Journée de vente"));
  text("#v3ClosureContextMeta",(String(day.date||"").slice(0,10)||"Date non renseignée")+" · "+String(stock.nom||stock.libelle||stock.mission_id)+" · évènement "+eid+" · journée "+day.journee_id);
  state.transactions=rows(d.transactions).filter(x=>String(x.journee_id||"")===String(day.journee_id||"")&&!invalidSale(x));
  state.fees=feesFor(d,day);
  const stockResult=buildStock(d,day,stock,state.transactions);state.rows=stockResult.rows;state.hasOpening=stockResult.hasOpening;
  state.payments=payments(state.transactions);
  const revenue=state.transactions.reduce((a,x)=>a+cents(x.total_encaisse_ttc??x.total_encaisse??x.total_catalogue_ttc??0),0);
  const feeTotal=state.fees.reduce((a,x)=>a+cents(x.montant_ttc??x.montant??x.prix??0),0);
  text("#v3ClosureRevenue",money(revenue));text("#v3ClosureTickets",String(state.transactions.length));text("#v3ClosureFees",money(feeTotal));
  text("#v3ClosurePayments",state.payments.length?state.payments.map(x=>x.label+" "+money(x.total_cents)).join(" · "):"Aucun paiement");
  const warning=qs("#v3ClosureStockWarning");warning.hidden=state.hasOpening;warning.textContent=state.hasOpening?"":"Aucun mouvement de préparation, report ou réapprovisionnement n’a été trouvé pour cette journée. Le stock initial n’est pas vérifiable; la clôture locale est bloquée.";
  state.isServerClosed=["cloture","cloturee","fermee"].includes(normalize(state.closure?.statut||day.statut));
  qs("#v3ClosureSave").disabled=Boolean(state.pending||state.isServerClosed||!state.hasOpening||state.busy||state.blockingOperations.length);qs("#v3ClosureNote").disabled=Boolean(state.pending||state.isServerClosed);
  renderRows();
  if(state.pending)setStatus("Clôture conservée dans IndexedDB · en attente du serveur · non confirmée dans D1.");
  else if(state.isServerClosed)setStatus("Cette journée possède déjà une clôture côté Worker. La prévisualisation reste en lecture seule.");
  else if(!state.hasOpening)setStatus("La préparation ou le report du stock manque; vérifie la mission.",true);
  else if(state.blockingOperations.length)setStatus(state.blockingOperations.length+" opération(s) locale(s) de vente, frais, stock ou paiement restent à synchroniser; clôture bloquée.",true);
  else if(state.data?.offline){const d=state.data.cache_fetched_at?new Intl.DateTimeFormat("fr-FR",{dateStyle:"short",timeStyle:"short"}).format(new Date(state.data.cache_fetched_at)):"date inconnue";setStatus("Worker indisponible · données restaurées depuis IndexedDB le "+d+". Toute clôture restera en attente du serveur et non confirmée dans D1.");}
  else setStatus("Données actualisées depuis le Worker. Le prochain enregistrement restera local.");
}

async function getPending(storage,dayId,userId){return rows(await storage.getAll("pending_operations",{limit:5000})).find(x=>x.type==="closure.save"&&String(x.payload?.cloture?.journee_id||"")===dayId&&String(x.user_id||"")===userId&&String(x.payload?.cloture?.user_id||"")===userId&&x.state!=="confirmed")||null;}
async function getBlockingOperations(storage,dayId,stockId,userId){
  const operations=rows(await storage.getAll("pending_operations",{limit:5000}));
  return operations.filter(operation=>{
    if(operation.state==="confirmed"||(String(operation.user_id||"")&&String(operation.user_id)!==userId))return false;
    const p=operation.payload||{},tx=p.transaction||{},fee=p.frais||{},closure=p.cloture||{},mission=p.mission_stock||p.missionStock||{};
    const days=[p.journee,tx,fee,closure,...(Array.isArray(p.journees)?p.journees:[])].filter(Boolean).map(x=>String(x.journee_id||"").trim()).filter(Boolean);
    const stocks=[tx,fee,closure,mission].map(x=>String(x.stock_mission_id||x.mission_id||"").trim()).filter(Boolean);
    if(operation.type==="payment.cancel")return true;
    if(operation.type==="stock-preparation.save")return stocks.includes(stockId)||days.includes(dayId);
    if(operation.type==="event-plan.save")return days.includes(dayId);
    if(operation.type==="fee.upsert"||operation.type==="sale.create")return days.includes(dayId)||(!days.length&&stocks.includes(stockId));
    if(operation.type==="closure.save")return stocks.includes(stockId)||days.includes(dayId);
    return false;
  });
}
async function load(){
  if(!enabled)return;
  const dayId=String(params.get("journee_id")||"").trim(),stockId=String(params.get("stock_mission_id")||"").trim();
  if(!dayId||!stockId){qs("#v3ClosureApp").hidden=true;setStatus("Le lien doit inclure journee_id et stock_mission_id.",true);return;}
  const session=window.LugdurumV3Auth?.getSession?.();if(!session)return;
  const routeUser=String(params.get("user_id")||"").trim();if(routeUser&&routeUser!==session.user.user_id){setStatus("La journée du lien ne correspond pas à la session ouverte.",true);qs("#v3ClosureApp").hidden=true;return;}
  state.user=session.user;state.busy=true;qs("#v3ClosureApp").hidden=false;qs("#v3ClosureSave").disabled=true;setStatus("Lecture de la journée et du stock…");
  try{
    const result=await window.LugdurumAPI.getClotureData({journee_id:dayId,stock_mission_id:stockId,backend:"v3"},{backend:"v3"});
    if(result?.ok!==true||!["getClotureData","getClotureDataV3-cache"].includes(result.api_mode))throw new Error("Réponse de clôture Worker ou cache invalide.");
    const day=rows(result.journees).find(x=>String(x.journee_id||"")===dayId),stock=rows(result.missionsStock).find(x=>String(x.mission_id||"")===stockId);
    if(!day||!stock||String(day.stock_mission_id||day.mission_stock_id||"")!==stockId)throw new Error("Le Worker n’a pas confirmé la relation journée / mission de stock.");
    const eventParam=String(params.get("mission_id")||params.get("event_id")||"").trim();if(eventParam&&eventParam!==eventId(day))throw new Error("L’évènement du lien ne correspond pas à la journée confirmée.");
    state.data=result;state.day=day;state.stock=stock;state.closure=rows(result.clotures).find(x=>String(x.salon_id||x.journee_id||"")===dayId)||null;
    const storage=getStorage(),userId=String(state.user?.user_id||"");state.pending=await getPending(storage,dayId,userId);state.blockingOperations=await getBlockingOperations(storage,dayId,stockId,userId);
    if(!result?.offline&&result.api_mode==="getClotureData"&&typeof window.registerLugdurumV3ClosureServiceWorker==="function"){
      try{await window.registerLugdurumV3ClosureServiceWorker();}catch{/* Le shell hors ligne est facultatif pour le chargement en ligne. */}
    }
    render();
  }catch(e){qs("#v3ClosureApp").hidden=true;state.data=null;state.day=null;state.stock=null;state.pending=null;state.blockingOperations=[];setStatus(String(e?.message||"Lecture de la clôture impossible."),true);}
  finally{state.busy=false;if(qs("#v3ClosureSave"))qs("#v3ClosureSave").disabled=Boolean(state.pending||state.isServerClosed||!state.hasOpening||state.blockingOperations.length);}
}

async function seed(storage,store,key,row){
  if(!row)return;const local=await storage.get(store,key);
  if(local?._v3_sync_state==="pending")throw new Error("Une modification locale en attente existe déjà pour "+store+".");
  if(local&&Number(local._server_revision||0)>Number(row._server_revision||0))throw new Error("Le cache IndexedDB est plus récent que le Worker pour "+store+"; actualise avant de continuer.");
  await storage.putEntity(store,row);
}

async function save(){
  if(state.busy||!state.data||state.pending||state.isServerClosed)return;
  if(state.blockingOperations.length){setStatus("Synchronise ou réconcilie les opérations locales avant la clôture.",true);return;}
  if(!state.hasOpening){setStatus("Stock initial absent; la clôture n’est pas préparée.",true);return;}
  const counts=countValues();for(const [id,v] of counts){if(!Number.isSafeInteger(v)||v<0){setStatus("Le stock compté doit être un nombre entier positif pour "+id+".",true);return;}}
  if(!state.rows.length){setStatus("Aucun SKU disponible pour construire le décompte.",true);return;}
  const day=state.day,stock=state.stock,data=state.data,dayId=String(day.journee_id),stockId=String(stock.mission_id),now=new Date().toISOString(),eid=eventId(day),existing=state.closure,closureId=String(existing?.cloture_id||("CLOT_"+dayId));
  const revenue=state.transactions.reduce((a,x)=>a+cents(x.total_encaisse_ttc??x.total_encaisse??x.total_catalogue_ttc??0),0);
  const feeTotal=state.fees.reduce((a,x)=>a+cents(x.montant_ttc??x.montant??x.prix??0),0),bucket={ESP:0,CB:0,CHQ:0,AUTRE:0};
  state.payments.forEach(x=>bucket[x.key]=(bucket[x.key]||0)+x.total_cents);
  const paid=Object.values(bucket).reduce((a,x)=>a+x,0);
  const stockLines=state.rows.map(x=>{const has=counts.has(x.sku_id),n=has?counts.get(x.sku_id):"";return {sku_id:x.sku_id,parfum_code:x.parfum_code,parfum_nom:x.parfum_nom,format_cl:x.format_cl,stock_initial:x.stock_initial,reappro:x.reappro,quantite_vendue:x.quantite_vendue,stock_theorique:x.stock_theorique,stock_compte:n,ecart:has?n-x.stock_theorique:""};});
  const counted=stockLines.filter(x=>x.stock_compte!=="");const countTotal=counted.reduce((a,x)=>a+x.stock_compte,0),gap=counted.reduce((a,x)=>a+x.ecart,0);
  const closure={salon_id:dayId,cloture_id:closureId,mission_id:eid,stock_mission_id:stockId,journee_id:dayId,evenement_id:eid,date:String(day.date||"").slice(0,10),user_id:state.user?.user_id||"",user_nom:state.user?.nom||"",statut:"cloturee",date_cloture:now,especes_comptees:amount(bucket.ESP),cb_sumup:amount(bucket.CB),autre_paiement:amount(bucket.CHQ+bucket.AUTRE),total_reel:amount(paid),total_tickets_calcule:amount(revenue),ecart:amount(paid-revenue),ca_total_ttc:amount(revenue),nb_transactions:state.transactions.length,paiements:state.payments.map(x=>({mode_paiement:x.key,libelle:x.label,total_ttc:amount(x.total_cents),nb_transactions:x.count})),total_frais_ttc:amount(feeTotal),stock_initial_total:stockLines.reduce((a,x)=>a+x.stock_initial,0),stock_vendu_total:stockLines.reduce((a,x)=>a+x.quantite_vendue,0),stock_theorique_total:stockLines.reduce((a,x)=>a+x.stock_theorique,0),stock_compte_total:counted.length?countTotal:"",stock_ecart_total:counted.length?gap:"",stock_lignes:stockLines,note:String(qs("#v3ClosureNote").value||"").trim(),created_at:String(existing?.created_at||now),updated_at:now};
  const movements=counted.map(x=>({mouvement_stock_id:"MVT_CLOT_"+closureId+"_"+x.sku_id,type_mouvement:"CLOTURE_COMPTE",mission_id:eid,stock_mission_id:stockId,journee_id:dayId,source_id:closureId,source_type:"CLOTURE",sku_id:x.sku_id,parfum_code:x.parfum_code,parfum_nom:x.parfum_nom,format_cl:x.format_cl,quantite:x.stock_compte,quantite_theorique:x.stock_theorique,ecart:x.ecart,statut:"valide",note:closure.note,user_id:closure.user_id,created_at:now,updated_at:now}));
  const nextDay={...day,statut:"cloture",cloture_id:closureId,closed_at:now,updated_at:now};
  const allDone=rows(data.journees).every(x=>String(x.journee_id||"")===dayId||["cloture","cloturee","annule","annulee","cancelled","canceled"].includes(normalize(x.statut)));
  const previousRevenue=cents(state.closure?.ca_total_ttc??0),previousFees=cents(state.closure?.total_frais_ttc??0);
  const nextStock={...stock,statut:allDone?"cloture":"en_cours",
    ca_total_ttc:amount(cents(stock.ca_total_ttc??0)-previousRevenue+revenue),
    total_frais_ttc:amount(cents(stock.total_frais_ttc??0)-previousFees+feeTotal),
    stock_initial_total:stockLines.reduce((a,x)=>a+x.stock_initial,0),
    stock_vendu_total:stockLines.reduce((a,x)=>a+x.quantite_vendue,0),
    stock_theorique_total:stockLines.reduce((a,x)=>a+x.stock_theorique,0),
    stock_compte_total:counted.length?countTotal:"",
    stock_ecart_total:counted.length?gap:"",updated_at:now,closed_at:allDone?now:String(stock.closed_at||"")};
  const movementMap=new Map(rows(data.mouvementsStock).map(x=>[String(x.mouvement_stock_id||""),x]));
  const expected={closure:Number(existing?._server_revision)||0,journee:Number(day._server_revision)||0,mission_stock:Number(stock._server_revision)||0,movements:{}};
  movements.forEach(x=>expected.movements[x.mouvement_stock_id]=Number(movementMap.get(x.mouvement_stock_id)?._server_revision)||0);
  const bundle={cloture:closure,movements,journee:nextDay,mission_stock:nextStock,expected_revisions:expected},operation={operation_id:"closure:"+closureId,type:"closure.save",payload:bundle,user_id:closure.user_id,created_at:now,next_attempt_at:now};
  state.busy=true;qs("#v3ClosureSave").disabled=true;setStatus("Enregistrement atomique dans IndexedDB…");
  try{
    const storage=getStorage();await seed(storage,"journees_vente",dayId,day);await seed(storage,"missions_stock",stockId,stock);
    if(existing)await seed(storage,"clotures_journees",dayId,existing);
    for(const movement of movements){const previous=movementMap.get(movement.mouvement_stock_id);if(previous)await seed(storage,"mouvements_stock",movement.mouvement_stock_id,previous);}
    const saved=await storage.persistClosureBundle(bundle,operation);if(!saved?.saved&&!saved?.idempotent)throw new Error("La clôture locale n’a pas été enregistrée.");
    state.pending={...operation,state:"pending"};render();setStatus("Clôture enregistrée dans IndexedDB · en attente du serveur · non confirmée dans D1.");
  }catch(e){setStatus(String(e?.message||"Écriture locale de clôture impossible."),true);qs("#v3ClosureSave").disabled=false;}
  finally{state.busy=false;}
}

function bind(){
  if(!enabled){qs("#v3AuthPanel").hidden=true;qs("#v3ClosureLocalOnlyError").hidden=false;return;}
  qs("#v3ClosureSave").addEventListener("click",save);qs("#v3ClosureRefresh").addEventListener("click",load);
  qs("#v3ClosureLogout").addEventListener("click",()=>window.LugdurumV3Auth?.logout?.());
  window.addEventListener("lugdurum-v3-auth-change",e=>{if(e.detail?.authenticated)load();else{qs("#v3ClosureApp").hidden=true;state.data=null;state.day=null;state.stock=null;state.pending=null;state.blockingOperations=[];}});
  if(window.LugdurumV3Auth?.isAuthenticated?.())load();else setStatus("Connecte-toi pour charger les ventes, frais et mouvements de la journée.");
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bind,{once:true});else bind();
})();

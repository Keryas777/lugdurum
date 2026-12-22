const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const model = require("../docs/lugdurum-direct.js");
const source = fs.readFileSync(require.resolve("../apps-script/16_ventes_directes.js"), "utf8");

function backend() {
  const sheets = Object.fromEntries(["ventes_directes","ventes_directes_lignes","ventes_directes_reglements","ventes_directes_corrections"].map(n => [n,[]]));
  const users = [{user_id:"U_WILL",role:"vendeur",actif:true},{user_id:"U_JEROME",role:"admin",actif:true}];
  const context = {
    SpreadsheetApp:{getActiveSpreadsheet:()=>({getSheetByName:n=>sheets[n] || null})},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
    readSheetRows_:n=>n==="utilisateurs" ? users : sheets[n].map(v=>({...v})),
    upsertRowInternal_:(n,row,{forcedKeyField:k})=>{
      const i=sheets[n].findIndex(v=>v[k]===row[k]); if(i<0) sheets[n].push({...row}); else sheets[n][i]={...row};
    }
  };
  vm.createContext(context); vm.runInContext(source,context); return {context,sheets};
}
function example(recording="recorded") {
  return model.bundle({transaction_id:"TX_TEST",date_heure:"2026-12-24T10:00:00Z",created_at:"2026-12-24T10:00:00Z",
    updated_at:"2026-12-24T10:00:00Z",total_catalogue_ttc:60,total_encaisse_ttc:60,mode_paiement:"ESP",
    detail_ticket:'[]',lignes:[
      {ligne_id:"L1",sku_id:"VP_50",parfum_code:"VP",format_cl:50,quantite:1,total_catalogue_ligne_ttc:30},
      {ligne_id:"L2",sku_id:"AT_50",parfum_code:"AT",format_cl:50,quantite:1,total_catalogue_ligne_ttc:30}
    ]}, {date:"2026-12-22",paymentDate:"2026-12-22",seller:"U_WILL",actor:"U_WILL",client:"Collègue de Marine",
      recording,partialAmount:"20",partialMode:"VIR"});
}
test("date métier française et vente de référence indépendante des journées",()=>{
  assert.equal(model.parisDate(new Date("2026-12-22T23:30:00Z")),"2026-12-23");
  const b=example(); assert.equal(b.sale.date_vente,"2026-12-22"); assert.equal(b.sale.total_vente_ttc,60);
  assert.equal(b.sale.user_id,"U_WILL"); assert.equal(b.sale.mission_id,undefined);
  assert.equal(b.lines.length,2); assert.equal(b.payments[0].montant,60);
});
test("création rejouée, règlement et correction ne doublent pas le CA",()=>{
  const {context:c,sheets:s}=backend(), b=example("unpaid");
  c.saveVenteDirecte_(b); c.saveVenteDirecte_(b);
  assert.equal(s.ventes_directes.length,1); assert.equal(s.ventes_directes_lignes.length,2);
  const p=model.payment("P1","TX_TEST","2026-12-24","VIR",{VIR:20},"U_WILL");
  c.saveReglementVenteDirecte_({payment:p}); c.saveReglementVenteDirecte_({payment:p});
  c.saveReglementVenteDirecte_({payment:model.payment("P2","TX_TEST","2026-12-25","ESP",{ESP:40},"U_WILL")});
  assert.equal(s.ventes_directes_reglements.length,2);
  assert.throws(()=>c.saveReglementVenteDirecte_({payment:model.payment("P3","TX_TEST","2026-12-25","CB",{CB:1},"U_WILL")}));
  assert.equal(s.ventes_directes[0].total_vente_ttc,60);
});
test("correction tracée, contrôle de révision et montant déjà payé",()=>{
  const {context:c,sheets:s}=backend(); c.saveVenteDirecte_(example("partial"));
  const correction={correction_id:"C1",transaction_id:"TX_TEST",recorded_by:"U_WILL",revision:1,motif:"Remise",
    date_vente:"2026-12-22",client:"",note:"",total_vente_ttc:55};
  c.corrigerVenteDirecte_({correction}); c.corrigerVenteDirecte_({correction});
  assert.equal(s.ventes_directes[0].total_vente_ttc,55); assert.equal(s.ventes_directes_corrections.length,1);
  assert.throws(()=>c.corrigerVenteDirecte_({correction:{...correction,correction_id:"C2"}}));
  assert.throws(()=>c.corrigerVenteDirecte_({correction:{...correction,correction_id:"C3",revision:2,total_vente_ttc:10}}));
});
test("contrôle vendeur, incohérences, paiement mixte et absence de paiement",()=>{
  const {context:c}=backend(); const b=example();
  assert.throws(()=>c.saveVenteDirecte_({...b,sale:{...b.sale,recorded_by:"U_WILL",user_id:"U_JEROME"}}));
  assert.throws(()=>c.saveVenteDirecte_({...b,sale:{...b.sale,total_vente_ttc:61}}));
  assert.throws(()=>c.saveVenteDirecte_({...b,payments:[{...b.payments[0],montant:59}]}));
  const m=model.bundle({transaction_id:"M",created_at:"now",total_catalogue_ttc:60,total_encaisse_ttc:60,
    mode_paiement:"MIXTE",montant_esp:20,montant_cb:30,montant_chq:10,lignes:[]},
    {date:"2026-12-22",seller:"U_WILL",actor:"U_JEROME",recording:"recorded"});
  assert.equal(m.payments[0].montant,60); assert.equal(JSON.parse(m.payments[0].repartition_json).CB,30);
  assert.equal(example("unpaid").payments.length,0);
  assert.equal(example("partial").payments[0].montant,20);
  assert.throws(()=>model.cents("-1")); assert.throws(()=>model.cents("1.234"));
});
test("statut calculé depuis les règlements, sans vente supplémentaire",()=>{
  const b=example("partial"); const [v]=model.summarize({ventes:[b.sale],lignes:b.lines,reglements:b.payments});
  assert.equal(v.due,40); assert.equal(v.paymentStatus,"Partielle");
});
test("reprise après écriture d'audit interrompue",()=>{
  const {context:c,sheets:s}=backend(); c.saveVenteDirecte_(example("unpaid"));
  const correction={correction_id:"C1",transaction_id:"TX_TEST",recorded_by:"U_WILL",revision:1,motif:"Date",
    date_vente:"2026-12-21",client:"",note:"",total_vente_ttc:60};
  c.corrigerVenteDirecte_({correction}); s.ventes_directes[0].revision=1;
  c.corrigerVenteDirecte_({correction}); assert.equal(s.ventes_directes[0].revision,2);
});
test("reprise des lignes déjà écrites et routage des actions de la file",()=>{
  const {context:c,sheets:s}=backend(), b=example();
  s.ventes_directes_lignes.push({...b.lines[0]});
  s.ventes_directes_reglements.push({...b.payments[0]});
  c.saveVenteDirecte_(b);
  assert.equal(s.ventes_directes_lignes.length,2);
  assert.equal(s.ventes_directes_reglements.length,1);
  const dispatch=fs.readFileSync(require.resolve("../apps-script/07_write_bundles_metier.js"),"utf8");
  vm.runInContext(dispatch,c);
  assert.equal(c.writeMetierDispatchAction_("saveVenteDirecte",b).already_saved,true);
  const p=model.payment("P_NEXT","TX_TEST","2026-12-25","ESP",{ESP:1},"U_WILL");
  assert.throws(()=>c.writeMetierDispatchAction_("saveReglementVenteDirecte",{payment:p}),/supérieur/);
  assert.equal(typeof c.writeMetierDispatchAction_,"function");
});
test("consolidation pro et Wix sans doublons ni commandes annulées",()=>{
  const commercial=require("../docs/lugdurum-commercial.js");
  const p={commande_id:"P1",statut:"facturée",date_commande:"2026-12-22",montant_total_ttc:120};
  assert.equal(commercial.professional([p,p,{...p,commande_id:"P2",statut:"brouillon"}]).length,1);
  const w={commande_wix_id:"W1",statut_paiement:"partially refunded",date_commande:"2026-12-22",montant_regle_ttc:60,montant_rembourse_ttc:10};
  assert.equal(commercial.wix([w,w,{...w,commande_wix_id:"W2",statut_commande:"cancelled"}])[0].total,50);
  assert.equal(commercial.wix([w,w]).length,1);
});

test("lignes corrigées versionnées, règlements préservés et rejeu sans doublon",()=>{
  const {context:c,sheets:s}=backend(), b=example("partial");
  c.saveVenteDirecte_(b);
  const original=JSON.stringify(s.ventes_directes_lignes);
  const correction={correction_id:"C_BOX",transaction_id:"TX_TEST",recorded_by:"U_WILL",revision:1,
    motif:"Composition et prix",date_vente:"2026-12-22",client:"",note:"",
    total_catalogue_ttc:40,total_vente_ttc:35,detail_ticket:'[{"type":"coffret","parts":["VP","AT","AT"]}]',
    lines:[{sku_id:"VP_20",parfum_code:"VP",format_cl:20,quantite:1,total_catalogue_ligne_ttc:13.33},
      {sku_id:"AT_20",parfum_code:"AT",format_cl:20,quantite:2,total_catalogue_ligne_ttc:26.67}]};
  c.corrigerVenteDirecte_({correction});
  c.corrigerVenteDirecte_({correction});
  const data=c.getVentesDirectes_();
  assert.equal(data.ventes.length,1); assert.equal(data.ventes[0].total_vente_ttc,35);
  assert.equal(data.lignes.length,2); assert.equal(data.lignes[1].quantite,2);
  assert.equal(data.reglements.length,1); assert.equal(data.reglements[0].montant,20);
  assert.equal(s.ventes_directes_lignes.length,4);
  assert.equal(JSON.stringify(s.ventes_directes_lignes.slice(0,2)),original);
  const audit=JSON.parse(s.ventes_directes_corrections[0].avant_json);
  assert.equal(audit.lines[0].sku_id,"VP_50");
  assert.equal(JSON.parse(s.ventes_directes_corrections[0].apres_json).lines[1].sku_id,"AT_20");
  assert.throws(()=>c.corrigerVenteDirecte_({correction:{...correction,correction_id:"C2",revision:2,total_vente_ttc:19}}),/incompatible/);
  assert.throws(()=>c.corrigerVenteDirecte_({correction:{...correction,correction_id:"C3",revision:2,total_catalogue_ttc:41}}),/lignes/);
  s.ventes_directes[0].revision=1; delete s.ventes_directes[0].lignes_version_id;
  c.corrigerVenteDirecte_({correction});
  assert.equal(c.getVentesDirectes_().lignes[0].sku_id,"VP_20");
  assert.equal(s.ventes_directes_corrections.length,1);
});

test("installation répétée conserve les données et complète uniquement la colonne version",()=>{
  const book={};
  function make(headers=[],rows=[]) {
    const target={headers:[...headers],rows:[...rows]};
    target.getRange=(r,col,h,w)=>({setValues(values){
      assert.equal(r,1); assert.equal(h,1); assert.equal(values[0].length,w);
      values[0].forEach((v,i)=>{target.headers[col-1+i]=v;});
    }});
    return target;
  }
  const context={SpreadsheetApp:{getActiveSpreadsheet:()=>({getSheetByName:n=>book[n]||null,
    insertSheet:n=>(book[n]=make())})},getSheetHeaders_:s=>s.headers.slice()};
  vm.createContext(context); vm.runInContext(source,context);
  context.installerVentesDirectes_();
  book.ventes_directes.headers.pop(); book.ventes_directes.rows.push({transaction_id:"OLD"});
  context.installerVentesDirectes_(); context.installerVentesDirectes_();
  assert.equal(Object.keys(book).length,4);
  assert.equal(book.ventes_directes.headers.filter(h=>h==="lignes_version_id").length,1);
  assert.equal(book.ventes_directes.rows[0].transaction_id,"OLD");
  book.ventes_directes_lignes.headers[0]="inconnu";
  assert.throws(()=>context.installerVentesDirectes_(),/à vérifier/);
});

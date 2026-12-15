const test=require("node:test");
const assert=require("node:assert/strict");
const {aggregate,localParts,loadData}=require("../docs/stats-horaires.js");
const day={journee_id:"J1",mission_id:"EVT1",date:"2026-12-13"};
const mission={mission_id:"EVT1",type_evenement:"MARCHE_DE_NOEL"};
const tx=(id,changes={})=>({transaction_id:id,journee_id:"J1",date_heure:"2026-12-13T16:30:00Z",statut:"validee",paiement_statut:"PAYE",total_encaisse_ttc:31.99,source:"SUMUP",...changes});
test("heure française hiver et été, minuit et refus des dates non horodatées",()=>{
 assert.deepEqual(localParts("2026-12-13T16:30:00Z"),{date:"2026-12-13",hour:17});
 assert.deepEqual(localParts("2026-07-01T22:30:00Z"),{date:"2026-07-02",hour:0});
 assert.equal(localParts("2026-12-13"),null);
 assert.equal(localParts("2026-12-13T16:30:00"),null);
});
test("CA encaissé, tickets mixtes uniques, période et type, exclusions",()=>{
 const data={journees:[day],missions:[mission],transactions:[tx("A"),tx("A"),tx("B",{mode_paiement:"MIXTE",total_encaisse_ttc:20,date_heure:"2026-12-13T15:59:59Z"}),tx("C",{statut:"annulee"}),tx("D",{paiement_statut:"EN_ATTENTE"}),tx("E",{source:"SAISIE_HISTORIQUE"}),tx("F",{date_heure:"2026-12-12T10:00:00Z"}),tx("G",{journee_id:"unknown"}),tx("H",{total_encaisse_ttc:"abc"})]};
 const r=aggregate(data,{from:"2026-12-13",to:"2026-12-13",type:"MARCHE_DE_NOEL"});
 assert.equal(r.cents,5199);assert.equal(r.count,2);assert.equal(r.excluded,3);
 assert.equal(r.bins[16].cents,2000);assert.equal(r.bins[17].cents,3199);
 assert.equal(aggregate(data,{to:"2026-12-12"}).count,0);
 assert.equal(aggregate(data,{type:"FOIRE"}).count,0);
});
test("API core, puis repli sur getters en cas de réponse incomplète",async()=>{
 const data={transactions:[tx("A")],journees:[day],missions:[mission]};
 assert.deepEqual(await loadData({getCoreData:async()=>({transactions:data.transactions,journees_vente:data.journees,missions_vente:data.missions})}),data);
 assert.deepEqual(await loadData({getCoreData:async()=>({transactions:[]}),getTransactions:async()=>data.transactions,getJournees:async()=>data.journees,getMissions:async()=>data.missions}),data);
 await assert.rejects(loadData({getCoreData:async()=>({})}));
});

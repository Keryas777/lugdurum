(function () {
  "use strict";
  const tz = "Europe/Paris";
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone:tz, year:"numeric", month:"2-digit", day:"2-digit", hour:"2-digit", hourCycle:"h23" });
  const str = x => String(x ?? "").trim();
  const key = x => str(x).toUpperCase();
  const money = n => new Intl.NumberFormat("fr-FR", { style:"currency", currency:"EUR" }).format(n / 100);
  const number = n => new Intl.NumberFormat("fr-FR").format(n);
  function localParts(value) {
    // Une date seule ou une date sans fuseau n'établit pas l'heure d'encaissement.
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null;
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) return null;
    const p = Object.fromEntries(clock.formatToParts(d).map(x => [x.type,x.value]));
    return { date:p.year+"-"+p.month+"-"+p.day, hour:Number(p.hour)%24 };
  }
  function dayDate(value) {
    if (typeof value === "number" && Number.isFinite(value)) return new Date(Math.round((value-25569)*86400000)).toISOString().slice(0,10);
    const s = str(value);
    const iso = s.match(/^\d{4}-\d{2}-\d{2}(?=$|T| )/);
    if (iso) return iso[0];
    const fr = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return fr ? fr[3]+"-"+fr[2]+"-"+fr[1] : "";
  }
  function aggregate(data, filters = {}) {
    const days = new Map(data.journees.map(r => [str(r.journee_id),r]));
    const missions = new Map(data.missions.map(r => [str(r.mission_id),r]));
    const bins = Array.from({length:24},(_,hour)=>({hour,cents:0,count:0}));
    const seen = new Set();
    let excluded = 0;
    for (const tx of data.transactions) {
      const id = str(tx.transaction_id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const day = days.get(str(tx.journee_id));
      if (!day) continue; // uniquement les ventes terrain reliées à une journée
      const mission = missions.get(str(day.mission_id));
      const date = dayDate(day.date);
      if (!date || (filters.from && date < filters.from) || (filters.to && date > filters.to)) continue;
      if (filters.type && key(mission?.type_evenement) !== filters.type) continue;
      if (!["VALIDEE","VALIDÉE"].includes(key(tx.statut)) || !["PAYE","PAYÉ"].includes(key(tx.paiement_statut))) continue;
      if (key(tx.mode_paiement) === "MIXTE" && typeof globalThis.LugdurumPayment?.isPartial === "function" && globalThis.LugdurumPayment.isPartial(tx)) continue;
      const timestamp = localParts(tx.date_heure);
      if (/HISTOR/i.test([tx.source,tx.paiement_provider,tx.transaction_id,day.source,day.journee_id].join(" ")) || /(?:^|_)HIST(?:_|$)/i.test(id+" "+str(day.journee_id)) || !timestamp || timestamp.date !== date) {
        excluded++;
        continue;
      }
      const raw = str(tx.total_encaisse_ttc).replace(/[\s\u00a0\u202f]/g,"").replace(",",".");
      const cents = Math.round(Number(raw)*100);
      if (!raw || !Number.isSafeInteger(cents) || cents < 0) { excluded++; continue; }
      bins[timestamp.hour].cents += cents;
      bins[timestamp.hour].count++;
    }
    const cents = bins.reduce((s,b)=>s+b.cents,0);
    const count = bins.reduce((s,b)=>s+b.count,0);
    return { bins,cents,count,excluded };
  }
  async function loadData(api) {
    const required = [["transactions","transactions","getTransactions"],["journees","journees_vente","getJournees"],["missions","missions_vente","getMissions"]];
    if (typeof api?.getCoreData === "function") {
      try {
        const result = await api.getCoreData(required.map(r=>r[0]), { timeoutMs:25000 });
        const entries = required.map(([name,alias])=>[name,result?.[name] ?? result?.[alias]]);
        if (entries.every(([,rows])=>Array.isArray(rows))) return Object.fromEntries(entries);
      } catch (_) { /* repli sur les lectures existantes, jamais sur des données fictives */ }
    }
    const entries = await Promise.all(required.map(async ([name,,method])=>{
      if (typeof api?.[method] !== "function") throw new Error("Lecture indisponible : "+name);
      const rows = await api[method]();
      if (!Array.isArray(rows)) throw new Error("Réponse invalide : "+name);
      return [name,rows];
    }));
    return Object.fromEntries(entries);
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { aggregate,localParts,dayDate,loadData };
  if (typeof document === "undefined") return;
  const $ = id => document.getElementById(id);
  const fmtHour = h => h+"h";
  const interval = h => fmtHour(h)+" – "+fmtHour(h+1);
  let data = null, metric = "cents", selected = null, loading = false;
  function setPeriod(from,to,type) {
    $("hoursFrom").value=from; $("hoursTo").value=to;
    if (type !== undefined) $("hoursType").value=type;
    selected=null; render();
  }
  function detail(bin,total) {
    const el=$("hoursDetail");
    el.hidden=!bin;
    if (!bin) { el.textContent=""; return; }
    el.textContent="";
    const title=document.createElement("strong");
    title.textContent=interval(bin.hour); el.append(title);
    for(const text of [money(bin.cents)+" · "+number(bin.count)+" transactions","Panier moyen : "+(bin.count?money(Math.round(bin.cents/bin.count)):"—"),"Part du CA : "+(total?new Intl.NumberFormat("fr-FR",{style:"percent",maximumFractionDigits:2}).format(bin.cents/total):"—")]){
      const line=document.createElement("div");line.textContent=text;el.append(line);
    }
  }
  function draw(bins,best,total) {
    const target=$("hoursChart"); target.textContent="";
    const ns="http://www.w3.org/2000/svg";
    function node(tag,attrs,text,parent){
      const e=document.createElementNS(ns,tag);
      for(const [k,v] of Object.entries(attrs)) e.setAttribute(k,String(v));
      if(text!==undefined)e.textContent=text;
      if(parent)parent.appendChild(e);return e;
    }
    const active=bins.filter(b=>b.count>0);
    if(!active.length){target.textContent="Aucune vente horodatée sur cette période.";return;}
    const range=bins.slice(active[0].hour,active[active.length-1].hour+1);
    const W=360,L=43,R=356,base=188,top=28;
    const max=Math.max(1,...range.map(b=>metric==="cents"?b.cents/100:b.count));
    const raw=max/5, mag=10**Math.floor(Math.log10(raw));
    const tick=Math.max(1,([1,2,2.5,5,10].find(v=>v>=raw/mag)||10)*mag);
    const ceiling=Math.ceil(max/tick)*tick;
    const svg=node("svg",{viewBox:"0 0 "+W+" 222",role:"group","aria-label":metric==="cents"?"Chiffre d’affaires par tranche horaire":"Transactions par tranche horaire"},undefined,target);
    const y=v=>base-(base-top)*v/ceiling;
    for(let i=0;i<=Math.round(ceiling/tick);i++){
      const v=i*tick;
      node("line",{x1:L,x2:R,y1:y(v),y2:y(v),stroke:"#d9cdbb","stroke-dasharray":"3 3"},undefined,svg);
      node("text",{x:L-4,y:y(v)+3,"text-anchor":"end","font-size":9,fill:"#776a59"},number(v),svg);
    }
    const width=(R-L)/range.length, labelSize=range.length>17?8:10;
    range.forEach((b,i)=>{
      const x=L+(i+.5)*width, v=metric==="cents"?b.cents/100:b.count, peak=b.hour===best?.hour;
      const g=node("g",{class:"hoursBar",role:"button",tabindex:0,"aria-label":interval(b.hour)+", "+money(b.cents)+", "+b.count+" transactions","aria-pressed":selected===b.hour},undefined,svg);
      node("rect",{x:x-width/2,y:top,width,height:base-top+29,fill:"transparent"},undefined,g);
      node("rect",{class:"hoursRect",x:x-width*.38,y:y(v),width:width*.76,height:base-y(v),rx:2,fill:peak?"#3f6f4f":"#a88f68"},undefined,g);
      for(const [hour,yy] of [[b.hour,201],[b.hour+1,213]]) node("text",{x,y:yy,"text-anchor":"middle","font-size":labelSize,fill:peak?"#3f6f4f":"#1f1b16","font-weight":peak?"bold":"normal"},fmtHour(hour),g);
      if(peak) node("text",{x:Math.min(R-24,Math.max(L+24,x)),y:y(v)-6,"text-anchor":"middle","font-size":10,"font-weight":"bold",fill:"#3f6f4f"},number(Math.round(v))+(metric==="cents"?" €":""),g);
      const choose=()=>{selected=b.hour;target.querySelectorAll(".hoursBar").forEach(el=>el.setAttribute("aria-pressed",String(el===g)));detail(b,total);};
      g.addEventListener("click",choose);
      g.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();choose();}});
    });
  }
  function render() {
    if(!data)return;
    const from=$("hoursFrom").value,to=$("hoursTo").value,type=$("hoursType").value;
    if(from&&to&&from>to){$("hoursStatus").textContent="La date de début doit précéder la date de fin."; $("hoursPanel").hidden=true;return;}
    const result=aggregate(data,{from,to,type});
    const best=result.count?result.bins.reduce((a,b)=>b[metric]>a[metric]?b:a):null;
    $("hoursStatus").textContent="Données synchronisées · "+number(result.count)+" transactions";
    $("hoursPanel").hidden=false;
    $("hoursPeriod").textContent=from||to?(from||"Début")+" au "+(to||"Aujourd’hui"):"Toutes les dates";
    $("hoursHeading").textContent=metric==="cents"?"Chiffre d’affaires par heure":"Transactions par heure";
    $("hoursTotal").textContent=metric==="cents"?money(result.cents):number(result.count);
    $("hoursBest").textContent=best?interval(best.hour):"—";
    $("hoursAverage").textContent=result.count?money(Math.round(result.cents/result.count)):"—";
    $("hoursExcluded").textContent=result.excluded?number(result.excluded)+" écritures historiques, sans heure exploitable ou avec montant invalide exclues.":"Ventes terrain validées et payées uniquement.";
    draw(result.bins,best,result.cents);
    detail(selected===null?null:result.bins[selected],result.cents);
  }
  async function refresh(){
    if(loading)return;
    loading=true;$("hoursRefresh").disabled=true;
    $("hoursStatus").textContent="Chargement des ventes…";
    $("hoursPanel").hidden=true;
    try{
      data=await loadData(window.LugdurumAPI);
      const select=$("hoursType"),previous=select.value;
      select.replaceChildren(new Option("Tous les types",""));
      const types=new Map();
      for(const m of data.missions){const k=key(m.type_evenement);if(k)types.set(k,str(m.type_evenement_label)||k.replace(/_/g," ").toLowerCase());}
      for(const [k,label] of [...types].sort((a,b)=>a[1].localeCompare(b[1],"fr")))select.add(new Option(label,k));
      select.value=types.has(previous)?previous:"";
      selected=null;render();
    }catch(error){
      data=null;$("hoursPanel").hidden=true;
      $("hoursStatus").textContent="Historique complet indisponible. Vérifiez la connexion puis actualisez.";
    }finally{loading=false;$("hoursRefresh").disabled=false;}
  }
  function init(){
    for(const id of ["hoursFrom","hoursTo","hoursType"])$(id).addEventListener("change",()=>{selected=null;render();});
    $("hoursAll").addEventListener("click",()=>setPeriod("","",""));
    $("hoursYear").addEventListener("click",()=>{const year=localParts(new Date().toISOString()).date.slice(0,4);setPeriod(year+"-01-01",year+"-12-31","");});
    $("hoursNoel").addEventListener("click",()=>setPeriod("2026-11-28","2026-12-13","MARCHE_DE_NOEL"));
    for(const [id,value] of [["hoursRevenue","cents"],["hoursTickets","count"]])$(id).addEventListener("click",()=>{metric=value;selected=null;$("hoursRevenue").setAttribute("aria-pressed",String(metric==="cents"));$("hoursTickets").setAttribute("aria-pressed",String(metric==="count"));render();});
    $("hoursRefresh").addEventListener("click",refresh);
    refresh();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();

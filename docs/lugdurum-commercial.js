/* Consolidation des commandes déjà prises en compte par les statistiques V2. */
(function(root,factory) {
  const api=factory();
  if (typeof module === "object" && module.exports) module.exports=api;
  if (root) root.LugdurumCommercial=api;
})(typeof window !== "undefined" ? window : null,function() {
  const text=v=>String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
  const amount=v=>{ const n=Number(String(v ?? 0).replace(",",".")); return Number.isFinite(n) ? n : 0; };
  const professional=rows=>{
    const orders=new Map();
    (rows || []).forEach(r=>{
      const id=String(r.commande_id || r.commande_pro_id || "").trim();
      const status=text(r.statut);
      if (!id || !["facturee","validee","livree","terminee"].includes(status)) return;
      const date=String(r.date_commande || "").slice(0,10), total=amount(r.montant_total_ttc ?? r.total_ttc);
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && total>0) orders.set(id,{id,date,total});
    });
    return [...orders.values()];
  };
  const wix=rows=>{
    const orders=new Map();
    (rows || []).forEach(r=>{
      const id=String(r.commande_wix_id || "").trim(), status=text(r.statut_commande), payment=text(r.statut_paiement);
      const total=Math.max(0,amount(r.montant_regle_ttc)-amount(r.montant_rembourse_ttc));
      const date=String(r.date_commande || "").slice(0,10);
      if (!id || ["canceled","cancelled","annule","annulee"].includes(status) ||
          !["paid","partially refunded","partially_refunded","partiellement rembourse"].includes(payment) ||
          !/^\d{4}-\d{2}-\d{2}$/.test(date) || total<=0) return;
      if (!orders.has(id)) orders.set(id,{id,date,total});
    });
    return [...orders.values()];
  };
  return {professional,wix};
});

// Read-only growth export. History RPC already returns active and closed,
// non-deleted cycles, and enforces authenticated COSME nursery access.
const stages = ["initial", "week_2", "week_4", "week_6"];
const intervals = [[0,1],[1,2],[2,3],[0,2],[0,3]];
const fields = ["community","site_code","site_name","structure_type","rope_number",
  "cycle_id","cycle_number","status","species","date_seeded","rope_tare_kg",
  "initial_gross_kg","week_2_date","week_2_gross_kg","week_4_date","week_4_gross_kg",
  "week_6_date","week_6_gross_kg","initial_count","week_2_count","week_4_count","week_6_count",
  ...stages.map(s=>s+"_net_kg"),
  ...intervals.flatMap(([a,b])=>{const k=[0,2,4,6];const p="w"+k[a]+"_w"+k[b];return [p+"_days",p+"_gain_g_day",p+"_sgr_pct_day",p+"_biomass_factor"];}),
  "updated_at","closed_at"];
const number = v => v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
const rounded = n => Number.isFinite(n) ? Number(n.toFixed(6)) : null;
function elapsed(a,b) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a||"") || !/^\d{4}-\d{2}-\d{2}$/.test(b||"")) return null;
  const days=(Date.parse(b)-Date.parse(a))/86400000;
  return days>0 && Number.isFinite(days) ? days : null;
}
function csvCell(v) {
  if(v==null) return "";
  let s=String(v);
  // Neutralise spreadsheet formulas in text, not legitimate numeric losses.
  if(typeof v!=="number" && /^[\s\u0000-\u001f]*[=+\-@]|^[\t\r\n]/.test(s)) s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
}
export function growthCsv(records) {
  const rows=records.map(({site,row,counts})=>{
    const gross=stages.map(s=>number(row[s==="initial"?"initial_weight_kg":s+"_kg"]));
    const dates=stages.map(s=>row[s==="initial"?"date_seeded":s+"_date"]);
    const tare=number(row.rope_weight_kg);
    const net=gross.map(g=>g===null||tare===null?null:rounded(g-tare));
    const derived=intervals.flatMap(([a,b])=>{
      const days=elapsed(dates[a],dates[b]);
      const gain=days!==null&&gross[a]!==null&&gross[b]!==null?rounded(1000*(gross[b]-gross[a])/days):null;
      const factor=net[a]>0&&net[b]>=0&&net[b]!==null?rounded(net[b]/net[a]):null;
      const sgr=days!==null&&net[a]>0&&net[b]>0?rounded(100*Math.log(net[b]/net[a])/days):null;
      return [days,gain,sgr,factor];
    });
    return [site.location,site.site_code,site.site_name,site.structure_type,number(row.rope_number),
      row.cycle_id,number(row.cycle_number),row.status,row.species,dates[0],tare,
      gross[0],dates[1],gross[1],dates[2],gross[2],dates[3],gross[3],
      ...stages.map(s=>number(counts?.[s+"_count"])),...net,...derived,row.updated_at,row.closed_at];
  });
  return "\uFEFF"+[fields.join(","),...rows.map(row=>row.map(csvCell).join(","))].join("\r\n")+"\r\n";
}
export async function loadGrowthRecords(context, read) {
  if(context?.allowed!==true||context.access_mode!=="authenticated") throw Error("Authorised COSME sign-in required.");
  if(!Array.isArray(context.sites)||!context.sites.length) throw Error("No authorised monitoring sites returned.");
  const seen=new Set(), siteCodes=new Set(), records=[];
  // Sequential site batches bound request pressure. Any failure aborts the whole file.
  for(const site of context.sites) {
    const code=site?.site_code;
    if(!code||siteCodes.has(code)) throw Error("Invalid or duplicate monitoring site.");
    siteCodes.add(code);
    const [history,counts]=await Promise.all([
      read("ag_reef_sample_rope_cycle_history",{p_site_code:code}),
      read("ag_reef_sample_rope_seed_counts",{p_site_code:code})
    ]);
    if(history?.site_code!==code||counts?.site_code!==code||
      !Array.isArray(history.rows)||!Array.isArray(counts.rows)) throw Error("Incomplete response for "+code);
    const countMap=new Map();
    for(const c of counts.rows) {
      if(!c.cycle_id||countMap.has(c.cycle_id)) throw Error("Invalid seed count for "+code);
      countMap.set(c.cycle_id,c);
    }
    for(const row of history.rows) {
      if(!row.cycle_id||seen.has(row.cycle_id)||!["active","closed"].includes(row.status)) throw Error("Invalid or duplicate cycle for "+code);
      seen.add(row.cycle_id);
      // Preserve incomplete measured trials, but omit empty placeholders.
      if(!row.date_seeded && number(row.initial_weight_kg)===null &&
        stages.slice(1).every(s=>number(row[s+"_kg"])===null)) continue;
      records.push({site,row,counts:countMap.get(row.cycle_id)});
    }
    if([...countMap.keys()].some(id=>!history.rows.some(row=>row.cycle_id===id))) throw Error("Unmatched seed count for "+code);
  }
  records.sort((a,b)=>String(a.site.location).localeCompare(String(b.site.location))||
    String(a.row.date_seeded||"").localeCompare(String(b.row.date_seeded||""))||
    a.site.site_code.localeCompare(b.site.site_code)||a.row.rope_number-b.row.rope_number||
    a.row.cycle_number-b.row.cycle_number);
  return records;
}
export function saveGrowthCsv(records, doc=document, urls=URL) {
  const url=urls.createObjectURL(new Blob([growthCsv(records)],{type:"text/csv;charset=utf-8"}));
  const link=doc.createElement("a");
  link.href=url;
  link.download="COSME_Nursery_Growth_Trials_"+new Date().toISOString().slice(0,10)+".csv";
  doc.body.appendChild(link);
  try {link.click();} finally {link.remove();setTimeout(()=>urls.revokeObjectURL(url),1000);}
}

import {useEffect,useMemo,useState} from 'react';
import {createPortal} from 'react-dom';
import {money,sum,today} from './helpers.js';

const groups={
 'Financial & accounting':[
  ['rent-roll','Rent roll'],['arrears','Aged receivables'],['ledger','Collection ledger'],['utilities','Utility billing'],['expenses','Expenses & maintenance spend'],['deposits','Security deposit liability'],['remittance','Owner remittance'],['etims','eTIMS BII export'],['statement','Tenant statement'],
 ],
 'Occupancy & leases':[
  ['vacancy','Vacancy & turnover'],['leases','Lease expiry & renewals'],['moves','Move-in / move-out activity'],
 ],
 'Operations & maintenance':[
  ['repairs','Maintenance tickets & SLA'],['staff','Staff activity'],
 ],
 'Security & audit':[
  ['audit','Audit trail'],
 ],
};
const columns={
 'rent-roll':['Unit','Tenant','Lease start','Lease end','Monthly rent (KES)','Balance (KES)','Status'],
 arrears:['Tenant','Unit','Bill','Due date','Balance (KES)','Age band'],
 ledger:['Date','Tenant','Method','Reference / receipt','Bill','Status','Amount (KES)'],
 utilities:['Tenant','Bill','Due date','Amount (KES)','Status'],
 expenses:['Date','Category','Description','Supplier','Reference','Status','Amount (KES)'],
 deposits:['Tenant','Unit','Deposit billed (KES)','Paid (KES)','Deducted (KES)','Liability (KES)'],
 remittance:['Description','Amount (KES)'],
 etims:['Seller KRA PIN','Invoice number','Invoice date','Description','Unit price (KES)','Quantity','Amount (KES)'],
 statement:['Date','Entry','Description / reference','Balance impact (KES)','Status'],
 vacancy:['Unit','Monthly rent estimate (KES)','Vacancy duration','Estimated rent lost'],
 leases:['Tenant','Unit','Lease start','Lease end','Days to expiry'],
 moves:['Tenant','Unit','Move-in date','Move-out date','Status'],
 repairs:['Created','Title','Category','Status','Assigned to','Updated'],
 staff:['When','Staff member','Action','Record','Reason'],
 audit:['When','Actor','Action','Record','Reason'],
};
function csvCell(v){return typeof v==='number'&&Number.isFinite(v)?String(v):`"${String(v??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')}"`;}
function download(rows,name){const content='\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n'),url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

export default function ReportsView({data,property,period,setPeriod,api,role='owner'}){
 const [group,setGroup]=useState(Object.keys(groups)[0]),[report,setReport]=useState('rent-roll'),[feePct,setFeePct]=useState('10'),[sellerPin,setSellerPin]=useState(''),[search,setSearch]=useState(''),[statusFilter,setStatusFilter]=useState('all');
 const [residentData,setResidentData]=useState({readings:[],inspections:[]}),[selectedTenant,setSelectedTenant]=useState('');
 useEffect(()=>{let live=true;api?.('/api/resident-tools').then(v=>{if(live)setResidentData(v||{readings:[],inspections:[]});}).catch(()=>{});return()=>{live=false;};},[api,property.id]);
 const properties=data.properties.filter(p=>p.id===property.id),ids=new Set(properties.map(p=>p.id));
 const charges=data.charges.filter(c=>ids.has(c.property_id)),payments=data.payments.filter(p=>ids.has(p.property_id)),credits=(data.creditNotes||[]).filter(x=>ids.has(x.property_id)),units=data.units.filter(u=>ids.has(u.property_id)&&!u.archived),assignments=data.assignments.filter(a=>ids.has(a.property_id)),active=assignments.filter(a=>!a.ended_at),expenses=data.expenses.filter(e=>ids.has(e.property_id)),repairs=(data.repairs||[]).filter(r=>ids.has(r.property_id)),events=(data.workflowEvents||[]).filter(e=>ids.has(e.property_id)),activity=(data.activity||[]).filter(e=>ids.has(e.property_id)),people=data.people.filter(p=>ids.has(p.property_id));
 const tenants=new Map(people.map(p=>[p.id,p])),unitMap=new Map(units.map(u=>[u.id,u]));
 const confirmed=payments.filter(p=>p.status==='Confirmed'),balance=c=>Math.max(0,Number(c.amount)-sum(confirmed.filter(p=>p.charge_id===c.id))-sum(credits.filter(x=>x.charge_id===c.id)));
 const now=new Date(`${today()}T12:00:00`),dayDiff=date=>date?Math.floor((new Date(`${date}T12:00:00`)-now)/86400000):null;
 const rowsByReport=useMemo(()=>{
  const asRows={
   'rent-roll':units.map(u=>{const a=active.find(x=>x.unit_id===u.id),t=a&&tenants.get(a.tenant_id);return [u.title,t?.full_name||'Vacant',a?.starts_on||'',a?.ends_on||'',Number(a?.rent_amount||u.details?.['Monthly rent (KES)']||0),a?sum(charges.filter(c=>c.tenant_id===a.tenant_id).map(balance)):0,a?'Occupied':'Vacant'];}),
   arrears:charges.filter(c=>balance(c)>0).map(c=>{const days=Math.max(0,-(dayDiff(c.due_on)||0));return [tenants.get(c.tenant_id)?.full_name||'Tenant',active.find(a=>a.tenant_id===c.tenant_id)?.unit_id?unitMap.get(active.find(a=>a.tenant_id===c.tenant_id).unit_id)?.title:'',c.description,c.due_on,balance(c),days<=30?'0–30 days':days<=60?'31–60 days':'60+ days'];}),
   ledger:payments.filter(p=>p.paid_on?.startsWith(period)).map(p=>[p.paid_on,tenants.get(p.tenant_id)?.full_name||'Tenant',p.method,p.reference,charges.find(c=>c.id===p.charge_id)?.description||'',p.status,Number(p.amount)]),
   utilities:(residentData.readings||[]).filter(x=>ids.has(x.property_id)&&x.billing_period?.startsWith(period)).map(x=>[tenants.get(x.tenant_id)?.full_name||'Tenant',`${x.previous_reading} → ${x.current_reading} (${x.consumption} units) · ${x.rate_per_unit}/unit`,x.billing_period,Number(x.amount),charges.find(c=>c.id===x.charge_id)?(balance(charges.find(c=>c.id===x.charge_id))?'Outstanding':'Paid'):'Billed']),
   expenses:expenses.filter(e=>!e.paid_on||e.paid_on.startsWith(period)).map(e=>[e.paid_on||e.due_on,e.category||'',e.description||'',e.supplier||'',e.reference||'',e.status,Number(e.amount)]),
   deposits:assignments.filter(a=>Number(a.deposit_amount)>0||charges.some(c=>c.kind==='Deposit'&&(c.assignment_id===a.id||c.tenant_id===a.tenant_id))).map(a=>{const assigned=charges.filter(c=>c.kind==='Deposit'&&c.assignment_id===a.id),ds=assigned.length?assigned:charges.filter(c=>c.kind==='Deposit'&&!c.assignment_id&&c.tenant_id===a.tenant_id),gross=sum(ds.map(c=>Number(c.amount)))||Number(a.deposit_amount||0),paid=sum(confirmed.filter(p=>ds.some(c=>c.id===p.charge_id)).map(p=>Number(p.amount))),settlement=(data.settlements||[]).find(s=>s.assignment_id===a.id),held=Number(settlement?.received??paid),deductions=Number(settlement?.deduction??settlement?.deduction_amount??0),settled=settlement?.status==='Settled',liability=settled?0:Math.max(0,held-deductions);return [tenants.get(a.tenant_id)?.full_name||'Tenant',unitMap.get(a.unit_id)?.title||'',gross,paid,deductions,liability];}),
   vacancy:units.filter(u=>!active.some(a=>a.unit_id===u.id)).map(u=>[u.title,Number(u.details?.['Monthly rent (KES)']||0),'Not recorded','Not calculated']),
   leases:active.filter(a=>a.ends_on).map(a=>[tenants.get(a.tenant_id)?.full_name||'Tenant',unitMap.get(a.unit_id)?.title||'',a.starts_on||'',a.ends_on,dayDiff(a.ends_on)]),
   moves:assignments.map(a=>[tenants.get(a.tenant_id)?.full_name||'Tenant',unitMap.get(a.unit_id)?.title||'',a.starts_on||'',a.ended_at||'',a.ended_at?'Moved out':'Active']),
   repairs:repairs.filter(r=>!r.created_at||r.created_at.startsWith(period)).map(r=>[r.created_at?.slice(0,10)||'',r.title||'',r.category||'',r.status||'',tenants.get(r.assigned_to)?.full_name||'',r.updated_at?.slice(0,10)||'']),
   staff:(events.length?events:activity).filter(e=>!e.created_at||e.created_at.startsWith(period)).map(e=>[e.created_at?new Date(e.created_at).toLocaleString():'',tenants.get(e.actor_id)?.full_name||'Management',e.action||e.description||'',e.entity_type||e.record_type||'',e.reason||'']),
   audit:events.filter(e=>!e.created_at||e.created_at.startsWith(period)).map(e=>[e.created_at?new Date(e.created_at).toLocaleString():'',tenants.get(e.actor_id)?.full_name||'Management',e.action||'',`${e.entity_type||'record'} ${e.entity_id||''}`,e.reason||'']),
   etims:charges.filter(c=>c.due_on?.startsWith(period)&&c.kind!=='Deposit').map(c=>[sellerPin,`NH-${String(c.id).replaceAll('-','').slice(0,16)}`,c.created_at?.slice(0,10)||c.due_on,c.description,Number(c.amount),1,Number(c.amount)]),
   statement:(()=>{const t=people.find(p=>p.id===(selectedTenant||people.find(x=>x.role==='tenant')?.id));if(!t)return [];const start=`${period}-01`,end=new Date(Date.UTC(Number(period.slice(0,4)),Number(period.slice(5,7)),0)).toISOString().slice(0,10),tc=charges.filter(c=>c.tenant_id===t.id&&c.due_on<=end),tp=payments.filter(p=>p.tenant_id===t.id&&p.paid_on<=end&&p.status==='Confirmed'),tn=credits.filter(n=>n.tenant_id===t.id&&n.created_at.slice(0,10)<=end),opening=sum(tc.filter(c=>c.due_on<start).map(c=>Number(c.amount)))-sum(tp.filter(p=>p.paid_on<start).map(p=>Number(p.amount)))-sum(tn.filter(n=>n.created_at.slice(0,10)<start).map(n=>Number(n.amount))),rows=tc.filter(c=>c.due_on>=start).map(c=>[c.due_on,'Bill',c.description,Number(c.amount),'Billed']).concat(tp.filter(p=>p.paid_on>=start).map(p=>[p.paid_on,'Payment',`${p.method} · ${p.reference}`,-Number(p.amount),'Confirmed']),credits.filter(n=>n.tenant_id===t.id&&n.created_at.slice(0,10)>=start&&n.created_at.slice(0,10)<=end).map(n=>[n.created_at.slice(0,10),'Credit note',n.reason,-Number(n.amount),'Applied'])).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));return [['', 'Opening balance','Brought forward',opening,'Opening'],...rows,['','Closing balance','Balance at period end',opening+sum(rows.map(r=>r[3])),'Closing']];})(),
  };
  if(report==='remittance'){
   const monthly=confirmed.filter(p=>p.paid_on?.startsWith(period)&&charges.find(c=>c.id===p.charge_id)?.kind!=='Deposit'),collected=sum(monthly.map(p=>Number(p.amount))),paidExpenses=sum(expenses.filter(e=>e.status==='Paid'&&e.paid_on?.startsWith(period)).map(e=>Number(e.amount))),fee=Math.max(0,Math.min(100,Number(feePct)||0)),feeAmount=collected*fee/100;
   return [['Rent & operating collections',collected],['Expenses paid',-paidExpenses],['Management fee ('+fee+'%)',-feeAmount],['Net remittance estimate',collected-paidExpenses-feeAmount]];
  }
  return asRows[report]||[];
 },[report,property.id,units,active,tenants,charges,confirmed,credits,period,expenses,assignments,repairs,events,activity,data.settlements,unitMap,feePct,residentData,selectedTenant,people,payments,sellerPin]);
 const headers=columns[report],title=Object.values(groups).flat().find(x=>x[0]===report)?.[1]||'Report';
 const statusIndex=headers.findIndex(h=>/status|age band/i.test(h));
 const statusOptions=statusIndex<0?[]:[...new Set(rowsByReport.map(row=>String(row[statusIndex]??'')).filter(Boolean))].sort();
 const filteredRows=rowsByReport.filter(row=>{const text=String(search||'').trim().toLowerCase();const matchesSearch=!text||row.some(value=>String(value??'').toLowerCase().includes(text));const matchesStatus=statusFilter==='all'||String(row[statusIndex]??'')===statusFilter;return matchesSearch&&matchesStatus;});
 const exportRows=[['NestHub · '+property.name],['Location',property.address||''],['Report',title],['Period',period],[],headers,...filteredRows,[],['NestHub Property Management · © 2026','Version 1.0']];
 const managerGroups={'Financial & accounting':groups['Financial & accounting'].filter(([id])=>!['remittance','etims'].includes(id)),'Occupancy & leases':groups['Occupancy & leases'],'Operations & maintenance':groups['Operations & maintenance']};
 const visibleGroups=role==='manager'?managerGroups:groups,categories=Object.keys(visibleGroups);
 return <div className="op-report-suite">
  <div className="op-section-actions"><label className="op-field"><span>Report month</span><input type="month" value={period} onChange={e=>e.target.value&&setPeriod(e.target.value)}/></label><button className="op-btn" onClick={()=>window.print()}>Export PDF</button><button className="op-btn" onClick={()=>download(exportRows,`NestHub-${report}-${period}.csv`)}>Export CSV / Excel</button></div>
  <div className="op-report-brand"><img src={`${import.meta.env.BASE_URL}brand/owner-mark.svg`} alt="NestHub"/><div><strong>NestHub · {property.name}</strong><span>{property.address||'Property address not set'} · {property.ownership_mode==='agency'?`Managed by ${property.agency_name||'agency'}`:`Owned by ${property.landlord_name||'owner'}`}</span></div><small>{period}</small></div>
  <nav className="op-report-categories" aria-label="Report categories">{categories.map(c=><button key={c} className={group===c?'active':''} onClick={()=>{setGroup(c);setReport(visibleGroups[c][0][0]);}}>{c}</button>)}</nav>
  <div className="op-report-submodules" aria-label="Reports in selected category">{visibleGroups[group].map(([id,label])=><button key={id} className={report===id?'active':''} onClick={()=>setReport(id)}>{label}</button>)}</div>
  <div className="op-filter-bar" aria-label="Filter report records"><label><span>Search this report</span><input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search names, units, references…"/></label>{statusOptions.length>0&&<label><span>Filter by {headers[statusIndex].toLowerCase()}</span><select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="all">All records</option>{statusOptions.map(s=><option key={s}>{s}</option>)}</select></label>}<small>Showing {filteredRows.length} of {rowsByReport.length}</small></div>
  {report==='remittance'&&<section className="op-panel"><label className="op-field"><span>Management fee %</span><input type="number" min="0" max="100" step="0.1" value={feePct} onChange={e=>setFeePct(e.target.value)}/></label><p className="op-help">Estimate from confirmed collections and paid expenses. This report does not initiate a landlord payout.</p></section>}
  {report==='statement'&&<section className="op-panel"><label className="op-field"><span>Tenant</span><select value={selectedTenant} onChange={e=>setSelectedTenant(e.target.value)}><option value="">Select a tenant</option>{people.filter(p=>p.role==='tenant').map(t=><option key={t.id} value={t.id}>{t.full_name}</option>)}</select></label></section>}
  {report==='etims'&&<section className="op-panel"><label className="op-field"><span>Seller KRA PIN (written only to the downloaded file)</span><input value={sellerPin} onChange={e=>setSellerPin(e.target.value)} maxLength={20}/></label><p className="op-help">CSV uses the current operational fields. Confirm it against KRA’s current eTIMS BII template before upload; this export is not a direct eTIMS submission.</p></section>}
  <section className="op-panel op-report-print"><header><div><p className="op-eyebrow">{property.name.toUpperCase()} · {period}</p><h2>{title}</h2></div><span>{filteredRows.length} records</span></header>
   {filteredRows.length?<div className="op-report-table-wrap"><table className="op-report-table"><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{filteredRows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{typeof v==='number'&&/KES|amount|balance|rent|liability|payout|expense/i.test(headers[j])?money(v):String(v??'—')}</td>)}</tr>)}</tbody></table></div>:<p className="op-help">{rowsByReport.length?'No records match these filters.':'No records are available for this report and period.'}</p>}
   <footer className="op-report-footer op-report-footer-screen"><span><b>Nest</b><strong>Hub</strong> Property Management · © 2026</span><span>Version 1.0</span></footer>
  </section>
  {['utilities','vacancy','repairs'].includes(report)&&<p className="op-help">Some detail depends on data currently recorded in NestHub. Vacancy duration and repair resolution cost are not stored yet, so those values are shown as unavailable rather than estimated.</p>}
  <p className="op-help op-report-export-note">CSV opens in Excel and other spreadsheet apps. PDF uses the browser print dialog; choose “Save as PDF”.</p>
  {createPortal(<footer className="op-report-footer op-report-footer-print"><span><b>Nest</b><strong>Hub</strong> Property Management · © 2026</span><span>Version 1.0</span></footer>,document.body)}
 </div>;
}

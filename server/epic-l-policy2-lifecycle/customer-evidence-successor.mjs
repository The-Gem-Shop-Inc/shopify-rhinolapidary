// Customer evidence extension for the explicitly selected B11D5 successor profile.
import inventory from '../../data/epic-l-policy2-b11f4-lifecycle.json' with {type:'json'};
import policy from '../../data/epic-l-policy2-b11b-evidence-policy.json' with {type:'json'};
import {canonical,fail,hashDocument,hexDigest} from './archive-format.mjs';
import {validateBatch,limits} from './evidence-processor.mjs';
const history=Object.entries(inventory.tables).filter(([,v])=>v.strategy!=='EXCLUDE_AUTHORITY_OR_CONFIGURATION').map(([n])=>n);
const ensure=(ok)=>{if(!ok)fail('ARCHIVE_OBJECT_DEPENDENCIES');};
const ordered=a=>a.map(canonical).sort();
export const customerTables=Object.fromEntries(Object.entries(inventory.tables).map(([n,v])=>[n,{recovery:history.includes(n)?'RESTRICTED_RECORDS':'EXCLUDE_WORKSPACE_AUTHORITY',fields:Object.fromEntries(v.fields.map(f=>[f,'EXCLUDE/EXCLUDE/EXCLUDE/INCLUDE']))}]));
export const customerViews=inventory.views;
export const customerProfileDigest=hashDocument(inventory);
function target(rows,g){
 const r=rows.intake_receipts.find(x=>x.receipt_id===g.receipt_id);
 ensure(r?.state==='COMPLETED'&&r.production_authority===0&&r.customer_activation_permitted===0&&['REGISTRATION','SUPPORT'].includes(r.submission_kind));
 const t=r.submission_kind==='REGISTRATION'?rows.private_registrations.find(x=>x.registration_id===g.target_ref):rows.private_support_cases.find(x=>x.case_reference===g.target_ref);
 ensure(t&&t.receipt_id===r.receipt_id&&t.customer_reference===r.customer_reference);
 const v=JSON.parse(t.record_json).version;ensure(Number.isInteger(v)&&v>=g.target_version);
 return {group:g.reference,receipt:r.receipt_id,subject:r.customer_reference,kind:r.submission_kind,target:g.target_ref,version:v,state:t.state??JSON.parse(t.record_json).state,safety:t.safety_disposition??null};
}
export function customerDependencies(rows){
 if(!rows.b11f4_groups)return [];
 const deps=[],groups=rows.b11f4_groups,stored=rows.b11f4_stored,claims=rows.b11f4_inspections,results=rows.b11f4_inspection_results,previews=rows.b11f4_preview_stored,decisions=rows.b11f4_review_decisions;
 const slots=new Set(),refs=new Set();
 for(const g of groups){
  target(rows,g);ensure(/^b11f4_[a-f0-9-]{36}$/.test(g.reference)&&policy.purposes[g.purpose]?.sources.includes('CUSTOMER')===true);
  const files=JSON.parse(g.manifest_json);validateBatch(files);
  ensure(files.every(f=>canonical(Object.keys(f).sort())===canonical(['digest','mediaType','reference','size'])));
  for(const [slot,f] of files.entries()){
   const key='b11f4/'+g.reference+'/'+slot+'/',id=g.reference+':'+slot;
   ensure(!slots.has(id));slots.add(id);
   const s=stored.find(x=>x.group_ref===g.reference&&x.slot===slot);
   ensure(!s||s.digest===f.digest);
   deps.push({key:key+'original',size:f.size,digest:f.digest,confirmed:!!s,removed:false,preview:false});
   const c=claims.find(x=>x.group_ref===g.reference&&x.slot===slot);if(!c)continue;
   ensure(s&&c.original_digest===f.digest&&!refs.has(c.reference));refs.add(c.reference);
   const r=results.find(x=>x.claim_ref===c.reference),p=previews.find(x=>x.claim_ref===c.reference),d=decisions.find(x=>x.claim_ref===c.reference);
   if(r?.status==='CANDIDATE'){
    ensure(hexDigest(r.preview_digest)&&Number.isInteger(r.preview_size)&&r.preview_size>0&&r.preview_size<=limits.previewBytes&&(!p||p.digest===r.preview_digest)&&(!d||p&&d.digest===p.digest&&d.actor_ref!==c.actor_ref));
    deps.push({key:key+'preview',size:r.preview_size,digest:r.preview_digest,confirmed:!!p,removed:false,preview:true});
   }else ensure(!p&&!d);
  }
 }
 ensure(stored.every(x=>slots.has(x.group_ref+':'+x.slot))&&claims.every(x=>refs.has(x.reference))&&[results,previews,decisions].every(a=>a.every(x=>refs.has(x.claim_ref)))&&[rows.b11f4_renewals,rows.b11f4_review_grants].every(a=>a.every(x=>groups.some(g=>g.reference===x.group_ref))));
 return deps;
}
export function customerRestrictionState(rows){
 if(!rows.b11f4_groups)return undefined;
 customerDependencies(rows);
 return {policy:'PRESERVE_ALL_PENDING_APPROVED_POLICY',historyDigest:hashDocument(Object.fromEntries(history.map(n=>[n,ordered(rows[n])]))),targets:rows.b11f4_groups.map(g=>target(rows,g)).sort((a,b)=>a.group.localeCompare(b.group,'en'))};
}
export function customerPendingClaims(rows){return (rows.b11f4_inspections??[]).filter(c=>!rows.b11f4_inspection_results.some(r=>r.claim_ref===c.reference)).length;}
export function reconcileCustomerEvidence(data,captured,current){
 if(!data.b11f4_groups)return;
 // No physical customer disposition or historical rollback is authorized. Require recapture after changes.
 if(!captured||!current||canonical(captured)!==canonical(current))fail('RECOVERY_CUSTOMER_EVIDENCE_CHANGED');
 for(const g of data.b11f4_review_grants){g.active=0;g.version++;}
 for(const [n,v] of Object.entries(inventory.tables))if(v.strategy==='EXCLUDE_AUTHORITY_OR_CONFIGURATION'&&data[n].length)fail('RECOVERY_CUSTOMER_AUTHORITY');
}

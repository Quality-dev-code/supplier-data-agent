import React,{useState} from 'react';
import {supabase} from './lib/supabase';
import {FileUp,FileCheck,Plus,RefreshCw,Sparkles} from 'lucide-react';
const maxBytes=18*1024*1024;
const num=v=>{const n=Number(String(v??'').replace(/,/g,''));return Number.isFinite(n)?n:0};
const allowed={'application/pdf':1,'image/jpeg':1,'image/png':1,'image/webp':1};
function dateValue(v){const s=String(v||'').trim();if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;const m=s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/);if(!m)return '';let y=+m[3];if(y<100)y+=2000;const d=new Date(y,+m[2]-1,+m[1]);return d.getFullYear()===y&&d.getMonth()===+m[2]-1&&d.getDate()===+m[1]?d.toISOString().slice(0,10):'';}
function toBase64(file){return new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>{const s=String(r.result||'');ok(s.slice(s.indexOf(',')+1));};r.onerror=()=>no(new Error('Could not read invoice file.'));r.readAsDataURL(file);});}
export default function InvoiceImport({suppliers,onImported}){
 const [file,setFile]=useState(null),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [supplier,setSupplier]=useState(''),[invoice,setInvoice]=useState(''),[date,setDate]=useState(new Date().toISOString().slice(0,10)),[rows,setRows]=useState([]),[analysis,setAnalysis]=useState(null),[currency,setCurrency]=useState('INR');
 async function upload(e){
  const f=e.target.files?.[0];if(!f)return;setFile(f);setRows([]);setAnalysis(null);setBusy(true);setError('');
  try{
   if(!allowed[f.type])throw new Error('Upload a PDF, JPG, PNG or WEBP invoice.');
   if(f.size>maxBytes)throw new Error('File exceeds 18 MB. Please compress it and retry.');
   const {data:{session}}=await supabase.auth.getSession();if(!session?.access_token)throw new Error('Please sign in again.');
   setStatus('Preparing invoice…');const data=await toBase64(f);
   setStatus('Gemini is analysing all pages and identifying the actual invoice item table…');
   const r=await fetch('/api/invoice-extract',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+session.access_token},body:JSON.stringify({fileName:f.name,mimeType:f.type,data})});
   const result=await r.json();if(!r.ok)throw new Error(result.error||'Gemini invoice analysis failed.');
   const x=result.invoice||{};setSupplier(x.supplier_name||'');setInvoice(x.invoice_number||'');setDate(dateValue(x.invoice_date)||new Date().toISOString().slice(0,10));setCurrency(x.currency||'INR');
   const extracted=(x.items||[]).map(v=>({item_description:String(v.item_description||'').trim(),specification:String(v.specification||v.hsn_sac||''),quantity:num(v.quantity),unit:String(v.unit||'Nos'),unit_rate:num(v.unit_rate),gst_percent:num(v.gst_percent),line_amount:num(v.line_amount),confidence:v.confidence||'medium',source_text:v.source_text||''})).filter(v=>v.item_description.length>1);
   setRows(extracted);setAnalysis({model:result.model||'Gemini',warnings:x.warnings||[],page_count:x.page_count});
   if(!extracted.length)setError('Gemini could not identify reliable item rows. No GST or summary rows were added. You can add rows manually.');
  }catch(x){setError(x.message||'Invoice analysis failed.');}finally{setBusy(false);setStatus('');}
 }
 const update=(i,k,v)=>setRows(a=>a.map((r,j)=>i===j?{...r,[k]:v}:r));
 async function save(){
  if(!supplier.trim()||!rows.length){setError('Supplier and at least one item are required.');return;}
  if(!date){setError('Invoice date is required.');return;}
  if(rows.some(x=>!x.item_description.trim()||num(x.quantity)<=0||num(x.unit_rate)<0||num(x.gst_percent)<0||num(x.gst_percent)>100)){setError('Check each item description, quantity, rate and GST percentage.');return;}
  setBusy(true);setError('');setStatus('Saving original invoice and purchase entries…');let path='';
  try{
   const {data:{user}}=await supabase.auth.getUser();if(!user)throw new Error('Session expired. Sign in again.');
   let s=suppliers.find(x=>x.supplier_name?.trim().toLowerCase()===supplier.trim().toLowerCase()),sid=s?.id;
   if(!sid){const q=await supabase.from('suppliers').insert({supplier_name:supplier.trim(),supplier_type:'Other',city:'Coimbatore',state:'Tamil Nadu'}).select('id').single();if(q.error)throw q.error;sid=q.data.id;}
   if(invoice.trim()){const q=await supabase.from('purchases').select('id').eq('supplier_id',sid).eq('invoice_number',invoice.trim()).limit(1);if(q.error)throw q.error;if(q.data?.length)throw new Error('This invoice number already exists for this supplier.');}
   path=user.id+'/'+Date.now()+'_'+file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
   const up=await supabase.storage.from('purchase-invoices').upload(path,file,{contentType:file.type,upsert:false});if(up.error)throw up.error;
   const payload=rows.map(x=>({supplier_id:sid,purchase_date:date,item_description:x.item_description.trim(),specification:x.specification||'',quantity:num(x.quantity),unit:x.unit||'Nos',unit_rate:num(x.unit_rate),gst_percent:num(x.gst_percent),total_amount:num(x.line_amount)>0?num(x.line_amount):num(x.quantity)*num(x.unit_rate)*(1+num(x.gst_percent)/100),invoice_number:invoice.trim()||null,invoice_file_path:path,remarks:'Gemini AI extraction from '+file.name+'; currency '+currency}));
   const saved=await supabase.from('purchases').insert(payload);if(saved.error)throw saved.error;
   setRows([]);setFile(null);setAnalysis(null);setInvoice('');setSupplier('');setStatus('Saved '+payload.length+' purchase item(s). Original invoice securely stored.');onImported?.();
  }catch(x){if(path)await supabase.storage.from('purchase-invoices').remove([path]);setError(x.message||'Could not save invoice.');setStatus('');}finally{setBusy(false);}
 }
 return <section className="panel invoice-import">
  <div className="panel-head"><div><h2>Import purchase invoice</h2><p className="muted">Gemini AI analyses the full invoice, including item rows and tax summaries.</p></div><FileCheck/></div>
  <label className="upload-drop"><Sparkles size={23}/><strong>{file?file.name:'Upload purchase invoice for AI extraction'}</strong><span>PDF · JPG · PNG · WEBP · Max 18 MB · Gemini AI</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={upload}/></label>
  {busy&&<p className="muted"><RefreshCw size={14}/> {status||'Processing…'}</p>}{error&&<div className="error-banner">{error}</div>}
  {!!file&&<><div className="advance-filters"><label>Supplier name<input value={supplier} onChange={e=>setSupplier(e.target.value)} list="invoice-suppliers"/><datalist id="invoice-suppliers">{suppliers.map(s=><option key={s.id} value={s.supplier_name}/>)}</datalist></label><label>Invoice number<input value={invoice} onChange={e=>setInvoice(e.target.value)}/></label><label>Invoice date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label></div>
  {analysis&&<p className="muted">Analysed by {analysis.model}{analysis.page_count?' · '+analysis.page_count+' pages':''}. Verify all values before saving.</p>}
  {analysis?.warnings?.length>0&&<div className="notice">{analysis.warnings.join(' · ')}</div>}
  <p className="muted">GST/CGST/SGST/IGST summaries and totals are not purchase items. Check extracted rows against the original invoice.</p>
  <div className="table-wrap"><table><thead><tr><th>ITEM DESCRIPTION</th><th>SPECIFICATION / HSN</th><th>QTY</th><th>UNIT</th><th>RATE ₹</th><th>GST %</th><th>CONFIDENCE</th><th></th></tr></thead><tbody>{rows.map((r,i)=><tr key={i}><td><input className="extracted-edit" value={r.item_description} onChange={e=>update(i,'item_description',e.target.value)}/></td><td><input className="extracted-edit" value={r.specification} onChange={e=>update(i,'specification',e.target.value)}/></td><td><input type="number" min="0" step="0.001" value={r.quantity} onChange={e=>update(i,'quantity',e.target.value)}/></td><td><input value={r.unit} onChange={e=>update(i,'unit',e.target.value)}/></td><td><input type="number" min="0" step="0.01" value={r.unit_rate} onChange={e=>update(i,'unit_rate',e.target.value)}/></td><td><input type="number" min="0" max="100" value={r.gst_percent} onChange={e=>update(i,'gst_percent',e.target.value)}/></td><td>{r.confidence}</td><td><button className="text-btn" onClick={()=>setRows(a=>a.filter((_,j)=>j!==i))}>Remove</button></td></tr>)}</tbody></table></div>
  <div className="advance-actions"><button className="secondary" onClick={()=>setRows(a=>[...a,{item_description:'',specification:'',quantity:1,unit:'Nos',unit_rate:0,gst_percent:0,line_amount:0,confidence:'manual'}])}><Plus size={15}/> Add item</button><button className="primary" disabled={busy||!rows.length} onClick={save}>Save invoice & purchase entries</button></div></>}
  {!!status&&!busy&&<p className="notice">{status}</p>}
 </section>;
}

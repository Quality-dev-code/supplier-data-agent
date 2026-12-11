import React,{useState} from 'react';
import {supabase} from './lib/supabase';
import * as pdfjs from 'pdfjs-dist';
import {createWorker} from 'tesseract.js';
import {FileUp,FileCheck,Plus} from 'lucide-react';

pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
const num=v=>{const n=Number(String(v??'').replace(/,/g,''));return Number.isFinite(n)?n:0};
const dateISO=(d,m,y)=>{let yy=Number(y);if(yy<100)yy+=2000;return yy+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0')};

async function invoiceText(file,setStatus){
 const ext=file.name.split('.').pop().toLowerCase();
 if(ext==='pdf'){
  const pdf=await pdfjs.getDocument({data:await file.arrayBuffer()}).promise;let all='';
  for(let i=1;i<=pdf.numPages;i++){
   setStatus('Reading invoice page '+i+' / '+pdf.numPages);
   const page=await pdf.getPage(i),c=await page.getTextContent();
   const grouped=new Map();
   for(const item of c.items){if(!item.str?.trim())continue;const y=Math.round(item.transform?.[5]||0);grouped.set(y,[...(grouped.get(y)||[]),item.str]);}
   let t=[...grouped.entries()].sort((a,b)=>b[0]-a[0]).map(x=>x[1].join(' ')).join('\n');
   if(t.trim().length<25){const vp=page.getViewport({scale:2}),canvas=document.createElement('canvas');canvas.width=vp.width;canvas.height=vp.height;await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport:vp}).promise;const w=await createWorker('eng');try{t=(await w.recognize(canvas)).data.text;}finally{await w.terminate();}}
   all+='\n'+t;
  }return all;
 }
 if(['png','jpg','jpeg','webp','bmp'].includes(ext)){setStatus('Reading invoice image…');const w=await createWorker('eng');try{return (await w.recognize(file)).data.text;}finally{await w.terminate();}}
 throw new Error('Upload a PDF, JPG, PNG, WEBP or BMP invoice.');
}

function parseInvoice(raw){
 const lines=raw.split(/[\r\n]+/).map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean);
 const first=re=>{const l=lines.find(x=>re.test(x));return l?l.replace(re,'').replace(/^[:#\- ]+/,'').trim():''};
 const inv=first(/(?:invoice\s*(?:no|number|#)|bill\s*(?:no|number))\s*[:#-]?/i).split(/\s{2,}|\s+(?:date|dated)\b/i)[0];
 const dateText=lines.find(x=>/(?:invoice\s*date|dated|\bdate\b)/i.test(x)&&/\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}/.test(x))||'';
 const dm=dateText.match(/(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/);
 let date=new Date().toISOString().slice(0,10);if(dm)date=dateISO(dm[1],dm[2],dm[3]);
 const supplier=lines.find(x=>/(private limited|pvt\.?\s*ltd|industries|engineering|traders|enterprises|corporation|technologies|solutions)/i.test(x)&&x.length<120)||'';
 const gstLine=lines.find(x=>/(?:gst\s*%|gst rate|tax rate)/i.test(x))||'';
 const gstMatch=gstLine.match(/(\d{1,2}(?:\.\d+)?)\s*%/);const gstDefault=gstMatch?num(gstMatch[1]):0;
 const items=[];
 const skip=/(?:subtotal|grand total|total amount|cgst|sgst|igst|taxable value|round off|amount in words|invoice no|gstin|state code|phone|mobile|email|website|bank details|terms and conditions)/i;
 for(const line of lines){
  if(line.length<8||skip.test(line))continue;
  // Typical printed line: Sl No Description HSN Qty Unit Rate Amount
  const matches=[...line.matchAll(/\d[\d,]*(?:\.\d{1,3})?/g)];
  if(matches.length<3)continue;
  const vals=matches.map(m=>num(m[0]));if(vals.some(v=>!Number.isFinite(v)))continue;
  const last=vals[vals.length-1];if(last<=0)continue;
  let qty=1,rate=last,amount=last;
  if(vals.length>=4){qty=vals[vals.length-3]||1;rate=vals[vals.length-2]||last;amount=last;}
  else {qty=vals[vals.length-2]||1;rate=last;amount=qty*rate;}
  const desc=line.slice(0,matches[Math.max(0,matches.length-(vals.length>=4?4:2))]?.index??line.length).replace(/^\s*\d+\s*/, '').replace(/[|:;\-]+$/,'').trim();
  if(desc.length<3||/^(?:qty|quantity|hsn|code|rate|amount|description|sl|sr)$/i.test(desc))continue;
  // Avoid treating HSN-only and summary rows as products.
  items.push({item_description:desc.slice(0,220),specification:'',quantity:qty>0?qty:1,unit:'Nos',unit_rate:rate>0?rate:amount/(qty||1),gst_percent:gstDefault});
 }
 const unique=[];const seen=new Set();for(const x of items){const k=x.item_description.toLowerCase();if(!seen.has(k)){seen.add(k);unique.push(x);}}
 return {inv,date,supplier,items:unique.slice(0,60)};
}

export default function InvoiceImport({suppliers,onImported}){
 const [file,setFile]=useState(null),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [supplier,setSupplier]=useState(''),[invoice,setInvoice]=useState(''),[date,setDate]=useState(new Date().toISOString().slice(0,10)),[rows,setRows]=useState([]);
 async function upload(e){const f=e.target.files?.[0];if(!f)return;setFile(f);setBusy(true);setError('');setStatus('Starting document extraction…');try{const t=await invoiceText(f,setStatus),p=parseInvoice(t);setInvoice(p.inv);setDate(p.date);setSupplier(p.supplier);setRows(p.items);if(!p.items.length)setError('The document was read, but item rows were not confidently detected. Enter the rows below before saving.');}catch(x){setError(x.message||'Could not read invoice.');}finally{setBusy(false);setStatus('');}}
 function update(i,k,v){setRows(a=>a.map((r,j)=>i===j?{...r,[k]:v}:r));}
 async function save(){
  if(!rows.length||!supplier.trim()){setError('Supplier and at least one item are required.');return;}
  if(!date){setError('Invoice date is required.');return;}
  setBusy(true);setError('');setStatus('Saving invoice document and purchase entries…');
  try{
   const {data:{user}}=await supabase.auth.getUser();if(!user)throw new Error('Your session expired. Sign in again.');
   let s=suppliers.find(x=>x.supplier_name?.trim().toLowerCase()===supplier.trim().toLowerCase());let sid=s?.id;
   if(!sid){const r=await supabase.from('suppliers').insert({supplier_name:supplier.trim(),supplier_type:'Other',city:'Coimbatore',state:'Tamil Nadu'}).select('id').single();if(r.error)throw r.error;sid=r.data.id;}
   if(invoice.trim()){const dupe=await supabase.from('purchases').select('id').eq('supplier_id',sid).eq('invoice_number',invoice.trim()).limit(1);if(dupe.error)throw dupe.error;if(dupe.data?.length)throw new Error('This invoice number is already present for this supplier. Check the Purchase Register to avoid duplicate entries.');}
   const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,'_');const path=user.id+'/'+Date.now()+'_'+safeName;
   const uploaded=await supabase.storage.from('purchase-invoices').upload(path,file,{contentType:file.type||'application/octet-stream',upsert:false});if(uploaded.error)throw uploaded.error;
   const payload=rows.filter(x=>x.item_description.trim()).map(x=>({supplier_id:sid,purchase_date:date,item_description:x.item_description.trim(),specification:x.specification||'',quantity:num(x.quantity),unit:x.unit||'Nos',unit_rate:num(x.unit_rate),gst_percent:num(x.gst_percent),total_amount:num(x.quantity)*num(x.unit_rate)*(1+num(x.gst_percent)/100),invoice_number:invoice.trim()||null,invoice_file_path:path,remarks:'Imported from '+file.name}));
   if(!payload.length)throw new Error('No valid item rows to save.');
   const saved=await supabase.from('purchases').insert(payload);if(saved.error){await supabase.storage.from('purchase-invoices').remove([path]);throw saved.error;}
   setRows([]);setFile(null);setInvoice('');setSupplier('');setStatus('Saved '+payload.length+' purchase item(s). Original invoice is securely stored with the entries.');onImported?.();
  }catch(x){setError(x.message||'Could not save invoice entries.');setStatus('');}
  finally{setBusy(false);}
 }
 return <section className="panel invoice-import">
  <div className="panel-head"><div><h2>Import purchase invoice</h2><p className="muted">Upload a supplier invoice. Extracted details are reviewed once, then saved with the original document.</p></div><FileCheck/></div>
  <label className="upload-drop"><FileUp size={23}/><strong>{file?file.name:'Upload purchase invoice'}</strong><span>PDF · JPG · PNG · WEBP · Max 20 MB</span><input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.bmp,application/pdf,image/*" onChange={upload}/></label>
  {busy&&<p className="muted">{status||'Processing invoice…'}</p>}{error&&<div className="error-banner">{error}</div>}
  {!!file&&<><div className="advance-filters"><label>Supplier name<input value={supplier} onChange={e=>setSupplier(e.target.value)} list="invoice-suppliers"/><datalist id="invoice-suppliers">{suppliers.map(s=><option key={s.id} value={s.supplier_name}/>)}</datalist></label><label>Invoice number<input value={invoice} onChange={e=>setInvoice(e.target.value)}/></label><label>Invoice date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label></div>
  <p className="muted">Check the extracted values below. OCR can confuse digits, quantities and rates; confirm against the uploaded invoice before saving. GST defaults to 0% unless detected.</p>
  <div className="table-wrap"><table><thead><tr><th>ITEM DESCRIPTION</th><th>SPECIFICATION</th><th>QTY</th><th>UNIT</th><th>RATE ₹</th><th>GST %</th><th></th></tr></thead><tbody>{rows.map((r,i)=><tr key={i}><td><input className="extracted-edit" value={r.item_description} onChange={e=>update(i,'item_description',e.target.value)}/></td><td><input className="extracted-edit" value={r.specification} onChange={e=>update(i,'specification',e.target.value)}/></td><td><input type="number" min="0" step="0.001" value={r.quantity} onChange={e=>update(i,'quantity',e.target.value)}/></td><td><input value={r.unit} onChange={e=>update(i,'unit',e.target.value)}/></td><td><input type="number" min="0" step="0.01" value={r.unit_rate} onChange={e=>update(i,'unit_rate',e.target.value)}/></td><td><input type="number" min="0" max="100" step="0.01" value={r.gst_percent} onChange={e=>update(i,'gst_percent',e.target.value)}/></td><td><button className="text-btn" onClick={()=>setRows(a=>a.filter((_,j)=>j!==i))}>Remove</button></td></tr>)}</tbody></table></div>
  <div className="advance-actions"><button className="secondary" onClick={()=>setRows(a=>[...a,{item_description:'',specification:'',quantity:1,unit:'Nos',unit_rate:0,gst_percent:0}])}><Plus size={15}/> Add item</button><button className="primary" disabled={busy||!rows.length} onClick={save}>Save invoice & purchase entries</button></div></>}
  {!!status&&!busy&&<p className="notice">{status}</p>}
 </section>;
}

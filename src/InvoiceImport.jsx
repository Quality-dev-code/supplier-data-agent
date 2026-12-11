import React,{useState} from 'react';
import {supabase} from './lib/supabase';
import * as pdfjs from 'pdfjs-dist';
import {createWorker} from 'tesseract.js';
import {FileUp,FileCheck,Plus,Trash2} from 'lucide-react';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
const money=n=>Number.isFinite(Number(n))?Number(n):0;
async function invoiceText(file,setStatus){
 const ext=file.name.split('.').pop().toLowerCase();
 if(ext==='pdf'){const pdf=await pdfjs.getDocument({data:await file.arrayBuffer()}).promise;let all='';for(let i=1;i<=pdf.numPages;i++){setStatus('Reading invoice page '+i+' / '+pdf.numPages);const page=await pdf.getPage(i),c=await page.getTextContent();let t=c.items.map(x=>x.str).join(' ');if(t.trim().length<20){const vp=page.getViewport({scale:2}),canvas=document.createElement('canvas');canvas.width=vp.width;canvas.height=vp.height;await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport:vp}).promise;const w=await createWorker('eng');t=(await w.recognize(canvas)).data.text;await w.terminate();}all+='\\n'+t;}return all;}
 if(['png','jpg','jpeg','webp','bmp'].includes(ext)){setStatus('Reading invoice image…');const w=await createWorker('eng');const t=(await w.recognize(file)).data.text;await w.terminate();return t;}
 throw new Error('Invoice import currently supports PDF and image files.');}
function parseInvoice(text){
 const lines=text.split(/[\\r\\n]+/).map(x=>x.trim()).filter(Boolean);
 const find=(re)=>{const l=lines.find(x=>re.test(x));return l?l.replace(re,'').replace(/^[:#\\- ]+/,'').trim():''};
 const inv=find(/(?:invoice\\s*(?:no|number|#)|bill\\s*no)\\s*[:#-]?/i);
 const dateLine=lines.find(x=>/(?:invoice\\s*date|date)\\s*[:#-]?\\s*\\d{1,2}[\\/-]/i.test(x))||'';
 const dm=dateLine.match(/(\\d{1,2})[\\/-](\\d{1,2})[\\/-](\\d{2,4})/);
 let date=new Date().toISOString().slice(0,10);if(dm){let y=Number(dm[3]);if(y<100)y+=2000;date=y+'-'+String(Number(dm[2])).padStart(2,'0')+'-'+String(Number(dm[1])).padStart(2,'0');}
 const supplier=lines.find(x=>/(private limited|pvt\\.? ltd|industries|engineering|traders|enterprises|corporation|co\\.)/i.test(x))||'';
 const items=[];
 for(const line of lines){
  if(/^(?:subtotal|grand total|total|cgst|sgst|igst|tax|round off|amount in words)/i.test(line))continue;
  const nums=[...line.matchAll(/\\b\\d+(?:,\\d{3})*(?:\\.\\d{1,2})?\\b/g)].map(m=>m[0].replace(/,/g,''));
  if(nums.length>=2&&line.length>8&&!/(?:gstin|phone|mobile|pin code|invoice no|date)/i.test(line)){
   const amount=Number(nums[nums.length-1]),qty=Number(nums.length>=3?nums[nums.length-3]:1);
   const desc=line.replace(/\\b\\d+(?:,\\d{3})*(?:\\.\\d{1,2})?\\b/g,' ').replace(/\\s+/g,' ').trim();
   if(desc.length>2&&amount>0)items.push({item_description:desc.slice(0,180),specification:'',quantity:qty>0?qty:1,unit:'Nos',unit_rate:amount/(qty>0?qty:1),gst_percent:18});
  }
 }
 return {inv,date,supplier,items:items.slice(0,40)};}
export default function InvoiceImport({suppliers,onImported}){
 const [file,setFile]=useState(null),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[supplier,setSupplier]=useState(''),[invoice,setInvoice]=useState(''),[date,setDate]=useState(new Date().toISOString().slice(0,10)),[rows,setRows]=useState([]);
 async function upload(e){const f=e.target.files?.[0];if(!f)return;setFile(f);setBusy(true);setError('');try{const t=await invoiceText(f,setStatus),p=parseInvoice(t);setInvoice(p.inv);setDate(p.date);setSupplier(p.supplier);setRows(p.items);if(!p.items.length)setError('Invoice text was read, but item rows could not be reliably identified. Add the rows manually below or use a clearer invoice scan.');}catch(x){setError(x.message||'Could not read invoice.');}finally{setBusy(false);setStatus('');}}
 function update(i,k,v){setRows(a=>a.map((r,j)=>i===j?{...r,[k]:v}:r));}
 async function save(){if(!rows.length||!supplier.trim()){setError('Supplier and at least one item are required.');return;}setBusy(true);setError('');try{let s=suppliers.find(x=>x.supplier_name.toLowerCase()===supplier.trim().toLowerCase());let sid=s?.id;if(!sid){const r=await supabase.from('suppliers').insert({supplier_name:supplier.trim(),supplier_type:'Other',city:'Coimbatore',state:'Tamil Nadu'}).select('id').single();if(r.error)throw r.error;sid=r.data.id;}const payload=rows.filter(x=>x.item_description.trim()).map(x=>({supplier_id:sid,purchase_date:date,item_description:x.item_description,specification:x.specification,quantity:money(x.quantity),unit:x.unit||'Nos',unit_rate:money(x.unit_rate),gst_percent:money(x.gst_percent),total_amount:money(x.quantity)*money(x.unit_rate)*(1+money(x.gst_percent)/100),invoice_number:invoice,remarks:'Imported from '+(file?.name||'invoice')}));if(!payload.length)throw new Error('No valid item rows to save.');const r=await supabase.from('purchases').insert(payload);if(r.error)throw r.error;setRows([]);setFile(null);setInvoice('');onImported?.();setStatus('Saved '+payload.length+' purchase item(s) to your register.');}catch(x){setError(x.message||'Could not save invoice entries.');}finally{setBusy(false);}}
 return <section className="panel invoice-import"><div className="panel-head"><div><h2>Import purchase invoice</h2><p className="muted">Upload a supplier invoice and extract purchase details into the register.</p></div><FileCheck/></div><label className="upload-drop"><FileUp size={23}/><strong>{file?file.name:'Upload invoice PDF or image'}</strong><span>PDF · JPG · PNG · WEBP</span><input type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.bmp" onChange={upload}/></label>
 {busy&&<p className="muted">{status||'Processing invoice…'}</p>}{error&&<div className="error-banner">{error}</div>}
 {!!file&&<><div className="advance-filters"><label>Supplier name<input value={supplier} onChange={e=>setSupplier(e.target.value)} list="invoice-suppliers"/><datalist id="invoice-suppliers">{suppliers.map(s=><option key={s.id} value={s.supplier_name}/>)}</datalist></label><label>Invoice number<input value={invoice} onChange={e=>setInvoice(e.target.value)}/></label><label>Invoice date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label></div><div className="table-wrap"><table><thead><tr><th>ITEM DESCRIPTION</th><th>SPECIFICATION</th><th>QTY</th><th>UNIT</th><th>RATE ₹</th><th>GST %</th><th></th></tr></thead><tbody>{rows.map((r,i)=><tr key={i}><td><input className="extracted-edit" value={r.item_description} onChange={e=>update(i,'item_description',e.target.value)}/></td><td><input className="extracted-edit" value={r.specification} onChange={e=>update(i,'specification',e.target.value)}/></td><td><input type="number" min="0" value={r.quantity} onChange={e=>update(i,'quantity',e.target.value)}/></td><td><input value={r.unit} onChange={e=>update(i,'unit',e.target.value)}/></td><td><input type="number" min="0" step="0.01" value={r.unit_rate} onChange={e=>update(i,'unit_rate',e.target.value)}/></td><td><input type="number" min="0" step="0.01" value={r.gst_percent} onChange={e=>update(i,'gst_percent',e.target.value)}/></td><td><button className="text-btn" onClick={()=>setRows(a=>a.filter((_,j)=>i!==j))}>Remove</button></td></tr>)}</tbody></table></div><div className="advance-actions"><button className="secondary" onClick={()=>setRows(a=>[...a,{item_description:'',specification:'',quantity:1,unit:'Nos',unit_rate:0,gst_percent:18}])}><Plus size={15}/> Add item</button><button className="primary" disabled={busy||!rows.length} onClick={save}>Save to purchase register</button></div></>}
 {!!status&&!busy&&<p className="notice">{status}</p>}</section>;
}
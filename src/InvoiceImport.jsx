import React,{useState} from 'react';
import {supabase} from './lib/supabase';
import * as pdfjs from 'pdfjs-dist';
import {createWorker} from 'tesseract.js';
import {FileUp,FileCheck,Plus} from 'lucide-react';

pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
const num=v=>{const n=Number(String(v??'').replace(/,/g,''));return Number.isFinite(n)?n:0};
const dateISO=(d,m,y)=>{let yy=Number(y);if(yy<100)yy+=2000;return yy+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0')};

function norm(s){return String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
function money(s){const cleaned=String(s??'').replace(/[₹, ]/g,'');if(!/^-?\d+(?:\.\d+)?$/.test(cleaned))return null;const n=Number(cleaned);return Number.isFinite(n)?n:null;}
function parseDate(raw){
 const m=String(raw||'').match(/(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);
 if(!m)return '';let a=+m[1],b=+m[2],y=+m[3];if(y<100)y+=2000;
 const d=new Date(y,b-1,a);return d.getFullYear()===y&&d.getMonth()===b-1&&d.getDate()===a?dateISO(a,b,y):'';
}
function headerKind(s){
 const t=norm(s);
 if(/^(description|desc|particulars?|item description|product description|goods description|item name|product name)$/.test(t))return 'desc';
 if(/^(hsn|hsn code|sac|sac code)$/.test(t))return 'hsn';
 if(/^(quantity|qty|qnty)$/.test(t))return 'qty';
 if(/^(unit|uom|units?)$/.test(t))return 'unit';
 if(/^(rate|unit rate|price|unit price|rate per unit)$/.test(t))return 'rate';
 if(/^(amount|value|net amount|taxable amount|total amount)$/.test(t))return 'amount';
 if(/^(gst|gst percent|gst percentage|tax|tax percent|tax rate)$/.test(t))return 'gst';
 return '';
}
function splitPdfItems(items){
 const out=[];
 for(const it of items.filter(x=>x.str?.trim())){
  const parts=it.str.trim().split(/\s+/);const width=Number(it.width)||parts.join(' ').length*3;
  const total=parts.reduce((n,p)=>n+p.length,0)+Math.max(0,parts.length-1);
  let x=it.transform?.[4]||0;
  for(const p of parts){const w=width*(p.length+1)/Math.max(1,total);out.push({text:p,x,y:it.transform?.[5]||0});x+=w;}
 }
 return out;
}
function groupLines(words,tolerance=4){
 const lines=[];
 for(const w of [...words].sort((a,b)=>b.y-a.y||a.x-b.x)){
  let line=lines.find(l=>Math.abs(l.y-w.y)<=tolerance);
  if(!line){line={y:w.y,words:[]};lines.push(line);}
  line.words.push(w);
 }
 return lines.map(l=>({...l,words:l.words.sort((a,b)=>a.x-b.x)})).sort((a,b)=>b.y-a.y);
}
function rowsFromTextLines(text){
 const lines=String(text||'').split(/\r?\n/).map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean);
 let h=-1;
 for(let i=0;i<lines.length;i++){
  const n=norm(lines[i]);
  if(/(description|particulars|item name|product name)/.test(n)&&/(qty|quantity)/.test(n)&&/(rate|price)/.test(n)){h=i;break;}
 }
 if(h<0)return [];
 const out=[];
 for(const line of lines.slice(h+1)){
  if(/^(grand\s+)?total\b|^subtotal\b|^taxable value\b|^cgst\b|^sgst\b|^igst\b|^round off\b|amount in words/i.test(line))break;
  const nums=[...line.matchAll(/(?:₹\s*)?(\d[\d,]*(?:\.\d{1,3})?)/g)];
  if(nums.length<2)continue;
  const tail=nums.slice(-4).map(m=>money(m[1]));
  const qty=tail.length>=3?tail[tail.length-3]:1;
  const rate=tail.length>=2?tail[tail.length-2]:tail[tail.length-1];
  const amount=tail[tail.length-1];
  const desc=line.slice(0,nums[Math.max(0,nums.length-(tail.length>=3?3:2))]?.index??0).replace(/^\s*\d+[.)]?\s*/,'').trim();
  if(desc.length<3||qty===null||rate===null||qty<=0||rate<0)continue;
  if(/^(sl|s no|sr no|description|particulars|item|total)$/i.test(desc))continue;
  out.push({item_description:desc.slice(0,220),specification:'',quantity:qty,unit:'Nos',unit_rate:rate,gst_percent:0,_amount:amount});
 }
 return out;
}
function buildRowsFromPositioned(words){
 const lines=groupLines(words);
 let headerIndex=-1,columns=[];
 for(let i=0;i<lines.length;i++){
  const found=[];
  for(const w of lines[i].words){const k=headerKind(w.text);if(k&&!found.some(x=>x.kind===k))found.push({kind:k,x:w.x});}
  const kinds=new Set(found.map(x=>x.kind));
  if(kinds.has('desc')&&kinds.has('qty')&&kinds.has('rate')){headerIndex=i;columns=found.sort((a,b)=>a.x-b.x);break;}
 }
 if(headerIndex<0)return [];
 const boundaries=columns.map((c,i)=>({kind:c.kind,left:i===0?-Infinity:(columns[i-1].x+c.x)/2,right:i===columns.length-1?Infinity:(c.x+columns[i+1].x)/2}));
 const output=[];
 for(const line of lines.slice(headerIndex+1)){
  const text=line.words.map(w=>w.text).join(' ').trim();
  if(/^(?:grand\s+)?total\b|^subtotal\b|taxable value|^cgst\b|^sgst\b|^igst\b|round off|amount in words|bank details/i.test(text))break;
  const cells={};
  for(const w of line.words){const c=boundaries.find(x=>w.x>=x.left&&w.x<x.right);if(c)cells[c.kind]=(cells[c.kind]?(cells[c.kind]+' '):'')+w.text;}
  const desc=(cells.desc||'').replace(/^\d+[.)]?\s*/,'').trim();
  const qty=money(cells.qty),rate=money(cells.rate),amount=money(cells.amount),gst=money(cells.gst);
  if(desc.length<3||qty===null||rate===null||qty<=0||rate<0)continue;
  if(/^(sl|s no|sr no|description|particulars|item|total)$/i.test(desc))continue;
  output.push({item_description:desc.slice(0,220),specification:(cells.hsn||'').trim(),quantity:qty,unit:(cells.unit||'Nos').trim().slice(0,20),unit_rate:rate,gst_percent:gst??0,_amount:amount});
 }
 return output;
}
async function readPdf(file,setStatus){
 const pdf=await pdfjs.getDocument({data:await file.arrayBuffer()}).promise;const pages=[];let allText='';
 for(let i=1;i<=pdf.numPages;i++){
  setStatus('Reading invoice page '+i+' / '+pdf.numPages);
  const page=await pdf.getPage(i),content=await page.getTextContent();
  const pageWords=splitPdfItems(content.items);let pageText=pageWords.map(x=>x.text).join(' ');
  let found=buildRowsFromPositioned(pageWords);
  if(!found.length){
   const viewport=page.getViewport({scale:2}),canvas=document.createElement('canvas');canvas.width=viewport.width;canvas.height=viewport.height;
   await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport}).promise;
   const worker=await createWorker('eng');
   try{
    const {data}=await worker.recognize(canvas);
    pageText=data.text||pageText;
    const ocrWords=(data.words||[]).filter(w=>w.text?.trim()).map(w=>({text:w.text.trim(),x:w.bbox.x0,y:canvas.height-w.bbox.y1}));
    found=buildRowsFromPositioned(ocrWords);
    if(!found.length)found=rowsFromTextLines(data.text);
   }finally{await worker.terminate();}
  }
  if(!found.length)found=rowsFromTextLines(pageText);
  pages.push(...found);allText+='\n'+pageText;
 }
 return {text:allText,items:pages};
}
async function invoiceText(file,setStatus){
 const ext=file.name.split('.').pop().toLowerCase();
 if(ext==='pdf')return await readPdf(file,setStatus);
 if(['png','jpg','jpeg','webp','bmp'].includes(ext)){
  setStatus('Reading invoice image…');const w=await createWorker('eng');
  try{const {data}=await w.recognize(file);const words=(data.words||[]).filter(x=>x.text?.trim()).map(x=>({text:x.text.trim(),x:x.bbox.x0,y:-x.bbox.y1}));let items=buildRowsFromPositioned(words);if(!items.length)items=rowsFromTextLines(data.text);return {text:data.text||'',items};}
  finally{await w.terminate();}
 }
 throw new Error('Upload a PDF, JPG, PNG, WEBP or BMP invoice.');
}
function parseInvoice(raw){
 const lines=raw.split(/[\\r\\n]+/).map(x=>x.replace(/\\s+/g,' ').trim()).filter(Boolean);
 const pick=(re)=>{const line=lines.find(x=>re.test(x));return line||'';};
 const invLine=pick(/invoice\\s*(?:no|number|#)|bill\\s*(?:no|number)|tax invoice/i);
 let inv='';
 if(invLine){const m=invLine.match(/(?:invoice\\s*(?:no|number|#)|bill\\s*(?:no|number)|tax invoice)\\s*[:#.-]?\\s*([A-Z0-9\\/-]{2,})/i);if(m)inv=m[1];}
 const dateLine=pick(/(?:invoice\\s*date|dated|\\bdate\\b)/i);
 const date=parseDate(dateLine)||'';
 const supplier=lines.find(x=>/(private limited|pvt\\.?\\s*ltd|industries|engineering|traders|enterprises|corporation|technologies|solutions)/i.test(x)&&x.length<120)||'';
 return {inv,date,supplier,items:[]};
}

export default function InvoiceImport({suppliers,onImported}){
 const [file,setFile]=useState(null),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [supplier,setSupplier]=useState(''),[invoice,setInvoice]=useState(''),[date,setDate]=useState(new Date().toISOString().slice(0,10)),[rows,setRows]=useState([]);
 async function upload(e){const f=e.target.files?.[0];if(!f)return;setFile(f);setBusy(true);setError('');setStatus('Starting document extraction…');try{const result=await invoiceText(f,setStatus),p=parseInvoice(result.text);setInvoice(p.inv);setDate(p.date||new Date().toISOString().slice(0,10));setSupplier(p.supplier);setRows(result.items);if(!result.items.length)setError('Could not confidently identify the invoice item table. No guessed rows were added. Please upload a clearer PDF/image or add rows manually.');}catch(x){setError(x.message||'Could not read invoice.');}finally{setBusy(false);setStatus('');}}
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

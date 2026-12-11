import React,{useState} from 'react';
import {supabase} from './lib/supabase';
import * as pdfjs from 'pdfjs-dist';
import {createWorker} from 'tesseract.js';
import {FileUp,FileCheck,Plus} from 'lucide-react';

pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
const num=v=>{const n=Number(String(v??'').replace(/,/g,''));return Number.isFinite(n)?n:0};
const dateISO=(d,m,y)=>{let yy=Number(y);if(yy<100)yy+=2000;return yy+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0')};

function norm(s){return String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
function money(s){const n=Number(String(s||'').replace(/[₹, ]/g,''));return Number.isFinite(n)?n:null;}
function parseDate(raw){
 const m=String(raw||'').match(/(\\d{1,2})[\\/.\\-](\\d{1,2})[\\/.\\-](\\d{2,4})/);
 if(!m)return '';
 let a=+m[1],b=+m[2],y=+m[3];if(y<100)y+=2000;
 // Indian invoices normally use DD-MM-YYYY.
 const d=new Date(y,b-1,a);return d.getFullYear()===y&&d.getMonth()===b-1&&d.getDate()===a?dateISO(a,b,y):'';
}
function headerKind(s){
 const t=norm(s);
 if(/description|particular|item name|product name|goods description/.test(t))return 'desc';
 if(/hsn|sac/.test(t))return 'hsn';
 if(/quantity|qty/.test(t))return 'qty';
 if(/unit|uom|nos|units/.test(t))return 'unit';
 if(/rate|price per|unit price/.test(t))return 'rate';
 if(/amount|value|total/.test(t))return 'amount';
 if(/gst|tax/.test(t))return 'gst';
 return '';
}
function buildRowsFromPositioned(words){
 // Each word carries x/y and a text fragment. First locate a genuine item-table header.
 const lines=[];
 for(const w of words){let l=lines.find(x=>Math.abs(x.y-w.y)<=4);if(!l){l={y:w.y,words:[]};lines.push(l);}l.words.push(w);}
 lines.sort((a,b)=>b.y-a.y);
 let headerIndex=-1,columns=[];
 for(let i=0;i<lines.length;i++){
  const found=[];
  for(const w of lines[i].words){const k=headerKind(w.text);if(k&&!found.some(x=>x.kind===k))found.push({kind:k,x:w.x});}
  if(found.some(x=>x.kind==='desc')&&found.some(x=>x.kind==='qty')&&found.some(x=>x.kind==='rate')&&(found.some(x=>x.kind==='amount')||found.length>=4)){headerIndex=i;columns=found.sort((a,b)=>a.x-b.x);break;}
 }
 if(headerIndex<0)return [];
 const boundaries=columns.map((c,i)=>({kind:c.kind,left:i===0?-Infinity:(columns[i-1].x+c.x)/2,right:i===columns.length-1?Infinity:(c.x+columns[i+1].x)/2}));
 const output=[];
 for(const line of lines.slice(headerIndex+1)){
  const text=line.words.map(w=>w.text).join(' ').trim();
  if(/^(?:grand\s+)?total\b|subtotal|taxable value|cgst|sgst|igst|round off|amount in words|bank details/i.test(text))break;
  const cells={};
  for(const w of line.words){const c=boundaries.find(x=>w.x>=x.left&&w.x<x.right);if(c)cells[c.kind]=(cells[c.kind]?(cells[c.kind]+' '):'')+w.text;}
  const desc=(cells.desc||'').replace(/^\\d+[.)]?\\s*/,'').trim();
  const qty=money(cells.qty),rate=money(cells.rate),amount=money(cells.amount),gst=money(cells.gst);
  if(desc.length<3||qty===null||rate===null||qty<=0||rate<0)continue;
  if(/^(sl|s no|sr no|description|particulars|item|total)$/i.test(desc))continue;
  output.push({item_description:desc.slice(0,220),specification:cells.hsn||'',quantity:qty,unit:(cells.unit||'Nos').trim().slice(0,20),unit_rate:rate,gst_percent:gst??0,_amount:amount});
 }
 return output;
}
async function readPdf(file,setStatus){
 const pdf=await pdfjs.getDocument({data:await file.arrayBuffer()}).promise;
 const pages=[];let words=[],allText='';
 for(let i=1;i<=pdf.numPages;i++){
  setStatus('Reading invoice page '+i+' / '+pdf.numPages);
  const page=await pdf.getPage(i),content=await page.getTextContent();
  const pageWords=content.items.filter(x=>x.str?.trim()).map(x=>({text:x.str.trim(),x:x.transform?.[4]||0,y:x.transform?.[5]||0}));
  allText+='\\n'+pageWords.map(x=>x.text).join(' ');
  let found=buildRowsFromPositioned(pageWords);
  if(!found.length){
   const viewport=page.getViewport({scale:2}),canvas=document.createElement('canvas');canvas.width=viewport.width;canvas.height=viewport.height;
   await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport}).promise;
   const worker=await createWorker('eng');
   try{
    const {data}=await worker.recognize(canvas,{},{tessjs_create_tsv:true});
    const ocrWords=(data.words||[]).filter(w=>w.text?.trim()).map(w=>({text:w.text.trim(),x:w.bbox.x0,y:canvas.height-w.bbox.y0}));
    found=buildRowsFromPositioned(ocrWords);
    allText+='\\n'+data.text;
   }finally{await worker.terminate();}
  }
  pages.push(...found);
  words.push(...pageWords);
 }
 return {text:allText,items:pages};
}
async function invoiceText(file,setStatus){
 const ext=file.name.split('.').pop().toLowerCase();
 if(ext==='pdf')return await readPdf(file,setStatus);
 if(['png','jpg','jpeg','webp','bmp'].includes(ext)){
  setStatus('Reading invoice image…');const w=await createWorker('eng');
  try{
   const {data}=await w.recognize(file,{}, {tessjs_create_tsv:true});
   const words=(data.words||[]).filter(x=>x.text?.trim()).map(x=>({text:x.text.trim(),x:x.bbox.x0,y:Infinity-x.bbox.y0}));
   return {text:data.text,items:buildRowsFromPositioned(words)};
  }finally{await w.terminate();}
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

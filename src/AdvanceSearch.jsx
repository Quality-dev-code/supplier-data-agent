import React, {useState} from 'react';
import * as pdfjs from 'pdfjs-dist';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import {createWorker} from 'tesseract.js';
import {FileUp,Search,RefreshCw,Sparkles,Image as ImageIcon} from 'lucide-react';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
const accept='.pdf,.docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp,.bmp';
const tidy=s=>String(s||'').replace(/\s+/g,' ').trim();
function candidates(text){
 const lines=String(text||'').split(/[\n\r]+/).map(tidy).filter(x=>x.length>2);
 const relevant=lines.filter(x=>/(pipe|tube|elbow|bend|tee|reducer|flange|valve|fitting|sheet|plate|bar|rod|angle|channel|screw|bolt|nut|washer|hose|cable|wire|motor|pump|bearing|bracket|assy|assembly|item|material|qty|quantity|ss ?\d{3}|\b\d+\s*(mm|inch|in\b|["”]))/i.test(x));
 return [...new Set(relevant.length?relevant:lines)].slice(0,60).map((x,i)=>({id:i+1,text:x,source:'Document text / OCR'}));
}
function base64(file){return new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result||'').split(',')[1]||'');r.onerror=()=>no(new Error('Could not read image file.'));r.readAsDataURL(file);});}
async function geminiImage(file,session,progress){
 if(file.size>12*1024*1024)throw new Error('Image exceeds the 12 MB visual-analysis limit. Resize the image and retry.');
 progress('Gemini Vision is reading the drawing, labels, dimensions and item callouts…');
 const data=await base64(file);
 const response=await fetch('/api/advance-image-extract',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(session?.access_token||'')},body:JSON.stringify({fileName:file.name,mimeType:file.type,data})});
 const payload=await response.json();if(!response.ok)throw new Error(payload.error||'Gemini image analysis failed.');
 return (payload.items||[]).map((x,i)=>({id:i+1,text:x.requirement+(x.details?' — '+x.details:''),source:'Gemini Vision · '+(x.confidence||'medium')}));
}
async function readFile(f,progress){
 const ext=f.name.split('.').pop().toLowerCase();
 if(ext==='pdf'){
  const pdf=await pdfjs.getDocument({data:await f.arrayBuffer()}).promise,out=[];
  for(let n=1;n<=pdf.numPages;n++){
   progress('Reading PDF page '+n+' of '+pdf.numPages);
   const page=await pdf.getPage(n),c=await page.getTextContent();let text=c.items.map(x=>x.str).join(' ');
   if(text.trim().length<20){
    const vp=page.getViewport({scale:2}),canvas=document.createElement('canvas');canvas.width=vp.width;canvas.height=vp.height;
    await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport:vp}).promise;
    const w=await createWorker('eng');text=(await w.recognize(canvas)).data.text;await w.terminate();
   }
   out.push('PAGE '+n+'\n'+text);
  }return out.join('\n');
 }
 if(ext==='docx')return (await mammoth.extractRawText({arrayBuffer:await f.arrayBuffer()})).value;
 if(['xlsx','xls','csv'].includes(ext)){const wb=XLSX.read(await f.arrayBuffer(),{type:'array'});return wb.SheetNames.map(n=>'SHEET '+n+'\n'+XLSX.utils.sheet_to_csv(wb.Sheets[n])).join('\n');}
 throw new Error('Unsupported file type. Upload PDF, DOCX, Excel, CSV or an image.');
}
export default function AdvanceSearch({session}){
 const [file,setFile]=useState(null),[lines,setLines]=useState([]),[progress,setProgress]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[groups,setGroups]=useState([]),[city,setCity]=useState('Coimbatore'),[country,setCountry]=useState('India'),[extractMode,setExtractMode]=useState(''),[instructions,setInstructions]=useState('');
 async function upload(e){
  const f=e.target.files?.[0];if(!f)return;setFile(f);setBusy(true);setError('');setGroups([]);setLines([]);
  try{
   const ext=f.name.split('.').pop().toLowerCase();
   if(['png','jpg','jpeg','webp','bmp'].includes(ext)){
    if(ext==='bmp')throw new Error('For Gemini Vision, upload JPG, PNG or WEBP (BMP is not supported).');
    const rows=await geminiImage(f,session,setProgress);setLines(rows);setExtractMode('Gemini Vision');
    if(!rows.length)setError('Gemini could not identify a clear item or specification. Try a sharper image or crop the drawing table.');
    else {setProgress('Product identified. Add any extra size, material or application requirements below, then start supplier search.');}
   }else{
    const t=await readFile(f,setProgress),rows=candidates(t);setLines(rows);setExtractMode('Document text / OCR');
    if(!rows.length)setError('No readable BOM items found. Try a clearer scan or a text-based drawing.');
   }
  }catch(x){setError(x.message||'File could not be read.');}finally{setBusy(false);setProgress('');}
 }
 async function search(rowsToSearch=lines){
  if(!rowsToSearch.length)return;setBusy(true);setError('');
  try{
   const r=await fetch('/api/advance-search',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(session?.access_token||'')},body:JSON.stringify({items:rowsToSearch.map(x=>x.text),city,country,instructions})});
   const d=await r.json();if(!r.ok)throw new Error(d.error||'Search failed');setGroups(d.groups||[]);
  }catch(x){setError(x.message||'Search failed');}finally{setBusy(false);}
 }
 return <div className="advance-search">
 <section className="panel">
  <div className="panel-head"><div><h2>AI-assisted drawing & BOM search</h2><p className="muted">Gemini Vision for images · Text extraction for PDF, Word and Excel · Tavily for supplier discovery</p></div><Sparkles/></div>
  <label className="upload-drop"><FileUp size={26}/><strong>{file?file.name:'Choose a drawing, BOM or component image'}</strong><span>PDF · DOCX · XLSX · XLS · CSV · JPG · PNG · WEBP · one file at a time</span><input type="file" accept={accept} onChange={upload}/></label>
  <div className="advance-filters"><label>Search city<input value={city} onChange={e=>setCity(e.target.value)}/></label><label>Country<input value={country} onChange={e=>setCountry(e.target.value)}/></label></div>
  <label className="ai-search-instructions"><strong>Tell AI what you need (optional)</strong><textarea value={instructions} onChange={e=>setInstructions(e.target.value)} placeholder="Example: 1/4 inch connection, SS316 body, steam application, 2.5 bar pressure. Prefer Coimbatore suppliers."/><small>AI will combine these instructions with the uploaded image or extracted BOM before searching suppliers.</small></label>
  {busy&&<p className="muted"><RefreshCw size={14}/> {progress||'Working…'}</p>}{error&&<div className="error-banner">{error}</div>}
 </section>
 {!!lines.length&&<section className="panel"><div className="panel-head"><div><h2>Extracted requirements</h2><p className="muted">Review the AI/OCR interpretation and edit the specification before supplier search.</p></div><span className="result-count">{lines.length} items</span></div>
 <p className="muted"><Sparkles size={13}/> Extraction method: {extractMode}. Drawing dimensions and material grades must be verified against the original.</p>
 <div className="table-wrap"><table><thead><tr><th>#</th><th>ITEM / SPECIFICATION</th><th>EXTRACTION SOURCE</th><th>ACTION</th></tr></thead><tbody>{lines.map((x,i)=><tr key={x.id}><td>{i+1}</td><td><input className="extracted-edit" value={x.text} onChange={e=>setLines(a=>a.map(v=>v.id===x.id?{...v,text:e.target.value}:v))}/></td><td><small>{x.source}</small></td><td><button className="text-btn" onClick={()=>setLines(a=>a.filter(v=>v.id!==x.id))}>Remove</button></td></tr>)}</tbody></table></div>
 <div className="advance-actions"><button className="secondary" onClick={()=>{setLines([]);setGroups([]);setFile(null);setExtractMode('');setInstructions('')}}>Clear</button><button className="primary" disabled={busy||!lines.length} onClick={search}><Search size={16}/> Search suppliers with my requirements</button></div></section>}
 {groups.map((g,i)=><section className="panel advance-group" key={i}><div className="panel-head"><div><h2>{g.item}</h2><p className="muted">IndiaMART-first supplier discovery · {g.results.length} results · {g.images?.length||0} image references</p></div></div>
 {!!g.images?.length&&<div className="supplier-image-grid">{g.images.map((im,j)=><a className="supplier-image-card" href={im.source_url||im.url} target="_blank" rel="noreferrer" key={im.url+j}><img src={im.url} alt={im.description||('Product reference '+(j+1))} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" onError={e=>{e.currentTarget.style.display="none";e.currentTarget.parentElement.classList.add("image-unavailable")}}/><span>{im.description||'Product image reference'}</span><small>{im.source==="IndiaMART"?"IndiaMART image reference":"Web image reference"} · Open source ↗</small></a>)}</div>}
 <div className="table-wrap"><table><thead><tr><th>SUPPLIER / WEBPAGE</th><th>DETAILS FOUND</th><th>LOCATION PRIORITY</th><th>MARKETPLACE</th></tr></thead><tbody>{g.results.map((r,j)=><tr key={r.url||j}><td><strong>{r.title}</strong><small>{r.domain}</small></td><td>{r.content}</td><td><span className="type-pill">{r.locationTier||"Location not confirmed"}</span></td><td><strong>{r.source||"Web"}</strong><small><a href={r.url} target="_blank" rel="noreferrer">Open listing ↗</a></small></td></tr>)}</tbody></table>{!g.results.length&&<p className="muted">No matching pages found for this item.</p>}</div></section>)}
 {!!groups.length&&<p className="search-disclaimer">IndiaMART results are discovered from publicly indexed listing pages, not a direct IndiaMART catalogue API. Image references may not belong to the exact seller listing. Web results are discovery leads, not stock confirmations or verified quotations. Confirm exact material grade, dimensions, MOQ, price and delivery directly with suppliers. Gemini image extraction is an aid and is not a substitute for drawing review.</p>}
 </div>;
}

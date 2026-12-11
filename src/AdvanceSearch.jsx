import React, {useState} from 'react';
import * as pdfjs from 'pdfjs-dist';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import {createWorker} from 'tesseract.js';
import {FileUp,Search,RefreshCw} from 'lucide-react';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdfjs-dist/build/pdf.worker.min.mjs',import.meta.url).toString();
const accept='.pdf,.docx,.xlsx,.xls,.csv,.png,.jpg,.jpeg,.webp,.bmp';
const tidy=s=>String(s||'').replace(/\\s+/g,' ').trim();
function candidates(text){
 const lines=String(text||'').split(/[\\n\\r]+/).map(tidy).filter(x=>x.length>2);
 const relevant=lines.filter(x=>/(pipe|tube|elbow|bend|tee|reducer|flange|valve|fitting|sheet|plate|bar|rod|angle|channel|screw|bolt|nut|washer|hose|cable|wire|motor|pump|bearing|bracket|assy|assembly|item|material|qty|quantity|ss ?\\d{3}|\\b\\d+\\s*(mm|inch|in\\b|["”]))/i.test(x));
 return [...new Set(relevant.length?relevant:lines)].slice(0,60).map((x,i)=>({id:i+1,text:x}));
}
async function readFile(f,progress){
 const ext=f.name.split('.').pop().toLowerCase();
 if(ext==='pdf'){
  const pdf=await pdfjs.getDocument({data:await f.arrayBuffer()}).promise, out=[];
  for(let n=1;n<=pdf.numPages;n++){
   progress('Reading PDF page '+n+' of '+pdf.numPages);
   const page=await pdf.getPage(n), c=await page.getTextContent();let text=c.items.map(x=>x.str).join(' ');
   if(text.trim().length<20){
    const vp=page.getViewport({scale:2}),canvas=document.createElement('canvas');canvas.width=vp.width;canvas.height=vp.height;
    await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport:vp}).promise;
    const w=await createWorker('eng');text=(await w.recognize(canvas)).data.text;await w.terminate();
   }
   out.push('PAGE '+n+'\\n'+text);
  }return out.join('\\n');
 }
 if(ext==='docx')return (await mammoth.extractRawText({arrayBuffer:await f.arrayBuffer()})).value;
 if(['xlsx','xls','csv'].includes(ext)){const wb=XLSX.read(await f.arrayBuffer(),{type:'array'});return wb.SheetNames.map(n=>'SHEET '+n+'\\n'+XLSX.utils.sheet_to_csv(wb.Sheets[n])).join('\\n');}
 if(['png','jpg','jpeg','webp','bmp'].includes(ext)){progress('Reading image using OCR…');const w=await createWorker('eng');const t=(await w.recognize(f)).data.text;await w.terminate();return t;}
 throw new Error('Unsupported file type. Upload PDF, DOCX, Excel, CSV or an image.');
}
export default function AdvanceSearch({session}){
 const [file,setFile]=useState(null),[lines,setLines]=useState([]),[progress,setProgress]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[groups,setGroups]=useState([]),[city,setCity]=useState('Coimbatore'),[country,setCountry]=useState('India');
 async function upload(e){const f=e.target.files?.[0];if(!f)return;setFile(f);setBusy(true);setError('');setGroups([]);try{const t=await readFile(f,setProgress);const rows=candidates(t);setLines(rows);if(!rows.length)setError('No readable BOM items found. Try a clearer scan or a text-based drawing.');}catch(x){setError(x.message||'File could not be read.');}finally{setBusy(false);setProgress('');}}
 async function search(){if(!lines.length)return;setBusy(true);setError('');try{const r=await fetch('/api/advance-search',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+(session?.access_token||'')},body:JSON.stringify({items:lines.map(x=>x.text),city,country})});const d=await r.json();if(!r.ok)throw new Error(d.error||'Search failed');setGroups(d.groups||[]);}catch(x){setError(x.message||'Search failed');}finally{setBusy(false);}}
 return <div className="advance-search">
 <section className="panel"><div className="panel-head"><div><h2>Upload drawing or BOM</h2><p className="muted">PDF · DOCX · XLSX · XLS · CSV · PNG · JPG · WEBP</p></div><FileUp/></div>
 <label className="upload-drop"><FileUp size={26}/><strong>{file?file.name:'Choose a drawing, BOM or image'}</strong><span>Upload one file at a time · max 60 detected lines</span><input type="file" accept={accept} onChange={upload}/></label>
 <div className="advance-filters"><label>Search city<input value={city} onChange={e=>setCity(e.target.value)}/></label><label>Country<input value={country} onChange={e=>setCountry(e.target.value)}/></label></div>
 {busy&&<p className="muted"><RefreshCw size={14}/> {progress||'Working…'}</p>}{error&&<div className="error-banner">{error}</div>}</section>
 {!!lines.length&&<section className="panel"><div className="panel-head"><div><h2>Extracted requirements</h2><p className="muted">Check and edit each line before searching suppliers.</p></div><span className="result-count">{lines.length} items</span></div>
 <div className="table-wrap"><table><thead><tr><th>#</th><th>EXTRACTED ITEM / SPECIFICATION</th><th>ACTION</th></tr></thead><tbody>{lines.map((x,i)=><tr key={x.id}><td>{i+1}</td><td><input className="extracted-edit" value={x.text} onChange={e=>setLines(a=>a.map(v=>v.id===x.id?{...v,text:e.target.value}:v))}/></td><td><button className="text-btn" onClick={()=>setLines(a=>a.filter(v=>v.id!==x.id))}>Remove</button></td></tr>)}</tbody></table></div>
 <div className="advance-actions"><button className="secondary" onClick={()=>{setLines([]);setGroups([]);setFile(null)}}>Clear</button><button className="primary" disabled={busy||!lines.length} onClick={search}><Search size={16}/> Search all items</button></div></section>}
 {groups.map((g,i)=><section className="panel advance-group" key={i}><div className="panel-head"><div><h2>{g.item}</h2><p className="muted">Independent search · {g.results.length} source results</p></div></div><div className="table-wrap"><table><thead><tr><th>SUPPLIER / WEBPAGE</th><th>DETAILS FOUND</th><th>LOCATION PRIORITY</th><th>SOURCE</th></tr></thead><tbody>{g.results.map((r,j)=><tr key={r.url||j}><td><strong>{r.title}</strong><small>{r.domain}</small></td><td>{r.content}</td><td>{city}, {country}</td><td><a href={r.url} target="_blank" rel="noreferrer">Open source ↗</a></td></tr>)}</tbody></table>{!g.results.length&&<p className="muted">No matching pages found for this item.</p>}</div></section>)}
 {!!groups.length&&<p className="search-disclaimer">Web results are not stock confirmations. Verify exact material grade, dimensions, quantity, price and delivery directly with suppliers. Drawing page attribution is best-effort OCR and should be checked against the original.</p>}
 </div>;
}
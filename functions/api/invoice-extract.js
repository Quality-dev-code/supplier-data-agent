const MAX_BYTES=18*1024*1024;
const ALLOWED=new Set(['application/pdf','image/jpeg','image/png','image/webp']);
const TAX_ROW=/^(?:gst|cgst|sgst|igst|utgst|cess|tax|taxable value|total tax|grand total|sub ?total|round ?off|invoice total|total amount|amount payable|balance due|discount|freight|packing|bank details|terms and conditions)\b/i;
const clean=(v,n=300)=>typeof v==='string'?v.trim().slice(0,n):'';
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});}
function normalise(raw){
 const x=raw&&typeof raw==='object'?raw:{};
 const warnings=Array.isArray(x.warnings)?x.warnings.map(v=>clean(v,300)).filter(Boolean).slice(0,12):[];
 const items=Array.isArray(x.items)?x.items.slice(0,100).flatMap(v=>{
  if(!v||typeof v!=='object')return [];
  const desc=clean(v.item_description,220),qty=Number(v.quantity),rate=Number(v.unit_rate),gst=Number(v.gst_percent),amount=Number(v.line_amount);
  if(desc.length<2||TAX_ROW.test(desc)||!Number.isFinite(qty)||qty<=0||!Number.isFinite(rate)||rate<0)return [];
  return [{item_description:desc,specification:clean(v.specification,160),hsn_sac:clean(v.hsn_sac,40),quantity:qty,unit:clean(v.unit,20)||'Nos',unit_rate:rate,gst_percent:Number.isFinite(gst)&&gst>=0&&gst<=100?gst:0,line_amount:Number.isFinite(amount)&&amount>=0?amount:qty*rate,confidence:['high','medium','low'].includes(v.confidence)?v.confidence:'medium',source_text:clean(v.source_text,300)}];
 }):[];
 return {supplier_name:clean(x.supplier_name,180),invoice_number:clean(x.invoice_number,100),invoice_date:clean(x.invoice_date,30),currency:clean(x.currency,8)||'INR',page_count:Number.isInteger(x.page_count)?Math.min(x.page_count,100):null,warnings,items};
}
export async function onRequestPost({request,env}){
 try{
  const h=request.headers.get('Authorization')||'',token=h.startsWith('Bearer ')?h.slice(7):'';
  if(!token)return json({error:'Please sign in again.'},401);
  const base=(env.SUPABASE_URL||env.VITE_SUPABASE_URL||'').replace(/\/$/,'');
  const key=env.SUPABASE_ANON_KEY||env.SUPABASE_PUBLISHABLE_KEY||env.VITE_SUPABASE_ANON_KEY;
  if(!base||!key)return json({error:'Backend configuration is incomplete.'},503);
  const auth=await fetch(base+'/auth/v1/user',{headers:{apikey:key,Authorization:'Bearer '+token}});
  if(!auth.ok)return json({error:'Session expired. Sign in again.'},401);
  if(!env.GEMINI_API_KEY)return json({error:'Gemini is not configured. Add GEMINI_API_KEY as a Cloudflare Pages secret, then redeploy.'},503);
  const body=await request.json(),mime=clean(body.mimeType,80),data=typeof body.data==='string'?body.data:'';
  if(!ALLOWED.has(mime))return json({error:'Unsupported file. Upload PDF, JPG, PNG or WEBP.'},400);
  if(!data||data.length>Math.ceil(MAX_BYTES*4/3)+100||Math.floor(data.length*3/4)>MAX_BYTES)return json({error:'Invoice exceeds the 18 MB limit or is empty.'},413);
  const prompt=`You are an expert accounts-payable invoice extraction system. Visually and semantically analyse the attached supplier invoice, every page, and the actual table layout. Return only structured data matching the response schema.

NON-NEGOTIABLE ITEM RULES:
- Extract only genuine goods/services line items in the main item/particulars table.
- NEVER create an item from GST, CGST, SGST, IGST, UTGST, cess, tax rate, taxable value, subtotal, grand total, round off, discount summary, freight summary, amount payable, balance due, bank details, header or footer.
- Tax summary rows are tax calculations, NOT products. Never add them to items. If GST is only in a separate tax summary, match a rate to a product only if unambiguous; otherwise gst_percent=0 and explain in warnings.
- Read item description, HSN, quantity, unit, rate and line amount from the same visual row/columns. Do not mistake HSN, invoice numbers, dates, phone numbers or page numbers for quantity/rate.
- Merge wrapped description lines belonging to the same product into one row. Do not output column headings as items.
- Preserve actual description, part number and specification. Put HSN/SAC separately.
- If quantity/rate is unclear, use 0 and confidence low; never invent a value. Do not create rows for summary sections.
- Return all actual item rows across all pages. If no real item table is visible, items must be empty and warnings must explain why.
- Invoice date should be ISO YYYY-MM-DD when readable. Currency should be a currency code.
- Include source_text as short evidence from the visible row. confidence must be high, medium or low.
- Be conservative: missing information is better than a fabricated purchase entry.`;
  const schema={type:'OBJECT',properties:{
   supplier_name:{type:'STRING'},invoice_number:{type:'STRING'},invoice_date:{type:'STRING'},currency:{type:'STRING'},page_count:{type:'INTEGER'},
   warnings:{type:'ARRAY',items:{type:'STRING'}},
   items:{type:'ARRAY',items:{type:'OBJECT',properties:{
    item_description:{type:'STRING'},specification:{type:'STRING'},hsn_sac:{type:'STRING'},quantity:{type:'NUMBER'},unit:{type:'STRING'},unit_rate:{type:'NUMBER'},gst_percent:{type:'NUMBER'},line_amount:{type:'NUMBER'},confidence:{type:'STRING',enum:['high','medium','low']},source_text:{type:'STRING'}
   },required:['item_description','specification','hsn_sac','quantity','unit','unit_rate','gst_percent','line_amount','confidence','source_text']}}
  },required:['supplier_name','invoice_number','invoice_date','currency','page_count','warnings','items']};
  const geminiUrl='https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent';
  const geminiBody=JSON.stringify({contents:[{role:'user',parts:[{text:prompt},{inlineData:{mimeType:mime,data}}]}],generationConfig:{responseMimeType:'application/json',responseSchema:schema,maxOutputTokens:12000}});
  let response;
  // Gemini can briefly return 503 while its serving capacity is busy. Retry
  // transient server failures twice; do not retry auth, validation or quota errors.
  for(let attempt=0;attempt<3;attempt++){
   response=await fetch(geminiUrl,{method:'POST',headers:{'content-type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},body:geminiBody});
   if(response.ok||![502,503,504].includes(response.status)||attempt===2)break;
   const delay=1200*(attempt+1);
   console.warn('Gemini transient HTTP '+response.status+'; retrying attempt '+(attempt+2)+' after '+delay+'ms');
   await new Promise(resolve=>setTimeout(resolve,delay));
  }
  if(!response.ok){
   const detail=(await response.text()).slice(0,1800);console.error('Gemini API error',response.status,detail);
   if(response.status===401||response.status===403)return json({error:'Gemini API key is invalid or lacks API access. Check the Cloudflare GEMINI_API_KEY secret.'},503);
   if(response.status===429)return json({error:'Gemini quota or rate limit reached. Please wait and retry.'},429);
   return json({error:'Gemini API returned HTTP '+response.status+'. '+(response.status===400?'The request format or PDF was rejected. ':response.status===404?'The selected Gemini model was not found. ':response.status===413?'The invoice is too large for this request. ':'')+'Please retry; if it continues, share this error with support.'},502);
  }
  const result=await response.json(),text=result.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('')||'';
  if(!text)return json({error:'Gemini returned no extraction. Try a clearer scan or smaller PDF.'},502);
  let parsed;try{parsed=JSON.parse(text);}catch{console.error('Gemini returned invalid JSON');return json({error:'Gemini returned an unreadable result. Please retry.'},502);}
  return json({invoice:normalise(parsed),model:'Gemini 3.8 Flash'});
 }catch(e){console.error('Invoice extraction error',e);return json({error:'Invoice analysis failed unexpectedly. Please retry.'},500);}
}
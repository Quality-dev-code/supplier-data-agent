const MAX_BYTES=12*1024*1024;
const TYPES=new Set(['image/jpeg','image/png','image/webp']);
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
export async function onRequestPost({request,env}){
 try{
  const h=request.headers.get('Authorization')||'',token=h.startsWith('Bearer ')?h.slice(7):'';
  if(!token)return json({error:'Please sign in again.'},401);
  const base=(env.SUPABASE_URL||env.VITE_SUPABASE_URL||'').replace(/\/$/,'');
  const key=env.SUPABASE_ANON_KEY||env.SUPABASE_PUBLISHABLE_KEY||env.VITE_SUPABASE_ANON_KEY;
  if(!base||!key)return json({error:'Backend configuration is incomplete.'},503);
  const auth=await fetch(base+'/auth/v1/user',{headers:{apikey:key,Authorization:'Bearer '+token}});
  if(!auth.ok)return json({error:'Session expired. Sign in again.'},401);
  if(!env.GEMINI_API_KEY)return json({error:'Gemini Vision is not configured. Add GEMINI_API_KEY in Cloudflare Pages.'},503);
  const body=await request.json(),mime=String(body.mimeType||''),data=typeof body.data==='string'?body.data:'';
  if(!TYPES.has(mime))return json({error:'Upload a JPG, PNG or WEBP image.'},400);
  if(!data||data.length>Math.ceil(MAX_BYTES*4/3)+100||Math.floor(data.length*3/4)>MAX_BYTES)return json({error:'Image exceeds the 12 MB limit or is empty.'},413);
  const prompt=`You are an expert mechanical procurement engineer reviewing a user-supplied industrial drawing, BOM, component photograph, nameplate or marked-up image.
Visually inspect the complete image. Extract distinct purchasable items, parts, materials and clearly stated requirements that could be used to search for suppliers.
Read visible dimensions, material grades, standards, part numbers, process names, thickness, OD/ID, tolerances and quantity carefully. Preserve exact units and wording. Combine a drawing callout with its part name only when the relationship is clear.
Do not invent dimensions, material grades, quantities, standards or part numbers. If unclear, state "not legible" in details and lower confidence. Ignore title blocks, revision tables, general notes and dimension-only annotations unless they clearly describe a purchasable requirement. Do not treat every dimension as a separate item.
For a component photograph without a drawing, describe the visible component conservatively and distinguish visual inference from readable labels. Do not claim a manufacturer from a logo unless legible.
Return a concise item list, maximum 60 rows. Each requirement should be searchable by a supplier (for example "SS304 seamless tube, 8 mm OD x 6 mm ID"). Include details with exact visible evidence and any uncertainty. If no item can be identified, return an empty list and explain in warnings.`;
  const schema={type:'OBJECT',properties:{items:{type:'ARRAY',items:{type:'OBJECT',properties:{requirement:{type:'STRING'},details:{type:'STRING'},confidence:{type:'STRING',enum:['high','medium','low']}},required:['requirement','details','confidence']}},warnings:{type:'ARRAY',items:{type:'STRING'}}},required:['items','warnings']};
  const url='https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent';
  const payload=JSON.stringify({contents:[{role:'user',parts:[{text:prompt},{inlineData:{mimeType:mime,data}}]}],generationConfig:{responseMimeType:'application/json',responseSchema:schema,maxOutputTokens:7000}});
  let response;
  for(let attempt=0;attempt<3;attempt++){
   response=await fetch(url,{method:'POST',headers:{'content-type':'application/json','x-goog-api-key':env.GEMINI_API_KEY},body:payload});
   if(response.ok||![502,503,504].includes(response.status)||attempt===2)break;
   await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)));
  }
  if(!response.ok){const detail=(await response.text()).slice(0,1200);console.error('Gemini Vision error',response.status,detail);return json({error:'Gemini Vision returned HTTP '+response.status+'. Try a clearer or smaller image; if the issue continues, retry later.'},502);}
  const result=await response.json(),raw=result.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('')||'';
  if(!raw)return json({error:'Gemini did not return readable image extraction. Try a sharper image.'},502);
  let parsed;try{parsed=JSON.parse(raw)}catch{return json({error:'Gemini returned an unreadable image analysis. Please retry.'},502)}
  const items=Array.isArray(parsed.items)?parsed.items.slice(0,60).flatMap(x=>{
   const requirement=String(x?.requirement||'').trim().slice(0,350);
   if(requirement.length<3)return [];
   return [{requirement,details:String(x.details||'').trim().slice(0,500),confidence:['high','medium','low'].includes(x.confidence)?x.confidence:'medium'}];
  }):[];
  return json({items,warnings:Array.isArray(parsed.warnings)?parsed.warnings.slice(0,10):[],model:'Gemini 3.8 Flash Vision'});
 }catch(e){console.error('Gemini image extraction failed',e);return json({error:'Image analysis failed unexpectedly. Please retry.'},500)}
}

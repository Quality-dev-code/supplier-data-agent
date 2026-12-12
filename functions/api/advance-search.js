function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}})}
export async function onRequestPost({request,env}){
 try{
  const h=request.headers.get('Authorization')||'',token=h.startsWith('Bearer ')?h.slice(7):'';
  if(!token)return json({error:'Please sign in again.'},401);
  const base=(env.SUPABASE_URL||env.VITE_SUPABASE_URL||'').replace(/\/$/,'');
  const key=env.SUPABASE_ANON_KEY||env.SUPABASE_PUBLISHABLE_KEY||env.VITE_SUPABASE_ANON_KEY;
  if(!base||!key)return json({error:'Backend configuration is incomplete.'},503);
  const auth=await fetch(base+'/auth/v1/user',{headers:{apikey:key,Authorization:'Bearer '+token}});
  if(!auth.ok)return json({error:'Session expired. Sign in again.'},401);
  const body=await request.json(),items=Array.isArray(body.items)?body.items.map(x=>String(x).trim()).filter(x=>x.length>2&&x.length<500).slice(0,12):[];
  if(!items.length)return json({error:'No valid BOM lines.'},400);
  const city=String(body.city||'Coimbatore').slice(0,80),country=String(body.country||'India').slice(0,80);
  const groups=await Promise.all(items.map(async item=>{
   const queries=[item+' manufacturer supplier dealer '+city+' '+country,item+' manufacturer distributor India'];
   const payloads=await Promise.all(queries.map(async query=>{
    const r=await fetch('https://api.tavily.com/search',{method:'POST',headers:{'content-type':'application/json',...(env.TAVILY_API_KEY?{}:{'X-Tavily-Access-Mode':'keyless'})},body:JSON.stringify({...(env.TAVILY_API_KEY?{api_key:env.TAVILY_API_KEY}:{}),query,search_depth:'advanced',topic:'general',max_results:8,include_answer:false,include_raw_content:false,include_images:true})});
    if(!r.ok){console.error('Tavily error',r.status,(await r.text()).slice(0,250));throw new Error('Search provider error');}return r.json();
   }));
   const seen=new Set(),results=payloads.flatMap(p=>p.results||[]).map(x=>{let domain='';try{domain=new URL(x.url).hostname;if(domain.startsWith('www.'))domain=domain.slice(4)}catch{}return {title:String(x.title||'').slice(0,240),url:String(x.url||''),content:String(x.content||'').slice(0,1000),domain}}).filter(x=>(x.url.startsWith('https://')||x.url.startsWith('http://'))&&!seen.has(x.url)&&seen.add(x.url)).sort((a,b)=>Number(/coimbatore|tiruppur|erode|salem/i.test(b.title+' '+b.content))-Number(/coimbatore|tiruppur|erode|salem/i.test(a.title+' '+a.content))).slice(0,18);
   const imageSeen=new Set();const images=payloads.flatMap(p=>Array.isArray(p.images)?p.images:[]).map(x=>({url:String(x.url||''),description:String(x.description||''),source_url:String(x.source_url||'')})).filter(x=>/^https?:\/\//i.test(x.url)&&!imageSeen.has(x.url)&&imageSeen.add(x.url)).slice(0,8);\n   return {item,results,images};
  }));
  return json({groups,items_count:items.length,access_mode:env.TAVILY_API_KEY?'authenticated':'keyless (rate-limited)'});
 }catch(e){console.error('Advance search failed',e);return json({error:'Batch supplier search failed. Retry with fewer BOM lines.'},502)}
}
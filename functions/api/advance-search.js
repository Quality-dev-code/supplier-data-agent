function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}})}
function clean(value,max=240){return String(value||'').replace(/[\u0000-\u001f]/g,' ').slice(0,max)}
function localityRank(text){
 const s=String(text||'').toLowerCase();
 if(/coimbatore|kovai/.test(s))return 0;
 if(/tamil nadu|tiruppur|erode|salem|chennai|madurai|trichy|tiruchirappalli|hosur|karur|namakkal|vellore|tirunelveli/.test(s))return 1;
 return 2;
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
  const body=await request.json(),items=Array.isArray(body.items)?body.items.map(x=>String(x).trim()).filter(x=>x.length>2&&x.length<500).slice(0,12):[];
  if(!items.length)return json({error:'No valid BOM lines.'},400);
  const city=clean(body.city||'Coimbatore',80),country=clean(body.country||'India',80),instructions=clean(body.instructions||'',500);
  const groups=await Promise.all(items.map(async item=>{
   const searchItem=clean(item+' '+instructions,850);
   const queries=[
    {query:'site:indiamart.com '+searchItem+' supplier '+city,source:'IndiaMART'},
    {query:'site:indiamart.com '+searchItem+' supplier Tamil Nadu',source:'IndiaMART'},
    {query:'site:indiamart.com '+searchItem+' manufacturer supplier India',source:'IndiaMART'},
    {query:searchItem+' manufacturer supplier dealer '+city+' '+country,source:'Web'}
   ];
   const payloads=await Promise.all(queries.map(async q=>{
    const r=await fetch('https://api.tavily.com/search',{method:'POST',headers:{'content-type':'application/json',...(env.TAVILY_API_KEY?{}:{'X-Tavily-Access-Mode':'keyless'})},body:JSON.stringify({...(env.TAVILY_API_KEY?{api_key:env.TAVILY_API_KEY}:{}),query:q.query,search_depth:'advanced',topic:'general',max_results:6,include_answer:false,include_raw_content:false,include_images:true})});
    if(!r.ok){console.error('Tavily error',r.status,(await r.text()).slice(0,250));return {results:[],images:[]};}
    return {...await r.json(),_source:q.source};
   }));
   const seen=new Set();
   const results=payloads.flatMap(p=>(p.results||[]).map(x=>{
    let domain='';try{domain=new URL(x.url).hostname;if(domain.startsWith('www.'))domain=domain.slice(4)}catch{}
    const marketplace=/indiamart\.com$/i.test(domain),rank=localityRank([x.title,x.content,x.url].join(' '));
    return {title:clean(x.title),url:String(x.url||''),content:clean(x.content,1200),domain,source:marketplace?'IndiaMART':'Web',imageReferences:[],locationTier:rank===0?'Coimbatore':rank===1?'Tamil Nadu':'India / location not confirmed'};
   })).filter(x=>(x.url.startsWith('https://')||x.url.startsWith('http://'))&&!seen.has(x.url)&&seen.add(x.url))
    .sort((a,b)=>{const localityDiff=localityRank(a.title+' '+a.content+' '+a.url)-localityRank(b.title+' '+b.content+' '+b.url);if(localityDiff)return localityDiff;return (a.source==='IndiaMART'?0:1)-(b.source==='IndiaMART'?0:1)}).slice(0,24);
   const imageSeen=new Set();
   const images=payloads.flatMap(p=>(Array.isArray(p.images)?p.images:[]).map(x=>({url:String(x.url||''),description:clean(x.description,300),source_url:String(x.source_url||''),source:p._source})))
    .filter(x=>/^https?:\/\//i.test(x.url)&&!imageSeen.has(x.url)&&imageSeen.add(x.url)).slice(0,12);
   return {item,results,images,marketplaceNote:'IndiaMART listings are discovered through indexed public webpages. Confirm listing details, seller location and images on the original listing.'};
  }));
  return json({groups,items_count:items.length,access_mode:env.TAVILY_API_KEY?'authenticated':'keyless (rate-limited)'});
 }catch(e){console.error('Advance search failed',e);return json({error:'Batch supplier search failed. Retry with fewer BOM lines.'},502)}
}

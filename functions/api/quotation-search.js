function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store'}})}
const clean=(v,n=500)=>String(v||'').replace(/[\\u0000-\\u001f]/g,' ').slice(0,n);
export async function onRequestPost({request,env}){
  try{
    const h=request.headers.get('Authorization')||'',token=h.startsWith('Bearer ')?h.slice(7):'';
    if(!token)return json({error:'Sign in again.'},401);
    const base=(env.SUPABASE_URL||env.VITE_SUPABASE_URL||'').replace(/\\/$/,'');
    const key=env.SUPABASE_ANON_KEY||env.SUPABASE_PUBLISHABLE_KEY||env.VITE_SUPABASE_ANON_KEY;
    if(!base||!key)return json({error:'Backend configuration missing.'},503);
    const auth=await fetch(base+'/auth/v1/user',{headers:{apikey:key,Authorization:'Bearer '+token}});
    if(!auth.ok)return json({error:'Session expired. Sign in again.'},401);
    const body=await request.json(),q=clean(body.query,300);
    if(q.length<3)return json({error:'Enter an item specification (at least 3 characters).'},400);
    const queries=[q+' supplier manufacturer Coimbatore Tamil Nadu India',q+' price quotation supplier India','site:indiamart.com '+q+' supplier'];
    const settled=await Promise.allSettled(queries.map(async query=>{
      const response=await fetch('https://api.tavily.com/search',{
        method:'POST',
        headers:{'content-type':'application/json',...(env.TAVILY_API_KEY?{}:{'X-Tavily-Access-Mode':'keyless'})},
        body:JSON.stringify({...(env.TAVILY_API_KEY?{api_key:env.TAVILY_API_KEY}:{}),query,search_depth:'advanced',max_results:8,include_answer:false})
      });
      if(!response.ok){
        const detail=(await response.text()).slice(0,240);
        throw new Error('Search provider returned HTTP '+response.status+(detail?': '+detail:''));
      }
      const payload=await response.json();
      if(!Array.isArray(payload.results))throw new Error('Search provider returned an unexpected response.');
      return payload.results;
    }));
    const successful=settled.filter(x=>x.status==='fulfilled');
    const failures=settled.filter(x=>x.status==='rejected');
    if(!successful.length){
      console.error('All quotation searches failed:',failures.map(x=>String(x.reason)));
      return json({error:'Online supplier search is temporarily unavailable. Check the Tavily API configuration and try again.'},502);
    }
    const seen=new Set();
    const results=successful.flatMap(x=>x.value).map(x=>{
      let domain='';try{domain=new URL(x.url).hostname.replace(/^www\\./,'')}catch{}
      const content=clean(x.content,1200),match=content.match(/(?:₹|INR\\s?)([\\d,]+(?:\\.\\d{1,2})?)/i);
      return{title:clean(x.title),url:String(x.url||''),content,domain,price:match?Number(match[1].replace(/,/g,'')):null};
    }).filter(x=>/^https?:\\/\\//.test(x.url)&&!seen.has(x.url)&&seen.add(x.url)).slice(0,20);
    return json({results,warning:failures.length?'Some search sources could not be reached; results may be incomplete.':null,note:'Indexed web prices are indicative; verify against the original listing.'});
  }catch(e){
    console.error('Quotation supplier search failed:',e);
    return json({error:'Supplier search failed. Please try again.'},502);
  }
}
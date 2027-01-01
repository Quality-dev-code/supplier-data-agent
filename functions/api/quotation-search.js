function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}})}
function clean(value,max=500){return Array.from(String(value??"")).filter(ch=>ch.charCodeAt(0)>=32).join("").slice(0,max)}
export async function onRequestPost({request,env}){
 try{
  const header=request.headers.get("Authorization")||"",token=header.startsWith("Bearer ")?header.slice(7):"";
  if(!token)return json({error:"Sign in again."},401);
  const base=String(env.SUPABASE_URL||env.VITE_SUPABASE_URL||"").replace(/\/$/,"");
  const key=env.SUPABASE_ANON_KEY||env.SUPABASE_PUBLISHABLE_KEY||env.VITE_SUPABASE_ANON_KEY;
  if(!base||!key)return json({error:"Backend configuration missing."},503);
  const auth=await fetch(base+"/auth/v1/user",{headers:{apikey:key,Authorization:"Bearer "+token}});
  if(!auth.ok)return json({error:"Session expired. Sign in again."},401);
  const body=await request.json(),query=clean(body.query,300).trim();
  if(query.length<3)return json({error:"Enter an item specification (at least 3 characters)."},400);
  if(!env.TAVILY_API_KEY)return json({error:"Online supplier search is not configured. Add TAVILY_API_KEY to Cloudflare Pages production environment variables and redeploy."},503);
  const queries=[query+" supplier manufacturer Coimbatore Tamil Nadu India",query+" price quotation supplier India","site:indiamart.com "+query+" supplier"];
  const settled=await Promise.allSettled(queries.map(async q=>{
   const response=await fetch("https://api.tavily.com/search",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({api_key:env.TAVILY_API_KEY,query:q,search_depth:"advanced",max_results:8,include_answer:false})});
   if(!response.ok){const detail=(await response.text()).slice(0,240);throw new Error("Search provider HTTP "+response.status+": "+detail)}
   const data=await response.json();if(!Array.isArray(data.results))throw new Error("Unexpected search provider response");return data.results;
  }));
  const good=settled.filter(x=>x.status==="fulfilled"),bad=settled.filter(x=>x.status==="rejected");
  if(!good.length){console.error("Quotation searches failed",bad.map(x=>String(x.reason)));return json({error:"Online search provider failed. Check the Tavily API key, account quota and Cloudflare environment configuration."},502)}
  const seen=new Set(),results=good.flatMap(x=>x.value).map(x=>{
   let domain="";try{domain=new URL(x.url).hostname; if(domain.startsWith("www."))domain=domain.slice(4)}catch{}
   const content=clean(x.content,1200);
   return{title:clean(x.title),url:String(x.url||""),content,domain,price:null};
  }).filter(x=>{
   if(!(x.url.startsWith("https://")||x.url.startsWith("http://"))||seen.has(x.url))return false;
   seen.add(x.url);return true;
  }).slice(0,20);
  return json({results,warning:bad.length?"Some search sources could not be reached; results may be incomplete.":null,note:"Indexed web prices are indicative; verify against the original listing."});
 }catch(error){console.error("Quotation supplier search failed",error);return json({error:"Supplier search failed. Please try again."},500)}
}
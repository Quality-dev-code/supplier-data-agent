function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

export async function onRequestPost({ request, env }) {
  try {
    const auth = request.headers.get("Authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!token) return json({ error: "Please sign in again to search." }, 401);

    const supabaseUrl = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
    const supabaseKey = env.SUPABASE_ANON_KEY || env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseKey) {
      console.error("Missing Supabase URL or publishable key in Pages Function environment.");
      return json({ error: "Backend configuration is incomplete. Check the Supabase URL and publishable key in Cloudflare Pages production settings, then redeploy." }, 503);
    }

    const userResponse = await fetch(supabaseUrl.replace(/\/$/, "") + "/auth/v1/user", {
      headers: { apikey: supabaseKey, Authorization: "Bearer " + token }
    });
    if (!userResponse.ok) return json({ error: "Your session has expired. Please sign in again." }, 401);

    const body = await request.json();
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (query.length < 2 || query.length > 200) return json({ error: "Enter a search term between 2 and 200 characters." }, 400);

    const searchQueries = [
      query + " supplier manufacturer distributor Coimbatore Tamil Nadu",
      query + " supplier manufacturer India"
    ];
    const settled = await Promise.allSettled(searchQueries.map(async (searchQuery) => {
      const response = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(env.TAVILY_API_KEY ? {} : { "X-Tavily-Access-Mode": "keyless" })
        },
        body: JSON.stringify({
          ...(env.TAVILY_API_KEY ? { api_key: env.TAVILY_API_KEY } : {}),
          query: searchQuery,
          search_depth: "advanced",
          topic: "general",
          max_results: 10,
          include_answer: false,
          include_raw_content: false
        })
      });
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 300);
        console.error("Tavily search error", response.status, detail);
        throw new Error("Provider HTTP " + response.status + ": " + detail);
      }
      const payload = await response.json();
      if (!Array.isArray(payload.results)) throw new Error("Unexpected search provider response");
      return payload.results;
    }));
    const successful = settled.filter(x => x.status === "fulfilled");
    const failed = settled.filter(x => x.status === "rejected");
    if (!successful.length) {
      const diagnostic = String(failed[0]?.reason?.message || "No provider response").slice(0, 300);
      console.error("All supplier search requests failed:", diagnostic);
      return json({ error: env.TAVILY_API_KEY ? "Online search provider rejected the request. Check the Tavily API key and account quota." : "Online search requires a Tavily API key. Add TAVILY_API_KEY to Cloudflare Pages and redeploy.", diagnostic }, 502);
    }
    const rawResults = successful.flatMap(result => result.value);
    const seenUrls = new Set();
    const results = rawResults.map((item) => {
      let domain = "";
      try { domain = new URL(item.url).hostname.replace(/^www\./, ""); } catch {}
      return {
        title: String(item.title || "").slice(0, 300),
        url: String(item.url || ""),
        content: String(item.content || "").slice(0, 1200),
        score: Number.isFinite(item.score) ? item.score : null,
        domain
      };
    }).filter((item) => {
      if (!(item.url.startsWith("https://") || item.url.startsWith("http://")) || seenUrls.has(item.url)) return false;
      seenUrls.add(item.url);
      return true;
    }).sort((a,b) => {
      const local = value => /coimbatore|tiruppur|erode|salem|pollachi/i.test(value) ? 1 : 0;
      return local(b.title + " " + b.content) - local(a.title + " " + a.content);
    }).slice(0,18);

    return json({ query, results, result_count: results.length, provider: "Tavily web search", access_mode: env.TAVILY_API_KEY ? "authenticated" : "keyless (rate-limited)", warning: failed.length ? "One search request failed; results may be incomplete." : null, local_priority: "Coimbatore, Tamil Nadu" });
  } catch (error) {
    console.error("Supplier search failed", error);
    return json({ error: "Supplier search failed. Please try again.", diagnostic: String(error?.message || error).slice(0, 300) }, 500);
  }
}

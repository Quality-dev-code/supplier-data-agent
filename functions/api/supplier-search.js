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

    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
      return json({ error: "Search backend is not configured. Add the Supabase backend environment variables in Cloudflare Pages." }, 503);
    }

    const userResponse = await fetch(env.SUPABASE_URL.replace(/\/$/, "") + "/auth/v1/user", {
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: "Bearer " + token }
    });
    if (!userResponse.ok) return json({ error: "Your session has expired. Please sign in again." }, 401);

    if (!env.TAVILY_API_KEY) {
      return json({ error: "Web search is not connected yet. Add the free Tavily API key as TAVILY_API_KEY in Cloudflare Pages settings." }, 503);
    }

    const body = await request.json();
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (query.length < 2 || query.length > 200) return json({ error: "Enter a search term between 2 and 200 characters." }, 400);

    const searchQuery = query + " supplier manufacturer distributor Coimbatore Tamil Nadu India";
    const searchResponse = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: env.TAVILY_API_KEY,
        query: searchQuery,
        search_depth: "basic",
        topic: "general",
        max_results: 12,
        include_answer: false,
        include_raw_content: false
      })
    });
    if (!searchResponse.ok) {
      const detail = await searchResponse.text();
      console.error("Tavily search error", searchResponse.status, detail.slice(0, 500));
      return json({ error: "The web search provider could not complete the search. Please try again later." }, 502);
    }

    const payload = await searchResponse.json();
    const results = (payload.results || []).map((item) => {
      let domain = "";
      try { domain = new URL(item.url).hostname.replace(/^www\./, ""); } catch {}
      return {
        title: String(item.title || "").slice(0, 300),
        url: String(item.url || ""),
        content: String(item.content || "").slice(0, 1200),
        score: Number.isFinite(item.score) ? item.score : null,
        domain
      };
    }).filter((item) => item.url.startsWith("https://") || item.url.startsWith("http://"));

    return json({ query, results, result_count: results.length, provider: "Tavily" });
  } catch (error) {
    console.error("Supplier search failed", error);
    return json({ error: "An unexpected error occurred while searching. Please try again." }, 500);
  }
}

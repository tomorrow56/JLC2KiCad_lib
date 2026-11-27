const ALLOWED_ORIGIN = "https://tomorrow56.github.io";
const ALLOWED_PATH =
  /^\/api\/(?:products\/C\d+\/svgs|components\/[a-f0-9]{32})$/i;

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin");
    const corsHeaders = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Vary": "Origin",
    };

    const reply = (message, status) =>
      new Response(message, {
        status,
        headers: {
          ...corsHeaders,
          "Content-Type": "text/plain; charset=utf-8",
        },
      });

    if (origin && origin !== ALLOWED_ORIGIN) {
      return reply("Origin not allowed", 403);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders,
      });
    }

    if (request.method !== "GET") {
      return reply("Method not allowed", 405);
    }

    const url = new URL(request.url);

    if (!ALLOWED_PATH.test(url.pathname) || url.search) {
      return reply("API path not allowed", 400);
    }

    try {
      const upstream = await fetch(
        `https://easyeda.com${url.pathname}`,
        {
          headers: {
            "Accept": "application/json",
          },
          redirect: "manual",
          signal: AbortSignal.timeout(15000),
        },
      );

      if (!upstream.ok) {
        return reply(
          `EasyEDA returned HTTP ${upstream.status}`,
          upstream.status,
        );
      }

      const contentType =
        upstream.headers.get("Content-Type") ?? "";

      if (!contentType.includes("application/json")) {
        return reply("EasyEDA returned an unexpected response", 502);
      }

      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    } catch (error) {
      console.error(
        "EasyEDA fetch failed",
        error instanceof Error ? error.stack : String(error),
      );
      return reply("Unable to connect to EasyEDA", 502);
    }
  },
};

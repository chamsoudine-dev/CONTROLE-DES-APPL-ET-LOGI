// Relais OAuth stateless pour Control Center (Cloudflare Worker).
// Rôle unique : ajouter Basic(SUPABASE_CLIENT_ID:SUPABASE_CLIENT_SECRET) lors des échanges
// /v1/oauth/token et /v1/oauth/revoke. Aucun stockage, aucun log de jeton, PKCE transmis tel quel.

const SUPABASE_API = "https://api.supabase.com";

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function isAllowedRedirectUri(raw) {
  if (typeof raw !== "string" || !raw) return false;
  try {
    const u = new URL(raw);
    return (
      u.protocol === "http:" &&
      (u.hostname === "127.0.0.1" || u.hostname === "localhost") &&
      !u.username &&
      !u.password &&
      !u.hash
    );
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "POST") {
      return json(405, { error: "method_not_allowed" });
    }
    if (!env.SUPABASE_CLIENT_ID || !env.SUPABASE_CLIENT_SECRET) {
      return json(500, { error: "relay_not_configured" });
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return json(400, { error: "invalid_request" });
    }

    if (body.client_id && body.client_id !== env.SUPABASE_CLIENT_ID) {
      return json(401, { error: "invalid_client" });
    }

    const basic = btoa(`${env.SUPABASE_CLIENT_ID}:${env.SUPABASE_CLIENT_SECRET}`);

    if (url.pathname === "/token") {
      const form = new URLSearchParams();
      if (body.grant_type === "authorization_code") {
        if (!body.code || !body.code_verifier || !isAllowedRedirectUri(body.redirect_uri)) {
          return json(400, { error: "invalid_request" });
        }
        form.set("grant_type", "authorization_code");
        form.set("code", String(body.code));
        form.set("redirect_uri", String(body.redirect_uri));
        form.set("code_verifier", String(body.code_verifier));
      } else if (body.grant_type === "refresh_token") {
        if (!body.refresh_token) {
          return json(400, { error: "invalid_request" });
        }
        form.set("grant_type", "refresh_token");
        form.set("refresh_token", String(body.refresh_token));
      } else {
        return json(400, { error: "unsupported_grant_type" });
      }

      const upstream = await fetch(`${SUPABASE_API}/v1/oauth/token`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: `Basic ${basic}`,
        },
        body: form.toString(),
      });
      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: {
          "content-type": upstream.headers.get("content-type") || "application/json",
          "cache-control": "no-store",
        },
      });
    }

    if (url.pathname === "/revoke") {
      if (!body.token) {
        return json(400, { error: "invalid_request" });
      }
      const form = new URLSearchParams();
      form.set("token", String(body.token));
      const upstream = await fetch(`${SUPABASE_API}/v1/oauth/revoke`, {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: `Basic ${basic}`,
        },
        body: form.toString(),
      });
      return new Response(null, {
        status: upstream.status,
        headers: { "cache-control": "no-store" },
      });
    }

    return json(404, { error: "not_found" });
  },
};

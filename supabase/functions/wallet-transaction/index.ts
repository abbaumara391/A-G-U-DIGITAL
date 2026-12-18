// A G U DIGITAL - wallet-transaction
// INTERNAL ONLY. Never call this function from a customer browser or mobile app.
// Caller must provide the project's Supabase secret API key in the apikey header
// and the private AGU_INTERNAL_FUNCTION_SECRET in x-agu-internal-key.
// Supabase gateway JWT verification is disabled for this function because
// modern sb_secret_ keys are API keys, not JWTs. @supabase/server validates them.

import { withSupabase } from "npm:@supabase/server@1";

function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aa = encoder.encode(a);
  const bb = encoder.encode(b);
  let diff = aa.length ^ bb.length;
  const max = Math.max(aa.length, bb.length);
  for (let i = 0; i < max; i++) diff |= (aa[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export default {
  fetch: withSupabase({ auth: "secret" }, async (req: Request, ctx) => {
    if (req.method !== "POST") {
      return json({ success: false, message: "Method not allowed" }, 405);
    }

    const internalSecret = Deno.env.get("AGU_INTERNAL_FUNCTION_SECRET");
    if (!internalSecret) {
      console.error("AGU_INTERNAL_FUNCTION_SECRET is not configured");
      return json({ success: false, message: "Internal function configuration is incomplete" }, 500);
    }

    const suppliedSecret = req.headers.get("x-agu-internal-key") ?? "";
    if (!constantTimeEqual(suppliedSecret, internalSecret)) {
      return json({ success: false, message: "Not authorized" }, 401);
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return json({ success: false, message: "Invalid JSON body" }, 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return json({ success: false, message: "Invalid JSON body" }, 400);
    }

    const walletId = typeof body.wallet_id === "string" ? body.wallet_id.trim() : "";
    const entryType = body.entry_type;
    const amount = body.amount;
    const reference = typeof body.reference === "string" ? body.reference.trim() : "";
    const description = typeof body.description === "string" ? body.description : null;
    const metadata = body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)
      ? body.metadata : {};

    if (
      !walletId ||
      !["credit", "debit", "adjustment"].includes(String(entryType)) ||
      typeof amount !== "number" ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      Math.round(amount * 100) !== amount * 100 ||
      reference.length < 8 ||
      reference.length > 120
    ) {
      return json({ success: false, message: "Invalid wallet transaction input" }, 400);
    }

    const { data, error } = await ctx.supabaseAdmin.rpc("agu_post_wallet_transaction", {
      p_wallet_id: walletId,
      p_entry_type: entryType,
      p_amount: amount,
      p_reference: reference,
      p_description: description,
      p_metadata: metadata,
    });

    if (error) {
      console.error("wallet transaction RPC failed:", error.message);
      const status = error.code === "22003" ? 409
        : error.code === "P0002" ? 404
        : error.code === "42501" ? 403
        : 400;
      return json({ success: false, message: "Wallet transaction could not be posted" }, status);
    }

    return json({
      success: true,
      transaction: Array.isArray(data) ? data[0] : data,
    });
  }),
};

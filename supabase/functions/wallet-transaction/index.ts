// A G U DIGITAL - wallet-transaction
// INTERNAL ONLY. Never expose this endpoint to customer clients.
// Configure AGU_INTERNAL_FUNCTION_SECRET as a Supabase Edge Function secret.
// Requests must also pass through Supabase's service-role JWT gateway.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-agu-internal-key",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const aa = encoder.encode(a);
  const bb = encoder.encode(b);
  let diff = aa.length ^ bb.length;
  const max = Math.max(aa.length, bb.length);
  for (let i = 0; i < max; i++) diff |= (aa[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, message: "Method not allowed" }, 405);

  const internalSecret = Deno.env.get("AGU_INTERNAL_FUNCTION_SECRET");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  if (!internalSecret || !serviceRoleKey || !supabaseUrl) {
    return json({ success: false, message: "Internal function configuration is incomplete" }, 500);
  }

  const suppliedSecret = req.headers.get("x-agu-internal-key") ?? "";
  const authorization = req.headers.get("Authorization") ?? "";
  if (!constantTimeEqual(suppliedSecret, internalSecret) ||
      authorization !== `Bearer ${serviceRoleKey}`) {
    return json({ success: false, message: "Not authorized" }, 401);
  }

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ success: false, message: "Invalid JSON body" }, 400); }

  const walletId = typeof body.wallet_id === "string" ? body.wallet_id : "";
  const entryType = body.entry_type;
  const amount = body.amount;
  const reference = typeof body.reference === "string" ? body.reference.trim() : "";
  const description = typeof body.description === "string" ? body.description : null;
  const metadata = body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata)
    ? body.metadata : {};

  if (!walletId || !["credit","debit","adjustment"].includes(String(entryType)) ||
      typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 ||
      Math.round(amount * 100) !== amount * 100 || reference.length < 8 || reference.length > 120) {
    return json({ success: false, message: "Invalid wallet transaction input" }, 400);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.rpc("agu_post_wallet_transaction", {
    p_wallet_id: walletId,
    p_entry_type: entryType,
    p_amount: amount,
    p_reference: reference,
    p_description: description,
    p_metadata: metadata,
  });

  if (error) {
    console.error("wallet transaction RPC failed:", error.message);
    const status = error.code === "22003" ? 409 : error.code === "P0002" ? 404 :
      error.code === "42501" ? 403 : 400;
    return json({ success: false, message: error.message }, status);
  }
  return json({ success: true, transaction: Array.isArray(data) ? data[0] : data });
});

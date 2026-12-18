// A G U DIGITAL - wallet-history
// Authenticated, read-only wallet ledger history. RLS remains the final data boundary.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, message: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = req.headers.get("Authorization");
  if (!url || !anonKey) return json({ success: false, message: "Function configuration is incomplete" }, 500);
  if (!authorization?.startsWith("Bearer ")) return json({ success: false, message: "Authentication required" }, 401);

  const client = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user) return json({ success: false, message: "Invalid or expired session" }, 401);

  let body: { limit?: number; before?: string } = {};
  try { body = await req.json(); } catch { body = {}; }
  const limit = Number.isInteger(body.limit) ? Math.min(Math.max(Number(body.limit), 1), 50) : 20;

  let query = client
    .from("wallet_ledger")
    .select("id,wallet_id,currency_code,entry_type,amount,balance_after,reference,description,created_at")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (body.before) {
    const parsed = new Date(body.before);
    if (Number.isNaN(parsed.getTime())) return json({ success: false, message: "Invalid before timestamp" }, 400);
    query = query.lt("created_at", parsed.toISOString());
  }

  const { data, error } = await query;
  if (error) {
    console.error("wallet-history query failed:", error.message);
    return json({ success: false, message: "Unable to load wallet history" }, 500);
  }
  return json({ success: true, entries: data ?? [] });
});

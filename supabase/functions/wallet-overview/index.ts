// A G U DIGITAL - wallet-overview
// Authenticated read-only endpoint. It never changes wallet balances.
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

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = req.headers.get("Authorization");

  if (!supabaseUrl || !anonKey) {
    return json({ success: false, message: "Function configuration is incomplete" }, 500);
  }
  if (!authorization?.startsWith("Bearer ")) {
    return json({ success: false, message: "Authentication required" }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) {
    return json({ success: false, message: "Invalid or expired session" }, 401);
  }

  const { data: wallets, error } = await userClient
    .from("wallets")
    .select("id,currency_code,balance,status,created_at,updated_at")
    .eq("user_id", authData.user.id)
    .order("currency_code", { ascending: true });

  if (error) {
    console.error("wallet-overview query failed:", error.message);
    return json({ success: false, message: "Unable to load wallet overview" }, 500);
  }

  return json({
    success: true,
    account_id: authData.user.id,
    wallets: (wallets ?? []).map((wallet) => ({
      id: wallet.id,
      currency: wallet.currency_code,
      balance: Number(wallet.balance),
      status: wallet.status,
      created_at: wallet.created_at,
      updated_at: wallet.updated_at,
    })),
  });
});

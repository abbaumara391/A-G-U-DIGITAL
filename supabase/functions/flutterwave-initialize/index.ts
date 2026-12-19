// A G U DIGITAL — Flutterwave hosted checkout initializer
// Customer-facing. Secret keys stay server-side.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { success: false, message: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY") ??
    Deno.env.get("AGU_SUPABASE_PUBLISHABLE_KEY") ?? "";
  const serverKey = Deno.env.get("AGU_SUPABASE_SECRET_KEY") ?? "";
  const flwSecret = Deno.env.get("FLW_SECRET_KEY") ?? "";
  const authorization = req.headers.get("Authorization") ?? "";

  if (!url || !publicKey || !serverKey || !flwSecret) {
    return json(500, { success: false, message: "Payment service is not fully configured" });
  }
  if (!authorization.startsWith("Bearer ")) {
    return json(401, { success: false, message: "Authentication required" });
  }

  const userClient = createClient(url, publicKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) {
    return json(401, { success: false, message: "Invalid or expired login session" });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return json(400, { success: false, message: "Invalid request body" });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return json(400, { success: false, message: "Invalid JSON request body" });
  }

  const amount = body.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount) ||
      amount < 100 || Math.round(amount * 100) !== amount * 100) {
    return json(400, { success: false, message: "Minimum deposit is NGN 100. Use an amount with no more than two decimal places." });
  }

  const admin = createClient(url, serverKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const { data: provider, error: providerError } = await admin
    .from("payment_providers")
    .select("provider_code,environment,status")
    .eq("provider_code", "flutterwave")
    .maybeSingle();

  if (providerError || !provider || provider.environment !== "sandbox" || provider.status !== "testing") {
    return json(503, { success: false, message: "Flutterwave sandbox is not enabled for testing" });
  }

  const { data: wallet, error: walletError } = await admin
    .from("wallets")
    .select("id,status,currency_code")
    .eq("user_id", authData.user.id)
    .eq("currency_code", "NGN")
    .maybeSingle();

  if (walletError || !wallet || wallet.status !== "active") {
    return json(409, { success: false, message: "Your NGN wallet is unavailable" });
  }

  const email = authData.user.email;
  if (!email) return json(400, { success: false, message: "Your account needs a verified email address before checkout" });

  const metadata = authData.user.user_metadata ?? {};
  const customerName = typeof metadata.full_name === "string" && metadata.full_name.trim()
    ? metadata.full_name.trim()
    : (typeof metadata.name === "string" && metadata.name.trim() ? metadata.name.trim() : "A G U DIGITAL Customer");

  const reference = "AGU-FLW-" + crypto.randomUUID();

  const { error: attemptError } = await admin
    .from("payment_attempts")
    .insert({
      user_id: authData.user.id,
      wallet_id: wallet.id,
      provider_code: "flutterwave",
      reference,
      amount,
      currency_code: "NGN",
      status: "initiated",
      provider_payload: {},
    });

  if (attemptError) {
    console.error("Could not create Flutterwave payment attempt:", attemptError.message);
    return json(500, { success: false, message: "Could not start payment" });
  }

  const { error: transactionError } = await admin
    .from("transactions")
    .insert({
      user_id: authData.user.id,
      wallet_id: wallet.id,
      reference,
      service_type: "wallet_funding",
      amount,
      currency: "NGN",
      status: "pending",
      description: "Wallet funding via Flutterwave",
      metadata: { provider: "flutterwave", environment: "sandbox" },
    });

  if (transactionError) {
    await admin.from("payment_attempts").update({ status: "failed" }).eq("reference", reference);
    console.error("Could not create deposit transaction:", transactionError.message);
    return json(500, { success: false, message: "Could not create payment record" });
  }

  const redirectUrl = "https://abbaumara391.github.io/A-G-U-DIGITAL/?payment=flutterwave-return";

  let flwResponse: Response;
  try {
    flwResponse = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${flwSecret}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        tx_ref: reference,
        amount: amount.toFixed(2),
        currency: "NGN",
        redirect_url: redirectUrl,
        customer: { email, name: customerName },
        customizations: {
          title: "A G U DIGITAL Wallet Funding",
          description: "Fund your NGN wallet",
        },
        meta: { agu_user_id: authData.user.id, purpose: "wallet_funding" },
      }),
    });
  } catch (error) {
    await admin.from("payment_attempts").update({ status: "failed" }).eq("reference", reference);
    await admin.from("transactions").update({ status: "failed" }).eq("reference", reference);
    console.error("Flutterwave checkout request failed:", error);
    return json(502, { success: false, message: "Flutterwave checkout is temporarily unavailable" });
  }

  const flw = await flwResponse.json().catch(() => null);
  const checkoutUrl = flw?.data?.link;

  if (!flwResponse.ok || flw?.status !== "success" ||
      typeof checkoutUrl !== "string" ||
      !checkoutUrl.startsWith("https://checkout.flutterwave.com/")) {
    await admin.from("payment_attempts").update({
      status: "failed",
      provider_payload: { response_status: flw?.status ?? "error" },
    }).eq("reference", reference);
    await admin.from("transactions").update({ status: "failed" }).eq("reference", reference);
    console.error("Flutterwave did not return a valid checkout link:", flw?.message ?? flwResponse.status);
    return json(502, { success: false, message: "Flutterwave could not create the checkout session" });
  }

  const { error: updateError } = await admin
    .from("payment_attempts")
    .update({
      status: "pending",
      checkout_url: checkoutUrl,
      provider_payload: { checkout_created: true },
      updated_at: new Date().toISOString(),
    })
    .eq("reference", reference);

  if (updateError) {
    console.error("Could not save checkout link:", updateError.message);
    return json(500, { success: false, message: "Checkout was created but could not be saved. Contact support before retrying." });
  }

  return json(200, {
    success: true,
    reference,
    amount,
    currency: "NGN",
    checkout_url: checkoutUrl,
    environment: "sandbox",
  });
});

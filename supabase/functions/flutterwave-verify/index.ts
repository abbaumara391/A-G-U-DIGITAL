// A G U DIGITAL — Flutterwave payment verification and wallet posting
// Customer-facing. Never trusts the browser redirect or webhook payload alone.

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

  const reference = typeof body.reference === "string" ? body.reference.trim() : "";
  if (!/^AGU-FLW-[0-9a-f-]{36}$/i.test(reference)) {
    return json(400, { success: false, message: "Invalid payment reference" });
  }

  const admin = createClient(url, serverKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const { data: attempt, error: attemptError } = await admin
    .from("payment_attempts")
    .select("id,user_id,wallet_id,provider_code,reference,amount,currency_code,status")
    .eq("reference", reference)
    .eq("user_id", authData.user.id)
    .eq("provider_code", "flutterwave")
    .maybeSingle();

  if (attemptError) {
    console.error("Payment attempt lookup failed:", attemptError.message);
    return json(500, { success: false, message: "Unable to find payment" });
  }
  if (!attempt) return json(404, { success: false, message: "Payment not found" });

  if (attempt.status === "successful") {
    const { data: wallet } = await admin.from("wallets")
      .select("balance,currency_code").eq("id", attempt.wallet_id).maybeSingle();
    return json(200, {
      success: true,
      already_processed: true,
      status: "successful",
      reference,
      balance: wallet?.balance ?? null,
      currency: wallet?.currency_code ?? "NGN",
    });
  }

  if (!["initiated", "pending"].includes(attempt.status)) {
    return json(409, { success: false, status: attempt.status, message: "This payment cannot be verified again" });
  }

  let providerResponse: Response;
  try {
    providerResponse = await fetch(
      "https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=" +
        encodeURIComponent(reference),
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${flwSecret}`,
          Accept: "application/json",
        },
      },
    );
  } catch (error) {
    console.error("Flutterwave verification request failed:", error);
    return json(502, { success: false, message: "Could not reach Flutterwave. Try again shortly." });
  }

  const verification = await providerResponse.json().catch(() => null);
  if (!providerResponse.ok || verification?.status !== "success" || !verification?.data) {
    return json(502, { success: false, message: "Flutterwave could not verify this payment yet" });
  }

  const tx = verification.data;
  const providerStatus = String(tx.status ?? "").toLowerCase();
  const verifiedAmount = Number(tx.amount);
  const verifiedCurrency = String(tx.currency ?? "").toUpperCase();
  const verifiedReference = String(tx.tx_ref ?? "");

  if (verifiedReference !== reference) {
    return json(409, { success: false, status: "requires_review", message: "Payment reference mismatch. Contact support." });
  }

  if (providerStatus !== "successful") {
    if (providerStatus === "failed" || providerStatus === "cancelled") {
      await admin.from("payment_attempts").update({ status: "failed" }).eq("id", attempt.id);
      await admin.from("transactions").update({ status: "failed", updated_at: new Date().toISOString() })
        .eq("reference", reference).eq("user_id", authData.user.id);
      return json(200, { success: false, status: "failed", reference, message: "Flutterwave reports that this payment was not successful." });
    }
    return json(200, { success: false, status: "pending", reference, message: "Payment is not confirmed yet. Check again shortly." });
  }

  if (verifiedCurrency !== attempt.currency_code ||
      !Number.isFinite(verifiedAmount) ||
      verifiedAmount !== Number(attempt.amount)) {
    await admin.from("payment_attempts").update({ status: "requires_review" }).eq("id", attempt.id);
    await admin.from("transactions").update({ status: "requires_review", updated_at: new Date().toISOString() })
      .eq("reference", reference).eq("user_id", authData.user.id);
    return json(409, { success: false, status: "requires_review", reference, message: "Payment details do not match. Contact support; no wallet credit was made." });
  }

  const safeProviderPayload = {
    provider: "flutterwave",
    provider_transaction_id: tx.id === undefined ? null : String(tx.id),
    flw_ref: typeof tx.flw_ref === "string" ? tx.flw_ref : null,
    status: providerStatus,
    amount: verifiedAmount,
    currency: verifiedCurrency,
    verified_at: new Date().toISOString(),
  };

  const { data: posted, error: postingError } = await admin.rpc(
    "agu_complete_flutterwave_deposit",
    {
      p_reference: reference,
      p_provider_transaction_id: tx.id === undefined ? "" : String(tx.id),
      p_verified_amount: verifiedAmount,
      p_verified_currency: verifiedCurrency,
      p_verified_status: providerStatus,
      p_provider_reference: typeof tx.flw_ref === "string" ? tx.flw_ref : null,
      p_provider_payload: safeProviderPayload,
    },
  );

  if (postingError) {
    console.error("Atomic wallet posting failed:", postingError.message);
    return json(500, { success: false, status: "requires_review", reference, message: "Payment was verified but wallet posting needs support review. Do not pay again." });
  }

  const result = Array.isArray(posted) ? posted[0] : posted;
  return json(200, {
    success: true,
    status: "successful",
    reference,
    amount: Number(attempt.amount),
    currency: attempt.currency_code,
    balance: result?.new_balance ?? null,
    already_processed: result?.replayed ?? false,
  });
});

// A G U DIGITAL — Flutterwave V3 test webhook receiver
// Receives notifications only. It does NOT verify payments or credit wallets.
// Flutterwave signature is checked using the dashboard Secret Hash.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return json(405, { error: "Method not allowed" });
  }

  const expectedHash = Deno.env.get("FLW_WEBHOOK_SECRET_HASH") ?? "";
  const receivedHash = req.headers.get("verif-hash") ?? "";

  if (!expectedHash || !receivedHash ||
      !constantTimeEqual(expectedHash, receivedHash)) {
    return json(401, { error: "Invalid webhook authentication" });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseKey = Deno.env.get("AGU_SUPABASE_SECRET_KEY") ?? "";

  if (!supabaseUrl || !supabaseKey) {
    console.error("Missing Supabase server configuration");
    return json(500, { error: "Webhook receiver is not configured" });
  }

  let rawBody = "";
  let payload: Record<string, unknown>;

  try {
    rawBody = await req.text();
    if (rawBody.length > 256_000) {
      return json(413, { error: "Webhook payload too large" });
    }
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return json(400, { error: "Invalid webhook payload" });
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return json(400, { error: "Invalid JSON payload" });
  }

  const data = payload.data && typeof payload.data === "object"
    ? payload.data as Record<string, unknown>
    : {};

  const transactionId = data.id === undefined || data.id === null
    ? ""
    : String(data.id);

  const eventId = transactionId || await sha256Hex(rawBody);
  const eventType = typeof payload.event === "string"
    ? payload.event
    : typeof payload.type === "string"
      ? payload.type
      : "unknown";

  // Store only payment identifiers/status, not customer card or personal details.
  const safePayload = {
    event: eventType,
    transaction_id: transactionId || null,
    tx_ref: typeof data.tx_ref === "string" ? data.tx_ref : null,
    status: typeof data.status === "string" ? data.status : null,
    amount: typeof data.amount === "number" || typeof data.amount === "string"
      ? data.amount
      : null,
    currency: typeof data.currency === "string" ? data.currency : null,
  };

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });

  const { error } = await supabase
    .from("payment_webhooks")
    .upsert(
      {
        provider_code: "flutterwave",
        event_id: eventId,
        event_type: eventType,
        signature_valid: true,
        processing_status: "received",
        payload: safePayload,
      },
      {
        onConflict: "provider_code,event_id",
        ignoreDuplicates: true,
      },
    );

  if (error) {
    console.error("Could not record Flutterwave webhook:", error.message);
    return json(500, { error: "Could not record webhook" });
  }

  // A 200 response acknowledges receipt. Payment verification is a separate step.
  return json(200, { received: true });
});

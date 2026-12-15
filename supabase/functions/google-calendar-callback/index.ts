
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

Deno.serve(async (req) => {
  const url = new URL(req.url);

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  // Check Google's response
  if (!code || !state) {
    return Response.redirect(
      "http://localhost:4200?calendar=error",
      303
    );
  }

  // Find the user associated with this OAuth state
  const { data: stateData, error: stateError } = await supabase
    .from("google_calendar_oauth_states")
    .delete()
    .eq("state", state)
    .gt("expires_at", new Date().toISOString())
    .select("user_id")
    .maybeSingle();

  if (stateError || !stateData) {
    return Response.redirect(
      "http://localhost:4200?calendar=error",
      303
    );
  }

  // Exchange authorization code for Google tokens
  const response = await fetch(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        code,
        client_id: Deno.env.get("GOOGLE_CLIENT_ID")!,
        client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!,
        redirect_uri:
          "https://olsptpdajwitnkvflsjp.supabase.co/functions/v1/google-calendar-callback",
        grant_type: "authorization_code"
      })
    }
  );

  const tokens = await response.json();

  if (!response.ok || !tokens.refresh_token) {
    console.error("Google token error:", tokens);

    return Response.redirect(
      "http://localhost:4200?calendar=error",
      303
    );
  }

  // Encrypt the refresh token before saving it
  const keyBytes = Uint8Array.from(
    Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY")!.match(/.{2}/g)!,
    byte => parseInt(byte, 16)
  );

  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    "AES-GCM",
    false,
    ["encrypt"]
  );

  const iv = crypto.getRandomValues(new Uint8Array(12));

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(tokens.refresh_token)
  );

  // Store IV and encrypted token together in one database column
  const savedToken =
    btoa(String.fromCharCode(...iv)) + "." +
    btoa(String.fromCharCode(...new Uint8Array(encrypted)));

  // Save the Google connection for this Supabase user
  const { error } = await supabase
    .from("google_calendar_connections")
    .upsert(
      {
        user_id: stateData.user_id,
        encrypted_refresh_token: savedToken
      },
      { onConflict: "user_id" }
    );

  if (error) {
    console.error("Database error:", error);

    return Response.redirect(
      "http://localhost:4200?calendar=error",
      303
    );
  }

  return Response.redirect(
    "http://localhost:4200?calendar=connected",
    303
  );
});

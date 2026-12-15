
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "http://localhost:4200",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const authHeader = req.headers.get("Authorization");

  if (!authHeader) {
    return Response.json(
      { error: "Not logged in" },
      { status: 401, headers: corsHeaders }
    );
  }

  // Identify the logged-in user
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!
  );

  const { data, error } = await supabase.auth.getUser(
    authHeader.replace("Bearer ", "")
  );

  if (error || !data.user) {
    return Response.json(
      { error: "Invalid user" },
      { status: 401, headers: corsHeaders }
    );
  }

  // Create a temporary OAuth state
  const state = crypto.randomUUID();

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  const { error: saveError } = await admin
    .from("google_calendar_oauth_states")
    .insert({
      state,
      user_id: data.user.id,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString()
    });

if (saveError) {
  console.error("OAuth state save error:", saveError);

  return Response.json(
    { error: "Could not start Google connection" },
    { status: 500, headers: corsHeaders }
  );
}

  // Build Google's authorization URL
  const googleUrl = new URL(
    "https://accounts.google.com/o/oauth2/v2/auth"
  );

  googleUrl.search = new URLSearchParams({
    client_id: Deno.env.get("GOOGLE_CLIENT_ID")!,
    redirect_uri:
      "https://olsptpdajwitnkvflsjp.supabase.co/functions/v1/google-calendar-callback",
    response_type: "code",
    scope: "https://www.googleapis.com/auth/calendar.events.readonly",
    access_type: "offline",
    prompt: "consent",
    state
  }).toString();

  return Response.json(
    { url: googleUrl.toString() },
    { headers: corsHeaders }
  );
});

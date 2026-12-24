import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "http://localhost:4200",
  "Access-Control-Allow-Headers":
  "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function send(data: any, status = 200) {
  return Response.json(data, {
    status,
    headers: corsHeaders
  });
}

Deno.serve(async (req) => {

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return send({ error: "Method not allowed" }, 405);
  }

  // Get the requested date range
  let body;

  try {
    body = await req.json();
  } catch {
    return send({ error: "Invalid request body" }, 400);
  }

  const timeMin = body.timeMin;
  const timeMax = body.timeMax;

  // Validate the date range
  if (
    typeof timeMin !== "string" ||
    typeof timeMax !== "string"
  ) {
    return send({ error: "Invalid date range" }, 400);
  }

  const start = new Date(timeMin);
  const end = new Date(timeMax);

  if (
    isNaN(start.getTime()) ||
    isNaN(end.getTime()) ||
    start >= end
  ) {
    return send({ error: "Invalid date range" }, 400);
  }

  // Identify the logged-in user
  const authHeader = req.headers.get("Authorization");

  if (!authHeader) {
    return send({ error: "Not logged in" }, 401);
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!
  );

  const { data: userData, error: userError } =
    await supabase.auth.getUser(authHeader.replace("Bearer ", ""));

  if (userError || !userData.user) {
    return send({ error: "Invalid user" }, 401);
  }

  // Get this user's encrypted Google token
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  const { data: connection, error } = await admin
    .from("google_calendar_connections")
    .select("encrypted_refresh_token")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (error || !connection) {
    return send({ error: "Google Calendar is not connected" }, 404);
  }

  // Decrypt the refresh token
  const parts = connection.encrypted_refresh_token.split(".");

  if (parts.length !== 2) {
    return send({ error: "Invalid stored token" }, 500);
  }

  const iv = Uint8Array.from(atob(parts[0]), c => c.charCodeAt(0));
  const encrypted = Uint8Array.from(atob(parts[1]), c => c.charCodeAt(0));

  const keyBytes = Uint8Array.from(
    Deno.env.get("GOOGLE_TOKEN_ENCRYPTION_KEY")!.match(/.{2}/g)!,
    byte => parseInt(byte, 16)
  );

  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    "AES-GCM",
    false,
    ["decrypt"]
  );

  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    encrypted
  );

  const refreshToken = new TextDecoder().decode(decrypted);

  // Get a Google access token
  const tokenResponse = await fetch(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        client_id: Deno.env.get("GOOGLE_CLIENT_ID")!,
        client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!,
        refresh_token: refreshToken,
        grant_type: "refresh_token"
      })
    }
  );

  const tokens = await tokenResponse.json();

  if (!tokenResponse.ok) {
    return send({ error: "Google authentication failed" }, 400);
  }

  // Retrieve events within the requested date range
  const eventsResponse = await fetch(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events?" +
    new URLSearchParams({
      timeMin: start.toISOString(),
      timeMax: end.toISOString(),
      singleEvents: "true",
      orderBy: "startTime"
    }),
    {
      headers: {
        Authorization: `Bearer ${tokens.access_token}`
      }
    }
  );

  const events = await eventsResponse.json();

  if (!eventsResponse.ok) {
    return send({ error: "Could not retrieve calendar events" }, 400);
  }

  return send({ events: events.items || [] });
});

import { createClient } from "@supabase/supabase-js";
import { json } from "./_utils.js";
import { toExternalResponders, safeEqual } from "../../src/utils/responderPublic.js";

// Server-to-server endpoint for the Lense app (Firebase). Returns operators on
// LIVE M3 incidents, plus on-duty operators who are available. Auth is a shared
// secret in the x-api-key header (env.LENSE_API_KEY) — Lense must call this
// from its own backend (Cloud Function), never from the browser, so the key
// stays secret. Scheme scope is fixed server-side (EXTERNAL_SCHEME_ALLOWLIST).
export async function onRequestGet({ request, env }) {
  if (!env.LENSE_API_KEY) {
    return json({ error: "Endpoint not configured" }, 503);
  }
  if (!safeEqual(request.headers.get("x-api-key") || "", env.LENSE_API_KEY)) {
    return json({ error: "Unauthorized" }, 401);
  }

  // Service role bypasses RLS — fine here because the response is filtered
  // and field-limited by toExternalResponders.
  const supabaseAdmin = createClient(
    env.VITE_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
  );

  const [enRoute, onDuty, liveJobs] = await Promise.all([
    supabaseAdmin
      .from("incident_responder_locations")
      .select(
        "id, incident_id, user_id, lat, lng, recorded_at, incident_reports!inner(reference_id, scheme_id, scheme_ids, status, vehicle_allocated)",
      )
      .eq("incident_reports.status", "live"),
    supabaseAdmin
      .from("staff_locations")
      .select(
        "id, user_id, lat, lng, recorded_at, users!inner(role, is_archived, scheme_id, user_schemes(scheme_id))",
      ),
    supabaseAdmin
      .from("incident_reports")
      .select("id, reference_id, vehicle_allocated, submitted_by_user_id, created_at, scheme_id, scheme_ids")
      .eq("status", "live")
      .order("created_at", { ascending: false }),
  ]);

  const error = enRoute.error || onDuty.error || liveJobs.error;
  if (error) {
    console.error("responder-locations query failed:", error);
    return json({ error: "Failed to load locations" }, 500);
  }

  const responders = toExternalResponders({
    enRoute: enRoute.data,
    onDuty: onDuty.data,
    liveJobs: liveJobs.data,
  });

  return new Response(JSON.stringify({ responders }), {
    status: 200,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

// Pure shaping/filtering for the external (Lense) responder-locations API.
// No Supabase imports so it can be unit-tested; used by
// functions/api/responder-locations.js.
import { buildStaffPins, fromStaffLocationRow, fromLiveJobRow } from "./responderTracking.js";
import { isDemoUser } from "./schemes.js";

// Lense access is deliberately limited to the M3 scheme for now. Hard-coded on
// the server — never taken from the request — so a caller can't widen it.
export const EXTERNAL_SCHEME_ALLOWLIST = ["M3"];

// Does this incident row belong to an allowed scheme? Checks the scheme_ids
// array and falls back to the legacy single scheme_id.
export const incidentInAllowedScheme = (
  incident,
  allowed = EXTERNAL_SCHEME_ALLOWLIST,
) => {
  if (!incident) return false;
  const ids = Array.isArray(incident.scheme_ids) ? incident.scheme_ids : [];
  return ids.some((s) => allowed.includes(s)) || allowed.includes(incident.scheme_id);
};

const allowedSchemeOf = (incident, allowed) =>
  allowed.find(
    (s) => (incident.scheme_ids || []).includes(s) || incident.scheme_id === s,
  );

// Rows are { id, incident_id, lat, lng, recorded_at, incident_reports: {...} }.
// Returns only live, allowed-scheme incidents, and only the fields Lense
// needs — no operator identity.
export const toExternalPins = (rows, allowed = EXTERNAL_SCHEME_ALLOWLIST) =>
  (rows || [])
    .filter((r) => r.incident_reports?.status === "live")
    .filter((r) => incidentInAllowedScheme(r.incident_reports, allowed))
    .map((r) => ({
      incidentId: r.incident_id,
      referenceId: r.incident_reports.reference_id || null,
      scheme: allowedSchemeOf(r.incident_reports, allowed),
      vehicleAllocated: r.incident_reports.vehicle_allocated || "",
      lat: r.lat,
      lng: r.lng,
      recordedAt: r.recorded_at,
    }));

// Real, active operators only — never demo, archived or non-staff accounts.
const isShareableOperator = (user) =>
  user?.role === "staff" &&
  !user.is_archived &&
  !isDemoUser({
    schemeId: user.scheme_id,
    schemeIds: (user.user_schemes || []).map((s) => s.scheme_id),
  });

// Everything Lense may see, one entry per operator (newest position wins):
//  - "on_job": travelling to a live allowed-scheme job (even if off duty), or
//    on duty while their newest live job is on an allowed scheme.
//  - "available": on duty with no live job.
// On-duty operators busy on another scheme are left out. No operator identity.
export const toExternalResponders = (
  { enRoute, onDuty, liveJobs },
  nowMs = Date.now(),
  allowed = EXTERNAL_SCHEME_ALLOWLIST,
) => {
  const byOperator = new Map();
  const keep = (userId, entry) => {
    const prev = byOperator.get(userId);
    if (!prev || new Date(entry.recordedAt) > new Date(prev.recordedAt)) {
      byOperator.set(userId, entry);
    }
  };

  for (const row of enRoute || []) {
    const [pin] = toExternalPins([row], allowed);
    if (pin) keep(row.user_id, { ...pin, status: "on_job" });
  }

  const staff = (onDuty || [])
    .filter((row) => isShareableOperator(row.users))
    .map(fromStaffLocationRow);
  const jobs = (liveJobs || []).map((row) => ({ ...fromLiveJobRow(row), row }));
  for (const member of buildStaffPins(staff, jobs, nowMs)) {
    const incident = member.job?.row;
    if (incident && !incidentInAllowedScheme(incident, allowed)) continue;
    keep(member.userId, {
      // Lense keys its map markers on incidentId, so an available operator
      // gets a unique stand-in (the duty row id, not the user id).
      incidentId: incident ? incident.id : `available-${member.id}`,
      referenceId: incident ? incident.reference_id || null : "Available",
      scheme: incident ? allowedSchemeOf(incident, allowed) : null,
      vehicleAllocated: incident?.vehicle_allocated || "",
      lat: member.lat,
      lng: member.lng,
      recordedAt: member.recordedAt,
      status: incident ? "on_job" : "available",
    });
  }

  return [...byOperator.values()];
};

// Constant-time string compare for the shared API key.
export const safeEqual = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
};

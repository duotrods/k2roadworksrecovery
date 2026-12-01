import { describe, it, expect } from "vitest";
import {
  toExternalPins,
  toExternalResponders,
  safeEqual,
  incidentInAllowedScheme,
} from "../responderPublic";

const row = (over = {}, inc = {}) => ({
  id: "r1",
  incident_id: "i1",
  lat: 51.1,
  lng: -1.3,
  recorded_at: "2026-11-11T10:00:00Z",
  operator_name: "Secret Name",
  user_id: "u1",
  incident_reports: {
    reference_id: "INC-001",
    scheme_ids: ["M3"],
    scheme_id: "M3",
    status: "live",
    vehicle_allocated: "RIPV",
    ...inc,
  },
  ...over,
});

describe("toExternalPins", () => {
  it("returns live M3 pins without operator identity", () => {
    const [pin] = toExternalPins([row()]);
    expect(pin).toEqual({
      incidentId: "i1",
      referenceId: "INC-001",
      scheme: "M3",
      vehicleAllocated: "RIPV",
      lat: 51.1,
      lng: -1.3,
      recordedAt: "2026-11-11T10:00:00Z",
    });
    expect(JSON.stringify(pin)).not.toContain("Secret");
  });

  it("excludes other schemes and non-live incidents", () => {
    const rows = [
      row({}, { scheme_ids: ["A417"], scheme_id: "A417" }),
      row({}, { status: "completed" }),
    ];
    expect(toExternalPins(rows)).toEqual([]);
  });

  it("falls back to legacy scheme_id", () => {
    expect(toExternalPins([row({}, { scheme_ids: [], scheme_id: "M3" })])).toHaveLength(1);
  });

  it("handles empty/null input", () => {
    expect(toExternalPins(null)).toEqual([]);
    expect(incidentInAllowedScheme(null)).toBe(false);
  });
});

describe("safeEqual", () => {
  it("matches only identical strings", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual(undefined, "abc")).toBe(false);
  });
});

describe("toExternalResponders", () => {
  const NOW = Date.parse("2026-12-01T10:00:00Z");
  const at = (secondsAgo) => new Date(NOW - secondsAgo * 1000).toISOString();
  const person = (over = {}) => ({ role: "staff", is_archived: false, scheme_id: null, user_schemes: [], ...over });
  const duty = (over = {}) => ({
    id: "d1", user_id: "u1", operator_name: "Secret Name", lat: 52, lng: -1, recorded_at: at(5), users: person(), ...over,
  });
  const job = (over = {}) => ({
    id: "i1", reference_id: "INC-001", vehicle_allocated: "RIPV", submitted_by_user_id: "u1",
    created_at: at(3600), scheme_id: "M3", scheme_ids: ["M3"], ...over,
  });
  const run = (input) => toExternalResponders(input, NOW);

  it("sends an on-duty operator for the whole M3 job, without identity", () => {
    const list = run({ onDuty: [duty()], liveJobs: [job()] });
    expect(list).toEqual([
      {
        incidentId: "i1", referenceId: "INC-001", scheme: "M3", vehicleAllocated: "RIPV",
        lat: 52, lng: -1, recordedAt: at(5), status: "on_job",
      },
    ]);
    expect(JSON.stringify(list)).not.toMatch(/Secret|u1/);
  });

  it("sends on-duty operators with no job as available, each with a unique id", () => {
    const list = run({ onDuty: [duty(), duty({ id: "d2", user_id: "u2" })], liveJobs: [] });
    expect(list.map((r) => r.incidentId)).toEqual(["available-d1", "available-d2"]);
    expect(list[0]).toMatchObject({ status: "available", referenceId: "Available", scheme: null, vehicleAllocated: "" });
    expect(JSON.stringify(list)).not.toContain("Secret");
  });

  it("hides operators whose current job is on another scheme", () => {
    expect(run({ onDuty: [duty()], liveJobs: [job({ scheme_id: "A428", scheme_ids: ["A428"] })] })).toEqual([]);
  });

  it("uses the newest live job", () => {
    const newer = job({ id: "i2", reference_id: "INC-002", created_at: at(60) });
    expect(run({ onDuty: [duty()], liveJobs: [job(), newer] })[0].incidentId).toBe("i2");
  });

  it("excludes demo, archived and non-staff accounts", () => {
    const users = [
      person({ user_schemes: [{ scheme_id: "DMO1" }] }),
      person({ scheme_id: "DMO1" }),
      person({ is_archived: true }),
      person({ role: "admin" }),
      null,
    ];
    expect(run({ onDuty: users.map((u, i) => duty({ id: `d${i}`, user_id: `u${i}`, users: u })) })).toEqual([]);
  });

  it("drops on-duty positions older than ten minutes", () => {
    expect(run({ onDuty: [duty({ recorded_at: at(11 * 60) })] })).toEqual([]);
  });

  it("keeps sending an en-route operator who is off duty", () => {
    const list = run({ enRoute: [row()] });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ incidentId: "i1", status: "on_job" });
  });

  it("sends one truck per operator, using the newest position", () => {
    const enRoute = [row({ lat: 50, recorded_at: at(300) })];
    const list = run({ enRoute, onDuty: [duty()], liveJobs: [job()] });
    expect(list).toHaveLength(1);
    expect(list[0].lat).toBe(52);
  });

  it("handles missing input", () => {
    expect(run({})).toEqual([]);
  });
});

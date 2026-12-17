import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { PostgresTariffRepository, type TariffDraftInput } from "./postgres-tariff-repository.js";

const now = new Date("2026-12-17T12:00:00.000Z");
const draft: TariffDraftInput = {
  regionCode: "TR-34",
  vehicleClass: "commercial_taxi",
  versionLabel: "Istanbul 2027 v1",
  sourceReference: "https://resmigazete.gov.tr/example",
  effectiveFrom: new Date("2027-01-01T00:00:00.000Z"),
  openingFareMinor: 4500,
  perKilometerMinor: 3000,
  perMinuteMinor: 500,
  minimumFareMinor: 15000,
};

function fakePool(options: { reviewer?: boolean; tariffStatus?: string; previous?: boolean } = {}) {
  const calls: string[] = [];
  const client = {
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("FROM user_roles")) return { rows: options.reviewer === false ? [] : [{}], rowCount: options.reviewer === false ? 0 : 1 };
      if (sql.includes("FROM tariff_versions WHERE id")) return {
        rows: options.tariffStatus === "missing" ? [] : [{
          region_code: "TR-34",
          vehicle_class: "commercial_taxi",
          effective_from: draft.effectiveFrom,
          status: options.tariffStatus ?? "approved",
        }],
        rowCount: options.tariffStatus === "missing" ? 0 : 1,
      };
      if (sql.includes("FROM tariff_versions WHERE region_code")) return {
        rows: options.previous ? [{ id: "tariff-old", effective_from: new Date("2026-01-01T00:00:00.000Z") }] : [],
        rowCount: options.previous ? 1 : 0,
      };
      if (sql.startsWith("UPDATE tariff_versions")) return { rows: [], rowCount: 1 };
      if (sql.includes("INSERT INTO tariff_versions")) return { rows: [{ id: "tariff-new" }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  const pool = {
    connect: async () => client,
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("FROM tariff_versions WHERE region_code")) {
        return { rows: [{
          id: "tariff-current",
          region_code: "TR-34",
          vehicle_class: "commercial_taxi",
          effective_from: draft.effectiveFrom,
          effective_until: null,
          opening_fare_minor: "4500",
          per_kilometer_minor: "3000",
          per_minute_minor: "500",
          minimum_fare_minor: "15000",
          source_reference: draft.sourceReference,
        }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Pool;
  return { pool, calls };
}

test("current tariff lookup returns published/retired tariff active at timestamp", async () => {
  const { pool } = fakePool();
  const tariff = await new PostgresTariffRepository(pool).getCurrentTariff("TR-34", "commercial_taxi", now);
  assert.equal(tariff?.tariffId, "tariff-current");
  assert.equal(tariff?.openingFareMinor, 4500);
});

test("draft creation requires official HTTPS source and integer kuruş values", async () => {
  const { pool, calls } = fakePool();
  const id = await new PostgresTariffRepository(pool).createDraft(draft, "operations-1");
  assert.equal(id, "tariff-new");
  assert.ok(calls.includes("COMMIT"));
  await assert.rejects(
    new PostgresTariffRepository(pool).createDraft({ ...draft, sourceReference: "http://example.com" }, "operations-1"),
    /metadata is invalid/,
  );
  await assert.rejects(
    new PostgresTariffRepository(pool).createDraft({ ...draft, openingFareMinor: 12.5 }, "operations-1"),
    /integer kuruş/,
  );
});

test("only operations can approve a draft tariff", async () => {
  const { pool, calls } = fakePool();
  await new PostgresTariffRepository(pool).approveDraft("tariff-1", "operations-1", now);
  assert.ok(calls.some((sql) => sql.includes("status = 'approved'")));
  const unauthorized = fakePool({ reviewer: false });
  await assert.rejects(new PostgresTariffRepository(unauthorized.pool).approveDraft("tariff-1", "support-1", now), /Forbidden/);
});

test("publishing approved tariff retires prior version at new effective date", async () => {
  const { pool, calls } = fakePool({ previous: true });
  await new PostgresTariffRepository(pool).publishApproved("tariff-new", "operations-1", now);
  assert.ok(calls.some((sql) => sql.includes("status = 'retired', effective_until")));
  assert.ok(calls.some((sql) => sql.includes("status = 'published'")));
  assert.ok(calls.includes("COMMIT"));
});

test("unapproved tariff cannot be published", async () => {
  const { pool } = fakePool({ tariffStatus: "draft" });
  await assert.rejects(new PostgresTariffRepository(pool).publishApproved("tariff-new", "operations-1", now), /approved tariff/);
});

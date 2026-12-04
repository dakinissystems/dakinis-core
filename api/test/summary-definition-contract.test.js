/**
 * DEV-006C / CICLO — contract tests for summary definitions.
 * Locks OrderSummary open-order rule and StockSummary low-stock rule
 * so Panel / Hub cannot silently diverge.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dakinisDashboardKpiValues,
  dakinisFinanceSummaryFromSignals
} from "../src/api/tenant-dashboard-routes.js";
import { dakinisCountOpenRestaurantOrders } from "../src/modules/hospitality/OrderService.js";
import {
  dakinisIsClosedSaleOrder,
  dakinisSumClosedOrderSales
} from "../src/api/tenant-signals.js";

/** Same predicate as tenant-signals.js openOrders (must stay in sync). */
function dakinisSignalsOpenOrderPredicate(payload) {
  if (!payload) return false;
  const st = String(payload.status || payload.estado || "").toLowerCase();
  if (!st) return false;
  return st !== "entregada" && st !== "cancelada" && st !== "cerrada" && !/cancel/i.test(st);
}

describe("OrderSummary definition v1 (open orders)", () => {
  it("counts nueva/cocina/lista as open", () => {
    const orders = [
      { status: "nueva" },
      { status: "cocina" },
      { status: "lista" },
      { status: "entregada" },
      { status: "cancelada" },
      { status: "cerrada" }
    ];
    assert.equal(dakinisCountOpenRestaurantOrders(orders), 3);
  });

  it("treats legacy estado the same as status", () => {
    assert.equal(dakinisCountOpenRestaurantOrders([{ estado: "cocina" }]), 1);
    assert.equal(dakinisCountOpenRestaurantOrders([{ estado: "entregada" }]), 0);
  });

  it("matches tenant-signals openOrders predicate case-by-case", () => {
    const samples = [
      { status: "nueva" },
      { status: "COCINA" },
      { status: "entregada" },
      { estado: "cancelada" },
      { status: "cancelled" },
      { status: "" },
      null
    ];
    for (const p of samples) {
      const viaService = dakinisCountOpenRestaurantOrders(p ? [p] : []);
      const viaSignals = p && dakinisSignalsOpenOrderPredicate(p) ? 1 : 0;
      assert.equal(viaService, viaSignals, JSON.stringify(p));
    }
  });

  it("keeps kitchen-sent orders open until entregada/cerrada (I-13 class)", () => {
    assert.equal(dakinisCountOpenRestaurantOrders([{ status: "cocina", table: "Salón 1" }]), 1);
  });
});

describe("StockSummary definition v1 (low stock products)", () => {
  /** Mirrors dakinisSyncLowStockToHub / tenant-signals lowStock SQL. */
  function countLowStock(items = []) {
    return items.filter((i) => Number(i.quantity) <= Number(i.min_quantity)).length;
  }

  /** I-7: same split as dakinisSyncLowStockToHub emit. */
  function splitLowStock(items = []) {
    let criticalCount = 0;
    let warningCount = 0;
    for (const i of items) {
      if (!(Number(i.quantity) <= Number(i.min_quantity))) continue;
      const qty = Number(i.quantity);
      if (Number.isFinite(qty) && qty <= 0) criticalCount += 1;
      else warningCount += 1;
    }
    return { count: criticalCount + warningCount, criticalCount, warningCount };
  }

  it("counts products with quantity <= min_quantity (not units)", () => {
    const items = [
      { quantity: 0, min_quantity: 5 },
      { quantity: 5, min_quantity: 5 },
      { quantity: 6, min_quantity: 5 },
      { quantity: 100, min_quantity: 1 }
    ];
    assert.equal(countLowStock(items), 2);
  });

  it("I-7: critical = qty≤0 · warning = 0<qty≤min · count = sum", () => {
    const items = [
      { quantity: 0, min_quantity: 5 },
      { quantity: -1, min_quantity: 2 },
      { quantity: 3, min_quantity: 5 },
      { quantity: 5, min_quantity: 5 },
      { quantity: 6, min_quantity: 5 }
    ];
    const split = splitLowStock(items);
    assert.equal(split.criticalCount, 2);
    assert.equal(split.warningCount, 2);
    assert.equal(split.count, 4);
    assert.equal(split.count, countLowStock(items));
  });

  it("Panel stock_alertas KPI equals lowStock (same definition as Hub StockSummary)", () => {
    for (const type of ["restaurante", "heladeria", "burger"]) {
      const kpis = dakinisDashboardKpiValues(type, {
        openOrders: 2,
        lowStock: 3,
        lowStockCritical: 1,
        lowStockWarning: 2,
        stockAlerts: 9, // composite supply+low — must NOT drive the KPI
        crmContacts: 0,
        activities7d: 0
      });
      assert.equal(kpis.stock_alertas, "3", type);
      assert.equal(kpis.stock_alertas_critical, "1", type);
      assert.equal(kpis.stock_alertas_warning, "2", type);
      assert.equal(kpis.comandas_abiertas, "2", type);
    }
  });

  it("I-6 Panel hospitality KPIs use floor + closed sales signals", () => {
    const kpis = dakinisDashboardKpiValues("heladeria", {
      openOrders: 0,
      lowStock: 9,
      lowStockCritical: 9,
      lowStockWarning: 0,
      tablesOccupied: 0,
      salesToday: 2.5
    });
    assert.equal(kpis.mesas_ocupadas, "0");
    assert.equal(kpis.ventas_hoy, "2.50 €");
    assert.equal(kpis.comandas_abiertas, "0");
  });
});

describe("I-6 closed sales + finance summary", () => {
  it("counts entregada/cerrada and ignores cancelada", () => {
    assert.equal(dakinisIsClosedSaleOrder({ status: "entregada", total: 2.5 }), true);
    assert.equal(dakinisIsClosedSaleOrder({ status: "cerrada", total: 1 }), true);
    assert.equal(dakinisIsClosedSaleOrder({ status: "cocina", total: 1 }), false);
    assert.equal(dakinisIsClosedSaleOrder({ status: "cancelada", total: 9 }), false);
  });

  it("sums closed sales inside the window", () => {
    const now = Date.parse("2026-12-04T12:00:00.000Z");
    const sum = dakinisSumClosedOrderSales(
      [
        { status: "entregada", total: 2.5, createdAt: "2026-12-04T11:08:46.788Z" },
        { status: "entregada", total: 9.48, createdAt: "2026-12-01T01:14:36.000Z" },
        { status: "cancelada", total: 99, createdAt: "2026-12-04T10:00:00.000Z" },
        { status: "cocina", total: 4, createdAt: "2026-12-04T11:00:00.000Z" }
      ],
      1,
      now
    );
    assert.equal(sum, 2.5);
  });

  it("finance summary becomes available from sales30d", () => {
    assert.equal(dakinisFinanceSummaryFromSignals({}).available, false);
    const summary = dakinisFinanceSummaryFromSignals({ sales30d: 30.43 });
    assert.equal(summary.available, true);
    assert.equal(summary.income, 30.43);
    assert.equal("marginPct" in summary, false);
  });
});

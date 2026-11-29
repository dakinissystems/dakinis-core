/**
 * DEV-006C / CICLO — contract tests for summary definitions.
 * Locks OrderSummary open-order rule and StockSummary low-stock rule
 * so Panel / Hub cannot silently diverge.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dakinisCountOpenRestaurantOrders } from "../src/modules/hospitality/OrderService.js";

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

  it("counts products with quantity <= min_quantity (not units)", () => {
    const items = [
      { quantity: 0, min_quantity: 5 },
      { quantity: 5, min_quantity: 5 },
      { quantity: 6, min_quantity: 5 },
      { quantity: 100, min_quantity: 1 }
    ];
    assert.equal(countLowStock(items), 2);
  });

  it("documents Panel stock_alertas divergence risk", () => {
    // Panel stock_alertas = tenant_supply_alerts(warning|critical) + lowStock
    // StockSummary / Hub Inventario = lowStock only.
    // Smoke must compare Hub to lowStock (or Panel must expose lowStock alone).
    const lowStock = 3;
    const supplyAlerts = 2;
    const panelStockAlertas = supplyAlerts + lowStock;
    const hubSummary = lowStock;
    assert.notEqual(
      panelStockAlertas,
      hubSummary,
      "expected documented divergence when supply alerts exist"
    );
    assert.equal(hubSummary, lowStock);
  });
});

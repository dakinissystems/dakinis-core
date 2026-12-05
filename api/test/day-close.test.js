import test from "node:test";
import assert from "node:assert/strict";
import { dakinisDayCloseFigures } from "@dakinis/shared/catalog/restaurant-kitchen.js";

const now = new Date(2026, 11, 5, 21, 0, 0);
const today = new Date(2026, 11, 5, 13, 0, 0).toISOString();
const yesterday = new Date(2026, 11, 4, 23, 30, 0).toISOString();

test("day close keeps today's delivered orders and sums a complete margin", () => {
  const figures = dakinisDayCloseFigures(
    [
      { id: "old", status: "entregada", createdAt: yesterday, total: 20, paymentMethod: "efectivo", channel: "salon" },
      {
        id: "a",
        status: "entregada",
        createdAt: today,
        total: 10,
        paymentMethod: "efectivo",
        channel: "salon",
        costSnapshot: { foodCostEur: 3, marginEur: 7 }
      },
      {
        id: "b",
        status: "entregada",
        createdAt: today,
        total: 4,
        paymentMethod: "tarjeta",
        channel: "takeaway",
        costSnapshot: { foodCostEur: 1, marginEur: 3 }
      },
      { id: "open", status: "cocina", createdAt: today, total: 8 }
    ],
    now
  );
  assert.equal(figures.day, "2026-12-05");
  assert.deepEqual(figures.closed.map((order) => order.id), ["a", "b"]);
  assert.equal(figures.grandTotal, 14);
  assert.equal(figures.foodCostEur, 4);
  assert.equal(figures.marginEur, 10);
  assert.equal(figures.byPayment.find((row) => row.id === "efectivo").total, 10);
  assert.equal(figures.byChannel.find((row) => row.id === "takeaway").count, 1);
});

test("day close leaves the margin empty when one delivered order has no snapshot", () => {
  const figures = dakinisDayCloseFigures(
    [
      {
        id: "a",
        status: "entregada",
        createdAt: today,
        total: 10,
        costSnapshot: { foodCostEur: 3, marginEur: 7 }
      },
      { id: "b", status: "entregada", createdAt: today, total: 4, costSnapshot: { foodCostEur: 1, marginEur: null } }
    ],
    now
  );
  assert.equal(figures.foodCostEur, 4);
  assert.equal(figures.marginEur, null);
});

test("day close follows the delivery time when the order was opened another day", () => {
  const tomorrow = new Date(2026, 11, 6, 0, 30, 0).toISOString();
  const figures = dakinisDayCloseFigures(
    [
      { id: "carry", status: "entregada", createdAt: yesterday, deliveredAt: today, total: 6 },
      { id: "later", status: "entregada", createdAt: today, deliveredAt: tomorrow, total: 50 },
      { id: "legacy", status: "entregada", createdAt: today, total: 2 }
    ],
    now
  );
  assert.deepEqual(figures.closed.map((order) => order.id), ["carry", "legacy"]);
  assert.equal(figures.grandTotal, 8);
});

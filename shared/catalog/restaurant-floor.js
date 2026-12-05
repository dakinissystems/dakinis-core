/** Mesas por defecto (salón + terraza) con posición % en el plano. */
export const DAKINIS_RESTAURANT_DEFAULT_FLOOR_TABLES = [
  ...[1, 2, 3, 4, 5].map((n, i) => ({
    id: `salon-${n}`,
    zone: "salon",
    label: `Salón ${n}`,
    x: 8 + i * 17,
    y: 22,
    seats: 4
  })),
  ...[1, 2, 3, 4, 5].map((n, i) => ({
    id: `terraza-${n}`,
    zone: "terraza",
    label: `Terraza ${n}`,
    x: 8 + i * 17,
    y: 62,
    seats: 4
  }))
];

const DAKINIS_TABLE_MOVE_CLOSED = new Set(["entregada", "cancelada", "cerrada"]);

/**
 * Mover una comanda abierta a otra mesa.
 * Si el nombre del cliente era el de la mesa, viaja con ella. No toca estado, líneas ni cobro.
 * @param {{ table?: string, customerName?: string, status?: string }} order
 * @param {string} nextTable
 */
export function dakinisOrderTableMove(order, nextTable) {
  const table = String(nextTable || "").trim();
  if (!table) return { error: "empty" };
  const current = String(order?.table || "").trim();
  if (table === current) return { skipped: true };
  const status = String(order?.status || "").toLowerCase();
  if (DAKINIS_TABLE_MOVE_CLOSED.has(status)) return { error: "closed" };
  const customerName = String(order?.customerName || "").trim();
  const patch = { table };
  if (!customerName || customerName === current) patch.customerName = table;
  return { patch };
}

export const DAKINIS_RESTAURANT_FLOOR_ZONES = Object.freeze({
  salon: { id: "salon", labelEs: "Salón", labelEn: "Dining room" },
  terraza: { id: "terraza", labelEs: "Terraza", labelEn: "Terrace" },
  barra: { id: "barra", labelEs: "Barra", labelEn: "Bar" }
});

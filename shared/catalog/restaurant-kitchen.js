/** Insumos y recetas demo (caso Manu: pizzas + empanadas). */

export const DAKINIS_RESTAURANT_DEFAULT_ITEMS = [
  { slug: "harina", name: "Harina", unit: "g", minQuantity: 500 },
  { slug: "agua", name: "Agua", unit: "ml", minQuantity: 200 },
  { slug: "sal", name: "Sal", unit: "g", minQuantity: 50 },
  { slug: "levadura", name: "Levadura", unit: "g", minQuantity: 20 },
  { slug: "cebolla", name: "Cebolla", unit: "g", minQuantity: 300 },
  { slug: "morron", name: "Morrón", unit: "g", minQuantity: 200 },
  { slug: "carne", name: "Carne picada", unit: "g", minQuantity: 500 },
  { slug: "tapas", name: "Tapas empanada", unit: "u", minQuantity: 12 },
  { slug: "huevo", name: "Huevo", unit: "u", minQuantity: 6 },
  { slug: "aceitunas", name: "Aceitunas (frasco)", unit: "frasco", minQuantity: 1 }
];

/** Cada batch de empanadas rinde 3 docenas (36 u) con los insumos indicados por Manu. */
export const DAKINIS_RESTAURANT_DEFAULT_RECIPES = [
  {
    slug: "pizza-prepizza",
    name: "Pizza (prepizza)",
    outputLabel: "Prepizzas",
    outputQuantity: 1,
    outputUnit: "u",
    lines: [
      { itemSlug: "harina", quantity: 1000, unit: "g" },
      { itemSlug: "agua", quantity: 600, unit: "ml" },
      { itemSlug: "sal", quantity: 25, unit: "g" },
      { itemSlug: "levadura", quantity: 10, unit: "g" }
    ]
  },
  {
    slug: "empanadas-docena",
    name: "Empanadas (3 docenas)",
    outputLabel: "Empanadas",
    outputQuantity: 36,
    outputUnit: "u",
    lines: [
      { itemSlug: "cebolla", quantity: 1000, unit: "g" },
      { itemSlug: "morron", quantity: 500, unit: "g" },
      { itemSlug: "carne", quantity: 1000, unit: "g" },
      { itemSlug: "tapas", quantity: 36, unit: "u" },
      { itemSlug: "huevo", quantity: 4, unit: "u" },
      { itemSlug: "aceitunas", quantity: 0.25, unit: "frasco" }
    ]
  }
];

/** Pedido de compra de ejemplo → stock inicial aproximado. */
export const DAKINIS_RESTAURANT_DEMO_PURCHASE = [
  { itemSlug: "harina", quantity: 5000 },
  { itemSlug: "cebolla", quantity: 4000 },
  { itemSlug: "morron", quantity: 3000 },
  { itemSlug: "tapas", quantity: 120 },
  { itemSlug: "aceitunas", quantity: 5 },
  { itemSlug: "huevo", quantity: 48 },
  { itemSlug: "sal", quantity: 1000 },
  { itemSlug: "levadura", quantity: 500 },
  { itemSlug: "carne", quantity: 4000 },
  { itemSlug: "agua", quantity: 3000 }
];

/** Producción objetivo aproximada del ejemplo Manu. */
export const DAKINIS_RESTAURANT_DEMO_PRODUCTION = [
  { recipeSlug: "pizza-prepizza", batches: 4 },
  { recipeSlug: "empanadas-docena", batches: 1 }
];

/** Dumpling House — mismos slugs que inventario en seed (kg / L). */
export const DAKINIS_DUMPLING_STOCK_ITEMS = [
  { slug: "harina-trigo", name: "Harina de trigo", unit: "kg", minQuantity: 5 },
  { slug: "arroz", name: "Arroz", unit: "kg", minQuantity: 5 },
  { slug: "cerdo", name: "Cerdo", unit: "kg", minQuantity: 3 },
  { slug: "pollo", name: "Pollo", unit: "kg", minQuantity: 3 },
  { slug: "ternera", name: "Ternera", unit: "kg", minQuantity: 2 },
  { slug: "pato", name: "Pato", unit: "kg", minQuantity: 2 },
  { slug: "langostino", name: "Langostino", unit: "kg", minQuantity: 2 },
  { slug: "verduras", name: "Verduras mix", unit: "kg", minQuantity: 3 },
  { slug: "soja-salsa", name: "Salsa de soja", unit: "L", minQuantity: 1 },
  { slug: "sesamo", name: "Sésamo", unit: "kg", minQuantity: 0.5 }
];

export const DAKINIS_DUMPLING_DEFAULT_RECIPES = [
  {
    slug: "gyozas-pollo",
    name: "Gyozas de pollo (8 uds)",
    outputLabel: "Gyozas",
    outputQuantity: 8,
    outputUnit: "u",
    lines: [
      { itemSlug: "harina-trigo", quantity: 0.25, unit: "kg" },
      { itemSlug: "pollo", quantity: 0.5, unit: "kg" },
      { itemSlug: "verduras", quantity: 0.2, unit: "kg" },
      { itemSlug: "soja-salsa", quantity: 0.1, unit: "L" },
      { itemSlug: "sesamo", quantity: 0.02, unit: "kg" }
    ]
  },
  {
    slug: "gyozas-cerdo",
    name: "Gyozas de cerdo (8 uds)",
    outputLabel: "Gyozas",
    outputQuantity: 8,
    outputUnit: "u",
    lines: [
      { itemSlug: "harina-trigo", quantity: 0.25, unit: "kg" },
      { itemSlug: "cerdo", quantity: 0.5, unit: "kg" },
      { itemSlug: "verduras", quantity: 0.2, unit: "kg" },
      { itemSlug: "soja-salsa", quantity: 0.1, unit: "L" },
      { itemSlug: "sesamo", quantity: 0.02, unit: "kg" }
    ]
  },
  {
    slug: "gyozas-vegetal",
    name: "Gyozas vegetales (8 uds)",
    outputLabel: "Gyozas",
    outputQuantity: 8,
    outputUnit: "u",
    lines: [
      { itemSlug: "harina-trigo", quantity: 0.25, unit: "kg" },
      { itemSlug: "verduras", quantity: 0.35, unit: "kg" },
      { itemSlug: "soja-salsa", quantity: 0.1, unit: "L" },
      { itemSlug: "sesamo", quantity: 0.02, unit: "kg" }
    ]
  },
  {
    slug: "noodles-vegetal",
    name: "Noodles vegetal (ración)",
    outputLabel: "Raciones",
    outputQuantity: 1,
    outputUnit: "u",
    lines: [
      { itemSlug: "harina-trigo", quantity: 0.15, unit: "kg" },
      { itemSlug: "verduras", quantity: 0.3, unit: "kg" },
      { itemSlug: "soja-salsa", quantity: 0.15, unit: "L" },
      { itemSlug: "sesamo", quantity: 0.01, unit: "kg" }
    ]
  },
  {
    slug: "rollitos-vegetal",
    name: "Rollitos vegetales (2 uds)",
    outputLabel: "Rollitos",
    outputQuantity: 2,
    outputUnit: "u",
    lines: [
      { itemSlug: "harina-trigo", quantity: 0.1, unit: "kg" },
      { itemSlug: "verduras", quantity: 0.15, unit: "kg" },
      { itemSlug: "soja-salsa", quantity: 0.05, unit: "L" },
      { itemSlug: "sesamo", quantity: 0.01, unit: "kg" }
    ]
  }
];

/** Pedido de reposición típico Dumpling House. */
export const DAKINIS_DUMPLING_DEMO_PURCHASE = [
  { itemSlug: "harina-trigo", quantity: 10 },
  { itemSlug: "arroz", quantity: 10 },
  { itemSlug: "pollo", quantity: 8 },
  { itemSlug: "cerdo", quantity: 8 },
  { itemSlug: "ternera", quantity: 5 },
  { itemSlug: "verduras", quantity: 6 },
  { itemSlug: "soja-salsa", quantity: 3 },
  { itemSlug: "sesamo", quantity: 1 },
  { itemSlug: "langostino", quantity: 4 },
  { itemSlug: "pato", quantity: 4 }
];

/** Plan demo: ~32 gyozas pollo + ~15 gyozas cerdo + noodles. */
export const DAKINIS_DUMPLING_DEMO_PRODUCTION = [
  { recipeSlug: "gyozas-pollo", batches: 4 },
  { recipeSlug: "gyozas-cerdo", batches: 2 },
  { recipeSlug: "noodles-vegetal", batches: 3 }
];

export const DAKINIS_DUMPLING_HOUSE_SLUG = "dumpling-house";

/** Fermina Food — bites (bolsa → unidades) + choripán. */
export const DAKINIS_FERMINA_STOCK_ITEMS = [
  { slug: "bites-cheddar", name: "Bites cheddar y jalapeños (bolsa)", unit: "u", minQuantity: 90 },
  { slug: "bites-pollo", name: "Chicken bites (bolsa)", unit: "u", minQuantity: 120 },
  { slug: "pan-choripan", name: "Pan de choripán", unit: "u", minQuantity: 10 },
  { slug: "chorizo", name: "Chorizo", unit: "u", minQuantity: 12 },
  { slug: "chimichurri", name: "Chimichurri", unit: "L", minQuantity: 0.5 },
  { slug: "pan-burger", name: "Pan (otros)", unit: "u", minQuantity: 5 }
];

export const DAKINIS_FERMINA_DEFAULT_RECIPES = [
  {
    slug: "porcion-cheddar-bites",
    name: "Porción bites cheddar y jalapeños (9 uds/bolsa ~50)",
    outputLabel: "Porciones",
    outputQuantity: 1,
    outputUnit: "u",
    lines: [{ itemSlug: "bites-cheddar", quantity: 9, unit: "u" }]
  },
  {
    slug: "porcion-chicken-bites",
    name: "Porción chicken bites (11 uds/bolsa ~120)",
    outputLabel: "Porciones",
    outputQuantity: 1,
    outputUnit: "u",
    lines: [{ itemSlug: "bites-pollo", quantity: 11, unit: "u" }]
  },
  {
    slug: "choripan-unidad",
    name: "Choripán",
    outputLabel: "Choripanes",
    outputQuantity: 1,
    outputUnit: "u",
    lines: [
      { itemSlug: "pan-choripan", quantity: 1, unit: "u" },
      { itemSlug: "chorizo", quantity: 1, unit: "u" },
      { itemSlug: "chimichurri", quantity: 0.02, unit: "L" }
    ]
  }
];

export const DAKINIS_FERMINA_DEMO_PURCHASE = [
  { itemSlug: "bites-cheddar", quantity: 100 },
  { itemSlug: "bites-pollo", quantity: 120 },
  { itemSlug: "pan-choripan", quantity: 20 },
  { itemSlug: "chorizo", quantity: 24 },
  { itemSlug: "chimichurri", quantity: 1 }
];

export const DAKINIS_FERMINA_DEMO_PRODUCTION = [
  { recipeSlug: "porcion-cheddar-bites", batches: 8 },
  { recipeSlug: "porcion-chicken-bites", batches: 6 },
  { recipeSlug: "choripan-unidad", batches: 10 }
];

export const DAKINIS_FERMINA_HOUSE_SLUG = "fermina-food";

/** Demo / seeded houses that may receive catalog stock+recipes on first kitchen open. */
export const DAKINIS_KITCHEN_DEMO_STOCK_SLUGS = Object.freeze([
  "restaurante-demo",
  DAKINIS_DUMPLING_HOUSE_SLUG,
  DAKINIS_FERMINA_HOUSE_SLUG
]);

/**
 * Real tenants skip qty=0 stock seed (I-7 day-0 spam).
 * Recipes-only seed still runs for real tenants so cocina/sale-deduct can map BOM.
 * @param {string|null|undefined} slug
 */
export function dakinisShouldAutoSeedKitchenStock(slug) {
  const s = String(slug || "").trim().toLowerCase();
  return DAKINIS_KITCHEN_DEMO_STOCK_SLUGS.includes(s);
}

/**
 * True when stock looks exactly like the old qty=0 Manu catalog seed (untouched).
 * Used to clean tenants created before auto-seed was gated to demos.
 * @param {Array<{ slug?: string, quantity?: number|string }>} items
 */
export function dakinisLooksLikeOrphanedZeroDefaultKitchenSeed(items = []) {
  const defaults = DAKINIS_RESTAURANT_DEFAULT_ITEMS;
  if (!Array.isArray(items) || items.length !== defaults.length) return false;
  const expected = new Set(defaults.map((d) => d.slug));
  for (const item of items) {
    const slug = String(item?.slug || "").trim();
    if (!expected.has(slug)) return false;
    if (Number(item?.quantity) !== 0) return false;
  }
  return true;
}

/**
 * True when recipes look exactly like the old Manu default set (untouched).
 * @param {Array<{ slug?: string }>} recipes
 */
export function dakinisLooksLikeOrphanedDefaultKitchenRecipes(recipes = []) {
  const defaults = DAKINIS_RESTAURANT_DEFAULT_RECIPES;
  if (!Array.isArray(recipes) || recipes.length !== defaults.length) return false;
  const expected = new Set(defaults.map((d) => d.slug));
  return recipes.every((r) => expected.has(String(r?.slug || "").trim()));
}

/** Canales de venta (salón, apps, etc.). */
export const DAKINIS_RESTAURANT_CHANNEL_IDS = ["salon", "takeaway", "delivery", "glovo", "uber"];

/** Formas de cobro al cerrar el pedido. */
export const DAKINIS_RESTAURANT_PAYMENT_IDS = ["efectivo", "tarjeta"];

export function dakinisNormalizeRestaurantChannel(value) {
  const id = String(value || "salon").trim().toLowerCase();
  return DAKINIS_RESTAURANT_CHANNEL_IDS.includes(id) ? id : "salon";
}

export function dakinisNormalizeRestaurantPayment(value) {
  const id = String(value || "tarjeta").trim().toLowerCase();
  return DAKINIS_RESTAURANT_PAYMENT_IDS.includes(id) ? id : "tarjeta";
}

/** Día `YYYY-MM-DD` que manda el local. Una cadena que no lo es no se guarda. */
export function dakinisCashDateKey(raw) {
  const key = String(raw || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : "";
}

export function dakinisLocalDayKey(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Medianoche local de ese instante, y la siguiente. Un día de cierre, no un mes. */
export function dakinisLocalDayBounds(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) return null;
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { from: start.toISOString(), to: end.toISOString() };
}

const DAKINIS_DAY_WINDOW_MS = 48 * 60 * 60 * 1000;

/** La ventana del cierre es un día local, con margen de cambio de hora. Más de 48 h no vale. */
export function dakinisDayWindow(fromRaw, toRaw) {
  const from = Date.parse(String(fromRaw || ""));
  const to = Date.parse(String(toRaw || ""));
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return { error: "window" };
  if (to - from > DAKINIS_DAY_WINDOW_MS) return { error: "window" };
  return { from, to };
}

export const DAKINIS_DAY_ORDERS_LIMIT = 2000;

/**
 * Reloj del cierre: cuándo se entregó. Una comanda antigua, sin esa marca, sigue por la fecha de alta.
 */
export function dakinisOrderCloseAt(order) {
  const delivered = new Date(order?.deliveredAt || "");
  if (!Number.isNaN(delivered.getTime())) return delivered;
  return new Date(order?.createdAt || order?.created_at || "");
}

/**
 * Comandas cuya entrega cae en la ventana. Si el lote leído no llega a antes del día, el cierre está incompleto.
 */
export function dakinisOrdersInWindow(orders, fromMs, toMs, fetchedCount = 0, limit = DAKINIS_DAY_ORDERS_LIMIT) {
  const kept = [];
  let oldest = Infinity;
  for (const order of Array.isArray(orders) ? orders : []) {
    const created = new Date(order?.createdAt || order?.created_at || "").getTime();
    if (Number.isFinite(created) && created < oldest) oldest = created;
    const at = dakinisOrderCloseAt(order).getTime();
    if (!Number.isFinite(at) || at < fromMs || at >= toMs) continue;
    kept.push(order);
  }
  const truncated = fetchedCount >= limit && Number.isFinite(oldest) && oldest >= fromMs;
  return { orders: kept, truncated };
}

/**
 * Cierre del día de calendario local: comandas entregadas ese día.
 * El margen solo cuadra si cada una tiene foto con foodCostEur y marginEur.
 */
export function dakinisDayCloseFigures(orders, now = new Date()) {
  const day = dakinisLocalDayKey(now);
  const closed = (Array.isArray(orders) ? orders : []).filter((order) => {
    if (String(order?.status || "").toLowerCase() !== "entregada") return false;
    const at = dakinisOrderCloseAt(order);
    return !Number.isNaN(at.getTime()) && dakinisLocalDayKey(at) === day;
  });
  let grandTotal = 0;
  let foodCostEur = 0;
  let marginEur = 0;
  let marginComplete = closed.length > 0;
  const byPayment = new Map();
  const byChannel = new Map();
  for (const order of closed) {
    const total = Number(order.total) || 0;
    grandTotal += total;
    const pay = dakinisNormalizeRestaurantPayment(order.paymentMethod || order.payment?.method);
    const channel = dakinisNormalizeRestaurantChannel(order.channel);
    const payRow = byPayment.get(pay) || { id: pay, total: 0, count: 0 };
    payRow.total += total;
    payRow.count += 1;
    byPayment.set(pay, payRow);
    const channelRow = byChannel.get(channel) || { id: channel, total: 0, count: 0 };
    channelRow.total += total;
    channelRow.count += 1;
    byChannel.set(channel, channelRow);
    const food = order.costSnapshot?.foodCostEur;
    const margin = order.costSnapshot?.marginEur;
    const foodOk = typeof food === "number" && Number.isFinite(food);
    const marginOk = typeof margin === "number" && Number.isFinite(margin);
    if (!foodOk || !marginOk) {
      marginComplete = false;
      if (foodOk) foodCostEur += food;
    } else {
      foodCostEur += food;
      marginEur += margin;
    }
  }
  const round = (value) => Math.round(value * 100) / 100;
  return {
    day,
    closed,
    grandTotal: round(grandTotal),
    foodCostEur: round(foodCostEur),
    marginEur: marginComplete ? round(marginEur) : null,
    byPayment: [...byPayment.values()].map((row) => ({ ...row, total: round(row.total) })),
    byChannel: [...byChannel.values()].map((row) => ({ ...row, total: round(row.total) }))
  };
}

/**
 * Merma del día de calendario local. Una salida manual no entra.
 * El importe, si está, usa el coste medio que trae cada fila (el de ahora), no una foto.
 */
export function dakinisDayWaste(movements, now = new Date()) {
  const day = dakinisLocalDayKey(now);
  const byId = new Map();
  for (const row of Array.isArray(movements) ? movements : []) {
    if (String(row?.reason || "") !== "merma") continue;
    const delta = Number(row?.delta);
    if (!Number.isFinite(delta) || delta >= 0) continue;
    const at = dakinisParseTimestamp(row?.createdAt);
    if (!Number.isFinite(at) || dakinisLocalDayKey(new Date(at)) !== day) continue;
    const id = String(row?.stockItemId || "").trim();
    if (!id) continue;
    const current = byId.get(id) || {
      stockItemId: id,
      name: String(row?.name || id),
      unit: String(row?.unit || ""),
      qty: 0,
      unitCost: null,
      costKnown: true
    };
    current.qty += Math.abs(delta);
    const cost = row?.unitCost;
    if (typeof cost === "number" && Number.isFinite(cost) && cost >= 0) {
      if (current.unitCost == null) current.unitCost = cost;
    } else {
      current.costKnown = false;
    }
    byId.set(id, current);
  }
  const lines = [...byId.values()].map((line) => ({
    stockItemId: line.stockItemId,
    name: line.name,
    unit: line.unit,
    qty: dakinisRoundQty(line.qty),
    costEur:
      line.costKnown && typeof line.unitCost === "number"
        ? Math.round(line.qty * line.unitCost * 100) / 100
        : null
  }));
  const costComplete = lines.every((line) => line.costEur != null);
  const known = lines.reduce((sum, line) => sum + (line.costEur || 0), 0);
  return {
    day,
    lines,
    costEur: costComplete ? Math.round(known * 100) / 100 : null
  };
}

/**
 * Compras del día de calendario local. Solo reason `compra`.
 * El importe sale del precio guardado en la recepción, no del coste medio de ahora.
 * Una entrada sin ese precio cuenta en cantidad y deja el importe del día en blanco.
 */
export function dakinisDayPurchases(movements, now = new Date()) {
  const day = dakinisLocalDayKey(now);
  const byId = new Map();
  for (const row of Array.isArray(movements) ? movements : []) {
    if (String(row?.reason || "") !== "compra") continue;
    const delta = Number(row?.delta);
    if (!Number.isFinite(delta) || delta <= 0) continue;
    const at = dakinisParseTimestamp(row?.createdAt);
    if (!Number.isFinite(at) || dakinisLocalDayKey(new Date(at)) !== day) continue;
    const id = String(row?.stockItemId || "").trim();
    if (!id) continue;
    const receipt = dakinisParseReceiptReference(row?.referenceId);
    const lineCost = receipt ? Math.round(receipt.unitCost * delta * 100) / 100 : null;
    const current = byId.get(id) || {
      stockItemId: id,
      name: String(row?.name || id),
      unit: String(row?.unit || ""),
      qty: 0,
      costEur: 0,
      costKnown: true
    };
    current.qty += delta;
    if (lineCost == null) current.costKnown = false;
    else current.costEur += lineCost;
    byId.set(id, current);
  }
  const lines = [...byId.values()].map((line) => ({
    stockItemId: line.stockItemId,
    name: line.name,
    unit: line.unit,
    qty: dakinisRoundQty(line.qty),
    costEur: line.costKnown ? Math.round(line.costEur * 100) / 100 : null
  }));
  const costComplete = lines.every((line) => line.costEur != null);
  const known = lines.reduce((sum, line) => sum + (line.costEur || 0), 0);
  return {
    day,
    lines,
    costEur: costComplete ? Math.round(known * 100) / 100 : null
  };
}

/**
 * Producción del día de calendario local. Suma lo previsto y lo que salió.
 * Un lote sin conteo deja esa receta sin diferencia. No es una merma: el plan ya descontó los insumos.
 */
export function dakinisDayProduction(batches, now = new Date()) {
  const day = dakinisLocalDayKey(now);
  const bySlug = new Map();
  for (const batch of Array.isArray(batches) ? batches : []) {
    const at = dakinisParseTimestamp(batch?.createdAt);
    if (!Number.isFinite(at) || dakinisLocalDayKey(new Date(at)) !== day) continue;
    const outputs = Array.isArray(batch?.outputs) ? batch.outputs : [];
    for (const output of outputs) {
      const slug = String(output?.recipeSlug || "").trim();
      if (!slug) continue;
      const planned = Number(output?.totalOutput);
      if (!Number.isFinite(planned) || planned < 0) continue;
      const current = bySlug.get(slug) || {
        recipeSlug: slug,
        name: String(output?.recipeName || slug),
        unit: String(output?.outputLabel || output?.outputUnit || ""),
        planned: 0,
        actual: 0,
        shortfall: 0,
        counted: true
      };
      current.planned += planned;
      const actual = output?.actualOutput;
      if (typeof actual === "number" && Number.isFinite(actual) && actual >= 0) {
        current.actual += actual;
        const short = Number(output?.shortfall);
        current.shortfall += Number.isFinite(short) ? short : Math.max(0, planned - actual);
      } else {
        current.counted = false;
      }
      bySlug.set(slug, current);
    }
  }
  const lines = [...bySlug.values()].map((line) => ({
    recipeSlug: line.recipeSlug,
    name: line.name,
    unit: line.unit,
    planned: dakinisRoundQty(line.planned),
    actual: line.counted ? dakinisRoundQty(line.actual) : null,
    shortfall: line.counted ? dakinisRoundQty(line.shortfall) : null
  }));
  return { day, lines };
}

/** Filas de carta para cartel QR (categoría Entrante → rejilla pública). */
export const DAKINIS_FERMINA_DISH_ALLERGEN_ROWS = [
  {
    id: "dish_cheddar_jalapeno_bites",
    name: "Bites cheddar y jalapeños",
    category: "Entrante",
    present: true,
    severity: "alta",
    notes: "Leche, Gluten"
  },
  {
    id: "dish_chicken_bites",
    name: "Chicken bites",
    category: "Entrante",
    present: true,
    severity: "alta",
    notes: "Gluten"
  },
  {
    id: "dish_choripan",
    name: "Choripán",
    category: "Entrante",
    present: true,
    severity: "alta",
    notes: "Gluten"
  }
];

/**
 * Consumo total de insumos para N batches de varias recetas.
 * @param {Array<{ recipeSlug: string, batches: number }>} plan
 * @param {Array} recipes
 */
export function dakinisRestaurantPlanConsumption(plan, recipes) {
  const needed = {};
  for (const row of plan) {
    const recipe = recipes.find((r) => r.slug === row.recipeSlug);
    if (!recipe || row.batches <= 0) continue;
    for (const line of recipe.lines) {
      needed[line.itemSlug] = (needed[line.itemSlug] || 0) + line.quantity * row.batches;
    }
  }
  return needed;
}

/**
 * Salida esperada por plan de producción.
 */
export function dakinisRestaurantPlanOutputs(plan, recipes) {
  const outputs = [];
  for (const row of plan) {
    const recipe = recipes.find((r) => r.slug === row.recipeSlug);
    if (!recipe || row.batches <= 0) continue;
    outputs.push({
      recipeSlug: recipe.slug,
      recipeName: recipe.name,
      batches: row.batches,
      totalOutput: recipe.outputQuantity * row.batches,
      outputLabel: recipe.outputLabel,
      outputUnit: recipe.outputUnit
    });
  }
  return outputs;
}

/**
 * Lo que salió frente a lo previsto. No mueve stock: el plan ya consumió los insumos.
 * Sin `actuals`, el lote queda como hasta ahora. No puede salir más de lo previsto.
 */
export function dakinisProductionActuals(outputs, actuals) {
  if (actuals == null) return { ok: true, outputs: Array.isArray(outputs) ? outputs : [] };
  if (!Array.isArray(actuals)) return { error: "actuals" };
  const bySlug = new Map();
  for (const row of actuals) {
    const slug = String(row?.recipeSlug || "").trim();
    const actual = Number(row?.actualOutput);
    if (!slug || !Number.isFinite(actual) || actual < 0) return { error: "actual" };
    bySlug.set(slug, actual);
  }
  const next = [];
  for (const output of Array.isArray(outputs) ? outputs : []) {
    if (!bySlug.has(output.recipeSlug)) return { error: "missing" };
    const actualOutput = Math.round(bySlug.get(output.recipeSlug) * 1000) / 1000;
    const totalOutput = Number(output.totalOutput);
    if (!Number.isFinite(totalOutput) || actualOutput > totalOutput + 1e-9) return { error: "over" };
    next.push({
      ...output,
      actualOutput,
      shortfall: Math.round((totalOutput - actualOutput) * 1000) / 1000
    });
  }
  return { ok: true, outputs: next };
}

/**
 * Máximo de batches por receta si se dedicara todo el stock a esa receta.
 */
export function dakinisRestaurantMaxBatchesPerRecipe(stockBySlug, recipes) {
  return recipes.map((recipe) => {
    let maxBatches = Infinity;
    for (const line of recipe.lines) {
      const available = Number(stockBySlug[line.itemSlug] ?? 0);
      const perBatch = Number(line.quantity);
      if (perBatch <= 0) continue;
      maxBatches = Math.min(maxBatches, Math.floor(available / perBatch));
    }
    if (!Number.isFinite(maxBatches) || maxBatches < 0) maxBatches = 0;
    return {
      recipeSlug: recipe.slug,
      recipeName: recipe.name,
      maxBatches,
      outputPerBatch: recipe.outputQuantity,
      outputUnit: recipe.outputUnit,
      outputLabel: recipe.outputLabel
    };
  });
}

export function dakinisRestaurantValidatePlan(plan, recipes, stockBySlug) {
  const needed = dakinisRestaurantPlanConsumption(plan, recipes);
  const shortages = [];
  for (const [slug, qty] of Object.entries(needed)) {
    const have = Number(stockBySlug[slug] ?? 0);
    if (have + 1e-6 < qty) {
      shortages.push({ itemSlug: slug, needed: qty, available: have, missing: qty - have });
    }
  }
  return { ok: shortages.length === 0, needed, shortages };
}

const DAKINIS_STOCK_SLUG_RE = /^[a-z0-9-]{1,64}$/;

/** Euros por unidad de stock. 0 es válido. Negativos, NaN y vacíos no. */
export function dakinisStockUnitCostNumber(value) {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return null;
  return Math.round(n * 10000) / 10000;
}

/** `config_json.stockUnitCosts` — sin migración, mismas claves seguras que los códigos de barras. */
export function dakinisStockUnitCostsFromConfig(config) {
  const map = config?.stockUnitCosts;
  if (!map || typeof map !== "object" || Array.isArray(map)) return Object.create(null);
  const next = new Map();
  for (const key of Object.keys(map)) {
    if (!DAKINIS_STOCK_SLUG_RE.test(key)) continue;
    const n = dakinisStockUnitCostNumber(map[key]);
    if (n == null) continue;
    next.set(key, n);
  }
  return Object.assign(Object.create(null), Object.fromEntries(next));
}

export function dakinisPutStockUnitCost(costs, slug, unitCost) {
  if (!DAKINIS_STOCK_SLUG_RE.test(String(slug || ""))) return costs;
  const next = new Map(Object.entries(costs || {}));
  const n = dakinisStockUnitCostNumber(unitCost);
  if (n == null) next.delete(String(slug));
  else next.set(String(slug), n);
  return Object.assign(Object.create(null), Object.fromEntries(next));
}

const DAKINIS_MASS_IN_G = { g: 1, kg: 1000 };
const DAKINIS_VOLUME_IN_ML = { ml: 1, l: 1000 };

function dakinisCanonicalUnit(unit) {
  const raw = String(unit || "").trim();
  if (raw === "L") return "l";
  return raw;
}

/** Factor para pasar de la unidad de compra a la de stock. null si no son la misma dimensión. */
export function dakinisStockUnitFactor(fromUnit, toUnit) {
  const from = dakinisCanonicalUnit(fromUnit);
  const to = dakinisCanonicalUnit(toUnit);
  if (!from || !to) return null;
  if (from === to) return 1;
  if (DAKINIS_MASS_IN_G[from] && DAKINIS_MASS_IN_G[to]) return DAKINIS_MASS_IN_G[from] / DAKINIS_MASS_IN_G[to];
  if (DAKINIS_VOLUME_IN_ML[from] && DAKINIS_VOLUME_IN_ML[to]) return DAKINIS_VOLUME_IN_ML[from] / DAKINIS_VOLUME_IN_ML[to];
  return null;
}

/** Unidades que el formulario puede ofrecer para ese insumo. */
export function dakinisPurchaseUnitChoices(stockUnit) {
  const raw = String(stockUnit || "").trim() || "u";
  const canon = dakinisCanonicalUnit(raw);
  const group = DAKINIS_MASS_IN_G[canon] ? ["g", "kg"] : DAKINIS_VOLUME_IN_ML[canon] ? ["ml", "l"] : null;
  if (!group) return [raw];
  const choices = [raw];
  for (const unit of group) {
    if (dakinisCanonicalUnit(unit) !== canon) choices.push(unit);
  }
  return choices;
}

function dakinisRawUnitCost(value) {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return null;
  return n;
}

/**
 * Medio nuevo al recibir Q a coste C.
 * El cociente usa el coste de la línea sin redondear. Los cuatro decimales se aplican al medio que se guarda.
 * Con stock cero, negativo o sin medio previo, el coste de la recepción sustituye al medio.
 */
export function dakinisWeightedAverageCost({ onHand, average, receivedQty, unitCost }) {
  const received = Number(receivedQty);
  const cost = dakinisRawUnitCost(unitCost);
  if (!(received > 0) || cost == null || !(cost > 0)) return null;
  const stock = Number(onHand);
  const current = average == null || average === "" ? null : dakinisRawUnitCost(average);
  if (!(stock > 0) || current == null) return dakinisStockUnitCostNumber(cost);
  return dakinisStockUnitCostNumber((stock * current + received * cost) / (stock + received));
}

/**
 * Una línea de recepción ya pasada a unidad de stock.
 * `lineCostEur` es el importe de la línea, no el precio por unidad.
 * Sin conversión de dimensión, `factor` es obligatorio.
 */
export function dakinisPlanStockReceipt(line, item) {
  const purchaseQty = Number(line?.quantity);
  if (!(purchaseQty > 0)) return { ok: false, error: "quantity" };
  const stockUnit = dakinisCanonicalUnit(item?.unit);
  if (!stockUnit) return { ok: false, error: "unit" };
  const purchaseUnit = line?.purchaseUnit ? dakinisCanonicalUnit(line.purchaseUnit) : stockUnit;
  const rawFactor = line?.factor == null || line?.factor === "" ? null : Number(line.factor);
  const conversion = dakinisStockUnitFactor(purchaseUnit, stockUnit);
  let factor = rawFactor;
  if (conversion == null) {
    if (factor == null || !(factor > 0)) return { ok: false, error: "factor" };
  } else if (factor == null) {
    factor = 1;
  } else if (!(factor > 0)) {
    return { ok: false, error: "factor" };
  }
  const stockQty = Math.round(purchaseQty * (conversion == null ? 1 : conversion) * factor * 1000) / 1000;
  if (!(stockQty > 0)) return { ok: false, error: "quantity" };
  const lineCost = dakinisStockUnitCostNumber(line?.lineCostEur);
  if (lineCost == null || !(lineCost > 0)) return { ok: false, error: "cost" };
  const rawUnitCost = lineCost / stockQty;
  const average = dakinisWeightedAverageCost({
    onHand: item?.quantity,
    average: item?.unitCost,
    receivedQty: stockQty,
    unitCost: rawUnitCost
  });
  const unitCost = dakinisStockUnitCostNumber(rawUnitCost);
  if (average == null || unitCost == null || !(unitCost > 0)) return { ok: false, error: "cost" };
  return {
    ok: true,
    stockQty,
    unitCost,
    average,
    purchaseQty,
    purchaseUnit,
    factor,
    lineCostEur: lineCost
  };
}

export function dakinisReceiptReference(receipt) {
  const unit = String(receipt?.purchaseUnit || "u").replace(/:/g, "");
  return `Receipt:${receipt.unitCost}:${receipt.average}:${receipt.purchaseQty}:${unit}:${receipt.factor}`;
}

export function dakinisParseReceiptReference(referenceId) {
  const match = /^Receipt:([^:]+):([^:]+):([^:]+):([^:]+):([^:]+)$/.exec(String(referenceId || ""));
  if (!match) return null;
  const unitCost = Number(match[1]);
  const average = Number(match[2]);
  const purchaseQty = Number(match[3]);
  const factor = Number(match[5]);
  if (![unitCost, average, purchaseQty, factor].every((n) => Number.isFinite(n))) return null;
  return { unitCost, average, purchaseQty, purchaseUnit: match[4], factor };
}

/** Un coste escrito a mano. La recepción valorada sigue en el movimiento `compra`. */
export function dakinisCostChangeSource(previous) {
  return previous == null ? "opening_balance" : "manual";
}

export function dakinisCostChangeReason(source) {
  return source === "opening_balance" ? "coste-inicial" : "coste-manual";
}

function dakinisCostChangeToken(value) {
  return value == null ? "-" : String(value);
}

export function dakinisCostChangeReference({ source, previous, next, actor }) {
  const who = String(actor || "").replace(/:/g, "").trim().slice(0, 80) || "-";
  return `Cost:${source}:${dakinisCostChangeToken(previous)}:${dakinisCostChangeToken(next)}:${who}`;
}

export function dakinisParseCostChangeReference(referenceId) {
  const match = /^Cost:(opening_balance|manual):([^:]*):([^:]*):([^:]*)$/.exec(String(referenceId || ""));
  if (!match) return null;
  const read = (raw) => {
    if (raw === "-") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : undefined;
  };
  const previous = read(match[2]);
  const next = read(match[3]);
  if (previous === undefined || next === undefined) return null;
  return {
    source: match[1],
    previous,
    next,
    actor: match[4] === "-" ? "" : match[4]
  };
}

/**
 * Coste de un plan de producción: cantidad de insumo × coste unitario.
 * Si falta el coste de algún insumo, total es null y `missing` lista esos slugs.
 */
export function dakinisRestaurantPlanCost(plan, recipes, unitCostBySlug) {
  const needed = dakinisRestaurantPlanConsumption(plan, recipes);
  const lines = [];
  const missing = [];
  let total = 0;
  for (const [slug, qty] of Object.entries(needed)) {
    const unitCost = dakinisStockUnitCostNumber(unitCostBySlug?.[slug]);
    if (unitCost == null) {
      missing.push(slug);
      lines.push({ itemSlug: slug, quantity: qty, unitCost: null, cost: null });
      continue;
    }
    const cost = Math.round(qty * unitCost * 100) / 100;
    total += cost;
    lines.push({ itemSlug: slug, quantity: qty, unitCost, cost });
  }
  return {
    ok: lines.length > 0 && missing.length === 0,
    total: missing.length || lines.length === 0 ? null : Math.round(total * 100) / 100,
    missing,
    lines
  };
}

/** Coste de un plato: 1 unidad de carta = 1 batch de su receta. */
export function dakinisDishFoodCostFields(recipe, unitCostBySlug, nameBySlug) {
  if (!recipe?.slug) return { recipeUnknown: true };
  const estimate = dakinisRestaurantPlanCost(
    [{ recipeSlug: recipe.slug, batches: 1 }],
    [recipe],
    unitCostBySlug
  );
  if (!estimate.lines.length) return { recipeUnknown: true };
  if (!estimate.ok) {
    return {
      foodCostMissing: estimate.missing.map((slug) => nameBySlug?.[slug] || slug)
    };
  }
  return { foodCostEur: estimate.total };
}

function dakinisMoney(value) {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

/**
 * Foto económica de una venta. Copia cantidades y costes; no apunta a la receta viva.
 * `complete` es false, o `gaps` tiene líneas, si el pedido no está entero en el plan: el margen queda null.
 * @param {{
 *   at: string,
 *   plan: Array<{ recipeSlug: string, batches: number }>,
 *   recipes: Array<{ slug: string, lines?: Array<{ itemSlug?: string, quantity?: number }> }>,
 *   unitCostBySlug: Record<string, number>,
 *   priceEur: unknown,
 *   complete?: boolean,
 *   gaps?: Array<{ reason: string, menuId?: string, qty?: number, recipeSlug?: string }>
 * }} input
 */
export function dakinisSaleCostSnapshot(input) {
  const plan = Array.isArray(input?.plan) ? input.plan : [];
  const recipes = Array.isArray(input?.recipes) ? input.recipes : [];
  const estimate = dakinisRestaurantPlanCost(plan, recipes, input?.unitCostBySlug);
  const priceEur = dakinisMoney(input?.priceEur);
  const foodCostEur = estimate.total;
  const gaps = [];
  for (const gap of Array.isArray(input?.gaps) ? input.gaps : []) {
    if (gap?.reason !== "unmapped" && gap?.reason !== "unknown_recipe") continue;
    const menuId = typeof gap.menuId === "string" ? gap.menuId : "";
    const qty = Number(gap.qty);
    const recipeSlug = typeof gap.recipeSlug === "string" ? gap.recipeSlug : "";
    gaps.push({
      reason: gap.reason,
      menuId,
      qty: Number.isFinite(qty) ? qty : 0,
      ...(gap.reason === "unknown_recipe" && recipeSlug ? { recipeSlug } : {})
    });
  }
  const marginEur =
    input?.complete === false || gaps.length > 0 || foodCostEur == null || priceEur == null
      ? null
      : Math.round((priceEur - foodCostEur) * 100) / 100;
  return {
    at: String(input?.at || ""),
    lines: estimate.lines.map((line) => ({
      slug: line.itemSlug,
      quantity: line.quantity,
      unitCost: line.unitCost,
      cost: line.cost
    })),
    missing: estimate.missing,
    gaps,
    foodCostEur,
    priceEur,
    marginEur,
    recipes: plan.map((row) => {
      const recipe = recipes.find((item) => item.slug === row.recipeSlug);
      const lines = [];
      for (const line of recipe?.lines || []) {
        const itemSlug = typeof line?.itemSlug === "string" ? line.itemSlug.trim() : "";
        const quantity = Number(line?.quantity);
        if (!itemSlug || !Number.isFinite(quantity)) continue;
        lines.push({ itemSlug, quantity });
      }
      return { slug: row.recipeSlug, batches: row.batches, lines };
    })
  };
}

export const DAKINIS_REORDER_WINDOW_DAYS = 7;
export const DAKINIS_DAY_STOCK_LIMIT = 400;
export const DAKINIS_MOVEMENT_HINT_LIMIT = 1000;

export function dakinisParseTimestamp(value) {
  const raw = String(value || "").trim();
  if (!raw) return NaN;
  return Date.parse(raw.includes("T") ? raw : raw.replace(" ", "T"));
}

/** El lote leído llenó el tope y el más antiguo sigue dentro de la ventana: faltan filas. */
export function dakinisFetchTruncated(rows, fromMs, limit) {
  const list = Array.isArray(rows) ? rows : [];
  const cap = Number(limit);
  if (!Number.isFinite(cap) || cap <= 0 || list.length < cap) return false;
  if (!Number.isFinite(fromMs)) return false;
  let oldest = Infinity;
  for (const row of list) {
    const at = dakinisParseTimestamp(row?.createdAt ?? row?.created_at);
    if (Number.isFinite(at) && at < oldest) oldest = at;
  }
  return Number.isFinite(oldest) && oldest >= fromMs;
}

function dakinisRoundQty(value) {
  return Math.round(Number(value) * 1000) / 1000;
}

/**
 * Reposición para cubrir el máximo entre el mínimo y las ventas de la ventana.
 * Sin ventas no sugiere nada: el mínimo ya tiene su propia alerta.
 * @param {Array<{ id: string, quantity: number, minQuantity?: number }>} items
 * @param {Array<{ stockItemId: string, delta: number, reason?: string, createdAt?: string }>} movements
 */
export function dakinisReorderFromMovements(items, movements, opts = {}) {
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const windowDays = Number(opts.windowDays) > 0 ? Number(opts.windowDays) : DAKINIS_REORDER_WINDOW_DAYS;
  const since = now - windowDays * 24 * 60 * 60 * 1000;
  const soldById = new Map();
  for (const row of movements || []) {
    if (String(row?.reason || "") !== "venta") continue;
    const delta = Number(row.delta);
    if (!Number.isFinite(delta) || delta >= 0) continue;
    const at = dakinisParseTimestamp(row.createdAt);
    if (!Number.isFinite(at) || at < since) continue;
    const id = String(row.stockItemId || "");
    if (!id) continue;
    soldById.set(id, (soldById.get(id) || 0) + Math.abs(delta));
  }
  const hints = Object.create(null);
  for (const item of items || []) {
    const sold = soldById.get(String(item?.id || ""));
    if (!sold) continue;
    const qty = Number(item.quantity);
    if (!Number.isFinite(qty)) continue;
    const min = Number(item.minQuantity);
    const target = Math.max(Number.isFinite(min) && min > 0 ? min : 0, sold);
    const suggested = dakinisRoundQty(target - qty);
    if (suggested <= 0) continue;
    hints[item.id] = {
      windowDays,
      sold: dakinisRoundQty(sold),
      daily: dakinisRoundQty(sold / windowDays),
      suggested
    };
  }
  return hints;
}

/** Motivo de un ajuste manual. `merma` solo vale en una salida. */
export function dakinisStockMoveReason(direction, kind) {
  const dir = String(direction || "in").toLowerCase() === "out" ? "out" : "in";
  const raw = String(kind || "").trim().toLowerCase();
  if (!raw) return dir === "out" ? "salida-manual" : "entrada-manual";
  if (raw === "merma" && dir === "out") return "merma";
  return null;
}

/**
 * Suma de mermas en la ventana. Una salida manual no cuenta.
 * @param {Array<{ id: string }>} items
 * @param {Array<{ stockItemId: string, delta: number, reason?: string, createdAt?: string }>} movements
 */
export function dakinisWasteFromMovements(items, movements, opts = {}) {
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const windowDays = Number(opts.windowDays) > 0 ? Number(opts.windowDays) : DAKINIS_REORDER_WINDOW_DAYS;
  const since = now - windowDays * 24 * 60 * 60 * 1000;
  const wastedById = new Map();
  for (const row of movements || []) {
    if (String(row?.reason || "") !== "merma") continue;
    const delta = Number(row.delta);
    if (!Number.isFinite(delta) || delta >= 0) continue;
    const at = dakinisParseTimestamp(row.createdAt);
    if (!Number.isFinite(at) || at < since) continue;
    const id = String(row.stockItemId || "");
    if (!id) continue;
    wastedById.set(id, (wastedById.get(id) || 0) + Math.abs(delta));
  }
  const hints = Object.create(null);
  for (const item of items || []) {
    const wasted = wastedById.get(String(item?.id || ""));
    if (!wasted) continue;
    hints[item.id] = { windowDays, wasted: dakinisRoundQty(wasted) };
  }
  return hints;
}

/**
 * Spike inventario inteligente (2026-12-04): enlace menú → receta.
 * Convención: `meta.recipeSlug` en tenant_menu_items (sin migración).
 * @param {unknown} meta
 * @returns {string|null}
 */
export function dakinisMenuMetaRecipeSlug(meta) {
  if (!meta || typeof meta !== "object") return null;
  const slug = typeof meta.recipeSlug === "string" ? meta.recipeSlug.trim() : "";
  return slug || null;
}

/** Agotado de servicio. El plato sigue en la carta y no se borra. */
export function dakinisMenuIsSoldOut(itemOrMeta) {
  if (!itemOrMeta || typeof itemOrMeta !== "object") return false;
  if (itemOrMeta.soldOut === true) return true;
  return itemOrMeta.meta?.soldOut === true;
}

/** Nombres de las líneas que no pueden entrar porque el plato está agotado. */
export function dakinisSoldOutLineNames(lines, soldOutIds) {
  const ids = soldOutIds instanceof Set ? soldOutIds : new Set(soldOutIds || []);
  const names = [];
  for (const line of Array.isArray(lines) ? lines : []) {
    const id = typeof line?.menuId === "string" ? line.menuId.trim() : "";
    const qty = Number(line?.qty);
    if (!id || !Number.isFinite(qty) || qty <= 0 || !ids.has(id)) continue;
    names.push(String(line?.name || id));
  }
  return names;
}

/** El cuerpo solo cambia agotado. No autoriza a cambiar precios. */
export function dakinisMenuPatchIsSoldOutOnly(body) {
  const items = Array.isArray(body?.items) ? body.items : [];
  if (!items.length || body?.create) return false;
  return items.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const keys = Object.keys(item);
    return (
      keys.length > 0 &&
      keys.every((key) => key === "id" || key === "soldOut") &&
      typeof item.id === "string" &&
      item.id.trim() &&
      typeof item.soldOut === "boolean"
    );
  });
}

/**
/** Un rendimiento mayor que 1 es un lote. Enlazar el plato exige confirmar que se vende entero. */
export function dakinisRecipeLinkNeedsYieldAck(recipe) {
  const output = Number(recipe?.outputQuantity);
  return Number.isFinite(output) && output > 1;
}

export function dakinisRecipeYieldLink(recipe, ack) {
  if (!dakinisRecipeLinkNeedsYieldAck(recipe)) return { ok: true };
  if (ack === true) return { ok: true, acknowledged: true };
  return { error: "yield" };
}

/**
 * Plan de consumo al vender (1 unidad de menú = 1 batch de la receta vinculada).
 * No divide por outputQuantity: la receta de venta debe definir BOM por ración/plato.
 * Recetas de producción por lote (p.ej. 36 empanadas) se vinculan a un plato “docena/lote”
 * o se duplican como receta de ración.
 *
 * @param {Array<{ menuId?: string, qty?: number }>} lines
 * @param {Record<string, string>} recipeSlugByMenuId — menuId → recipeSlug
 * @param {Array<{ slug: string }>} [recipes] — si se pasa, valida que el slug exista
 * @returns {{
 *   plan: Array<{ recipeSlug: string, batches: number }>,
 *   skipped: Array<{ menuId: string, qty: number, reason: string }>,
 *   unresolved: Array<{ menuId: string, qty: number }>
 * }}
 */
export function dakinisRestaurantSalePlanFromOrderLines(lines, recipeSlugByMenuId = {}, recipes) {
  const planMap = new Map();
  const skipped = [];
  const unresolved = [];
  const known =
    Array.isArray(recipes) && recipes.length
      ? new Set(recipes.map((r) => r.slug).filter(Boolean))
      : null;

  for (const line of Array.isArray(lines) ? lines : []) {
    const menuId = typeof line?.menuId === "string" ? line.menuId.trim() : "";
    const qty = Number(line?.qty);
    if (line?.prepError === true) {
      skipped.push({ menuId: menuId || "?", qty: Number.isFinite(qty) ? qty : 0, reason: "prep_error" });
      continue;
    }
    if (!menuId || !Number.isFinite(qty) || qty <= 0) {
      skipped.push({ menuId: menuId || "?", qty: Number.isFinite(qty) ? qty : 0, reason: "invalid_line" });
      continue;
    }
    const recipeSlug = recipeSlugByMenuId[menuId];
    if (!recipeSlug) {
      unresolved.push({ menuId, qty });
      continue;
    }
    if (known && !known.has(recipeSlug)) {
      skipped.push({ menuId, qty, reason: `unknown_recipe:${recipeSlug}` });
      continue;
    }
    planMap.set(recipeSlug, (planMap.get(recipeSlug) || 0) + qty);
  }

  const plan = [...planMap.entries()].map(([recipeSlug, batches]) => ({ recipeSlug, batches }));
  return { plan, skipped, unresolved };
}

/** Líneas que no entran en el coste. Un error de preparación ya salió de la cuenta y no abre el margen. */
export function dakinisSaleCostGaps(preview) {
  const gaps = [];
  for (const line of preview?.unresolved || []) {
    const menuId = typeof line?.menuId === "string" ? line.menuId : "";
    if (!menuId) continue;
    const qty = Number(line?.qty);
    gaps.push({ reason: "unmapped", menuId, qty: Number.isFinite(qty) ? qty : 0 });
  }
  for (const line of preview?.skipped || []) {
    const reason = String(line?.reason || "");
    if (!reason.startsWith("unknown_recipe:")) continue;
    const menuId = typeof line?.menuId === "string" ? line.menuId : "";
    const qty = Number(line?.qty);
    const recipeSlug = reason.slice("unknown_recipe:".length);
    gaps.push({
      reason: "unknown_recipe",
      menuId,
      qty: Number.isFinite(qty) ? qty : 0,
      ...(recipeSlug ? { recipeSlug } : {})
    });
  }
  return gaps;
}

const DAKINIS_PREP_ERROR_OPEN = new Set(["cocina", "lista"]);

/**
 * Error de preparación de una línea que ya está en cocina y todavía no se cobró.
 * No es una devolución: no hay cobro que devolver.
 */
export function dakinisPrepErrorPlan(order, lineIndex) {
  const status = String(order?.status || "").toLowerCase();
  if (status === "nueva") return { error: "not_started" };
  if (!DAKINIS_PREP_ERROR_OPEN.has(status) || order?.payment || order?.costSnapshot) return { error: "closed" };
  const lines = Array.isArray(order?.lines) ? order.lines : [];
  const index = Number(lineIndex);
  if (!Number.isInteger(index) || index < 0 || index >= lines.length) return { error: "line" };
  const line = lines[index];
  if (line?.prepError === true) return { skipped: true, reason: "already_marked" };
  const qty = Number(line?.qty);
  if (!Number.isFinite(qty) || qty <= 0) return { error: "line" };
  return { ok: true, index, line };
}

export function dakinisChargeableSubtotal(lines) {
  return (Array.isArray(lines) ? lines : []).reduce((sum, line) => {
    if (line?.prepError === true) return sum;
    return sum + Number(line?.qty || 0) * Number(line?.unitPrice || 0);
  }, 0);
}

export function dakinisSentOrderIsEditable(order) {
  const status = String(order?.status || "").toLowerCase();
  return (status === "cocina" || status === "lista") && !order?.payment && !order?.costSnapshot;
}

/**
 * Modificar una comanda ya enviada: sumar platos, subir cantidad o cambiar notas.
 * Bajar cantidad o quitar una línea no entra aquí.
 */
export function dakinisOrderEditPlan(order, edit) {
  if (!dakinisSentOrderIsEditable(order)) return { error: "closed" };
  const addLines = Array.isArray(edit?.addLines) ? edit.addLines : [];
  const lineNotes = Array.isArray(edit?.lineNotes) ? edit.lineNotes : [];
  const lineQty = Array.isArray(edit?.lineQty) ? edit.lineQty : [];
  const hasNotes = edit?.notes !== undefined;
  if (!addLines.length && !lineNotes.length && !lineQty.length && !hasNotes) return { error: "empty" };
  const lines = Array.isArray(order?.lines) ? order.lines : [];
  for (const line of addLines) {
    const menuId = typeof line?.menuId === "string" ? line.menuId.trim() : "";
    const qty = Number(line?.qty);
    if (!menuId || !Number.isFinite(qty) || qty <= 0 || qty > 99) return { error: "line" };
  }
  for (const change of lineQty) {
    const index = Number(change?.index);
    const qty = Number(change?.qty);
    if (!Number.isInteger(index) || index < 0 || index >= lines.length) return { error: "line" };
    if (lines[index]?.prepError === true) return { error: "line" };
    const current = Number(lines[index]?.qty);
    if (!Number.isFinite(qty) || qty > 99) return { error: "line" };
    if (qty < current) return { error: "decrease" };
  }
  for (const note of lineNotes) {
    const index = Number(note?.index);
    if (!Number.isInteger(index) || index < 0 || index >= lines.length || typeof note?.notes !== "string") {
      return { error: "line" };
    }
  }
  if (hasNotes && typeof edit.notes !== "string") return { error: "line" };
  return { ok: true };
}

export function dakinisPrepErrorReference(orderId, lineIndex, slug) {
  const order = String(orderId || "").trim();
  const item = String(slug || "").trim();
  const index = Number(lineIndex);
  if (!order || !item || !Number.isInteger(index) || index < 0) return null;
  return `PrepError:${order}:${index}:${item}`;
}

/** reference_id estable para movimientos de venta (idempotencia OrderPaid). */
export function dakinisSaleDeductReferenceId(orderId) {
  const id = String(orderId || "").trim();
  return id ? `SaleDeduct:${id}` : null;
}

export function dakinisSaleRestoreReferenceId(orderId) {
  const id = String(orderId || "").trim();
  return id ? `SaleRestore:${id}` : null;
}

/** Una restauración por movimiento de origen. Un reintento completa las que faltan. */
export function dakinisSaleRestoreLineReferenceId(orderId, movementId) {
  const order = String(orderId || "").trim();
  const movement = String(movementId || "").trim();
  if (!order || !movement) return null;
  return `SaleRestore:${order}:${movement}`;
}

const DAKINIS_KITCHEN_REACHED = new Set(["cocina", "lista", "entregada"]);

export function dakinisOrderReachedKitchen(status) {
  return DAKINIS_KITCHEN_REACHED.has(String(status || "").trim().toLowerCase());
}

/**
 * Anulación de un pedido ya descontado.
 * Antes de cocina: restaura cada línea que aún no tiene SaleRestore:{order}:{movementId}.
 * Desde cocina, lista o entregada: reclasifica la venta como merma y no mueve el stock.
 * @param {string} orderId
 * @param {Array<{ id?: string, stockItemId?: string, delta?: number, reason?: string, referenceId?: string }>} movements
 * @param {{ kitchenReached?: boolean }} [opts]
 */
export function dakinisPreviewSaleRestore(orderId, movements, opts = {}) {
  const deductRef = dakinisSaleDeductReferenceId(orderId);
  if (!deductRef) return { skipped: true, reason: "missing_ids" };
  const rows = Array.isArray(movements) ? movements : [];
  const legacyRef = dakinisSaleRestoreReferenceId(orderId);
  if (legacyRef && rows.some((row) => row?.referenceId === legacyRef)) {
    return { skipped: true, reason: "already_restored", referenceId: legacyRef };
  }
  const deducted = rows.filter((row) => {
    if (row?.referenceId !== deductRef) return false;
    const delta = Number(row.delta);
    return row.id && Number.isFinite(delta) && delta < 0;
  });
  if (!deducted.length) return { skipped: true, reason: "nothing_to_restore" };

  if (opts.kitchenReached) {
    const lines = deducted
      .filter((row) => String(row.reason || "") !== "merma")
      .map((row) => ({ movementId: String(row.id) }));
    if (!lines.length) return { skipped: true, reason: "already_reclassified" };
    return { ok: true, action: "reclassify", lines };
  }

  const restored = new Set(
    rows
      .map((row) => String(row?.referenceId || ""))
      .filter((ref) => ref.startsWith(`SaleRestore:${String(orderId).trim()}:`))
  );
  const lines = [];
  for (const row of deducted) {
    const referenceId = dakinisSaleRestoreLineReferenceId(orderId, row.id);
    if (!referenceId || restored.has(referenceId)) continue;
    lines.push({
      movementId: String(row.id),
      stockItemId: String(row.stockItemId || ""),
      quantity: Math.abs(Number(row.delta)),
      referenceId
    });
  }
  const pending = lines.filter((line) => line.stockItemId);
  if (!pending.length) return { skipped: true, reason: "already_restored" };
  return { ok: true, action: "restore", lines: pending };
}

/**
 * Avisos de carta, coste y stock sin escribir nada.
 * Un cero sin movimientos es «sin evidencia de inicialización», no un veredicto.
 * outputQuantity > 1 es una advertencia: puede ser un lote que se vende entero.
 */
export function dakinisInventoryIntegrity({ menuItems, recipes, stockItems, unitCostBySlug }) {
  const issues = [];
  const recipeBySlug = new Map((recipes || []).filter((row) => row?.slug).map((row) => [row.slug, row]));
  const costSeen = new Set();
  for (const dish of menuItems || []) {
    const name = dish?.name || dish?.id || "Plato";
    const slug = typeof dish?.recipeSlug === "string" ? dish.recipeSlug.trim() : "";
    if (!slug) {
      issues.push({ code: "dish_without_recipe", severity: "medium", name, menuId: dish.id || "" });
      continue;
    }
    const recipe = recipeBySlug.get(slug);
    if (!recipe) {
      issues.push({ code: "unknown_recipe", severity: "high", name, recipeSlug: slug, menuId: dish.id || "" });
      continue;
    }
    const output = Number(recipe.outputQuantity);
    if (Number.isFinite(output) && output > 1 && dish?.yieldAck !== true) {
      issues.push({
        code: "yield_check",
        severity: "warning",
        name,
        menuId: dish.id || "",
        recipeName: recipe.name || slug,
        outputQuantity: output,
        outputUnit: recipe.outputUnit || ""
      });
    }
    for (const line of recipe.lines || []) {
      const itemSlug = line?.itemSlug;
      if (!itemSlug || costSeen.has(`${slug}:${itemSlug}`)) continue;
      if (dakinisStockUnitCostNumber(unitCostBySlug?.[itemSlug]) != null) continue;
      costSeen.add(`${slug}:${itemSlug}`);
      issues.push({
        code: "ingredient_without_cost",
        severity: "medium",
        name,
        itemName: line.name || itemSlug,
        itemSlug
      });
    }
  }
  for (const item of stockItems || []) {
    const qty = Number(item?.quantity);
    const movements = Number(item?.movementCount);
    if (qty === 0 && movements === 0) {
      issues.push({
        code: "stock_not_initialized",
        severity: "low",
        name: item.name || item.slug || "Insumo",
        slug: item.slug || ""
      });
    }
  }
  return { ok: issues.length === 0, issues };
}

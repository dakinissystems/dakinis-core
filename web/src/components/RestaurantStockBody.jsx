import { useEffect, useState } from "react";
import {
  dakinisPlanStockReceipt,
  dakinisPurchaseUnitChoices,
  dakinisRestaurantPlanCost,
  dakinisRestaurantValidatePlan,
  dakinisStockUnitCostNumber
} from "@dakinis/shared/catalog/restaurant-kitchen.js";
import { dakinisStockDemoBarcode } from "@dakinis/shared/catalog/stock-barcodes.js";
import RestaurantAllergenPanel from "./RestaurantAllergenPanel.jsx";
import StockBarcodeScanner from "./StockBarcodeScanner.jsx";
import { dakinisFormatQty } from "../hooks/useRestaurantStockSection.js";

export function RestaurantStockManualForm({
  t,
  kitchen,
  busy,
  dakinisApplyManualMove,
  dakinisApplyStockScan,
  dakinisConfirmStockScan,
  pendingScan,
  scanQty,
  setScanQty,
  scanDirection,
  setScanDirection,
  autoFocus = false
}) {
  const [method, setMethod] = useState("manual");
  const [itemId, setItemId] = useState("");
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("kg");
  const [qty, setQty] = useState("1");
  const [direction, setDirection] = useState("in");
  const [waste, setWaste] = useState(false);
  const [lineCost, setLineCost] = useState("");
  const [purchaseUnit, setPurchaseUnit] = useState("");
  const [packFactor, setPackFactor] = useState("");
  const isNew = itemId === "__new__";
  const item = (kitchen?.items || []).find((row) => row.id === itemId) || null;
  const priced = Boolean(item) && !isNew && direction === "in" && String(lineCost).trim() !== "";
  const receipt =
    priced
      ? dakinisPlanStockReceipt(
          {
            quantity: qty,
            purchaseUnit: purchaseUnit || item.unit,
            factor: packFactor,
            lineCostEur: lineCost
          },
          { unit: item.unit, quantity: item.quantity, unitCost: item.unitCost }
        )
      : null;
  const amount = Number(qty);
  const current = item && item.quantity != null ? Number(item.quantity) : null;
  const next =
    item && Number.isFinite(current) && Number.isFinite(amount)
      ? direction === "out"
        ? current - amount
        : current + amount
      : null;
  const blocked =
    !Number.isFinite(amount) || amount <= 0 || (direction === "out" && next != null && next < 0) || (priced && !receipt?.ok);
  const canSubmit = !busy && !blocked && (isNew ? name.trim() : Boolean(item));

  useEffect(() => {
    setPurchaseUnit(item?.unit || "");
    setLineCost("");
    setPackFactor("");
  }, [item?.id]);

  async function onConfirm() {
    const ok = await dakinisApplyManualMove?.({
      itemId: isNew ? "" : itemId,
      slug: item?.slug,
      name,
      unit: isNew ? unit : item?.unit,
      quantity: amount,
      direction: isNew ? "in" : direction,
      waste: !isNew && direction === "out" && waste,
      lineCostEur: priced ? lineCost : "",
      purchaseUnit: purchaseUnit || item?.unit,
      factor: packFactor
    });
    if (ok) {
      setQty("1");
      setWaste(false);
      setLineCost("");
      setPackFactor("");
      if (isNew) setName("");
    }
  }

  return (
    <article className="card" style={{ marginBottom: "1rem" }}>
      <h4 style={{ marginTop: 0 }}>{t("kitchen.movementTitle")}</h4>
      <p className="kpi-label">{t("kitchen.movementLead")}</p>
      <div className="stock-scan-actions__dir" role="group" aria-label={t("kitchen.movementMethod")}>
        <button type="button" className={method === "manual" ? "btn" : "btn btn-outline"} onClick={() => setMethod("manual")}>
          {t("kitchen.movementManual")}
        </button>
        <button type="button" className={method === "wedge" ? "btn" : "btn btn-outline"} onClick={() => setMethod("wedge")}>
          {t("kitchen.movementWedge")}
        </button>
        <button type="button" className={method === "camera" ? "btn" : "btn btn-outline"} onClick={() => setMethod("camera")}>
          {t("kitchen.movementCamera")}
        </button>
      </div>
      {method === "manual" ? null : (
        <StockBarcodeScanner onScan={dakinisApplyStockScan} t={t} autoFocus={autoFocus && method === "wedge"} method={method} />
      )}
      <div className="stock-scan-actions stock-scan-actions--stack">
        {method === "manual" ? (
          <label className="mockup-field">
            <span>{t("kitchen.manualProduct")}</span>
            <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
              <option value="">{t("kitchen.manualChoose")}</option>
              {(kitchen?.items || []).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
              <option value="__new__">{t("kitchen.manualNew")}</option>
            </select>
          </label>
        ) : null}
        {method === "manual" && isNew ? (
          <>
            <label className="mockup-field">
              <span>{t("kitchen.manualName")}</span>
              <input value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="mockup-field">
              <span>{t("kitchen.manualUnit")}</span>
              <select value={unit} onChange={(e) => setUnit(e.target.value)}>
                <option value="kg">kg</option>
                <option value="g">g</option>
                <option value="l">L</option>
                <option value="ml">ml</option>
                <option value="u">u</option>
              </select>
            </label>
            <p className="kpi-label">Un producto nuevo solo admite entrada.</p>
          </>
        ) : null}
        {method === "manual" && !itemId ? (
          <p className="kpi-label">
            Ningún producto seleccionado. El tipo de movimiento y la cantidad aparecerán después de identificarlo.
          </p>
        ) : null}
        {method !== "manual" && !pendingScan?.code ? (
          <p className="kpi-label">Identifica el producto con el lector o la cámara para continuar.</p>
        ) : null}
        {(method === "manual" && item && !isNew) || (method !== "manual" && pendingScan?.code) || isNew ? (
          <>
            {!isNew ? (
              <div className="stock-scan-actions__dir" role="group" aria-label={t("kitchen.scanDirection")}>
                <button type="button" className={direction === "in" ? "btn" : "btn btn-outline"} onClick={() => { setDirection("in"); setScanDirection?.("in"); }}>
                  {t("kitchen.scanIn")}
                </button>
                <button type="button" className={direction === "out" ? "btn" : "btn btn-outline"} onClick={() => { setDirection("out"); setScanDirection?.("out"); }}>
                  {t("kitchen.scanOut")}
                </button>
              </div>
            ) : null}
            {method === "manual" && !isNew && direction === "out" ? (
              <label className="kpi-label">
                <input
                  type="checkbox"
                  checked={waste}
                  onChange={(event) => setWaste(event.target.checked)}
                />{" "}
                {t("kitchen.wasteMark")}
              </label>
            ) : null}
            {method === "manual" && item && !isNew && direction === "in" ? (
              <>
                <label className="mockup-field">
                  <span>{t("kitchen.receiptPrice")}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={lineCost}
                    onChange={(event) => setLineCost(event.target.value)}
                  />
                </label>
                <p className="kpi-label">{t("kitchen.receiptPriceHint")}</p>
                {priced ? (
                  <>
                    <label className="mockup-field">
                      <span>{t("kitchen.receiptUnit")}</span>
                      <select value={purchaseUnit || item.unit} onChange={(event) => setPurchaseUnit(event.target.value)}>
                        {dakinisPurchaseUnitChoices(item.unit).map((choice) => (
                          <option key={choice} value={choice}>
                            {choice}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="mockup-field">
                      <span>{t("kitchen.receiptFactor")}</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        inputMode="decimal"
                        value={packFactor}
                        placeholder="1"
                        onChange={(event) => setPackFactor(event.target.value)}
                      />
                    </label>
                    <p className="kpi-label">{t("kitchen.receiptFactorHint")}</p>
                  </>
                ) : null}
              </>
            ) : null}
            <label className="mockup-field">
              <span>
                {t("kitchen.manualQty")}
                {priced
                  ? ` (${purchaseUnit || item.unit})`
                  : item?.unit
                    ? ` (${item.unit})`
                    : pendingScan?.unit
                      ? ` (${pendingScan.unit})`
                      : isNew
                        ? ` (${unit})`
                        : ""}
              </span>
              <input
                type="number"
                min="0.01"
                step="any"
                inputMode="decimal"
                value={qty}
                onChange={(e) => {
                  setQty(e.target.value);
                  setScanQty?.(e.target.value);
                }}
              />
            </label>
            {method !== "manual" && pendingScan?.code ? (
              <p className="kpi-label">
                <strong>{pendingScan.name || "Producto identificado"}</strong>
                {" · "}
                {t("kitchen.manualCurrent")}: {dakinisFormatQty(pendingScan.quantity, pendingScan.unit)}
                {" · "}
                {t("kitchen.manualResult")}: {dakinisResultingStock(pendingScan, qty, direction)}
              </p>
            ) : null}
            {item ? (
              <p className="kpi-label">
                {t("kitchen.manualCurrent")}: {dakinisFormatQty(item.quantity, item.unit)}
                {" · "}
                {receipt?.ok
                  ? t("kitchen.receiptPreview", {
                      qty: receipt.stockQty,
                      unit: item.unit,
                      cost: receipt.unitCost.toFixed(4),
                      average: receipt.average.toFixed(4)
                    })
                  : priced
                    ? t("kitchen.receiptRejected")
                    : (
                    <>
                      {t("kitchen.manualResult")}:{" "}
                      {next != null && next < 0
                        ? t("kitchen.manualShort")
                        : next != null
                          ? `${next} ${item.unit || ""}`
                          : t("kitchen.manualUnknown")}
                    </>
                  )}
              </p>
            ) : null}
            <button
              type="button"
              className="btn"
              disabled={method === "manual" ? !canSubmit : busy || !pendingScan?.code || dakinisScanBlocked(pendingScan, qty, direction)}
              onClick={() => {
                if (method === "manual") {
                  onConfirm();
                  return;
                }
                dakinisConfirmStockScan?.({ quantity: qty, direction });
              }}
            >
              {method === "manual" && direction === "out" && waste && !isNew
                ? t("kitchen.manualConfirmWaste")
                : (method === "manual" ? direction : scanDirection) === "out" && !(method === "manual" && isNew)
                  ? t("kitchen.manualConfirmOut")
                  : t("kitchen.manualConfirmIn")}
            </button>
          </>
        ) : (
          <button type="button" className="btn" disabled>
            Continuar
          </button>
        )}
      </div>
    </article>
  );
}

export function RestaurantStockScanPanel({
  t,
  dakinisApplyStockScan,
  dakinisConfirmStockScan,
  pendingScan,
  scanQty,
  setScanQty,
  scanDirection,
  setScanDirection,
  scanMessage,
  unknownBarcode,
  newProductName,
  setNewProductName,
  newProductUnit,
  setNewProductUnit,
  newProductMin,
  setNewProductMin,
  newProductExpiry,
  setNewProductExpiry,
  busy,
  dakinisCreateProductFromScan,
  setScanMessage,
  autoFocus = false,
  createOnly = false
}) {
  return (
    <article className="card stock-panel__scan" style={{ marginBottom: "1rem" }}>
      {createOnly ? null : (
        <>
      <h4 style={{ marginTop: 0 }}>{t("kitchen.scanTitle")}</h4>
      <StockBarcodeScanner onScan={dakinisApplyStockScan} t={t} autoFocus={autoFocus} />
      <div className="stock-scan-actions">
        <label className="mockup-field">
          <span>{t("kitchen.scanQtyLabel")}</span>
          <input
            type="number"
            min="0.01"
            step="any"
            inputMode="decimal"
            value={scanQty}
            onChange={(e) => setScanQty(e.target.value)}
          />
        </label>
        {pendingScan?.code ? (
          <div className="kpi-label">
            <p style={{ margin: "0.35rem 0" }}>
              <strong>{pendingScan.name || "Producto identificado"}</strong>
            </p>
            <p style={{ margin: "0.2rem 0" }}>
              Stock actual:{" "}
              {pendingScan.quantity == null
                ? "Sin registro"
                : `${pendingScan.quantity} ${pendingScan.unit || ""}`.trim()}
            </p>
            <p style={{ margin: "0.2rem 0" }}>
              Stock resultante: {dakinisResultingStock(pendingScan, scanQty, scanDirection)}
            </p>
          </div>
        ) : null}
        <div className="stock-scan-actions__dir" role="group" aria-label={t("kitchen.scanDirection")}>
          <button
            type="button"
            className={scanDirection === "in" ? "btn" : "btn btn-outline"}
            onClick={() => setScanDirection("in")}
          >
            {t("kitchen.scanIn")}
          </button>
          <button
            type="button"
            className={scanDirection === "out" ? "btn" : "btn btn-outline"}
            onClick={() => setScanDirection("out")}
          >
            {t("kitchen.scanOut")}
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy || !pendingScan?.code || dakinisScanBlocked(pendingScan, scanQty, scanDirection)}
            onClick={() => dakinisConfirmStockScan?.()}
          >
            Confirmar {scanDirection === "out" ? "salida" : "entrada"}
          </button>
        </div>
      </div>
      {scanMessage ? (
        <p
          className="lead"
          style={{
            fontSize: "0.9rem",
            margin: "0.5rem 0 0",
            color: unknownBarcode ? "var(--dakinis-warning)" : "var(--dakinis-success)"
          }}
        >
          {scanMessage}
        </p>
      ) : null}
        </>
      )}

      {unknownBarcode ? (
        <form className="mockup-form card" style={{ marginTop: "1rem" }} onSubmit={dakinisCreateProductFromScan}>
          <p className="kpi-label">{t("kitchen.scanAddProductLead")}</p>
          <p className="kpi-label">
            {t("kitchen.scanCode")}: <strong>{unknownBarcode}</strong>
          </p>
          <label className="mockup-field">
            <span>{t("kitchen.scanProductName")}</span>
            <input
              value={newProductName}
              onChange={(ev) => setNewProductName(ev.target.value)}
              required
              placeholder={t("kitchen.scanProductNamePlaceholder")}
            />
          </label>
          <label className="mockup-field">
            <span>{t("kitchen.scanProductUnit")}</span>
            <select value={newProductUnit} onChange={(ev) => setNewProductUnit(ev.target.value)}>
              <option value="u">u</option>
              <option value="g">g</option>
              <option value="ml">ml</option>
              <option value="kg">kg</option>
              <option value="L">L</option>
            </select>
          </label>
          <label className="mockup-field">
            <span>{t("kitchen.minimum")}</span>
            <input
              type="number"
              min="0"
              step="any"
              value={newProductMin}
              onChange={(ev) => setNewProductMin(ev.target.value)}
            />
          </label>
          <label className="mockup-field">
            <span>{t("kitchen.scanProductExpiry")}</span>
            <input
              type="date"
              value={newProductExpiry}
              onChange={(ev) => setNewProductExpiry(ev.target.value)}
            />
          </label>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            <button type="submit" className="btn" disabled={busy || !newProductName.trim()}>
              {t("kitchen.scanAddProduct")}
            </button>
            <button
              type="button"
              className="btn btn-outline"
              disabled={busy}
              onClick={() => {
                setNewProductName("");
                setNewProductUnit("u");
                setNewProductMin("0");
                setNewProductExpiry("");
                setScanMessage(t("kitchen.scanUnknownPrompt"));
              }}
            >
              {t("kitchen.scanAddProductCancel")}
            </button>
          </div>
        </form>
      ) : null}

      <p className="kpi-label" style={{ marginTop: "0.75rem" }}>
        {t("kitchen.scanCodesHint")}
      </p>
    </article>
  );
}

function StockUnitCostField({ item, busy, onSave, label }) {
  const [value, setValue] = useState(item.unitCost == null ? "" : String(item.unitCost));
  useEffect(() => {
    setValue(item.unitCost == null ? "" : String(item.unitCost));
  }, [item.unitCost, item.slug]);

  return (
    <input
      type="number"
      min="0"
      step="0.01"
      inputMode="decimal"
      aria-label={label}
      value={value}
      disabled={busy}
      onChange={(ev) => setValue(ev.target.value)}
      onBlur={() => {
        const trimmed = value.trim();
        const next = trimmed === "" ? null : dakinisStockUnitCostNumber(trimmed);
        if (trimmed !== "" && next == null) return;
        const prev = item.unitCost == null ? null : dakinisStockUnitCostNumber(item.unitCost);
        if (next === prev) return;
        onSave(item.slug, next);
      }}
      style={{ width: "5.5rem" }}
    />
  );
}

export function RestaurantStockInventoryGrid({
  t,
  kitchen,
  busy,
  dakinisApplyDemoPurchase,
  dakinisSaveUnitCost,
  plan,
  actualBySlug,
  itemNames,
  dakinisSetActualOutput,
  dakinisUpdatePlanBatch,
  dakinisRunSimulate,
  apiSession,
  dakinisApplyProduction,
  simulation
}) {
  return (
    <div className="module-grid tenant-panel-grid">
      <article className="card">
        <h4>{t("kitchen.inventory")}</h4>
        {kitchen.movementWindowTruncated ? (
          <p className="kpi-label">{t("kitchen.reorderTruncated", "La reposición no vio todas las ventas de la ventana.")}</p>
        ) : null}
        <InventoryIntegrity t={t} integrity={kitchen.integrity} />
        <div className="mockup-table-wrap tenant-table-scroll">
          <table className="mockup-table tenant-stock-table">
            <thead>
              <tr>
                <th>{t("kitchen.ingredient")}</th>
                <th>{t("kitchen.scanCodeCol")}</th>
                <th>{t("kitchen.stock")}</th>
                <th>{t("kitchen.minimum")}</th>
                <th>{t("kitchen.unitCost")}</th>
              </tr>
            </thead>
            <tbody>
              {kitchen.items.map((item) => (
                <tr key={item.id} id={item.slug ? `stock-${item.slug}` : undefined}>
                  <td data-label={t("kitchen.ingredient")}>{item.name}</td>
                  <td data-label={t("kitchen.scanCodeCol")} className="kpi-label">
                    {item.barcode || dakinisStockDemoBarcode(item.slug)}
                  </td>
                  <td data-label={t("kitchen.stock")} style={dakinisStockTone(item)}>
                    {dakinisStockLabel(item)}
                    {item.reorder ? (
                      <span className="kpi-label" style={{ display: "block" }}>
                        {t("kitchen.reorderHint", {
                          days: item.reorder.windowDays,
                          sold: dakinisFormatQty(item.reorder.sold, item.unit),
                          daily: dakinisFormatQty(item.reorder.daily, item.unit),
                          suggested: dakinisFormatQty(item.reorder.suggested, item.unit)
                        })}
                      </span>
                    ) : null}
                    {item.waste ? (
                      <span className="kpi-label" style={{ display: "block" }}>
                        {t("kitchen.wasteHint", {
                          wasted: dakinisFormatQty(item.waste.wasted, item.unit)
                        })}
                      </span>
                    ) : null}
                  </td>
                  <td data-label={t("kitchen.minimum")}>{dakinisFormatQty(item.minQuantity, item.unit)}</td>
                  <td data-label={t("kitchen.unitCost")}>
                    <StockUnitCostField
                      item={item}
                      busy={busy}
                      onSave={dakinisSaveUnitCost}
                      label={`${t("kitchen.unitCost")} ${item.name}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className="btn btn-outline tenant-touch-btn" disabled={busy} onClick={dakinisApplyDemoPurchase}>
          {t("kitchen.demoPurchase")}
        </button>
        <h5>Historial de movimientos</h5>
        {Array.isArray(kitchen.movements) && kitchen.movements.length ? (
          <ul className="kpi-label">
            {kitchen.movements.map((row) => (
              <li key={row.id}>
                {row.createdAt ? new Date(row.createdAt).toLocaleString("es-ES") : "Sin fecha"} · {row.name} ·{" "}
                {row.costChange
                  ? t("kitchen.costChangeNote", {
                      from: row.costChange.previous == null ? "—" : String(row.costChange.previous),
                      to: row.costChange.next == null ? "—" : String(row.costChange.next)
                    })
                  : `${Number(row.delta) > 0 ? "+" : ""}${row.delta} ${row.unit || ""}`}{" "}
                · {dakinisMovementReasonLabel(t, row.reason)}
                {row.receipt
                  ? ` · ${t("kitchen.receiptNote", {
                      cost: Number(row.receipt.unitCost).toFixed(4),
                      average: Number(row.receipt.average).toFixed(4)
                    })}`
                  : ""}
                {row.actorEmail ? ` · ${row.actorEmail}` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="kpi-label">No hay movimientos registrados.</p>
        )}
      </article>

      <article className="card">
        <h4>{t("kitchen.recipes")}</h4>
        {kitchen.recipes.map((recipe) => (
          <div key={recipe.id} style={{ marginBottom: "1rem" }}>
            <p>
              <strong>{recipe.name}</strong> → {recipe.outputQuantity} {recipe.outputUnit} ({recipe.outputLabel})
            </p>
            <ul>
              {recipe.lines.map((line) => (
                <li key={`${recipe.id}-${line.itemSlug}`}>
                  {line.quantity} {line.unit} — {itemNames[line.itemSlug] || line.itemSlug}
                </li>
              ))}
            </ul>
            <p className="kpi-label">
              {t("kitchen.maxBatches", {
                count: kitchen.maxPerRecipe.find((m) => m.recipeSlug === recipe.slug)?.maxBatches ?? 0
              })}
            </p>
            <label className="mockup-field">
              <span>{t("kitchen.batches")}</span>
              <input
                type="number"
                min="0"
                step="1"
                value={plan.find((p) => p.recipeSlug === recipe.slug)?.batches ?? 0}
                onChange={(e) => dakinisUpdatePlanBatch(recipe.slug, e.target.value)}
              />
            </label>
            {Number(plan.find((p) => p.recipeSlug === recipe.slug)?.batches) > 0 ? (
              <label className="mockup-field">
                <span>{t("kitchen.actualOutput", "Salieron")}</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  placeholder={String(Number(recipe.outputQuantity) * Number(plan.find((p) => p.recipeSlug === recipe.slug)?.batches || 0))}
                  value={actualBySlug?.[recipe.slug] ?? ""}
                  onChange={(event) => dakinisSetActualOutput?.(recipe.slug, event.target.value)}
                />
              </label>
            ) : null}
          </div>
        ))}
        <ProductionAvailability t={t} kitchen={kitchen} plan={plan} itemNames={itemNames} />
        <div className="tenant-action-row">
          <button type="button" className="btn btn-outline tenant-touch-btn" disabled={busy} onClick={dakinisRunSimulate}>
            {t("kitchen.simulate")}
          </button>
          <button
            type="button"
            className="btn tenant-touch-btn"
            disabled={busy || !apiSession?.token || !dakinisProductionAllowed(kitchen, plan)}
            onClick={dakinisApplyProduction}
          >
            {t("kitchen.registerProduction")}
          </button>
        </div>
        {simulation ? (
          <div style={{ marginTop: "0.75rem" }}>
            {simulation.validation?.ok ? (
              <p className="lead" style={{ color: "var(--dakinis-success)" }}>
                {t("kitchen.planOk")}{" "}
                {simulation.outputs?.map((o) => `${o.totalOutput} ${o.outputLabel}`).join(" · ")}
              </p>
            ) : (
              <ul>
                {simulation.validation?.shortages?.map((s) => (
                  <li key={s.itemSlug} style={{ color: "var(--dakinis-warning)" }}>
                    {t("kitchen.shortage", {
                      item: itemNames[s.itemSlug] || s.itemSlug,
                      needed: s.needed,
                      available: s.available
                    })}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null}
      </article>
    </div>
  );
}

function dakinisIntegrityLine(t, issue) {
  if (issue.code === "dish_without_recipe") return t("kitchen.integrityDish", { name: issue.name });
  if (issue.code === "unknown_recipe") return t("kitchen.integrityUnknown", { name: issue.name });
  if (issue.code === "yield_check" || issue.code === "batch_sold_as_plate") {
    return t("kitchen.integrityBatch", {
      name: issue.name,
      recipe: issue.recipeName,
      output: `${issue.outputQuantity} ${issue.outputUnit || ""}`.trim()
    });
  }
  if (issue.code === "ingredient_without_cost") {
    return t("kitchen.integrityCost", { name: issue.name, item: issue.itemName });
  }
  if (issue.code === "stock_not_initialized") return t("kitchen.integrityStock", { name: issue.name });
  return issue.code;
}

function dakinisIntegrityHref(issue) {
  if (issue.code === "stock_not_initialized" && issue.slug) return `#stock-${issue.slug}`;
  if (issue.code === "ingredient_without_cost" && issue.itemSlug) return `#stock-${issue.itemSlug}`;
  return "/sistema/restaurante?task=config&sub=carta";
}

function dakinisIntegritySeverity(t, severity) {
  if (severity === "high") return t("kitchen.integrityHigh");
  if (severity === "low") return t("kitchen.integrityLow");
  if (severity === "warning") return t("kitchen.integrityWarning");
  return t("kitchen.integrityMedium");
}

function InventoryIntegrity({ t, integrity }) {
  if (!integrity) return null;
  const issues = Array.isArray(integrity.issues) ? integrity.issues : [];
  if (!issues.length) {
    return <p className="kpi-label">{t("kitchen.integrityOk")}</p>;
  }
  return (
    <div style={{ marginBottom: "0.75rem" }}>
      <p className="kpi-label">{t("kitchen.integrityTitle")}</p>
      <ul className="kpi-label">
        {issues.map((issue, index) => (
          <li key={`${issue.code}-${issue.name}-${index}`}>
            {issue.severity ? `${dakinisIntegritySeverity(t, issue.severity)} · ` : ""}
            <a href={dakinisIntegrityHref(issue)}>{dakinisIntegrityLine(t, issue)}</a>
          </li>
        ))}
      </ul>
    </div>
  );
}

function dakinisMovementReasonLabel(t, reason) {
  const key = {
    venta: "kitchen.reasonSale",
    merma: "kitchen.reasonWaste",
    "salida-manual": "kitchen.reasonOut",
    "entrada-manual": "kitchen.reasonIn",
    "salida-escaneo": "kitchen.reasonScanOut",
    "entrada-escaneo": "kitchen.reasonScanIn",
    "venta-anulada": "kitchen.reasonVoid",
    compra: "kitchen.reasonPurchase",
    "coste-inicial": "kitchen.reasonOpeningCost",
    "coste-manual": "kitchen.reasonManualCost"
  }[reason];
  return key ? t(key) : reason || t("kitchen.reasonNone");
}

function dakinisStockBySlug(kitchen) {
  const stock = {};
  for (const item of kitchen?.items || []) stock[item.slug] = item.quantity;
  return stock;
}

function dakinisProductionAllowed(kitchen, plan) {
  const active = (plan || []).filter((row) => Number(row.batches) > 0);
  if (!active.length || !kitchen?.recipes) return false;
  return dakinisRestaurantValidatePlan(active, kitchen.recipes, dakinisStockBySlug(kitchen)).ok;
}

function dakinisResultingStock(pending, qty, direction) {
  const current = Number(pending?.quantity);
  const amount = Number(qty);
  if (!Number.isFinite(current) || !Number.isFinite(amount)) return "Datos no disponibles";
  const next = direction === "out" ? current - amount : current + amount;
  if (next < 0) return "Insuficiente";
  return `${next} ${pending.unit || ""}`.trim();
}

function dakinisScanBlocked(pending, qty, direction) {
  return direction === "out" && dakinisResultingStock(pending, qty, direction) === "Insuficiente";
}

function dakinisStockLabel(item) {
  if (item?.quantity == null || item.quantity === "") return "Sin registro";
  const qty = Number(item.quantity);
  if (!Number.isFinite(qty)) return "Sin registro";
  const text = dakinisFormatQty(qty, item.unit);
  const min = Number(item.minQuantity);
  if (Number.isFinite(min) && qty < min) return `${text} · por debajo del mínimo`;
  if (qty === 0) return `${text} · stock real`;
  return text;
}

function dakinisStockTone(item) {
  const qty = Number(item?.quantity);
  const min = Number(item?.minQuantity);
  if (Number.isFinite(qty) && Number.isFinite(min) && qty < min) return { color: "var(--dakinis-warning)" };
  return undefined;
}

function dakinisProductionCostLabel(t, kitchen, active, itemNames) {
  const costs = Object.create(null);
  for (const item of kitchen?.items || []) {
    const n = dakinisStockUnitCostNumber(item?.unitCost);
    if (item?.slug && n != null) costs[item.slug] = n;
  }
  const estimate = dakinisRestaurantPlanCost(active, kitchen.recipes || [], costs);
  if (!estimate.lines.length) return null;
  if (!estimate.ok) {
    const names = estimate.missing.map((slug) => itemNames[slug] || slug).join(", ");
    return t("kitchen.estimatedCostMissing", { items: names });
  }
  const amount = estimate.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return t("kitchen.estimatedCost", { amount });
}

function ProductionAvailability({ t, kitchen, plan, itemNames }) {
  const active = (plan || []).filter((row) => Number(row.batches) > 0);
  if (!active.length || !kitchen?.recipes) return null;
  const validation = dakinisRestaurantValidatePlan(active, kitchen.recipes, dakinisStockBySlug(kitchen));
  const rows = Object.entries(validation.needed || {}).map(([slug, needed]) => {
    const available = Number(dakinisStockBySlug(kitchen)[slug] ?? 0);
    return { slug, needed, available, ok: available + 1e-6 >= needed };
  });
  const costLabel = dakinisProductionCostLabel(t, kitchen, active, itemNames);
  return (
    <div style={{ margin: "0.5rem 0 0.75rem" }}>
      <p className="kpi-label" style={{ marginTop: 0 }}>
        {validation.ok
          ? "Hay stock para estas tandas."
          : "No se puede registrar la producción: falta stock. No hay una autorización de producción excepcional."}
      </p>
      {costLabel ? <p className="kpi-label">{costLabel}</p> : null}
      <table className="mockup-table">
        <thead>
          <tr>
            <th>Ingrediente</th>
            <th>Disponible</th>
            <th>Necesario</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.slug}>
              <td>{itemNames[row.slug] || row.slug}</td>
              <td>{row.available}</td>
              <td>{row.needed}</td>
              <td>{row.ok ? "Suficiente" : "Insuficiente"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RestaurantStockProductionHistory({ t, kitchen, dateLocale }) {
  if (!kitchen.productionHistory?.length) return null;

  return (
    <article className="card" style={{ marginTop: "1rem" }}>
      <h4>{t("kitchen.lastProductions")}</h4>
      <ul>
        {kitchen.productionHistory.map((b) => (
          <li key={b.id}>
            <strong>{b.label}</strong> — {new Date(b.createdAt).toLocaleString(dateLocale)}
            {b.outputs?.map((o) => (
              <span key={o.recipeSlug}>
                {" "}
                ·{" "}
                {o.actualOutput == null
                  ? `${o.totalOutput} ${o.outputLabel}`
                  : `${o.actualOutput} de ${o.totalOutput} ${o.outputLabel}${
                      Number(o.shortfall) > 0 ? ` (${o.shortfall} de menos)` : ""
                    }`}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </article>
  );
}

export function RestaurantStockAllergenSection({ apiSession, fetchOpts, kitchen, reload, busy, setBusy, setError }) {
  return (
    <RestaurantAllergenPanel
      apiSession={apiSession}
      fetchOpts={fetchOpts}
      profile={kitchen.profile}
      onSaved={reload}
      busy={busy}
      setBusy={setBusy}
      setError={setError}
    />
  );
}

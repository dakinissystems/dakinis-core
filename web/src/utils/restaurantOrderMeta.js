import {
  DAKINIS_RESTAURANT_CHANNEL_IDS,
  dakinisDayCloseFigures,
  dakinisNormalizeRestaurantChannel,
  dakinisNormalizeRestaurantPayment
} from "@dakinis/shared/catalog/restaurant-kitchen.js";

const CHANNEL_I18N = {
  salon: "fermina.channelSalon",
  takeaway: "fermina.channelTakeaway",
  delivery: "fermina.channelDelivery",
  glovo: "fermina.channelGlovo",
  uber: "fermina.channelUber"
};

const PAYMENT_I18N = {
  efectivo: "fermina.paymentCash",
  tarjeta: "fermina.paymentCard"
};

export function dakinisRestaurantChannelLabel(channel, t) {
  const id = dakinisNormalizeRestaurantChannel(channel);
  const key = CHANNEL_I18N[id];
  return key ? t(key) : id;
}

export function dakinisRestaurantPaymentLabel(payment, t) {
  const id = dakinisNormalizeRestaurantPayment(payment);
  const key = PAYMENT_I18N[id];
  return key ? t(key) : id;
}

function dakinisRestaurantIsAppChannel(channelId) {
  const id = dakinisNormalizeRestaurantChannel(channelId);
  return id === "glovo" || id === "uber";
}

const RESTAURANT_CHANNEL_IDS = DAKINIS_RESTAURANT_CHANNEL_IDS ?? [
  "salon",
  "takeaway",
  "delivery",
  "glovo",
  "uber"
];

export const DAKINIS_RESTAURANT_LOCAL_CHANNEL_IDS = RESTAURANT_CHANNEL_IDS.filter(
  (id) => !dakinisRestaurantIsAppChannel(id)
);

export const DAKINIS_RESTAURANT_APP_CHANNEL_IDS = RESTAURANT_CHANNEL_IDS.filter((id) =>
  dakinisRestaurantIsAppChannel(id)
);

/** Totales de cierre: comandas entregadas creadas en el día de calendario local. */
export function dakinisRestaurantDayCloseSummary(orders, t, now = new Date()) {
  const figures = dakinisDayCloseFigures(orders, now);
  return {
    ...figures,
    byPayment: figures.byPayment.map((row) => ({
      ...row,
      label: dakinisRestaurantPaymentLabel(row.id, t)
    })),
    byChannel: figures.byChannel.map((row) => ({
      ...row,
      label: dakinisRestaurantChannelLabel(row.id, t)
    }))
  };
}

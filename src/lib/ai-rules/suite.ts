export const stages = [
  "New",
  "Interested",
  "Qualified",
  "Quote requested",
  "Quoted",
  "Negotiating",
  "Won",
  "Lost",
];
export const reasons = [
  "Price",
  "Shipping",
  "Payment",
  "Trust",
  "Unavailable",
  "No response",
  "Other",
];
export function assess(text: string, reply: string, focused: boolean) {
  const signals = [
    [
      "Price",
      /\b(expensive|discount|cheaper|last price|too much|cher|réduction|caro|punguzo)\b|غالي|خصم|qaali/i,
    ],
    [
      "Shipping",
      /shipping|freight|delivery|livraison|port of|الشحن|usafirishaji|frete|rarista/i,
    ],
    [
      "Payment",
      /payment|deposit|escrow|paiement|pagamento|malipo|lacag|الدفع/i,
    ],
    [
      "Trust",
      /scam|trust|proof|verify|fraud|arnaque|preuve|احتيال|uthibitisho/i,
    ],
  ] as const;
  const topics = signals.filter(([, r]) => r.test(text)).map(([s]) => s);
  const quote =
    /quote|quotation|invoice|devis|facture|orçamento|عرض سعر|ankara/i.test(
      text,
    );
  const ready =
    /ready to buy|want to buy|prêt à acheter|أريد شراء|quero comprar|nataka kununua/i.test(
      text,
    );
  const budget = /budget|[$€]\s*\d|usd\s*\d|\d\s*usd|ميزاني/i.test(text);
  const stop =
    /\b(stop|unsubscribe|do not contact|don't contact|not interested|désabonner)\b|توقف/i.test(
      text,
    );
  const score =
    stop || !text.trim()
      ? 0
      : Math.min(
          100,
          Number(focused) * 15 +
            Number(budget) * 20 +
            Number(ready) * 50 +
            Number(quote) * 40 +
            topics.length * 10 +
            Number(/price|prix|how much|سعر|preço|bei/i.test(text)) * 10,
        );
  const flags: string[] = [];
  if (reply.length > 420) flags.push("Long reply");
  if ((reply.match(/[?؟]/g) || []).length > 1) flags.push("Multiple questions");
  if (/stock (number|no|code)/i.test(reply)) flags.push("Check stock request");
  if (/price|how much|prix|سعر|preço|bei/i.test(text) && !/\d/.test(reply))
    flags.push("Check price answer");
  return {
    score,
    topics,
    stop,
    flags,
    quality: reply ? Math.max(0, 100 - flags.length * 25) : null,
    stage: quote
      ? "Quote requested"
      : topics.includes("Price")
        ? "Negotiating"
        : score >= 45
          ? "Qualified"
          : score
            ? "Interested"
            : "New",
    next: stop
      ? "Review contact preference"
      : quote
        ? "Prepare a quote"
        : topics.includes("Trust")
          ? "Offer exact inspection evidence"
          : topics.includes("Shipping")
            ? "Check destination and forwarder"
            : topics.includes("Payment")
              ? "Review payment policy with staff"
              : focused
                ? "Check availability and price"
                : "Match model and budget",
  };
}
export function offerPrice(price: number, discount: number) {
  if (
    !Number.isFinite(price) ||
    price <= 0 ||
    !Number.isFinite(discount) ||
    discount < 0 ||
    discount >= price ||
    Math.round(discount * 100) / 100 !== discount
  )
    throw Error("Invalid price or discount");
  return Math.round((price - discount) * 100) / 100;
}
export function watchDrop(original: number, current: number, status: string) {
  return status === "available" && current > 0 && current < original;
}
export function reportSettings(
  env: Record<string, string | undefined>,
  now: Date,
) {
  const to = env.SC_OWNER_NUMBER || "",
    name = env.SC_OWNER_TEMPLATE || "",
    hour = env.SC_OWNER_UTC_HOUR || "12",
    language = env.SC_OWNER_LANGUAGE || "en_US";
  if (
    env.SC_OWNER_REPORT !== "enabled" ||
    !/^[1-9]\d{7,14}$/.test(to) ||
    !/^[a-z0-9_]{1,100}$/.test(name) ||
    !/^[a-z]{2,3}(_[A-Z]{2})?$/.test(language) ||
    !/^(?:[01]?\d|2[0-3])$/.test(hour) ||
    now.getUTCHours() !== Number(hour)
  )
    return null;
  return { to, name, language, day: now.toISOString().slice(0, 10) };
}

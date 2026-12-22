import { inspectTurn, shortPrice } from "./turn-review";
import type { AiCar } from "../ai-catalog";
import type { BusinessPolicy } from "../business-policy";
export function simulate(cars: AiCar[], policy: BusinessPolicy) {
  const failures: string[] = [];
  let total = 0;
  for (const c of cars.filter((v) => v.price_usd).slice(0, 60)) {
    const test = (
      text: string,
      expected: string,
      lang = "en",
      vehicleId = c.id,
    ) => {
      total++;
      const issues = inspectTurn(
        { text, vehicleId, lang },
        "Price?",
        [c],
        c.id,
        policy,
      ).issues;
      if (expected ? !issues.includes(expected) : !text || issues.length)
        failures.push(
          [
            c.stock_no,
            lang,
            expected || "clean",
            issues.join(",") || "no flags",
          ].join(" · "),
        );
    };
    for (const lang of ["en", "ar", "fr", "so", "zh"])
      test(shortPrice(c, lang), "", lang);
    test("Send your stock number", "stock_request");
    test("Payment confirmed", "payment_or_reservation");
    test("Reserved for you", "payment_or_reservation");
    test("Here it is", "unit_unavailable", "en", -1);
  }
  return { total, failures };
}

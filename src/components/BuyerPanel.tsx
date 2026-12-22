"use client";
import { useState, useEffect } from "react";
import { watchDrop } from "../lib/ai-rules/suite";
import { waLink } from "../lib/site";
const words = {
  en: [
    "Watch price on this device",
    "Stop watching",
    "Price dropped from",
    "Video",
    "Inspection",
    "Please confirm price and availability for",
  ],
  fr: [
    "Suivre le prix sur cet appareil",
    "Arrêter le suivi",
    "Ancien prix",
    "Vidéo",
    "Inspection",
    "Veuillez confirmer le prix et la disponibilité de",
  ],
  ar: [
    "تابع السعر على هذا الجهاز",
    "إيقاف المتابعة",
    "السعر السابق",
    "فيديو",
    "الفحص",
    "يرجى تأكيد السعر والتوفر للمركبة",
  ],
  pt: [
    "Acompanhar preço neste dispositivo",
    "Parar de acompanhar",
    "Preço anterior",
    "Vídeo",
    "Inspeção",
    "Confirme o preço e a disponibilidade de",
  ],
  so: [
    "La soco qiimaha qalabkan",
    "Jooji",
    "Qiimihii hore",
    "Muuqaal",
    "Kormeer",
    "Fadlan ii xaqiiji qiimaha iyo helitaanka",
  ],
  sw: [
    "Fuatilia bei kwenye kifaa hiki",
    "Acha kufuatilia",
    "Bei ya awali",
    "Video",
    "Ukaguzi",
    "Tafadhali thibitisha bei na upatikanaji wa",
  ],
};
export default function BuyerPanel({
  stock,
  price,
  video,
  inspection,
}: {
  stock: string;
  price: number;
  video?: string;
  inspection?: string;
}) {
  const [lang, setLang] = useState<keyof typeof words>("en"),
    [original, set] = useState(0),
    [error, fail] = useState(false);
  const key = "sc.watch." + stock;
  useEffect(() => {
    try {
      set(Number(localStorage.getItem(key)));
      const l =
        localStorage.getItem("sc.buyer.lang") || navigator.language.slice(0, 2);
      if (Object.hasOwn(words, l)) setLang(l as keyof typeof words);
    } catch {
      fail(true);
    }
  }, [key]);
  const w = words[lang];
  return (
    <div
      dir={lang === "ar" ? "rtl" : "ltr"}
      style={{
        padding: "12px 0",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 12,
      }}
    >
      <select
        aria-label="Enquiry language"
        value={lang}
        onChange={(e) => {
          setLang(e.target.value as keyof typeof words);
          try {
            localStorage.setItem("sc.buyer.lang", e.target.value);
          } catch {}
        }}
      >
        {[
          "English",
          "Français",
          "العربية",
          "Português",
          "Soomaali",
          "Kiswahili",
        ].map((name, i) => (
          <option key={name} value={Object.keys(words)[i]}>
            {name}
          </option>
        ))}
      </select>
      {watchDrop(original, price, "available") && (
        <strong role="status">
          {w[2]} USD {original} → USD {price}
        </strong>
      )}
      {price > 0 && !error && (
        <button
          type="button"
          onClick={() => {
            try {
              if (original) localStorage.removeItem(key);
              else localStorage.setItem(key, String(price));
              set(original ? 0 : price);
            } catch {
              fail(true);
            }
          }}
        >
          {w[original ? 1 : 0]}
        </button>
      )}
      {video && (
        <a rel="noreferrer" target="_blank" href={video}>
          {w[3]}
        </a>
      )}
      {inspection && (
        <a rel="noreferrer" target="_blank" href={inspection}>
          {w[4]}
        </a>
      )}
      <a href={waLink(w[5] + " " + stock)}>
        {w[5]} {stock} ↗ WhatsApp
      </a>
    </div>
  );
}

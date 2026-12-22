import { notFound, redirect } from "next/navigation";
import { offer } from "../../../lib/sales-suite";
import { waLink } from "../../../lib/site";
import { db } from "../../../lib/db";
import { whatsappPhotosForVehicle } from "../../../lib/exact-photos";
import Print from "./Print";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Sky Cars quotation",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default async function Page({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const o = await offer(token);
  if (!o) notFound();
  async function accept() {
    "use server";
    const current = await offer(token);
    if (current?.active && !current.accepted)
      await db().execute(
        `UPDATE sc_offers o JOIN vehicles v ON v.id=o.vehicle_id SET o.accepted=NOW() WHERE o.token=? AND o.expires>NOW() AND o.accepted IS NULL AND o.revoked IS NULL AND v.status='available' AND v.price_usd=? AND v.stock_no=?`,
        [token, current.data.list, current.data.stock],
      );
    redirect("/offer/" + token);
  }
  const d = o.data;
  const photos = o.active ? await whatsappPhotosForVehicle(o.vehicle_id) : [];
  return (
    <main
      style={{
        maxWidth: 780,
        margin: "36px auto",
        padding: 28,
        background: "white",
        color: "#132e43",
        borderTop: "6px solid #ecb738",
      }}
    >
      <style>
        {
          "@media print{header,footer,nav,.noPrint{display:none!important}main{box-shadow:none!important}}"
        }
      </style>
      <strong>SKY CARS MOTORCYCLES · SKYSHCARS.COM</strong>
      <h1>Quotation SC-{o.id}</h1>
      <p>
        Issued {new Date(o.created).toUTCString()} · Expires{" "}
        {new Date(o.expires).toUTCString()}
      </p>
      {!o.active ? (
        <h2>This quotation is no longer current. Request a new price.</h2>
      ) : (
        <>
          <h2>
            {d.title} · {d.stock}
          </h2>
          <p>{d.specs.join(" · ")}</p>
          {photos.map((p) => (
            <img
              key={p.id}
              alt={d.title}
              src={p.url}
              style={{
                width: "32%",
                marginRight: "1%",
                aspectRatio: "4/3",
                objectFit: "contain",
              }}
            />
          ))}
          <h2>Vehicle price · USD {d.price.toLocaleString("en-US")}</h2>
          {d.price < d.list && (
            <p>
              List price USD {d.list} · Approved discount USD{" "}
              {(d.list - d.price).toFixed(2)}
            </p>
          )}
          <p>
            {d.shipping} Freight, duties and local charges are excluded from the
            vehicle price.
          </p>
          <p>{d.payment}</p>
          <p>
            Acceptance records interest only. Availability requires staff
            confirmation. No reservation or payment is made.
          </p>
          {o.accepted ? (
            <strong>Interest recorded</strong>
          ) : (
            <form action={accept} className="noPrint">
              <button className="btn">
                Accept quote and request confirmation
              </button>
            </form>
          )}
          <Print />
        </>
      )}
      <a href={waLink("Please review quotation SC-" + o.id)} rel="noreferrer">
        Contact Sky Cars on WhatsApp
      </a>
    </main>
  );
}

import type {Metadata} from 'next';

export const metadata:Metadata={title:'Terms | Sky Cars',description:'Sky Cars terms and conditions information.'};

export default function Terms(){
  return <main className="wrap pageTerms theme-editorial">
    <section className="editorialHero"><span className="eyebrow">LEGAL</span><h1>Terms &amp; Conditions</h1><p>Important information about vehicle listings, quotations and export coordination.</p></section>
    <article className="card legalNote">
      <h2>Vehicle information</h2>
      <p>We aim to show accurate vehicle descriptions, prices, stock numbers and photos. Availability, mileage, specifications and condition must be reconfirmed before payment because inventory can change. A representative image is never a guarantee that it shows the exact stock unit.</p>
      <h2>Prices and quotations</h2>
      <p>Vehicle prices are shown in US dollars unless stated otherwise. Shipping figures are indicative ranges and are not final quotations. The final amount depends on the exact vehicle, destination, shipping method, inspections, documentation, currency and timing. We do not promise a delivery date until the relevant arrangements are confirmed in writing.</p>
      <h2>Payments</h2>
      <p>Do not send card, bank or payment-account details through WhatsApp, Messenger or this website. Payment instructions must be independently confirmed with the Sky Cars team through an approved channel. The sales assistant does not request payments, provide bank details or guarantee transactions.</p>
      <h2>Shipping and destination requirements</h2>
      <p>Customers are responsible for confirming that the selected vehicle can legally be imported and registered in the destination country. Import duties, taxes, inspection requirements and destination charges are separate unless a written agreement says otherwise.</p>
      <h2>Acceptable use</h2>
      <p>Do not misuse the website, attempt unauthorized access, interfere with other customers, submit fraudulent enquiries or send payment credentials through chat. We may restrict access or decline an enquiry where necessary.</p>
      <p className="muted">These operational terms should be reviewed by a qualified lawyer for the countries where Sky Cars operates before being treated as a complete commercial agreement.</p>
    </article>
  </main>;
}

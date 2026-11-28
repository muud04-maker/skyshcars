import type {Metadata} from 'next';

export const metadata:Metadata={title:'Privacy | Sky Cars',description:'Sky Cars privacy information.'};

export default function Privacy(){
  return <main className="wrap pagePrivacy theme-editorial">
    <section className="editorialHero"><span className="eyebrow">LEGAL</span><h1>Privacy</h1><p>How Sky Cars handles customer messages and website visitor information.</p></section>
    <article className="card legalNote">
      <h2>Website visitor analytics</h2>
      <p>We use privacy-conscious first-party analytics to understand how the website is used. It records an anonymous browser identifier, visit session, estimated country, device/browser type, referring website and the public pages, vehicles, WhatsApp-button clicks or quote actions used. We do not store your name, email address, phone number or message contents in visitor analytics. If the hosting network does not provide a country header, the server may ask an IP geolocation service for the country during that request; the raw IP address is not saved in the analytics database. Anonymous analytics events are retained for no more than 180 days.</p>
      <h2>Customer messages and accounts</h2>
      <p>When you contact us on WhatsApp, Messenger, through a quote form or create an account, we store the details needed to answer you, prepare a quote, arrange shipping and maintain your sales history. We may use approved sales information to help our AI assistant answer accurately. Private account, payment-card or banking credentials should never be sent in chat.</p>
      <h2>Your choices</h2>
      <p>You may ask us to review, correct or remove your customer-account information by contacting the Sky Cars team. Browser privacy controls can remove the anonymous visitor identifier, which resets the analytics link to your future visits.</p>
      <p className="muted">This is practical operational privacy information, not legal advice. The business owner should have a lawyer review the final policy for the countries where Sky Cars operates before relying on it as a formal compliance document.</p>
    </article>
  </main>;
}

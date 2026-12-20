'use client';

import { useEffect, useRef, useState } from 'react';
import { Bot, MessageCircle, Send, UserRound, X } from 'lucide-react';
import './website-chat.css';

type ChatMessage = { id: number; sender: string; direction: string; message_type: string; body: string; media_url?: string | null; created_at: string };
const stamp = (value: string) => value ? new Date(String(value).replace(' ', 'T')).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

function createToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export default function WebsiteChat() {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [text, setText] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [country, setCountry] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  async function load(currentToken: string) {
    const response = await fetch('/api/chat/website?token=' + encodeURIComponent(currentToken), { cache: 'no-store' });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(json.error || 'Unable to load messages');
    setMessages(Array.isArray(json.messages) ? json.messages : []);
    setCountry(json.country || '');
  }

  useEffect(() => {
    let current = '';
    try {
      current = localStorage.getItem('skycars_website_chat') || '';
      if (!/^[A-Za-z0-9_-]{24,120}$/.test(current)) {
        current = createToken();
        localStorage.setItem('skycars_website_chat', current);
      }
      setName(localStorage.getItem('skycars_chat_name') || '');
      setPhone(localStorage.getItem('skycars_chat_phone') || '');
    } catch {
      current = createToken();
    }
    setToken(current);
    void load(current).catch(() => {});
  }, []);

  useEffect(() => {
    if (!open || !token) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !busy) void load(token).catch(() => {});
    }, 10000);
    return () => window.clearInterval(timer);
  }, [open, token, busy]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, open]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !text.trim() || !token) return;
    const value = text.trim();
    setBusy(true); setError(''); setText('');
    try {
      try {
        localStorage.setItem('skycars_chat_name', name.trim());
        localStorage.setItem('skycars_chat_phone', phone.trim());
      } catch {}
      const response = await fetch('/api/chat/website', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, name, phone, message: value }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json.error || 'Message was not sent');
      setMessages(Array.isArray(json.messages) ? json.messages : []);
      setCountry(json.country || '');
    } catch (e: any) {
      setText(value);
      setError(e.message || 'Message was not sent');
    } finally { setBusy(false); }
  }

  return <div className={`websiteChat ${open ? 'open' : ''}`}>
    {open && <section className="websiteChatPanel" aria-label="Message Sky Cars">
      <header className="websiteChatHead">
        <div><span className="websiteChatAvatar"><MessageCircle size={19}/></span><div><b>Message Sky Cars</b><small>Sales AI · replies saved in your customer history</small></div></div>
        <button type="button" onClick={() => setOpen(false)} aria-label="Close chat"><X size={19}/></button>
      </header>
      <div className="websiteChatIntro">
        <div><label>Name<input value={name} onChange={e => setName(e.target.value)} placeholder="Your name" autoComplete="name"/></label><label>WhatsApp / phone<input value={phone} onChange={e => setPhone(e.target.value)} placeholder="+252..." autoComplete="tel"/></label></div>
        <small>{country && country !== 'Unknown' ? `Your location is recorded as ${country}. ` : ''}Add your phone for contact and country recognition. Identity is verified separately before any other channel history is linked.</small>
      </div>
      <div className="websiteChatMessages" ref={scrollRef}>
        {!messages.length && <div className="websiteChatEmpty"><Bot size={25}/><b>Tell us what vehicle you need</b><p>Brand, model, budget or destination. You can also paste a stock number.</p></div>}
        {messages.map(message => {
          const mine = message.sender === 'customer' || message.direction === 'inbound';
          return <article key={message.id} className={mine ? 'mine' : 'theirs'}>
            <small>{mine ? <UserRound size={11}/> : <Bot size={11}/>} {mine ? 'You' : message.sender === 'human' ? 'Sky Cars team' : 'Sales AI'} · {stamp(message.created_at)}</small>
            {message.message_type === 'image' && message.media_url && <img src={message.media_url} alt="Vehicle photo sent in chat" loading="lazy"/>}
            <p>{message.body || (message.message_type === 'image' ? '[Photo]' : '[' + message.message_type + ']')}</p>
          </article>;
        })}
        {busy && <article className="theirs"><small><Bot size={11}/> Sales AI</small><p>Thinking about your message…</p></article>}
      </div>
      {error && <p className="websiteChatError" role="alert">{error}</p>}
      <form className="websiteChatCompose" onSubmit={send}>
        <textarea value={text} onChange={e => setText(e.target.value)} maxLength={3000} placeholder="Write your message…" rows={2}/>
        <button type="submit" disabled={busy || !text.trim()} aria-label="Send message"><Send size={18}/></button>
      </form>
      <footer className="websiteChatFoot">Messages are stored securely for customer service. Never send bank passwords or verification codes.</footer>
    </section>}
    <button type="button" className="websiteChatLauncher" onClick={() => setOpen(value => !value)} aria-expanded={open} aria-label="Open message chat">
      {open ? <X size={20}/> : <MessageCircle size={21}/>}<span>{open ? 'Close' : 'Message us'}</span>
    </button>
  </div>;
}

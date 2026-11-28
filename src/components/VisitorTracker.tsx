'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

function randomId() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID().replace(/-/g, '');
  } catch {}
  const bytes = new Uint8Array(16);
  try {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`.padEnd(32, '0').slice(0, 32);
  }
}

function storedId(storage: Storage, key: string) {
  try {
    const current = storage.getItem(key);
    if (current) return current;
    const next = randomId();
    storage.setItem(key, next);
    return next;
  } catch {
    return randomId();
  }
}

export default function VisitorTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const lastKey = useRef('');

  useEffect(() => {
    if (!pathname || pathname.startsWith('/admin') || pathname.startsWith('/lab') || pathname.startsWith('/photo-lifecycle-test')) return;
    const intent: Record<string, string> = {};
    for (const key of ['q', 'brand', 'model', 'category', 'stock', 'vehicle', 'body', 'fuel', 'destination']) {
      const value = searchParams.get(key);
      if (value) intent[key] = value;
    }
    const key = `${pathname}?${JSON.stringify(intent)}`;
    if (key === lastKey.current) return;
    lastKey.current = key;
    const payload = JSON.stringify({
      visitor_id: storedId(window.localStorage, 'skycars_visitor'),
      session_id: storedId(window.sessionStorage, 'skycars_visit'),
      path: pathname,
      intent,
      referrer: document.referrer,
      locale: navigator.language || '',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
    });
    const timer = window.setTimeout(() => {
      fetch('/api/visitors/track', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [pathname, searchParams]);

  return null;
}

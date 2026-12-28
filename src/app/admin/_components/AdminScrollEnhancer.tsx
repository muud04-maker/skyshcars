'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

/** Adds always-reachable horizontal scroll controls for every admin table and page scroll buttons. */
export default function AdminScrollEnhancer() {
  const pathname = usePathname();
  useEffect(() => {
    const cleanups: (() => void)[] = [];
    const enhanced = new WeakSet<HTMLElement>();
    function enhance() {
      document.querySelectorAll<HTMLElement>('.adminPage .tableWrap').forEach((wrap) => {
        if (enhanced.has(wrap)) {
          (wrap as any)._adminScrollSync?.();
          return;
        }
        enhanced.add(wrap);
        wrap.tabIndex = 0;
        wrap.setAttribute('role', 'region');
        wrap.setAttribute('aria-label', 'Scrollable table — use left and right arrow keys');
        if (!wrap.dataset.adminScroll) wrap.dataset.adminScroll = '1';
        const bar = document.createElement('div');
        bar.className = 'adminScrollBar';
        bar.setAttribute('aria-label', 'Table horizontal scroll controls');
        bar.innerHTML = '<button type="button" data-act="left" aria-label="Scroll table left">◀ Left</button><span class="adminScrollPos" aria-live="polite">0%</span><button type="button" data-act="right" aria-label="Scroll table right">Right ▶</button><span class="adminScrollHint">Shift + wheel or touch also scrolls the table</span>';
        wrap.parentNode?.insertBefore(bar, wrap);
        const left = bar.querySelector<HTMLButtonElement>('[data-act="left"]')!;
        const right = bar.querySelector<HTMLButtonElement>('[data-act="right"]')!;
        const pos = bar.querySelector<HTMLElement>('.adminScrollPos')!;
        const step = () => Math.max(240, Math.round(wrap.clientWidth * 0.72));
        const sync = () => {
          const max = Math.max(0, wrap.scrollWidth - wrap.clientWidth);
          bar.hidden = max <= 4;
          left.disabled = wrap.scrollLeft <= 1;
          right.disabled = wrap.scrollLeft >= max - 1;
          // Nothing else mutations the DOM here. Writing the SAME textContent used to fire the
          // MutationObserver again immediately: enhance -> sync -> text node replaced -> observe -> ...
          // That froze long-table pages (Leads) with "Page Unresponsive". Only write a real change.
          const pct = max ? Math.round((wrap.scrollLeft / max) * 100) + '%' : '100%';
          if (pos.textContent !== pct) pos.textContent = pct;
        };
        (wrap as any)._adminScrollSync = sync;
        left.addEventListener('click', () => wrap.scrollBy({ left: -step(), behavior: 'smooth' }));
        right.addEventListener('click', () => wrap.scrollBy({ left: step(), behavior: 'smooth' }));
        wrap.addEventListener('scroll', sync, { passive: true });
        wrap.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowRight') { e.preventDefault(); wrap.scrollBy({ left: step(), behavior: 'smooth' }); }
          else if (e.key === 'ArrowLeft') { e.preventDefault(); wrap.scrollBy({ left: -step(), behavior: 'smooth' }); }
        });
        wrap.addEventListener('wheel', (e) => {
          if (!e.shiftKey) return;
          const amount = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
          if (!amount) return;
          e.preventDefault();
          wrap.scrollLeft += amount;
        }, { passive: false });
        let ro: ResizeObserver | null = null;
        if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(sync); ro.observe(wrap); }
        cleanups.push(() => { ro?.disconnect(); bar.remove(); });
        sync();
        window.setTimeout(sync, 250);
      });
      const anchor = document.querySelector('.adminPage');
      if (anchor && !document.getElementById('adminPageScrollButtons')) {
        const tools = document.createElement('div');
        tools.id = 'adminPageScrollButtons';
        tools.className = 'adminPageScrollButtons';
        tools.innerHTML = '<button type="button" data-act="top" aria-label="Scroll page to top">↑ Top</button><button type="button" data-act="bottom" aria-label="Scroll page to bottom">↓ Bottom</button>';
        document.body.appendChild(tools);
        tools.querySelector('[data-act="top"]')?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
        tools.querySelector('[data-act="bottom"]')?.addEventListener('click', () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }));
        cleanups.push(() => tools.remove());
      }
    }
    enhance();
    let frame = 0;
    const scheduleEnhance = () => { if (!frame) frame = window.requestAnimationFrame(() => { frame = 0; enhance(); }); };
    const mo = new MutationObserver(scheduleEnhance);
    const root = document.querySelector('.adminPage') || document.body;
    mo.observe(root, { childList: true, subtree: true });
    window.addEventListener('resize', enhance);
    return () => { mo.disconnect(); if (frame) window.cancelAnimationFrame(frame); window.removeEventListener('resize', enhance); cleanups.forEach((fn) => fn()); document.getElementById('adminPageScrollButtons')?.remove(); };
  }, [pathname]);
  return null;
}

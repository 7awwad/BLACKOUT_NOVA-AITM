'use client';
// One accessible dialog for every confirm and sheet (BO-11): focus moves inside, Tab stays
// inside, Escape and a click outside close it, the page behind is inert, and focus returns.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function Modal({ onClose, labelledBy, role = 'dialog', className = '', children }: {
  onClose: () => void; labelledBy: string; role?: 'dialog' | 'alertdialog'; className?: string; children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const el = document.createElement('div');
    el.className = 'modal-root';
    document.body.appendChild(el);
    setHost(el);
    return () => { el.remove(); };
  }, []);

  useEffect(() => {
    if (!host || !box.current) return;
    const before = document.activeElement as HTMLElement | null;
    const others = [...document.body.children].filter((c) => c !== host && !c.hasAttribute('inert')) as HTMLElement[];
    others.forEach((c) => c.setAttribute('inert', ''));
    const first = box.current.querySelector<HTMLElement>('[data-autofocus]') ?? box.current.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? box.current).focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return; }
      if (e.key !== 'Tab' || !box.current) return;
      const list = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!list.length) return;
      const [a, z] = [list[0], list[list.length - 1]];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      others.forEach((c) => c.removeAttribute('inert'));
      before?.focus?.();
    };
  }, [host]);

  if (!host) return null;
  return createPortal(
    <div className="scrim" onClick={() => close.current()}>
      <div ref={box} tabIndex={-1} className={`modal ${className}`} onClick={(e) => e.stopPropagation()} role={role} aria-modal="true" aria-labelledby={labelledBy}>
        {children}
      </div>
    </div>,
    host,
  );
}

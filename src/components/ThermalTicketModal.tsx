"use client";

import React, { useEffect } from "react";
import { Printer, X } from "lucide-react";
import { formatSoles } from "@/lib/finance-math";

export interface TicketPayload {
  title: string;
  ticketNumber: string;
  issuedAt: string;
  clientName: string;
  clientPhone?: string;
  items: Array<{
    name: string;
    detail?: string;
    amountCents: number;
  }>;
  subtotalCents: number;
  discountCents?: number;
  paidCents: number;
  balanceCents?: number;
  cardSurchargeCents?: number;
  cardSurchargePct?: number;
  paymentMethod?: string;
}

export function ThermalTicketModal({
  ticket,
  onClose,
}: {
  ticket: TicketPayload | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!ticket) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ticket, onClose]);

  if (!ticket) return null;

  return (
    <dialog
      open
      aria-modal="true"
      aria-labelledby="thermal-ticket-modal-title"
      className="fixed inset-0 z-50 m-0 h-full w-full max-h-none max-w-none bg-transparent flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <button
        type="button"
        aria-label="Cerrar fondo de vista previa"
        onClick={onClose}
        className="fixed inset-0 bg-ink/40 backdrop-blur-sm cursor-default"
      />
      <div className="relative z-10 bg-card border border-line rounded-t-3xl sm:rounded-3xl max-w-sm w-full p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-float animate-sheet-up sm:animate-modal-pop max-h-[90dvh] overflow-y-auto">
        <div className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto -mt-1" />
        <div className="flex items-center justify-between border-b border-line pb-3">
          <h3 id="thermal-ticket-modal-title" className="font-display text-xl font-normal text-ink">
            Vista Previa Ticket Térmico (80mm)
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar vista previa del ticket"
            className="min-h-11 min-w-11 flex items-center justify-center rounded-full bg-line text-sub hover:text-ink cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          id="thermal-ticket-print-area"
          className="bg-[#ffffff] text-[#1c1c1c] rounded-xl p-4 font-mono text-xs space-y-2.5"
        >
          <div className="text-center border-b border-dashed border-sub pb-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/belbrows-logo.jpg"
              alt="Bel Brows Centro Estética"
              width={640}
              height={421}
              className="w-32 h-auto mx-auto mb-1.5 object-contain grayscale contrast-125"
            />
            <div className="text-[10px]">Salón, Spa &amp; Micropigmentación</div>
            <div className="text-[11px] font-medium mt-1">{ticket.title}</div>
            <div className="text-sm font-medium tracking-wider">N° {ticket.ticketNumber}</div>
            <div className="text-[10px] text-faint">{ticket.issuedAt}</div>
          </div>

          <div className="text-[11px] space-y-0.5 border-b border-dashed border-sub pb-2">
            <div>
              <span className="font-medium">Clienta:</span> {ticket.clientName}
            </div>
            {ticket.clientPhone && (
              <div>
                <span className="font-medium">Celular:</span> {ticket.clientPhone}
              </div>
            )}
            {ticket.paymentMethod && (
              <div>
                <span className="font-medium">Método:</span> {ticket.paymentMethod.toUpperCase()}
              </div>
            )}
          </div>

          <div className="space-y-1.5 border-b border-dashed border-sub pb-2">
            {ticket.items.map((it, idx) => (
              <div key={idx} className="flex justify-between gap-2">
                <div>
                  <div className="font-medium">{it.name}</div>
                  {it.detail && <div className="text-[10px] text-faint">{it.detail}</div>}
                </div>
                <div className="font-medium whitespace-nowrap">{formatSoles(it.amountCents)}</div>
              </div>
            ))}
          </div>

          <div className="space-y-1 text-[11px]">
            <div className="flex justify-between">
              <span>Subtotal neto:</span>
              <span>{formatSoles(ticket.subtotalCents)}</span>
            </div>
            {Boolean(ticket.discountCents && ticket.discountCents > 0) && (
              <div className="flex justify-between">
                <span>Descuento:</span>
                <span>-{formatSoles(ticket.discountCents!)}</span>
              </div>
            )}
            <div className="flex justify-between font-medium">
              <span>Pagado (neto):</span>
              <span>{formatSoles(ticket.paidCents)}</span>
            </div>
            {Boolean(ticket.cardSurchargeCents && ticket.cardSurchargeCents > 0) && (
              <div className="flex justify-between">
                <span>
                  {ticket.cardSurchargePct
                    ? `Recargo Tarjeta (+${ticket.cardSurchargePct}%):`
                    : "Recargo Tarjeta:"}
                </span>
                <span>{formatSoles(ticket.cardSurchargeCents!)}</span>
              </div>
            )}
            {typeof ticket.balanceCents === "number" && (
              <div className="flex justify-between font-medium border-t border-dashed border-sub pt-1">
                <span>Saldo pendiente:</span>
                <span>{formatSoles(ticket.balanceCents)}</span>
              </div>
            )}
          </div>

          <div className="text-center text-[10px] text-faint pt-2 border-t border-dashed border-sub">
            Documento interno de atención · ¡Gracias por tu preferencia!
          </div>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="w-full py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-sm flex items-center justify-center gap-2 cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          <span>Imprimir Ticket</span>
        </button>
      </div>
    </dialog>
  );
}

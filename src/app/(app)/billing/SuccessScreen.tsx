"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { formatPaise } from "@/lib/money";
import type { BillDetail } from "@/modules/bills/types";
import { printBillAction } from "@/modules/printing/actions";
import { printReceiptHtml } from "@/modules/printing/print-client";

/**
 * Full-screen confirmation after a successful charge. With `autoPrint` the slip
 * prints by itself, once. Every print (automatic or from the Print button)
 * records one print on the server (the first is the original, later ones come
 * back marked REPRINT). After a print, New Bill is focused so Enter starts the
 * next customer; after a failure, Print is focused.
 */
export function SuccessScreen({
  bill,
  warning,
  autoPrint,
  onNewBill,
  onPrintEndedAfterClose,
}: {
  bill: BillDetail;
  /** Shown when the saved bill differs from what the screen displayed (an earlier attempt was replayed). */
  warning: string | null;
  autoPrint: boolean;
  onNewBill: () => void;
  /** A print ended after New Bill had already closed this screen. */
  onPrintEndedAfterClose: () => void;
}) {
  const printingRef = useRef(false);
  const [printing, setPrinting] = useState(false);
  const [printStatus, setPrintStatus] = useState<{ kind: "ok" | "error"; message: string } | null>(null);
  /** Set when a print ends: the button to focus once it is enabled again. */
  const [focusAfterPrint, setFocusAfterPrint] = useState<{ button: "print" | "newBill" } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const printButtonRef = useRef<HTMLButtonElement>(null);
  const newBillButtonRef = useRef<HTMLButtonElement>(null);
  const openedRef = useRef(false);
  const mountedRef = useRef(false);

  async function print() {
    if (printingRef.current) return;
    printingRef.current = true;
    setPrinting(true);
    setPrintStatus(null);
    let printed = false;
    try {
      const result = await printBillAction(bill.id);
      if (!result.ok) {
        setPrintStatus({ kind: "error", message: `Could not print: ${result.error.message}` });
        return;
      }
      await printReceiptHtml(result.data.html);
      printed = true;
      setPrintStatus({
        kind: "ok",
        message: result.data.isReprint ? "Reprint sent to the printer." : "Receipt sent to the printer.",
      });
    } catch {
      setPrintStatus({ kind: "error", message: "Printing failed. The bill is saved; press Print to try again." });
    } finally {
      printingRef.current = false;
      setPrinting(false);
      if (mountedRef.current) setFocusAfterPrint({ button: printed ? "newBill" : "print" });
      else onPrintEndedAfterClose();
    }
  }

  const onOpen = useEffectEvent(() => {
    if (!autoPrint) {
      printButtonRef.current?.focus();
      return;
    }
    // No button is focused while the slip prints, so a stray Enter does nothing.
    dialogRef.current?.focus();
    void print();
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    // The ref keeps React's development double effect from printing twice.
    if (openedRef.current) return;
    openedRef.current = true;
    onOpen();
  }, []);

  useEffect(() => {
    if (!focusAfterPrint) return;
    // The print dialog and its hidden frame take focus away from this window.
    window.focus();
    (focusAfterPrint.button === "newBill" ? newBillButtonRef : printButtonRef).current?.focus();
  }, [focusAfterPrint]);

  const change = bill.payment.method === "CASH" ? bill.payment.changePaise : null;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="success-title"
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-white p-4 outline-none"
    >
      <div className="flex w-full max-w-md flex-col items-center gap-4 text-center">
        <h2 id="success-title" className="text-xl font-semibold text-green-800">
          Bill saved
        </h2>
        <div>
          <p className="text-sm font-medium tracking-widest text-gray-600 uppercase">Token</p>
          <p data-testid="success-token" className="text-9xl leading-none font-black tabular-nums">
            {bill.tokenNumber}
          </p>
        </div>
        <dl className="grid w-full grid-cols-2 gap-x-4 gap-y-1 text-left text-base">
          <dt className="text-gray-600">Bill number</dt>
          <dd data-testid="success-bill-number" className="text-right font-medium tabular-nums">
            {bill.billNumberDisplay}
          </dd>
          <dt className="text-gray-600">Total</dt>
          <dd data-testid="success-total" className="text-right text-xl font-bold tabular-nums">
            {formatPaise(bill.totalPaise)}
          </dd>
          <dt className="text-gray-600">Paid by</dt>
          <dd className="text-right">{bill.payment.method === "CASH" ? "Cash" : "UPI"}</dd>
          {change !== null && (
            <>
              <dt className="text-gray-600">Change due</dt>
              <dd className="text-right font-semibold tabular-nums">{formatPaise(change)}</dd>
            </>
          )}
        </dl>
        {warning && (
          <p role="alert" className="w-full rounded border border-amber-300 bg-amber-50 p-3 text-left text-sm text-amber-900">
            {warning}
          </p>
        )}
        <div className="flex w-full gap-3">
          <button
            ref={printButtonRef}
            type="button"
            disabled={printing}
            onClick={print}
            className="min-h-14 flex-1 rounded-xl border-2 border-gray-900 px-4 text-lg font-bold text-gray-900 hover:bg-gray-100 disabled:opacity-60"
          >
            {printing ? "Printing…" : "Print"}
          </button>
          <button
            ref={newBillButtonRef}
            type="button"
            onClick={onNewBill}
            // A held key must not dismiss the screen before the change due has been read.
            onKeyDown={(e) => {
              if (e.repeat) e.preventDefault();
            }}
            className="min-h-14 flex-1 rounded-xl bg-gray-900 px-4 text-lg font-bold text-white hover:bg-gray-800"
          >
            New Bill
          </button>
        </div>
        <div role="status" aria-live="polite" className="min-h-6 text-sm">
          {printStatus && (
            <span className={printStatus.kind === "error" ? "text-red-700" : "text-gray-700"}>{printStatus.message}</span>
          )}
        </div>
      </div>
    </div>
  );
}

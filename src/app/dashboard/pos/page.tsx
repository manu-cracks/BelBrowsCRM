"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Barcode,
  Boxes,
  CheckCircle2,
  PackagePlus,
  Plus,
  Printer,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  X,
} from "lucide-react";
import { calculateCardSurchargeCents, formatSoles, solesToCents } from "@/lib/finance-math";
import { ToastBanner } from "@/components/ToastBanner";
import { getLimaNow } from "@/lib/lima-time";
import { ThermalTicketModal, type TicketPayload } from "@/components/ThermalTicketModal";
import type {
  PaymentMethod,
  ProductRecord,
  ProductUseType,
  SalonConfig,
  SpecialistRecord,
} from "@/lib/types";

interface CartItem {
  product: ProductRecord;
  quantity: number;
  specialistId: string;
}

export default function PosPage() {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [specialists, setSpecialists] = useState<SpecialistRecord[]>([]);
  const [sales, setSales] = useState<any[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [salonConfig, setSalonConfig] = useState<SalonConfig | null>(null);
  const [tab, setTab] = useState<"pos" | "inventario" | "kardex">("pos");
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Escáner continuo + Carrito POS
  const [barcodeInput, setBarcodeInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [clientName, setClientName] = useState("Clienta Mostrador");
  const [discountSoles, setDiscountSoles] = useState("0");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("efectivo");
  const [mixCash, setMixCash] = useState("0");
  const [mixYape, setMixYape] = useState("0");
  const [mixCard, setMixCard] = useState("0");
  const [ticketModal, setTicketModal] = useState<TicketPayload | null>(null);

  // Modales Inventario
  const [showShoppingList, setShowShoppingList] = useState(false);
  const [consumptionProd, setConsumptionProd] = useState<ProductRecord | null>(null);
  const [consQty, setConsQty] = useState("1");
  const [consSpecId, setConsSpecId] = useState("");
  const [consArea, setConsArea] = useState("Cabina Pestañas / Spa");
  const [consNotes, setConsNotes] = useState("");

  const [stockProd, setStockProd] = useState<ProductRecord | null>(null);
  const [stockQty, setStockQty] = useState("5");
  const [stockNotes, setStockNotes] = useState("Ingreso por compra / reposición");

  const [showNewProd, setShowNewProd] = useState(false);
  const [newProdName, setNewProdName] = useState("");
  const [newProdBarcode, setNewProdBarcode] = useState("");
  const [newProdCategory, setNewProdCategory] = useState("Pestañas");
  const [newProdUseType, setNewProdUseType] = useState<ProductUseType>("venta");
  const [newProdPrice, setNewProdPrice] = useState("0");
  const [newProdComm, setNewProdComm] = useState("0");
  const [newProdStock, setNewProdStock] = useState("0");
  const [newProdMinStock, setNewProdMinStock] = useState("2");

  const bufferRef = useRef("");
  const lastKeyRef = useRef(0);

  const loadPos = useCallback(async () => {
    const today = getLimaNow().dateStr;
    const [posRes, catRes] = await Promise.all([
      fetch(`/api/pos?date=${today}`, { cache: "no-store" }),
      fetch("/api/catalogs", { cache: "no-store" }),
    ]);
    if (posRes.ok) {
      const d = (await posRes.json()) as any;
      setProducts(d.products || []);
      setSales(d.sales || []);
      setMovements(d.movements || []);
    }
    if (catRes.ok) {
      const c = (await catRes.json()) as any;
      setSpecialists(c.specialists || []);
      setSalonConfig(c.salonConfig || null);
      if (c.specialists?.length > 0 && !consSpecId) {
        setConsSpecId(c.specialists[0].id);
      }
    }
  }, [consSpecId]);

  useEffect(() => {
    loadPos();
  }, [loadPos]);

  const addProductToCart = useCallback(
    (prod: ProductRecord) => {
      if (prod.use_type === "consumo_interno") {
        setFeedback({
          type: "err",
          text: `"${prod.name}" es insumo interno. Regístralo en Consumo Interno.`,
        });
        return;
      }
      if (prod.stock <= 0) {
        setFeedback({ type: "err", text: `"${prod.name}" no tiene stock disponible.` });
        return;
      }
      setCart((prev) => {
        const idx = prev.findIndex((c) => c.product.id === prod.id);
        if (idx >= 0) {
          const nextQty = Math.min(prod.stock, prev[idx].quantity + 1);
          return prev.map((c, i) => (i === idx ? { ...c, quantity: nextQty } : c));
        }
        return [
          ...prev,
          { product: prod, quantity: 1, specialistId: specialists[0]?.id || "" },
        ];
      });
    },
    [specialists]
  );

  // Listener global de lector de código de barras en pestaña POS
  useEffect(() => {
    if (tab !== "pos") return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const now = Date.now();
      if (now - lastKeyRef.current > 80) bufferRef.current = "";
      lastKeyRef.current = now;
      if (e.key === "Enter" && bufferRef.current.length >= 4) {
        const code = bufferRef.current;
        bufferRef.current = "";
        const found = products.find((p) => p.barcode === code);
        if (found) {
          addProductToCart(found);
        } else {
          setFeedback({ type: "err", text: `Código ${code} no registrado.` });
        }
      } else if (e.key.length === 1) {
        bufferRef.current += e.key;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tab, products, addProductToCart]);

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    const found = products.find((p) => p.barcode === code);
    if (!found) {
      setFeedback({ type: "err", text: `No existe producto con código de barras "${code}".` });
      return;
    }
    if (tab === "inventario") {
      setStockProd(found);
    } else {
      addProductToCart(found);
    }
    setBarcodeInput("");
  };

  const subtotalCents = useMemo(
    () => cart.reduce((acc, c) => acc + c.product.price_cents * c.quantity, 0),
    [cart]
  );
  const discountCents = Math.min(subtotalCents, solesToCents(discountSoles));
  const netTotalCents = Math.max(0, subtotalCents - discountCents);
  const surchargePct = salonConfig?.card_surcharge_pct ?? 3.0;
  const cardBaseCents =
    paymentMethod === "tarjeta"
      ? netTotalCents
      : paymentMethod === "mixto"
        ? solesToCents(mixCard)
        : 0;
  const cardSurchargeCents = calculateCardSurchargeCents(cardBaseCents, surchargePct);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;
    setFeedback(null);
    const res = await fetch("/api/pos", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify({
        action: "sale",
        clientName,
        discountCents,
        paymentMethod,
        cashCents: solesToCents(mixCash),
        yapeCents: solesToCents(mixYape),
        cardCents: solesToCents(mixCard),
        items: cart.map((c) => ({
          productId: c.product.id,
          quantity: c.quantity,
          specialistId: c.specialistId || null,
        })),
      }),
    });
    const data = (await res.json()) as { error?: string; sale?: any };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "No se pudo completar la venta." });
      return;
    }
    const sale = data.sale;
    setTicketModal({
      title: "TICKET DE VENTA POS",
      ticketNumber: sale.ticket_number,
      issuedAt: sale.created_at,
      clientName: sale.client_name,
      paymentMethod: sale.payment_method,
      items: cart.map((c) => ({
        name: `${c.quantity}x ${c.product.name}`,
        detail: specialists.find((s) => s.id === c.specialistId)?.full_name || "Mostrador",
        amountCents: c.product.price_cents * c.quantity,
      })),
      subtotalCents: sale.subtotal_cents,
      discountCents: sale.discount_cents,
      paidCents: sale.net_total_cents,
      cardSurchargeCents: sale.card_surcharge_cents,
    });
    setCart([]);
    setDiscountSoles("0");
    setFeedback({ type: "ok", text: `Venta ${sale.ticket_number} procesada y stock descontado.` });
    loadPos();
  };

  const handleInternalConsumption = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consumptionProd) return;
    const res = await fetch("/api/pos", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify({
        action: "internal_consumption",
        productId: consumptionProd.id,
        quantity: Number(consQty),
        specialistId: consSpecId,
        areaDestination: consArea,
        notes: consNotes,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "Error registrando consumo." });
      return;
    }
    setConsumptionProd(null);
    setConsNotes("");
    setFeedback({ type: "ok", text: "Consumo interno registrado en Kárdex." });
    loadPos();
  };

  const handleStockIngress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stockProd) return;
    const res = await fetch("/api/pos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "stock_ingress",
        productId: stockProd.id,
        quantity: Number(stockQty),
        notes: stockNotes,
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "Error ingresando stock." });
      return;
    }
    setStockProd(null);
    setFeedback({
      type: "ok",
      text: "Stock actualizado. Si superó el mínimo, salió automáticamente de la Lista de Compras.",
    });
    loadPos();
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/pos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_product",
        name: newProdName,
        barcode: newProdBarcode || null,
        category: newProdCategory,
        useType: newProdUseType,
        priceCents: solesToCents(newProdPrice),
        commissionCents: solesToCents(newProdComm),
        stock: Number(newProdStock),
        minStock: Number(newProdMinStock),
      }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "Error creando producto." });
      return;
    }
    setShowNewProd(false);
    setNewProdName("");
    setNewProdBarcode("");
    setFeedback({ type: "ok", text: "Producto registrado correctamente." });
    loadPos();
  };

  const shoppingList = useMemo(() => products.filter((p) => p.in_shopping_list === 1), [products]);
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        p.category.toLowerCase().includes(q)
    );
  }, [products, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Banner Persistente Alerta Anti-Olvido */}
      {shoppingList.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-lilac border border-plum/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-plum">
            <AlertTriangle className="w-5 h-5 text-plum shrink-0" />
            <div>
              <strong>Alerta Anti-Olvido:</strong> Hay{" "}
              <strong className="text-ink">
                {shoppingList.length} {shoppingList.length === 1 ? "producto" : "productos"}
              </strong>{" "}
              en stock mínimo {shoppingList.length === 1 ? "pendiente" : "pendientes"} de compra.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowShoppingList(true)}
            className="px-3 py-1.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer"
          >
            Ver Lista de Compras ({shoppingList.length})
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="eyebrow mb-2">Punto de venta</div>
          <h1 className="font-display text-3xl sm:text-4xl leading-tight font-normal text-ink tracking-tight">Punto de Venta (POS) e Inventario</h1>
          <p className="text-xs text-sub">
            Pistoleo de código de barras, atribución de comisión por ítem, consumo interno y Kárdex
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(["pos", "inventario", "kardex"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium capitalize cursor-pointer ${
                tab === t
                  ? "bg-plum text-paper"
                  : "bg-card border border-line text-body"
              }`}
            >
              {t === "pos" ? "Caja POS" : t === "inventario" ? "Inventario" : "Kárdex"}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
            feedback.type === "ok"
              ? "bg-emerald-50 border-emerald-500/40 text-emerald-700"
              : "bg-rose-50 border-rose-500/40 text-rose-700"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Barra Escáner + Buscador */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <form onSubmit={handleBarcodeSubmit} className="flex gap-2">
          <div className="relative flex-1">
            <Barcode className="w-4 h-4 text-plum absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="Escanear código de barras y Enter..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-card border border-line focus:border-plum text-xs text-ink outline-none"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-2.5 rounded-xl bg-line hover:bg-line-strong text-xs font-medium text-ink cursor-pointer"
          >
            Buscar Código
          </button>
        </form>

        <div className="flex gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filtrar producto por nombre o categoría..."
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-card border border-line text-xs text-ink outline-none"
          />
          <button
            type="button"
            onClick={() => setShowNewProd(true)}
            className="px-3.5 py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Producto</span>
          </button>
        </div>
      </div>

      {tab === "pos" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Productos disponibles */}
          <div className="lg:col-span-2 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredProducts.map((p) => (
                <div
                  key={p.id}
                  className="bg-card border border-line rounded-2xl p-4 flex flex-col justify-between gap-3 shadow-soft"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] px-2 py-0.5 rounded bg-line text-body uppercase">
                        {p.use_type === "consumo_interno" ? "Consumo Interno" : p.category}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          p.stock <= p.min_stock ? "text-plum" : "text-emerald-600"
                        }`}
                      >
                        Stock: {p.stock} {p.unit_measure}
                      </span>
                    </div>
                    <div className="font-medium text-sm text-ink">{p.name}</div>
                    {p.barcode && (
                      <div className="text-[11px] font-mono text-mute">EAN: {p.barcode}</div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-line">
                    <div>
                      <div className="text-sm font-medium text-plum-soft">
                        {p.use_type === "consumo_interno" ? "Uso Cabina" : formatSoles(p.price_cents)}
                      </div>
                      {p.commission_cents > 0 && (
                        <div className="text-[10px] text-mute">
                          Comisión: {formatSoles(p.commission_cents)}/u
                        </div>
                      )}
                    </div>
                    <div className="flex gap-1.5">
                      {p.use_type !== "venta" && (
                        <button
                          type="button"
                          onClick={() => setConsumptionProd(p)}
                          className="px-2.5 py-1.5 rounded-lg bg-line hover:bg-line-strong text-xs text-sky-700 font-medium cursor-pointer"
                        >
                          Retiro Cabina
                        </button>
                      )}
                      {p.use_type !== "consumo_interno" && (
                        <button
                          type="button"
                          onClick={() => addProductToCart(p)}
                          className="px-3 py-1.5 rounded-lg bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer"
                        >
                          + Vender
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Ventas recientes del día */}
            <div className="bg-card border border-line rounded-2xl p-4 space-y-3 shadow-soft">
              <h3 className="text-[10px] font-medium uppercase tracking-[0.22em] text-sub">
                Ventas POS de Hoy ({sales.length})
              </h3>
              <div className="space-y-2">
                {sales.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between px-3 py-2 rounded-xl bg-paper border border-line text-xs"
                  >
                    <div>
                      <span className="font-mono font-medium text-plum-soft mr-2">
                        {s.ticket_number}
                      </span>
                      <span className="text-ink font-medium">{s.client_name}</span>
                      <span className="text-mute ml-2 uppercase">({s.payment_method})</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-medium text-emerald-600">
                        {formatSoles(s.net_total_cents)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setTicketModal({
                            title: "TICKET DE VENTA POS",
                            ticketNumber: s.ticket_number,
                            issuedAt: s.created_at,
                            clientName: s.client_name,
                            paymentMethod: s.payment_method,
                            items: (s.items || []).map((i: any) => ({
                              name: `${i.quantity}x ${i.product_name}`,
                              detail: i.specialist_name || "Mostrador",
                              amountCents: i.subtotal_cents,
                            })),
                            subtotalCents: s.subtotal_cents,
                            discountCents: s.discount_cents,
                            paidCents: s.net_total_cents,
                            cardSurchargeCents: s.card_surcharge_cents,
                          })
                        }
                        className="p-1.5 rounded-lg bg-line text-plum cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Carrito de Cobro POS */}
          <form
            onSubmit={handleCheckout}
            className="bg-card border border-plum/30 rounded-2xl p-5 space-y-4 h-fit sticky top-4 shadow-soft"
          >
            <h2 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink flex items-center gap-2 border-b border-line pb-3">
              <ShoppingBag className="w-4 h-4 text-plum" />
              Ticket Actual POS ({cart.length})
            </h2>

            <input
              type="text"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Nombre clienta"
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            />

            <div className="space-y-2.5 max-h-64 overflow-y-auto">
              {cart.length === 0 ? (
                <div className="py-8 text-center text-xs text-mute">
                  Escanea o selecciona productos para cobrar.
                </div>
              ) : (
                cart.map((item) => (
                  <div
                    key={item.product.id}
                    className="p-2.5 rounded-xl bg-paper border border-line space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-ink">{item.product.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) => prev.filter((c) => c.product.id !== item.product.id))
                        }
                        className="text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="number"
                        min={1}
                        max={item.product.stock}
                        value={item.quantity}
                        onChange={(e) =>
                          setCart((prev) =>
                            prev.map((c) =>
                              c.product.id === item.product.id
                                ? { ...c, quantity: Math.max(1, Number(e.target.value)) }
                                : c
                            )
                          )
                        }
                        className="w-16 px-2 py-1 rounded-lg bg-card border border-line text-ink"
                      />
                      <select
                        value={item.specialistId}
                        onChange={(e) =>
                          setCart((prev) =>
                            prev.map((c) =>
                              c.product.id === item.product.id
                                ? { ...c, specialistId: e.target.value }
                                : c
                            )
                          )
                        }
                        className="flex-1 px-2 py-1 rounded-lg bg-card border border-line text-body-strong"
                      >
                        <option value="">Sin comisión (Mostrador)</option>
                        {specialists.map((sp) => (
                          <option key={sp.id} value={sp.id}>
                            {sp.full_name}
                          </option>
                        ))}
                      </select>
                      <span className="font-medium text-plum-soft">
                        {formatSoles(item.product.price_cents * item.quantity)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2 pt-3 border-t border-line text-xs">
              <div className="flex justify-between items-center">
                <span className="text-sub">Descuento (S/):</span>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={discountSoles}
                  onChange={(e) => setDiscountSoles(e.target.value)}
                  className="w-24 px-2.5 py-1 rounded-lg bg-paper border border-line text-right text-ink"
                />
              </div>

              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
              >
                <option value="efectivo">Efectivo</option>
                <option value="yape">Yape</option>
                <option value="tarjeta">Tarjeta (+{surchargePct}%)</option>
                <option value="mixto">Mixto</option>
              </select>

              {paymentMethod === "mixto" && (
                <div className="grid grid-cols-3 gap-1.5">
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={mixCash}
                    onChange={(e) => setMixCash(e.target.value)}
                    placeholder="Efectivo"
                    className="px-2 py-1.5 rounded-lg bg-paper border border-line text-ink"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={mixYape}
                    onChange={(e) => setMixYape(e.target.value)}
                    placeholder="Yape"
                    className="px-2 py-1.5 rounded-lg bg-paper border border-line text-ink"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={mixCard}
                    onChange={(e) => setMixCard(e.target.value)}
                    placeholder="Tarjeta"
                    className="px-2 py-1.5 rounded-lg bg-paper border border-line text-ink"
                  />
                </div>
              )}

              <div className="flex justify-between text-body pt-1">
                <span>Total Neto:</span>
                <strong>{formatSoles(netTotalCents)}</strong>
              </div>
              {cardSurchargeCents > 0 && (
                <div className="flex justify-between text-plum-soft">
                  <span>Recargo Tarjeta (+{surchargePct}%):</span>
                  <strong>{formatSoles(cardSurchargeCents)}</strong>
                </div>
              )}
              <div className="flex justify-between text-sm font-medium text-ink border-t border-line pt-2">
                <span>Total a Cobrar:</span>
                <span className="text-emerald-600">
                  {formatSoles(netTotalCents + cardSurchargeCents)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={cart.length === 0}
              className="w-full py-3 rounded-xl bg-plum hover:bg-plum-soft disabled:opacity-50 text-paper font-medium text-sm cursor-pointer"
            >
              Cobrar y Emitir Ticket
            </button>
          </form>
        </div>
      )}

      {tab === "inventario" && (
        <div className="bg-card border border-line rounded-2xl p-5 overflow-x-auto shadow-soft">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line text-sub">
                <th className="py-2.5 pr-3 whitespace-nowrap">Producto</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Código Barras</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Uso</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Stock</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Mín</th>
                <th className="py-2.5 px-3 text-center whitespace-nowrap">Lista Compras</th>
                <th className="py-2.5 pl-3 text-right whitespace-nowrap">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredProducts.map((p) => {
                const useMeta: Record<string, { label: string; cls: string }> = {
                  venta: { label: "Venta", cls: "bg-emerald-500/15 text-emerald-700" },
                  mixto: { label: "Mixto", cls: "bg-lilac text-plum" },
                  consumo_interno: { label: "Consumo interno", cls: "bg-sky-500/15 text-sky-700" },
                };
                const useBadge = useMeta[p.use_type] ?? { label: p.use_type, cls: "bg-line text-body" };
                return (
                  <tr key={p.id} className="hover:bg-paper/70 transition-colors">
                    <td className="py-2.5 pr-3 font-medium text-ink">{p.name}</td>
                    <td className="py-2.5 px-3 font-mono text-sub whitespace-nowrap">{p.barcode || "—"}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${useBadge.cls}`}>
                        {useBadge.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-medium text-ink tabular-nums">
                      <div className="inline-flex flex-col items-end gap-1 min-w-[56px]">
                        <span>{p.stock}</span>
                        <div className="w-14 h-1.5 rounded-full bg-paper overflow-hidden border border-line">
                          <div
                            className={`h-full rounded-full ${
                              p.stock <= p.min_stock
                                ? "bg-rose-500"
                                : p.stock <= p.min_stock * 2
                                  ? "bg-apricot"
                                  : "bg-emerald-500"
                            }`}
                            style={{
                              width: `${Math.min(100, Math.max(12, Math.round((p.stock / Math.max(1, p.min_stock * 4)) * 100)))}%`,
                            }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right text-sub tabular-nums">{p.min_stock}</td>
                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      {p.in_shopping_list === 1 ? (
                        <span className="px-2 py-0.5 rounded bg-plum/20 text-plum font-medium">
                          COMPRAR
                        </span>
                      ) : (
                        <span className="text-emerald-600 font-medium">OK</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setStockProd(p)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 font-medium cursor-pointer"
                      >
                        + Ingresar Stock
                      </button>
                      {p.use_type !== "venta" && (
                        <button
                          type="button"
                          onClick={() => setConsumptionProd(p)}
                          className="px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-700 font-medium cursor-pointer"
                        >
                          Consumo Interno
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {tab === "kardex" && (
        <div className="bg-card border border-line rounded-2xl p-5 overflow-x-auto shadow-soft">
          <h3 className="text-[11px] font-medium uppercase tracking-[0.22em] text-ink mb-3 flex items-center gap-2">
            <Boxes className="w-4 h-4 text-plum" />
            Últimos Movimientos de Kárdex
          </h3>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line text-sub">
                <th className="py-2.5 pr-3 whitespace-nowrap">Fecha</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Tipo</th>
                <th className="py-2.5 px-3">Producto</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Cant.</th>
                <th className="py-2.5 px-4 whitespace-nowrap">Área / Especialista</th>
                <th className="py-2.5 pl-3">Notas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {movements.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Boxes className="w-6 h-6 text-sub" />
                      <div className="text-sm font-medium text-ink">Sin movimientos de Kárdex aún</div>
                      <p className="text-xs text-sub">
                        Aquí aparecerán automáticamente las ventas POS, ingresos de mercadería y retiros de cabina.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                movements.map((m) => (
                  <tr key={m.id} className="hover:bg-paper/70 transition-colors">
                    <td className="py-2.5 pr-3 text-sub tabular-nums whitespace-nowrap">
                      {m.created_at.slice(0, 16).replace("T", " ")}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-plum whitespace-nowrap">{m.movement_type}</td>
                    <td className="py-2.5 px-3 text-ink font-medium">{m.product_name}</td>
                    <td className="py-2.5 px-4 text-right font-medium text-ink tabular-nums whitespace-nowrap">
                      {m.quantity}
                    </td>
                    <td className="py-2.5 px-4 text-body whitespace-nowrap">
                      {m.area_destination} {m.specialist_name ? `(${m.specialist_name})` : ""}
                    </td>
                    <td className="py-2.5 pl-3 text-sub">{m.notes}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Consumo Interno */}
      {consumptionProd && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleInternalConsumption}
            className="bg-card border border-line rounded-3xl max-w-md w-full p-5 space-y-4 shadow-soft"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-display text-xl font-normal text-ink">
                Retiro Consumo Interno — {consumptionProd.name}
              </h3>
              <button type="button" onClick={() => setConsumptionProd(null)} className="text-sub">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="number"
              min="1"
              max={consumptionProd.stock}
              required
              value={consQty}
              onChange={(e) => setConsQty(e.target.value)}
              placeholder="Cantidad"
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            />
            <select
              required
              value={consSpecId}
              onChange={(e) => setConsSpecId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            >
              {specialists.map((sp) => (
                <option key={sp.id} value={sp.id}>
                  {sp.full_name}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={consArea}
              onChange={(e) => setConsArea(e.target.value)}
              placeholder="Área de cabina destino"
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            />
            <input
              type="text"
              value={consNotes}
              onChange={(e) => setConsNotes(e.target.value)}
              placeholder="Notas opcionales"
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-sky-500 hover:bg-sky-600 text-paper font-medium text-xs cursor-pointer"
            >
              Registrar Consumo Interno
            </button>
          </form>
        </div>
      )}

      {/* Modal Ingreso de Stock */}
      {stockProd && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleStockIngress}
            className="bg-card border border-line rounded-3xl max-w-md w-full p-5 space-y-4 shadow-soft"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-display text-xl font-normal text-ink">
                Ingreso de Stock — {stockProd.name}
              </h3>
              <button type="button" onClick={() => setStockProd(null)} className="text-sub">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-sub">
              Stock actual: <strong>{stockProd.stock}</strong> · Stock mínimo:{" "}
              <strong>{stockProd.min_stock}</strong>
            </div>
            <input
              type="number"
              min="1"
              required
              value={stockQty}
              onChange={(e) => setStockQty(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            />
            <input
              type="text"
              value={stockNotes}
              onChange={(e) => setStockNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-paper font-medium text-xs cursor-pointer"
            >
              Guardar Ingreso de Mercadería
            </button>
          </form>
        </div>
      )}

      {/* Modal Nuevo Producto */}
      {showNewProd && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateProduct}
            className="bg-card border border-line rounded-3xl max-w-md w-full p-5 space-y-3 shadow-soft"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-display text-xl font-normal text-ink flex items-center gap-2">
                <PackagePlus className="w-4 h-4 text-plum" />
                Nuevo Producto / Insumo
              </h3>
              <button type="button" onClick={() => setShowNewProd(false)} className="text-sub">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={newProdName}
              onChange={(e) => setNewProdName(e.target.value)}
              placeholder="Nombre del producto"
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            />
            <input
              type="text"
              value={newProdBarcode}
              onChange={(e) => setNewProdBarcode(e.target.value)}
              placeholder="Código de barras (opcional / único)"
              className="w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={newProdCategory}
                onChange={(e) => setNewProdCategory(e.target.value)}
                placeholder="Categoría"
                className="px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
              />
              <select
                value={newProdUseType}
                onChange={(e) => setNewProdUseType(e.target.value as ProductUseType)}
                className="px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
              >
                <option value="venta">Venta</option>
                <option value="mixto">Mixto</option>
                <option value="consumo_interno">Consumo Interno</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min="0"
                step="0.5"
                value={newProdPrice}
                onChange={(e) => setNewProdPrice(e.target.value)}
                placeholder="Precio S/"
                className="px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
              />
              <input
                type="number"
                min="0"
                step="0.5"
                value={newProdComm}
                onChange={(e) => setNewProdComm(e.target.value)}
                placeholder="Comisión S/"
                className="px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min="0"
                value={newProdStock}
                onChange={(e) => setNewProdStock(e.target.value)}
                placeholder="Stock inicial"
                className="px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
              />
              <input
                type="number"
                min="0"
                value={newProdMinStock}
                onChange={(e) => setNewProdMinStock(e.target.value)}
                placeholder="Stock mínimo (ej. 2)"
                className="px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer"
            >
              Guardar Producto
            </button>
          </form>
        </div>
      )}

      {/* Modal Lista de Compras Anti-Olvido */}
      {showShoppingList && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-plum/40 rounded-3xl max-w-lg w-full p-5 space-y-4 shadow-soft">
            <div className="flex justify-between items-center border-b border-line pb-3">
              <h3 className="font-display text-xl font-normal text-ink flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-plum" />
                Lista Consolidada de Compras (Anti-Olvido)
              </h3>
              <button
                type="button"
                onClick={() => setShowShoppingList(false)}
                className="text-sub"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-sub">
              Generada automáticamente por trigger SQL cuando el stock es menor o igual al stock
              mínimo. Desaparece automáticamente al reponer stock por encima del mínimo.
            </p>
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {shoppingList.length === 0 ? (
                <div className="p-6 text-center text-xs text-emerald-600 flex flex-col items-center gap-2">
                  <CheckCircle2 className="w-6 h-6" />
                  Todo el inventario supera el stock mínimo.
                </div>
              ) : (
                shoppingList.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between p-3 rounded-xl bg-paper border border-line text-xs"
                  >
                    <div>
                      <div className="font-medium text-ink">{p.name}</div>
                      <div className="text-sub">
                        Stock: <strong className="text-plum-soft">{p.stock}</strong> / Mín:{" "}
                        {p.min_stock}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowShoppingList(false);
                        setStockProd(p);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 text-paper font-medium cursor-pointer"
                    >
                      Reponer
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <ThermalTicketModal ticket={ticketModal} onClose={() => setTicketModal(null)} />
    </div>
  );
}

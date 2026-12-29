"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  Barcode,
  Boxes,
  CheckCircle2,
  Copy,
  CreditCard,
  Download,
  ImagePlus,
  Minus,
  PackagePlus,
  Pencil,
  Plus,
  Printer,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import { calculateCardSurchargeCents, formatSoles, formatSolesExact, solesToCents } from "@/lib/finance-math";
import { renderProductBarcodeLabelDataUrl } from "@/lib/barcode-label";
import { compressProductImageToWebp } from "@/lib/image-compress";
import { ToastBanner } from "@/components/ToastBanner";
import { getLimaNow } from "@/lib/lima-time";
import { ThermalTicketModal, type TicketPayload } from "@/components/ThermalTicketModal";
import { isAdminRole } from "@/lib/types";
import type {
  PaymentMethod,
  ProductRecord,
  ProductUseType,
  SalonConfig,
  SpecialistRecord,
  UserRole,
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
  const [userRole, setUserRole] = useState<UserRole>("recepcionista");
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("todos");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [clientName, setClientName] = useState("Clienta Mostrador");
  const [discountSoles, setDiscountSoles] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("efectivo");
  const [mixCash, setMixCash] = useState("");
  const [mixYape, setMixYape] = useState("");
  const [mixCard, setMixCard] = useState("");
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
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [newProdName, setNewProdName] = useState("");
  const [newProdBarcode, setNewProdBarcode] = useState("");
  const [newProdCategory, setNewProdCategory] = useState("Pestañas");
  const [newProdUseType, setNewProdUseType] = useState<ProductUseType>("venta");
  const [newProdPrice, setNewProdPrice] = useState("");
  const [newProdComm, setNewProdComm] = useState("");
  const [newProdStock, setNewProdStock] = useState("");
  const [newProdMinStock, setNewProdMinStock] = useState("");
  const [prodImageBlob, setProdImageBlob] = useState<Blob | null>(null);
  const [prodImagePreview, setProdImagePreview] = useState<string | null>(null);
  const [prodImageKb, setProdImageKb] = useState<number | null>(null);
  const [removeExistingImage, setRemoveExistingImage] = useState(false);

  // Modal Etiqueta Térmica (Código de Barras Code 128)
  const [labelProd, setLabelProd] = useState<ProductRecord | null>(null);
  const [labelUrl, setLabelUrl] = useState("");
  // Modal Vista Ampliada (Lightbox) de foto de producto
  const [previewProd, setPreviewProd] = useState<ProductRecord | null>(null);

  const bufferRef = useRef("");
  const lastKeyRef = useRef(0);

  const loadPos = useCallback(async () => {
    const today = getLimaNow().dateStr;
    const [meRes, posRes, catRes] = await Promise.all([
      fetch("/api/auth/me", { cache: "no-store" }),
      fetch(`/api/pos?date=${today}`, { cache: "no-store" }),
      fetch("/api/catalogs", { cache: "no-store" }),
    ]);
    if (meRes.ok) {
      const me = (await meRes.json()) as { user?: { role?: UserRole } };
      if (me.user?.role) setUserRole(me.user.role);
    }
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

  useEffect(() => {
    if (!labelProd) {
      setLabelUrl("");
      return;
    }
    let active = true;
    const code = (labelProd.barcode || labelProd.id.slice(0, 12)).toUpperCase();
    renderProductBarcodeLabelDataUrl({
      name: labelProd.name,
      barcode: code,
      priceLabel:
        labelProd.use_type === "consumo_interno"
          ? "CABINA"
          : formatSoles(labelProd.price_cents),
      category: labelProd.category,
    }).then((url) => {
      if (active) setLabelUrl(url);
    });
    return () => {
      active = false;
    };
  }, [labelProd]);

  const openNewProductModal = () => {
    setEditingProductId(null);
    setNewProdName("");
    setNewProdBarcode("");
    setNewProdCategory("Pestañas");
    setNewProdUseType("venta");
    setNewProdPrice("");
    setNewProdComm("");
    setNewProdStock("");
    setNewProdMinStock("");
    setProdImageBlob(null);
    setProdImagePreview(null);
    setProdImageKb(null);
    setRemoveExistingImage(false);
    setShowNewProd(true);
  };

  const openEditProductModal = (p: ProductRecord) => {
    setEditingProductId(p.id);
    setNewProdName(p.name);
    setNewProdBarcode(p.barcode || "");
    setNewProdCategory(p.category || "General");
    setNewProdUseType(p.use_type);
    setNewProdPrice(p.price_cents > 0 ? String(Math.round(p.price_cents / 100)) : "");
    setNewProdComm(p.commission_cents > 0 ? String(Math.round(p.commission_cents / 100)) : "");
    setNewProdStock(String(p.stock));
    setNewProdMinStock(String(p.min_stock));
    setProdImageBlob(null);
    setProdImagePreview(p.image_url || null);
    setProdImageKb(null);
    setRemoveExistingImage(false);
    setShowNewProd(true);
  };

  const handleSelectProductImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const { blob, previewUrl, kb } = await compressProductImageToWebp(file, 400);
      setProdImageBlob(blob);
      setProdImagePreview(previewUrl);
      setProdImageKb(kb);
      setRemoveExistingImage(false);
    } catch {
      setFeedback({ type: "err", text: "No se pudo procesar la imagen seleccionada." });
    }
  };

  const handleArchiveProduct = async (p: ProductRecord) => {
    if (
      !window.confirm(
        `¿Eliminar/archivar "${p.name}" del catálogo activo? Las ventas y movimientos pasados se conservarán intactos.`
      )
    ) {
      return;
    }
    const res = await fetch("/api/pos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "archive_product", productId: p.id }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "No se pudo eliminar el producto." });
      return;
    }
    setCart((prev) => prev.filter((c) => c.product.id !== p.id));
    setFeedback({ type: "ok", text: `"${p.name}" eliminado del catálogo activo.` });
    loadPos();
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/pos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert_product",
        id: editingProductId || undefined,
        name: newProdName,
        barcode: newProdBarcode || null,
        category: newProdCategory,
        useType: newProdUseType,
        priceCents: solesToCents(newProdPrice || "0"),
        commissionCents: solesToCents(newProdComm || "0"),
        stock: Number(newProdStock || 0),
        minStock: Number(newProdMinStock || 2),
      }),
    });
    const data = (await res.json()) as { error?: string; product?: { id: string } };
    if (!res.ok) {
      setFeedback({ type: "err", text: data.error || "Error guardando producto." });
      return;
    }

    const savedId = data.product?.id || editingProductId;
    if (savedId && prodImageBlob) {
      const fd = new FormData();
      fd.append("file", new File([prodImageBlob], `${savedId}.webp`, { type: "image/webp" }));
      const imgRes = await fetch(`/api/pos/product-image/${savedId}`, {
        method: "POST",
        body: fd,
      });
      if (!imgRes.ok) {
        const imgErr = (await imgRes.json().catch(() => ({}))) as { error?: string };
        setFeedback({
          type: "err",
          text: `Producto guardado, pero falló la foto: ${imgErr.error || "revisa R2"}`,
        });
        setShowNewProd(false);
        setEditingProductId(null);
        loadPos();
        return;
      }
    } else if (savedId && removeExistingImage) {
      await fetch(`/api/pos/product-image/${savedId}`, { method: "DELETE" });
    }

    setShowNewProd(false);
    setEditingProductId(null);
    setNewProdName("");
    setNewProdBarcode("");
    setProdImageBlob(null);
    setProdImagePreview(null);
    setProdImageKb(null);
    setRemoveExistingImage(false);
    setFeedback({
      type: "ok",
      text: editingProductId
        ? "Producto actualizado correctamente."
        : "Producto registrado correctamente.",
    });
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

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [products]);

  const displayedProducts = useMemo(() => {
    return filteredProducts.filter((p) => {
      if (categoryFilter === "todos") return true;
      if (categoryFilter === "critico") return p.stock <= p.min_stock;
      if (categoryFilter === "consumo_interno") return p.use_type === "consumo_interno";
      return p.category === categoryFilter;
    });
  }, [filteredProducts, categoryFilter]);

  const posStats = useMemo(() => {
    const todayRevenueCents = sales.reduce((acc, s) => acc + Number(s.net_total_cents || 0), 0);
    const inventoryValueCents = products.reduce(
      (acc, p) => acc + (p.use_type === "consumo_interno" ? 0 : Number(p.price_cents || 0) * Number(p.stock || 0)),
      0
    );
    return {
      todayRevenueCents,
      todayTickets: sales.length,
      inventoryValueCents,
      criticalCount: shoppingList.length,
    };
  }, [sales, products, shoppingList]);

  const handleCopyShoppingList = async () => {
    if (shoppingList.length === 0) return;
    const lines = [
      "🛒 *BEL BROWS — LISTA DE COMPRAS (STOCK CRÍTICO)*",
      ...shoppingList.map(
        (p) => `• ${p.name} — Stock actual: ${p.stock} (Mín: ${p.min_stock}) [${p.unit_measure}]`
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setFeedback({ type: "ok", text: "Lista de compras copiada para enviar por WhatsApp." });
    } catch {
      setFeedback({ type: "err", text: "No se pudo copiar la lista al portapapeles." });
    }
  };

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

      {/* Franja Resumen POS e Inventario (doble marco champagne) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[13px] border border-[#bfe3cc] bg-gradient-to-br from-[#f6fcf8] to-[#e6f6ec] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#15803d]">
              Ventas POS Hoy
            </div>
            <div className="font-display text-2xl text-[#15803d] tabular-nums mt-0.5">
              {formatSoles(posStats.todayRevenueCents)}
            </div>
          </div>
        </div>

        <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[13px] border border-[#cddbeb] bg-gradient-to-br from-[#f9fbfe] to-[#eef4fb] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#355c82]">
              Tickets Emitidos
            </div>
            <div className="font-display text-2xl text-ink tabular-nums mt-0.5">
              {posStats.todayTickets}
            </div>
          </div>
        </div>

        <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
          <div className="rounded-[13px] border border-[#ddd0bc] bg-[#fffdfb] px-3.5 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#6d5966]">
              Valor en Vitrina
            </div>
            <div className="font-display text-2xl text-ink tabular-nums mt-0.5">
              {formatSoles(posStats.inventoryValueCents)}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowShoppingList(true)}
          className={`text-left p-[3px] rounded-2xl bg-[#fffdfb]/92 border shadow-soft transition hover:-translate-y-0.5 cursor-pointer ${
            posStats.criticalCount > 0 ? "border-[#e0a6a6]" : "border-[#c9b496]"
          }`}
        >
          <div
            className={`rounded-[13px] border px-3.5 py-2.5 ${
              posStats.criticalCount > 0
                ? "border-[#f5b8b8] bg-gradient-to-br from-[#fff6f6] to-[#fee2e2]"
                : "border-[#bfe3cc] bg-gradient-to-br from-[#f6fcf8] to-[#e6f6ec]"
            }`}
          >
            <div
              className={`text-[10px] font-semibold uppercase tracking-[0.18em] ${
                posStats.criticalCount > 0 ? "text-[#b91c1c]" : "text-[#15803d]"
              }`}
            >
              Stock Crítico
            </div>
            <div
              className={`font-display text-2xl tabular-nums mt-0.5 ${
                posStats.criticalCount > 0 ? "text-[#dc2626]" : "text-[#15803d]"
              }`}
            >
              {posStats.criticalCount}
              <span className="text-[11px] font-sans ml-1.5 opacity-80">
                {posStats.criticalCount > 0 ? "ver compras →" : "Todo OK"}
              </span>
            </div>
          </div>
        </button>
      </div>

      {/* Barra Escáner + Buscador + Píldoras de Categoría */}
      <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
        <div className="rounded-[13px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-3 space-y-2.5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <form onSubmit={handleBarcodeSubmit} className="flex gap-2">
              <div className="relative flex-1">
                <Barcode className="w-4 h-4 text-plum absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="Escanear código de barras y Enter..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-paper border border-line focus:border-plum text-xs text-ink outline-none"
                />
              </div>
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-line hover:bg-line-strong text-xs font-medium text-ink cursor-pointer"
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
                className="flex-1 px-3.5 py-2 rounded-xl bg-paper border border-line text-xs text-ink outline-none focus:border-plum"
              />
              {isAdminRole(userRole) && (
                <button
                  type="button"
                  onClick={openNewProductModal}
                  className="px-3.5 py-2 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Producto</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {[
              { id: "todos", label: `Todos (${products.length})` },
              ...categories.map((c) => ({ id: c, label: c })),
              { id: "consumo_interno", label: "Consumo Interno" },
              { id: "critico", label: `Stock Crítico (${shoppingList.length})` },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setCategoryFilter(pill.id)}
                className={`px-3 py-1 rounded-full text-[11px] font-medium transition cursor-pointer ${
                  categoryFilter === pill.id
                    ? pill.id === "critico"
                      ? "bg-[#dc2626] text-white shadow-soft"
                      : "bg-plum text-paper shadow-soft"
                    : pill.id === "critico" && shoppingList.length > 0
                      ? "bg-[#feecec] text-[#b91c1c] border border-[#f5b8b8]"
                      : "bg-paper border border-line text-body hover:text-plum"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {tab === "pos" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Productos disponibles */}
          <div className="lg:col-span-2 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {displayedProducts.map((p) => {
                const isOut = p.stock <= 0;
                const isLow = p.stock > 0 && p.stock <= p.min_stock;
                const stockBadgeCls = isOut
                  ? "bg-[#feecec] text-[#b91c1c] border-[#f5b8b8]"
                  : isLow
                    ? "bg-[#fef3c7] text-[#b45309] border-[#f5d88a]"
                    : "bg-[#e7f7ed] text-[#15803d] border-[#bce3ca]";
                const stockLabel = isOut
                  ? "Agotado"
                  : isLow
                    ? `Crítico: ${p.stock} ${p.unit_measure}`
                    : `Stock: ${p.stock} ${p.unit_measure}`;
                return (
                  <div
                    key={p.id}
                    className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft"
                  >
                    <div className="h-full rounded-[13px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-4 flex flex-col justify-between gap-3">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] px-2 py-0.5 rounded bg-line text-body uppercase">
                            {p.use_type === "consumo_interno" ? "Consumo Interno" : p.category}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border tabular-nums ${stockBadgeCls}`}
                          >
                            {stockLabel}
                          </span>
                        </div>
                        <div className="flex items-center gap-3">
                          {p.image_url ? (
                            <button
                              type="button"
                              onClick={() => setPreviewProd(p)}
                              title="Ver foto ampliada"
                              className="w-14 h-14 rounded-xl overflow-hidden border border-[#e3d5c3] hover:border-plum shrink-0 bg-paper transition-transform hover:scale-105 cursor-pointer"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={p.image_url}
                                alt={p.name}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ) : (
                            <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-[#fffdfb] to-[#f4ece2] border border-[#e3d5c3] flex items-center justify-center p-1.5 shrink-0">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src="/images/belbrows-logo-plum.png"
                                alt="Bel Brows"
                                className="w-full h-full object-contain opacity-80"
                              />
                            </div>
                          )}
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="font-medium text-sm text-ink leading-snug line-clamp-2">
                              {p.name}
                            </div>
                            <div className="text-[11px] font-mono text-mute truncate">
                              {p.barcode ? `EAN: ${p.barcode}` : "Sin código"}
                            </div>
                            {p.use_type !== "consumo_interno" && (
                              <div className="text-[11px] text-sub tabular-nums">
                                Valor stock: <strong className="text-ink">{formatSoles(p.stock * p.price_cents)}</strong>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-[#e5dac9]">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-ink">
                              {p.use_type === "consumo_interno" ? "Uso Cabina" : formatSoles(p.price_cents)}
                            </div>
                            {p.commission_cents > 0 && (
                              <div className="text-[10px] text-sub">
                                Comisión: {formatSoles(p.commission_cents)}/u
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setLabelProd(p)}
                              title="Etiqueta térmica con código de barras"
                              className="p-1.5 rounded-lg bg-paper border border-line text-sub hover:text-plum hover:border-plum cursor-pointer"
                            >
                              <Tag className="w-3.5 h-3.5" />
                            </button>
                            {isAdminRole(userRole) && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setStockProd(p)}
                                  title="Ingresar stock"
                                  className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                >
                                  +Stock
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditProductModal(p)}
                                  title="Editar producto"
                                  className="p-1.5 rounded-lg bg-paper border border-line text-sub hover:text-plum hover:border-plum cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleArchiveProduct(p)}
                                  title="Eliminar producto"
                                  className="p-1.5 rounded-lg bg-paper border border-line text-sub hover:text-rose-600 hover:border-rose-300 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex gap-1.5">
                          {p.use_type !== "venta" && (
                            <button
                              type="button"
                              onClick={() => setConsumptionProd(p)}
                              className="flex-1 px-2.5 py-1.5 rounded-lg bg-sky-50 border border-sky-200 hover:bg-sky-100 text-xs text-sky-800 font-medium cursor-pointer"
                            >
                              Retiro Cabina
                            </button>
                          )}
                          {p.use_type !== "consumo_interno" && (
                            <button
                              type="button"
                              disabled={isOut}
                              onClick={() => addProductToCart(p)}
                              className="flex-1 px-3 py-1.5 rounded-lg bg-plum hover:bg-plum-soft disabled:opacity-45 text-paper font-medium text-xs cursor-pointer"
                            >
                              + Vender
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Ventas recientes del día */}
            <div className="p-[3px] rounded-2xl bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
              <div className="rounded-[13px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-4 space-y-3">
                <h3 className="text-[10px] font-semibold uppercase tracking-[0.22em] text-sub">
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
                        <span className="text-sub ml-2 uppercase">({s.payment_method})</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-semibold text-[#15803d] tabular-nums">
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
          </div>

          {/* Carrito de Cobro POS (estilo Square POS con doble marco champagne) */}
          <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft h-fit sticky top-4">
            <form
              onSubmit={handleCheckout}
              className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 space-y-4"
            >
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-ink flex items-center gap-2 border-b border-[#e5dac9] pb-3">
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
                  <div className="py-8 text-center text-xs text-sub">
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
                          aria-label="Quitar del carrito"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center rounded-lg border border-line bg-card">
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((c) =>
                                  c.product.id === item.product.id
                                    ? { ...c, quantity: Math.max(1, c.quantity - 1) }
                                    : c
                                )
                              )
                            }
                            aria-label="Restar cantidad"
                            className="px-2 py-1 text-plum hover:bg-lilac rounded-l-lg cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="px-2.5 py-1 font-semibold text-ink tabular-nums">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((c) =>
                                  c.product.id === item.product.id
                                    ? { ...c, quantity: Math.min(c.product.stock, c.quantity + 1) }
                                    : c
                                )
                              )
                            }
                            aria-label="Sumar cantidad"
                            className="px-2 py-1 text-plum hover:bg-lilac rounded-r-lg cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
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
                          className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-card border border-line text-body-strong"
                        >
                          <option value="">Sin comisión (Mostrador)</option>
                          {specialists.map((sp) => (
                            <option key={sp.id} value={sp.id}>
                              {sp.full_name}
                            </option>
                          ))}
                        </select>
                        <span className="font-semibold text-ink tabular-nums">
                          {formatSoles(item.product.price_cents * item.quantity)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2.5 pt-3 border-t border-[#e5dac9] text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-sub">Descuento (S/):</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={discountSoles}
                    onChange={(e) => setDiscountSoles(e.target.value)}
                    className="w-24 px-2.5 py-1 rounded-lg bg-paper border border-line text-right text-ink"
                  />
                </div>

                {/* 4 Botones directos con color semántico: Efectivo, Yape, Tarjeta (+3%) y Mixto */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("efectivo")}
                    className={`py-2 px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 border transition cursor-pointer ${
                      paymentMethod === "efectivo"
                        ? "bg-[#15803d] text-white border-[#15803d] shadow-soft"
                        : "bg-[#f4fcf6] text-[#15803d] border-[#a9d7ba]"
                    }`}
                  >
                    <Banknote className="w-3.5 h-3.5" />
                    <span>Efectivo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("yape")}
                    className={`py-2 px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 border transition cursor-pointer ${
                      paymentMethod === "yape"
                        ? "bg-[#742284] text-white border-[#742284] shadow-soft"
                        : "bg-[#faf5fd] text-[#742284] border-[#cfaee6]"
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Yape</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("tarjeta")}
                    className={`py-2 px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 border transition cursor-pointer ${
                      paymentMethod === "tarjeta"
                        ? "bg-[#0369a1] text-white border-[#0369a1] shadow-soft"
                        : "bg-[#f0f9ff] text-[#0369a1] border-[#93c5fd]"
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>Tarjeta +{Number(salonConfig?.card_surcharge_pct ?? 3)}%</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod("mixto");
                      const totalS = Math.round(netTotalCents / 100);
                      const half = Math.floor(totalS / 2);
                      setMixCash(String(half));
                      setMixYape(String(totalS - half));
                      setMixCard("0");
                    }}
                    className={`py-2 px-2 rounded-xl text-[11px] font-semibold flex items-center justify-center gap-1 border transition cursor-pointer ${
                      paymentMethod === "mixto"
                        ? "bg-plum text-paper border-plum shadow-soft"
                        : "bg-paper text-plum border-line-strong"
                    }`}
                  >
                    <span>Mixto</span>
                  </button>
                </div>

                {paymentMethod === "mixto" && (
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#15803d] block mb-1">
                        Efectivo (S/)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={mixCash}
                        onChange={(e) => setMixCash(e.target.value)}
                        placeholder="0"
                        className="w-full px-2 py-1.5 rounded-lg bg-[#f4fcf6] border border-[#a9d7ba] text-[#14532d] font-medium"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#742284] block mb-1">
                        Yape (S/)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={mixYape}
                        onChange={(e) => setMixYape(e.target.value)}
                        placeholder="0"
                        className="w-full px-2 py-1.5 rounded-lg bg-[#faf5fd] border border-[#cfaee6] text-[#5b1a68] font-medium"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold uppercase tracking-[0.1em] text-[#0369a1] block mb-1">
                        Tarjeta (S/)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={mixCard}
                        onChange={(e) => setMixCard(e.target.value)}
                        placeholder="0"
                        className="w-full px-2 py-1.5 rounded-lg bg-[#f0f9ff] border border-[#93c5fd] text-[#075985] font-medium"
                      />
                    </div>
                  </div>
                )}

                {(() => {
                  const cardPct = Number(salonConfig?.card_surcharge_pct ?? 3.0);
                  const cardBase =
                    paymentMethod === "tarjeta"
                      ? netTotalCents
                      : paymentMethod === "mixto"
                        ? solesToCents(mixCard || "0")
                        : 0;
                  const surcharge = calculateCardSurchargeCents(cardBase, cardPct);
                  const totalFinal = netTotalCents + surcharge;
                  return (
                    <>
                      <div className="flex justify-between text-body pt-1">
                        <span>Total Neto:</span>
                        <strong>{formatSoles(netTotalCents)}</strong>
                      </div>
                      {surcharge > 0 && (
                        <div className="flex justify-between text-xs text-[#0369a1] tabular-nums">
                          <span>Recargo Tarjeta (+{cardPct}%):</span>
                          <strong>+ {formatSolesExact(surcharge)}</strong>
                        </div>
                      )}
                      <div className="flex justify-between text-sm font-semibold text-ink border-t border-[#e5dac9] pt-2">
                        <span>Total a Cobrar:</span>
                        <span
                          className={`tabular-nums ${
                            surcharge > 0 ? "text-[#0369a1]" : "text-[#15803d]"
                          }`}
                        >
                          {formatSolesExact(totalFinal)}
                        </span>
                      </div>
                    </>
                  );
                })()}
              </div>

              <button
                type="submit"
                disabled={cart.length === 0}
                className="w-full py-3 rounded-xl bg-plum hover:bg-plum-soft disabled:opacity-50 text-paper font-medium text-sm cursor-pointer shadow-soft"
              >
                Cobrar y Emitir Ticket
              </button>
            </form>
          </div>
        </div>
      )}

      {tab === "inventario" && (
        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
        <div className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line text-sub">
                <th className="py-2.5 pr-3 whitespace-nowrap">Producto</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Código Barras</th>
                <th className="py-2.5 px-3 whitespace-nowrap">Uso</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Stock</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Valor Stock</th>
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
                    <td className="py-2.5 pr-3 font-medium text-ink">
                      <div className="flex items-center gap-2.5">
                        {p.image_url ? (
                          <button
                            type="button"
                            onClick={() => setPreviewProd(p)}
                            title="Ver foto ampliada"
                            className="w-8 h-8 rounded-lg overflow-hidden border border-[#e3d5c3] hover:border-plum shrink-0 cursor-pointer"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={p.image_url}
                              alt={p.name}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ) : (
                          <div className="w-8 h-8 rounded-lg bg-[#faf5ee] border border-[#e3d5c3] flex items-center justify-center p-1 shrink-0">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src="/images/belbrows-logo-plum.png"
                              alt="Bel Brows"
                              className="w-full h-full object-contain opacity-80"
                            />
                          </div>
                        )}
                        <span>{p.name}</span>
                      </div>
                    </td>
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
                    <td className="py-2.5 px-3 text-right font-semibold text-ink tabular-nums whitespace-nowrap">
                      {p.use_type === "consumo_interno"
                        ? "—"
                        : formatSoles(p.stock * p.price_cents)}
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
                    <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setLabelProd(p)}
                          title="Etiqueta código de barras"
                          className="px-2 py-1 rounded-lg bg-paper border border-line hover:border-plum text-ink font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Tag className="w-3 h-3 text-plum" />
                          Etiqueta
                        </button>
                        {isAdminRole(userRole) && (
                          <button
                            type="button"
                            onClick={() => setStockProd(p)}
                            className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 font-medium cursor-pointer"
                          >
                            + Stock
                          </button>
                        )}
                        {p.use_type !== "venta" && (
                          <button
                            type="button"
                            onClick={() => setConsumptionProd(p)}
                            className="px-2 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-700 font-medium cursor-pointer"
                          >
                            Consumo
                          </button>
                        )}
                        {isAdminRole(userRole) && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditProductModal(p)}
                              title="Editar producto"
                              className="p-1.5 rounded-lg bg-paper border border-line text-sub hover:text-plum hover:border-plum cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleArchiveProduct(p)}
                              title="Eliminar producto"
                              className="p-1.5 rounded-lg bg-paper border border-line text-sub hover:text-rose-600 hover:border-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </div>
      )}

      {tab === "kardex" && (
        <div className="p-[4px] rounded-[22px] bg-[#fffdfb]/92 border border-[#c9b496] shadow-soft">
        <div className="rounded-[18px] border border-[#ddd0bc] bg-[#fffdfb]/95 p-5 overflow-x-auto">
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

      {/* Modal Nuevo / Editar Producto */}
      {showNewProd && (
        <div className="fixed inset-0 z-[60] bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateProduct}
            className="bg-card border border-line rounded-3xl max-w-md w-full p-5 space-y-3 shadow-soft"
          >
            <div className="flex justify-between items-center">
              <h3 className="font-display text-xl font-normal text-ink flex items-center gap-2">
                <PackagePlus className="w-4 h-4 text-plum" />
                {editingProductId ? "Editar Producto / Insumo" : "Nuevo Producto / Insumo"}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowNewProd(false);
                  setEditingProductId(null);
                }}
                className="text-sub cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Foto referencial opcional (comprimida a 400x400 WebP en R2, 0 espacio en D1) */}
            <div className="flex items-center gap-3 p-2.5 rounded-2xl bg-paper border border-line">
              {prodImagePreview ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={prodImagePreview}
                  alt="Vista previa"
                  className="w-16 h-16 rounded-xl object-cover border border-[#c9b496] shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-xl bg-card border border-dashed border-line flex items-center justify-center text-sub shrink-0">
                  <ImagePlus className="w-5 h-5" />
                </div>
              )}
              <div className="flex-1 min-w-0 space-y-1 text-[11px]">
                <div className="font-medium text-ink">Foto referencial (opcional)</div>
                <div className="text-sub">
                  {prodImageKb
                    ? `Optimizada automáticamente: ${prodImageKb} KB (WebP)`
                    : "Se comprime a WebP (~20 KB) en R2 sin ocupar la BD."}
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  <label className="px-2.5 py-1 rounded-lg bg-plum/10 hover:bg-plum/20 text-plum font-medium cursor-pointer">
                    {prodImagePreview ? "Cambiar foto" : "Subir foto"}
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleSelectProductImage}
                      className="hidden"
                    />
                  </label>
                  {prodImagePreview && (
                    <button
                      type="button"
                      onClick={() => {
                        setProdImageBlob(null);
                        setProdImagePreview(null);
                        setProdImageKb(null);
                        setRemoveExistingImage(true);
                      }}
                      className="text-rose-600 hover:underline cursor-pointer"
                    >
                      Quitar
                    </button>
                  )}
                </div>
              </div>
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
                step="1"
                inputMode="numeric"
                value={newProdPrice}
                onChange={(e) => setNewProdPrice(e.target.value)}
                placeholder="Precio S/ (ej. 45)"
                className="px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
              />
              <input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
                value={newProdComm}
                onChange={(e) => setNewProdComm(e.target.value)}
                placeholder="Comisión S/ (ej. 5)"
                className="px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
              />
            </div>
            <div className={`grid ${editingProductId ? "grid-cols-1" : "grid-cols-2"} gap-2`}>
              {!editingProductId && (
                <input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  value={newProdStock}
                  onChange={(e) => setNewProdStock(e.target.value)}
                  placeholder="Stock inicial (ej. 10)"
                  className="px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink"
                />
              )}
              <input
                type="number"
                min="0"
                step="1"
                inputMode="numeric"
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
              {editingProductId ? "Guardar Cambios" : "Guardar Producto"}
            </button>
          </form>
        </div>
      )}

      {/* Modal Etiqueta Térmica con Código de Barras (Code 128) */}
      {labelProd && (
        <div className="fixed inset-0 z-[60] bg-ink/45 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#fffdfb] border border-[#c9b496] rounded-3xl max-w-sm w-full p-5 space-y-4 text-center shadow-2xl">
            <div className="flex justify-between items-center border-b border-line pb-2.5">
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-plum flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" />
                Etiqueta Térmica (Barras)
              </span>
              <button
                type="button"
                onClick={() => setLabelProd(null)}
                className="p-1 rounded-full bg-line text-sub hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div
              id="thermal-ticket-print-area"
              className="rounded-xl overflow-hidden bg-white border border-line p-2 flex items-center justify-center min-h-[180px]"
            >
              {labelUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={labelUrl}
                  alt={`Etiqueta ${labelProd.name}`}
                  className="w-full h-auto object-contain"
                />
              ) : (
                <div className="py-10 text-xs text-sub animate-pulse">
                  Generando código de barras...
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {labelUrl && (
                <a
                  href={labelUrl}
                  download={`Etiqueta-${labelProd.name.replace(/\s+/g, "_")}.png`}
                  className="py-2.5 rounded-xl bg-paper border border-[#c9b496] hover:border-plum text-ink font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-plum" />
                  Descargar PNG
                </a>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="py-2.5 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Imprimir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Vista Ampliada (Lightbox) de Foto de Producto */}
      {previewProd && previewProd.image_url && (
        <div
          onClick={() => setPreviewProd(null)}
          className="fixed inset-0 z-[65] bg-ink/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#fffdfb] border border-[#c9b496] rounded-3xl max-w-sm w-full p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-plum">
                {previewProd.category}
              </span>
              <button
                type="button"
                onClick={() => setPreviewProd(null)}
                className="p-1 rounded-full bg-line text-sub hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-2xl overflow-hidden border border-[#e3d5c3] bg-paper aspect-square">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewProd.image_url}
                alt={previewProd.name}
                className="w-full h-full object-cover"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="min-w-0">
                <div className="font-semibold text-sm text-ink truncate">{previewProd.name}</div>
                <div className="text-[11px] text-sub">
                  Stock: <strong>{previewProd.stock} {previewProd.unit_measure}</strong>
                  {previewProd.barcode ? ` · EAN ${previewProd.barcode}` : ""}
                </div>
              </div>
              <div className="font-display text-2xl text-ink shrink-0">
                {previewProd.use_type === "consumo_interno"
                  ? "Cabina"
                  : formatSoles(previewProd.price_cents)}
              </div>
            </div>
          </div>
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
            {shoppingList.length > 0 && (
              <button
                type="button"
                onClick={handleCopyShoppingList}
                className="w-full py-2.5 px-3 rounded-xl bg-[#f4fcf6] hover:bg-[#e5f6eb] border border-[#a9d7ba] text-[#15803d] font-medium text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copiar Pedido de Compras para WhatsApp</span>
              </button>
            )}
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

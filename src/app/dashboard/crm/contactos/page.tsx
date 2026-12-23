"use client";

// Gestión de contactos del CRM. Basado en wacrm (MIT, © 2026 Arnas Donauskas).
import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { MessageCircle, Plus, Search, Trash2, X } from "lucide-react";
import type { CrmContact, CrmNote, CrmTag } from "@/lib/crm/contacts";

const INPUT = "w-full px-3 py-2 rounded-xl bg-paper border border-line text-xs text-ink";
const BUTTON =
  "px-4 py-2 rounded-xl bg-plum hover:bg-plum-soft text-paper font-medium text-xs cursor-pointer disabled:opacity-50";
const EMPTY = { id: "", phone: "", name: "", email: "", company: "", tagIds: [] as string[] };
const FIELDS = [
  ["phone", "Teléfono"],
  ["name", "Nombre"],
  ["email", "Correo"],
  ["company", "Empresa"],
] as const;

async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "No se pudo completar la acción.");
  return data;
}

export default function ContactosPage() {
  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [tags, setTags] = useState<CrmTag[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [newTag, setNewTag] = useState("");
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [notes, setNotes] = useState<CrmNote[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadContacts = useCallback(async () => {
    const q = new URLSearchParams({ search, tag: tagFilter, page: String(page) });
    const data = await api<{ contacts: CrmContact[]; total: number; pageSize: number }>(
      `/api/crm/contacts?${q}`
    );
    setContacts(data.contacts);
    setTotal(data.total);
    setPageSize(data.pageSize);
  }, [search, tagFilter, page]);

  const loadTags = useCallback(async () => {
    const data = await api<{ tags: CrmTag[]; canManage: boolean }>("/api/crm/tags");
    setTags(data.tags);
    setCanManage(data.canManage);
  }, []);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error inesperado.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => loadContacts().catch((e) => setError(e.message)), 250);
    return () => clearTimeout(t);
  }, [loadContacts]);

  useEffect(() => {
    loadTags().catch((e) => setError(e.message));
  }, [loadTags]);

  const open = (c?: CrmContact) => {
    setError(null);
    setNotes([]);
    setNote("");
    setForm(
      c
        ? {
            id: c.id,
            phone: c.phone,
            name: c.name ?? "",
            email: c.email ?? "",
            company: c.company ?? "",
            tagIds: c.tags.map((t) => t.id),
          }
        : EMPTY
    );
    if (c) {
      api<{ notes: CrmNote[] }>(`/api/crm/contacts/${c.id}/notes`)
        .then((d) => setNotes(d.notes))
        .catch((e) => setError(e.message));
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    run(async () => {
      await api(
        form.id ? `/api/crm/contacts/${form.id}` : "/api/crm/contacts",
        form.id ? "PUT" : "POST",
        form
      );
      setForm(null);
      await loadContacts();
    });
  };

  const remove = () => {
    if (!form?.id || !window.confirm("¿Eliminar este contacto, sus notas y su conversación?")) return;
    run(async () => {
      await api(`/api/crm/contacts/${form.id}`, "DELETE");
      setForm(null);
      await loadContacts();
    });
  };

  const addNote = () => {
    if (!form?.id || !note.trim()) return;
    run(async () => {
      await api(`/api/crm/contacts/${form.id}/notes`, "POST", { text: note });
      setNote("");
      setNotes((await api<{ notes: CrmNote[] }>(`/api/crm/contacts/${form.id}/notes`)).notes);
    });
  };

  const addTag = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      await api("/api/crm/tags", "POST", { name: newTag });
      setNewTag("");
      await loadTags();
    });
  };

  const removeTag = (tag: CrmTag) => {
    if (!window.confirm(`¿Eliminar la etiqueta "${tag.name}"?`)) return;
    run(async () => {
      await api(`/api/crm/tags/${tag.id}`, "DELETE");
      if (tagFilter === tag.id) setTagFilter("");
      await loadTags();
      await loadContacts();
    });
  };

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow">CRM WhatsApp</div>
          <h1 className="font-display text-3xl text-ink">Contactos ({total})</h1>
        </div>
        <button type="button" className={`${BUTTON} flex items-center gap-2`} onClick={() => open()}>
          <Plus className="w-4 h-4" /> Nuevo contacto
        </button>
      </div>

      {error && !form && <div className="text-xs text-rose-700">{error}</div>}

      <div className="bg-card border border-line rounded-2xl p-5 space-y-3 shadow-soft">
        <div className="flex flex-col sm:flex-row gap-2">
          <label className="relative flex-1">
            <Search className="w-4 h-4 text-mute absolute left-3 top-2" />
            <input
              className={`${INPUT} pl-9`}
              placeholder="Buscar por nombre, teléfono o correo"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <select
            className={`${INPUT} sm:w-56`}
            value={tagFilter}
            onChange={(e) => {
              setTagFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Todas las etiquetas</option>
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        {contacts.map((c) => {
          const initials = (c.name || c.phone || "?")
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((p) => p[0]?.toUpperCase() || "")
            .join("");
          return (
            <div
              key={c.id}
              className="w-full p-3 rounded-xl bg-paper border border-line hover:border-line-strong transition flex flex-wrap items-center justify-between gap-3 text-xs"
            >
              <button
                type="button"
                onClick={() => open(c)}
                className="flex-1 min-w-0 text-left flex items-center justify-between gap-3 cursor-pointer"
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-full bg-lilac border border-line-strong flex items-center justify-center font-display text-plum text-xs shrink-0">
                    {initials}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-medium text-ink truncate">{c.name || "Sin nombre"}</span>
                    <span className="block text-[11px] text-sub tabular-nums">+{c.phone}</span>
                  </span>
                </span>
                <span className="flex flex-wrap gap-1 justify-end">
                  {c.tags.map((t) => (
                    <span key={t.id} className="px-2 py-0.5 rounded-full bg-lilac text-plum text-[11px]">
                      {t.name}
                    </span>
                  ))}
                </span>
              </button>
              <Link
                href={`/dashboard/crm/bandeja?contact=${c.id}`}
                className="px-3 py-1.5 rounded-xl border border-line bg-card hover:bg-lilac text-plum flex items-center gap-1.5 shrink-0 transition"
              >
                <MessageCircle className="w-3.5 h-3.5" /> Abrir chat
              </Link>
            </div>
          );
        })}
        {contacts.length === 0 && (
          <div className="py-10 text-center rounded-xl bg-paper/60 border border-dashed border-line space-y-1.5">
            <div className="text-sm font-medium text-ink">No se encontraron contactos</div>
            <p className="text-xs text-sub">Prueba con otro término de búsqueda o crea un contacto nuevo.</p>
          </div>
        )}

        {pages > 1 && (
          <div className="flex items-center justify-center gap-3 text-xs">
            <button type="button" className={BUTTON} disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Anterior
            </button>
            <span className="text-sub">
              {page} / {pages}
            </span>
            <button type="button" className={BUTTON} disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Siguiente
            </button>
          </div>
        )}
      </div>

      {canManage && (
        <div className="bg-card border border-line rounded-2xl p-5 space-y-3 shadow-soft">
          <h2 className="eyebrow">Etiquetas ({tags.length})</h2>
          {tags.length === 0 ? (
            <p className="text-xs text-sub">
              Crea etiquetas (ej. <em>VIP</em>, <em>Micropigmentación</em>, <em>Retoque</em>) para segmentar campañas de WhatsApp.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {tags.map((t) => (
                <span key={t.id} className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-lilac text-plum text-xs">
                  {t.name}
                  <button type="button" aria-label={`Eliminar ${t.name}`} onClick={() => removeTag(t)} className="cursor-pointer">
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <form onSubmit={addTag} className="flex gap-2 max-w-sm">
            <input
              className={INPUT}
              required
              maxLength={40}
              placeholder="Nueva etiqueta"
              value={newTag}
              onChange={(e) => setNewTag(e.target.value)}
            />
            <button type="submit" className={BUTTON} disabled={busy}>
              Crear
            </button>
          </form>
        </div>
      )}

      {form && (
        <div className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-card border border-line rounded-3xl max-w-md w-full max-h-full overflow-y-auto p-5 space-y-4 shadow-float">
            <div className="flex justify-between items-center">
              <h3 className="font-display text-xl text-ink">
                {form.id ? "Editar contacto" : "Nuevo contacto"}
              </h3>
              <button type="button" aria-label="Cerrar" className="text-sub" onClick={() => setForm(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            {error && <div className="text-xs text-rose-700">{error}</div>}
            <form onSubmit={save} className="space-y-2">
              {FIELDS.map(([key, label]) => (
                <input
                  key={key}
                  className={INPUT}
                  required={key === "phone"}
                  type={key === "email" ? "email" : "text"}
                  placeholder={label}
                  aria-label={label}
                  value={form[key]}
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                />
              ))}
              <div className="flex flex-wrap gap-3 py-1">
                {tags.map((t) => (
                  <label key={t.id} className="flex items-center gap-1.5 text-xs text-body">
                    <input
                      type="checkbox"
                      checked={form.tagIds.includes(t.id)}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          tagIds: e.target.checked
                            ? [...form.tagIds, t.id]
                            : form.tagIds.filter((id) => id !== t.id),
                        })
                      }
                    />
                    {t.name}
                  </label>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button type="submit" className={BUTTON} disabled={busy}>
                    Guardar
                  </button>
                  {form.id && (
                    <Link
                      href={`/dashboard/crm/bandeja?contact=${form.id}`}
                      className="px-3 py-2 rounded-xl border border-line hover:bg-lilac text-plum text-xs flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" /> Ver chat
                    </Link>
                  )}
                </div>
                {form.id && canManage && (
                  <button type="button" aria-label="Eliminar contacto" className="text-rose-600 p-2" onClick={remove}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </form>
            {form.id && (
              <div className="space-y-2 border-t border-line pt-3">
                <h4 className="eyebrow">Notas</h4>
                <textarea
                  className={INPUT}
                  rows={2}
                  maxLength={2000}
                  placeholder="Agregar nota"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <button type="button" className={BUTTON} disabled={busy || !note.trim()} onClick={addNote}>
                  Agregar
                </button>
                {notes.map((n) => (
                  <div key={n.id} className="p-2.5 rounded-xl bg-paper border border-line text-xs">
                    <div className="text-ink whitespace-pre-wrap">{n.note_text}</div>
                    <div className="text-mute mt-1">
                      {n.author} · {new Date(n.created_at).toLocaleString("es-PE", { timeZone: "America/Lima" })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

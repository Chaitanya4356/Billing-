"use client";

import type { KeyboardEvent, RefObject } from "react";
import { formatPaise } from "@/lib/money";
import { searchProducts } from "@/modules/billing/screen";
import type { BillingCategory, BillingProduct } from "./BillingClient";

export const ALL_CATEGORIES = "all";

/** Products shown for the current search (all categories) or, without a search, the selected chip. */
export function visibleProducts(products: BillingProduct[], search: string, categoryId: string): BillingProduct[] {
  if (search.trim()) return searchProducts(products, search);
  return categoryId === ALL_CATEGORIES ? products : products.filter((p) => p.categoryId === categoryId);
}

export function ProductGrid({
  categories,
  products,
  quantities,
  search,
  onSearchChange,
  categoryId,
  onCategoryChange,
  onAdd,
  searchRef,
  disabled,
}: {
  categories: BillingCategory[];
  products: BillingProduct[];
  /** Product id to the quantity of it in the cart. */
  quantities: ReadonlyMap<string, number>;
  search: string;
  onSearchChange: (value: string) => void;
  categoryId: string;
  onCategoryChange: (id: string) => void;
  onAdd: (product: BillingProduct) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  disabled: boolean;
}) {
  const visible = visibleProducts(products, search, categoryId);
  const searching = search.trim() !== "";

  function onSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    // Ctrl/Cmd+Enter is the charge shortcut, handled by the screen.
    if (e.key !== "Enter" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    const top = visible[0];
    if (!searching || !top || disabled) return;
    onAdd(top);
    onSearchChange("");
  }

  const chips = [{ id: ALL_CATEGORIES, name: "All" }, ...categories];

  return (
    <section aria-label="Products" className="flex min-w-0 flex-col gap-3">
      <div>
        <label htmlFor="billing-search" className="sr-only">
          Search products
        </label>
        <input
          ref={searchRef}
          id="billing-search"
          type="search"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          onKeyDown={onSearchKeyDown}
          placeholder="Search products or short code  ( / )"
          autoComplete="off"
          aria-keyshortcuts="/"
          className="min-h-12 w-full rounded-xl border border-gray-300 px-4 text-base focus:border-amber-600 focus:ring-2 focus:ring-amber-600/30 focus:outline-none"
        />
      </div>

      <div role="group" aria-label="Categories" className="flex gap-2 overflow-x-auto pb-1">
        {chips.map((c) => {
          const active = !searching && c.id === categoryId;
          return (
            <button
              key={c.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                onCategoryChange(c.id);
                if (searching) onSearchChange("");
              }}
              className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium whitespace-nowrap ${
                active ? "border-amber-600 bg-amber-100 text-gray-900" : "border-gray-300 bg-white text-gray-800 hover:bg-gray-100"
              }`}
            >
              {c.name}
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-300 p-6 text-center text-sm text-gray-600">
          {searching ? `No products match "${search.trim()}".` : "No products in this category."}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {visible.map((p) => {
            const count = quantities.get(p.id) ?? 0;
            const price = formatPaise(p.pricePaise);
            return (
              <button
                key={p.id}
                type="button"
                disabled={disabled}
                onClick={() => onAdd(p)}
                aria-label={count > 0 ? `Add ${p.name}, ${price}, ${count} in cart` : `Add ${p.name}, ${price}`}
                className={`group relative flex flex-col overflow-hidden rounded-2xl border-2 text-left shadow-sm transition hover:shadow-md active:scale-[0.98] disabled:opacity-60 ${
                  count > 0 ? "border-amber-600 bg-amber-50" : "border-gray-200 bg-white hover:border-amber-400"
                }`}
              >
                {count > 0 && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2 right-2 z-10 flex h-8 min-w-8 items-center justify-center rounded-full bg-amber-600 px-2 text-base font-bold text-white tabular-nums shadow"
                  >
                    {count}
                  </span>
                )}
                {p.imageUrl ? (
                  <div className="relative h-24 w-full overflow-hidden border-b border-gray-100 bg-gray-100 sm:h-28">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={p.imageUrl}
                      alt=""
                      className="h-full w-full object-cover transition duration-150 group-hover:scale-105"
                    />
                  </div>
                ) : null}
                <div className="flex min-h-24 flex-1 flex-col justify-between gap-2 p-3">
                  <span className="line-clamp-2 pr-8 text-lg leading-tight font-semibold text-gray-900">{p.name}</span>
                  <span className="text-base font-bold text-amber-800 tabular-nums">{price}</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

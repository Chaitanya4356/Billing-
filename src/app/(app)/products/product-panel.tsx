"use client";

import { useEffect, useRef, useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { createProductAction, deleteProductAction, updateProductAction } from "@/modules/catalog/actions";
import { buildProductInput, type ProductFormErrors } from "@/modules/catalog/form-parse";
import type { CategoryRow, ProductRow } from "@/modules/catalog/service";
import { paiseToRupeeInput } from "@/modules/shop/form-parse";
import { SelectField, text, TextField } from "@/components/form-kit";

function processImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const maxDim = 400;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(e.target?.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Add/edit slide-over: a native modal <dialog> pinned to the right edge, which
 * gives focus trapping, Escape to close and an inert background for free.
 * Mount it only while open.
 */
export function ProductPanel({
  product,
  categories,
  defaultCategoryId,
  onClose,
}: {
  /** The product being edited, or null to add a new one. */
  product: ProductRow | null;
  categories: CategoryRow[];
  defaultCategoryId: string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(product?.imageUrl ?? null);
  const [imageMode, setImageMode] = useState<"file" | "url">("file");
  const [errors, setErrors] = useState<ProductFormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const close = () => dialogRef.current?.close();
  const currentCategoryId = product?.categoryId ?? defaultCategoryId;
  const categoryOptions = categories
    .filter((c) => c.isActive || c.id === currentCategoryId)
    .map((c) => ({ value: c.id, label: c.name }));

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await processImageFile(file);
      setImageUrl(dataUrl);
    } catch {
      setFormError("Could not process the selected image");
    }
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const d = new FormData(e.currentTarget);
    const built = buildProductInput({
      name: text(d, "product-name"),
      priceText: text(d, "product-price"),
      shortCode: text(d, "product-shortCode"),
      categoryId: text(d, "product-categoryId"),
      imageUrl: imageUrl?.trim() ? imageUrl.trim() : null,
    });
    if ("errors" in built) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    startTransition(async () => {
      const result = product
        ? await updateProductAction(product.id, built.value)
        : await createProductAction(built.value);
      if (result.ok) close();
      else setFormError(result.error.message);
    });
  }

  function confirmRemove() {
    if (!product) return;
    setFormError(null);
    startTransition(async () => {
      const result = await deleteProductAction(product.id);
      if (result.ok) close();
      else setFormError(result.error.message);
    });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="product-panel-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) close();
      }}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-md overflow-y-auto border-l border-gray-200 bg-white p-0 shadow-xl backdrop:bg-black/40"
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4 p-6">
        <h2 id="product-panel-title" className="text-xl font-semibold">
          {product ? "Edit product" : "Add product"}
        </h2>
        <TextField
          id="product-name"
          label="Product name"
          defaultValue={product?.name ?? ""}
          maxLength={60}
          error={errors.name}
        />
        <TextField
          id="product-price"
          label="Price (₹)"
          hint="In rupees, for example 15 or 12.50."
          defaultValue={product ? paiseToRupeeInput(product.pricePaise) : ""}
          inputMode="decimal"
          error={errors.price}
        />
        <TextField
          id="product-shortCode"
          label="Short code (optional)"
          hint="Up to 10 letters or digits, for quick search at the counter."
          defaultValue={product?.shortCode ?? ""}
          maxLength={10}
          error={errors.shortCode}
        />
        <SelectField
          id="product-categoryId"
          label="Category"
          defaultValue={currentCategoryId}
          options={categoryOptions}
        />
        <div className="space-y-2">
          <label className="block text-sm font-medium text-gray-700">Product image (optional)</label>
          <div className="flex items-center gap-2 text-xs font-medium text-gray-500">
            <button
              type="button"
              onClick={() => setImageMode("file")}
              className={`rounded px-2.5 py-1 ${imageMode === "file" ? "bg-gray-900 text-white" : "bg-gray-100 hover:bg-gray-200 text-gray-700"}`}
            >
              Upload file
            </button>
            <button
              type="button"
              onClick={() => setImageMode("url")}
              className={`rounded px-2.5 py-1 ${imageMode === "url" ? "bg-gray-900 text-white" : "bg-gray-100 hover:bg-gray-200 text-gray-700"}`}
            >
              Paste URL
            </button>
          </div>

          {imageMode === "file" ? (
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="block w-full text-sm text-gray-500 file:mr-3 file:rounded-md file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-sm file:font-medium hover:file:bg-gray-200 cursor-pointer"
              />
            </div>
          ) : (
            <input
              type="url"
              placeholder="https://example.com/image.jpg"
              value={imageUrl?.startsWith("data:") ? "" : (imageUrl ?? "")}
              onChange={(e) => setImageUrl(e.target.value)}
              className="min-h-11 w-full rounded border border-gray-300 px-3 text-sm focus:border-gray-900 focus:outline-none"
            />
          )}

          {imageUrl ? (
            <div className="flex items-center gap-3 pt-1">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageUrl}
                alt="Product preview"
                className="h-16 w-16 rounded-lg object-cover border border-gray-200 shadow-sm"
              />
              <button
                type="button"
                onClick={() => {
                  setImageUrl(null);
                  if (fileInputRef.current) fileInputRef.current.value = "";
                }}
                className="text-xs text-red-600 hover:text-red-800 font-medium underline"
              >
                Remove image
              </button>
            </div>
          ) : null}
          {errors.imageUrl ? <p className="text-xs text-red-600">{errors.imageUrl}</p> : null}
        </div>
        {formError ? (
          <p role="alert" className="text-sm text-red-600">
            {formError}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={pending}
            className="min-h-11 rounded bg-black px-4 font-medium text-white disabled:opacity-50"
          >
            {pending ? "Saving…" : "Save product"}
          </button>
          <button type="button" onClick={close} className="min-h-11 rounded border border-gray-300 px-4 font-medium">
            Cancel
          </button>
        </div>

        {product ? (
          <div className="space-y-2 border-t border-gray-200 pt-4">
            {confirmDelete ? (
              <>
                <p className="text-sm">Delete {product.name}? It will no longer be sold or listed.</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={confirmRemove}
                    disabled={pending}
                    className="min-h-11 rounded bg-red-600 px-4 font-medium text-white disabled:opacity-50"
                  >
                    Confirm delete
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-11 rounded border border-gray-300 px-4 font-medium"
                  >
                    Keep product
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-11 rounded border border-red-300 px-4 font-medium text-red-700"
              >
                Delete product
              </button>
            )}
          </div>
        ) : null}
      </form>
    </dialog>
  );
}

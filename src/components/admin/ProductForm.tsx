'use client';

import { TextField, TextArea } from "@/components/ui/Fields";

import Select from "@/components/ui/Select";

import React, { useState, useEffect } from 'react';
import StatusNotice from "@/components/ui/StatusNotice";
import ImageUploader from './ImageUploader';
import { apiFetch } from '@/lib/api';
import styles from './ProductForm.module.css';
import type { ICategory } from '@/types';

export interface ProductFormData {
  name: string;
  slug: string;
  description: string;
  shortDescription: string;
  price: number | '';
  comparePrice: number | '';
  brand: string;
  category: string;
  stock: number | '';
  tags: string[];
  images: string[];
  specifications: { key: string; value: string }[];
}

interface ProductFormProps {
  initialData?: Partial<ProductFormData>;
  onSubmit: (data: ProductFormData) => Promise<void>;
  isSubmitting?: boolean;
}

const generateSlug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export default function ProductForm({ initialData, onSubmit, isSubmitting = false }: ProductFormProps) {
  const [form, setForm] = useState<ProductFormData>({
    name: '',
    slug: '',
    description: '',
    shortDescription: '',
    price: '',
    comparePrice: '',
    brand: '',
    category: '',
    stock: '',
    tags: [],
    images: [],
    specifications: [{ key: '', value: '' }],
    ...initialData,
  });

  const [tagInput, setTagInput] = useState('');
  const [categoryFailed, setCategoryFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [categories, setCategories] = useState<ICategory[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    apiFetch('/api/categories')
      .then((res) => res.json())
      .then((data) => {
        if (!Array.isArray(data.data)) throw new Error("Categories unavailable");
        setCategories(data.data);
        setCategoryFailed(false);
      })
      .catch(() => setCategoryFailed(true));
  }, [attempt]);

  useEffect(() => {
    if (initialData) {
      setForm((prev) => ({ ...prev, ...initialData }));
    }
  }, [initialData]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setForm((prev) => {
      const updated = { ...prev, [name]: value };
      if (name === 'name' && !initialData?.slug) {
        updated.slug = generateSlug(value);
      }
      return updated;
    });
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: '' }));
  };

  const handleNumberChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value === '' ? '' : Number(value) }));
    if (errors[name]) setErrors((prev) => ({ ...prev, [name]: '' }));
  };

  // Tags
  const addTag = () => {
    const tag = tagInput.trim();
    if (tag && !form.tags.includes(tag)) {
      setForm((prev) => ({ ...prev, tags: [...prev.tags, tag] }));
      setTagInput('');
    }
  };

  const removeTag = (tag: string) => {
    setForm((prev) => ({ ...prev, tags: prev.tags.filter((t) => t !== tag) }));
  };

  const handleTagKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTag();
    }
  };

  // Specifications
  const addSpec = () => {
    setForm((prev) => ({
      ...prev,
      specifications: [...prev.specifications, { key: '', value: '' }],
    }));
  };

  const updateSpec = (index: number, field: 'key' | 'value', value: string) => {
    setForm((prev) => ({
      ...prev,
      specifications: prev.specifications.map((s, i) => (i === index ? { ...s, [field]: value } : s)),
    }));
  };

  const removeSpec = (index: number) => {
    setForm((prev) => ({
      ...prev,
      specifications: prev.specifications.filter((_, i) => i !== index),
    }));
  };

  // Mirrors the API's Zod schema, so a submit cannot be rejected server-side for a
  // rule the form never showed. Failures land on the field, not in a bare toast.
  const validate = (): boolean => {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = 'Product name is required';
    else if (form.name.trim().length < 2) errs.name = 'Name must be at least 2 characters';
    if (!form.slug.trim()) errs.slug = 'Slug is required';
    if (!form.brand.trim()) errs.brand = 'Brand is required';
    if (form.price === '' || form.price <= 0) errs.price = 'Valid price is required';
    if (form.comparePrice !== '' && Number(form.comparePrice) < Number(form.price)) {
      errs.comparePrice = 'Compare price should be higher than the price';
    }
    if (!form.category) errs.category = 'Category is required';
    if (form.stock === '' || !Number.isInteger(form.stock) || form.stock < 0) errs.stock = 'Enter a whole number of units, zero or more.';
    if (form.shortDescription.trim() && form.shortDescription.trim().length < 5) {
      errs.shortDescription = 'Short description must be at least 5 characters';
    }
    if (form.description.trim() && form.description.trim().length < 10) {
      errs.description = 'Description must be at least 10 characters';
    }
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) {
      const form = e.currentTarget;
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    await onSubmit(form);
  };

  return (
    <form className={styles.form} onSubmit={handleSubmit}>
      {/* Basic Info */}
      <div className={styles.section}>
        <div className={styles.sectionTitle}>Basic Information</div>
        <div className={styles.grid}>
          <div className={`${styles.field} ${styles.gridFull}`}>
            <label htmlFor="product-name" className={styles.label}>
              Product Name <span className={styles.required}>*</span>
            </label>
            <TextField
              type="text"
              name="name" id="product-name"
              value={form.name}
              onChange={handleChange}
              className={styles.input} error={errors.name}
              placeholder="Enter product name"
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="product-slug" className={styles.label}>
              Slug <span className={styles.required}>*</span>
            </label>
            <TextField
              type="text"
              name="slug" id="product-slug"
              value={form.slug}
              onChange={handleChange}
              className={styles.input} error={errors.slug}
              placeholder="product-slug"
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="product-brand" className={styles.label}>
              Brand <span className={styles.required}>*</span>
            </label>
            <TextField
              type="text"
              name="brand" id="product-brand"
              value={form.brand}
              onChange={handleChange}
              className={styles.input} error={errors.brand}
              placeholder="Brand name"
            />
          </div>

          <div className={`${styles.field} ${styles.gridFull}`}>
            <label htmlFor="product-shortDescription" className={styles.label}>Short Description</label>
            <TextField
              type="text"
              name="shortDescription" id="product-shortDescription"
              value={form.shortDescription}
              onChange={handleChange}
              className={styles.input} error={errors.shortDescription}
              placeholder="Brief product description (5+ characters, or leave blank)"
            />
          </div>

          <div className={`${styles.field} ${styles.gridFull}`}>
            <label htmlFor="product-description" className={styles.label}>Full Description</label>
            <TextArea
              name="description" id="product-description" aria-invalid={!!errors.description} aria-describedby={errors.description ? 'description-error' : undefined}
              value={form.description}
              onChange={handleChange}
              className={`${styles.textarea} ${errors.description ? styles.inputError : ''}`}
              placeholder="Detailed product description (10+ characters, or leave blank)"
            />
            {errors.description && (
              <span id="description-error" className={styles.errorText}>{errors.description}</span>
            )}
          </div>
        </div>
      </div>

      {/* Pricing & Inventory */}
      <div className={styles.section}>
        <div className={styles.sectionTitle}>Pricing & Inventory</div>
        <div className={styles.grid}>
          <div className={styles.field}>
            <label htmlFor="product-price" className={styles.label}>
              Price (₹) <span className={styles.required}>*</span>
            </label>
            <TextField
              type="number"
              name="price" id="product-price"
              value={form.price}
              onChange={handleNumberChange}
              className={styles.input} error={errors.price}
              placeholder="0.00"
              min="0"
              step="0.01"
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="product-comparePrice" className={styles.label}>Compare Price (₹)</label>
            <TextField
              type="number"
              name="comparePrice" id="product-comparePrice"
              value={form.comparePrice}
              onChange={handleNumberChange}
              className={styles.input} error={errors.comparePrice}
              placeholder="0"
              min="0"
              step="1"
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="product-stock" className={styles.label}>
              Stock <span className={styles.required}>*</span>
            </label>
            <TextField
              type="number"
              name="stock" id="product-stock"
              value={form.stock}
              onChange={handleNumberChange}
              className={styles.input} error={errors.stock}
              placeholder="0"
              min="0"
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="product-category" className={styles.label}>
              Category <span className={styles.required}>*</span>
            </label>
            <Select
              disabled={categoryFailed}
              name="category"
              value={form.category}
              id="product-category" aria-label="Category" error={errors.category}
              onValueChange={category => {
                setForm(prev => ({ ...prev, category }));
                setErrors(prev => ({ ...prev, category: "" }));
              }}
              options={[
                { value: "", label: "Select category" },
                ...categories.map(c => ({ value: c._id, label: c.name })),
              ]}
            />
            {categoryFailed && (
              <StatusNotice variant="error" action={{ label: "Retry", onClick: () => setAttempt(n => n + 1) }}>
                Could not load categories.
              </StatusNotice>
            )}
            {errors.category && <span id="product-category-error" className={styles.errorText}>{errors.category}</span>}
          </div>
        </div>

      </div>

      {/* Images */}
      <div className={styles.section}>
        <div className={styles.sectionTitle}>Product Images</div>
        <ImageUploader
          images={form.images}
          onChange={(imgs) => setForm((prev) => ({ ...prev, images: imgs }))}
        />
      </div>

      {/* Specifications */}
      <div className={styles.section}>
        <div className={styles.sectionTitle}>Specifications</div>
        {form.specifications.map((spec, i) => (
          <div key={i} className={styles.specRow}>
            <TextField
              type="text"
              value={spec.key}
              onChange={(e) => updateSpec(i, 'key', e.target.value)}
              className={`${styles.input} ${styles.specInput}`}
              placeholder="Specification name"
            />
            <TextField
              type="text"
              value={spec.value}
              onChange={(e) => updateSpec(i, 'value', e.target.value)}
              className={`${styles.input} ${styles.specInput}`}
              placeholder="Value"
            />
            <button type="button" className={styles.specRemoveBtn} onClick={() => removeSpec(i)}>
              ✕
            </button>
          </div>
        ))}
        <button type="button" className={styles.addBtn} onClick={addSpec}>
          + Add Specification
        </button>
      </div>

      {/* Tags */}
      <div className={styles.section}>
        <div className={styles.sectionTitle}>Tags</div>
        <div className={styles.field}>
          <TextField
            type="text"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={handleTagKeyDown}
            className={styles.input}
            placeholder="Type a tag and press Enter"
          />
          {form.tags.length > 0 && (
            <div className={styles.tagsWrap}>
              {form.tags.map((tag) => (
                <span key={tag} className={styles.tag}>
                  {tag}
                  <button type="button" className={styles.tagRemove} onClick={() => removeTag(tag)}>
                    ✕
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className={styles.actions}>
        <button type="button" className={styles.cancelBtn} onClick={() => window.history.back()}>
          Cancel
        </button>
        <button type="submit" className={styles.submitBtn} disabled={isSubmitting}>
          {isSubmitting ? 'Saving...' : initialData ? 'Update Product' : 'Create Product'}
        </button>
      </div>
    </form>
  );
}

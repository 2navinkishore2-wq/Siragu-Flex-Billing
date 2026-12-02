import { useEffect, useMemo, useState } from 'react';
import { money } from '../lib/format';
import type { DimensionUnit, FixedSize, FramePrice } from '../lib/types';
import { useApp } from '../state/AppContext';
import { useToast } from '../state/ToastContext';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Icon,
  IconButton,
  Input,
  Modal,
  Select,
  Toggle,
} from '../components/ui';

interface RateRow {
  id: string;
  name: string;
  rate: string;
  active: boolean;
  savedRate: number | null;
}

interface FrameDraft {
  id?: string;
  width: string;
  height: string;
  unit: DimensionUnit;
  price: string;
}

const emptyFrame: FrameDraft = { width: '', height: '', unit: 'in', price: '' };
const SQFT_ORDER = ['flex', 'star', 'vinyl', 'sunpack'];

interface FixedDraft {
  id?: string;
  categoryId: string;
  name: string;
  width: string;
  height: string;
  unit: DimensionUnit;
  price: string;
  active: boolean;
}

export function Products() {
  const { data, applyCategoryRates, upsertFrame, deleteFrame, upsertFixedSize, deleteFixedSize, readOnly } = useApp();
  const { push } = useToast();
  const { categories, frames, settings, fixedSizes } = data;
  const symbol = settings.currencySymbol;

  const sqftCategories = useMemo(
    () =>
      SQFT_ORDER.map((name) => categories.find((category) => category.name.toLowerCase() === name)).filter(
        (category): category is NonNullable<typeof category> => Boolean(category),
      ),
    [categories],
  );
  const frameCategory = categories.find((category) => category.name.toLowerCase() === 'frame');

  const [rows, setRows] = useState<RateRow[]>([]);
  const [frameActive, setFrameActive] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [frameError, setFrameError] = useState<string | null>(null);
  const [draft, setDraft] = useState<FrameDraft | null>(null);
  const [frameFormError, setFrameFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<FramePrice | null>(null);

  // Fixed-size price lists: one independent list per printing product.
  const [fixedCategoryId, setFixedCategoryId] = useState('');
  const [fixedQuery, setFixedQuery] = useState('');
  const [fixedDraft, setFixedDraft] = useState<FixedDraft | null>(null);
  const [fixedFormError, setFixedFormError] = useState<string | null>(null);
  const [confirmFixedDelete, setConfirmFixedDelete] = useState<FixedSize | null>(null);

  useEffect(() => {
    setRows(
      sqftCategories.map((category) => ({
        id: category.id,
        name: category.name,
        rate: category.ratePerSqft ? String(category.ratePerSqft) : '',
        active: category.active,
        savedRate: category.ratePerSqft,
      })),
    );
  }, [sqftCategories]);

  useEffect(() => {
    setFrameActive(frameCategory?.active ?? true);
  }, [frameCategory?.active, frameCategory?.id]);

  const updateRow = (id: string, patch: Partial<RateRow>) => {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const saveRates = () => {
    setError(null);
    for (const row of rows) {
      const value = row.rate.trim() === '' ? null : Number(row.rate);
      if (value !== null && (!Number.isFinite(value) || value <= 0)) {
        setError(`Enter a valid ₹/sq.ft rate for ${row.name}, or leave it empty.`);
        return;
      }
      if (row.active && !value) {
        setError(`Enter a rate for ${row.name} before making it available for billing.`);
        return;
      }
    }
    const result = applyCategoryRates(
      rows.map((row) => ({
        categoryId: row.id,
        rate: row.rate.trim() === '' ? null : Number(row.rate),
        active: row.active,
      })),
    );
    if (!result.ok) {
      setError(result.error || 'The rates could not be saved.');
      push(result.error || 'The rates could not be saved.', 'error');
      return;
    }
    push('Selling rates saved.', 'success');
  };

  const resetRates = () => {
    setError(null);
    setRows(
      sqftCategories.map((category) => ({
        id: category.id,
        name: category.name,
        rate: category.ratePerSqft ? String(category.ratePerSqft) : '',
        active: category.active,
        savedRate: category.ratePerSqft,
      })),
    );
  };

  const saveFrameSection = () => {
    if (!frameCategory) return;
    setFrameError(null);
    const result = applyCategoryRates([
      { categoryId: frameCategory.id, rate: frameCategory.ratePerSqft, active: frameActive },
    ]);
    if (!result.ok) {
      setFrameError(result.error || 'The frame setting could not be saved.');
      return;
    }
    push(`Frame ${frameActive ? 'available' : 'hidden'} for billing.`, 'success');
  };

  const openNewFrame = () => {
    setFrameFormError(null);
    setDraft({ ...emptyFrame });
  };

  const openEditFrame = (frame: FramePrice) => {
    setFrameFormError(null);
    setDraft({
      id: frame.id,
      width: String(frame.width),
      height: String(frame.height),
      unit: frame.unit,
      price: String(frame.price),
    });
  };

  const saveFrame = () => {
    if (!draft) return;
    setFrameFormError(null);
    const width = Number(draft.width);
    const height = Number(draft.height);
    const price = Number(draft.price);
    if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
      setFrameFormError('Enter a width and height greater than zero.');
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      setFrameFormError('Enter the fixed price per piece.');
      return;
    }
    const unitLabel = draft.unit === 'in' ? 'in' : draft.unit;
    const result = upsertFrame({
      id: draft.id,
      name: `${width}×${height} ${unitLabel}`,
      width,
      height,
      unit: draft.unit,
      price,
      active: true,
    });
    if (!result.ok) {
      setFrameFormError(result.error || 'This frame size could not be saved.');
      return;
    }
    push(draft.id ? 'Frame price updated.' : 'Frame size added.', 'success');
    setDraft(null);
  };

  const doDelete = () => {
    if (!confirmDelete) return;
    const result = deleteFrame(confirmDelete.id);
    if (!result.ok) push(result.error || 'Could not delete the frame price.', 'error');
    else push('Frame price deleted.', 'success');
    setConfirmDelete(null);
  };

  useEffect(() => {
    if (!fixedCategoryId && sqftCategories[0]) setFixedCategoryId(sqftCategories[0].id);
  }, [sqftCategories, fixedCategoryId]);

  const activeFixedCategory = sqftCategories.find((category) => category.id === fixedCategoryId) || sqftCategories[0];

  const fixedRows = useMemo(() => {
    const needle = fixedQuery.trim().toLowerCase();
    return fixedSizes
      .filter((entry) => (activeFixedCategory ? entry.categoryId === activeFixedCategory.id : true))
      .filter((entry) => {
        if (!needle) return true;
        const size = `${entry.width}x${entry.height} ${entry.unit}`.toLowerCase();
        return entry.name.toLowerCase().includes(needle) || size.includes(needle) || needle === entry.unit;
      })
      .sort((a, b) => a.width - b.width || a.height - b.height || a.price - b.price);
  }, [fixedSizes, activeFixedCategory, fixedQuery]);

  const openNewFixed = () => {
    setFixedFormError(null);
    setFixedDraft({
      categoryId: activeFixedCategory?.id || '',
      name: '',
      width: '',
      height: '',
      unit: 'ft',
      price: '',
      active: true,
    });
  };

  const openEditFixed = (entry: FixedSize) => {
    setFixedFormError(null);
    setFixedDraft({
      id: entry.id,
      categoryId: entry.categoryId,
      name: entry.name,
      width: String(entry.width),
      height: String(entry.height),
      unit: entry.unit,
      price: String(entry.price),
      active: entry.active,
    });
  };

  const saveFixed = () => {
    if (!fixedDraft) return;
    setFixedFormError(null);
    if (!fixedDraft.categoryId) {
      setFixedFormError('Choose the product this fixed size belongs to.');
      return;
    }
    const result = upsertFixedSize({
      id: fixedDraft.id,
      categoryId: fixedDraft.categoryId,
      name: fixedDraft.name,
      width: Number(fixedDraft.width),
      height: Number(fixedDraft.height),
      unit: fixedDraft.unit,
      price: Number(fixedDraft.price),
      active: fixedDraft.active,
    });
    if (!result.ok) {
      setFixedFormError(result.error || 'This fixed size could not be saved.');
      return;
    }
    push(fixedDraft.id ? 'Fixed size updated.' : 'Fixed size added.', 'success');
    setFixedDraft(null);
  };

  const doDeleteFixed = () => {
    if (!confirmFixedDelete) return;
    const result = deleteFixedSize(confirmFixedDelete.id);
    if (!result.ok) push(result.error || 'Could not delete the fixed size.', 'error');
    else push('Fixed size deleted. Saved bills keep the price they were billed at.', 'success');
    setConfirmFixedDelete(null);
  };

  const categoryNameOf = (id: string) => categories.find((category) => category.id === id)?.name || 'Product';

  const sortedFrames = [...frames].sort((a, b) => a.width - b.width || a.height - b.height);
  const dirty = rows.some((row) => {
    const saved = row.savedRate ? String(row.savedRate) : '';
    return row.rate.trim() !== saved || row.active !== (sqftCategories.find((c) => c.id === row.id)?.active ?? true);
  });

  return (
    <>
      <div className="page-head">
        <div>
          <p className="page-eyebrow">Pricing control</p>
          <h1 className="page-title">Products &amp; Rates</h1>
          <p className="page-sub">Rates are stored in your account and used by every bill. The app never invents a price.</p>
        </div>
        <div className="page-actions">
          <Button variant="primary" icon="plus" onClick={openNewFrame} disabled={readOnly}>
            Add frame size
          </Button>
        </div>
      </div>

      <Card>
        <p className="formula-note">
          <strong>Square-feet formula:</strong> area = width (ft) × height (ft); line total = area × rate per sq.ft ×
          quantity. Flex, Star, Vinyl and Sunpack use this model (inches are converted). <strong>Frame:</strong> line
          total = fixed price per piece × quantity.
        </p>
      </Card>

      <Card
        title="Flex, Star, Vinyl & Sunpack rates"
        subtitle="One editable ₹/sq.ft rate per product. Saving a rate never changes whether it is available."
        actions={
          <Button icon="refresh" size="sm" onClick={resetRates} disabled={readOnly || !dirty}>
            Reset
          </Button>
        }
      >
        {error ? (
          <div className="alert alert-danger" style={{ marginBottom: 12 }}>
            <Icon name="about" />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="rate-grid">
          {rows.map((row) => (
            <div className="rate-card" key={row.id}>
              <div className="rate-card-head">
                <strong>{row.name}</strong>
                <Badge tone={row.savedRate ? 'success' : 'neutral'}>
                  {row.savedRate ? 'Available' : 'Not priced'}
                </Badge>
              </div>
              <Field label={`Rate (${symbol}/sq.ft)`}>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={row.rate}
                  disabled={readOnly}
                  onChange={(event) => updateRow(row.id, { rate: event.target.value })}
                  placeholder="0.00"
                  aria-label={`${row.name} rate per square foot`}
                />
              </Field>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={row.active}
                  disabled={readOnly}
                  onChange={(event) => updateRow(row.id, { active: event.target.checked })}
                />
                <span>Available for billing</span>
              </label>
              <p className="rate-saved">
                {row.savedRate
                  ? `Saved: ${money(row.savedRate, symbol)}/sq.ft · ${row.active ? 'available' : 'hidden'}`
                  : 'No rate saved yet'}
              </p>
            </div>
          ))}
        </div>

        <div className="section-actions">
          <Button variant="primary" icon="check" onClick={saveRates} disabled={readOnly}>
            Save Rates / விலையைச் சேமி
          </Button>
          <p className="small muted">Line total = width × height × rate × quantity. No minimum area, no hidden basis.</p>
        </div>
      </Card>

      <Card
        title="Fixed Size Price List / நிலையான அளவு விலைப்பட்டியல்"
        subtitle="Saved per-piece prices for Flex, Star, Vinyl and Sunpack. Each product keeps its own list; normal square-foot pricing stays available."
        actions={
          <Button icon="plus" size="sm" onClick={openNewFixed} disabled={readOnly || !sqftCategories.length}>
            Add fixed size
          </Button>
        }
      >
        <div className="toolbar">
          <Field label="Product">
            <Select
              value={activeFixedCategory?.id || ''}
              onChange={(event) => setFixedCategoryId(event.target.value)}
              aria-label="Product for fixed sizes"
            >
              {sqftCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Search saved sizes" className="toolbar-grow">
            <Input
              value={fixedQuery}
              onChange={(event) => setFixedQuery(event.target.value)}
              placeholder="Search preset name or size, e.g. 10x10"
            />
          </Field>
          <Button
            size="sm"
            icon="plus"
            variant="primary"
            onClick={openNewFixed}
            disabled={readOnly || !sqftCategories.length}
            style={{ alignSelf: 'flex-end' }}
          >
            Add fixed size
          </Button>
        </div>

        {fixedRows.length === 0 ? (
          <EmptyState
            icon="products"
            title={`No fixed sizes for ${activeFixedCategory?.name || 'this product'}`}
            message="Add your own width, height and fixed price per piece. Nothing is pre-filled and no default rate is created."
            action={
              !readOnly ? (
                <Button variant="primary" icon="plus" onClick={openNewFixed}>
                  Add fixed size
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Preset name</th>
                  <th>Width</th>
                  <th>Height</th>
                  <th>Unit</th>
                  <th className="num">Fixed price / piece</th>
                  <th>Status</th>
                  <th>Edit</th>
                  <th>Delete</th>
                </tr>
              </thead>
              <tbody>
                {fixedRows.map((entry) => (
                  <tr key={entry.id}>
                    <td className="cell-strong">{categoryNameOf(entry.categoryId)}</td>
                    <td>{entry.name || '—'}</td>
                    <td className="cell-strong">{entry.width}</td>
                    <td className="cell-strong">{entry.height}</td>
                    <td>{entry.unit === 'in' ? 'Inch' : entry.unit === 'ft' ? 'Feet' : entry.unit}</td>
                    <td className="num cell-strong">{money(entry.price, symbol)}</td>
                    <td>
                      <Badge tone={entry.active ? 'success' : 'neutral'}>{entry.active ? 'Active' : 'Inactive'}</Badge>
                    </td>
                    <td>
                      <IconButton
                        label={`Edit ${entry.width}×${entry.height} ${entry.unit}`}
                        icon="edit"
                        disabled={readOnly}
                        onClick={() => openEditFixed(entry)}
                      />
                    </td>
                    <td>
                      <IconButton
                        label={`Delete ${entry.width}×${entry.height} ${entry.unit}`}
                        icon="trash"
                        tone="danger"
                        disabled={readOnly}
                        onClick={() => setConfirmFixedDelete(entry)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="small muted" style={{ marginTop: 10 }}>
          Fixed price amount = fixed price per piece × quantity. Square feet are not charged again. Bills already saved keep
          their own captured price when a preset is edited later.
        </p>
      </Card>

      <Card
        title={
          <span className="title-with-badge">
            Frame {frameCategory ? <Badge tone={frameActive ? 'success' : 'neutral'}>{frameActive ? 'Active' : 'Hidden'}</Badge> : null}
          </span>
        }
        subtitle="Fixed price per piece. Every size and price is edited in the frame table below."
      >
        {frameError ? (
          <div className="alert alert-danger" style={{ marginBottom: 12 }}>
            <Icon name="about" />
            <span>{frameError}</span>
          </div>
        ) : null}
        <div className="frame-panel">
          <div className="frame-panel-info">
            <strong>Fixed frame pricing</strong>
            <span>
              {frames.length
                ? `Prices come from your ${frames.length}-size frame table. Edit a size to change its price.`
                : 'No frame sizes saved yet. Add your own sizes below — nothing is pre-filled.'}
            </span>
          </div>
          <Toggle
            checked={frameActive}
            onChange={setFrameActive}
            label="Available for billing"
            disabled={readOnly}
          />
          <div className="section-actions">
            <Button variant="primary" icon="check" onClick={saveFrameSection} disabled={readOnly}>
              Save
            </Button>
          </div>
        </div>
      </Card>

      <Card
        title="Frame Prices / பிரேம் விலைப்பட்டியல்"
        subtitle={
          frames.length
            ? `${frames.length} size${frames.length === 1 ? '' : 's'} · fixed price per piece · supplied prices are preserved`
            : 'Starts empty by design — add each size and its own price'
        }
        actions={
          <Button icon="plus" size="sm" onClick={openNewFrame} disabled={readOnly}>
            Add size
          </Button>
        }
        flush
      >
        {sortedFrames.length === 0 ? (
          <EmptyState
            icon="frames"
            title="No frame sizes yet"
            message="Add a width, height and fixed price. The default measurement is inches."
            action={
              !readOnly ? (
                <Button variant="primary" icon="plus" onClick={openNewFrame}>
                  Add frame size
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Width</th>
                  <th>Height</th>
                  <th>Unit</th>
                  <th className="num">Price per piece</th>
                  <th>Edit</th>
                  <th>Delete</th>
                </tr>
              </thead>
              <tbody>
                {sortedFrames.map((frame) => (
                  <tr key={frame.id}>
                    <td className="cell-strong">{frame.width}</td>
                    <td className="cell-strong">{frame.height}</td>
                    <td>{frame.unit === 'in' ? 'Inch' : frame.unit === 'ft' ? 'Feet' : frame.unit}</td>
                    <td className="num cell-strong">{money(frame.price, symbol)}</td>
                    <td>
                      <IconButton
                        label={`Edit ${frame.name}`}
                        icon="edit"
                        disabled={readOnly}
                        onClick={() => openEditFrame(frame)}
                      />
                    </td>
                    <td>
                      <IconButton
                        label={`Delete ${frame.name}`}
                        icon="trash"
                        tone="danger"
                        disabled={readOnly}
                        onClick={() => setConfirmDelete(frame)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(draft)}
        title={draft?.id ? 'Edit frame size' : 'Add frame size'}
        subtitle="Width, height and fixed price per piece — duplicates are refused"
        onClose={() => setDraft(null)}
        footer={
          <>
            <Button onClick={() => setDraft(null)}>Cancel</Button>
            <Button variant="primary" icon="check" onClick={saveFrame} disabled={readOnly}>
              Save price
            </Button>
          </>
        }
      >
        {frameFormError ? (
          <div className="alert alert-danger" style={{ marginBottom: 14 }}>
            <Icon name="about" />
            <span>{frameFormError}</span>
          </div>
        ) : null}
        {draft ? (
          <div className="form-grid">
            <Field label="Width">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={draft.width}
                onChange={(event) => setDraft({ ...draft, width: event.target.value })}
                placeholder="0"
                autoFocus
              />
            </Field>
            <Field label="Height">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={draft.height}
                onChange={(event) => setDraft({ ...draft, height: event.target.value })}
                placeholder="0"
              />
            </Field>
            <Field label="Unit" hint="Inches by default, like the counter app">
              <Select
                value={draft.unit}
                onChange={(event) => setDraft({ ...draft, unit: event.target.value as DimensionUnit })}
              >
                <option value="in">Inch</option>
                <option value="ft">Feet</option>
                <option value="cm">cm</option>
                <option value="mm">mm</option>
              </Select>
            </Field>
            <Field label={`Price per piece (${symbol})`}>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={draft.price}
                onChange={(event) => setDraft({ ...draft, price: event.target.value })}
                placeholder="0.00"
              />
            </Field>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(fixedDraft)}
        title={fixedDraft?.id ? 'Edit fixed size' : 'Add fixed size'}
        subtitle="Product, size and the fixed selling price per piece — duplicates for the same product are refused"
        onClose={() => setFixedDraft(null)}
        footer={
          <>
            <Button onClick={() => setFixedDraft(null)}>Cancel</Button>
            <Button variant="primary" icon="check" onClick={saveFixed} disabled={readOnly}>
              Save fixed size
            </Button>
          </>
        }
      >
        {fixedFormError ? (
          <div className="alert alert-danger" style={{ marginBottom: 14 }}>
            <Icon name="about" />
            <span>{fixedFormError}</span>
          </div>
        ) : null}
        {fixedDraft ? (
          <div className="form-grid">
            <Field label="Product category">
              <Select
                value={fixedDraft.categoryId}
                onChange={(event) => setFixedDraft({ ...fixedDraft, categoryId: event.target.value })}
              >
                {sqftCategories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Preset name (optional)">
              <Input
                value={fixedDraft.name}
                onChange={(event) => setFixedDraft({ ...fixedDraft, name: event.target.value })}
                placeholder="e.g. Standard banner"
              />
            </Field>
            <Field label="Width">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={fixedDraft.width}
                onChange={(event) => setFixedDraft({ ...fixedDraft, width: event.target.value })}
                placeholder="0"
                autoFocus
              />
            </Field>
            <Field label="Height">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={fixedDraft.height}
                onChange={(event) => setFixedDraft({ ...fixedDraft, height: event.target.value })}
                placeholder="0"
              />
            </Field>
            <Field label="Unit">
              <Select
                value={fixedDraft.unit}
                onChange={(event) => setFixedDraft({ ...fixedDraft, unit: event.target.value as DimensionUnit })}
              >
                <option value="ft">Feet</option>
                <option value="in">Inch</option>
              </Select>
            </Field>
            <Field label={`Fixed selling price per piece (${symbol})`}>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={fixedDraft.price}
                onChange={(event) => setFixedDraft({ ...fixedDraft, price: event.target.value })}
                placeholder="0.00"
              />
            </Field>
            <label className="check-row span-2">
              <input
                type="checkbox"
                checked={fixedDraft.active}
                disabled={readOnly}
                onChange={(event) => setFixedDraft({ ...fixedDraft, active: event.target.checked })}
              />
              <span>Active — show this fixed size in the New Bill selector</span>
            </label>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmFixedDelete)}
        title={`Delete fixed size ${confirmFixedDelete ? `${confirmFixedDelete.width}×${confirmFixedDelete.height} ${confirmFixedDelete.unit}` : ''}?`}
        message="Saved bills keep the price they were billed at. Only future bills lose this preset."
        confirmLabel="Delete fixed size"
        tone="danger"
        onConfirm={doDeleteFixed}
        onCancel={() => setConfirmFixedDelete(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title={`Delete frame ${confirmDelete?.name || 'size'}?`}
        message="Bills already saved keep the price they were billed at."
        confirmLabel="Delete frame price"
        tone="danger"
        onConfirm={doDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </>
  );
}

'use client';
import { AdminPager } from './AdminPager';
import { getPlateStatusLabel, PLATE_STATUS_OPTIONS } from './statusLabels';
import { ClipboardEvent, useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, Plus, Save, Search, Sparkles, Undo2 } from 'lucide-react';

export type GridPlate = {
  id: string;
  updatedAt?: string;
  number: string;
  province: string;
  provinceCode: string;
  vehicleType: string;
  price: string;
  originalPrice?: string | null;
  description?: string | null;
  descriptionHtml?: string | null;
  status: string;
  published: boolean;
  vip: boolean;
  featured: boolean;
  sku: string;
  slug: string;
};

type PatchRow = {
  price?: string;
  status?: string;
  published?: boolean;
  vip?: boolean;
  featured?: boolean;
  province?: string;
};

export function ExcelGrid({
  plates,
  page,
  pages,
  pageLoading,
  onPage,
  query,
  onQuery,
  api,
  onReload,
  onCreate,
  onEdit,
  onArchive,
  onError,
  onToast,
}: {
  plates: GridPlate[];
  page: number;
  pages: number;
  pageLoading: boolean;
  onPage: (page: number) => void;
  query: string;
  onQuery: (query: string) => void;
  api: (path: string, init?: RequestInit) => Promise<unknown>;
  onReload: () => Promise<void>;
  onCreate?: () => void;
  onEdit?: (p: GridPlate) => void;
  onArchive?: (p: GridPlate) => void;
  onError: (msg: string) => void;
  onToast: (msg: string) => void;
}) {
  const [dirty, setDirty] = useState<Record<string, PatchRow>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [fullscreen, setFullscreen] = useState(false);
  const [fontSize, setFontSize] = useState(13.5);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);


  const dirtyCount = Object.keys(dirty).length;

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirtyCount > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirtyCount]);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  function mark(id: string, field: keyof PatchRow, value: unknown) {
    setDirty((prev) => ({
      ...prev,
      [id]: { ...(prev[id] ?? {}), [field]: value },
    }));
  }

  function getVal<K extends keyof PatchRow>(p: GridPlate, field: K): GridPlate[K] {
    const d = dirty[p.id];
    if (d && d[field] !== undefined) return d[field] as GridPlate[K];
    return p[field];
  }

  function handleMultiPaste(startIndex: number, field: 'province' | 'price', e: ClipboardEvent<HTMLInputElement>) {
    const raw = e.clipboardData.getData('text');
    const lines = raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (lines.length <= 1) return;
    e.preventDefault();
    const cells = lines.slice(0, visiblePlates.length - startIndex).map(line => line.split('\t')[0].trim());
    if (field === 'price' && cells.some(value => !/^\d{1,15}$/.test(value))) {
      onError('Không thể dán bảng: giá phải là số nguyên không âm, tối đa 15 chữ số.');
      return;
    }
    cells.forEach((value, offset) => {
      const target = visiblePlates[startIndex + offset];
      if (target) mark(target.id, field, value);
    });
    onToast(`Đã dán ${cells.length} dòng từ clipboard.`);
  }

  async function saveDirty() {
    if (!dirtyCount || savingRef.current) return;
    const rows = Object.entries(dirty).map(([id, patch]) => ({ id, ...patch }));
    if (rows.some(row => row.price !== undefined && !/^\d{1,15}$/.test(row.price))) {
      onError('Giá phải là số nguyên không âm, tối đa 15 chữ số.');
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const { updated } = await api('/admin/plates/batch-edit', { method: 'PATCH', body: JSON.stringify({ rows }) }) as { updated: number };
      setDirty({});
      onToast(`Đã cập nhật ${updated} dòng.`);
      await onReload();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Lưu hàng loạt thất bại.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function bulkAction(action: 'publish' | 'hide' | 'vip') {
    if (!selected.size || savingRef.current || dirtyCount) return;
    const ids = [...selected];
    savingRef.current = true;
    setSaving(true);
    try {
      const { updated } = await api('/admin/plates/bulk-update', {
        method: 'POST',
        body: JSON.stringify({
          ids,
          ...(action === 'publish' ? { published: true } : {}),
          ...(action === 'hide' ? { published: false } : {}),
          ...(action === 'vip' ? { vip: true } : {}),
        }),
      }) as { updated: number };
      setSelected(new Set());
      onToast(`Đã cập nhật ${updated} biển số.`);
      await onReload();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Thao tác hàng loạt thất bại.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function reclassify() {
    try {
      const res = (await api('/admin/plates/reclassify?preview=false', { method: 'POST' })) as { updated: number };
      onToast(`Đã chạy lại phân loại cho ${res.updated} biển số.`);
      await onReload();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Phân loại lại thất bại.');
    }
  }

  const visiblePlates = plates;

  return (
    <section
      className={fullscreen ? 'adminPanel excelFullscreen' : 'adminPanel'}
      role={fullscreen ? 'dialog' : undefined}
      aria-modal={fullscreen ? true : undefined}
      aria-label={fullscreen ? 'Bảng dữ liệu kho biển số toàn màn hình' : undefined}
    >
      <div className="panelHeading excelHeading">
        <div>
          <h2>Bảng dữ liệu kho biển số</h2>
          <small>
            {onEdit && 'Chỉnh sửa trực tiếp và dán nhiều dòng từ Excel · '}
            <span role="status">{dirtyCount > 0 ? `${dirtyCount} dòng chưa lưu` : `${plates.length} dòng trên trang`}</span>
          </small>
        </div>

        {onCreate && <button type="button" className="admBtn admBtnPrimary" onClick={onCreate} disabled={saving}>
          <Plus size={16} aria-hidden="true" /> Thêm biển số
        </button>}
      </div>
      <div className="excelToolbar">
        <div className="adminSearchField">
          <Search size={16} aria-hidden="true" />
          <input
            className="admInput"
            value={query}
            disabled={dirtyCount > 0 || saving}
            onChange={(e) => { setSelected(new Set()); onQuery(e.target.value); }}
            placeholder="Lọc nhanh biển, SKU, tỉnh…"
            aria-label="Lọc nhanh trong bảng"
          />
        </div>
          <select
            className="admInput"
            value={fontSize}
            onChange={(e) => setFontSize(Number(e.target.value))}
            aria-label="Cỡ chữ bảng"
          >
            <option value={12}>12px</option>
            <option value={13.5}>13.5px</option>
            <option value={15}>15px</option>
          </select>
          {onEdit && <button type="button" className="admBtn" onClick={() => void reclassify()} title="Chạy lại thuật toán phân loại">
            <Sparkles size={15} aria-hidden="true" />
            <span>Phân loại lại</span>
          </button>}
          {onEdit && dirtyCount > 0 && (
            <>
              <button type="button" className="admBtn" disabled={saving} onClick={() => setDirty({})} title="Hoàn tác thay đổi chưa lưu">
                <Undo2 size={15} aria-hidden="true" />
                <span>Hoàn tác</span>
              </button>
              <button type="button" className="admBtn admBtnPrimary" onClick={() => void saveDirty()} disabled={saving}>
                <Save size={15} aria-hidden="true" />
                <span>{saving ? 'Đang lưu…' : `Lưu (${dirtyCount})`}</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="admBtn"
            onClick={() => setFullscreen((f) => !f)}
            aria-label={fullscreen ? 'Thu nhỏ bảng' : 'Mở rộng toàn màn hình'}
          >
            {fullscreen ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
          </button>
      </div>

      {onEdit && selected.size > 0 && (
        <div className="excelBulkBar">
          <b>Đã chọn {selected.size} dòng:</b>
          <button type="button" className="admBtn" disabled={saving || dirtyCount > 0} onClick={() => void bulkAction('publish')}>Công khai</button>
          <button type="button" className="admBtn" disabled={saving || dirtyCount > 0} onClick={() => void bulkAction('hide')}>Ẩn</button>
          <button type="button" className="admBtn" disabled={saving || dirtyCount > 0} onClick={() => void bulkAction('vip')}>Đánh dấu VIP</button>
          <button type="button" className="admBtn" onClick={() => setSelected(new Set())}>Bỏ chọn</button>
        </div>
      )}

      <div className="tableScroll excelTableScroll" role="region" aria-label="Dữ liệu kho biển số" tabIndex={0} aria-busy={pageLoading || saving}>
        <table style={{ fontSize: `${fontSize}px` }}>
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                 aria-label="Chọn tất cả"
                 hidden={!onEdit}
                  checked={visiblePlates.length > 0 && visiblePlates.every((p) => selected.has(p.id))}
                  onChange={(e) => {
                    if (e.target.checked) setSelected(new Set(visiblePlates.map((p) => p.id)));
                    else setSelected(new Set());
                  }}
                />
              </th>
              <th>Biển số / SKU</th>
              <th>Tỉnh thành</th>
              <th>Giá (VNĐ)</th>
              <th>Trạng thái</th>
              <th>Công khai</th>
              <th>VIP</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {visiblePlates.map((p, rowIdx) => {
              const isDirty = Boolean(dirty[p.id]);
              return (
                <tr key={p.id} className={isDirty ? 'excelDirtyRow' : undefined}>
                  <td>
                    <input
                      type="checkbox"
                     aria-label={`Chọn biển số ${p.number}`}
                     hidden={!onEdit}
                      checked={selected.has(p.id)}
                      onChange={(e) => {
                        const next = new Set(selected);
                        if (e.target.checked) next.add(p.id);
                        else next.delete(p.id);
                        setSelected(next);
                      }}
                    />
                  </td>
                  <td>
                    <b>{p.number}</b>
                    <small>{p.sku}</small>
                  </td>
                  <td>
                   {onEdit ? <input
                     className="excelCellInput excelProvInput"
                      aria-label={`Tỉnh thành của ${p.number}`}
                      disabled={saving}
                      value={getVal(p, 'province')}
                      onChange={(e) => mark(p.id, 'province', e.target.value)}
                      onPaste={(e) => handleMultiPaste(rowIdx, 'province', e)}
                   /> : p.province}
                  </td>
                  <td>
                   {onEdit ? <input
                     type="number"
                      className="excelCellInput excelPriceInput"
                      aria-label={`Giá của ${p.number}`}
                      disabled={saving}
                      value={getVal(p, 'price')}
                      onChange={(e) => mark(p.id, 'price', e.target.value)}
                      onPaste={(e) => handleMultiPaste(rowIdx, 'price', e)}
                   /> : Number(p.price).toLocaleString('vi-VN')}
                  </td>
                  <td>
                   {onEdit ? <select
                      className="excelCellInput"
                      aria-label={`Trạng thái của ${p.number}`}
                      disabled={saving}
                      value={getVal(p, 'status')}
                      onChange={(e) => mark(p.id, 'status', e.target.value)}
                    >
                      {PLATE_STATUS_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {getPlateStatusLabel(s)}
                        </option>
                      ))}
                   </select> : getPlateStatusLabel(p.status)}
                  </td>
                  <td>
                   {onEdit ? <input
                     type="checkbox"
                     aria-label={`Công khai ${p.number}`}
                      disabled={saving}
                      checked={Boolean(getVal(p, 'published'))}
                      onChange={(e) => mark(p.id, 'published', e.target.checked)}
                   /> : p.published ? 'Có' : 'Không'}
                  </td>
                  <td>
                   {onEdit ? <input
                     type="checkbox"
                     aria-label={`VIP ${p.number}`}
                      disabled={saving}
                      checked={Boolean(getVal(p, 'vip'))}
                      onChange={(e) => mark(p.id, 'vip', e.target.checked)}
                   /> : p.vip ? 'Có' : 'Không'}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '8px' }}>
                     {onEdit && <button type="button" className="admBtn" aria-label={`Sửa biển số ${p.number}`} onClick={() => onEdit(p)}>Sửa</button>}
                     {onArchive && <button type="button" className="admBtn" aria-label={`Ẩn biển số ${p.number}`} onClick={() => onArchive(p)}>Ẩn</button>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!visiblePlates.length && !pageLoading && <p className="emptyAdmin">Chưa có biển số phù hợp.</p>}
      </div>
      <AdminPager label="Phân trang kho biển số" page={page} pages={pages} busy={pageLoading || saving || dirtyCount > 0} onPage={(next) => {
        setSelected(new Set());
        onPage(next);
      }} />
      {dirtyCount > 0 && pages > 1 && <small>Lưu các dòng đang sửa trước khi chuyển trang.</small>}
    </section>
  );
}

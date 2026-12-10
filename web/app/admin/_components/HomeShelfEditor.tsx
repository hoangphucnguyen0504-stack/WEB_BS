'use client';
import { useAdminAction } from './AdminActionDialog';
import { AdminWorkspaceNav } from './AdminWorkspaceNav';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Image as ImageIcon, Newspaper } from 'lucide-react';
import { AdminPager } from './AdminPager';
import { SHELF_PLACEMENT_META, type ShelfPlacement } from '../../_lib/bannerConfig';
import {
  HOME_NEWS_FILTERS,
  HOME_NEWS_LAYOUTS,
  type HomeNewsConfig,
  type HomeNewsFilter,
  type HomeNewsLayout,
  readHomeNewsConfig,
} from '../../_lib/homeNewsConfig';
import { createShelfId, maxHomeShelfColumns, readHomeShelves, shelfBackgroundDirections, shelfFilters, type HomeShelf, type NormalizedHomeShelf } from '../../_lib/homeShelves';

const emptyShelf: HomeShelf = { id: '', title: '', filter: 'all', value: '' };

export type LinkedShelfBannerSummary = {
  id: string;
  title: string;
  homeShelfId?: string | null;
  shelfPlacement?: string | null;
  active: boolean;
};

export function HomeShelfEditor({
  value,
  save,
  linkedBanners = [],
  onManageBanners,
  newsConfigValue,
  saveNewsConfig,
  postCategories = [],
  onManageNews,
}: {
  value: unknown;
  save: (rows: NormalizedHomeShelf[]) => Promise<unknown>;
  linkedBanners?: LinkedShelfBannerSummary[];
  onManageBanners?: (shelfId: string) => void;
  newsConfigValue?: unknown;
  saveNewsConfig?: (cfg: HomeNewsConfig) => Promise<unknown>;
  postCategories?: { id: string; slug: string; name: string }[];
  onManageNews?: () => void;
}) {
  const [rows, setRows] = useState<NormalizedHomeShelf[]>(() => readHomeShelves(value));
  const [newsCfg, setNewsCfg] = useState<HomeNewsConfig>(() => readHomeNewsConfig(newsConfigValue));
  const [savingNewsCfg, setSavingNewsCfg] = useState(false);
  const [newsMsg, setNewsMsg] = useState('');
  const [draft, setDraft] = useState<HomeShelf>(emptyShelf);
  const [panel, setPanel] = useState<'plates' | 'news'>('plates');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [requestedPage, setPage] = useState(1);
  const pageSize = 10;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(requestedPage, pages);
  const offset = (page - 1) * pageSize;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);
  const openAction = useAdminAction();
  const initialDraft = useRef<typeof draft | null>(null);
  const [editorError, setEditorError] = useState('');
  const [discardDraft, setDiscardDraft] = useState(false);

  useEffect(() => {
    setRows(readHomeShelves(value));
    setDirty(false);
  }, [value]);

  async function persistRows(nextRows: NormalizedHomeShelf[], successText: string) {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    setMessage('');
    try {
      await save(nextRows);
      setDirty(false);
      setMessage(successText);
      return true;
    } catch (error) {
      setDirty(true);
      setMessage(error instanceof Error ? error.message : 'Không lưu được cấu hình.');
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function openEditor(index: number | null) {
    setEditingIndex(index);
    if (index === null) setPage(Math.ceil((rows.length + 1) / pageSize));
    const next = index === null ? { ...emptyShelf } : { ...rows[index] };
    initialDraft.current = next;
    setDraft(next);
    setEditorError('');
    setDiscardDraft(false);
    dialog.current?.showModal();
  }

  function closeEditor() {
    if (saving.current) return;
    if (JSON.stringify(draft) !== JSON.stringify(initialDraft.current)) setDiscardDraft(true);
    else dialog.current?.close();
  }

  async function applyDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || discardDraft) return;
    const title = draft.title.trim();
    const val = draft.value.trim();
    if (!title || ((draft.filter === 'province' || draft.filter === 'category') && !val)) {
      setEditorError('Vui lòng nhập tiêu đề và giá trị bộ lọc bắt buộc.');
      return;
    }
    const stableId = draft.id?.trim() || createShelfId(val || title);
    const row: NormalizedHomeShelf = {
      id: stableId,
      title,
      filter: draft.filter,
      value: val,
      columns: draft.columns,
      backgroundColor: draft.backgroundColor,
      backgroundDirection: draft.backgroundDirection,
    };
    const nextRows =
      editingIndex === null
        ? [...rows, row]
        : rows.map((item, index) => (index === editingIndex ? row : item));
    saving.current = true;
    setBusy(true);
    setEditorError('');
    try {
      await save(nextRows);
      setRows(nextRows);
      setDirty(false);
      setMessage('Đã lưu các khối biển số lên trang chủ.');
      dialog.current?.close();
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'Không lưu được cấu hình.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= rows.length) return;
    const nextRows = [...rows];
    [nextRows[index], nextRows[target]] = [nextRows[target], nextRows[index]];
    setRows(nextRows);
    setDirty(true);
    void persistRows(nextRows, 'Đã cập nhật thứ tự khối lên trang chủ.');
  }

  async function saveRows() {
    await persistRows(rows, 'Đã lưu các khối biển số trên trang chủ.');
  }

  async function saveNewsSection(event: FormEvent) {
    event.preventDefault();
    if (!saveNewsConfig) return;
    setSavingNewsCfg(true);
    setNewsMsg('');
    try {
      const normalized: HomeNewsConfig = {
        ...newsCfg,
        heading: newsCfg.heading.trim() || 'Kiến thức mới nhất',
        limit: Math.min(12, Math.max(2, Math.round(newsCfg.limit || 4))),
      };
      await saveNewsConfig(normalized);
      setNewsCfg(normalized);
      setNewsMsg('Đã lưu cấu hình hiển thị khối Tin tức & Kiến thức trên trang chủ.');
    } catch (error) {
      setNewsMsg(error instanceof Error ? error.message : 'Không lưu được cấu hình tin tức.');
    } finally {
      setSavingNewsCfg(false);
    }
  }

  return (
    <div className="adminCatalog">
    <AdminWorkspaceNav label="Cấu hình khối trang chủ" active={panel} onChange={setPanel} items={[
      ['plates', 'Khối biển số'],
      ...(saveNewsConfig ? [['news', 'Khối tin tức'] as const] : []),
    ]} />
    <section className="adminPanel homeShelfEditor" hidden={panel !== 'plates'}>
      <div className="panelHeading">
        <h2>Khối biển số ({rows.length})</h2>
        <div className="homeShelfEditorActions">
        <button type="button" className="admBtn admBtnPrimary" disabled={busy} onClick={() => openEditor(null)}>Thêm khối</button>
        <button type="button" className={dirty ? 'admBtn admBtnPrimary' : 'admBtn'} disabled={busy || !dirty} onClick={() => void saveRows()}>
          {busy ? 'Đang lưu…' : 'Lưu danh sách'}
        </button>
      </div>
      </div>

      {rows.length > 0 ? (
        <div className="tableScroll">
          <table>
            <thead><tr><th scope="col">STT</th><th scope="col">Tiêu đề</th><th scope="col">Bộ lọc</th><th scope="col">Banner liên kết</th><th scope="col">Thao tác</th></tr></thead>
            <tbody>
              {rows.slice(offset, offset + pageSize).map((row, relativeIndex) => {
                const index = offset + relativeIndex;
                const matched = linkedBanners.filter((b) => b.homeShelfId === row.id);
                const activeCount = matched.filter((b) => b.active).length;
                const placementNames = Array.from(
                  new Set(
                    matched
                      .map((b) => SHELF_PLACEMENT_META[(b.shelfPlacement ?? 'ABOVE') as ShelfPlacement]?.shortLabel)
                      .filter(Boolean),
                  ),
                );
                return (
                <tr key={row.id}>
                  <td>{index + 1}</td>
                  <td>
                    <div><b>{row.title}</b></div>
                    <small className="admHelperText">Mã khối: <code>{row.id}</code></small>
                  </td>
                  <td>{shelfFilters[row.filter]}{row.value ? `: ${row.value}` : ''}</td>
                  <td>
                    {matched.length > 0 ? (
                      <div style={{ display: 'grid', gap: '4px' }}>
                        <span className={activeCount > 0 ? 'admStatusTag admStatus-live' : 'admStatusTag admStatus-off'}>
                          {activeCount}/{matched.length} banner bật
                        </span>
                        <small className="admHelperText">{placementNames.join(', ')}</small>
                         {activeCount > 1 && <small className="admHelperText">Tối đa 2 banner mỗi lượt ở mỗi vị trí</small>}
                      </div>
                    ) : (
                      <small className="admHelperText">Chưa gắn banner</small>
                    )}
                  </td>
                  <td>
                    <div className="homeShelfEditorActions">
                      {onManageBanners && (
                        <button type="button" className="admBtn" disabled={busy} onClick={() => onManageBanners(row.id)}>
                          <ImageIcon size={14} aria-hidden="true" />
                          <span>Cấu hình Banner</span>
                        </button>
                      )}
                      <button type="button" className="admBtn" disabled={busy} onClick={() => openEditor(index)}>Sửa</button>
                      <button type="button" className="admBtn" disabled={busy || index === 0} onClick={() => move(index, -1)}>Lên</button>
                      <button type="button" className="admBtn" disabled={busy || index === rows.length - 1} onClick={() => move(index, 1)}>Xuống</button>
                      <button type="button" className="admBtn" disabled={busy} onClick={() => openAction({
                        title: 'Xóa khối trang chủ',
                        description: row.title,
                        label: 'Xóa khối',
                        danger: true,
                        submit: async () => {
                          const nextRows = rows.filter((_, i) => index !== i);
                          await save(nextRows);
                          setRows(nextRows);
                          setDirty(false);
                          setMessage('Đã xóa khối và cập nhật trang chủ.');
                        },
                      })}>Xóa</button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : <p>Chưa có khối biển số.</p>}

      <AdminPager label="Phân trang khối biển số" page={page} pages={pages} busy={busy} onPage={setPage} />
      {dirty && <small>Có thay đổi chưa lưu lên trang chủ.</small>}
      {message && <p role="status">{message}</p>}

      <dialog ref={dialog} className="adminPanel homeShelfDialog adminFormDialog" data-size="compact"
        aria-labelledby="shelf-editor-heading" aria-busy={busy}
        onCancel={event => { event.preventDefault(); closeEditor(); }}>
        <form className="plateForm" onSubmit={applyDraft}>
          <h2 id="shelf-editor-heading">{editingIndex === null ? 'Thêm khối biển số' : 'Sửa khối biển số'}</h2>
          <fieldset className="adminDialogFields" disabled={busy || discardDraft}>
          <label>Tiêu đề<input value={draft.title} required maxLength={160} onChange={event => setDraft({ ...draft, title: event.target.value })} /></label>
          <label>Bộ lọc<select value={draft.filter} onChange={event => setDraft({ ...draft, filter: event.target.value as HomeShelf['filter'], value: '' })}>
            {Object.entries(shelfFilters).map(([filter, label]) => <option key={filter} value={filter}>{label}</option>)}
          </select></label>
          {(draft.filter === 'province' || draft.filter === 'category') && (
            <label>{draft.filter === 'province' ? 'Tên tỉnh hoặc mã tỉnh' : 'Mã danh mục (ví dụ: ngu-quy)'}
              <input value={draft.value} required maxLength={80} onChange={event => setDraft({ ...draft, value: event.target.value })} />
            </label>
          )}
          <label>Số sản phẩm mỗi hàng
            <select value={draft.columns ?? ''} onChange={event => setDraft({
              ...draft,
              columns: event.target.value ? Number(event.target.value) : undefined,
            })}>
              <option value="">Tự động theo chiều rộng</option>
              {Array.from({ length: maxHomeShelfColumns }, (_, index) => index + 1).map(columns => (
                <option key={columns} value={columns}>{columns}</option>
              ))}
            </select>
          </label>
          <label className="checkLabel">
            <input type="checkbox" checked={Boolean(draft.backgroundColor)}
              onChange={event => setDraft({ ...draft, backgroundColor: event.target.checked ? '#ffffff' : undefined, backgroundDirection: undefined })} />
            Dùng màu nền riêng
          </label>
          {draft.backgroundColor && (
            <>
              <label>Màu nền khối
                <input type="color" value={draft.backgroundColor}
                  onChange={event => setDraft({ ...draft, backgroundColor: event.target.value })} />
              </label>
              <label>Hướng làm tối nền
                <select value={draft.backgroundDirection ?? ''} onChange={event => setDraft({
                  ...draft,
                  backgroundDirection: (event.target.value || undefined) as HomeShelf['backgroundDirection'],
                })}>
                  <option value="">Màu nền đồng nhất</option>
                  {Object.entries(shelfBackgroundDirections).map(([direction, label]) => (
                    <option key={direction} value={direction}>{label}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          </fieldset>
          {editorError && <p className="adminError" role="alert">{editorError}</p>}
          {discardDraft && <p role="status">Bỏ dữ liệu chưa lưu và đóng hộp thoại?</p>}
          <div className="adminDialogActions">
            {discardDraft ? <>
              <button type="button" className="admBtn" onClick={() => setDiscardDraft(false)}>Tiếp tục chỉnh sửa</button>
              <button type="button" className="admBtn admBtnDanger" onClick={() => dialog.current?.close()}>Bỏ thay đổi</button>
            </> : <>
              <button type="button" className="admBtn" disabled={busy} onClick={closeEditor}>Hủy</button>
              <button type="submit" className="admBtn admBtnPrimary" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu khối'}</button>
            </>}
          </div>
        </form>
      </dialog>
    </section>

    {saveNewsConfig && (
      <section className="adminPanel" hidden={panel !== 'news'}>
        <div className="panelHeading">
          <div>
            <h2>Khối tin tức &amp; kiến thức</h2>
            <small>Cấu hình số lượng, bố cục hiển thị và nguồn bài viết tự động đồng bộ lên trang chủ</small>
          </div>
          {onManageNews && (
            <button type="button" className="admBtn" onClick={onManageNews}>
              <Newspaper size={14} aria-hidden="true" />
              <span>Quản lý bài viết</span>
            </button>
          )}
        </div>
        <form className="plateForm" onSubmit={(e) => void saveNewsSection(e)}>
          <div className="formPair">
            <label className="checkLabel">
              <input
                type="checkbox"
                checked={newsCfg.enabled}
                onChange={(e) => setNewsCfg({ ...newsCfg, enabled: e.target.checked })}
              />
              <span>Hiển thị khối Tin tức &amp; Kiến thức trên trang chủ</span>
            </label>
            <label>
              Tiêu đề hiển thị *
              <input
                required
                maxLength={160}
                value={newsCfg.heading}
                onChange={(e) => setNewsCfg({ ...newsCfg, heading: e.target.value })}
              />
            </label>
          </div>

          <div className="formPair">
            <label>
              Cách hiển thị bài viết
              <select
                value={newsCfg.layout}
                onChange={(e) => setNewsCfg({ ...newsCfg, layout: e.target.value as HomeNewsLayout })}
              >
                {Object.entries(HOME_NEWS_LAYOUTS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Số lượng bài viết hiển thị (2–12)
              <input
                type="number"
                min={2}
                max={12}
                value={newsCfg.limit}
                onChange={(e) => setNewsCfg({ ...newsCfg, limit: Number.parseInt(e.target.value || '4', 10) || 4 })}
              />
            </label>
          </div>

          <div className="formPair">
            <label>
              Nguồn lọc bài viết
              <select
                value={newsCfg.filter}
                onChange={(e) => setNewsCfg({ ...newsCfg, filter: e.target.value as HomeNewsFilter })}
              >
                {Object.entries(HOME_NEWS_FILTERS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {newsCfg.filter === 'category' && (
              <label>
                Chọn chuyên mục hiển thị
                <select
                  value={newsCfg.categorySlug}
                  onChange={(e) => setNewsCfg({ ...newsCfg, categorySlug: e.target.value })}
                >
                  <option value="">-- Tất cả chuyên mục --</option>
                  {postCategories.map((c) => (
                    <option key={c.id} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <div className="homeShelfEditorActions">
            <button type="submit" className="admBtn admBtnPrimary" disabled={savingNewsCfg}>
              {savingNewsCfg ? 'Đang lưu…' : 'Lưu cấu hình khối Tin tức'}
            </button>
          </div>
          {newsMsg && <p role="status">{newsMsg}</p>}
        </form>
      </section>
    )}

    </div>
  );
}

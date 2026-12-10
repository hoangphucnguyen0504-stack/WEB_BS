'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { SOLD_PLATES_PATH, SoldPlateArticle, type SoldPlate, type SoldPlateEntry } from '../../_components/SoldPlateArticle';
import { AdminFormDialog, openAdminForm } from './AdminFormDialog';
import { NewsRichEditor } from './NewsRichEditor';

const endpoint = '/admin/sold-plates';
const dialogId = 'sold-plate-editor';
const deleteDialogId = 'sold-plate-delete';

type AdminPlate = SoldPlate & { id: string; status: string; deletedAt: string | null };
type Row = SoldPlateEntry & { id: string; visible: boolean; plate: AdminPlate };
type List = { items: Row[]; total: number; pages: number };
type Editor = { id?: string; visible?: boolean; plate: AdminPlate | null; title: string; content: string; publishedAt: string | null };
type Preview = Pick<Editor, 'title' | 'content'>;

const emptyEditor: Editor = { plate: null, title: '', content: '', publishedAt: null };
const isEligible = (plate: AdminPlate) => plate.status === 'SOLD' && !plate.deletedAt;
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Thao tác thất bại.';

export function SoldPlatesManager({ api, onToast, canManage, canPublish }: {
  api: (path: string, init?: RequestInit) => Promise<unknown>;
  onToast: (message: string) => void;
  canManage: boolean;
  canPublish: boolean;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState({ q: '', page: 1 });
  const [revision, setRevision] = useState(0);
  const [list, setList] = useState<List | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [deleteRow, setDeleteRow] = useState<Row | null>(null);
  const [candidateInput, setCandidateInput] = useState('');
  const [candidateQuery, setCandidateQuery] = useState('');
  const [candidates, setCandidates] = useState<AdminPlate[] | null>(null);
  const [candidateError, setCandidateError] = useState('');
  const picking = Boolean(editor && !editor.id && !editor.plate);
  const canEdit = canManage && (!editor?.visible || canPublish);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ q: filter.q, page: String(filter.page) });
    api(`${endpoint}?${params}`).then(result => {
      if (!active) return;
      const next = result as List;
      if (filter.page > next.pages) {
        setFilter({ q: filter.q, page: next.pages });
        return;
      }
      setList(next);
      setLoading(false);
    }).catch(error => {
      if (!active) return;
      setListError(errorMessage(error));
      setLoading(false);
    });
    return () => { active = false; };
  }, [api, filter, revision]);

  useEffect(() => {
    if (!picking) return;
    let active = true;
    api(`${endpoint}/candidates?${new URLSearchParams({ q: candidateQuery })}`).then(result => {
      if (active) setCandidates(result as AdminPlate[]);
    }).catch(error => {
      if (active) setCandidateError(errorMessage(error));
    });
    return () => { active = false; };
  }, [api, picking, candidateQuery]);

  function changePage(page: number) {
    setLoading(true);
    setListError('');
    setFilter({ ...filter, page });
  }

  function refresh(message: string) {
    setListError('');
    setLoading(true);
    setRevision(value => value + 1);
    onToast(message);
  }

  function edit(next: Editor) {
    setFormError('');
    setPreview(null);
    setCandidateInput('');
    setCandidateQuery('');
    setCandidates(null);
    setCandidateError('');
    setEditor(next);
    openAdminForm(dialogId);
  }

  async function openExisting(id: string) {
    setPending(true);
    setListError('');
    try {
      edit(await api(`${endpoint}/${id}`) as Editor);
    } catch (error) {
      setListError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  function changeEditor(next: Editor) {
    setEditor(next);
    setPreview(null);
    setFormError('');
  }

  function searchCandidates() {
    const query = candidateInput.trim();
    if (query === candidateQuery) return;
    setCandidates(null);
    setCandidateError('');
    setCandidateQuery(query);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !editor?.plate) return;
    setPending(true);
    setFormError('');
    try {
      const { id, title, content, plate } = editor;
      await api(id ? `${endpoint}/${id}` : endpoint, {
        method: id ? 'PATCH' : 'POST',
        body: JSON.stringify(id ? { title, content } : { plateId: plate.id, title, content }),
      });
      (document.getElementById(dialogId) as HTMLDialogElement | null)?.close();
      refresh(id ? 'Đã lưu thay đổi.' : 'Đã tạo bài viết ở trạng thái ẩn.');
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function showPreview() {
    if (pending || !editor?.plate) return;
    setPending(true);
    setFormError('');
    try {
      setPreview(await api(`${endpoint}/preview`, {
        method: 'POST', body: JSON.stringify({ title: editor.title, content: editor.content }),
      }) as Preview);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function setVisibility(row: Row) {
    setPending(true);
    setListError('');
    try {
      await api(`${endpoint}/${row.id}/visibility`, { method: 'PATCH', body: JSON.stringify({ visible: !row.visible }) });
      refresh(row.visible ? 'Đã ẩn bài viết.' : 'Bài viết đã hiển thị trên website.');
    } catch (error) {
      setListError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (pending || !deleteRow) return;
    setPending(true);
    setFormError('');
    try {
      await api(`${endpoint}/${deleteRow.id}`, { method: 'DELETE' });
      (document.getElementById(deleteDialogId) as HTMLDialogElement | null)?.close();
      refresh('Đã xóa bài viết.');
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="adminPanel soldAdmin" aria-label="Quản lý biển số đã giao dịch">
      <div className="panelHeading">
        <h2>Bài viết biển số đã giao dịch</h2>
        {canManage && <button type="button" className="admBtn admBtnPrimary" onClick={() => edit(emptyEditor)} disabled={pending}>Thêm bài viết</button>}
      </div>
      <form className="soldAdminSearch" role="search" aria-label="Tìm bài viết đã giao dịch" onSubmit={event => {
        event.preventDefault();
        setLoading(true);
        setListError('');
        setFilter({ q: search.trim(), page: 1 });
      }}>
        <label>Biển số hoặc tiêu đề<input type="search" maxLength={100} value={search} onChange={event => setSearch(event.target.value)} /></label>
        <button className="admBtn" type="submit" disabled={pending}>Tìm kiếm</button>
      </form>
      {listError && <p className="adminError" role="alert">{listError}</p>}
      {loading ? <p role="status">Đang tải bài viết…</p> : list && (
        <>
          <p>{list.total} bài viết</p>
          {list.items.length === 0 ? <p>Không có bài viết phù hợp.</p> : (
            <ul className="soldAdminRows">
              {list.items.map(row => {
                const available = isEligible(row.plate);
                const published = row.visible && available;
                return (
                  <li key={row.id}>
                    <div>
                      <strong>{row.plate.number}</strong>
                      <div>{row.title}</div>
                      <small>{available ? published ? 'Đang hiển thị' : 'Đang ẩn' : 'Biển số không còn đủ điều kiện hiển thị'}</small>
                    </div>
                    <div className="soldAdminActions">
                      {published && <Link className="admBtn" href={`${SOLD_PLATES_PATH}/${encodeURIComponent(row.plate.slug)}`}>Xem trên web</Link>}
                      <button className="admBtn" type="button" onClick={() => void openExisting(row.id)} disabled={pending}>{canManage && (!row.visible || canPublish) ? 'Sửa' : 'Xem'}</button>
                      {canPublish && (row.visible || available) && <button className="admBtn" type="button" onClick={() => void setVisibility(row)} disabled={pending}>{row.visible ? 'Ẩn' : 'Hiển thị'}</button>}
                      {canManage && canPublish && <button className="admBtn admBtnDanger" type="button" disabled={pending} onClick={() => {
                        setFormError('');
                        setDeleteRow(row);
                        openAdminForm(deleteDialogId);
                      }}>Xóa</button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {list.pages > 1 && <nav className="soldPagination" aria-label="Phân trang bài viết">
            <button type="button" className="admBtn" disabled={filter.page <= 1} onClick={() => changePage(filter.page - 1)}>Trang trước</button>
            <span>Trang {filter.page} / {list.pages}</span>
            <button type="button" className="admBtn" disabled={filter.page >= list.pages} onClick={() => changePage(filter.page + 1)}>Trang sau</button>
          </nav>}
        </>
      )}
      <AdminFormDialog id={dialogId} title={editor?.id ? 'Bài viết biển số đã giao dịch' : 'Thêm bài viết'} trigger={false}
        size="wide" pending={pending} error={formError} onClose={() => setEditor(null)}>
        {editor && canEdit && (
          <form className="soldAdminForm" onSubmit={save}>
            <input type="hidden" name="plateId" value={editor.plate?.id ?? ''} />
            {picking && <fieldset>
              <legend>Chọn biển số đã giao dịch</legend>
              <div className="soldAdminSearch">
                <label>Tìm biển số<input type="search" maxLength={32} value={candidateInput} onKeyDown={event => {
                  if (event.key === 'Enter') { event.preventDefault(); searchCandidates(); }
                }} onChange={event => setCandidateInput(event.target.value)} /></label>
                <button className="admBtn" type="button" onClick={searchCandidates}>Tìm trong kho</button>
              </div>
              {candidateError ? <p role="alert">{candidateError}</p> : candidates === null ? <p role="status">Đang tìm biển số…</p> : candidates.length === 0 ? <p>Không tìm thấy biển số đã giao dịch chưa có bài viết.</p> : (
                <ul className="soldCandidateList">
                  {candidates.map(plate => <li key={plate.id}><button type="button" className="admBtn" onClick={() => {
                    changeEditor({ ...editor, plate, title: editor.title || `Biển số ${plate.number}` });
                  }}>{plate.number} · {plate.province}</button></li>)}
                </ul>
              )}
            </fieldset>}
            {editor.plate && (
              <>
                <p className="soldSelectedPlate"><strong>{editor.plate.number}</strong> · {editor.plate.province}
                  {!editor.id && <button className="admBtn" type="button" onClick={() => changeEditor({ ...editor, plate: null, title: editor.title === `Biển số ${editor.plate?.number}` ? '' : editor.title })}>Đổi biển số</button>}
                </p>
                <label>Tiêu đề<input required name="title" maxLength={190} value={editor.title} onChange={event => changeEditor({ ...editor, title: event.target.value })} /></label>
                <NewsRichEditor value={editor.content} onChange={content => changeEditor({ ...editor, content })} uploadEndpoint={`${endpoint}/upload`} />
                <div className="soldAdminActions">
                  <button type="button" className="admBtn" onClick={() => void showPreview()} aria-expanded={Boolean(preview)}>Xem trước</button>
                  <button type="submit" className="admBtn admBtnPrimary">{editor.id ? 'Lưu thay đổi' : 'Lưu bài ở trạng thái ẩn'}</button>
                </div>
                {preview && <section aria-label="Xem trước bài viết">
                  <SoldPlateArticle article={{ ...preview, title: preview.title || editor.plate.number, plate: editor.plate, publishedAt: editor.publishedAt }} preview />
                </section>}
              </>
            )}
          </form>
        )}
        {editor?.plate && !canEdit && <SoldPlateArticle article={{ ...editor, plate: editor.plate }} preview />}
      </AdminFormDialog>
      <AdminFormDialog id={deleteDialogId} title="Xóa bài viết" trigger={false} size="compact"
        pending={pending} error={formError} onClose={() => setDeleteRow(null)}>
        {deleteRow && <div>
          <p>Xóa bài viết của biển số <strong>{deleteRow.plate.number}</strong>? Biển số vẫn được lưu trong kho.</p>
          <button type="button" className="admBtn admBtnDanger" onClick={() => void remove()}>Xác nhận xóa bài viết</button>
        </div>}
      </AdminFormDialog>
    </section>
  );
}

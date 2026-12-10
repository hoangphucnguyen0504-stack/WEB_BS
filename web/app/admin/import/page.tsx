'use client';
import { AdminSidebar } from '../_components/AdminSidebar';
import { useAdminNotifications } from '../_components/useAdminNotifications';
import { FormEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Download,
  Menu as MenuIcon,
  Moon,
  Sun,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../../_lib/apiFetch';
import { accessibleAdminDestinations, isStaffRole } from '../../_lib/adminRoles';
import '../admin.css';


const importModes = { strict: 'Báo lỗi nếu trùng', skip: 'Bỏ qua dòng trùng', update: 'Cập nhật biển trùng' } as const;
type ImportMode = keyof typeof importModes;
type ImportSummary = { addedRows: number; updatedRows: number; skippedRows: number };
type Preview = {
  fileName: string;
  totalRows: number;
  validRows: number;
  errorRows: number;
  rows: { row: number; number: string; province: string; vehicleType: string; price: string; description?: string; errors: string[]; isDuplicate?: boolean }[];
};

export default function ImportPage() {
  const [file, setFile] = useState<File>();
  const [mode, setMode] = useState<ImportMode>('strict');
  const [preview, setPreview] = useState<Preview>();
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const importDialog = useRef<HTMLDialogElement>(null);
  const [confirmation, setConfirmation] = useState<{ fileName: string; mode: ImportMode; summary: ImportSummary }>();
  const [result, setResult] = useState<ImportSummary>();
  const [importError, setImportError] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [access, setAccess] = useState<{ permissions: string[]; superAdmin: boolean; staff: boolean }>();
  const { orderAlert, unreadCount, soundBlocked, playOrderSound } = useAdminNotifications(access?.staff === true);
  const canImport = access?.superAdmin || access?.permissions.includes('plates.import');
  const canExport = access?.superAdmin || access?.permissions.includes('plates.export');
  const destinations = accessibleAdminDestinations(access?.permissions ?? [], access?.superAdmin ?? false);

  useEffect(() => {
    let current = true;
    apiFetch('/auth/me', undefined, '/admin/login').then(async response => {
      if (!response.ok) return;
      const data = await response.json() as { permissions?: string[]; roles?: { slug: string }[] };
      if (current) setAccess({
        permissions: data.permissions ?? [],
        superAdmin: data.roles?.some(role => role.slug === 'super-admin') ?? false,
        staff: data.roles?.some(role => isStaffRole(role.slug)) ?? false,
      });
    }).catch(() => {});
    return () => { current = false; };
  }, []);

  useEffect(() => {
    try {
      setDark(localStorage.getItem('kbs_admin_dark') === 'true');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  function toggleDark() {
    setDark((d) => {
      const next = !d;
      try {
        localStorage.setItem('kbs_admin_dark', String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  async function call(path: string, upload: File) {
    const data = new FormData();
    data.append('file', upload);
    const r = await apiFetch(`/admin/import/${path}`, { method: 'POST', body: data }, '/admin/login');
    const payload = await r.json().catch(() => null);
    if (!r.ok) {
      const detail = typeof payload?.message === 'string' ? payload.message : `Máy chủ từ chối yêu cầu (HTTP ${r.status}).`;
      const firstRow = payload?.errors?.[0];
      throw new Error(firstRow ? `${detail}. Dòng ${firstRow.row}: ${firstRow.errors.join('; ')}` : detail);
    }
    if (!payload) throw new Error('Máy chủ không trả về kết quả nhập hợp lệ.');
    return payload;
  }

  async function inspect(nextMode: ImportMode) {
    if (!file || inFlight.current) return;
    inFlight.current = true;
    setPreview(undefined);
    setBusy(true);
    setMessage('');
    setIsError(false);
    try {
      setPreview(await call(`preview?mode=${nextMode}`, file));
    } catch (x) {
      setIsError(true);
      setMessage(x instanceof Error ? x.message : 'Không đọc được tệp.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function commit() {
    if (!file || !confirmation || result || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setImportError('');
    try {
      const d = await call(`commit?mode=${confirmation.mode}`, file) as ImportSummary;
      setResult(d);
      setPreview(undefined);
      setFile(undefined);
      if (fileInput.current) fileInput.current.value = '';
    } catch (x) {
      setImportError(x instanceof TypeError ? 'Mất kết nối. Chưa xác nhận được kết quả nhập. Vui lòng kiểm tra lại kho trước khi thử lại.'
        : x instanceof Error ? x.message : 'Nhập dữ liệu thất bại.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function reviewImport() {
    if (!preview || preview.errorRows || !preview.totalRows || inFlight.current) return;
    const duplicates = preview.rows.filter(row => row.isDuplicate).length;
    setConfirmation({
      fileName: preview.fileName,
      mode,
      summary: { addedRows: preview.totalRows - duplicates, updatedRows: mode === 'update' ? duplicates : 0, skippedRows: mode === 'skip' ? duplicates : 0 },
    });
    setResult(undefined);
    setImportError('');
    importDialog.current?.showModal();
  }

  async function downloadExcel(kind: 'export' | 'template') {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setIsError(false);
    setMessage('');
    try {
      const r = await apiFetch(`/admin/import/${kind}`, undefined, '/admin/login');
      if (!r.ok) {
        const payload = await r.json().catch(() => null);
        throw new Error(typeof payload?.message === 'string' ? payload.message : 'Không thể tải tệp Excel.');
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = kind === 'template' ? 'mau-import-bien-so.xlsx' : 'kho-bien-so.xlsx';
      a.click();
      URL.revokeObjectURL(url);
      setMessage(kind === 'template' ? 'Đã tải tệp Excel mẫu.' : 'Đã xuất tệp Excel kho biển số.');
    } catch (x) {
      setIsError(true);
      setMessage(x instanceof Error ? x.message : 'Tải tệp Excel thất bại.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="adminApp" data-theme={dark ? 'dark' : 'light'}>
      {mobileMenuOpen && <div className="adminBackdrop" onClick={() => setMobileMenuOpen(false)} aria-hidden="true" />}

      <AdminSidebar active={destinations.includes('import') ? 'import' : undefined} allowed={destinations} mobileOpen={mobileMenuOpen} onToggle={() => setMobileMenuOpen(false)} />

      <div className="adminMain" inert={mobileMenuOpen}>
        <header className="adminTop">
          <div className="adminTopLeft">
            <button
              type="button"
              className="adminMobileMenuBtn"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở menu quản trị"
              aria-expanded={mobileMenuOpen}
              aria-controls="admin-navigation"
            >
              <MenuIcon size={20} aria-hidden="true" />
            </button>
            <div>
              <h1>Nhập / xuất dữ liệu kho</h1>
            </div>
          </div>
          <div className="adminTopActions">
            {access?.staff && (
              <Link className="admBtn" href="/admin?tab=system" aria-label={`Thông báo hệ thống (${unreadCount} chưa đọc)`}>
                <Bell size={16} aria-hidden="true" />
                {unreadCount > 0 && <span className="admBadge">{unreadCount}</span>}
              </Link>
            )}
            <button type="button" className="admBtn" onClick={toggleDark} aria-label={dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}>
              {dark ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
              <span>{dark ? 'Sáng' : 'Tối'}</span>
            </button>
            <Link className="admBtn" href="/admin">
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Trở lại Admin</span>
            </Link>
          </div>
        </header>

        <main id="main-content" tabIndex={-1}>
          {access?.staff && soundBlocked && (
            <button type="button" className="admBtn" onClick={() => void playOrderSound()}>Bật âm báo đơn hàng</button>
          )}
          {orderAlert && <p className="adminToast" role="status">{orderAlert}</p>}
          {message && (
            <p role={isError ? 'alert' : 'status'} className={isError ? 'adminError' : 'adminToast'}>
              {message}
            </p>
          )}

          {(canImport || canExport) && <section className="adminPanel adminImportWorkspace">
            <div className="panelHeading">
              <h2>{canImport ? 'Nhập dữ liệu từ Excel / CSV' : 'Xuất dữ liệu kho'}</h2>
              {canExport && <button type="button" className="admBtn" disabled={busy} onClick={() => void downloadExcel('export')}>
                <Download size={16} aria-hidden="true" />
                <span>Xuất kho (.xlsx)</span>
              </button>}
            </div>
            {canImport && <><p>
              Chấp nhận tệp <code>.xlsx</code> hoặc <code>.csv</code>, tối đa 5 MB và 2.000 dòng. Dữ liệu nhập được lưu ở trạng thái ẩn để quản trị viên duyệt trước khi công khai.
            </p>
            <p style={{ marginBottom: '18px' }}>
              <button type="button" className="textLink" disabled={busy} onClick={() => void downloadExcel('template')}>
                <Download size={15} aria-hidden="true" />
                <span>Tải file Excel mẫu</span>
              </button>
            </p>

            <p>File mẫu có một dòng ô tô và một dòng xe máy. Thay hai dòng ví dụ bằng dữ liệu của bạn trước khi nhập. Điền cột <b>Thông tin chi tiết</b> để hiển thị nội dung bên dưới ảnh biển số sau khi công khai.</p>

            <form onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void inspect(mode); }} className="plateForm">
              <label>
                <span>Chọn tệp dữ liệu</span>
                <input
                  type="file"
                  ref={fileInput}
                  disabled={busy}
                  accept=".xlsx,.csv"
                  required
                  onChange={(e) => {
                    setFile(e.target.files?.[0]);
                    setPreview(undefined);
                  }}
                />
              </label>
              <label>
                <span>Xử lý biển trùng</span>
                <select className="admInput" value={mode} disabled={busy} onChange={event => {
                  const next = event.target.value as ImportMode;
                  setMode(next);
                  if (preview) void inspect(next);
                }}>
                  {Object.entries(importModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <button className="admBtn admBtnPrimary" type="submit" disabled={busy || !file} style={{ justifySelf: 'start' }}>
                <Upload size={16} aria-hidden="true" />
                <span>{busy ? 'Đang kiểm tra…' : 'Xem trước dữ liệu'}</span>
              </button>
            </form>
            </>}

            {preview && (
              <div style={{ marginTop: '22px' }}>
                <p>
                  <b>{preview.fileName}</b>: {preview.validRows} hợp lệ / {preview.totalRows} dòng, {preview.errorRows} dòng lỗi.
                </p>
                {!preview.totalRows ? <p className="adminError" role="alert">Tệp chỉ có tiêu đề hoặc không có biển số để nhập.</p>
                  : preview.errorRows > 0 && <p className="adminError" role="alert">
                    Chưa thể nhập vì có {preview.errorRows} dòng lỗi. Xem lý do trong cột Trạng thái kiểm tra.
                    {mode === 'strict' && preview.rows.some(row => row.isDuplicate) && ' Nếu chỉ bị trùng với biển trong kho, chọn Bỏ qua dòng trùng hoặc Cập nhật biển trùng để kiểm tra lại.'}
                  </p>}
                <div className="adminDialogActions">
                  <button type="button" className="admBtn admBtnPrimary" disabled={busy || !!preview.errorRows || !preview.totalRows} onClick={reviewImport}>
                    Xác nhận nhập dữ liệu <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </div>
                <div className="tableScroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Dòng</th>
                        <th>Biển số</th>
                        <th>Tỉnh thành</th>
                        <th>Loại xe</th>
                        <th>Giá</th>
                        <th>Thông tin chi tiết</th>
                        <th>Trạng thái kiểm tra</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.rows.map((r) => (
                        <tr key={r.row}>
                          <td>{r.row}</td>
                          <td><b>{r.number}</b></td>
                          <td>{r.province}</td>
                          <td>{r.vehicleType === 'CAR' ? 'Ô tô' : r.vehicleType === 'MOTORBIKE' ? 'Xe máy' : '—'}</td>
                          <td>{Number(r.price).toLocaleString('vi-VN')} ₫</td>
                          <td>{r.description && r.description.length > 100 ? `${r.description.slice(0, 100)}…` : r.description || '—'}</td>
                          <td>{r.errors.join('; ') || (r.isDuplicate ? mode === 'skip' ? 'Sẽ bỏ qua' : 'Sẽ cập nhật' : 'Sẽ thêm mới')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>}

          <dialog ref={importDialog} className="adminPanel homeShelfDialog adminFormDialog" data-size="compact"
            aria-labelledby="import-dialog-title" aria-busy={busy} onCancel={event => { if (inFlight.current) event.preventDefault(); }}>
            {confirmation && <div className="plateForm">
              <h2 id="import-dialog-title">{result ? 'Nhập dữ liệu thành công' : 'Xác nhận nhập dữ liệu'}</h2>
              <p><b>{confirmation.fileName}</b> · {importModes[confirmation.mode]}</p>
              {!result && <p>Số lượng dự kiến từ lần xem trước.</p>}
              {!!result?.addedRows && <p>Biển mới đang chờ duyệt. Vào <Link href="/admin?tab=plates" className="textLink">Kho biển số</Link> và chọn <b>Công khai</b> để hiển thị cho khách hàng.</p>}
              <dl className="adminSettingsSummary" aria-live="polite">
                <div><dt>Thêm mới</dt><dd>{(result ?? confirmation.summary).addedRows}</dd></div>
                <div><dt>Cập nhật</dt><dd>{(result ?? confirmation.summary).updatedRows}</dd></div>
                <div><dt>Bỏ qua</dt><dd>{(result ?? confirmation.summary).skippedRows}</dd></div>
              </dl>
              {importError && <p className="adminError" role="alert">{importError}</p>}
              <div className="adminDialogActions">
                <button type="button" className="admBtn" disabled={busy} onClick={() => importDialog.current?.close()}>{result ? 'Đóng' : 'Hủy'}</button>
                {!result && <button type="button" className="admBtn admBtnPrimary" disabled={busy} onClick={() => void commit()}>
                  {busy ? 'Đang nhập…' : 'Xác nhận và nhập'}
                </button>}
              </div>
            </div>}
          </dialog>

        </main>
      </div>
    </div>
  );
}

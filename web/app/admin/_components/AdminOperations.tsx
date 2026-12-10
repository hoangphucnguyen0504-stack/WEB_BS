'use client';
import { useAdminAction } from './AdminActionDialog';
import { AdminFormDialog } from './AdminFormDialog';
import { AdminRoleOverview, AdminRoleSettings, type AdminRole } from './AdminRoleSettings';
import { getUserStatusLabel } from './statusLabels';
import { isStaffRole } from '../../_lib/adminRoles';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, Sparkles, Tag, Trash2 } from 'lucide-react';

type ApiFn = (path: string, init?: RequestInit) => Promise<unknown>;

const normalizeCatalogText = (value: string) => value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
const catalogSlug = (value: FormDataEntryValue | null) => normalizeCatalogText(String(value ?? '').trim()).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const fengShuiGroups: Record<string, string> = { DIGIT: 'Số đơn', PAIR: 'Cặp số' };

const plateRuleDescriptions = new Map([
  ['(\\d)\\1{4}$', 'Năm chữ số cuối giống nhau, ví dụ 88888.'],
  ['(\\d)\\1{3}', 'Có bốn chữ số giống nhau liền nhau, ví dụ 88881.'],
  ['(\\d)\\1{2}', 'Có ba chữ số giống nhau liền nhau, ví dụ 18882.'],
  ['SEQUENCE_ASC_3', 'Có ba chữ số liền nhau tăng từng đơn vị, ví dụ 123.'],
  ['SEQUENCE_DESC_3', 'Có ba chữ số liền nhau giảm từng đơn vị, ví dụ 321.'],
  ['PALINDROME_ABXBA', 'Trong năm chữ số cuối, số đầu và số cuối giống nhau, ví dụ 12341.'],
  ['PALINDROME_5', 'Năm chữ số cuối đọc xuôi hay ngược đều giống nhau, ví dụ 12321.'],
  ['REPEAT_PAIR', 'Bốn chữ số cuối là một cặp hai số khác nhau lặp lại, ví dụ 6868.'],
  ['AABB', 'Bốn chữ số cuối gồm hai cặp số kép khác nhau, ví dụ 6688.'],
  ['(19[5-9]\\d|20[0-2]\\d)$', 'Bốn chữ số cuối là một năm từ 1950 đến 2029, ví dụ 1988.'],
]);

function describePlateRule(pattern: string) {
  const description = plateRuleDescriptions.get(pattern);
  if (description) return description;
  const ending = /^([0-9]{1,5})\$$/.exec(pattern);
  if (ending) return 'Đuôi biển là ' + ending[1] + '.';
  const alternatives = /^\(([0-9]{1,5}(?:\|[0-9]{1,5})+)\)\$$/.exec(pattern);
  if (alternatives) return 'Đuôi biển là ' + alternatives[1].split('|').join(' hoặc ') + '.';
  const contains = /^\(\?=[0-9]\{1,5\}\$\)\[0-9\]\*([0-9]{1,5})\[0-9\]\*\$$/.exec(pattern);
  if (contains) return 'Trong năm chữ số cuối có dãy ' + contains[1] + '.';
  return 'Điều kiện tùy chỉnh';
}

export function AdminTrashPanel({
  api,
  onToast,
  onError,
  onRestored,
}: {
  api: ApiFn;
  onToast: (m: string) => void;
  onError: (m: string) => void;
  onRestored: () => Promise<void>;
}) {
  const [deletedPlates, setDeletedPlates] = useState<{ id: string; number: string; sku: string; province: string; deletedAt?: string }[]>([]);

  const loadTrash = useCallback(async () => {
    try {
      const res = (await api('/admin/plates?deleted=deleted&limit=50')) as { items: typeof deletedPlates };
      setDeletedPlates(res.items ?? []);
    } catch {
      // ignore if unauthorized
    }
  }, [api]);

  useEffect(() => {
    void loadTrash();
  }, [loadTrash]);

  async function restore(id: string, number: string) {
    try {
      await api(`/admin/plates/${id}/restore`, { method: 'PATCH' });
      onToast(`Đã khôi phục biển số ${number}.`);
      await loadTrash();
      await onRestored();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Khôi phục thất bại.');
    }
  }

  return (
    <section className="adminPanel">
      <div className="panelHeading">
        <div>
          <h2>Thùng rác kho biển số ({deletedPlates.length})</h2>
          <small>Khôi phục các biển số đã xóa mềm</small>
        </div>
        <button type="button" className="admBtn" onClick={() => void loadTrash()}>
          Tải lại
        </button>
      </div>
      <div className="tableScroll">
        <table>
          <thead>
            <tr>
              <th>Biển số / SKU</th>
              <th>Tỉnh thành</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {deletedPlates.map((p) => (
              <tr key={p.id}>
                <td>
                  <b>{p.number}</b>
                  <small>{p.sku}</small>
                </td>
                <td>{p.province}</td>
                <td>
                  <button type="button" className="admBtn" onClick={() => void restore(p.id, p.number)}>
                    <RotateCcw size={14} aria-hidden="true" />
                    <span>Khôi phục</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!deletedPlates.length && <p className="emptyAdmin">Thùng rác đang trống.</p>}
      </div>
    </section>
  );
}

export function AdminCatalogOps({
  api,
  onToast,
  onError,
  can,
}: {
  api: ApiFn;
  onToast: (m: string) => void;
  onError: (m: string) => void;
  can: (permission: string) => boolean;
}) {
  const openAction = useAdminAction();
  const formSaving = useRef(false);
  const [dialogPending, setDialogPending] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const [ruleMatchType, setRuleMatchType] = useState('suffix');
  const [ruleDigits, setRuleDigits] = useState('');
  const [ruleExample, setRuleExample] = useState('');
  const [ruleFormVersion, setRuleFormVersion] = useState(0);
  const [requestedGroup, setGroup] = useState<'categories' | 'rules' | 'provinces' | 'feng-shui'>('categories');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const [categories, setCategories] = useState<{ id: string; slug: string; name: string; _count?: { maps: number } }[]>([]);
  const [rules, setRules] = useState<{ id: string; slug: string; name: string; pattern: string; priority: number; active: boolean }[]>([]);
  const [provinces, setProvinces] = useState<{ id: string; name: string; slug: string; codes: { id: string; code: string }[] }[]>([]);
  const [fsRules, setFsRules] = useState<{ id: string; key: string; category: string; title: string; weight: number }[]>([]);
  const [previewSamples, setPreviewSamples] = useState<{ id: string; number: string; tags: { name: string }[] }[] | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [c, r, p, fs] = await Promise.allSettled([
        can('categories.read') ? api('/admin/categories') : [],
        can('categories.read') ? api('/admin/classification-rules') : [],
        can('plates.read') ? api('/admin/provinces') : [],
        can('settings.manage') ? api('/admin/feng-shui-rules') : [],
      ]);
      setCategories(c.status === 'fulfilled' ? c.value as typeof categories : []);
      setRules(r.status === 'fulfilled' ? r.value as typeof rules : []);
      setProvinces(p.status === 'fulfilled' ? p.value as typeof provinces : []);
      setFsRules(fs.status === 'fulfilled' ? fs.value as typeof fsRules : []);
      setUnavailable(['categories', 'rules', 'provinces', 'feng-shui'].filter((_, index) => [c, r, p, fs][index].status === 'rejected'));
    } finally {
      setLoading(false);
    }
  }, [api, can]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function addCategory(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    if (formSaving.current) return;
    formSaving.current = true;
    setDialogPending(true);
    setDialogError('');
    try {
      await api('/admin/categories', { method: 'POST', body: JSON.stringify({ name: f.get('name'), slug: f.get('slug') || undefined }) });
      form.reset();
      form.closest('dialog')?.close();
      onToast('Đã thêm danh mục.');
      await loadAll();
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : 'Lỗi thêm danh mục.');
      onError(err instanceof Error ? err.message : 'Lỗi thêm danh mục.');
    } finally {
      formSaving.current = false;
      setDialogPending(false);
    }
  }

  function removeCategory(id: string) {
    const category = categories.find(item => item.id === id);
    openAction({
      title: 'Xóa danh mục biển số',
      description: category?.name,
      label: 'Xóa danh mục',
      danger: true,
      submit: async () => {
        await api(`/admin/categories/${id}`, { method: 'DELETE' });
        onToast('Đã xóa danh mục.');
        await loadAll();
      },
    });
  }

  async function addRule(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    if (formSaving.current) return;
    formSaving.current = true;
    setDialogPending(true);
    setDialogError('');
    try {
      const value = String(f.get('pattern') ?? '').trim();
      const matchType = f.get('matchType');
      if (!value) throw new Error('Vui lòng nhập mẫu cần tìm.');
      if (matchType !== 'regex' && !/^[0-9]{1,5}$/.test(value)) {
        throw new Error('Nhập từ 1 đến 5 chữ số, ví dụ 68.');
      }
      const pattern = matchType === 'suffix' ? value + '$'
        : matchType === 'contains' ? '(?=[0-9]{1,5}$)[0-9]*' + value + '[0-9]*$'
        : value;
      try {
        new RegExp(pattern);
      } catch {
        throw new Error('Biểu thức tìm biển chưa đúng cú pháp, ví dụ 68$ để tìm biển có đuôi 68.');
      }
      await api('/admin/classification-rules', {
        method: 'POST',
        body: JSON.stringify({
          slug: f.get('slug') || catalogSlug(f.get('name')),
          name: f.get('name'),
          pattern,
          priority: Number(f.get('priority') || 10),
        }),
      });
      form.reset();
      form.closest('dialog')?.close();
      onToast('Đã thêm quy tắc phân loại.');
      await loadAll();
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : 'Lỗi thêm quy tắc.');
      onError(err instanceof Error ? err.message : 'Lỗi thêm quy tắc.');
    } finally {
      formSaving.current = false;
      setDialogPending(false);
    }
  }

  async function previewReclassify() {
    try {
      const res = (await api('/admin/plates/reclassify?preview=true', { method: 'POST' })) as { samples: typeof previewSamples };
      setPreviewSamples(res.samples ?? []);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Không xem trước được phân loại.');
    }
  }

  async function addProvince(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    if (formSaving.current) return;
    formSaving.current = true;
    setDialogPending(true);
    setDialogError('');
    try {
      await api('/admin/provinces', {
        method: 'POST',
        body: JSON.stringify({ name: f.get('name'), slug: f.get('slug') || catalogSlug(f.get('name')), region: f.get('region') || 'NAM' }),
      });
      form.reset();
      form.closest('dialog')?.close();
      onToast('Đã thêm tỉnh thành.');
      await loadAll();
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : 'Lỗi thêm tỉnh thành.');
      onError(err instanceof Error ? err.message : 'Lỗi thêm tỉnh thành.');
    } finally {
      formSaving.current = false;
      setDialogPending(false);
    }
  }

  function addProvinceCode(provinceId: string) {
    openAction({
      title: 'Thêm đầu số biển',
      description: `Nhập đầu số của ${provinces.find(province => province.id === provinceId)?.name ?? 'tỉnh thành'}. Ví dụ, biển 60A-123.45 có đầu số 60.`,
      label: 'Thêm mã',
      fields: [{ name: 'code', label: 'Đầu số biển', maxLength: 16 }],
      submit: async ({ code }) => {
        await api(`/admin/provinces/${provinceId}/codes`, { method: 'POST', body: JSON.stringify({ code }) });
        onToast(`Đã thêm mã ${code}.`);
        await loadAll();
      },
    });
  }

  async function addFsRule(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    if (formSaving.current) return;
    formSaving.current = true;
    setDialogPending(true);
    setDialogError('');
    try {
      const category = f.get('category');
      const digits = String(f.get('digits') ?? '').trim();
      const expectedLength = category === 'DIGIT' ? 1 : 2;
      if (!/^[0-9]+$/.test(digits) || digits.length !== expectedLength) {
        throw new Error(category === 'DIGIT' ? 'Số đơn cần đúng 1 chữ số, ví dụ 8.' : 'Cặp số cần đúng 2 chữ số, ví dụ 68.');
      }
      await api('/admin/feng-shui-rules', {
        method: 'POST',
        body: JSON.stringify({
          key: `${category === 'DIGIT' ? 'digit' : 'pair'}_${digits}`,
          category,
          title: f.get('title'),
          weight: Number(f.get('weight') || 7),
          description: f.get('description'),
        }),
      });
      form.reset();
      form.closest('dialog')?.close();
      onToast('Đã lưu quy tắc phong thủy.');
      await loadAll();
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : 'Lỗi lưu quy tắc phong thủy.');
      onError(err instanceof Error ? err.message : 'Lỗi lưu quy tắc phong thủy.');
    } finally {
      formSaving.current = false;
      setDialogPending(false);
    }
  }

  const groups = [
    { key: 'categories', label: 'Danh mục biển số', count: categories.length },
    { key: 'rules', label: 'Quy tắc phân loại', count: rules.length },
    { key: 'provinces', label: 'Tỉnh thành & mã biển', count: provinces.length },
    { key: 'feng-shui', label: 'Quy tắc phong thủy', count: fsRules.length },
  ] as const;
  const allowedGroups = groups.filter(item => can(item.key === 'provinces' ? 'plates.read' : item.key === 'feng-shui' ? 'settings.manage' : 'categories.read'));
  const current = allowedGroups.find(item => item.key === requestedGroup) ?? allowedGroups[0];
  const group = current?.key;
  const validRuleDigits = /^[0-9]{1,5}$/.test(ruleDigits);
  const exampleDigits = ruleExample.normalize('NFKC').replace(/\D/g, '').slice(-5);
  const exampleMatches = ruleMatchType === 'suffix' ? exampleDigits.endsWith(ruleDigits) : exampleDigits.includes(ruleDigits);
  const term = normalizeCatalogText(search.trim());
  const matches = (...values: string[]) => !term || values.some(value => normalizeCatalogText(value).includes(term));
  const visibleCategories = categories.filter(c => matches(c.name, c.slug));
  const visibleRules = rules.filter(r => matches(r.name, r.slug, r.pattern, describePlateRule(r.pattern)));
  const visibleProvinces = provinces.filter(p => matches(p.name, p.slug, ...p.codes.map(c => c.code)));
  const visibleFsRules = fsRules.filter(r => matches(r.key, r.title, r.category, fengShuiGroups[r.category] ?? ''));
  if (!current) return null;
  const emptyRow = (columns: number) => <tr><td colSpan={columns} className="catalogEmpty">{unavailable.includes(current.key) ? 'Không tải được nhóm dữ liệu này.' : loading ? 'Đang tải dữ liệu…' : term ? 'Không có kết quả phù hợp.' : 'Chưa có dữ liệu.'}</td></tr>;

  return (
    <div className="adminCatalog">
      <nav className="catalogGroups" aria-label="Nhóm danh mục và quy tắc">
        {allowedGroups.map(item => (
          <button key={item.key} type="button" className="admBtn" aria-pressed={group === item.key}
            onClick={() => { setGroup(item.key); setSearch(''); }}>
            {item.label}<span className="catalogCount">{unavailable.includes(item.key) ? '—' : item.count}</span>
          </button>
        ))}
      </nav>
      <section className="adminPanel" aria-labelledby="catalog-heading">
        <div className="panelHeading">
          <h2 id="catalog-heading">{current.label}</h2>
          <div className="catalogActions">
            {group === 'categories' && can('categories.create') && (
          <AdminFormDialog title="Thêm danh mục" pending={dialogPending} error={dialogError} onOpen={() => setDialogError('')} size="compact">
          <form className="adminPanel plateForm" onSubmit={addCategory}>
            <label>Tên danh mục<input name="name" required minLength={2} maxLength={100} placeholder="Ví dụ: Tứ quý" /></label>
            <label>Mã danh mục (tùy chọn)<input name="slug" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="tu-quy" /><small>Để trống để tạo mã từ tên. Nếu tự nhập, dùng chữ thường không dấu, số và dấu gạch ngang giữa các từ.</small></label>
            <button className="admBtn admBtnPrimary" type="submit">Lưu danh mục</button>
          </form>
          </AdminFormDialog>
            )}
            {group === 'rules' && (
              <>
                {can('plates.update') && <button type="button" className="admBtn" onClick={() => void previewReclassify()}>
                  <Sparkles size={15} aria-hidden="true" /> Xem trước phân loại
                </button>}
                {can('categories.create') && <AdminFormDialog title="Thêm quy tắc phân loại" pending={dialogPending} error={dialogError}
                  onOpen={() => setDialogError('')}
                  onClose={() => {
                    setRuleMatchType('suffix');
                    setRuleDigits('');
                    setRuleExample('');
                    setRuleFormVersion(version => version + 1);
                  }} size="compact">
                  <form key={ruleFormVersion} className="adminPanel plateForm" onSubmit={addRule}>
                    <label>
                      1. Biển phải khớp theo cách nào?
                      <select name="matchType" value={ruleMatchType} onChange={event => {
                        const nextType = event.target.value;
                        if (nextType === 'regex' || ruleMatchType === 'regex') setRuleDigits('');
                        setRuleMatchType(nextType);
                      }}>
                        <option value="suffix">Kết thúc bằng dãy số</option>
                        <option value="contains">Có chứa dãy số trong 5 số cuối</option>
                        <option value="regex">Dùng biểu thức nâng cao</option>
                      </select>
                    </label>
                    <label>
                      {ruleMatchType === 'regex' ? '2. Nhập biểu thức nhận diện' : '2. Nhập dãy số cần tìm'}
                      <input key={ruleMatchType === 'regex' ? 'regex' : 'digits'} name="pattern" required
                        inputMode={ruleMatchType === 'regex' ? 'text' : 'numeric'}
                        maxLength={ruleMatchType === 'regex' ? 255 : 5}
                        pattern={ruleMatchType === 'regex' ? undefined : '[0-9]{1,5}'}
                        placeholder={ruleMatchType === 'regex' ? '68$' : '68'}
                        onChange={event => setRuleDigits(event.target.value)} />
                      <small>{ruleMatchType === 'suffix' ? 'Ví dụ: nhập 68 để chọn biển 51K-123.68.'
                        : ruleMatchType === 'contains' ? 'Ví dụ: nhập 68 để chọn cả biển 51K-168.23.'
                        : 'Ví dụ: 68$ tìm biển có hai số cuối là 68.'}</small>
                    </label>
                    <label>
                      3. Đặt tên nhóm biển
                      <input name="name" required minLength={2} maxLength={100}
                        placeholder={ruleMatchType === 'contains' ? 'Biển có dãy 68' : 'Biển đuôi 68'} />
                    </label>
                    {ruleMatchType !== 'regex' && (
                      <label>
                        Thử với một biển (tùy chọn)
                        <input value={ruleExample} onChange={event => setRuleExample(event.target.value)}
                          placeholder="51K-123.68" maxLength={24} />
                        <small role="status">{ruleExample && validRuleDigits && exampleDigits
                          ? (exampleMatches ? 'Biển này khớp điều kiện.' : 'Biển này không khớp điều kiện.')
                          : 'Nhập một biển để xem có khớp trước khi lưu.'}</small>
                      </label>
                    )}
                    <label>
                      Mã nhóm (tùy chọn)
                      <input name="slug" pattern="[a-z0-9\-]+" placeholder="bien-duoi-68" />
                      <small>Mã dùng để nhận diện nhóm trong hệ thống. Để trống để tạo từ tên nhóm, hoặc nhập mã không dấu như bien-duoi-68.</small>
                    </label>
                    <label>
                      Thứ tự hiển thị
                      <input name="priority" type="number" defaultValue={50} />
                      <small>Quy tắc có số lớn hơn nằm trên trong bảng. Ví dụ, 60 nằm trên 50.</small>
                    </label>
                    <button className="admBtn admBtnPrimary" type="submit">Lưu quy tắc</button>
                  </form>
                </AdminFormDialog>}
              </>
            )}
            {group === 'provinces' && can('settings.manage') && (
        <AdminFormDialog title="Thêm tỉnh thành" pending={dialogPending} error={dialogError} onOpen={() => setDialogError('')} size="compact">
        <form className="adminPanel plateForm" onSubmit={addProvince}>
          <label>Tên tỉnh thành<input name="name" required minLength={2} maxLength={100} placeholder="Đồng Nai" /></label>
          <label>Mã tỉnh trên website (tùy chọn)<input name="slug" pattern="[a-z0-9\-]+" placeholder="dong-nai" /><small>Để trống để tạo mã từ tên. Đầu số biển được thêm riêng sau khi lưu tỉnh.</small></label>
          <label>
            Miền
            <select name="region" defaultValue="NAM">
              <option value="BAC">Miền Bắc</option>
              <option value="TRUNG">Miền Trung</option>
              <option value="NAM">Miền Nam</option>
            </select>
          </label>
          <button className="admBtn admBtnPrimary" type="submit">Lưu tỉnh thành</button>
        </form>
        </AdminFormDialog>
            )}
            {group === 'feng-shui' && (
        <AdminFormDialog title="Thêm quy tắc phong thủy" pending={dialogPending} error={dialogError} onOpen={() => setDialogError('')} size="compact">
        <form className="adminPanel plateForm" onSubmit={addFsRule}>
          <label>
            Loại dãy số
            <select name="category" defaultValue="PAIR">
              <option value="DIGIT">Số đơn</option>
              <option value="PAIR">Cặp số</option>
            </select>
          </label>
          <label>Số cần luận giải<input name="digits" required inputMode="numeric" pattern="[0-9]{1,2}" placeholder="68" /><small>Nhập 1 chữ số cho số đơn hoặc 2 chữ số cho cặp số. Hệ thống tự tạo mã.</small></label>
          <label>Tên ý nghĩa<input name="title" required minLength={2} maxLength={120} placeholder="Ví dụ: Lộc phát" /></label>
          <label>Điểm tham khảo (1–10)<input name="weight" type="number" min={1} max={10} defaultValue={8} /></label>
          <label>Diễn giải tham khảo<textarea name="description" required minLength={2} maxLength={2000} placeholder="Ví dụ: Theo quan niệm dân gian, 68 thường được đọc là lộc phát." /></label>
          <button className="admBtn admBtnPrimary" type="submit">Lưu quy tắc</button>
        </form>
        </AdminFormDialog>
            )}
          </div>
        </div>
        <label className="catalogSearch">
          <span>Tìm trong {current.label.toLocaleLowerCase('vi')}</span>
          <input className="admInput" type="search" value={search} onChange={event => setSearch(event.target.value)}
            placeholder={group === 'provinces' ? 'Tên tỉnh hoặc mã biển' : 'Tên hoặc mã'} />
        </label>
        {unavailable.includes(current.key) && <button type="button" className="admBtn" onClick={() => void loadAll()} disabled={loading}>Tải lại dữ liệu</button>}
        {group === 'categories' && (
          <div className="tableScroll">
            <table>
              <thead>
                <tr>
                  <th>Tên danh mục</th>
                  <th>Mã danh mục</th>
                  <th>Số biển trong nhóm</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {visibleCategories.length === 0 && emptyRow(4)}
                {visibleCategories.map((c) => (
                  <tr key={c.id}>
                    <td><b>{c.name}</b></td>
                    <td>{c.slug}</td>
                    <td>{c._count?.maps ?? 0}</td>
                    <td>
                      {can('categories.delete') && <button type="button" className="admBtn" aria-label={`Xóa danh mục ${c.name}`} onClick={() => void removeCategory(c.id)}>
                        <Trash2 size={14} aria-hidden="true" />
                      </button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {group === 'rules' && (
          <>
            <div className="tableScroll">
              <table>
                <thead><tr><th>Tên nhóm / mã nhóm</th><th>Điều kiện nhận diện</th><th>Thứ tự hiển thị</th><th>Trạng thái</th></tr></thead>
                <tbody>
                  {visibleRules.length === 0 && emptyRow(4)}
                  {visibleRules.map(rule => (
                    <tr key={rule.id}>
                      <td><b>{rule.name}</b><small>{rule.slug}</small></td>
                      <td>
                        {describePlateRule(rule.pattern)}
                        <details>
                          <summary>Xem mã kỹ thuật</summary>
                          <code>{rule.pattern}</code>
                        </details>
                      </td>
                      <td>{rule.priority}</td>
                      <td>{rule.active ? 'Đang bật' : 'Đã tắt'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {previewSamples && (
              <section className="surfaceMuted catalogPreview" aria-label="Kết quả xem trước">
                <div className="panelHeading"><h3>Xem trước phân loại kho ({previewSamples.length} mẫu)</h3><button type="button" className="admBtn" onClick={() => setPreviewSamples(null)}>Đóng kết quả</button></div>
                {previewSamples.length === 0 ? <p>Kho chưa có biển số để xem trước.</p> : (
                  <ul className="admList">{previewSamples.map(sample => <li key={sample.id}><b>{sample.number}</b> · {sample.tags.map(tag => tag.name).join(', ') || 'Biển thường'}</li>)}</ul>
                )}
              </section>
            )}
          </>
        )}
        {group === 'provinces' && (
          <div className="tableScroll">
            <table>
              <thead>
                <tr>
                  <th>Tỉnh thành</th>
                  <th>Đầu số biển</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {visibleProvinces.length === 0 && emptyRow(3)}
                {visibleProvinces.map((p) => (
                  <tr key={p.id}>
                    <td><b>{p.name}</b></td>
                    <td>{p.codes.map((c) => c.code).join(', ') || 'Chưa có mã'}</td>
                    <td>
                      {can('settings.manage') && <button type="button" className="admBtn" aria-label={`Thêm mã biển cho ${p.name}`} onClick={() => addProvinceCode(p.id)}>
                        Thêm mã
                      </button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {group === 'feng-shui' && (
          <div className="tableScroll">
            <table>
              <thead>
                <tr>
                  <th>Số cần luận giải</th>
                  <th>Loại dãy số</th>
                  <th>Tên ý nghĩa</th>
                  <th>Điểm tham khảo</th>
                </tr>
              </thead>
              <tbody>
                {visibleFsRules.length === 0 && emptyRow(4)}
                {visibleFsRules.map((r) => (
                  <tr key={r.id}>
                    <td><b>{r.key.replace(/^(?:digit|pair)_(?=[0-9]+$)/, '')}</b></td>
                    <td>{fengShuiGroups[r.category] ?? r.category}</td>
                    <td>{r.title}</td>
                    <td>{r.weight}/10</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function AdminRbacPanel({
  api,
  onToast,
  onError,
  canCreateStaff,
}: {
  api: ApiFn;
  onToast: (m: string) => void;
  onError: (m: string) => void;
  canCreateStaff: boolean;
}) {
  const [users, setUsers] = useState<{ id: string; email: string; fullName: string; status: string; roles: { role: { slug: string; name: string } }[] }[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [view, setView] = useState<'accounts' | 'roles'>('accounts');
  const [rolesError, setRolesError] = useState('');
  const [createPending, setCreatePending] = useState(false);
  const [createError, setCreateError] = useState('');
  const creating = useRef(false);
  const createForm = useRef<HTMLFormElement>(null);
  const staffRoles = roles.filter(role => isStaffRole(role.slug));

  const loadUsers = useCallback(async () => {
    try {
      const [u, r] = await Promise.all([
        api('/admin/users'),
        canCreateStaff ? api('/admin/roles').then(result => {
          setRolesError('');
          return result;
        }).catch(error => {
          setRolesError(error instanceof Error ? error.message : 'Không tải được danh sách vai trò.');
          return [];
        }) : [],
      ]);
      setUsers(u as typeof users);
      setRoles(r as typeof roles);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Không tải được danh sách tài khoản.');
    }
  }, [api, canCreateStaff, onError]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  async function createStaff(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (creating.current) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    creating.current = true;
    setCreatePending(true);
    setCreateError('');
    try {
      await api('/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: String(data.get('fullName') ?? '').trim(),
          email: String(data.get('email') ?? '').trim(),
          password: data.get('password'),
          roleSlug: data.get('roleSlug'),
        }),
      });
      form.reset();
      form.closest('dialog')?.close();
      onToast('Đã thêm tài khoản nội bộ.');
      await loadUsers();
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Không thêm được tài khoản.');
    } finally {
      creating.current = false;
      setCreatePending(false);
    }
  }

  async function toggleUserStatus(u: (typeof users)[number]) {
    const nextStatus = u.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    try {
      await api(`/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus, roleSlugs: u.roles.map((r) => r.role.slug) }),
      });
      onToast(`Đã cập nhật tài khoản ${u.email} sang ${nextStatus}.`);
      await loadUsers();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Cập nhật thất bại (chỉ Super Admin).');
    }
  }

  async function assignRole(u: (typeof users)[number], roleSlug: string) {
    if (!roleSlug) return;
    try {
      await api(`/admin/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: u.status, roleSlugs: [roleSlug] }),
      });
      onToast(`Đã gán vai trò ${roleSlug} cho ${u.email}.`);
      await loadUsers();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Cập nhật vai trò thất bại.');
    }
  }

  return (
    <div>
      {canCreateStaff && <nav className="catalogGroups" aria-label="Tài khoản và phân quyền">
        <button type="button" className="admBtn" aria-pressed={view === 'accounts'} onClick={() => setView('accounts')}>Tài khoản và quyền truy cập</button>
        <button type="button" className="admBtn" aria-pressed={view === 'roles'} onClick={() => setView('roles')}>Cấu hình vai trò</button>
      </nav>}
      {canCreateStaff && rolesError && <div className="adminPanel">
        <p className="adminError" role="alert">{rolesError}</p>
        <button type="button" className="admBtn" onClick={() => void loadUsers()}>Tải lại vai trò</button>
      </div>}
      {view === 'roles' && canCreateStaff ? <AdminRoleSettings api={api} roles={roles} onSaved={async () => {
        onToast('Đã lưu cấu hình vai trò.');
        await loadUsers();
      }} /> : <div className="adminColumns">
      <section className="adminPanel">
        <div className="panelHeading">
          <h2>Tài khoản hệ thống ({users.length})</h2>
          {canCreateStaff && (
            <AdminFormDialog title="Thêm tài khoản nội bộ" size="compact" pending={createPending} error={createError}
              onOpen={() => setCreateError('')} onClose={() => { createForm.current?.reset(); setCreateError(''); }}>
              <form ref={createForm} className="adminPanel plateForm" onSubmit={createStaff}>
                <label>Họ và tên<input name="fullName" autoComplete="off" required minLength={2} maxLength={120} /></label>
                <label>Email đăng nhập<input name="email" type="email" autoComplete="off" required maxLength={190} /></label>
                <label>Mật khẩu<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={256} /><small>Ít nhất 12 ký tự.</small></label>
                <label>Vai trò
                  <select name="roleSlug" defaultValue="" required>
                    <option value="" disabled>Chọn vai trò</option>
                    {staffRoles.map(role => <option key={role.id} value={role.slug}>{role.name}</option>)}
                  </select>
                </label>
                {staffRoles.length === 0 && <p>Chưa tải được vai trò nội bộ. Vui lòng đóng hộp thoại và tải lại trang.</p>}
                <button className="admBtn admBtnPrimary" type="submit" disabled={createPending || staffRoles.length === 0}>Tạo tài khoản</button>
              </form>
            </AdminFormDialog>
          )}
        </div>
        <div className="tableScroll">
          <table>
            <thead>
              <tr>
                <th>Tài khoản</th>
                <th>Vai trò hiện tại</th>
                <th>Trạng thái</th>
                {canCreateStaff && <th>Đổi vai trò</th>}
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <b>{u.fullName}</b>
                    <small>{u.email}</small>
                  </td>
                  <td>{u.roles.map((r) => r.role.name).join(', ') || 'Chưa gán'}</td>
                  <td>
                    {canCreateStaff ? <button type="button" className="admBtn" onClick={() => void toggleUserStatus(u)}>
                      {getUserStatusLabel(u.status)}
                    </button> : getUserStatusLabel(u.status)}
                  </td>
                  {canCreateStaff && <td>
                    <select
                      className="excelCellInput"
                      aria-label={`Vai trò của ${u.email}`}
                      defaultValue=""
                      onChange={(e) => void assignRole(u, e.target.value)}
                    >
                      <option value="">-- Chọn vai trò --</option>
                      {roles.map((r) => (
                        <option key={r.id} value={r.slug}>{r.name}</option>
                      ))}
                    </select>
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {canCreateStaff && <AdminRoleOverview roles={roles} />}
      </div>}
    </div>
  );
}

export function AdminCrmDetail({
  customerId,
  customerName,
  tags,
  canManageTags,
  onTagsChange,
  api,
  onToast,
  onError,
}: {
  customerId: string;
  customerName: string;
  tags: { id: string; tag: string }[];
  canManageTags: boolean;
  onTagsChange: (update: (current: { id: string; tag: string }[]) => { id: string; tag: string }[]) => void;
  api: ApiFn;
  onToast: (m: string) => void;
  onError: (m: string) => void;
}) {
  const openAction = useAdminAction();
  const formSaving = useRef(false);
  const [dialogPending, setDialogPending] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const [notes, setNotes] = useState<{ id: string; content: string; remindAt?: string; createdAt: string }[]>([]);

  const loadNotes = useCallback(async () => {
    try {
      const res = (await api(`/admin/customers/${customerId}/notes`)) as typeof notes;
      setNotes(res ?? []);
    } catch {
      // ignore
    }
  }, [api, customerId]);

  useEffect(() => {
    void loadNotes();
  }, [loadNotes]);

  async function addNote(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    if (formSaving.current) return;
    formSaving.current = true;
    setDialogPending(true);
    setDialogError('');
    try {
      await api(`/admin/customers/${customerId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ content: f.get('content'), remindAt: f.get('remindAt') || undefined }),
      });
      form.reset();
      form.closest('dialog')?.close();
      onToast('Đã lưu ghi chú chăm sóc.');
      await loadNotes();
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : 'Lỗi lưu ghi chú.');
      onError(err instanceof Error ? err.message : 'Lỗi lưu ghi chú.');
    } finally {
      formSaving.current = false;
      setDialogPending(false);
    }
  }

  function addTag() {
    openAction({
      title: 'Gắn thẻ khách hàng',
      description: customerName,
      label: 'Gắn thẻ',
      fields: [{ name: 'tag', label: 'Tên thẻ', maxLength: 60 }],
      submit: async ({ tag }) => {
        const saved = await api(`/admin/customers/${customerId}/tags`, { method: 'POST', body: JSON.stringify({ tag }) }) as { id: string; tag: string };
        onTagsChange(current => current.some(item => item.id === saved.id) ? current : [...current, saved].sort((a, b) => a.tag.localeCompare(b.tag, 'vi')));
        onToast(`Đã gắn thẻ “${saved.tag}” cho ${customerName}.`);
      },
    });
  }

  function removeTag(tag: { id: string; tag: string }) {
    openAction({
      title: 'Gỡ thẻ khách hàng',
      description: `Gỡ thẻ “${tag.tag}” khỏi hồ sơ của ${customerName}?`,
      label: 'Gỡ thẻ',
      submit: async () => {
        await api(`/admin/customers/${customerId}/tags/${encodeURIComponent(tag.tag)}`, { method: 'DELETE' });
        onTagsChange(current => current.filter(item => item.id !== tag.id));
        onToast(`Đã gỡ thẻ “${tag.tag}”.`);
      },
    });
  }

  return (
    <section className="adminPanel" style={{ marginTop: '16px' }}>
      <div className="panelHeading">
        <div>
          <h3>Chăm sóc khách hàng: {customerName}</h3>
          <small>Lịch sử ghi chú &amp; hẹn nhắc gọi lại</small>
        </div>
        {canManageTags && <button type="button" className="admBtn" onClick={addTag}>
          <Tag size={14} aria-hidden="true" />
          <span>Gắn thẻ</span>
        </button>}
      </div>
      <div className="crmTags" aria-label="Thẻ khách hàng">
        {tags.length ? tags.map(tag => (
          <span className="crmTag" key={tag.id}>{tag.tag}
            {canManageTags && <button type="button" aria-label={`Gỡ thẻ ${tag.tag}`} onClick={() => removeTag(tag)}>×</button>}
          </span>
        )) : <small>Chưa có thẻ.</small>}
      </div>
      <AdminFormDialog title="Thêm ghi chú" pending={dialogPending} error={dialogError} onOpen={() => setDialogError('')} size="compact">
        <form onSubmit={addNote} className="plateForm" style={{ marginBottom: '14px' }}>
          <label>Nội dung chăm sóc<textarea name="content" required rows={2} /></label>
          <div className="formPair">
            <label>Nhắc lịch (tùy chọn)<input name="remindAt" type="datetime-local" /></label>
            <button className="admBtn admBtnPrimary" type="submit" style={{ alignSelf: 'end' }}>Lưu ghi chú</button>
          </div>
        </form>
      </AdminFormDialog>
      <ul className="admList">
        {notes.map((n) => (
          <li key={n.id}>
            {n.content} <small>({new Date(n.createdAt).toLocaleString('vi-VN')})</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

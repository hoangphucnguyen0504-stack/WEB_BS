'use client';

import { type FormEvent, useEffect, useRef, useState } from 'react';

export type AdminRole = {
  id: string;
  slug: string;
  name: string;
  _count: { userRoles: number };
  rolePermissions: { permission: { key: string } }[];
};

const responsibilities: Record<string, string> = {
  accountant: 'Theo dõi công nợ, đối chiếu đặt cọc, thanh toán và hoàn tiền.',
  customer: 'Dùng website để tra cứu biển số, lưu yêu thích và theo dõi giao dịch của chính mình.',
  sales: 'Tiếp nhận yêu cầu tư vấn, chăm sóc khách hàng và lập giao dịch.',
  content: 'Soạn bài viết, xuất bản tin tức và cập nhật banner.',
  manager: 'Theo dõi hoạt động kho, tư vấn, khách hàng và tiến độ giao dịch.',
  inventory: 'Cập nhật kho biển số, nhập xuất dữ liệu và phân loại biển.',
  admin: 'Vận hành website và các nghiệp vụ quản trị theo quyền được cấp.',
  'super-admin': 'Quản trị toàn hệ thống, gồm tài khoản, vai trò và phân quyền.',
};

const sections: Record<string, string> = {
  dashboard: 'Tổng quan', plates: 'Kho biển số', listings: 'Tin đăng bán biển', categories: 'Danh mục biển số',
  consultations: 'Tư vấn', customers: 'Hồ sơ khách hàng', posts: 'Bài viết', banners: 'Banner',
  transactions: 'Giao dịch', payments: 'Thu chi', settings: 'Cấu hình website', branches: 'Chi nhánh',
  notifications: 'Thông báo quản trị', roles: 'Vai trò và phân quyền', users: 'Tài khoản hệ thống',
};

const actions: Record<string, string> = {
  read: 'Xem', create: 'Thêm', update: 'Cập nhật', delete: 'Xóa', import: 'Nhập dữ liệu',
  export: 'Xuất dữ liệu', publish: 'Xuất bản', manage: 'Quản lý',
};

const specificLabels: Record<string, string> = {
  'payments.manage': 'Ghi nhận và xác nhận đặt cọc, thanh toán; xử lý hoàn tiền',
  'transactions.update': 'Cập nhật tiến độ giao dịch',
  'customers.manage': 'Thêm, cập nhật và quản lý hồ sơ khách hàng',
  'users.manage': 'Tạo tài khoản, đổi vai trò và trạng thái tài khoản',
  'roles.manage': 'Cấu hình vai trò và quyền truy cập',
  'settings.manage': 'Quản lý cấu hình website, khối trang chủ, tỉnh thành và quy tắc phong thủy',
};

const superAdminOnly = new Set(['roles.read', 'roles.manage', 'users.manage']);

function permissionLabel(key: string) {
  const [section, action] = key.split('.');
  if (specificLabels[key]) return specificLabels[key];
  if (!sections[section] || !actions[action]) return key;
  return `${actions[action]} ${sections[section].toLocaleLowerCase('vi')}`;
}

function groupPermissions(keys: string[]) {
  const groups = new Map<string, string[]>();
  for (const key of keys) {
    const section = sections[key.split('.')[0]] ?? 'Quyền khác';
    const group = groups.get(section) ?? [];
    group.push(key);
    groups.set(section, group);
  }
  return [...groups];
}

export function AdminRoleOverview({ roles }: { roles: AdminRole[] }) {
  return (
    <section className="adminPanel">
      <h2>Vai trò và quyền truy cập ({roles.length})</h2>
      <ul className="admList">
        {roles.map(role => {
          const permissions = role.rolePermissions.map(item => item.permission.key).filter(key => !superAdminOnly.has(key));
          const access = groupPermissions(permissions);
          return (
            <li key={role.id}>
              <b>{role.name}</b> · {role._count.userRoles} tài khoản
              <p>{responsibilities[role.slug] ?? 'Công việc của vai trò này phụ thuộc vào quyền được cấp.'}</p>
              {role.slug === 'super-admin' && <p>Có toàn quyền truy cập khu vực quản trị.</p>}
              {role.slug === 'customer' && <p>Truy cập tài khoản cá nhân trên website.</p>}
              {role.slug !== 'super-admin' && role.slug !== 'customer' && (
                permissions.length ? <>
                  <p><strong>Khu vực được cấp quyền</strong> {access.map(([group]) => group).join(', ')}.</p>
                  <details>
                    <summary>Xem từng quyền ({permissions.length})</summary>
                    {access.map(([group, keys]) => (
                      <div key={group}>
                        <strong>{group}</strong>
                        <ul>{keys.map(key => <li key={key}>{permissionLabel(key)}</li>)}</ul>
                      </div>
                    ))}
                  </details>
                </> : <p>Chưa có quyền nghiệp vụ được cấp.</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function AdminRoleSettings({ roles, api, onSaved }: {
  roles: AdminRole[];
  api: (path: string, init?: RequestInit) => Promise<unknown>;
  onSaved: () => Promise<void>;
}) {
  const [roleId, setRoleId] = useState('');
  const [creating, setCreating] = useState(false);
  const [permissions, setPermissions] = useState<string[] | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [pending, setPending] = useState(false);
  const saving = useRef(false);
  const role = roles.find(item => item.id === roleId);

  useEffect(() => {
    let current = true;
    api('/admin/permissions').then(result => {
      if (current) setPermissions((result as { key: string }[]).map(item => item.key));
    }).catch(error => {
      if (current) setLoadError(error instanceof Error ? error.message : 'Không tải được danh sách quyền.');
    });
    return () => { current = false; };
  }, [api, loadAttempt]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || (!creating && !role) || !permissions) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') ?? '').trim();
    const generatedSlug = name.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-/, '').slice(0, 64).replace(/-$/, '');
    const slug = role?.slug ?? (String(data.get('slug') ?? '').trim() || generatedSlug);
    if (!slug) {
      setSaveError('Nhập mã vai trò bằng chữ không dấu, ví dụ giam-sat-kho.');
      return;
    }
    const retained = role?.rolePermissions.map(item => item.permission.key).filter(key => superAdminOnly.has(key)) ?? [];
    saving.current = true;
    setPending(true);
    setSaveError('');
    try {
      const saved = await api(creating ? '/admin/roles/custom' : '/admin/roles', {
        method: 'POST',
        body: JSON.stringify({ slug, name, permissions: [...data.getAll('permission'), ...retained] }),
      }) as { id: string };
      await onSaved();
      if (creating) {
        setRoleId(saved.id);
        setCreating(false);
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Không lưu được cấu hình vai trò.');
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return (
    <section className="adminPanel">
      <div className="panelHeading adminRoleHeading">
        <div>
          <h2>Cấu hình vai trò</h2>
          <p>Chọn vai trò để xem và chỉnh quyền. Thay đổi áp dụng cho mọi tài khoản giữ vai trò đó.</p>
        </div>
        <button className="admBtn admBtnPrimary" type="button" disabled={pending || creating || !permissions}
          onClick={() => { setRoleId(''); setCreating(true); setSaveError(''); }}>Tạo vai trò mới</button>
      </div>
      {!creating && <label className="adminRolePicker">
        <span>Vai trò cần chỉnh</span>
        <select className="admInput" value={roleId} disabled={pending} onChange={event => { setRoleId(event.target.value); setSaveError(''); }}>
          <option value="">Chọn vai trò</option>
          {roles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>}
      {loadError && <><p role="alert" className="adminError">{loadError}</p><button type="button" className="admBtn" onClick={() => { setLoadError(''); setLoadAttempt(attempt => attempt + 1); }}>Tải lại quyền</button></>}
      {!permissions && !loadError && <p role="status">Đang tải danh sách quyền…</p>}
      {role && <p>{responsibilities[role.slug]}</p>}
      {role?.slug === 'super-admin' && <p>Super Admin có toàn quyền theo cấu hình hệ thống.</p>}
      {role?.slug === 'customer' && <p>Khách hàng sử dụng các chức năng tài khoản cá nhân trên website.</p>}
      {(creating || (role && role.slug !== 'super-admin' && role.slug !== 'customer')) && permissions && (
        <form key={role?.id ?? 'new-role'} className="plateForm" onSubmit={save}>
          <fieldset disabled={pending}>
            <label>Tên hiển thị<input name="name" required minLength={2} maxLength={100} defaultValue={role?.name} placeholder="Ví dụ: Giám sát kho" /></label>
            {creating && <label>Mã vai trò (tùy chọn)<input name="slug" maxLength={64} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="giam-sat-kho" /><small>Để trống để tạo mã từ tên hiển thị.</small></label>}
            <p>Quyền tài khoản và phân quyền do Super Admin quản lý. Với tác vụ thêm hoặc sửa, hãy cấp thêm quyền xem của cùng mục nếu có.</p>
            <div className="adminColumns">
              {groupPermissions(permissions.filter(key => !superAdminOnly.has(key))).map(([group, keys]) => (
                <fieldset key={group}>
                  <legend>{group}</legend>
                  {keys.map(key => (
                    <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input type="checkbox" name="permission" value={key} style={{ width: 'auto' }}
                        defaultChecked={role?.rolePermissions.some(item => item.permission.key === key) ?? false} />
                      {permissionLabel(key)}
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
          </fieldset>
          {saveError && <p role="alert" className="adminError">{saveError}</p>}
          <div className="adminDialogActions">
            {creating && <button type="button" className="admBtn" disabled={pending} onClick={() => { setCreating(false); setSaveError(''); }}>Hủy</button>}
            <button type="submit" className="admBtn admBtnPrimary" disabled={pending}>{pending ? 'Đang lưu…' : creating ? 'Lưu vai trò mới' : 'Lưu cấu hình vai trò'}</button>
          </div>
        </form>
      )}
    </section>
  );
}

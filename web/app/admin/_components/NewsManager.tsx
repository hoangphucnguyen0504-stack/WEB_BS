'use client';
import { useAdminAction } from './AdminActionDialog';
import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FolderPlus,
  Image as ImageIcon,
  Monitor,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Send,
  Smartphone,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import { AdminFormDialog, openAdminForm } from './AdminFormDialog';
import { AdminPager } from './AdminPager';
import { NewsRichEditor } from './NewsRichEditor';
import { apiFetch } from '../../_lib/apiFetch';
import { resolveBannerImageSrc } from '../../_lib/bannerImage';

type ApiFn = (path: string, init?: RequestInit) => Promise<unknown>;

export type PostCategoryRow = {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
  sortOrder: number;
  active: boolean;
  _count?: { posts: number };
};

export type AdminPostRow = {
  id: string;
  slug: string;
  title: string;
  excerpt?: string | null;
  content: string;
  thumbnailUrl?: string | null;
  ogImageUrl?: string | null;
  tags?: string | null;
  authorName?: string | null;
  seoTitle?: string | null;
  metaDescription?: string | null;
  views: number;
  status: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'HIDDEN';
  published: boolean;
  featured: boolean;
  sortOrder: number;
  publishedAt?: string | null;
  scheduledAt?: string | null;
  categoryId?: string | null;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  category?: { id: string; slug: string; name: string } | null;
  effectiveState?: {
    displayStatus: string;
    statusLabel: string;
    publicVisible: boolean;
  };
};

type MediaRow = {
  id: string;
  fileName: string;
  size: number;
  url: string;
};

type PostCounts = {
  draft: number;
  scheduled: number;
  published: number;
  hidden: number;
  featured: number;
};

function toDateTimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function makeSlug(text: string): string {
  return text
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 160);
}

function toneForStatus(displayStatus?: string): 'live' | 'scheduled' | 'expired' | 'off' {
  if (displayStatus === 'LIVE') return 'live';
  if (displayStatus === 'SCHEDULED') return 'scheduled';
  if (displayStatus === 'DELETED') return 'expired';
  return 'off';
}

export function NewsManager({
  api,
  onToast,
  onError,
  permissions,
  isSuperAdmin,
  onOpenHomeShelves,
}: {
  api: ApiFn;
  onToast: (m: string) => void;
  onError: (m: string) => void;
  permissions: string[];
  isSuperAdmin: boolean;
  onOpenHomeShelves?: () => void;
}) {
  const openAction = useAdminAction();
  const canCreate = isSuperAdmin || permissions.includes('posts.create');
  const canUpdate = isSuperAdmin || permissions.includes('posts.update');
  const canPublish = isSuperAdmin || permissions.includes('posts.publish');
  const canDelete = isSuperAdmin || permissions.includes('posts.delete');

  const [posts, setPosts] = useState<AdminPostRow[]>([]);
  const [categories, setCategories] = useState<PostCategoryRow[]>([]);
  const [media, setMedia] = useState<MediaRow[]>([]);
  const [counts, setCounts] = useState<PostCounts>({ draft: 0, scheduled: 0, published: 0, hidden: 0, featured: 0 });
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  // Filters
  const [q, setQ] = useState('');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterCategoryId, setFilterCategoryId] = useState('');
  const [filterFeaturedOnly, setFilterFeaturedOnly] = useState(false);
  const [filterDeleted, setFilterDeleted] = useState<'active' | 'deleted'>('active');

  // Category modal state
  const [catManagerOpen, setCatManagerOpen] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catOrderText, setCatOrderText] = useState('0');

  // Post editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [content, setContent] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [ogImageUrl, setOgImageUrl] = useState('');
  const [tags, setTags] = useState('');
  const [authorName, setAuthorName] = useState('Ban Biên Tập');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'HIDDEN'>('DRAFT');
  const [featured, setFeatured] = useState(false);
  const [sortOrderText, setSortOrderText] = useState('0');
  const [publishedAt, setPublishedAt] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [seoTitle, setSeoTitle] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Upload & preview
  const [uploadingThumb, setUploadingThumb] = useState(false);
  const [uploadingOg, setUploadingOg] = useState(false);
  const [showMediaPicker, setShowMediaPicker] = useState<'thumb' | 'og' | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [listPreviewPost, setListPreviewPost] = useState<AdminPostRow | null>(null);

  const formRef = useRef<HTMLFormElement>(null);
  const thumbFileRef = useRef<HTMLInputElement>(null);
  const ogFileRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const listPreviewDialogRef = useRef<HTMLDialogElement>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '15',
        deleted: filterDeleted,
      });
      if (q.trim()) params.set('q', q.trim());
      if (filterStatus !== 'ALL') params.set('status', filterStatus);
      if (filterCategoryId) params.set('categoryId', filterCategoryId);
      if (filterFeaturedOnly) params.set('featured', 'true');

      const [postRes, catRes, medRes] = await Promise.all([
        api(`/admin/posts?${params.toString()}`),
        api('/admin/posts/categories').catch(() => []),
        api('/admin/posts/media').catch(() => []),
      ]);

      const data = postRes as { items: AdminPostRow[]; total: number; pages: number; counts: PostCounts };
      setPosts(data.items ?? []);
      setTotal(data.total ?? 0);
      setPages(data.pages ?? 1);
      if (data.counts) setCounts(data.counts);
      setCategories(Array.isArray(catRes) ? (catRes as PostCategoryRow[]) : []);
      setMedia(Array.isArray(medRes) ? (medRes as MediaRow[]) : []);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Không tải được dữ liệu tin tức.');
    } finally {
      setLoading(false);
    }
  }, [api, filterCategoryId, filterDeleted, filterFeaturedOnly, filterStatus, onError, page, q]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function resetEditorFields() {
    setEditingId(null);
    setTitle('');
    setSlug('');
    setExcerpt('');
    setContent('');
    setThumbnailUrl('');
    setOgImageUrl('');
    setTags('');
    setAuthorName('Ban Biên Tập');
    setCategoryId(categories[0]?.id ?? '');
    setStatus('DRAFT');
    setFeatured(false);
    setSortOrderText('0');
    setPublishedAt('');
    setScheduledAt('');
    setSeoTitle('');
    setMetaDescription('');
    setFormError('');
    setPreviewOpen(false);
    setShowMediaPicker(null);
  }

  function startEdit(p: AdminPostRow) {
    setEditingId(p.id);
    setTitle(p.title);
    setSlug(p.slug);
    setExcerpt(p.excerpt ?? '');
    setContent(p.content);
    setThumbnailUrl(p.thumbnailUrl ?? '');
    setOgImageUrl(p.ogImageUrl ?? '');
    setTags(p.tags ?? '');
    setAuthorName(p.authorName ?? 'Ban Biên Tập');
    setCategoryId(p.categoryId ?? '');
    setStatus(p.status ?? (p.published ? 'PUBLISHED' : 'DRAFT'));
    setFeatured(Boolean(p.featured));
    setSortOrderText(String(p.sortOrder ?? 0));
    setPublishedAt(toDateTimeLocal(p.publishedAt));
    setScheduledAt(toDateTimeLocal(p.scheduledAt));
    setSeoTitle(p.seoTitle ?? '');
    setMetaDescription(p.metaDescription ?? '');
    setFormError('');
    setPreviewOpen(false);
    openAdminForm('post-editor');
    setTimeout(() => titleInputRef.current?.focus({ preventScroll: true }), 100);
  }

  function autoGenerateSeo() {
    if (!title.trim()) return;
    if (!slug.trim()) setSlug(makeSlug(title));
    if (!seoTitle.trim()) setSeoTitle(`${title.trim()} | Kho Biển Số Đẹp`.slice(0, 200));
    if (!metaDescription.trim()) {
      const stripped = content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const base = excerpt.trim() || stripped;
      if (base) setMetaDescription(base.slice(0, 300));
    }
  }

  async function handleUploadImage(e: ChangeEvent<HTMLInputElement>, target: 'thumb' | 'og') {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (target === 'thumb') setUploadingThumb(true);
    else setUploadingOg(true);
    setFormError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch('/admin/posts/upload', { method: 'POST', body: fd }, '/admin/login');
      const data = (await res.json()) as { url?: string; message?: string | string[] };
      if (!res.ok || !data.url) {
        throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message ?? 'Tải ảnh thất bại.');
      }
      if (target === 'thumb') setThumbnailUrl(data.url);
      else setOgImageUrl(data.url);
      onToast('Đã tải và tối ưu ảnh bài viết.');
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Lỗi tải ảnh.');
    } finally {
      setUploadingThumb(false);
      setUploadingOg(false);
    }
  }

  async function submitPost(e: FormEvent, overrideStatus?: 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'HIDDEN') {
    e.preventDefault();
    setFormError('');
    const nextStatus = overrideStatus ?? status;
    if ((nextStatus === 'PUBLISHED' || nextStatus === 'SCHEDULED') && !canPublish) {
      setFormError('Tài khoản của bạn chỉ được lưu bản nháp; cần quyền posts.publish để xuất bản.');
      return;
    }
    if (nextStatus === 'SCHEDULED' && !scheduledAt) {
      setFormError('Vui lòng chọn thời gian hẹn giờ xuất bản.');
      return;
    }
    const cleanText = content.replace(/<[^>]+>/g, '').trim();
    if (!cleanText && !/<(img|iframe|video|table)/i.test(content)) {
      setFormError('Vui lòng nhập nội dung chi tiết cho bài viết.');
      return;
    }

    setSaving(true);
    try {
      const parsedOrder = Math.max(0, Number.parseInt(sortOrderText || '0', 10) || 0);
      const payload = {
        title: title.trim(),
        slug: slug.trim() || undefined,
        excerpt: excerpt.trim() || undefined,
        content,
        thumbnailUrl: thumbnailUrl.trim() || undefined,
        ogImageUrl: ogImageUrl.trim() || undefined,
        tags: tags.trim() || undefined,
        authorName: authorName.trim() || undefined,
        categoryId: categoryId || undefined,
        status: nextStatus,
        featured,
        sortOrder: parsedOrder,
        publishedAt: publishedAt ? new Date(publishedAt).toISOString() : undefined,
        scheduledAt: nextStatus === 'SCHEDULED' && scheduledAt ? new Date(scheduledAt).toISOString() : undefined,
        seoTitle: seoTitle.trim() || undefined,
        metaDescription: metaDescription.trim() || undefined,
      };
      await api(editingId ? `/admin/posts/${editingId}` : '/admin/posts', {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      formRef.current?.closest('dialog')?.close();
      resetEditorFields();
      onToast(
        nextStatus === 'PUBLISHED'
          ? 'Đã xuất bản bài viết và đồng bộ lên website.'
          : nextStatus === 'SCHEDULED'
            ? 'Đã lên lịch xuất bản bài viết.'
            : 'Đã lưu bài viết.',
      );
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Không lưu được bài viết.');
    } finally {
      setSaving(false);
    }
  }

  async function quickStatus(p: AdminPostRow, nextStatus: 'DRAFT' | 'PUBLISHED' | 'HIDDEN') {
    try {
      await api(`/admin/posts/${p.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onToast(
        nextStatus === 'PUBLISHED'
          ? `Đã xuất bản "${p.title}" lên trang chủ và Tin tức.`
          : nextStatus === 'HIDDEN'
            ? `Đã ẩn bài viết "${p.title}".`
            : `Đã chuyển "${p.title}" về bản nháp.`,
      );
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái.');
    }
  }

  async function toggleFeatured(p: AdminPostRow) {
    try {
      await api(`/admin/posts/${p.id}/featured`, { method: 'PATCH' });
      onToast(p.featured ? 'Đã bỏ đánh dấu nổi bật.' : 'Đã đánh dấu bài viết nổi bật.');
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Lỗi cập nhật nổi bật.');
    }
  }

  async function movePostOrder(p: AdminPostRow, delta: -1 | 1) {
    const idx = posts.findIndex((x) => x.id === p.id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= posts.length) return;
    const copy = [...posts];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    const baseOrder = (page - 1) * 15;
    const items = copy.map((row, i) => ({ id: row.id, sortOrder: baseOrder + i }));
    try {
      await api('/admin/posts/reorder', { method: 'POST', body: JSON.stringify({ items }) });
      onToast('Đã cập nhật thứ tự hiển thị bài viết.');
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Không sắp xếp được bài viết.');
    }
  }

  async function duplicatePost(p: AdminPostRow) {
    try {
      await api(`/admin/posts/${p.id}/duplicate`, { method: 'POST' });
      onToast(`Đã sao chép "${p.title}" thành bản nháp mới.`);
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Không sao chép được bài viết.');
    }
  }

  function removePost(p: AdminPostRow) {
    openAction({
      title: 'Chuyển bài viết vào thùng rác',
      label: 'Chuyển vào thùng rác',
      description: `Xóa mềm bài viết "${p.title}"? (Có thể khôi phục từ mục Đã xóa)`,
      danger: true,
      submit: async () => {
        await api(`/admin/posts/${p.id}`, { method: 'DELETE' });
        onToast(`Đã chuyển bài viết "${p.title}" vào thùng rác.`);
        await loadAll();
      },
    });
  }

  async function restorePost(p: AdminPostRow) {
    try {
      await api(`/admin/posts/${p.id}/restore`, { method: 'PATCH' });
      onToast(`Đã khôi phục "${p.title}" về Bản nháp.`);
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Không khôi phục được bài viết.');
    }
  }

  async function saveCategory(e: FormEvent) {
    e.preventDefault();
    try {
      await api(editingCatId ? `/admin/posts/categories/${editingCatId}` : '/admin/posts/categories', {
        method: editingCatId ? 'PATCH' : 'POST',
        body: JSON.stringify({
          name: catName.trim(),
          slug: catSlug.trim() || undefined,
          description: catDesc.trim() || undefined,
          sortOrder: Number.parseInt(catOrderText || '0', 10) || 0,
          active: true,
        }),
      });
      setEditingCatId(null);
      setCatName('');
      setCatSlug('');
      setCatDesc('');
      setCatOrderText('0');
      onToast(editingCatId ? 'Đã cập nhật chuyên mục.' : 'Đã tạo chuyên mục bài viết.');
      await loadAll();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Không lưu được chuyên mục.');
    }
  }

  function deleteCategory(cat: PostCategoryRow) {
    openAction({
      title: 'Xóa chuyên mục',
      label: 'Xóa chuyên mục',
      description: `Xóa chuyên mục "${cat.name}"?`,
      danger: true,
      submit: async () => {
        await api(`/admin/posts/categories/${cat.id}`, { method: 'DELETE' });
        onToast(`Đã xóa chuyên mục "${cat.name}".`);
        await loadAll();
      },
    });
  }

  function openListPreview(p: AdminPostRow) {
    setListPreviewPost(p);
    listPreviewDialogRef.current?.showModal();
  }

  const parsedTagsList = tags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const previewTarget = listPreviewPost ?? {
    id: editingId ?? 'draft',
    slug: slug || makeSlug(title) || 'bai-viet-moi',
    title: title.trim() || 'Tiêu đề bài viết xem trước',
    excerpt: excerpt.trim() || 'Mô tả ngắn tóm lược nội dung trọng tâm của bài viết…',
    content: content || '<p>Nội dung bài viết sẽ hiển thị đầy đủ tại đây theo định dạng trang chi tiết.</p>',
    thumbnailUrl: thumbnailUrl.trim() || null,
    authorName: authorName.trim() || 'Ban Biên Tập',
    publishedAt: publishedAt || new Date().toISOString(),
    createdAt: new Date().toISOString(),
    tags,
    featured,
    views: 0,
    category: categories.find((c) => c.id === categoryId) ?? null,
  };

  return (
    <div style={{ display: 'grid', gap: '18px' }}>
      <div className="publishingStats" role="group" aria-label="Lọc nhanh bài viết">
        {([
          ['PUBLISHED', 'Đã xuất bản', counts.published],
          ['SCHEDULED', 'Đã lên lịch', counts.scheduled],
          ['DRAFT', 'Bản nháp', counts.draft],
          ['FEATURED', 'Nổi bật', counts.featured],
        ] as const).map(([key, label, count]) => {
          const active = key === 'FEATURED' ? filterFeaturedOnly : filterStatus === key && !filterFeaturedOnly;
          return (
            <button key={key} className="publishingStat" type="button" aria-pressed={active} onClick={() => {
              setFilterStatus(key === 'FEATURED' || active ? 'ALL' : key);
              setFilterFeaturedOnly(key === 'FEATURED' && !active);
              setPage(1);
            }}>
              <span>{label}</span><strong>{count}</strong>
            </button>
          );
        })}
      </div>

      <section className="adminPanel">
        <div className="panelHeading">
          <div>
            <h2>Quản lý Tin tức &amp; Kiến thức ({total})</h2>
            <small>Tự động đồng bộ bài đã xuất bản ra trang chủ &amp; trang Tin tức khách hàng</small>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <Link href="/news" target="_blank" rel="noopener noreferrer" className="admBtn">
              <ExternalLink size={14} aria-hidden="true" />
              <span>Xem trang /news</span>
            </Link>
            {onOpenHomeShelves && (
              <button type="button" className="admBtn" onClick={onOpenHomeShelves}>
                <Sparkles size={14} aria-hidden="true" />
                <span>Cấu hình hiển thị trang chủ</span>
              </button>
            )}
            <button
              type="button"
              className="admBtn"
              aria-expanded={catManagerOpen}
              onClick={() => setCatManagerOpen((v) => !v)}
            >
              <FolderPlus size={14} aria-hidden="true" />
              <span>Chuyên mục ({categories.length})</span>
            </button>
            {canCreate && (
              <button
                type="button"
                className="admBtn admBtnPrimary"
                onClick={() => {
                  resetEditorFields();
                  openAdminForm('post-editor');
                  setTimeout(() => titleInputRef.current?.focus({ preventScroll: true }), 100);
                }}
              >
                <Plus size={15} aria-hidden="true" />
                <span>Viết bài mới</span>
              </button>
            )}
          </div>
        </div>

        {catManagerOpen && (
          <div className="shelfBannerConfigBox" style={{ marginBottom: '16px' }}>
            <div className="panelHeading">
              <div>
                <b>Quản lý Chuyên mục Tin tức</b>
                <small>Phân nhóm bài viết theo Thủ tục, Phong thủy, Đấu giá…</small>
              </div>
              <button type="button" className="admBtn" onClick={() => setCatManagerOpen(false)}>
                Đóng
              </button>
            </div>
            <form onSubmit={(e) => void saveCategory(e)} className="formPair">
              <label>
                Tên chuyên mục *
                <input
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Thủ tục định danh"
                />
              </label>
              <label>
                Slug (để trống tự tạo)
                <input
                  value={catSlug}
                  onChange={(e) => setCatSlug(e.target.value)}
                  placeholder="thu-tuc-dinh-danh"
                />
              </label>
              <label>
                Mô tả ngắn
                <input value={catDesc} onChange={(e) => setCatDesc(e.target.value)} placeholder="Mô tả chuyên mục…" />
              </label>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'end' }}>
                <label style={{ width: '90px' }}>
                  Thứ tự
                  <input type="number" min={0} value={catOrderText} onChange={(e) => setCatOrderText(e.target.value)} />
                </label>
                <button type="submit" className="admBtn admBtnPrimary" disabled={!canCreate && !canUpdate}>
                  {editingCatId ? 'Lưu mục' : 'Thêm mục'}
                </button>
                {editingCatId && (
                  <button
                    type="button"
                    className="admBtn"
                    onClick={() => {
                      setEditingCatId(null);
                      setCatName('');
                      setCatSlug('');
                      setCatDesc('');
                      setCatOrderText('0');
                    }}
                  >
                    Hủy
                  </button>
                )}
              </div>
            </form>
            <div className="bannerFiltersGroup">
              {categories.map((cat) => (
                <div key={cat.id} className="admShelfTag" style={{ padding: '6px 10px', gap: '8px' }}>
                  <span>
                    <b>{cat.name}</b> ({cat._count?.posts ?? 0} bài)
                  </span>
                  {canUpdate && (
                    <button
                      type="button"
                      className="admBtn"
                      style={{ minHeight: '28px', padding: '2px 6px' }}
                      onClick={() => {
                        setEditingCatId(cat.id);
                        setCatName(cat.name);
                        setCatSlug(cat.slug);
                        setCatDesc(cat.description ?? '');
                        setCatOrderText(String(cat.sortOrder ?? 0));
                      }}
                      aria-label={`Sửa chuyên mục ${cat.name}`}
                    >
                      <Pencil size={12} aria-hidden="true" />
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      className="admBtn"
                      style={{ minHeight: '28px', padding: '2px 6px' }}
                      onClick={() => void deleteCategory(cat)}
                      aria-label={`Xóa chuyên mục ${cat.name}`}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bannerFiltersGroup" style={{ marginBottom: '14px' }}>
          <label className="bannerFilterLabel" style={{ flex: '1 1 240px' }}>
            <Search size={15} aria-hidden="true" />
            <input
              className="excelCellInput"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Tìm tiêu đề, slug, tag, tác giả…"
              aria-label="Tìm kiếm bài viết"
            />
          </label>
          <select
            className="excelCellInput"
            value={filterStatus}
            onChange={(e) => {
              setFilterStatus(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo trạng thái bài viết"
          >
            <option value="ALL">Tất cả trạng thái</option>
            <option value="PUBLISHED">Đã xuất bản</option>
            <option value="SCHEDULED">Đã lên lịch</option>
            <option value="DRAFT">Bản nháp</option>
            <option value="HIDDEN">Đang ẩn</option>
          </select>
          <select
            className="excelCellInput"
            value={filterCategoryId}
            onChange={(e) => {
              setFilterCategoryId(e.target.value);
              setPage(1);
            }}
            aria-label="Lọc theo chuyên mục"
          >
            <option value="">Tất cả chuyên mục</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <label className="checkLabel">
            <input
              type="checkbox"
              checked={filterFeaturedOnly}
              onChange={(e) => {
                setFilterFeaturedOnly(e.target.checked);
                setPage(1);
              }}
            />
            <span>Chỉ bài nổi bật</span>
          </label>
          <select
            className="excelCellInput"
            value={filterDeleted}
            onChange={(e) => {
              setFilterDeleted(e.target.value as 'active' | 'deleted');
              setPage(1);
            }}
            aria-label="Lọc bài hoạt động hoặc đã xóa"
          >
            <option value="active">Đang hoạt động</option>
            <option value="deleted">Thùng rác ({filterDeleted === 'deleted' ? total : 'Đã xóa'})</option>
          </select>
        </div>

        {loading && <p role="status">Đang tải danh sách bài viết…</p>}

        <div className="bannerListStack">
          {posts.map((p, idx) => {
            const eff = p.effectiveState ?? { displayStatus: p.published ? 'LIVE' : 'DRAFT', statusLabel: p.published ? 'Đang hiển thị' : 'Bản nháp', publicVisible: p.published };
            const tone = toneForStatus(eff.displayStatus);
            return (
              <article key={p.id} className="listingRowCard">
                <div style={{ display: 'grid', gap: '4px' }}>
                  <button
                    type="button"
                    className="admBtn"
                    disabled={!canUpdate || idx === 0}
                    onClick={() => void movePostOrder(p, -1)}
                    aria-label={`Đưa bài viết ${p.title} lên trên`}
                  >
                    <ArrowUp size={13} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="admBtn"
                    disabled={!canUpdate || idx === posts.length - 1}
                    onClick={() => void movePostOrder(p, 1)}
                    aria-label={`Đưa bài viết ${p.title} xuống dưới`}
                  >
                    <ArrowDown size={13} aria-hidden="true" />
                  </button>
                </div>

                <div className="listingRowThumb">
                  {p.thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={resolveBannerImageSrc(p.thumbnailUrl)} alt={p.title} />
                  ) : (
                    <FileText size={22} aria-hidden="true" />
                  )}
                </div>

                <div className="bannerRowInfo">
                  <div className="bannerRowMeta">
                    <b>{p.title}</b>
                    <span className={`admStatusTag admStatus-${tone}`}>
                      {tone === 'live' && <CheckCircle2 size={12} aria-hidden="true" style={{ marginRight: '4px' }} />}
                      {tone === 'scheduled' && <Clock size={12} aria-hidden="true" style={{ marginRight: '4px' }} />}
                      {tone === 'off' && <EyeOff size={12} aria-hidden="true" style={{ marginRight: '4px' }} />}
                      {eff.statusLabel}
                    </span>
                    {p.featured && (
                      <span className="admStatusTag admStatus-live">
                        <Star size={12} aria-hidden="true" style={{ marginRight: '4px' }} />
                        Nổi bật
                      </span>
                    )}
                    {p.category && <span className="admPosTag">{p.category.name}</span>}
                  </div>
                  {p.excerpt && <p>{p.excerpt}</p>}
                  <small>
                    Slug:{' '}
                    {eff.publicVisible ? (
                      <Link href={`/news/${p.slug}`} target="_blank" rel="noopener noreferrer">
                        <code>/news/{p.slug}</code>
                      </Link>
                    ) : (
                      <code>/news/{p.slug}</code>
                    )}{' '}
                    · Thứ tự: <b>#{p.sortOrder}</b> · Lượt xem: <b>{p.views}</b>
                    {p.authorName ? ` · Tác giả: ${p.authorName}` : ''}
                    {p.publishedAt ? ` · Đăng: ${new Date(p.publishedAt).toLocaleDateString('vi-VN')}` : ''}
                  </small>
                  {p.tags && (
                    <small>
                      <Tag size={11} aria-hidden="true" style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                      {p.tags}
                    </small>
                  )}
                </div>

                <div className="bannerRowActions">
                  <button type="button" className="admBtn" onClick={() => openListPreview(p)} title="Xem trước bài viết">
                    <Eye size={14} aria-hidden="true" />
                    <span>Xem trước</span>
                  </button>
                  {!p.deletedAt && canUpdate && (
                    <button
                      type="button"
                      className="admBtn"
                      onClick={() => void toggleFeatured(p)}
                      aria-pressed={p.featured}
                      title={p.featured ? 'Bỏ nổi bật' : 'Đánh dấu nổi bật'}
                    >
                      <Star size={14} aria-hidden="true" />
                    </button>
                  )}
                  {!p.deletedAt && canPublish && (
                    p.status === 'PUBLISHED' ? (
                      <button type="button" className="admBtn" onClick={() => void quickStatus(p, 'HIDDEN')}>
                        <EyeOff size={14} aria-hidden="true" />
                        <span>Ẩn</span>
                      </button>
                    ) : (
                      <button type="button" className="admBtn admBtnPrimary" onClick={() => void quickStatus(p, 'PUBLISHED')}>
                        <Send size={14} aria-hidden="true" />
                        <span>Xuất bản</span>
                      </button>
                    )
                  )}
                  {!p.deletedAt && canUpdate && (
                    <button type="button" className="admBtn" onClick={() => startEdit(p)}>
                      <Pencil size={14} aria-hidden="true" />
                      <span>Sửa</span>
                    </button>
                  )}
                  {!p.deletedAt && canCreate && (
                    <button type="button" className="admBtn" onClick={() => void duplicatePost(p)} title="Sao chép thành nháp">
                      <Copy size={14} aria-hidden="true" />
                    </button>
                  )}
                  {!p.deletedAt && canDelete && (
                    <button type="button" className="admBtn" onClick={() => void removePost(p)} aria-label={`Xóa bài ${p.title}`}>
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  )}
                  {p.deletedAt && canUpdate && (
                    <button type="button" className="admBtn admBtnPrimary" onClick={() => void restorePost(p)}>
                      <RotateCcw size={14} aria-hidden="true" />
                      <span>Khôi phục</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
          {!loading && posts.length === 0 && <p className="emptyAdmin">Chưa có bài viết nào phù hợp bộ lọc.</p>}
        </div>

        <AdminPager label="Phân trang bài viết" page={page} pages={pages} busy={loading} onPage={setPage} />
      </section>

      <AdminFormDialog title={editingId ? 'Chỉnh sửa bài viết' : 'Soạn bài viết mới'} id="post-editor" trigger={false} size="wide" pending={saving}>
        <form ref={formRef} className="plateForm" onSubmit={(e) => void submitPost(e)}>
          <div className="formPair">
            <label>
              Tiêu đề bài viết *
              <input
                ref={titleInputRef}
                required
                minLength={3}
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Hướng dẫn sang tên biển số định danh mới nhất..."
              />
            </label>
            <label>
              Đường dẫn (Slug) *
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  value={slug}
                  maxLength={180}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="huong-dan-sang-ten-bien-so"
                />
                <button type="button" className="admBtn" onClick={autoGenerateSeo} title="Tự động điền Slug & SEO">
                  <Sparkles size={14} aria-hidden="true" />
                </button>
              </div>
            </label>
          </div>

          <div className="formPair">
            <label>
              Chuyên mục
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">-- Chưa phân loại --</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Tác giả hiển thị
              <input
                maxLength={120}
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="Ban Biên Tập Kho Biển Số"
              />
            </label>
          </div>

          <div className="bannerUploadBox">
            <label>
              Ảnh đại diện bài viết (Thumbnail)
              <input
                value={thumbnailUrl}
                onChange={(e) => setThumbnailUrl(e.target.value)}
                placeholder="/api/posts/media/..."
              />
            </label>
            <div className="bannerUploadActions">
              <input
                ref={thumbFileRef}
                type="file"
                className="srOnly"
                tabIndex={-1}
                accept="image/jpeg,image/png,image/webp,image/avif"
                onChange={(e) => void handleUploadImage(e, 'thumb')}
              />
              <button
                type="button"
                className="admBtn"
                disabled={uploadingThumb}
                onClick={() => thumbFileRef.current?.click()}
              >
                <Upload size={14} aria-hidden="true" />
                <span>{uploadingThumb ? 'Đang tải…' : 'Upload ảnh bìa'}</span>
              </button>
              <button
                type="button"
                className="admBtn"
                onClick={() => setShowMediaPicker(showMediaPicker === 'thumb' ? null : 'thumb')}
              >
                <ImageIcon size={14} aria-hidden="true" />
                <span>Thư viện ({media.length})</span>
              </button>
            </div>
          </div>

          {showMediaPicker && media.length > 0 && (
            <div className="bannerMediaPicker" role="region" aria-label="Thư viện ảnh bài viết">
              <div className="panelHeading">
                <small>Chọn ảnh đã tải lên</small>
                <button type="button" className="admBtn" onClick={() => setShowMediaPicker(null)}>
                  Đóng
                </button>
              </div>
              <div className="bannerMediaGrid">
                {media.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className="bannerMediaTile"
                    onClick={() => {
                      if (showMediaPicker === 'thumb') setThumbnailUrl(m.url);
                      else setOgImageUrl(m.url);
                      setShowMediaPicker(null);
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={resolveBannerImageSrc(m.url)} alt={m.fileName} />
                    <small>{Math.round(m.size / 1024)} KB</small>
                  </button>
                ))}
              </div>
            </div>
          )}

          <label>
            Mô tả ngắn (Tóm tắt bài viết)
            <textarea
              rows={2}
              maxLength={500}
              value={excerpt}
              onChange={(e) => setExcerpt(e.target.value)}
              placeholder="Tóm tắt ngắn gọn nội dung chính hiển thị trên thẻ bài viết…"
            />
          </label>

          <div>
            <span style={{ display: 'block', fontWeight: 600, fontSize: '13px', marginBottom: '6px' }}>
              Nội dung bài viết * (Hỗ trợ định dạng, ảnh, video YouTube/MP4, bảng biểu, liên kết)
            </span>
            <NewsRichEditor value={content} onChange={setContent} disabled={!canCreate && !canUpdate} />
          </div>

          <div className="formPair">
            <label>
              Thẻ bài viết (phân tách bằng dấu phẩy)
              <input
                maxLength={255}
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                placeholder="định danh, thủ tục, biển ngũ quý"
              />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <label>
                Thứ tự hiển thị
                <input
                  type="number"
                  min={0}
                  max={9999}
                  value={sortOrderText}
                  onChange={(e) => setSortOrderText(e.target.value)}
                />
              </label>
              <label className="checkLabel" style={{ alignSelf: 'end' }}>
                <input type="checkbox" checked={featured} onChange={(e) => setFeatured(e.target.checked)} />
                <span>Bài viết nổi bật</span>
              </label>
            </div>
          </div>

          {parsedTagsList.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {parsedTagsList.map((tg) => (
                <span key={tg} className="admShelfTag">
                  #{tg}
                </span>
              ))}
            </div>
          )}

          <div className="formPair">
            <label>
              Trạng thái bài viết
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'HIDDEN')}
              >
                <option value="DRAFT">Bản nháp (Chưa hiển thị)</option>
                {canPublish && <option value="PUBLISHED">Xuất bản ngay</option>}
                {canPublish && <option value="SCHEDULED">Lên lịch đăng bài</option>}
                <option value="HIDDEN">Ẩn bài viết</option>
              </select>
            </label>
            {status === 'SCHEDULED' ? (
              <label>
                Thời gian tự động đăng *
                <input
                  type="datetime-local"
                  required
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                />
              </label>
            ) : (
              <label>
                Ngày đăng hiển thị
                <input type="datetime-local" value={publishedAt} onChange={(e) => setPublishedAt(e.target.value)} />
              </label>
            )}
          </div>

          <div className="shelfBannerConfigBox">
            <b>Cấu hình SEO &amp; Chia sẻ mạng xã hội</b>
            <label>
              Meta Title ({seoTitle.length}/200)
              <input
                maxLength={200}
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                placeholder="Tiêu đề hiển thị trên Google..."
              />
            </label>
            <label>
              Meta Description ({metaDescription.length}/500)
              <textarea
                rows={2}
                maxLength={500}
                value={metaDescription}
                onChange={(e) => setMetaDescription(e.target.value)}
                placeholder="Mô tả hiển thị trên kết quả tìm kiếm..."
              />
            </label>
            <div className="bannerUploadBox">
              <label>
                Ảnh chia sẻ (OG Image — để trống dùng ảnh đại diện)
                <input value={ogImageUrl} onChange={(e) => setOgImageUrl(e.target.value)} placeholder="/api/posts/media/..." />
              </label>
              <div className="bannerUploadActions">
                <input
                  ref={ogFileRef}
                  type="file"
                  className="srOnly"
                  tabIndex={-1}
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  onChange={(e) => void handleUploadImage(e, 'og')}
                />
                <button type="button" className="admBtn" disabled={uploadingOg} onClick={() => ogFileRef.current?.click()}>
                  <Upload size={14} aria-hidden="true" />
                  <span>{uploadingOg ? 'Đang tải…' : 'Upload ảnh chia sẻ'}</span>
                </button>
              </div>
            </div>
            <div className="seoSnippetMock">
              <small>/news/{slug || makeSlug(title) || 'bai-viet'}</small>
              <b>{seoTitle || (title ? `${title} | Kho Biển Số Đẹp` : 'Tiêu đề bài viết | Kho Biển Số Đẹp')}</b>
              <p>{metaDescription || excerpt || 'Mô tả tìm kiếm sẽ tự động trích từ mô tả ngắn hoặc nội dung bài viết.'}</p>
            </div>
          </div>

          <div className="bannerEditorPreviewPanel">
            <div className="shelfBannerConfigHead">
              <b>Xem trước bài viết trước khi lưu / xuất bản</b>
              <button
                type="button"
                className="admBtn"
                aria-expanded={previewOpen}
                onClick={() => {
                  setListPreviewPost(null);
                  setPreviewOpen((v) => !v);
                }}
              >
                <Eye size={14} aria-hidden="true" />
                <span>{previewOpen ? 'Thu gọn xem trước' : 'Mở xem trước'}</span>
              </button>
            </div>
            {previewOpen && (
              <div style={{ display: 'grid', gap: '10px' }}>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className={previewViewport === 'desktop' ? 'admBtn admBtnPrimary' : 'admBtn'}
                    onClick={() => setPreviewViewport('desktop')}
                  >
                    <Monitor size={14} aria-hidden="true" />
                    <span>Desktop</span>
                  </button>
                  <button
                    type="button"
                    className={previewViewport === 'mobile' ? 'admBtn admBtnPrimary' : 'admBtn'}
                    onClick={() => setPreviewViewport('mobile')}
                  >
                    <Smartphone size={14} aria-hidden="true" />
                    <span>Mobile (375px)</span>
                  </button>
                </div>
                <div className={previewViewport === 'mobile' ? 'bannerPreviewFrameMobile' : 'bannerPreviewFrameDesktop'}>
                  <article className="postPreviewArticle">
                    <div className="postPreviewMeta">
                      <span>{previewTarget.category?.name ?? 'Tin tức & Kiến thức'}</span>
                      <span>
                        <Calendar size={12} aria-hidden="true" />{' '}
                        {new Date(previewTarget.publishedAt ?? previewTarget.createdAt).toLocaleDateString('vi-VN')}
                      </span>
                      <span>
                        <User size={12} aria-hidden="true" /> {previewTarget.authorName || 'Ban Biên Tập'}
                      </span>
                    </div>
                    <h3>{previewTarget.title}</h3>
                    {previewTarget.thumbnailUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={resolveBannerImageSrc(previewTarget.thumbnailUrl)}
                        alt={previewTarget.title}
                        className="postPreviewCover"
                      />
                    )}
                    {previewTarget.excerpt && <p className="postPreviewLead">{previewTarget.excerpt}</p>}
                    <div
                      className="newsRichBody"
                      dangerouslySetInnerHTML={{ __html: previewTarget.content }}
                    />
                  </article>
                </div>
              </div>
            )}
          </div>

          {formError && (
            <p className="adminError" role="alert" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <AlertCircle size={16} aria-hidden="true" />
              <span>{formError}</span>
            </p>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="admBtn"
              disabled={saving || (!canCreate && !canUpdate)}
              onClick={(e) => void submitPost(e as unknown as FormEvent, 'DRAFT')}
            >
              Lưu bản nháp
            </button>
            <button type="submit" className="admBtn admBtnPrimary" disabled={saving || (!canCreate && !canUpdate)}>
              {saving ? 'Đang lưu…' : editingId ? 'Lưu cập nhật' : 'Lưu bài viết'}
            </button>
            {canPublish && status !== 'PUBLISHED' && (
              <button
                type="button"
                className="admBtn admBtnPrimary"
                disabled={saving}
                onClick={(e) => void submitPost(e as unknown as FormEvent, 'PUBLISHED')}
              >
                <Send size={14} aria-hidden="true" />
                <span>Xuất bản ngay</span>
              </button>
            )}
          </div>
        </form>
      </AdminFormDialog>

      <dialog ref={listPreviewDialogRef} className="adminPanel homeShelfDialog adminFormDialog" data-size="wide" aria-label="Xem trước bài viết">
        <div className="panelHeading">
          <h2>Xem trước hiển thị bài viết</h2>
          <button type="button" className="admBtn" onClick={() => listPreviewDialogRef.current?.close()}>
            Đóng
          </button>
        </div>
        {listPreviewPost && (
          <article className="postPreviewArticle">
            <div className="postPreviewMeta">
              <span>{listPreviewPost.category?.name ?? 'Tin tức & Kiến thức'}</span>
              <span>
                <Calendar size={12} aria-hidden="true" />{' '}
                {new Date(listPreviewPost.publishedAt ?? listPreviewPost.createdAt).toLocaleDateString('vi-VN')}
              </span>
              <span>
                <User size={12} aria-hidden="true" /> {listPreviewPost.authorName || 'Ban Biên Tập'}
              </span>
            </div>
            <h3>{listPreviewPost.title}</h3>
            {listPreviewPost.thumbnailUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={resolveBannerImageSrc(listPreviewPost.thumbnailUrl)}
                alt={listPreviewPost.title}
                className="postPreviewCover"
              />
            )}
            {listPreviewPost.excerpt && <p className="postPreviewLead">{listPreviewPost.excerpt}</p>}
            <div className="newsRichBody" dangerouslySetInnerHTML={{ __html: listPreviewPost.content }} />
          </article>
        )}
      </dialog>
    </div>
  );
}

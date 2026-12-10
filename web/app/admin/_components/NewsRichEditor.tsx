'use client';

import { ChangeEvent, useEffect, useRef, useState } from 'react';
import {
  Bold,
  Code2,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  RemoveFormatting,
  Table as TableIcon,
  Underline,
  Upload,
  Video,
} from 'lucide-react';
import { apiFetch } from '../../_lib/apiFetch';
import { resolveBannerImageSrc } from '../../_lib/bannerImage';

type InsertPanel = 'link' | 'image' | 'video' | 'table' | null;

function toEmbedVideoHtml(rawUrl: string): { ok: true; html: string } | { ok: false; error: string } {
  const url = rawUrl.trim();
  if (!url) return { ok: false, error: 'Vui lòng nhập đường dẫn video.' };

  const ytMatch = url.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/,
  );
  if (ytMatch) {
    const embedSrc = `https://www.youtube-nocookie.com/embed/${ytMatch[1]}`;
    return {
      ok: true,
      html: `<div class="postVideoEmbed"><iframe src="${embedSrc}" title="Video bài viết" allowfullscreen loading="lazy"></iframe></div><p><br></p>`,
    };
  }

  const vimeoMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vimeoMatch) {
    const embedSrc = `https://player.vimeo.com/video/${vimeoMatch[1]}`;
    return {
      ok: true,
      html: `<div class="postVideoEmbed"><iframe src="${embedSrc}" title="Video bài viết" allowfullscreen loading="lazy"></iframe></div><p><br></p>`,
    };
  }

  if (/^(\/|https:\/\/).+\.(mp4|webm|ogg)(\?.*)?$/i.test(url)) {
    return {
      ok: true,
      html: `<div class="postVideoEmbed"><video src="${url.replace(/"/g, '&quot;')}" controls playsinline></video></div><p><br></p>`,
    };
  }

  return {
    ok: false,
    error: 'Hỗ trợ liên kết YouTube, Vimeo hoặc tệp video MP4/WebM (https:// hoặc /).',
  };
}

export function NewsRichEditor({
  value,
  onChange,
  disabled = false,
  contentLabel = 'Nội dung bài viết',
  uploadEndpoint = '/admin/posts/upload',
}: {
  value: string;
  onChange: (nextHtml: string) => void;
  disabled?: boolean;
  contentLabel?: string;
  uploadEndpoint?: string;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const savedRangeRef = useRef<Range | null>(null);

  const [sourceMode, setSourceMode] = useState(false);
  const [activePanel, setActivePanel] = useState<InsertPanel>(null);
  const [panelError, setPanelError] = useState('');

  // Link fields
  const [linkUrl, setLinkUrl] = useState('/plates');
  const [linkText, setLinkText] = useState('');

  // Image fields
  const [imgUrl, setImgUrl] = useState('');
  const [imgAlt, setImgAlt] = useState('');
  const [uploadingImg, setUploadingImg] = useState(false);

  // Video fields
  const [videoUrl, setVideoUrl] = useState('');

  // Table fields
  const [tableRows, setTableRows] = useState('3');
  const [tableCols, setTableCols] = useState('3');

  useEffect(() => {
    const el = editorRef.current;
    if (!el || sourceMode) return;
    if (el.innerHTML !== value) {
      el.innerHTML = value || '';
    }
  }, [value, sourceMode]);

  function saveSelection() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (editorRef.current?.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }

  function restoreSelection() {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  }

  function emitEditorHtml() {
    if (editorRef.current) {
      onChange(editorRef.current.innerHTML);
    }
  }

  function execCmd(command: string, commandValue?: string) {
    if (disabled || sourceMode) return;
    restoreSelection();
    document.execCommand(command, false, commandValue);
    emitEditorHtml();
  }

  function insertHtmlAtCursor(html: string) {
    if (disabled) return;
    if (sourceMode) {
      onChange(`${value}${value ? '\n' : ''}${html}`);
      return;
    }
    restoreSelection();
    document.execCommand('insertHTML', false, html);
    emitEditorHtml();
  }

  function openPanel(panel: InsertPanel) {
    saveSelection();
    setPanelError('');
    setActivePanel((cur) => (cur === panel ? null : panel));
  }

  function handleInsertLink() {
    const url = linkUrl.trim();
    if (!/^(\/|https?:\/\/|#)/.test(url)) {
      setPanelError('Liên kết phải bắt đầu bằng /, http://, https:// hoặc #.');
      return;
    }
    const label = linkText.trim() || url;
    const safeHref = url.replace(/"/g, '&quot;');
    const safeLabel = label.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    insertHtmlAtCursor(`<a href="${safeHref}">${safeLabel}</a> `);
    setLinkText('');
    setActivePanel(null);
  }

  function handleInsertImage() {
    const url = imgUrl.trim();
    if (!/^(\/|https?:\/\/)/.test(url)) {
      setPanelError('Đường dẫn ảnh phải bắt đầu bằng / hoặc https://.');
      return;
    }
    const src = resolveBannerImageSrc(url).replace(/"/g, '&quot;');
    const storedSrc = url.replace(/"/g, '&quot;');
    const alt = imgAlt.trim().replace(/"/g, '&quot;') || 'Hình ảnh minh họa bài viết';
    const figCaption = imgAlt.trim() ? `<figcaption>${imgAlt.trim()}</figcaption>` : '';
    insertHtmlAtCursor(
      `<figure><img src="${storedSrc.startsWith('/api/') ? src : storedSrc}" alt="${alt}" />${figCaption}</figure><p><br></p>`,
    );
    setImgUrl('');
    setImgAlt('');
    setActivePanel(null);
  }

  async function handleInlineUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingImg(true);
    setPanelError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiFetch(uploadEndpoint, { method: 'POST', body: fd }, '/admin/login');
      const data = (await res.json()) as { url?: string; message?: string | string[] };
      if (!res.ok || !data.url) {
        throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message ?? 'Tải ảnh thất bại.');
      }
      setImgUrl(data.url);
    } catch (err) {
      setPanelError(err instanceof Error ? err.message : 'Lỗi tải ảnh vào nội dung.');
    } finally {
      setUploadingImg(false);
    }
  }

  function handleInsertVideo() {
    const parsed = toEmbedVideoHtml(videoUrl);
    if (!parsed.ok) {
      setPanelError(parsed.error);
      return;
    }
    insertHtmlAtCursor(parsed.html);
    setVideoUrl('');
    setActivePanel(null);
  }

  function handleInsertTable() {
    const rCount = Math.min(12, Math.max(2, Number.parseInt(tableRows, 10) || 3));
    const cCount = Math.min(8, Math.max(2, Number.parseInt(tableCols, 10) || 3));
    const headers = Array.from({ length: cCount }, (_, idx) => `<th>Cột ${idx + 1}</th>`).join('');
    const bodyRows = Array.from(
      { length: rCount - 1 },
      () => `<tr>${Array.from({ length: cCount }, () => '<td>Nội dung</td>').join('')}</tr>`,
    ).join('');
    insertHtmlAtCursor(
      `<div class="postTableWrap"><table><thead><tr>${headers}</tr></thead><tbody>${bodyRows}</tbody></table></div><p><br></p>`,
    );
    setActivePanel(null);
  }

  return (
    <div className="richEditorBox">
      <div className="richEditorToolbar" role="toolbar" aria-label={`Thanh công cụ soạn thảo ${contentLabel.toLocaleLowerCase('vi-VN')}`}>
        <button
          type="button"
          className="richToolBtn"
          disabled={disabled || sourceMode}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('formatBlock', 'h2')}
          title="Tiêu đề mục lớn (H2)"
          aria-label="Tiêu đề lớn H2"
        >
          <Heading2 size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="richToolBtn"
          disabled={disabled || sourceMode}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('formatBlock', 'h3')}
          title="Tiêu đề mục nhỏ (H3)"
          aria-label="Tiêu đề nhỏ H3"
        >
          <Heading3 size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="richToolBtn"
          disabled={disabled || sourceMode}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('formatBlock', 'p')}
          title="Đoạn văn thường"
          aria-label="Đoạn văn thường"
        >
          <Pilcrow size={16} aria-hidden="true" />
        </button>

        <span className="richToolSep" aria-hidden="true" />

        <button
          type="button"
          className="richToolBtn"
          disabled={disabled || sourceMode}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('bold')}
          title="In đậm"
          aria-label="In đậm"
        >
          <Bold size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="richToolBtn"
          disabled={disabled || sourceMode}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('italic')}
          title="In nghiêng"
          aria-label="In nghiêng"
        >
          <Italic size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="richToolBtn"
          disabled={disabled || sourceMode}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('underline')}
          title="Gạch chân"
          aria-label="Gạch chân"
        >
          <Underline size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="richToolBtn"
          disabled={disabled || sourceMode}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('formatBlock', 'blockquote')}
          title="Trích dẫn nổi bật"
          aria-label="Trích dẫn"
        >
          <Quote size={16} aria-hidden="true" />
        </button>

        <span className="richToolSep" aria-hidden="true" />

        <button
          type="button"
          className="richToolBtn"
          disabled={disabled || sourceMode}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('insertUnorderedList')}
          title="Danh sách gạch đầu dòng"
          aria-label="Danh sách gạch đầu dòng"
        >
          <List size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="richToolBtn"
          disabled={disabled || sourceMode}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('insertOrderedList')}
          title="Danh sách đánh số"
          aria-label="Danh sách đánh số"
        >
          <ListOrdered size={16} aria-hidden="true" />
        </button>

        <span className="richToolSep" aria-hidden="true" />

        <button
          type="button"
          className={activePanel === 'link' ? 'richToolBtn richToolActive' : 'richToolBtn'}
          disabled={disabled}
          aria-expanded={activePanel === 'link'}
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => openPanel('link')}
          title="Chèn liên kết"
          aria-label="Chèn liên kết"
        >
          <Link2 size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={activePanel === 'image' ? 'richToolBtn richToolActive' : 'richToolBtn'}
          disabled={disabled}
          aria-expanded={activePanel === 'image'}
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => openPanel('image')}
          title="Chèn hình ảnh"
          aria-label="Chèn hình ảnh"
        >
          <ImageIcon size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={activePanel === 'video' ? 'richToolBtn richToolActive' : 'richToolBtn'}
          disabled={disabled}
          aria-expanded={activePanel === 'video'}
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => openPanel('video')}
          title="Chèn video (YouTube / Vimeo / MP4)"
          aria-label="Chèn video"
        >
          <Video size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={activePanel === 'table' ? 'richToolBtn richToolActive' : 'richToolBtn'}
          disabled={disabled}
          aria-expanded={activePanel === 'table'}
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => openPanel('table')}
          title="Chèn bảng biểu"
          aria-label="Chèn bảng biểu"
        >
          <TableIcon size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="richToolBtn"
          disabled={disabled}
          onMouseDown={(e) => {
            e.preventDefault();
            saveSelection();
          }}
          onClick={() => insertHtmlAtCursor('<hr /><p><br></p>')}
          title="Chèn đường phân cách"
          aria-label="Chèn đường phân cách"
        >
          <Minus size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="richToolBtn"
          disabled={disabled || sourceMode}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCmd('removeFormat')}
          title="Xóa định dạng"
          aria-label="Xóa định dạng"
        >
          <RemoveFormatting size={16} aria-hidden="true" />
        </button>

        <button
          type="button"
          className={sourceMode ? 'richToolBtn richToolActive' : 'richToolBtn'}
          style={{ marginLeft: 'auto', width: 'auto', paddingInline: '10px', gap: '5px', fontSize: '12px' }}
          disabled={disabled}
          aria-pressed={sourceMode}
          onClick={() => setSourceMode((v) => !v)}
          title="Chuyển xem/sửa mã HTML"
        >
          <Code2 size={15} aria-hidden="true" />
          <span>{sourceMode ? 'Soạn trực quan' : 'Mã HTML'}</span>
        </button>
      </div>

      {activePanel && (
        <div className="richInsertDrawer" role="region" aria-label="Công cụ chèn nội dung">
          {activePanel === 'link' && (
            <div className="formPair">
              <label>
                Đường dẫn (/plates/... hoặc https://...)
                <input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="/plates/51k-88888" />
              </label>
              <label>
                Chữ hiển thị
                <input value={linkText} onChange={(e) => setLinkText(e.target.value)} placeholder="Xem biển 51K-888.88" />
              </label>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button type="button" className="admBtn admBtnPrimary" onClick={handleInsertLink}>Chèn liên kết</button>
                <button type="button" className="admBtn" onClick={() => setActivePanel(null)}>Đóng</button>
              </div>
            </div>
          )}

          {activePanel === 'image' && (
            <div style={{ display: 'grid', gap: '8px' }}>
              <div className="formPair">
                <label>
                  Đường dẫn ảnh
                  <input value={imgUrl} onChange={(e) => setImgUrl(e.target.value)} placeholder="/api/posts/media/..." />
                </label>
                <label>
                  Chú thích / Mô tả ảnh
                  <input value={imgAlt} onChange={(e) => setImgAlt(e.target.value)} placeholder="Hướng dẫn thủ tục định danh biển số" />
                </label>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                <input
                  ref={fileInputRef}
                  type="file"
                  className="srOnly"
                  tabIndex={-1}
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  onChange={(e) => void handleInlineUpload(e)}
                />
                <button type="button" className="admBtn" disabled={uploadingImg} onClick={() => fileInputRef.current?.click()}>
                  <Upload size={14} aria-hidden="true" />
                  <span>{uploadingImg ? 'Đang tải lên…' : 'Tải ảnh từ máy'}</span>
                </button>
                <button type="button" className="admBtn admBtnPrimary" onClick={handleInsertImage}>Chèn vào bài viết</button>
                <button type="button" className="admBtn" onClick={() => setActivePanel(null)}>Đóng</button>
              </div>
            </div>
          )}

          {activePanel === 'video' && (
            <div className="formPair">
              <label>
                Liên kết YouTube, Vimeo hoặc tệp MP4
                <input
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                />
              </label>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'end' }}>
                <button type="button" className="admBtn admBtnPrimary" onClick={handleInsertVideo}>Chèn Video</button>
                <button type="button" className="admBtn" onClick={() => setActivePanel(null)}>Đóng</button>
              </div>
            </div>
          )}

          {activePanel === 'table' && (
            <div className="formPair">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <label>
                  Số dòng (2–12)
                  <input type="number" min={2} max={12} value={tableRows} onChange={(e) => setTableRows(e.target.value)} />
                </label>
                <label>
                  Số cột (2–8)
                  <input type="number" min={2} max={8} value={tableCols} onChange={(e) => setTableCols(e.target.value)} />
                </label>
              </div>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'end' }}>
                <button type="button" className="admBtn admBtnPrimary" onClick={handleInsertTable}>Tạo bảng biểu</button>
                <button type="button" className="admBtn" onClick={() => setActivePanel(null)}>Đóng</button>
              </div>
            </div>
          )}

          {panelError && <small className="bannerWarnText">{panelError}</small>}
        </div>
      )}

      {sourceMode ? (
        <textarea
          className="richEditorSource"
          rows={12}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`Mã HTML · ${contentLabel}`}
          placeholder="<h2>Tiêu đề mục</h2><p>Nội dung...</p>"
        />
      ) : (
        <div
          ref={editorRef}
          className="richEditorCanvas"
          contentEditable={!disabled}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label={contentLabel}
          data-placeholder="Nhập nội dung, dùng thanh công cụ phía trên để định dạng chữ, chèn ảnh, video hoặc bảng biểu…"
          onInput={emitEditorHtml}
          onBlur={() => {
            saveSelection();
            emitEditorHtml();
          }}
        />
      )}
    </div>
  );
}

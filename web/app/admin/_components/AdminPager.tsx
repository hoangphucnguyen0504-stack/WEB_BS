export function AdminPager({ page, pages, onPage, label, busy = false }: {
  page: number;
  pages: number;
  onPage: (page: number) => void;
  label: string;
  busy?: boolean;
}) {
  if (pages <= 1) return null;

  return (
    <nav className="adminPager" aria-label={label}>
      <button type="button" className="admBtn" disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>Trước</button>
      <span aria-live="polite">Trang {page} / {pages}</span>
      <button type="button" className="admBtn" disabled={busy || page >= pages} onClick={() => onPage(page + 1)}>Sau</button>
    </nav>
  );
}

'use client';

import { useId, useRef, useState, type ReactNode } from 'react';

export function openAdminForm(id: string) {
  const dialog = document.getElementById(id);
  if (dialog instanceof HTMLDialogElement && !dialog.open) dialog.showModal();
}

export function AdminFormDialog({ id, title, triggerLabel, trigger, onOpen, onClose, error, pending = false, size = 'form', children }: {
  id?: string;
  title: string;
  triggerLabel?: string;
  trigger?: boolean;
  onOpen?: () => void;
  onClose?: () => void;
  error?: string;
  pending?: boolean;
  size?: 'compact' | 'form' | 'wide';
  children: ReactNode;
}) {
  const headingId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const initial = useRef<{ form: HTMLFormElement; value: string } | null>(null);
  const changed = useRef(false);
  const [discard, setDiscard] = useState(false);

  function snapshot(form: HTMLFormElement) {
    return JSON.stringify([
      [...new FormData(form)].map(([name, value]) => [name, typeof value === 'string' ? value : value.name]),
      [...form.querySelectorAll('[contenteditable="true"]')].map(item => item.innerHTML),
    ]);
  }

  function requestClose() {
    if (pending) return;
    if (discard) {
      setDiscard(false);
      return;
    }
    const baseline = initial.current;
    const dirty = changed.current && (!baseline?.form.isConnected || baseline.value !== snapshot(baseline.form));
    if (dirty) setDiscard(true);
    else dialog.current?.close();
  }

  return (
    <>
      {trigger !== false && (
        <button
          type="button"
          className="admBtn admBtnPrimary"
          onClick={() => { onOpen?.(); dialog.current?.showModal(); }}
        >
          {triggerLabel ?? title}
        </button>
      )}
      <dialog ref={dialog} id={id} data-size={size} aria-busy={pending}
        onCancel={event => { event.preventDefault(); requestClose(); }}
        onClose={() => { initial.current = null; changed.current = false; setDiscard(false); onClose?.(); }}
        className="adminPanel homeShelfDialog adminFormDialog" aria-labelledby={headingId}>
        <div className="panelHeading adminDialogHeading">
          <h2 id={headingId}>{title}</h2>
          <button className="admBtn" type="button" disabled={pending} onClick={requestClose}>Đóng</button>
        </div>
        {error && <p className="adminError" role="alert">{error}</p>}
        {discard && (
          <div className="adminDiscard">
            <p role="status">Bỏ dữ liệu chưa lưu và đóng hộp thoại?</p>
            <div className="adminDialogActions">
              <button type="button" className="admBtn" onClick={() => setDiscard(false)}>Tiếp tục chỉnh sửa</button>
              <button type="button" className="admBtn admBtnDanger" onClick={() => dialog.current?.close()}>Đóng hộp thoại</button>
            </div>
          </div>
        )}
        <div className="adminDialogContent" inert={discard || pending}
          onFocusCapture={event => {
            const form = (event.target as HTMLElement).closest('form');
            if (form && form !== initial.current?.form) initial.current = { form, value: snapshot(form) };
          }}
          onInputCapture={() => { changed.current = true; }}
          onChangeCapture={() => { changed.current = true; }}>
          {children}
        </div>
      </dialog>
    </>
  );
}

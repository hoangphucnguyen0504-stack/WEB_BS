'use client';

import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

type Field = {
  name: string;
  label: string;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  numeric?: boolean;
  inputMode?: 'decimal';
  multiline?: boolean;
};
type Action = {
  title: string;
  description?: string;
  summary?: { label: string; value: string; emphasized?: boolean }[];
  label: string;
  danger?: boolean;
  closeLabel?: string;
  fields?: Field[];
  submit?: (values: Record<string, string>) => void | Promise<void>;
};

const ActionContext = createContext<(action: Action) => void>(() => {
  throw new Error('Thiếu AdminActionProvider');
});

export const useAdminAction = () => useContext(ActionContext);

export function AdminActionProvider({ children }: { children: ReactNode }) {
  const [action, setAction] = useState<Action>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [discard, setDiscard] = useState(false);
  const [theme, setTheme] = useState<string>();
  const lock = useRef(false);
  const active = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useLayoutEffect(() => {
    if (action && !dialog.current?.open) dialog.current?.showModal();
  }, [action]);

  function open(next: Action) {
    if (active.current) return;
    active.current = true;
    setTheme(document.querySelector<HTMLElement>('.adminApp')?.dataset.theme);
    setError('');
    setDiscard(false);
    setAction(next);
  }

  function requestClose() {
    if (lock.current) return;
    if (discard) {
      setDiscard(false);
      return;
    }
    if (form.current && [...new FormData(form.current).values()].some(value => String(value).length > 0)) {
      setDiscard(true);
      return;
    }
    dialog.current?.close();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action?.submit || lock.current || discard) return;
    const values: Record<string, string> = {};
    const data = new FormData(event.currentTarget);
    for (const field of action.fields ?? []) {
      const value = String(data.get(field.name) ?? '').trim();
      if (value.length < (field.minLength ?? 1) || (field.maxLength !== undefined && value.length > field.maxLength) || (field.pattern && !new RegExp(`^(?:${field.pattern})$`).test(value))) {
        setError(`${field.label} không hợp lệ. Vui lòng kiểm tra định dạng và độ dài.`);
        return;
      }
      values[field.name] = value;
    }
    lock.current = true;
    setPending(true);
    setError('');
    try {
      await action.submit(values);
      dialog.current?.close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Không thực hiện được thao tác. Vui lòng thử lại.');
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return (
    <ActionContext.Provider value={open}>
      {children}
      <dialog ref={dialog} className="adminPanel adminActionDialog" aria-labelledby={titleId}
        data-theme={theme} aria-busy={pending}
        aria-describedby={action?.description ? descriptionId : undefined}
        data-size={action?.fields?.length ? 'form' : 'confirm'}
        onCancel={event => { event.preventDefault(); requestClose(); }}
        onClose={() => { active.current = false; setAction(undefined); }}>
        {action && (
          <form ref={form} onSubmit={submit} className="plateForm">
            <h2 id={titleId}>{action.title}</h2>
            {action.description && <p id={descriptionId}>{action.description}</p>}
            {action.summary?.length ? (
              <dl className="adminDialogSummary">
                {action.summary.map(({ label, value, emphasized }) => (
                  <div key={label} data-emphasized={emphasized}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            <fieldset disabled={pending || discard}>
              {action.fields?.map(field => (
                <label key={field.name}>
                  {field.label}
                  {field.multiline ? <textarea name={field.name} rows={3} required minLength={field.minLength} maxLength={field.maxLength} />
                    : <input name={field.name} required minLength={field.minLength} maxLength={field.maxLength}
                       pattern={field.pattern} inputMode={field.inputMode ?? (field.numeric ? 'numeric' : undefined)} />}
                </label>
              ))}
            </fieldset>
            {error && <p role="alert" className="adminError">{error}</p>}
            {!action.submit ? (
              <div className="adminDialogActions">
                <button type="button" className="admBtn admBtnPrimary" onClick={requestClose}>{action.label}</button>
              </div>
            ) : discard ? (
              <>
                <p role="status">Bỏ dữ liệu chưa lưu và đóng hộp thoại?</p>
                <div className="adminDialogActions">
                  <button type="button" className="admBtn" onClick={() => setDiscard(false)}>Tiếp tục nhập</button>
                  <button type="button" className="admBtn admBtnDanger" onClick={() => dialog.current?.close()}>Bỏ thay đổi</button>
                </div>
              </>
            ) : (
              <div className="adminDialogActions">
                <button type="button" className="admBtn" disabled={pending} onClick={requestClose}>{action.closeLabel ?? 'Hủy'}</button>
                <button type="submit" className={`admBtn ${action.danger ? 'admBtnDanger' : 'admBtnPrimary'}`} disabled={pending}>
                  {pending ? 'Đang xử lý…' : action.label}
                </button>
              </div>
            )}
          </form>
        )}
      </dialog>
    </ActionContext.Provider>
  );
}

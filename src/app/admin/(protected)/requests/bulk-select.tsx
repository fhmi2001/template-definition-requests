"use client";

import { createContext, useActionState, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { bulkChangeStatusAction, deleteRequestsAction } from "@/actions/request-review";
import { bulkEditRequestsAction } from "@/actions/request-edit";
import { MAX_VARIABLE_LENGTH, RETYPE_MAX_NUMBER, VARIABLE_TYPES, tokenText } from "@/lib/template-rules";
import { TEMPLATE_DESCRIPTION_MAX, TEMPLATE_NAME_MAX } from "@/lib/validation";
import { initialState } from "@/lib/action-state";
import { REJECTION_REASON_MAX, REVIEW_STATUSES, isReviewStatus, needsAuthorityRef } from "@/lib/review-status";
import { Alert, ConfirmButton, inputClass } from "@/components/ui";
import { buttonClass } from "@/components/button-styles";
import { useT } from "@/i18n/client";

/** أقصى عدد إشعارات في عملية واحدة (يطابق الخادم). */
const NOTIFY_MAX = 25;
/** أقصى عدد طلبات في عملية واحدة (يطابق الخادم). */
const BULK_MAX = 100;
/** أقصى عدد طلبات في تعديل البيانات بالجملة (يطابق الخادم): بلا بريد، فالحد أعلى. */
const EDIT_MAX = 500;

type Ctx = {
  selected: Set<string>;
  allResults: boolean;
  pageIds: string[];
  total: number;
  filters: string;
  toggle: (id: string) => void;
  togglePage: () => void;
  selectAllResults: () => void;
  clear: () => void;
};
const SelectionContext = createContext<Ctx | null>(null);
const useSelection = () => {
  const c = useContext(SelectionContext);
  if (!c) throw new Error("BulkProvider missing");
  return c;
};

/** حالة الاختيار المشتركة بين مربعات الصفوف وشريط التغيير الجماعي. تُصفَّر عند تغيير الصفحة أو الفلاتر. */
export function BulkProvider({ pageIds, total, filters, children }: { pageIds: string[]; total: number; filters: string; children: ReactNode }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [allResults, setAllResults] = useState(false);

  const value = useMemo<Ctx>(
    () => ({
      selected,
      allResults,
      pageIds,
      total,
      filters,
      toggle: (id) => {
        setAllResults(false);
        setSelected((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
      },
      togglePage: () => {
        setAllResults(false);
        setSelected((prev) => (pageIds.every((id) => prev.has(id)) ? new Set() : new Set(pageIds)));
      },
      selectAllResults: () => {
        setSelected(new Set(pageIds));
        setAllResults(true);
      },
      clear: () => {
        setSelected(new Set());
        setAllResults(false);
      },
    }),
    [selected, allResults, pageIds, total, filters],
  );
  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

const box = "size-4 cursor-pointer accent-brand-600";

export function RowCheck({ id, refText }: { id: string; refText: string }) {
  const { selected, toggle } = useSelection();
  const t = useT();
  return (
    <label className="-m-3 flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
      <input type="checkbox" checked={selected.has(id)} onChange={() => toggle(id)} className={box} aria-label={t("rq.bulk.select", { ref: refText })} />
    </label>
  );
}

export function HeadCheck() {
  const { selected, pageIds, togglePage } = useSelection();
  const t = useT();
  const ref = useRef<HTMLInputElement>(null);
  const count = pageIds.filter((id) => selected.has(id)).length;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = count > 0 && count < pageIds.length;
  }, [count, pageIds.length]);
  return (
    <label className="-m-3 flex min-h-11 min-w-11 cursor-pointer items-center justify-center">
      <input ref={ref} type="checkbox" checked={count === pageIds.length && count > 0} onChange={togglePage} className={box} aria-label={t("rq.bulk.selectPage")} />
    </label>
  );
}

/**
 * شريط التغيير الجماعي: عند وجود اختيار يظهر شريط صغير أسفل الشاشة، فيبقى الجدول ظاهراً لإكمال الاختيار.
 * شاشة التعديل لا تُفتح إلا بزر «تعديل المحدد»، وما كُتب فيها يبقى عند العودة للاختيار.
 */
export function BulkBar({ customerTypes }: { customerTypes: { value: string; label: string }[] }) {
  const { selected, allResults, pageIds, total, filters, selectAllResults, clear } = useSelection();
  const t = useT();
  const [state, action] = useActionState(bulkChangeStatusAction, initialState);
  const [delState, delAction] = useActionState(deleteRequestsAction, initialState);
  const [editState, editAction] = useActionState(bulkEditRequestsAction, initialState);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const [silent, setSilent] = useState(false);
  const [reasonLength, setReasonLength] = useState(0);

  useEffect(() => {
    if (state.ok) {
      clear();
      setStatus("");
      setSilent(false);
      setReasonLength(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  useEffect(() => {
    if (editState.ok) clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editState]);

  useEffect(() => {
    if (delState.ok) clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delState]);

  const count = allResults ? total : selected.size;
  // A new selection always starts with the small bar
  useEffect(() => {
    if (count === 0) setOpen(false);
  }, [count]);

  const rejecting = status === "REJECTED";
  const canOfferAll = !allResults && total > pageIds.length && selected.size === pageIds.length;
  const tooMany = count > BULK_MAX;
  const tooManyToEdit = count > EDIT_MAX;
  const tooManyToNotify = !tooMany && !silent && count > NOTIFY_MAX;

  // الرسالة بعد النجاح تبقى ظاهرة حتى بعد تصفير الاختيار
  if (count === 0) {
    const done =
      delState.ok && delState.message ? delState.message : editState.ok && editState.message ? editState.message : state.ok && state.message ? state.message : null;
    return done ? (
      <div role="status" className="sticky bottom-4 z-10">
        <Alert tone="success">
          <span className="whitespace-pre-line">{done}</span>
        </Alert>
      </div>
    ) : null;
  }

  return (
    <div className="sticky bottom-4 z-10 flex max-h-[calc(100dvh-2rem)] flex-col rounded-2xl border border-line bg-surface shadow-[0_16px_40px_-20px_rgb(0_0_0/0.45)]">
      <div className="flex flex-none flex-wrap items-center justify-between gap-3 px-5 py-3">
        <p className="text-sm font-semibold" role="status">
          {allResults ? t("rq.bulk.allSelected", { n: total }) : t("rq.bulk.selected", { n: selected.size })}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {canOfferAll ? (
            <button type="button" onClick={selectAllResults} className={buttonClass("secondary", "sm")}>
              {t("rq.bulk.selectAllResults", { n: total })}
            </button>
          ) : null}
          <button type="button" onClick={clear} className={buttonClass("ghost", "sm")}>
            {t("rq.bulk.clear")}
          </button>
          {/* One button for both directions, so keyboard focus stays on it */}
          <button type="button" aria-expanded={open} aria-controls="bulk-panel" onClick={() => setOpen((v) => !v)} className={buttonClass(open ? "secondary" : "primary", "sm")}>
            {open ? t("rq.bulk.back") : t("rq.bulk.open", { n: count })}
          </button>
        </div>
      </div>
    <div id="bulk-panel" className={open ? "flex min-h-0 flex-col gap-4 overflow-y-auto border-t border-hair p-5" : "hidden"}>
    <form action={action} noValidate aria-label={t("rq.bulk.title")} className="flex flex-col gap-4">
      <input type="hidden" name="scope" value={allResults ? "all" : "ids"} />
      {allResults ? <input type="hidden" name="filters" value={filters} /> : [...selected].map((id) => <input key={id} type="hidden" name="ids" value={id} />)}

      {state.error ? <Alert tone={state.tone ?? "error"}>{state.error}</Alert> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,260px)_1fr]">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="bulk-status" className="text-meta font-semibold text-ink-2">
            {t("rq.d.newStatus")}
          </label>
          <select
            id="bulk-status"
            name="status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-invalid={!!state.fields?.status}
            className={inputClass(!!state.fields?.status)}
          >
            <option value="">{t("rq.bulk.chooseStatus")}</option>
            {REVIEW_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`rv.${s}`)}
              </option>
            ))}
          </select>
          {state.fields?.status ? (
            <p role="alert" className="text-meta text-danger-600">
              {state.fields.status}
            </p>
          ) : null}
        </div>

        {rejecting ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="bulk-reason" className="text-meta font-semibold text-ink-2">
              {t("rq.d.reason")} <span className="text-danger-600">*</span>
            </label>
            <textarea
              id="bulk-reason"
              name="reason"
              rows={3}
              maxLength={REJECTION_REASON_MAX}
              dir="auto"
              defaultValue={state.values?.reason ?? ""}
              onChange={(e) => setReasonLength(Array.from(e.target.value).length)}
              aria-invalid={!!state.fields?.reason}
              className={`w-full rounded-xl border bg-surface px-3.5 py-2.5 text-[15px] leading-7 ${state.fields?.reason ? "border-danger-600" : "border-field"}`}
            />
            {state.fields?.reason ? (
              <p role="alert" className="text-meta text-danger-600">
                {state.fields.reason}
              </p>
            ) : null}
            <div className="flex items-start justify-between gap-3 text-meta text-muted">
              <span>{t("rq.bulk.reasonHint")}</span>
              <span dir="ltr" className="flex-none font-mono">
                {reasonLength} / {REJECTION_REASON_MAX}
              </span>
            </div>
          </div>
        ) : null}
      </div>

      {needsAuthorityRef(status) ? <p className="text-meta leading-6 text-muted">{t("rq.bulk.refNote")}</p> : null}

      <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-ink-2">
        <input type="checkbox" name="silent" checked={silent} onChange={(e) => setSilent(e.target.checked)} className="size-4 accent-brand-600" />
        {t("rq.silent.label")}
      </label>
      {tooMany ? <Alert tone="warning">{t("rq.bulk.err.tooMany", { max: BULK_MAX })}</Alert> : null}
      {tooManyToNotify ? <Alert tone="warning">{t("rq.bulk.err.notifyCap", { max: NOTIFY_MAX, count })}</Alert> : null}

      <div>
        <ConfirmButton
          variant={rejecting ? "danger" : "primary"}
          pendingText={t("rq.d.saving")}
          disabled={!status || tooMany || tooManyToNotify}
          message={isReviewStatus(status) ? t(silent ? "rq.bulk.confirmSilent" : "rq.bulk.confirm", { n: count, status: t(`rv.${status}`) }) : ""}
        >
          {t("rq.bulk.apply", { n: count })}
        </ConfirmButton>
      </div>
    </form>

    <form action={editAction} noValidate aria-label={t("rq.edit.bulk.title")} className="flex flex-col gap-3 border-t border-hair pt-4">
      <input type="hidden" name="scope" value={allResults ? "all" : "ids"} />
      {allResults ? <input type="hidden" name="filters" value={filters} /> : [...selected].map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-semibold">{t("rq.edit.bulk.title")}</h2>
        <p className="text-meta leading-5 text-muted">{t("rq.edit.bulk.hint")}</p>
      </div>
      {editState.error ? (
        <Alert tone={editState.tone ?? "error"}>
          <span className="whitespace-pre-line">{editState.error}</span>
        </Alert>
      ) : null}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {(
          [
            ["namePrefix", "rq.edit.bulk.prefix", TEMPLATE_NAME_MAX, "ltr"],
            ["nameSuffix", "rq.edit.bulk.suffix", TEMPLATE_NAME_MAX, "ltr"],
            ["templateDescription", "rq.edit.bulk.description", TEMPLATE_DESCRIPTION_MAX, "auto"],
            ["senderName", "rq.edit.bulk.sender", 11, "ltr"],
          ] as const
        ).map(([name, label, max, dir]) => (
          <div key={name} className="flex min-w-0 flex-col gap-1.5">
            <label htmlFor={`bulk-edit-${name}`} className="text-meta font-semibold text-ink-2">
              {t(label)}
            </label>
            <input
              id={`bulk-edit-${name}`}
              name={name}
              type="text"
              maxLength={max}
              dir={dir}
              autoComplete="off"
              defaultValue={editState.values?.[name] ?? ""}
              className={inputClass(false)}
            />
            {name === "senderName" ? <p className="text-meta text-muted">{t("rq.edit.bulk.senderHint")}</p> : null}
          </div>
        ))}
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor="bulk-edit-customerType" className="text-meta font-semibold text-ink-2">
            {t("rq.edit.bulk.customerType")}
          </label>
          {/* The key remounts the list so a failed save keeps the chosen type */}
          <select
            key={editState.values?.customerType ?? ""}
            id="bulk-edit-customerType"
            name="customerType"
            defaultValue={editState.values?.customerType ?? ""}
            className={inputClass(false)}
          >
            <option value="">{t("rq.edit.bulk.keep")}</option>
            {customerTypes.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <p className="text-meta text-muted">{t("rq.edit.bulk.customerTypeHint")}</p>
        </div>
        {/* These go together: which variables, then their new type, their new length, or both */}
        <div className="flex min-w-0 flex-col gap-1.5 lg:col-start-1">
          <label htmlFor="bulk-edit-varTarget" className="text-meta font-semibold text-ink-2">
            {t("rq.edit.bulk.varTarget")}
          </label>
          <select
            key={editState.values?.varTarget ?? ""}
            id="bulk-edit-varTarget"
            name="varTarget"
            defaultValue={editState.values?.varTarget ?? ""}
            className={inputClass(false)}
          >
            <option value="">{t("rq.edit.bulk.keep")}</option>
            <option value="all">{t("rq.edit.bulk.varAll")}</option>
            <optgroup label={t("rq.edit.bulk.varByType")}>
              {VARIABLE_TYPES.map((x) => (
                <option key={x.value} value={`type:${x.value}`}>
                  {t("rq.edit.bulk.varOfType", { type: t(x.key) })}
                </option>
              ))}
            </optgroup>
            <optgroup label={t("rq.edit.bulk.varByNumber")}>
              {Array.from({ length: RETYPE_MAX_NUMBER }, (_, i) => (
                <option key={i} value={`n:${i + 1}`}>
                  {tokenText(i + 1)}
                </option>
              ))}
            </optgroup>
          </select>
          <p className="text-meta text-muted">{t("rq.edit.bulk.varHint")}</p>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor="bulk-edit-varType" className="text-meta font-semibold text-ink-2">
            {t("rq.edit.bulk.varType")}
          </label>
          <select
            key={editState.values?.varType ?? ""}
            id="bulk-edit-varType"
            name="varType"
            defaultValue={editState.values?.varType ?? ""}
            className={inputClass(false)}
          >
            <option value="">{t("rq.edit.bulk.keep")}</option>
            {VARIABLE_TYPES.map((x) => (
              <option key={x.value} value={x.value}>
                {t(x.key)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor="bulk-edit-varLength" className="text-meta font-semibold text-ink-2">
            {t("rq.edit.bulk.varLength")}
          </label>
          <input
            id="bulk-edit-varLength"
            name="varLength"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_VARIABLE_LENGTH}
            step={1}
            autoComplete="off"
            defaultValue={editState.values?.varLength ?? ""}
            className={inputClass(false)}
          />
          <p className="text-meta text-muted">{t("rq.edit.bulk.varLengthHint", { max: MAX_VARIABLE_LENGTH })}</p>
        </div>
      </div>
      <div>
        {tooManyToEdit ? <Alert tone="warning">{t("rq.bulk.err.tooMany", { max: EDIT_MAX })}</Alert> : null}
        <ConfirmButton pendingText={t("rq.edit.saving")} disabled={tooManyToEdit} message={t("rq.edit.bulk.confirm", { n: count })}>
          {t("rq.edit.bulk.apply", { n: count })}
        </ConfirmButton>
      </div>
    </form>

    <form action={delAction} noValidate aria-label={t("rq.del.title")} className="flex flex-col gap-2 border-t border-hair pt-4">
      <input type="hidden" name="scope" value={allResults ? "all" : "ids"} />
      {allResults ? <input type="hidden" name="filters" value={filters} /> : [...selected].map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
      {delState.error ? <Alert tone={delState.tone ?? "error"}>{delState.error}</Alert> : null}
      <div>
        <ConfirmButton variant="danger" pendingText={t("rq.del.working")} disabled={tooMany} message={t("rq.del.confirm", { n: count })}>
          {t("rq.del.apply", { n: count })}
        </ConfirmButton>
      </div>
    </form>
    </div>
    </div>
  );
}

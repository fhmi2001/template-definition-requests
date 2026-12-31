"use client";

import { useActionState, useMemo, useState } from "react";
import { editRequestAction } from "@/actions/request-edit";
import { initialState } from "@/lib/action-state";
import { Alert, ConfirmButton, Field, inputClass } from "@/components/ui";
import { useT } from "@/i18n/client";
import { AWARENESS, allowedSenderTypes } from "@/lib/sender-types";
import { VARIABLE_TYPES, type VariableSpec } from "@/lib/template-rules";
import { TEMPLATE_DESCRIPTION_MAX, TEMPLATE_NAME_MAX } from "@/lib/validation";

type Sender = { id: string; name: string; customerType: string | null };

/** Variables in the text, in order: #Var1#, #Var2#... */
const tokenCount = (text: string) => (text.match(/#Var\d+#/gi) ?? []).length;

/**
 * Edit every field of one Received request. The server runs the platform's full rules (and the AI check
 * when the text changes) before saving; nothing is emailed to the client.
 */
export function EditRequestForm({
  requestId,
  senders,
  customerTypes,
  initial,
}: {
  requestId: string;
  senders: Sender[];
  customerTypes: { value: string; label: string }[];
  initial: {
    senderId: string;
    senderType: string;
    customerType: string;
    awarenessClientName: string;
    templateName: string;
    templateDescription: string;
    content: string;
    variables: VariableSpec[];
  };
}) {
  const t = useT();
  const [state, action] = useActionState(editRequestAction.bind(null, requestId), initialState);
  const [senderId, setSenderId] = useState(initial.senderId);
  const [senderType, setSenderType] = useState(initial.senderType);
  const [customerType, setCustomerType] = useState(initial.customerType);
  const [content, setContent] = useState(initial.content);
  const [vars, setVars] = useState<VariableSpec[]>(initial.variables);

  const senderName = senders.find((s) => s.id === senderId)?.name ?? "";
  const types = useMemo(() => allowedSenderTypes(senderName), [senderName]);
  // Another sender brings its own Customer Type; going back to the request's sender brings back the request's
  const chooseSender = (id: string) => {
    setSenderId(id);
    setCustomerType(id === initial.senderId ? initial.customerType : (senders.find((s) => s.id === id)?.customerType ?? ""));
  };
  // One row per variable written in the text; rows keep their values when the text changes
  const count = tokenCount(content);
  const rows = Array.from({ length: count }, (_, i) => vars[i] ?? { type: null, length: null });
  const setVar = (i: number, patch: Partial<VariableSpec>) =>
    setVars(() => {
      const next = [...rows];
      next[i] = { ...next[i], ...patch };
      return next;
    });

  return (
    <form action={action} noValidate className="flex flex-col gap-4">
      {state.error ? <Alert>{state.error}</Alert> : null}
      {state.ok && state.message ? <Alert tone="success">{state.message}</Alert> : null}

      <Field id="edit-sender" label={t("rq.edit.sender")}>
        <select id="edit-sender" name="senderId" value={senderId} onChange={(e) => chooseSender(e.target.value)} className={inputClass(false)}>
          {senders.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>

      <Field id="edit-type" label={t("rq.edit.senderType")}>
        <select id="edit-type" name="senderType" value={senderType} onChange={(e) => setSenderType(e.target.value)} className={inputClass(false)}>
          {!types.includes(senderType) ? <option value={senderType}>{senderType}</option> : null}
          {types.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      </Field>

      <Field id="edit-customer-type" label={t("rq.f.customerType")} hint={t("rq.edit.customerTypeHint")}>
        <select
          id="edit-customer-type"
          name="customerType"
          value={customerType}
          onChange={(e) => setCustomerType(e.target.value)}
          className={inputClass(false)}
        >
          {customerTypes.some((c) => c.value === customerType) ? null : <option value={customerType}>{customerType || "—"}</option>}
          {customerTypes.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </Field>

      {/* Awareness: the Company Name (STC's own box under the message) */}
      {senderType === AWARENESS ? (
        <Field id="edit-awareness" label={t("rq.edit.awareness")}>
          <input id="edit-awareness" name="awarenessClientName" type="text" dir="auto" maxLength={255} defaultValue={initial.awarenessClientName} className={inputClass(false)} />
        </Field>
      ) : null}

      <Field id="edit-name" label={t("rq.edit.name")}>
        <input id="edit-name" name="templateName" type="text" dir="auto" maxLength={TEMPLATE_NAME_MAX} defaultValue={initial.templateName} className={inputClass(false)} />
      </Field>

      <Field id="edit-description" label={t("rq.edit.description")}>
        <input
          id="edit-description"
          name="templateDescription"
          type="text"
          dir="auto"
          maxLength={TEMPLATE_DESCRIPTION_MAX}
          defaultValue={initial.templateDescription}
          className={inputClass(false)}
        />
      </Field>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="edit-content" className="text-meta font-semibold text-ink-2">
          {t("rq.edit.content")}
        </label>
        <textarea
          id="edit-content"
          name="content"
          rows={6}
          dir="auto"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          className="w-full rounded-xl border border-field bg-surface px-3.5 py-2.5 text-[15px] leading-7"
        />
        <p className="text-meta text-muted">{t("rq.edit.contentHint")}</p>
      </div>

      {rows.length ? (
        <div className="flex flex-col gap-2">
          {rows.map((v, i) => (
            <div key={i} className="grid grid-cols-[auto_minmax(0,1fr)_5.5rem] items-end gap-2">
              <span dir="ltr" className="pb-3 font-mono text-meta text-ink-2">
                {t("rq.edit.var", { n: i + 1 })}
              </span>
              <label className="flex min-w-0 flex-col gap-1 text-meta text-ink-2">
                {t("rq.edit.varType")}
                <select value={v.type ?? ""} onChange={(e) => setVar(i, { type: (e.target.value || null) as VariableSpec["type"] })} className={inputClass(false)}>
                  <option value="">—</option>
                  {VARIABLE_TYPES.map((x) => (
                    <option key={x.value} value={x.value}>
                      {t(x.key)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-meta text-ink-2">
                {t("rq.edit.varLength")}
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={v.length ?? ""}
                  onChange={(e) => setVar(i, { length: e.target.value ? Number(e.target.value) : null })}
                  className={inputClass(false)}
                />
              </label>
            </div>
          ))}
        </div>
      ) : null}
      <input type="hidden" name="variables" value={JSON.stringify(rows)} />

      <div>
        <ConfirmButton pendingText={t("rq.edit.saving")} message={t("rq.edit.note")}>
          {t("rq.edit.save")}
        </ConfirmButton>
      </div>
    </form>
  );
}

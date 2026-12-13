"use client";

import { useActionState } from "react";
import { deleteSubmittedRequestAction } from "@/actions/requests";
import { initialState } from "@/lib/action-state";
import { Alert, ConfirmButton } from "@/components/ui";
import { useT } from "@/i18n/client";

/** حذف طلب مقدَّم من «طلباتي»: يظهر للطلبات المستلمة فقط، وبعد تأكيد في نافذة. والخادم يعيد التحقق من الحالة. */
export function DeleteRequestButton({ requestId, refText }: { requestId: string; refText: string }) {
  const [state, action] = useActionState(deleteSubmittedRequestAction.bind(null, requestId), initialState);
  const t = useT();
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      {state.error ? <Alert tone={state.tone ?? "error"}>{state.error}</Alert> : null}
      <ConfirmButton variant="danger" pendingText={t("my.del.working")} message={t("my.del.confirm", { ref: refText })}>
        <span aria-hidden="true">{t("my.del.button")}</span>
        <span className="sr-only">{t("my.del.label", { ref: refText })}</span>
      </ConfirmButton>
    </form>
  );
}

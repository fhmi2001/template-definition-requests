"use client";

import { useRef, useTransition } from "react";
import { cancelRequestAction } from "@/actions/requests";
import { useT } from "@/i18n/client";
import { buttonClass } from "./button-styles";

/** «إعادة تعيين»: يلغي الطلب الحالي (المسودة) ويبدأ العميل من جديد، بعد تأكيد في نافذة. */
export function ResetRequestButton({ draftId }: { draftId: string }) {
  const t = useT();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [pending, start] = useTransition();

  return (
    <>
      <button
        type="button"
        data-no-guard
        disabled={pending}
        aria-haspopup="dialog"
        onClick={() => dialogRef.current?.showModal()}
        className={buttonClass("secondary")}
      >
        {pending ? t("common.working") : t("reset.button")}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={`reset-${draftId}`}
        className="m-auto w-[min(92vw,440px)] rounded-2xl border border-line bg-surface p-6 text-ink shadow-[0_24px_48px_-24px_rgb(0_0_0/0.5)] backdrop:bg-night/50"
      >
        <p id={`reset-${draftId}`} className="text-body">
          {t("reset.confirm")}
        </p>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" autoFocus onClick={() => dialogRef.current?.close()} className={buttonClass("secondary")}>
            {t("common.cancel")}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              dialogRef.current?.close();
              start(() => cancelRequestAction(draftId));
            }}
            className={buttonClass("danger")}
          >
            {t("reset.button")}
          </button>
        </div>
      </dialog>
    </>
  );
}

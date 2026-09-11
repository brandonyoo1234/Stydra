"use client";

import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";

/**
 * The line that says the answer above it stops early.
 *
 * Six screens put a model's prose in front of a student — the tutor in the
 * sidebar and the sheet, the voice tutor's transcript, the study plan, the
 * photo solver's hint and solution, the wrong-answer explanation, and the
 * podcast script — and every one of them asks for that prose against a token
 * ceiling. When the ceiling is what stopped the model, the reply that arrives
 * is a whole-looking answer that ends mid-thought, and nothing on the response
 * says so except `stop_reason`. See `readProse`.
 *
 * One component rather than six copies of a `<p>`, because the sentence is the
 * same on all six and the next screen that asks a model for prose should not
 * have to remember to write it. Deliberately not a live region: it is rendered
 * with the answer, and every screen that announces its answer announces this
 * with it.
 */
export function PartialAnswer() {
  const { t } = useI18n();
  return (
    <p className="mt-3 text-sm leading-relaxed" style={{ color: S.prose }}>
      {t("errors.partialAnswer")}
    </p>
  );
}

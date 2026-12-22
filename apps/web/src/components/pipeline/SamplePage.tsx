import type { CSSProperties } from "react";
import type { ExtractAttempt } from "@workspace/api-client-react";
import bankStatement from "./pages/bank-statement.svg";
import invoice from "./pages/invoice.svg";
import marks from "./pages/marks.json";
import tradeConfirmation from "./pages/trade-confirmation.svg";

type Percent = Partial<Record<"left" | "right" | "top" | "width" | "height", number>>;
type Mark = { field: Percent; label: Percent };

// The pages are drawn from the PDFs in samples/, and marks.json holds where each
// wrongly read field sits on them. Both need redoing if a sample PDF changes.
const PAGES: Record<string, string> = {
  invoice,
  "bank-statement": bankStatement,
  "trade-confirmation": tradeConfirmation,
};
const MARKS: Record<string, Record<string, Mark>> = marks;
// The pipeline shows its steps one by one: read, check, retry, result.
const CHECK_STEP = 2;
const RETRY_STEP = 3;

const place = (box: Percent): CSSProperties =>
  Object.fromEntries(Object.entries(box).map(([side, percent]) => [side, `${percent}%`]));

// Validation messages start with a JSON pointer, like "/closingBalance must be number".
const pathOf = (message: string): string => message.split(" ", 1)[0]!;

const valueAt = (data: unknown, path: string): unknown =>
  path
    .split("/")
    .slice(1)
    .reduce<unknown>((value, key) => (value as Record<string, unknown> | null | undefined)?.[key], data);

/**
 * The sample page beside its result. Each field that the first read got wrong
 * is marked where it stands on the page, with the value the model returned.
 */
export function SamplePage({
  sample,
  reading,
  attempts,
  step,
}: {
  sample: string;
  reading: boolean;
  attempts: readonly ExtractAttempt[];
  step: number;
}): React.JSX.Element | null {
  const page = PAGES[sample];
  if (!page) return null;
  const [first, second] = attempts;
  const wrong = !reading && first && step >= CHECK_STEP ? first.validationErrors.map(pathOf) : [];
  const stillWrong = new Set(second?.validationErrors.map(pathOf));
  const retried = second && step >= RETRY_STEP;

  return (
    <div className="paper mt-3" data-reading={reading || undefined} data-testid="sample-page">
      <div className="relative">
        <img src={page} alt={`The first page of ${sample}.pdf`} width={612} height={792} className="block h-auto w-full" />
        {wrong.map((path, i) => {
          const mark = MARKS[sample]?.[path];
          if (!mark) return null;
          const state = !retried ? "wrong" : stillWrong.has(path) ? "stuck" : "fixed";
          const value = valueAt((retried ? second : first)?.data, path);
          return (
            <div key={path} className="paper-mark" data-state={state} style={{ "--i": i } as CSSProperties}>
              <span className="paper-field" style={place(mark.field)} />
              <span
                key={state}
                className="paper-value"
                data-beside={mark.label.top === mark.field.top || undefined}
                style={place(mark.label)}
              >
                {JSON.stringify(value ?? null)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

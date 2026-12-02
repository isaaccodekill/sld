import { Input } from "@/components/ui/Input";
import { defaultReportHeadings, type ReportHeadings } from "@/lib/report-headings";

export function ReportHeadingFields({ headings, onChange }: {
  headings: ReportHeadings;
  onChange: (key: keyof ReportHeadings, value: string) => void;
}) {
  return <fieldset className="space-y-4 rounded-xl border border-line p-4">
    <legend className="px-1 text-sm font-semibold">Section headings</legend>
    {(Object.keys(defaultReportHeadings) as (keyof ReportHeadings)[]).map((key) =>
      <Input key={key} label={`${defaultReportHeadings[key]} heading`} value={headings[key]} onChange={(event) => onChange(key, event.target.value)} />
    )}
  </fieldset>;
}

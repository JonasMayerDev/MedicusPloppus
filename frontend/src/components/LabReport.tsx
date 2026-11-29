import type { LabReport as Report } from "../diagnostics";

/** A printed-style lab report: header, one table per section, flagged values highlighted. */
export default function LabReport({ report }: { report: Report }) {
  const meta = [
    ["Patient", report.patient], ["Requested by", report.requested_by],
    ["Collected", report.collected], ["Reported", report.reported],
  ].filter((entry): entry is [string, string] => !!entry[1]);
  return (
    <article className="lab-report">
      <header className="lab-head">
        <div>
          {report.lab && <span className="lab-name mono">{report.lab}</span>}
          <h3>{report.title ?? "Laboratory report"}</h3>
        </div>
        <dl className="lab-meta">
          {meta.map(([label, value]) => <div key={label}><dt className="mono">{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </header>
      {report.sections.map((section) => (
        <section key={section.name} className="lab-section">
          <h4>{section.name}</h4>
          <table>
            <thead>
              <tr><th>Test</th><th className="num">Result</th><th aria-label="Flag" /><th>Unit</th><th>Reference</th></tr>
            </thead>
            <tbody>
              {section.rows.map((row) => (
                <tr key={row.test} className={row.flag ? "flagged" : ""}>
                  <td>{row.test}</td>
                  <td className="num mono">{row.value}</td>
                  <td className="flag mono">{row.flag === "H" ? "↑ H" : row.flag === "L" ? "↓ L" : ""}</td>
                  <td className="mono">{row.unit}</td>
                  <td className="mono muted">{row.range}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      {report.comment && <p className="lab-comment"><span className="mono">Laboratory comment</span>{report.comment}</p>}
    </article>
  );
}

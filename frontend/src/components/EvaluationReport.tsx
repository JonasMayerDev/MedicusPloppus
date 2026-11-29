import type { Evaluation, EvaluationFinding } from "../api";
import { formatDuration } from "../format";
import { EMOTION_LABELS } from "../voice/emotion";

const VERDICT_TEXT: Record<Evaluation["diagnosis"]["verdict"], string> = {
  correct: "Correct diagnosis", partial: "Partially correct", differential: "Only as a differential", wrong: "Missed",
};
const CATEGORY_TEXT: Record<string, string> = {
  history: "History", examination: "Examination", test: "Test", communication: "Communication",
};

function tone(score: number) {
  return score >= 75 ? "good" : score >= 50 ? "fair" : "poor";
}

function ScoreRing({ value, label }: { value: number; label: string }) {
  const r = 52, c = 2 * Math.PI * r;
  return (
    <svg className={`score-ring ${tone(value)}`} viewBox="0 0 128 128" role="img" aria-label={`${label}: ${value} percent`}>
      <circle className="track" cx="64" cy="64" r={r} />
      <circle className="value" cx="64" cy="64" r={r} strokeDasharray={`${(c * value) / 100} ${c}`} transform="rotate(-90 64 64)" />
      <text x="64" y="66" className="ring-number">{value}<tspan className="ring-unit">%</tspan></text>
      <text x="64" y="88" className="ring-label">{label}</text>
    </svg>
  );
}

function Meter({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="eval-meter">
      <div className="eval-meter-head"><span>{label}</span><strong className="mono">{value}%</strong></div>
      <span className={`eval-bar ${tone(value)}`} aria-hidden="true"><i style={{ width: `${value}%` }} /></span>
      {hint && <p className="eval-hint">{hint}</p>}
    </div>
  );
}

function Difficulty({ level }: { level: 1 | 2 | 3 }) {
  return <span className="difficulty" aria-label={`Difficulty ${level} of 3`}>
    {[1, 2, 3].map((i) => <i key={i} className={i <= level ? "on" : ""} />)}
  </span>;
}

/** Progress towards the full solution over conversation time, with discoveries and the patient's mood. */
function Timeline({ evaluation }: { evaluation: Evaluation }) {
  const { timeline } = evaluation;
  const W = 760, left = 44, right = 16, top = 16, plotH = 150, moodY = top + plotH + 30, moodH = 22;
  const duration = Math.max(timeline.duration, ...evaluation.findings.map((f) => f.t ?? 0), 1);
  const x = (t: number) => left + ((W - left - right) * Math.min(t, duration)) / duration;
  const y = (pct: number) => top + plotH - (plotH * pct) / 100;
  const steps = [...timeline.progress, { t: duration, pct: timeline.progress.at(-1)?.pct ?? 0 }];
  const line = steps.map((p, i) => (i === 0 ? `M${x(p.t)},${y(p.pct)}` : `H${x(p.t)}V${y(p.pct)}`)).join("");
  const area = `${line}V${y(0)}H${x(0)}Z`;
  const found = evaluation.findings.filter((f): f is EvaluationFinding & { t: number } => f.found && f.t !== null);
  const pctAt = (t: number) => [...timeline.progress].reverse().find((p) => p.t <= t)?.pct ?? 0;
  const moods = timeline.emotions.length ? timeline.emotions : [{ t: 0, emotion: "neutral" as const }];
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * duration);
  return (
    <svg className="eval-timeline" viewBox={`0 0 ${W} ${moodY + moodH + 28}`} role="img"
      aria-label="Timeline of progress towards the solution, discoveries and the patient's mood">
      {[0, 50, 100].map((pct) => <g key={pct}>
        <line className="grid" x1={left} x2={W - right} y1={y(pct)} y2={y(pct)} />
        <text className="axis" x={left - 8} y={y(pct) + 4} textAnchor="end">{pct}%</text>
      </g>)}
      {timeline.examinations.map((e, i) => <line key={i} className={`exam exam-${e.status}`} x1={x(e.t)} x2={x(e.t)} y1={top} y2={y(0)}>
        <title>{formatDuration(e.t)} · {e.label} ({e.status})</title>
      </line>)}
      <path className="progress-area" d={area} />
      <path className="progress-line" d={line} />
      {found.map((f) => f.kind === "key"
        ? <circle key={f.id} className="marker key" cx={x(f.t)} cy={y(pctAt(f.t))} r="5">
          <title>{formatDuration(f.t)} · {f.label} (+{f.points})</title></circle>
        : <rect key={f.id} className="marker side" x={x(f.t) - 4.5} y={y(0) - 4.5} width="9" height="9" transform={`rotate(45 ${x(f.t)} ${y(0)})`}>
          <title>{formatDuration(f.t)} · Side finding: {f.label} (+{f.points})</title></rect>)}
      <text className="lane-label" x={left} y={moodY - 8}>Patient mood</text>
      {moods.map((m, i) => {
        const start = i === 0 ? 0 : m.t, end = moods[i + 1]?.t ?? duration;
        const width = Math.max(x(end) - x(start), 1);
        return <g key={i} className={`emotion-${m.emotion}`}>
          <rect className="mood-seg" x={x(start)} y={moodY} width={width} height={moodH} rx="3">
            <title>{formatDuration(start)} to {formatDuration(end)} · {EMOTION_LABELS[m.emotion]}</title>
          </rect>
          {width > 64 && <text className="mood-text" x={x(start) + 6} y={moodY + 15}>{EMOTION_LABELS[m.emotion]}</text>}
        </g>;
      })}
      {ticks.map((t, i) => <text key={i} className="axis" x={x(t)} y={moodY + moodH + 18}
        textAnchor={i === 0 ? "start" : i === ticks.length - 1 ? "end" : "middle"}>{formatDuration(t)}</text>)}
    </svg>
  );
}

function FindingRows({ findings }: { findings: EvaluationFinding[] }) {
  return <>{findings.map((f) => (
    <tr key={f.id} className={f.found ? "found" : "missed"}>
      <td className="state" aria-label={f.found ? "Found" : "Missed"}>{f.found ? "✓" : "–"}</td>
      <td>{f.label}<span className="eval-cat">{CATEGORY_TEXT[f.category] ?? f.category}</span></td>
      <td><Difficulty level={f.difficulty} /></td>
      <td className="num mono">{f.earned}/{f.points}</td>
      <td className="num mono">{f.found && f.t !== null ? formatDuration(f.t) : ""}</td>
    </tr>
  ))}</>;
}

export default function EvaluationReport({ evaluation }: { evaluation: Evaluation }) {
  const key = evaluation.findings.filter((f) => f.kind === "key");
  const side = evaluation.findings.filter((f) => f.kind === "side");
  const firstKey = key.filter((f) => f.found && f.t !== null).sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
  const { factors } = evaluation;
  const penalties = factors.professionalism.penalties;
  return (
    <section className="evaluation" aria-label="Evaluation">
      <div className="eval-summary">
        <ScoreRing value={evaluation.overall} label="Overall" />
        <div className="eval-summary-text">
          <p className="kicker">Evaluation</p>
          <h2>{VERDICT_TEXT[evaluation.diagnosis.verdict]}</h2>
          <p className="eval-expected">Expected: <strong>{evaluation.diagnosis.expected}</strong></p>
          {evaluation.diagnosis.comment && <p className="muted">{evaluation.diagnosis.comment}</p>}
          <p className="eval-formula mono">
            {Math.round(evaluation.weights.diagnosis * 100)}% diagnosis · {Math.round(evaluation.weights.findings * 100)}% key findings
            {" · "}{Math.round(evaluation.weights.factors * 100)}% conduct = {evaluation.base}%
            {evaluation.bonus > 0 && <> · +{evaluation.bonus}% bonus</>}
          </p>
        </div>
      </div>

      <div className="eval-grid">
        <div className="eval-card">
          <h3>How close to the main cause</h3>
          <Meter label="Diagnosis" value={evaluation.diagnosis.score} />
          <Meter label="Key findings" value={evaluation.findings_score}
            hint={`${evaluation.key_points.earned} of ${evaluation.key_points.total} points${firstKey.length ? `, first at ${formatDuration(firstKey[0].t ?? 0)}` : ""}`} />
          <Meter label="Side findings (bonus)" value={evaluation.side_points.total ? Math.round(100 * evaluation.side_points.earned / evaluation.side_points.total) : 0}
            hint={`${evaluation.side_points.earned} of ${evaluation.side_points.total} points, worth up to +${evaluation.bonus_max}%`} />
        </div>
        <div className="eval-card">
          <h3>Conduct</h3>
          <Meter label="Professionalism" value={factors.professionalism.score}
            hint={[factors.professionalism.comment,
              penalties?.unconsented_examinations ? `−${10 * penalties.unconsented_examinations} for examining without consent.` : "",
              penalties?.patient_left ? "−20 because the patient walked out." : ""].filter(Boolean).join(" ")} />
          <Meter label="Understanding & empathy" value={factors.empathy.score} hint={factors.empathy.comment} />
          <Meter label="Speed" value={factors.speed.score} hint={factors.speed.comment} />
        </div>
      </div>

      <div className="eval-card">
        <div className="eval-card-head">
          <h3>Timeline</h3>
          <p className="eval-legend">
            <span><i className="lg-line" />Progress to full solution</span>
            <span><i className="lg-key" />Key finding</span>
            <span><i className="lg-side" />Side finding</span>
            <span><i className="lg-exam" />Examination or test</span>
          </p>
        </div>
        <Timeline evaluation={evaluation} />
      </div>

      <div className="eval-card">
        <h3>Findings</h3>
        <table className="eval-table">
          <thead><tr><th aria-label="Found" /><th>Finding</th><th>Difficulty</th><th className="num">Points</th><th className="num">Found at</th></tr></thead>
          <tbody>
            <tr className="group"><td colSpan={5}>Key findings for the main diagnosis</td></tr>
            <FindingRows findings={key} />
            {side.length > 0 && <tr className="group"><td colSpan={5}>Side findings (bonus)</td></tr>}
            <FindingRows findings={side} />
          </tbody>
        </table>
      </div>

      {evaluation.summary && <div className="eval-card eval-feedback">
        <h3>Feedback</h3>
        <p>{evaluation.summary}</p>
      </div>}
    </section>
  );
}

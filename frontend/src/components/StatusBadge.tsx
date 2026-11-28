import type { ConsultationStatus } from "../api";
import { STATUS } from "../format";

export default function StatusBadge({ status }: { status: ConsultationStatus }) {
  return <span className={`status status-${status}`}>{STATUS[status].label}</span>;
}

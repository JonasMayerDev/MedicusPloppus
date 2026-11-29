import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import type { Consultation } from "../api";
import { paths } from "../router";
import ChatView from "./ChatView";
import DiagnosisView from "./DiagnosisView";

type Props = { id: string; onOpenSettings: () => void };

/** Opens a session where it was left: conversation, editable diagnosis or read-only record. */
export default function ConsultationPage({ id, onOpenSettings }: Props) {
  const [consultation, setConsultation] = useState<Consultation | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api.get(id).then(setConsultation).catch((e: unknown) => {
      setError(e instanceof Error ? e.message : "Could not load the session.");
    });
  }, [id]);

  useEffect(load, [load]);

  if (error) {
    return (
      <div className="page narrow">
        <a className="back" href={paths.home}>← Sessions</a>
        <p className="banner error" role="alert">{error}</p>
      </div>
    );
  }
  if (!consultation) return <div className="page narrow"><p className="list-empty">Loading session …</p></div>;
  if (consultation.status === "in_conversation") {
    return <ChatView consultation={consultation} onChanged={load} onOpenSettings={onOpenSettings} />;
  }
  return <DiagnosisView key={consultation.status} consultation={consultation} onOpenSettings={onOpenSettings} />;
}

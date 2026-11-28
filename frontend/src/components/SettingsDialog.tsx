import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { readApiKey, saveApiKey } from "../voice/key-cookie";
import { readDoctorName, saveDoctorName } from "../format";

type Props = { open: boolean; onClose: () => void };

export default function SettingsDialog({ open, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [doctor, setDoctor] = useState("");

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      setApiKey(readApiKey());
      setDoctor(readDoctorName());
      element.showModal();
    } else if (!open && element.open) element.close();
  }, [open]);

  function save(event: FormEvent) {
    event.preventDefault();
    saveApiKey(apiKey);
    saveDoctorName(doctor);
    onClose();
  }

  return (
    <dialog ref={dialog} className="dialog" onClose={onClose} aria-labelledby="settings-title">
      <form onSubmit={save}>
        <header className="dialog-head">
          <h2 id="settings-title">Settings</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close settings">
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
          </button>
        </header>
        <label className="field">
          <span className="field-label">OpenAI API key</span>
          <input type="password" autoComplete="off" spellCheck={false} placeholder="sk-…"
            value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          <span className="field-hint">Stored in a browser cookie for 30 days and sent directly to OpenAI, never to our backend.</span>
        </label>
        <label className="field">
          <span className="field-label">Default doctor name</span>
          <input type="text" placeholder="Dr. Jane Doe" value={doctor} onChange={(e) => setDoctor(e.target.value)} />
          <span className="field-hint">Prefilled when you create a new session.</span>
        </label>
        <footer className="dialog-actions">
          <button type="button" className="button ghost" onClick={() => setApiKey("")}>Remove key</button>
          <button type="submit" className="button primary">Save</button>
        </footer>
      </form>
    </dialog>
  );
}

import { useState } from "react";
import SettingsDialog from "./components/SettingsDialog";
import ConsultationPage from "./pages/ConsultationPage";
import Home from "./pages/Home";
import NewSession from "./pages/NewSession";
import MorphPreview from "./pages/MorphPreview";
import SpeechPreview from "./pages/SpeechPreview";
import { parseRoute, paths, useHash } from "./router";

export default function App() {
  const route = parseRoute(useHash());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const openSettings = () => setSettingsOpen(true);

  return (
    <div className={`app ${route.name === "consultation" ? "app-full" : ""}`}>
      <header className="topbar">
        <a className="brand" href={paths.home}>
          <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="1" y="1" width="22" height="22" rx="6" />
            <path d="M12 6.5v11M6.5 12h11" />
          </svg>
          Medicus Ploppus
        </a>
        <button type="button" className="settings-button" onClick={openSettings}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M10.3 2.8h3.4l.5 2.6 1.6.9 2.5-.9 1.7 2.9-2 1.8v1.8l2 1.8-1.7 2.9-2.5-.9-1.6.9-.5 2.6h-3.4l-.5-2.6-1.6-.9-2.5.9-1.7-2.9 2-1.8v-1.8l-2-1.8 1.7-2.9 2.5.9 1.6-.9z" />
          </svg>
          Settings
        </button>
      </header>
      <main>
        {route.name === "home" && <Home />}
        {route.name === "new" && <NewSession />}
        {route.name === "morph-preview" && <MorphPreview />}
        {route.name === "speech-preview" && <SpeechPreview />}
        {route.name === "consultation" && <ConsultationPage key={route.id} id={route.id} onOpenSettings={openSettings} />}
      </main>
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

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
          <svg className="brand-mark" viewBox="0 0 28 28" aria-hidden="true">
            <rect width="28" height="28" rx="8" />
            <path d="M5 15h4.5l2-5 3.5 10 2.5-7 1.5 2H23" />
          </svg>
          <span className="brand-text">
            Medicus Ploppus
            <span className="brand-sub">Clinical skills lab</span>
          </span>
        </a>
        <button type="button" className="settings-button" onClick={openSettings}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M10.14 5.05L10.50 2.52L13.50 2.52L13.86 5.05A7.2 7.2 0 0 1 15.60 5.76L17.64 4.23L19.77 6.36L18.24 8.40A7.2 7.2 0 0 1 18.95 10.14L21.48 10.50L21.48 13.50L18.95 13.86A7.2 7.2 0 0 1 18.24 15.60L19.77 17.64L17.64 19.77L15.60 18.24A7.2 7.2 0 0 1 13.86 18.95L13.50 21.48L10.50 21.48L10.14 18.95A7.2 7.2 0 0 1 8.40 18.24L6.36 19.77L4.23 17.64L5.76 15.60A7.2 7.2 0 0 1 5.05 13.86L2.52 13.50L2.52 10.50L5.05 10.14A7.2 7.2 0 0 1 5.76 8.40L4.23 6.36L6.36 4.23L8.40 5.76A7.2 7.2 0 0 1 10.14 5.05Z" />
          </svg>
          <span>Settings</span>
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

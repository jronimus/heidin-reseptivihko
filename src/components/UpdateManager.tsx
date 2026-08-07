import { DownloadCloud, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { useApp } from "../context/AppContext";
import { runningInTauri } from "../lib/storage";
import { UPDATE_CHECK_EVENT } from "../services/appUpdater";

export function UpdateManager() {
  const { showToast } = useApp();
  const [available, setAvailable] = useState<Update | null>(null);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const checking = useRef(false);

  const checkNow = useCallback(async (manual: boolean) => {
    if (checking.current) return;
    if (!runningInTauri()) {
      if (manual) showToast("Päivitysten tarkistus on käytössä asennetussa Windows-sovelluksessa.", "info");
      return;
    }
    checking.current = true;
    try {
      const update = await check();
      if (update) setAvailable(update);
      else if (manual) showToast("Heidin Reseptivihko on ajan tasalla.");
    } catch (error) {
      if (manual) showToast(error instanceof Error ? `Päivitysten tarkistus epäonnistui: ${error.message}` : "Päivitysten tarkistus epäonnistui.", "error");
    } finally {
      checking.current = false;
    }
  }, [showToast]);

  useEffect(() => {
    const manualCheck = () => void checkNow(true);
    window.addEventListener(UPDATE_CHECK_EVENT, manualCheck);
    const timer = window.setTimeout(() => void checkNow(false), 2500);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(UPDATE_CHECK_EVENT, manualCheck);
    };
  }, [checkNow]);

  const install = async () => {
    if (!available || installing) return;
    setInstalling(true);
    let downloaded = 0;
    let total = 0;
    try {
      await available.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength ?? 0;
          setProgress(total ? 0 : null);
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          setProgress(total ? Math.min(100, Math.round(downloaded / total * 100)) : null);
        } else if (event.event === "Finished") setProgress(100);
      });
    } catch (error) {
      setInstalling(false);
      showToast(error instanceof Error ? `Päivityksen asennus epäonnistui: ${error.message}` : "Päivityksen asennus epäonnistui.", "error");
    }
  };

  if (!available) return null;
  return <div className="modal-backdrop update-backdrop" role="dialog" aria-modal="true" aria-labelledby="update-title"><div className="modal-card update-card"><div className="modal-symbol"><DownloadCloud /></div><h2 id="update-title">Uusi versio {available.version}</h2><p className="modal-copy">Heidin Reseptivihkosta on saatavilla uusi turvallisesti allekirjoitettu versio.</p>{available.body && <div className="update-notes">{available.body}</div>}{installing && <div className="update-progress" aria-label="Päivityksen lataus"><span style={{ width: progress === null ? "35%" : `${progress}%` }} /></div>}<div className="modal-actions">{!installing && <button className="button ghost" onClick={() => setAvailable(null)}>Myöhemmin</button>}<button className="button primary" disabled={installing} onClick={install}>{installing ? <><RefreshCw className="spin" /> Päivitetään{progress === null ? "…" : ` ${progress} %`}</> : <><DownloadCloud /> Päivitä nyt</>}</button></div><p className="update-hint">Sovellus sulkeutuu asennuksen ajaksi. Reseptit ja asetukset säilyvät.</p></div></div>;
}

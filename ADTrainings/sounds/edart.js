(() => {
  const STORAGE_KEY = "adtrainings_edart_mode"; // "on" | "off"

  const FILES = {
    t20: "t20.wav",
    t19: "t19.wav",
    t18: "t18.wav",
    t17: "t17.wav",
    bull: "bull.mp3",
    triple: "triple.mp3",
    cricket_hit: "cricket_hit.mp3",
    cricket_miss: "cricket_miss.wav"
  };

  function getBaseUrl() {
    const script = document.currentScript;
    if (script && script.src) {
      return new URL("./edart/", script.src).href.replace(/\/$/, "");
    }
    return "../sounds/edart";
  }

  class EdartFXEngine {
    constructor() {
      this.baseUrl = getBaseUrl();
      this.mode = localStorage.getItem(STORAGE_KEY) === "off" ? "off" : "on";
      this.volume = 0.85;
      this.cache = new Map();
      this._currentAudio = null;
      this._lastKey = null;
      this._lastPlayAt = 0;
    }

    getMode() {
      return this.mode;
    }

    isEnabled() {
      return this.mode === "on";
    }

    setMode(nextMode) {
      const m = nextMode === "off" ? "off" : "on";
      this.mode = m;
      localStorage.setItem(STORAGE_KEY, m);
      if (m === "off") this.stop();
      this.syncUI();
    }

    toggle() {
      this.setMode(this.mode === "on" ? "off" : "on");
      return this.mode;
    }

    stop() {
      if (this._currentAudio) {
        try {
          this._currentAudio.pause();
          this._currentAudio.currentTime = 0;
          this._currentAudio.onended = null;
          this._currentAudio.onerror = null;
        } catch (_) {}
        this._currentAudio = null;
      }
    }

    /**
     * Spielt genau einen E-Dart-Effekt ab und stoppt ggf. einen laufenden Ton.
     * Gibt ein Promise zurück -> mit `await ADEdart.play("t20")` warten,
     * bevor ADCaller spricht (erst Piepsen, dann Caller).
     */
    play(key) {
      if (this.mode !== "on") return Promise.resolve(false);
      const k = String(key || "").trim().toLowerCase();
      const file = FILES[k];
      if (!file) return Promise.resolve(false);

      const now = Date.now();
      if (this._lastKey === k && now - (this._lastPlayAt || 0) < 120) {
        return Promise.resolve(false);
      }
      this._lastKey = k;
      this._lastPlayAt = now;

      this.stop();

      const url = `${this.baseUrl}/${file}`;
      const audio = this.cache.get(url) || new Audio(url);
      this.cache.set(url, audio);
      this._currentAudio = audio;

      audio.preload = "auto";
      audio.volume = this.volume;
      audio.currentTime = 0;

      return new Promise((resolve) => {
        let done = false;
        const finish = (ok) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          audio.onended = null;
          audio.onerror = null;
          if (this._currentAudio === audio) this._currentAudio = null;
          resolve(ok);
        };
        const timer = setTimeout(() => finish(false), 2000);
        audio.onended = () => finish(true);
        audio.onerror = () => {
          this.cache.delete(url);
          finish(false);
        };
        audio.play().catch(() => finish(false));
      });
    }

    /**
     * Hilfsfunktion für einzelne Darts:
     * T20–T17 -> eigener Ton, Bull -> bull, andere Triples -> triple.
     * Nie doppelt (kein Triple zusätzlich zu T20).
     */
    async playDart(value) {
      if (this.mode !== "on" || !value) return false;
      const v = String(value).trim().toUpperCase();
      if (v === "T20") return this.play("t20");
      if (v === "T19") return this.play("t19");
      if (v === "T18") return this.play("t18");
      if (v === "T17") return this.play("t17");
      if (v === "BULL" || v === "DBULL" || v === "SBULL" || v === "BULLSEYE" || v === "50") {
        return this.play("bull");
      }
      if (v.startsWith("T")) return this.play("triple");
      return false;
    }

    cricketHit() {
      return this.play("cricket_hit");
    }

    cricketMiss() {
      return this.play("cricket_miss");
    }

    mountUI() {
      document.querySelectorAll("[data-edart-setup]").forEach((host) => {
        if (host.dataset.mounted) return;
        host.dataset.mounted = "1";
        host.innerHTML = `
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px;">
            <button type="button" data-edart-toggle style="padding:6px 12px;border-radius:8px;border:1px solid #2a2f38;background:#1c2027;color:#f4ecdc;cursor:pointer;font-weight:700;"></button>
            <button type="button" data-edart-test style="padding:6px 10px;border-radius:8px;border:1px solid #2a2f38;background:#1c2027;color:#f4ecdc;cursor:pointer;">Test T20</button>
          </div>
        `;
        host.querySelector("[data-edart-toggle]").addEventListener("click", () => this.toggle());
        host.querySelector("[data-edart-test]").addEventListener("click", () => this.play("t20"));
      });

      this.syncUI();
    }

    syncUI() {
      const label = this.mode === "on" ? "E-Dart FX: AN" : "E-Dart FX: AUS";
      document.querySelectorAll("[data-edart-toggle]").forEach((btn) => {
        btn.textContent = label;
        btn.setAttribute("aria-pressed", String(this.mode === "on"));
      });
    }
  }

  const edart = new EdartFXEngine();
  window.ADEdart = edart;

  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY) {
      edart.mode = localStorage.getItem(STORAGE_KEY) === "off" ? "off" : "on";
      if (edart.mode === "off") edart.stop();
      edart.syncUI();
    }
  });

  const init = () => edart.mountUI();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();

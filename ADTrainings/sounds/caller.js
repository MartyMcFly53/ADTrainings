(() => {
  const STORAGE_KEY = "adtrainings_caller_mode";
  const DB_NAME = "adtrainings_caller_db";
  const STORE_NAME = "handles";
  const HANDLE_KEY = "local_caller_dir";
  const MODES = ["eng", "de", "local", "off"];

  function getSoundsBaseUrl() {
    const script = document.currentScript;
    if (script && script.src) {
      return new URL("./", script.src).href.replace(/\/$/, "");
    }
    return "../sounds";
  }

  const dirStore = {
    _open() {
      return new Promise((resolve, reject) => {
        if (!("indexedDB" in window)) return reject(new Error("No IndexedDB"));
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(STORE_NAME)) {
            req.result.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    },
    async save(handle) {
      const db = await this._open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },
    async load() {
      const db = await this._open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    }
  };

  class CallerEngine {
    constructor() {
      this.soundsRoot = getSoundsBaseUrl();
      this.mode = MODES.includes(localStorage.getItem(STORAGE_KEY))
        ? localStorage.getItem(STORAGE_KEY)
        : "eng";
      this.volume = 0.9;
      this.queue = [];
      this.playing = false;
      this.unlocked = false;
      this.cache = new Map();
      this.dirHandle = null;
      this.dirReady = false;
      this.statusText = "Bereit";
    }

    getMode() {
      return this.mode;
    }

    setMode(nextMode) {
      if (!MODES.includes(nextMode)) return;
      this.mode = nextMode;
      localStorage.setItem(STORAGE_KEY, nextMode);
      this.syncUI();
    }

    cycleMode() {
      const idx = MODES.indexOf(this.mode);
      const next = MODES[(idx + 1) % MODES.length];
      this.setMode(next);
      if (next === "local" && !this.dirReady) {
        this.restoreFolder(true);
      }
    }

    async unlock() {
      if (this.unlocked) {
        if (this.mode === "local" && !this.dirReady) {
          await this.restoreFolder(true);
        }
        return;
      }
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          if (ctx.state === "suspended") await ctx.resume();
          ctx.close().catch(() => {});
        }
      } catch {}
      this.unlocked = true;
      if (this.mode === "local" && !this.dirReady) {
        await this.restoreFolder(true);
      }
    }

    async restoreFolder(interactive = false) {
      if (typeof window.showDirectoryPicker !== "function") {
        this.statusText = "Browser ohne Ordner-API";
        this.syncUI();
        return false;
      }
      try {
        const handle = await dirStore.load();
        if (!handle) {
          this.dirHandle = null;
          this.dirReady = false;
          this.statusText = "Kein Ordner gewählt";
          this.syncUI();
          return false;
        }
        this.dirHandle = handle;
        let perm = await handle.queryPermission({ mode: "read" });
        if (perm !== "granted" && interactive) {
          perm = await handle.requestPermission({ mode: "read" });
        }
        this.dirReady = perm === "granted";
        this.statusText = this.dirReady
          ? `Lokal: ${handle.name}`
          : `Freigabe nötig: ${handle.name}`;
        this.syncUI();
        return this.dirReady;
      } catch {
        this.dirReady = false;
        this.statusText = "Ordner nicht verfügbar";
        this.syncUI();
        return false;
      }
    }

    async pickFolder() {
      if (typeof window.showDirectoryPicker !== "function") {
        this.statusText = "Nur Chrome/Edge (HTTPS/localhost)";
        this.syncUI();
        return false;
      }
      try {
        const handle = await window.showDirectoryPicker({ mode: "read" });
        const perm = await handle.requestPermission({ mode: "read" });
        if (perm !== "granted") {
          this.statusText = "Leserechte verweigert";
          this.syncUI();
          return false;
        }
        await dirStore.save(handle);
        this.dirHandle = handle;
        this.dirReady = true;
        this.setMode("local");
        this.statusText = `Lokal: ${handle.name}`;
        this.syncUI();
        return true;
      } catch (err) {
        if (err && err.name !== "AbortError") {
          this.statusText = "Ordnerwahl fehlgeschlagen";
          this.syncUI();
        }
        return false;
      }
    }

    enqueue(key) {
      if (this.mode === "off" || key === null || key === undefined || key === "") return;
      this.queue.push(String(key));
      this._drain();
    }

    turn(score) {
      const n = Number(score);
      if (!Number.isFinite(n) || n < 0 || n > 180) return;
      this.enqueue(Math.round(n));
    }

    bust() {
      this.enqueue("bust");
    }

    gameShot() {
      this.enqueue("game_shot");
    }

    clear() {
      this.queue = [];
    }

    _candidatesForKey(key) {
      if (key === "0") {
        return ["0", "no_score", "noscore"];
      }
      if (key === "bust") {
        return ["bust", "0", "no_score", "noscore"];
      }
      if (key === "game_shot") {
        return ["game_shot", "gameshot", "gameshot_and_the_leg", "game_shot_and_the_leg"];
      }
      return [key];
    }

    async _getLocalUrl(candidate) {
      if (!this.dirHandle || !this.dirReady) return null;
      try {
        const fh = await this.dirHandle.getFileHandle(`${candidate}.mp3`);
        const file = await fh.getFile();
        return URL.createObjectURL(file);
      } catch {
        return null;
      }
    }

    _fallbackRepoFolder() {
      return this.mode === "de" ? "de" : "eng";
    }

    async _drain() {
      if (this.playing || this.queue.length === 0) return;
      this.playing = true;
      const key = this.queue.shift();
      const candidates = this._candidatesForKey(key);

      try {
        if (this.mode === "local") {
          if (!this.dirReady) await this.restoreFolder(false);
          for (const cand of candidates) {
            const objectUrl = await this._getLocalUrl(cand);
            if (objectUrl) {
              try {
                await this._play(objectUrl, false);
                return;
              } finally {
                URL.revokeObjectURL(objectUrl);
              }
            }
          }
        }

        const folder = this._fallbackRepoFolder();
        for (const cand of candidates) {
          const url = `${this.soundsRoot}/${folder}/${cand}.mp3`;
          try {
            await this._play(url, true);
            return;
          } catch {}
        }
      } finally {
        this.playing = false;
        this._drain();
      }
    }

    _play(url, useCache) {
      return new Promise((resolve, reject) => {
        const audio = (useCache && this.cache.get(url)) || new Audio(url);
        if (useCache) this.cache.set(url, audio);
        audio.preload = "auto";
        audio.volume = this.volume;
        audio.currentTime = 0;

        let done = false;
        const timer = setTimeout(() => {
          if (done) return;
          done = true;
          cleanup();
          reject(new Error(`Timeout: ${url}`));
        }, 4000);

        const cleanup = () => {
          clearTimeout(timer);
          audio.onended = null;
          audio.onerror = null;
        };

        audio.onended = () => { if (!done) { done = true; cleanup(); resolve(); } };
        audio.onerror = () => {
          if (!done) {
            done = true;
            cleanup();
            if (useCache) this.cache.delete(url);
            reject(new Error(`Error: ${url}`));
          }
        };

        audio.play().catch((err) => {
          if (!done) {
            done = true;
            cleanup();
            if (useCache) this.cache.delete(url);
            reject(err);
          }
        });
      });
    }

    mountUI() {
      document.querySelectorAll("[data-caller-setup]").forEach((host) => {
        if (host.dataset.mounted) return;
        host.dataset.mounted = "1";
        host.innerHTML = `
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
            <select data-caller-select aria-label="Caller">
              <option value="eng">EN (Repo)</option>
              <option value="de">DE (Repo)</option>
              <option value="local">Lokal (Ordner)</option>
              <option value="off">Aus</option>
            </select>
            <button type="button" data-caller-pick>Ordner wählen</button>
            <span data-caller-status style="font-size:12px;opacity:.8;"></span>
          </div>
        `;
        const sel = host.querySelector("[data-caller-select]");
        const btn = host.querySelector("[data-caller-pick]");
        sel.addEventListener("change", () => {
          this.setMode(sel.value);
          if (sel.value === "local" && !this.dirReady) this.restoreFolder(true);
        });
        btn.addEventListener("click", () => this.pickFolder());
      });

      document.querySelectorAll("[data-caller-toggle]").forEach((btn) => {
        if (btn.dataset.bound) return;
        btn.dataset.bound = "1";
        btn.addEventListener("click", () => this.cycleMode());
      });

      this.syncUI();
    }

    syncUI() {
      const labelMap = {
        eng: "Caller: EN",
        de: "Caller: DE",
        local: "Caller: LOKAL",
        off: "Caller: AUS"
      };
      document.querySelectorAll("[data-caller-select]").forEach((sel) => {
        sel.value = this.mode;
      });
      document.querySelectorAll("[data-caller-toggle]").forEach((btn) => {
        btn.textContent = labelMap[this.mode] || "Caller";
      });
      document.querySelectorAll("[data-caller-status]").forEach((el) => {
        el.textContent = this.mode === "local" ? this.statusText : "";
      });
    }
  }

  const caller = new CallerEngine();
  window.ADCaller = caller;

  const init = () => {
    caller.mountUI();
    caller.restoreFolder(false);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();

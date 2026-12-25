/* X01-kompatibler Autodarts-WebSocket-Adapter für Finishing 50 */
(function () {
  const DEFAULT_HOST = "localhost";
  const BOARD_PORT = "3180";
  const BOARD_PATH = "/api/events";

  function getStoredIp() {
    try {
      return (localStorage.getItem("autodarts_ip") || "").trim();
    } catch (_) {
      return "";
    }
  }

  function getBoardHost(overrideIp) {
    const raw = (overrideIp || "").trim() || getStoredIp() || DEFAULT_HOST;
    if (raw.startsWith("ws://") || raw.startsWith("wss://")) {
      return raw.replace(/^wss?:\/\//i, "").split("/")[0].split(":")[0] || DEFAULT_HOST;
    }
    return raw.replace(/^https?:\/\//i, "").split("/")[0].split(":")[0] || DEFAULT_HOST;
  }

  function buildEventsUrl(overrideIp) {
    const raw = (overrideIp || "").trim() || getStoredIp() || DEFAULT_HOST;
    if (raw.startsWith("ws://") || raw.startsWith("wss://")) return raw;
    const cleaned = raw.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    if (cleaned.includes("/")) return `ws://${cleaned}`;
    if (cleaned.includes(":")) return `ws://${cleaned}${BOARD_PATH}`;
    return `ws://${cleaned}:${BOARD_PORT}${BOARD_PATH}`;
  }

  class AutodartsBoardAdapter {
    constructor(handlers, onStatus) {
      this.handlers = handlers; // { onState, onRawEvent }
      this.onStatus = onStatus;
      this.ws = null;
      this.url = "";
      this.host = DEFAULT_HOST;
      this.reconnectTimer = null;
      this.manualClose = false;
      this.autoSync = true;

      this._onStorage = (evt) => {
        if (!this.autoSync || this.manualClose) return;
        if (evt.key === "autodarts_ip" || evt.key === null) {
          this.reconnectIfChanged();
        }
      };
      this._onVisibility = () => {
        if (!this.autoSync || this.manualClose || document.hidden) return;
        this.reconnectIfChanged();
      };

      window.addEventListener("storage", this._onStorage);
      document.addEventListener("visibilitychange", this._onVisibility);
    }

    connect(overrideIp, { autoSync = true } = {}) {
      this.autoSync = autoSync;
      this.manualClose = false;
      this.clearReconnect();

      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
        this.ws = null;
      }

      this.host = getBoardHost(overrideIp);
      this.url = buildEventsUrl(overrideIp);

      try {
        this.ws = new WebSocket(this.url);
      } catch (_) {
        this.onStatus?.("disconnected", false);
        this.scheduleReconnect();
        return;
      }

      this.ws.onopen = () => this.onStatus?.("ready", false);
      this.ws.onerror = () => this.onStatus?.("disconnected", false);
      this.ws.onclose = () => {
        this.onStatus?.("disconnected", false);
        if (!this.manualClose) this.scheduleReconnect();
      };
      this.ws.onmessage = (msg) => {
        try {
          const event = JSON.parse(msg.data);
          const payload = event && event.payload && event.payload.type === "state" ? event.payload : event;
          if (!payload || payload.type !== "state" || !payload.data) return;

          const data = payload.data;
          const throws = Array.isArray(data.throws) ? data.throws : [];
          const status = data.status || "";

          this.handlers.onRawEvent?.(event);
          this.handlers.onState?.({ throws, status, data });
        } catch (_) {}
      };
    }

    reconnectIfChanged() {
      const nextUrl = buildEventsUrl("");
      if (nextUrl && nextUrl !== this.url) {
        this.connect(nextUrl, { autoSync: this.autoSync });
      }
    }

    scheduleReconnect() {
      this.clearReconnect();
      this.reconnectTimer = setTimeout(() => {
        if (!this.manualClose) this.connect(this.host, { autoSync: this.autoSync });
      }, 2500);
    }

    clearReconnect() {
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
    }

    disconnect() {
      this.manualClose = true;
      this.clearReconnect();
      if (this.ws) {
        try { this.ws.close(); } catch (_) {}
        this.ws = null;
      }
      this.onStatus?.("disconnected", false);
    }

    resetBoard() {
      return fetch(`http://${this.host}:${BOARD_PORT}/api/reset`, { method: "POST" }).catch(() => {});
    }
  }

  window.AutodartsBoardAdapter = AutodartsBoardAdapter;
})();

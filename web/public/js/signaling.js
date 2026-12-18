(() => {
  class HomeCamSignaling {
    constructor({ role, cameraId, onMessage, onState }) {
      this.role = role;
      this.cameraId = cameraId;
      this.onMessage = onMessage || (() => {});
      this.onState = onState || (() => {});
      this.socket = null;
      this.closed = false;
      this.wasConnected = false;
      this.retryDelay = 1000;
      this.retryTimer = null;
      this.connect();
    }

    connect() {
      if (this.closed) return;
      this.onState('connecting');
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
      this.socket = socket;

      socket.addEventListener('open', () => {
        this.retryDelay = 1000;
        socket.send(JSON.stringify({
          type: 'register',
          role: this.role,
          ...(this.role === 'camera' ? { cameraId: this.cameraId } : {}),
        }));
      });

      socket.addEventListener('message', (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          this.onState('error', '서버에서 올바르지 않은 메시지를 받았습니다.');
          return;
        }
        this.onMessage(message);
      });

      socket.addEventListener('error', () => {
        this.onState('error', '서버 연결에 문제가 있습니다.');
      });

      socket.addEventListener('close', () => {
        if (this.closed) return;
        if (this.wasConnected) this.onState('disconnected');
        this.wasConnected = false;
        this.onState('reconnecting');
        this.retryTimer = window.setTimeout(() => this.connect(), this.retryDelay);
        this.retryDelay = Math.min(this.retryDelay * 2, 15000);
      });
    }

    send(message) {
      if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
      this.socket.send(JSON.stringify(message));
      return true;
    }

    markRegistered() {
      this.wasConnected = true;
      this.retryDelay = 1000;
      this.onState('connected');
    }

    close() {
      this.closed = true;
      window.clearTimeout(this.retryTimer);
      if (this.socket && this.socket.readyState < WebSocket.CLOSING) this.socket.close();
    }
  }

  window.HomeCamSignaling = HomeCamSignaling;
})();

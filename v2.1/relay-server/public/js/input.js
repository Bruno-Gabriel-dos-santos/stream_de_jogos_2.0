// Input capture for the viewer's browser
const InputCapture = {
  enabled: false,
  canvas: null,
  batch: [],
  batchInterval: null,
  BATCH_INTERVAL_MS: 16, // ~60fps max input send rate

  attach(canvas) {
    this.canvas = canvas;
    if (this.enabled) return;
    this.enabled = true;

    // Request pointer lock on click
    canvas.addEventListener('click', () => {
      canvas.requestPointerLock();
    });

    this._onPointerLockChange = () => {
      if (document.pointerLockElement === canvas) {
        console.log('[Input] Pointer lock acquired');
      }
    };
    this._onPointerLockError = () => {
      console.warn('[Input] Pointer lock denied. Click the stream canvas to enable input capture.');
    };
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    document.addEventListener('pointerlockerror', this._onPointerLockError);

    // Keyboard events
    this._onKeyDown = this.onKeyDown.bind(this);
    this._onKeyUp = this.onKeyUp.bind(this);
    document.addEventListener('keydown', this._onKeyDown);
    document.addEventListener('keyup', this._onKeyUp);

    // Mouse events (only when pointer-locked)
    this._onMouseMove = this.onMouseMove.bind(this);
    this._onMouseDown = this.onMouseDown.bind(this);
    this._onMouseUp = this.onMouseUp.bind(this);
    this._onMouseWheel = this.onMouseWheel.bind(this);
    document.addEventListener('mousemove', this._onMouseMove);
    document.addEventListener('mousedown', this._onMouseDown);
    document.addEventListener('mouseup', this._onMouseUp);
    document.addEventListener('wheel', this._onMouseWheel, { passive: false });

    // Start batch sending
    this.batchInterval = setInterval(() => this.flushBatch(), this.BATCH_INTERVAL_MS);
  },

  detach() {
    this.enabled = false;
    if (this.batchInterval) {
      clearInterval(this.batchInterval);
      this.batchInterval = null;
      this.batch = [];
    }
    document.exitPointerLock();

    // Remove event listeners
    if (this._onPointerLockChange) {
      document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    }
    if (this._onPointerLockError) {
      document.removeEventListener('pointerlockerror', this._onPointerLockError);
    }
    if (this._onKeyDown) {
      document.removeEventListener('keydown', this._onKeyDown);
    }
    if (this._onKeyUp) {
      document.removeEventListener('keyup', this._onKeyUp);
    }
    if (this._onMouseMove) {
      document.removeEventListener('mousemove', this._onMouseMove);
    }
    if (this._onMouseDown) {
      document.removeEventListener('mousedown', this._onMouseDown);
    }
    if (this._onMouseUp) {
      document.removeEventListener('mouseup', this._onMouseUp);
    }
    if (this._onMouseWheel) {
      document.removeEventListener('wheel', this._onMouseWheel);
    }
  },

  // Normalize coordinates to 0.0-1.0
  getNormalizedCoords(event) {
    if (!this.canvas) return { x: 0, y: 0 };
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    };
  },

  getModifiers(event) {
    return {
      shift: event.shiftKey,
      ctrl: event.ctrlKey,
      alt: event.altKey,
      meta: event.metaKey,
    };
  },

  addEvent(evt) {
    if (this.batch.length <= 64) {
      this.batch.push(evt);
    }
  },

  flushBatch() {
    if (this.batch.length === 0) return;
    if (this.batch.length === 1) {
      Signaling.send({ type: 'input', payload: this.batch[0] });
    } else {
      Signaling.send({ type: 'input-batch', payload: { events: [...this.batch] } });
    }
    this.batch = [];
  },

  onKeyDown(event) {
    if (!this.enabled || document.pointerLockElement !== this.canvas) return;
    event.preventDefault();
    this.addEvent({
      type: 'keydown',
      key: event.key,
      code: event.code,
      modifiers: this.getModifiers(event),
    });
  },

  onKeyUp(event) {
    if (!this.enabled || document.pointerLockElement !== this.canvas) return;
    event.preventDefault();
    this.addEvent({
      type: 'keyup',
      key: event.key,
      code: event.code,
      modifiers: this.getModifiers(event),
    });
  },

  onMouseMove(event) {
    if (!this.enabled || document.pointerLockElement !== this.canvas) return;
    this.addEvent({ type: 'mousemove', dx: event.movementX, dy: event.movementY });
  },

  onMouseDown(event) {
    if (!this.enabled || document.pointerLockElement !== this.canvas) return;
    this.addEvent({ type: 'mousedown', button: event.button, modifiers: this.getModifiers(event) });
  },

  onMouseUp(event) {
    if (!this.enabled || document.pointerLockElement !== this.canvas) return;
    this.addEvent({ type: 'mouseup', button: event.button, modifiers: this.getModifiers(event) });
  },

  onMouseWheel(event) {
    if (!this.enabled || document.pointerLockElement !== this.canvas) return;
    event.preventDefault();
    this.addEvent({ type: 'mousewheel', deltaX: event.deltaX, deltaY: event.deltaY, deltaZ: event.deltaZ });
  },
};

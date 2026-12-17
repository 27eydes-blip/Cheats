/** 2D camera. Coordinates: "texture px" (tile * TILE_PX). zoom = CSS px per texture px. */
export class Camera {
  x = 0;
  y = 0;
  zoom = 1;
  minZoom = 0.25;
  maxZoom = 12;
  viewW = 1;
  viewH = 1;
  worldPxW = 1;
  worldPxH = 1;
  /** Device pixels per CSS pixel (set by the game on resize). */
  dpr = 1;

  /**
   * Device pixels per logical pixel, snapped to a whole number once a logical pixel is at least
   * one device pixel: every sprite and the terrain then share one crisp pixel grid.
   */
  get scale(): number {
    const k = this.zoom * this.dpr;
    return k >= 1 ? Math.round(k) : k;
  }

  /** CSS pixels per logical pixel after snapping (use this, not `zoom`, for positions). */
  get z(): number {
    return this.scale / this.dpr;
  }

  setView(w: number, h: number) {
    this.viewW = w;
    this.viewH = h;
  }

  setWorld(w: number, h: number) {
    this.worldPxW = w;
    this.worldPxH = h;
  }

  /** Fit the world inside the view (with a little margin). */
  fit() {
    this.x = this.worldPxW / 2;
    this.y = this.worldPxH / 2;
    this.zoom = Math.min(this.viewW / this.worldPxW, this.viewH / this.worldPxH) * 1.15;
    this.minZoom = Math.min(this.viewW / this.worldPxW, this.viewH / this.worldPxH) * 0.5;
    this.clamp();
  }

  screenToWorld(sx: number, sy: number): [number, number] {
    return [this.x + (sx - this.viewW / 2) / this.z, this.y + (sy - this.viewH / 2) / this.z];
  }

  worldToScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.x) * this.z + this.viewW / 2, (wy - this.y) * this.z + this.viewH / 2];
  }

  /** Slot id of the creature or person the camera follows (-1 none); any pan lets go. */
  following = -1;

  panBy(dxScreen: number, dyScreen: number) {
    this.following = -1;
    this.x -= dxScreen / this.z;
    this.y -= dyScreen / this.z;
    this.clamp();
  }

  /** Zoom by factor keeping the world point under (sx, sy) fixed on screen. */
  zoomAt(factor: number, sx: number, sy: number) {
    const [wx, wy] = this.screenToWorld(sx, sy);
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom * factor));
    this.x = wx - (sx - this.viewW / 2) / this.z;
    this.y = wy - (sy - this.viewH / 2) / this.z;
    this.clamp();
  }

  /** Pending eased zoom (wheel and keys): remaining log-factor and the screen anchor. */
  private pendingLog = 0;
  private anchor: [number, number] = [0, 0];

  /** Zoom smoothly toward zoom×factor over a few frames, anchored at (sx, sy). */
  zoomSmooth(factor: number, sx: number, sy: number) {
    this.pendingLog += Math.log(factor);
    this.anchor = [sx, sy];
  }

  /** Advance eased zoom; call once per frame. */
  update(dtMs: number) {
    if (Math.abs(this.pendingLog) < 1e-4) {
      this.pendingLog = 0;
      return;
    }
    const k = 1 - Math.exp(-Math.min(100, dtMs) / 70);
    const step = this.pendingLog * k;
    this.pendingLog -= step;
    this.zoomAt(Math.exp(step), this.anchor[0], this.anchor[1]);
    // Hitting a zoom limit ends the ease.
    if (this.zoom <= this.minZoom || this.zoom >= this.maxZoom) this.pendingLog = 0;
  }

  clamp() {
    this.x = Math.min(this.worldPxW, Math.max(0, this.x));
    this.y = Math.min(this.worldPxH, Math.max(0, this.y));
  }
}

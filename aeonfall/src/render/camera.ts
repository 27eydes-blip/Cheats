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
    return [this.x + (sx - this.viewW / 2) / this.zoom, this.y + (sy - this.viewH / 2) / this.zoom];
  }

  worldToScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.x) * this.zoom + this.viewW / 2, (wy - this.y) * this.zoom + this.viewH / 2];
  }

  panBy(dxScreen: number, dyScreen: number) {
    this.x -= dxScreen / this.zoom;
    this.y -= dyScreen / this.zoom;
    this.clamp();
  }

  /** Zoom by factor keeping the world point under (sx, sy) fixed on screen. */
  zoomAt(factor: number, sx: number, sy: number) {
    const [wx, wy] = this.screenToWorld(sx, sy);
    this.zoom = Math.min(this.maxZoom, Math.max(this.minZoom, this.zoom * factor));
    this.x = wx - (sx - this.viewW / 2) / this.zoom;
    this.y = wy - (sy - this.viewH / 2) / this.zoom;
    this.clamp();
  }

  clamp() {
    this.x = Math.min(this.worldPxW, Math.max(0, this.x));
    this.y = Math.min(this.worldPxH, Math.max(0, this.y));
  }
}

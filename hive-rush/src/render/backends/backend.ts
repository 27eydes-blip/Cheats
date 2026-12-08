import type { DisplayList } from '../displaylist';

/** A backend turns display lists into pixels on the frame texture. */
export interface RenderBackend {
  readonly name: string;
  resize(w: number, h: number): void;
  /** Draw lists in order onto a frame cleared to `clearCol`. */
  draw(lists: readonly DisplayList[], clearCol: number): void;
  /** Push the result to the GPU (texture upload); separate so it can be timed. */
  present(): void;
}

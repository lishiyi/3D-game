import type { ThreeEvent } from '@react-three/fiber';

export const MOUSE_TAP_SLOP_PX = 8;
export const TOUCH_TAP_SLOP_PX = 12;
export const MOUSE_DRAG_DEADZONE_PX = 6;
export const TOUCH_DRAG_DEADZONE_PX = 10;

export function getTapSlopForPointer(pointerType?: string): number {
  return pointerType === 'touch' || pointerType === 'pen' ? TOUCH_TAP_SLOP_PX : MOUSE_TAP_SLOP_PX;
}

export function getDragDeadzoneForPointer(pointerType?: string): number {
  return pointerType === 'touch' || pointerType === 'pen'
    ? TOUCH_DRAG_DEADZONE_PX
    : MOUSE_DRAG_DEADZONE_PX;
}

/**
 * Tracks touch/mouse pointer gestures on the 3D canvas container to cleanly
 * separate single-finger taps (< slop) from orbit drags (>= slop) and pinch-zoom.
 */
class PointerGestureTracker {
  private activePointers = new Map<number, { x: number; y: number }>();
  private downPos: { x: number; y: number } | null = null;
  private downPointerType = 'mouse';
  private maxDragDist = 0;
  private maxPointers = 0;
  private lastReleaseWasCleanTap = true;
  private lastReleaseSlop = MOUSE_TAP_SLOP_PX;

  handlePointerDown = (e: PointerEvent) => {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 1) {
      this.downPos = { x: e.clientX, y: e.clientY };
      this.downPointerType = e.pointerType || 'mouse';
      this.maxDragDist = 0;
      this.maxPointers = 1;
      this.lastReleaseWasCleanTap = true;
      this.lastReleaseSlop = getTapSlopForPointer(this.downPointerType);
    } else {
      this.maxPointers = Math.max(this.maxPointers, this.activePointers.size);
      this.lastReleaseWasCleanTap = false;
    }
  };

  handlePointerMove = (e: PointerEvent) => {
    if (!this.activePointers.has(e.pointerId)) return;
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size > 1) {
      this.maxPointers = Math.max(this.maxPointers, this.activePointers.size);
      this.lastReleaseWasCleanTap = false;
      return;
    }
    if (this.downPos) {
      const dist = Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y);
      if (dist > this.maxDragDist) {
        this.maxDragDist = dist;
      }
      if (this.maxDragDist >= getTapSlopForPointer(this.downPointerType)) {
        this.lastReleaseWasCleanTap = false;
      }
    }
  };

  handlePointerUp = (e: PointerEvent) => {
    const slop = getTapSlopForPointer(this.downPointerType);
    this.lastReleaseSlop = slop;
    if (this.downPos && this.activePointers.size === 1) {
      const dist = Math.hypot(e.clientX - this.downPos.x, e.clientY - this.downPos.y);
      const totalDist = Math.max(this.maxDragDist, dist);
      this.lastReleaseWasCleanTap = this.maxPointers === 1 && totalDist < slop;
    } else if (this.maxPointers > 1) {
      this.lastReleaseWasCleanTap = false;
    }
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size === 0) {
      this.downPos = null;
    }
  };

  handlePointerCancel = (e: PointerEvent) => {
    this.activePointers.delete(e.pointerId);
    this.lastReleaseWasCleanTap = false;
    if (this.activePointers.size === 0) {
      this.downPos = null;
    }
  };

  isCleanTap(event: ThreeEvent<MouseEvent>): boolean {
    return event.delta < this.lastReleaseSlop && this.lastReleaseWasCleanTap;
  }

  getActivePointerCount(): number {
    return this.activePointers.size;
  }
}

export const pointerGesture = new PointerGestureTracker();

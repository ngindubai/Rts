import { Container } from 'pixi.js';

const ZOOM_STEPS = [0.5, 1, 2] as const;
const EDGE_MARGIN = 24;
const SCROLL_SPEED = 900; // screen pixels per second at zoom 1

/**
 * Camera over the world container: arrow-key and edge scrolling, middle
 * mouse drag, and three zoom steps on the wheel centred on the cursor.
 */
export class Camera {
  x = 0;
  y = 0;
  zoomIndex = 1;

  edgeScrollEnabled = true;

  private keys = new Set<string>();
  private dragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private mouseX = 0;
  private mouseY = 0;
  private mouseInside = false;

  constructor(
    private readonly stage: Container,
    private readonly canvas: HTMLCanvasElement,
  ) {
    this.bind();
  }

  get zoom(): number {
    return ZOOM_STEPS[this.zoomIndex];
  }

  centreOn(worldX: number, worldY: number): void {
    this.x = worldX;
    this.y = worldY;
  }

  private bind(): void {
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        this.keys.add(e.key);
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key));
    window.addEventListener('blur', () => this.keys.clear());

    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 1) {
        this.dragging = true;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        e.preventDefault();
      }
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 1) this.dragging = false;
    });
    window.addEventListener('pointermove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this.mouseInside = true;
      if (this.dragging) {
        this.x -= (e.clientX - this.lastMouseX) / this.zoom;
        this.y -= (e.clientY - this.lastMouseY) / this.zoom;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      }
    });
    document.addEventListener('mouseleave', () => {
      this.mouseInside = false;
    });

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const before = this.screenToWorld(e.clientX, e.clientY);
        this.zoomIndex = Math.max(0, Math.min(ZOOM_STEPS.length - 1, this.zoomIndex + (e.deltaY < 0 ? 1 : -1)));
        const after = this.screenToWorld(e.clientX, e.clientY);
        this.x += before.x - after.x;
        this.y += before.y - after.y;
      },
      { passive: false },
    );
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return {
      x: (sx - window.innerWidth / 2) / this.zoom + this.x,
      y: (sy - window.innerHeight / 2) / this.zoom + this.y,
    };
  }

  update(dtSeconds: number): void {
    const speed = (SCROLL_SPEED / this.zoom) * dtSeconds;
    if (this.keys.has('ArrowUp')) this.y -= speed;
    if (this.keys.has('ArrowDown')) this.y += speed;
    if (this.keys.has('ArrowLeft')) this.x -= speed;
    if (this.keys.has('ArrowRight')) this.x += speed;

    if (this.edgeScrollEnabled && this.mouseInside && !this.dragging) {
      if (this.mouseX < EDGE_MARGIN) this.x -= speed;
      else if (this.mouseX > window.innerWidth - EDGE_MARGIN) this.x += speed;
      if (this.mouseY < EDGE_MARGIN) this.y -= speed;
      else if (this.mouseY > window.innerHeight - EDGE_MARGIN) this.y += speed;
    }

    this.stage.scale.set(this.zoom);
    this.stage.position.set(window.innerWidth / 2 - this.x * this.zoom, window.innerHeight / 2 - this.y * this.zoom);
  }
}

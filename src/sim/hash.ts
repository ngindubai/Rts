/**
 * FNV-1a 32-bit hashing over byte streams, used for the determinism
 * replay test and save verification. Pure integer maths, so stable
 * across platforms.
 */

export class StateHasher {
  private h = 0x811c9dc5;

  private mix(byte: number): void {
    this.h ^= byte & 0xff;
    this.h = Math.imul(this.h, 0x01000193) >>> 0;
  }

  u8(v: number): this {
    this.mix(v);
    return this;
  }

  u32(v: number): this {
    this.mix(v);
    this.mix(v >>> 8);
    this.mix(v >>> 16);
    this.mix(v >>> 24);
    return this;
  }

  f32(v: number): this {
    scratchF32[0] = v;
    this.u32(scratchU32[0]);
    return this;
  }

  bytes(arr: Uint8Array): this {
    for (let i = 0; i < arr.length; i++) this.mix(arr[i]);
    return this;
  }

  u16Array(arr: Uint16Array): this {
    for (let i = 0; i < arr.length; i++) {
      this.mix(arr[i]);
      this.mix(arr[i] >>> 8);
    }
    return this;
  }

  f32Array(arr: Float32Array): this {
    const view = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    return this.bytes(view);
  }

  get value(): number {
    return this.h >>> 0;
  }
}

const scratchF32 = new Float32Array(1);
const scratchU32 = new Uint32Array(scratchF32.buffer);

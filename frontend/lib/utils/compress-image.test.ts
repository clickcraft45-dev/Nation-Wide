import { describe, expect, it, vi } from "vitest";
import { decodeForCompression, fitWithin, MAX_IMAGE_EDGE_PX } from "./compress-image";

const MB = 1024 * 1024;
const photo = (bytes: number) => new File([new Uint8Array(bytes)], "IMG_0001.jpg", { type: "image/jpeg" });
const bitmap = {} as ImageBitmap;

describe("decodeForCompression", () => {
  it("decodes an ordinary photo at full size", async () => {
    const decode = vi.fn().mockResolvedValue(bitmap);
    expect(await decodeForCompression(photo(4 * MB), decode)).toBe(bitmap);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(decode.mock.calls[0][1]).not.toHaveProperty("resizeWidth");
  });

  it("falls back to a scaled decode when the full-size one fails", async () => {
    const decode = vi.fn().mockRejectedValueOnce(new Error("out of memory")).mockResolvedValue(bitmap);
    expect(await decodeForCompression(photo(4 * MB), decode)).toBe(bitmap);
    expect(decode.mock.calls[1][1]).toMatchObject({ resizeWidth: MAX_IMAGE_EDGE_PX });
  });

  it("decodes a 200 MP shot scaled from the start", async () => {
    const decode = vi.fn().mockResolvedValue(bitmap);
    expect(await decodeForCompression(photo(35 * MB), decode)).toBe(bitmap);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(decode.mock.calls[0][1]).toMatchObject({ resizeWidth: MAX_IMAGE_EDGE_PX });
  });

  it("gives up when the browser cannot decode it at all", async () => {
    const decode = vi.fn().mockRejectedValue(new Error("unsupported"));
    expect(await decodeForCompression(photo(35 * MB), decode)).toBeNull();
    expect(decode).toHaveBeenCalledTimes(2);
  });
});

describe("fitWithin", () => {
  it("scales a 12 MP phone photo down to a 2000 px long edge", () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 1500, height: 2000 });
  });

  it("never enlarges a photo that is already small", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

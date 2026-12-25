import { describe, expect, it } from "vitest";
import { formatBytes, formatDuration, orientationOf } from "./format";

describe("format helpers", () => {
  it("formats durations", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(7400)).toBe("0:07");
    expect(formatDuration(65_000)).toBe("1:05");
    expect(formatDuration(3_723_000)).toBe("1:02:03");
  });
  it("names orientations", () => {
    expect(orientationOf(1080, 1920)).toBe("Portrait");
    expect(orientationOf(1920, 1080)).toBe("Landscape");
    expect(orientationOf(1000, 1010)).toBe("Square");
    expect(orientationOf(0, 0)).toBe("Square");
  });
  it("formats sizes", () => {
    expect(formatBytes(500)).toBe("1 KB");
    expect(formatBytes(820 * 1024)).toBe("820 KB");
    expect(formatBytes(13_000_000)).toBe("12.4 MB");
  });
});

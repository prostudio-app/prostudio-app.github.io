// Colour grader: draws a video element or VideoFrame through one colour-grading shader.
// WebGPU when the device has it, WebGL2 otherwise; both backends use the same maths,
// so a look is identical in the live preview and in the exported file.

export interface GradeSettings { exposure: number; contrast: number; saturation: number; warmth: number; tint: number; fade: number; vignette: number }
export type GradeKey = keyof GradeSettings;
export const DEFAULTS: Readonly<GradeSettings> = Object.freeze({ exposure: 0, contrast: 0, saturation: 0, warmth: 0, tint: 0, fade: 0, vignette: 0 });

/** A source the GPU can draw: a playing video, a decoded frame, a picture or a canvas. */
export type FrameSource = HTMLVideoElement | VideoFrame | ImageBitmap | HTMLCanvasElement | OffscreenCanvas;
export interface Grader { readonly name: string; render(source: FrameSource, settings: Partial<GradeSettings>): void; destroy(): void }

export const PRESETS: Readonly<Record<string, Partial<GradeSettings>>> = Object.freeze({
  Original: {},
  Golden: { exposure: 0.1, contrast: 0.12, saturation: 0.15, warmth: 0.55, vignette: 0.25 },
  Cinema: { contrast: 0.25, saturation: -0.1, warmth: 0.15, tint: -0.1, fade: 0.15, vignette: 0.45 },
  Crisp: { exposure: 0.05, contrast: 0.3, saturation: 0.3 },
  Arctic: { exposure: 0.1, contrast: 0.1, saturation: -0.15, warmth: -0.5, tint: 0.05 },
  Film: { contrast: -0.1, saturation: -0.2, warmth: 0.2, fade: 0.45, vignette: 0.3 },
  Mono: { contrast: 0.25, saturation: -1, vignette: 0.35 },
});

// Slider ranges shown in the UI: [min, max] per setting.
export const RANGES: Readonly<Record<GradeKey, readonly [number, number]>> = Object.freeze({
  exposure: [-1, 1], contrast: [-0.6, 0.6], saturation: [-1, 1], warmth: [-1, 1], tint: [-1, 1], fade: [0, 1], vignette: [0, 1],
});

const toArray = (s: Partial<GradeSettings>) => {
  const v = { ...DEFAULTS, ...s };
  return new Float32Array([v.exposure, v.contrast, v.saturation, v.warmth, v.tint, v.fade, v.vignette, 0]);
};

// ---- shared colour maths, written once per shading language -------------------------
// the texture binding has two forms: a zero-copy external texture (fast path) or a plain
// 2D texture the frame is copied into (works on every WebGPU device)
const wgsl = (external: boolean) => /* wgsl */ `
struct U { a: vec4f, b: vec4f };
@group(0) @binding(0) var samp: sampler;
@group(0) @binding(1) var tex: ${external ? "texture_external" : "texture_2d<f32>"};
@group(0) @binding(2) var<uniform> u: U;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VO {
  var p = array<vec2f, 3>(vec2f(-1.0, -3.0), vec2f(-1.0, 1.0), vec2f(3.0, 1.0));
  var o: VO;
  o.pos = vec4f(p[i], 0.0, 1.0);
  o.uv = vec2f((p[i].x + 1.0) * 0.5, (1.0 - p[i].y) * 0.5);
  return o;
}
@fragment fn fs(v: VO) -> @location(0) vec4f {
  var c = ${external ? "textureSampleBaseClampToEdge(tex, samp, v.uv)" : "textureSampleLevel(tex, samp, v.uv, 0.0)"}.rgb;
  c = c * exp2(u.a.x);
  c = c * vec3f(1.0 + u.a.w * 0.12, 1.0 + u.b.x * 0.06, 1.0 - u.a.w * 0.12);
  c = (c - 0.5) * (1.0 + u.a.y) + 0.5;
  let l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
  c = mix(vec3f(l), c, 1.0 + u.a.z);
  c = c * (1.0 - u.b.y * 0.22) + u.b.y * 0.09;
  let d = distance(v.uv, vec2f(0.5));
  c = c * (1.0 - u.b.z * smoothstep(0.3, 0.85, d));
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)), 1.0);
}`;

const GLSL_VS = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  uv = vec2((p.x + 1.0) * 0.5, (1.0 - p.y) * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
const GLSL_FS = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D tex;
uniform vec4 ua;
uniform vec4 ub;
out vec4 outColor;
void main() {
  vec3 c = texture(tex, uv).rgb;
  c = c * exp2(ua.x);
  c = c * vec3(1.0 + ua.w * 0.12, 1.0 + ub.x * 0.06, 1.0 - ua.w * 0.12);
  c = (c - 0.5) * (1.0 + ua.y) + 0.5;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.0 + ua.z);
  c = c * (1.0 - ub.y * 0.22) + ub.y * 0.09;
  float d = distance(uv, vec2(0.5));
  c = c * (1.0 - ub.z * smoothstep(0.3, 0.85, d));
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

// ---- WebGPU backend --------------------------------------------------------------------
// one GPU device for the whole app: asking for a new one each time can fail on some devices
let devicePromise: Promise<GPUDevice | null> | null = null;
function getDevice(): Promise<GPUDevice | null> {
  if (!devicePromise) {
    devicePromise = (async () => {
      if (!navigator.gpu) return null;
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) return null;
      const device = await adapter.requestDevice();
      device.lost.then(() => { devicePromise = null; });
      return device;
    })().catch(() => { devicePromise = null; return null; });
  }
  return devicePromise;
}

async function makeWebGPU(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Grader | null> {
  const device = await getDevice();
  if (!device) return null;
  const ctx = canvas.getContext("webgpu");
  if (!ctx) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: "opaque" });
  const makePipeline = (external: boolean) => {
    const module = device.createShaderModule({ code: wgsl(external) });
    return device.createRenderPipeline({
      layout: "auto",
      vertex: { module, entryPoint: "vs" },
      fragment: { module, entryPoint: "fs", targets: [{ format }] },
      primitive: { topology: "triangle-list" },
    });
  };
  const pipelines = { ext: makePipeline(true), copy: makePipeline(false) };
  const sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" });
  const ubuf = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let useExternal = true;
  let copyTex: GPUTexture | null = null;
  const sizeOf = (src: FrameSource): [number, number] => {
    if (src instanceof VideoFrame) return [src.displayWidth, src.displayHeight];
    if (typeof HTMLVideoElement !== "undefined" && src instanceof HTMLVideoElement) return [src.videoWidth, src.videoHeight];
    return [(src as ImageBitmap).width, (src as ImageBitmap).height];
  };

  const bindFor = (source: FrameSource): [GPURenderPipeline, GPUExternalTexture | GPUTextureView] => {
    if (useExternal) {
      try {
        const ext = device.importExternalTexture({ source: source as HTMLVideoElement | VideoFrame });
        return [pipelines.ext, ext];
      } catch (e) {
        useExternal = false; // this device can't share video frames with the GPU: copy them from now on
        console.info("WebGPU: switching to copy mode:", (e as Error).message);
      }
    }
    const [w, h] = sizeOf(source);
    if (!w || !h) throw new Error("frame not ready");
    if (!copyTex || copyTex.width !== w || copyTex.height !== h) {
      copyTex?.destroy();
      copyTex = device.createTexture({ size: [w, h], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    }
    device.queue.copyExternalImageToTexture({ source }, { texture: copyTex }, [w, h]);
    return [pipelines.copy, copyTex.createView()];
  };

  return {
    get name() { return useExternal ? "WebGPU" : "WebGPU (copy)"; },
    render(source: FrameSource, settings: Partial<GradeSettings>) {
      device.queue.writeBuffer(ubuf, 0, toArray(settings));
      const [pipeline, texRes] = bindFor(source);
      const bind = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: sampler }, { binding: 1, resource: texRes }, { binding: 2, resource: { buffer: ubuf } }],
      });
      const enc = device.createCommandEncoder();
      const pass = enc.beginRenderPass({
        colorAttachments: [{ view: ctx.getCurrentTexture().createView(), loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 1] }],
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bind);
      pass.draw(3);
      pass.end();
      device.queue.submit([enc.finish()]);
    },
    destroy() { copyTex?.destroy(); ctx.unconfigure(); },
  };
}

// Draw a known colour through the backend and read it back. Some devices report WebGPU but
// can't hand its picture to the video encoder; those must use WebGL2 or exports come out black.
async function passesSelfTest(make: (c: OffscreenCanvas) => Promise<Grader | null>): Promise<boolean> {
  const src = new OffscreenCanvas(16, 16);
  const s2d = src.getContext("2d");
  s2d!.fillStyle = "rgb(200,100,50)";
  s2d!.fillRect(0, 0, 16, 16);
  const cv = new OffscreenCanvas(16, 16);
  let g: Grader | null = null;
  try {
    g = await make(cv);
    if (!g) return false;
    g.render(src, DEFAULTS);
    const bmp = cv.transferToImageBitmap();
    const t = new OffscreenCanvas(16, 16).getContext("2d")!;
    t.drawImage(bmp, 0, 0);
    bmp.close();
    const [r, gr, b] = t.getImageData(8, 8, 1, 1).data;
    return Math.abs(r - 200) < 12 && Math.abs(gr - 100) < 12 && Math.abs(b - 50) < 12;
  } catch {
    return false;
  } finally {
    g?.destroy();
  }
}
let webgpuOk: boolean | null = null; // self-test result, cached for the session

// ---- WebGL2 backend --------------------------------------------------------------------
async function makeWebGL2(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<Grader | null> {
  // right after WebGPU work the GPU can refuse a new WebGL2 context for a moment: retry briefly
  let gl: WebGL2RenderingContext | null = null;
  for (let i = 0; i < 8 && !gl; i++) {
    gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, premultipliedAlpha: false }) as WebGL2RenderingContext | null;
    if (!gl) await new Promise((r) => setTimeout(r, 120));
  }
  if (!gl) return null;
  const sh = (type: number, src: string) => {
    const s = gl!.createShader(type)!;
    gl!.shaderSource(s, src);
    gl!.compileShader(s);
    if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(s) ?? "shader error");
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, GLSL_VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, GLSL_FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link error");
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const ua = gl.getUniformLocation(prog, "ua"), ub = gl.getUniformLocation(prog, "ub");
  gl.useProgram(prog);
  gl.uniform1i(gl.getUniformLocation(prog, "tex"), 0);
  gl.bindVertexArray(gl.createVertexArray());
  return {
    name: "WebGL2",
    render(source: FrameSource, settings: Partial<GradeSettings>) {
      const a = toArray(settings);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
      gl.uniform4f(ua, a[0], a[1], a[2], a[3]);
      gl.uniform4f(ub, a[4], a[5], a[6], a[7]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    destroy() { gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}

/**
 * Create a grader on `canvas`. `prefer` = "auto" | "webgpu" | "webgl2".
 * Returns { name, render(source, settings), destroy() } or throws if neither backend works.
 */
export async function createGrader(canvas: HTMLCanvasElement | OffscreenCanvas, prefer: "auto" | "webgpu" | "webgl2" = "auto"): Promise<Grader> {
  if (prefer !== "webgl2") {
    if (webgpuOk === null) webgpuOk = await passesSelfTest(makeWebGPU);
    if (webgpuOk) {
      try {
        const g = await makeWebGPU(canvas);
        if (g) return g;
      } catch (e) {
        console.warn("WebGPU unavailable, falling back to WebGL2:", e);
      }
    } else console.info("WebGPU failed its colour self-test; using WebGL2");
    if (prefer === "webgpu") throw new Error("WebGPU is not usable on this device");
  }
  const g = await makeWebGL2(canvas);
  if (!g) throw new Error("Neither WebGPU nor WebGL2 is available on this device");
  return g;
}

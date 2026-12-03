// Gives the flat frames volume. Each frame is laid on a dense grid with a soft
// depth modelled on the head and torso; the figure turns gently toward the
// cursor and a light follows.

const GRID = 56;
const HEAD_YAW = 0.02; // radians at full cursor travel
const TORSO_YAW = 0.02;
const HEAD_PITCH = 0.05;
const NECK = 0.76; // pivot height, as a fraction of the frame
const CAMERA = 2.4; // camera distance in frame heights
const OVERSCAN = 1.03; // hides the frame edge while it turns

export type Pose = { tx: number; ty: number; helmet: number };

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// Depth toward the viewer as a fraction of frame width. Mirrors depth() in GLSL.
// Kept broad and shallow: local bumps or steep sides make the face squash.
function depth(u: number, v: number, helmet: number) {
  const d = ((u - 0.5) / 0.42) ** 2 + ((v - 0.45) / 0.55) ** 2;
  const head = Math.max(0, 1 - d) * (0.16 + 0.03 * helmet);
  const torso = Math.exp(-(((u - 0.5) / 0.4) ** 2)) * smooth(0.64, 0.9, v) * 0.08;
  return Math.max(head, torso);
}

// Where a frame point (u, v) lands after posing, in the same units.
export function project(u: number, v: number, aspect: number, pose: Pose): [number, number] {
  const headness = 1 - smooth(0.66, 0.86, v);
  const yaw = pose.tx * (TORSO_YAW + HEAD_YAW * headness);
  const pitch = pose.ty * HEAD_PITCH * headness;
  let x = (u - 0.5) * aspect;
  let y = v - NECK;
  let z = depth(u, v, pose.helmet) * aspect;
  [x, z] = [x * Math.cos(yaw) + z * Math.sin(yaw), z * Math.cos(yaw) - x * Math.sin(yaw)];
  [y, z] = [y * Math.cos(pitch) + z * Math.sin(pitch), z * Math.cos(pitch) - y * Math.sin(pitch)];
  const f = (CAMERA / (CAMERA - z)) * OVERSCAN;
  x = x * f + pose.tx * 0.008;
  y = y * f;
  // Overscan grows from the bottom edge, so the suit never lifts off it.
  y += (1 - NECK) * (1 - OVERSCAN) + 0.006;
  return [x / aspect + 0.5, y + NECK];
}

const VERTEX = `
attribute vec2 uv;
uniform vec4 place;   // x, width, height of the frame in canvas px; frame aspect
uniform vec2 canvas;
uniform vec3 pose;    // tx, ty, helmet
varying vec2 vUv;
varying float vShade;

float depth(vec2 p) {
  vec2 e = (p - vec2(0.5, 0.45)) / vec2(0.42, 0.55);
  float head = max(0.0, 1.0 - dot(e, e)) * (0.16 + 0.03 * pose.z);
  float tx = (p.x - 0.5) / 0.4;
  float torso = exp(-tx * tx) * smoothstep(0.64, 0.9, p.y) * 0.08;
  return max(head, torso);
}
void main() {
  float aspect = place.w;
  float headness = 1.0 - smoothstep(0.66, 0.86, uv.y);
  float yaw = pose.x * (${TORSO_YAW} + ${HEAD_YAW} * headness);
  float pitch = pose.y * ${HEAD_PITCH} * headness;
  float d = depth(uv);
  vec3 p = vec3((uv.x - 0.5) * aspect, uv.y - ${NECK}, d * aspect);
  p.xz = vec2(p.x * cos(yaw) + p.z * sin(yaw), p.z * cos(yaw) - p.x * sin(yaw));
  p.yz = vec2(p.y * cos(pitch) + p.z * sin(pitch), p.z * cos(pitch) - p.y * sin(pitch));
  float f = ${CAMERA} / (${CAMERA} - p.z) * ${OVERSCAN};
  vec2 q = p.xy * f;
  q.x += pose.x * 0.008;
  q.y += (1.0 - ${NECK}) * (1.0 - ${OVERSCAN}) + 0.006;
  vec2 out_uv = vec2(q.x / aspect + 0.5, q.y + ${NECK});
  vec2 px = vec2(place.x + out_uv.x * place.y, out_uv.y * place.z);
  gl_Position = vec4(px.x / canvas.x * 2.0 - 1.0, 1.0 - px.y / canvas.y * 2.0, 0.0, 1.0);

  // A key light that travels with the cursor, relative to a frontal one.
  float s = 0.012;
  vec3 n = normalize(vec3(
    -(depth(uv + vec2(s, 0.0)) - depth(uv - vec2(s, 0.0))) / (2.0 * s),
    -(depth(uv + vec2(0.0, s)) - depth(uv - vec2(0.0, s))) / (2.0 * s),
    1.4));
  vec3 light = normalize(vec3(pose.x * 1.1, pose.y * 0.6, 1.0));
  vShade = 1.0 + clamp((dot(n, light) - n.z) * 0.22, -0.12, 0.1);
  vUv = uv;
}`;

const FRAGMENT = `
precision mediump float;
uniform sampler2D map;
uniform sampler2D face;
uniform sampler2D brush;
uniform vec3 align;    // face offset x, y and scale
uniform float erase;
varying vec2 vUv;
varying float vShade;
void main() {
  vec4 c = texture2D(map, vUv);
  // The eraser: crossfade to the bare face wherever the brush mask is painted.
  if (erase > 0.5) {
    // Five taps smooth the steps of the small mask into a soft edge.
    vec2 o = vec2(0.008, 0.008);
    float m = (texture2D(brush, vUv).a * 2.0 + texture2D(brush, vUv + o).a + texture2D(brush, vUv - o).a
      + texture2D(brush, vUv + vec2(o.x, -o.y)).a + texture2D(brush, vUv - vec2(o.x, -o.y)).a) / 6.0;
    if (m > 0.0) c = mix(c, texture2D(face, (vUv - align.xy) / align.z), m);
  }
  gl_FragColor = vec4(min(c.rgb * vShade, vec3(c.a)), c.a);
}`;

export function createHead3d(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false, powerPreference: "high-performance" });
  if (!gl) return null;

  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);

  const points: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) points.push(i / GRID, j / GRID);
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const a = j * (GRID + 1) + i;
      const b = a + GRID + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(index), gl.STATIC_DRAW);
  const uv = gl.getAttribLocation(program, "uv");
  gl.enableVertexAttribArray(uv);
  gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 0, 0);

  // One texture per unit: the frame, the bare face and the brush mask.
  ["map", "face", "brush"].forEach((name, unit) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [key, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]) gl.texParameteri(gl.TEXTURE_2D, key, value);
    gl.uniform1i(gl.getUniformLocation(program, name), unit);
  });
  const put = (unit: number, source: TexImageSource) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  };
  // For canvases; ImageBitmaps must be premultiplied when they are created.
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const uPlace = gl.getUniformLocation(program, "place");
  const uCanvas = gl.getUniformLocation(program, "canvas");
  const uPose = gl.getUniformLocation(program, "pose");
  const uAlign = gl.getUniformLocation(program, "align");
  const uErase = gl.getUniformLocation(program, "erase");

  return {
    frame: (bitmap: ImageBitmap) => put(0, bitmap),
    face: (bitmap: ImageBitmap) => put(1, bitmap),
    brush(mask: HTMLCanvasElement | null, align?: { x: number; y: number; scale: number }) {
      gl.uniform1f(uErase, mask ? 1 : 0);
      if (!mask || !align) return;
      put(2, mask);
      gl.uniform3f(uAlign, align.x, align.y, align.scale);
    },
    render(x: number, w: number, h: number, aspect: number, pose: Pose) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform4f(uPlace, x, w, h, aspect);
      gl.uniform2f(uCanvas, canvas.width, canvas.height);
      gl.uniform3f(uPose, pose.tx, pose.ty, pose.helmet);
      gl.drawElements(gl.TRIANGLES, index.length, gl.UNSIGNED_SHORT, 0);
    },
  };
}

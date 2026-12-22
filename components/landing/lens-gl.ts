import { TALL } from "./invoice";

/*
 * The lens, traced on the graphics card. For each pixel of glass a ray goes
 * down through a domed top and a flat foot, bends at both by Snell's law and
 * lands on the page below; the colour there is what you see. Red, green and
 * blue bend by slightly different amounts, as in real glass. Round it, a
 * brass ring; under it, the shadow it throws and the light it gathers.
 */

const VERTEX = `attribute vec2 a; varying vec2 v; void main(){ v = a*.5+.5; gl_Position = vec4(a,0.,1.); }`;

const FRAGMENT = `
precision highp float;
varying vec2 v;
uniform sampler2D from, to;
uniform float blend, radius, pixel, lift;
uniform vec2 centre, origin, size;
const vec2 PAGE = vec2(100., ${TALL}.);
const float GLASS = .932, SAG = .17, GAP = .26;
const vec3 LAMP = vec3(-.50, -.60, .62);

vec4 page(vec2 at, float turned) {
  vec2 uv = at / PAGE;
  vec2 d = min(at, PAGE - at);
  float in_ = clamp(min(d.x, d.y) / (pixel * 1.4) + .5, 0., 1.);
  return vec4(mix(texture2D(from, uv).rgb, texture2D(to, uv).rgb, turned), in_);
}

/* Where a ray through the glass at q (1 at the rim) meets the page. */
vec2 through(vec2 q, vec3 n, float top, float ior) {
  vec3 d = refract(vec3(0., 0., -1.), n, 1. / ior);
  q += d.xy / max(-d.z, .2) * top;
  vec3 e = refract(d, vec3(0., 0., 1.), ior);
  if (e.z > -.05) return q * .5;
  return q + e.xy / -e.z * GAP;
}

void main() {
  vec2 at = origin + vec2(v.x, 1. - v.y) * size;
  vec2 p = (at - centre) / radius;
  float r = length(p), aa = pixel / radius;
  vec4 outp = vec4(0.);

  /* The shadow, thrown to the lower right, and the light gathered in it. */
  /* Off the page, the shadow slides away from the lamp, spreads and pales. */
  vec2 off = vec2(.13, .20) * (1. + lift * 1.15);
  float soft = lift * .16;
  float dark = (.42 - .13 * lift) * smoothstep(1.20 + soft, .78 - soft, length(p - off)) + .26 * (1. - lift * .8) * smoothstep(1.05, .97, length(p - off * .22));
  /* A crescent, brightest straight away from the lamp, fading along the rim and outwards. */
  float round = length(p - off * .8);
  float hot = smoothstep(.55, 1., dot(normalize(p + 1e-4), normalize(off))) * smoothstep(1.30, .92, round) * .62;
  vec3 thrown = mix(vec3(.09, .085, .20), vec3(1., .94, .80), hot);
  outp = vec4(thrown, 1.) * clamp(dark * (1. - hot * .72), 0., 1.);

  if (r < 1. + aa) {
    /* Seen through the glass, the shadow under it is lit by what the glass gathers. */
    outp *= mix(1., .22, smoothstep(1., .9, r));
    vec4 body = vec4(0.);
    float g = r / GLASS;
    if (g < 1.03) {
      g = min(g, .9995);
      vec2 q = normalize(p + 1e-5) * g;
      float R = (1. + SAG * SAG) / (2. * SAG);
      float up = sqrt(R * R - g * g);
      vec3 n = vec3(q, up) / R;
      /* The dome turns down into a small bevel where the ring holds it. */
      float bevel = smoothstep(.955, 1., g);
      n = normalize(vec3(n.xy * (1. + bevel * bevel * .55), n.z));
      float top = .05 + up - (R - SAG);
      vec2 a = through(q, n, top, 1.496), b = through(q, n, top, 1.505), c = through(q, n, top, 1.516);
      float k = radius * GLASS;
      /* A spell crosses the glass as one edge of light: the page before it, the page after it. */
      float along = dot(q, normalize(vec2(.86, .5))), at_ = mix(-1.15, 1.15, blend);
      float turned = smoothstep(aa * 1.5, -aa * 1.5, along - at_);
      vec4 A = page(centre + a * k, turned), B = page(centre + b * k, turned), C = page(centre + c * k, turned);
      vec3 seen = vec3(A.r, B.g, C.b);
      /* Out at the rim there is only clear glass, so no word is ever bent into scribble. */
      seen = mix(seen, vec3(.985), smoothstep(.845, .945, g));
      float beam = exp(-pow((along - at_) / .035, 2.)) + .35 * exp(-pow((along - at_) / .13, 2.));
      seen = mix(seen, vec3(1., .88, .58), clamp(beam, 0., 1.) * step(.001, blend) * step(blend, .999));
      /* Glass takes a little light, more where it is steep, and has a trace of green at the rim. */
      seen *= mix(vec3(.985, .99, .99), vec3(.70, .78, .80), pow(g, 9.));
      seen *= 1. - .10 * smoothstep(.35, -1., dot(normalize(q + 1e-4), normalize(LAMP.xy)) * -g);
      float solid = B.a;
      body = vec4(seen * solid + vec3(.80, .86, 1.) * .13 * (1. - solid), solid + .13 * (1. - solid));

      vec3 lamp = normalize(LAMP);
      float fres = .04 + .96 * pow(1. - max(n.z, 0.), 5.);
      /* The room's one lamp, as a curved streak along the shoulder of the glass that faces it. */
      float round_ = dot(normalize(q + 1e-4), normalize(lamp.xy));
      float shine = .50 * exp(-pow((g - .80) / .055, 2.)) * smoothstep(.72, .99, round_) + .16 * exp(-pow((g - .87) / .03, 2.)) * smoothstep(.60, .95, -round_) + fres * .8;
      shine = clamp(shine, 0., 1.);
      body = body * (1. - shine) + vec4(1., .995, .98, 1.) * shine;
      /* The ring's own shadow on the glass, deeper on the side nearest the lamp. */
      float lee = .5 - .5 * dot(p / max(r, 1e-4), normalize(LAMP.xy)) ;
      body.rgb *= 1. - (.55 - .30 * lee) * smoothstep(.945, 1., g) - .22 * (1. - lee) * smoothstep(.86, 1., g);
    }
    /* The brass ring: a half-round section, polished. */
    float s = clamp((r - GLASS) / (1. - GLASS) * 2. - 1., -1., 1.);
    vec3 n = vec3(p / max(r, 1e-4) * s, sqrt(max(0., 1. - s * s)));
    vec3 m = reflect(vec3(0., 0., -1.), n);
    vec3 lamp = normalize(LAMP);
    float l = dot(m, lamp);
    vec3 brass = mix(vec3(.30, .165, .035), vec3(.86, .60, .22), smoothstep(-.75, .45, l));
    brass = mix(brass, vec3(1., .86, .56), smoothstep(.35, .92, l));
    brass += vec3(1., .96, .86) * smoothstep(.955, .985, l) * .8;
    /* It mirrors the white page along its lower edges. */
    brass += vec3(.42, .36, .26) * smoothstep(.55, .98, -m.z) * .35 + vec3(.10, .12, .34) * smoothstep(.1, .8, m.y) * .5;
    float ring = smoothstep(GLASS - aa * 1.2, GLASS + aa * .4, r);
    body = mix(body, vec4(brass, 1.), ring);
    float edge = smoothstep(1. + aa * .5, 1. - aa * .8, r);
    outp = body * edge + outp * (1. - body.a * edge);
  }
  gl_FragColor = outp;
}`;

export interface Lens {
  /** Match the canvas to its box. */
  resize(): void;
  /** A new picture under the glass; the old one fades out as `blend` goes to 1. */
  show(picture: HTMLCanvasElement): void;
  /** Replace the current picture in place (the signature being written). */
  update(picture: HTMLCanvasElement): void;
  /** `size` is how grown the lens is and `lift` how far it is off the page, each 0 to 1. */
  draw(centre: [number, number], blend: number, size?: number, lift?: number): void;
  end(): void;
}

/**
 * Sets the lens up on `canvas`, which covers `origin` to `origin + size` in
 * sheet units. Null where WebGL isn't there: the caller keeps its plain lens.
 */
export function createLens(canvas: HTMLCanvasElement, origin: [number, number], size: [number, number], radius: number): Lens | null {
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" });
  if (!gl) return null;
  const compile = (type: number, source: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram()!;
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (process.env.NODE_ENV !== "production") console.error(gl.getShaderInfoLog(gl.getAttachedShaders(program)![1]) || gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(program, "a");
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const u = (name: string) => gl.getUniformLocation(program, name);
  const at = { blend: u("blend"), centre: u("centre"), pixel: u("pixel"), radius: u("radius"), lift: u("lift") };
  gl.uniform1i(u("from"), 0);
  gl.uniform1i(u("to"), 1);
  gl.uniform2f(u("origin"), ...origin);
  gl.uniform2f(u("size"), ...size);

  const pictures = [0, 1].map(() => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    return t;
  });
  let current = 0;
  let first = true;
  const fill = (i: number, picture: HTMLCanvasElement) => {
    gl.bindTexture(gl.TEXTURE_2D, pictures[i]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  };

  return {
    resize() {
      const box = canvas.getBoundingClientRect();
      const dense = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.max(1, Math.round(box.width * dense));
      canvas.height = Math.max(1, Math.round(box.height * dense));
      gl.viewport(0, 0, canvas.width, canvas.height);
    },
    show(picture) {
      current = 1 - current;
      fill(current, picture);
      if (first) fill(1 - current, picture);
      first = false;
    },
    update(picture) {
      fill(current, picture);
    },
    draw(centre, blend, grown = 1, lift = 0) {
      gl.uniform1f(at.lift, lift);
      // Nearer the eye, so a touch larger.
      gl.uniform1f(at.radius, radius * Math.max(0.02, grown) * (1 + 0.045 * lift));
      const scale = canvas.width / size[0];
      gl.uniform1f(at.pixel, 1 / scale);
      gl.uniform2f(at.centre, ...centre);
      gl.uniform1f(at.blend, blend);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, pictures[1 - current]);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, pictures[current]);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      // Only the square round the lens and its shadow is worked out.
      const r = radius * 1.75;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(
        Math.floor((centre[0] - origin[0] - r) * scale),
        Math.floor(canvas.height - (centre[1] - origin[1] + r) * scale),
        Math.ceil(2 * r * scale),
        Math.ceil(2 * r * scale)
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    end() {
      // The canvas may be set up again (React runs effects twice in development), so its context is kept.
      pictures.forEach((t) => gl.deleteTexture(t));
      gl.deleteProgram(program);
    },
  };
}

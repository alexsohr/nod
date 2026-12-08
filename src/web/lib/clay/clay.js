// WebGL renderer for the Clay direction: soft 3D toys raymarched from signed
// distance fields. One shared GL context draws every avatar and blits the
// result into each avatar's own 2D canvas, so a page can hold dozens of them.

import { roles, rgb, INK, PAPER } from './palette.js';
import { restPose } from './rig.js';

// How long one character takes to turn into another, in seconds. Quick, so
// picking through characters keeps up with the clicks.
const MORPH = 0.24;

// Characters and pieces carry fixed numbers that the shader branches
// on, so removing an option never renumbers the others.
const CHAR = { blob: 0, bear: 2, dog: 4, frog: 5, robot: 6, floppy: 11, pet: 12, phone: 13, invader: 14, star: 15, duck: 17, mushroom: 19, cloud: 21, bolt: 22, 'crystal-kite': 24, drop: 26, cube: 28, sphere: 29, tv: 32, helmet: 33, computer: 35, bulb: 36, monitor: 38, boombox: 39, rover: 40, handheld: 41, top: 44, unicycle: 45, owl: 47, clover: 48, hexagon: 49, triangle: 50, 'penguin-2': 53, 'floppy-bot': 54, elephant: 55, octopus: 56, hedgehog: 58, 'crystal-scoop-wide': 59, ghost: 60, pebbles: 62, 'ufo-2': 63, 'pixel-heart': 64, 'pixel-skull': 65, 'pixel-cat': 66, 'pixel-slime': 67, 'pixel-rocket': 68, 'pixel-cactus': 69, 'pixel-potion': 70, 'pixel-star': 71, parallelogram: 72, clippy: 73 };
const HEAD = { none: 0, cap: 1, beanie: 2, headphones: 6, headband: 9, pencil: 10, bandana: 12 };
const FACE = { none: 0, glasses: 1, shades: 2, goggles: 10, diamond: 13, cateye: 14 };
const BODY = { none: 0, bowtie: 1 };

const VERT = `#version 300 es
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
out vec4 outColor;

uniform vec2 uRes;
uniform vec3 uView;            // offset.xy, zoom
uniform int uCA, uCB;          // character morph: from, to
uniform float uMorph;
uniform int uHead, uFace, uBody;
uniform vec3 uBase, uShade, uLine, uLight, uOnLine;
uniform mat3 uRot;
uniform vec2 uOffset;          // sideways shake, bob
uniform vec2 uScale;           // body scale: width, height
uniform vec4 uEye;             // look.xy, open left, open right
uniform float uMood, uEyeScale;
uniform vec2 uSway;            // loose parts: trailing swing, outward splay (radians)
uniform float uGround;
uniform float uGhost;            // how far the character fades, leaving only what it wears (accessory tiles)

// Per-character fitting data, blended while one character morphs into another.
struct Kit {
  vec3 eye; float tilt;   // right eye centre, and how far the surface turns away there
  vec2 hat;               // crown height, hat scale
  vec3 shape;             // eye height, slant, size
  vec4 dome;              // round bodies: centre span lo..hi, radius, depth squash
  vec2 slab;              // flat-fronted bodies: 1 if flat, front z
  vec3 box;               // flat-fronted bodies in plan: half width, half depth, corner radius
  vec2 ear;               // half width and height where headphones sit
  float headX;            // sideways offset of the face and hat, for bodies that are not symmetric
  vec3 flags;             // eyes on a dark screen, square eyes, frog
  float taper;            // how much the body widens per unit of height below the eyes (negative: narrows)
  float lean;             // how far the body slides sideways per unit of height, for one that leans
};
float gPx; vec3 gEye; float gEyeTilt; vec2 gHat; vec3 gEyeShape; vec4 gDome; vec2 gSlab; vec3 gBox; vec2 gEar; float gHeadX;
float gVisor; float gSquare; float gFrog; int gGem; float gTaper; float gLean;
// Where the middle of the body is at a given height: off to one side on a body that leans.
float midX(float y){ return gHeadX + gLean * (y + 0.06); }

mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float smax(float a, float b, float k){ return -smin(-a, -b, k); }
vec2 U(vec2 a, vec2 b){ return a.x < b.x ? a : b; }
float aa(float d){ return smoothstep(gPx, -gPx, d); }

float sdCapY(vec3 p, float a, float b, float r){ p.y -= clamp(p.y, a, b); return length(p) - r; }
float sdCap(vec3 p, vec3 a, vec3 b, float r){ vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - r; }
float sdCone(vec3 p, vec3 a, vec3 b, float ra, float rb){ vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - mix(ra, rb, h); }
// A true round cone on the y axis: a ball of radius r1 at the origin and one of
// r2 at height h, joined by a surface tangent to both, so there is no seam where
// the side meets either ball. (sdCone above only blends the radius, which creases.)
float sdRoundCone(vec3 p, float r1, float r2, float h){
  float b = (r1 - r2) / h;
  float a = sqrt(1.0 - b * b);
  vec2 q = vec2(length(p.xz), p.y);
  float k = dot(q, vec2(-b, a));
  if(k < 0.0) return length(q) - r1;
  if(k > a * h) return length(q - vec2(0.0, h)) - r2;
  return dot(q, vec2(a, b)) - r1;
}
float sdEll(vec3 p, vec3 r){ float k0 = length(p / r); float k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-4); }
float sdBox(vec3 p, vec3 b, float r){ vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
float sdCyl(vec3 p, float r, float h, float rd){ vec2 d = abs(vec2(length(p.xz), p.y)) - vec2(r, h) + rd; return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - rd; }
float sdTorY(vec3 p, float R, float r){ return length(vec2(length(p.xz) - R, p.y)) - r; }
float sdTorZ(vec3 p, float R, float r){ return length(vec2(length(p.xy) - R, p.z)) - r; }

float sdRect(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
// A regular hexagon with flat top and bottom; r is the distance from the centre to a flat side.
float sdHex(vec2 p, float r){ const vec3 k = vec3(-0.8660254, 0.5, 0.5773503); p = abs(p); p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy; p -= vec2(clamp(p.x, -k.z * r, k.z * r), r); return length(p) * sign(p.y); }
// An equilateral triangle pointing up, with sides of length 2r, centred on its centroid.
float sdTri(vec2 p, float r){ const float k = 1.7320508; p.x = abs(p.x) - r; p.y = p.y + r / k; if(p.x + k * p.y > 0.0) p = vec2(p.x - k * p.y, -k * p.x - p.y) / 2.0; p.x -= clamp(p.x, -2.0 * r, 0.0); return -length(p) * sign(p.y); }

// The pixel characters: the invader (14) and 64 to 71. Each is built from
// cubes on a grid 11 cells wide and 10 tall, standing on the floor. The cells
// at the edge of the shape are one cube deep and the ones further in are
// three and then five, so the front and back step up toward the middle.
// A row is a set of bits, one per cell from the left; rows run from the floor
// up. PIX is the shape, PIX_2 and PIX_3 the cells at least three and five
// cubes deep, PIX_S the cells painted in the darker shade and PIX_L those
// painted lighter.
/*PIXELS*/
const int[90] PIX = int[90](
  514, 886, 2047, 2047, 2047, 1022, 508, 136, 260, 0,
  32, 112, 248, 508, 1022, 2047, 2047, 2047, 990, 396,
  340, 508, 508, 1022, 1022, 1022, 1022, 1022, 508, 0,
  508, 508, 1022, 1022, 1022, 1022, 1022, 774, 514, 0,
  1022, 2047, 2047, 2047, 2047, 1022, 508, 248, 0, 0,
  626, 886, 1022, 508, 248, 248, 248, 248, 112, 32,
  248, 248, 248, 2040, 1279, 1273, 1273, 249, 248, 248,
  508, 1022, 1022, 1022, 1022, 508, 248, 112, 112, 248,
  514, 910, 990, 508, 508, 1022, 2047, 112, 112, 32);
const int[90] PIX_2 = int[90](
  0, 0, 886, 1022, 1022, 508, 136, 0, 0, 0,
  0, 32, 112, 248, 508, 1022, 1022, 990, 396, 0,
  0, 80, 248, 508, 508, 508, 508, 508, 0, 0,
  248, 248, 508, 508, 508, 508, 260, 0, 0, 0,
  508, 1022, 1022, 1022, 1022, 508, 248, 0, 0, 0,
  32, 32, 372, 248, 112, 112, 112, 112, 32, 0,
  112, 112, 112, 240, 120, 112, 112, 112, 112, 0,
  248, 508, 508, 508, 508, 248, 112, 32, 32, 0,
  0, 0, 396, 216, 248, 508, 112, 32, 32, 0);
const int[90] PIX_3 = int[90](
  0, 0, 0, 372, 508, 248, 0, 0, 0, 0,
  0, 0, 32, 112, 248, 508, 508, 396, 0, 0,
  0, 0, 80, 248, 248, 248, 248, 0, 0, 0,
  112, 112, 248, 248, 248, 0, 0, 0, 0, 0,
  248, 508, 508, 508, 508, 248, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  112, 248, 248, 248, 248, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
const int[90] PIX_S = int[90](
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 32, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 32, 0, 0, 260, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  626, 774, 774, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  508, 1022, 1022, 1022, 0, 0, 0, 0, 0, 248,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
const int[90] PIX_L = int[90](
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 4, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 4, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
/*END PIXELS*/
const vec2 PIX_CELL = vec2(0.123, 0.134);
int pixOf(int c){ return c == 14 ? 0 : (c >= 64 && c <= 71 ? c - 63 : -1); }
ivec2 pixCell(vec2 xy){ return ivec2(floor(vec2(xy.x / PIX_CELL.x + 5.5, (xy.y + 0.62) / PIX_CELL.y))); }
bool pixBit(int row, ivec2 c){ return c.x >= 0 && c.x < 11 && c.y >= 0 && c.y < 10 && ((row >> c.x) & 1) == 1; }
// Distance to the cubes, looking only at the cell under the point and its
// neighbours: further out it gives a safe step rather than a true distance.
float sdPix(int k, vec3 p){
  vec3 b = abs(p - vec3(0.0, 0.05, 0.0)) - vec3(0.6765, 0.67, 0.31);
  float bb = length(max(b, 0.0)) + min(max(b.x, max(b.y, b.z)), 0.0);
  if(bb > 0.14) return bb;
  ivec2 c = pixCell(p.xy);
  float d = 0.12;
  for(int dj = -1; dj <= 1; dj++) for(int di = -1; di <= 1; di++){
    ivec2 n = c + ivec2(di, dj);
    if(n.y < 0 || n.y > 9) continue;
    int row = k * 10 + n.y;
    if(!pixBit(PIX[row], n)) continue;
    float deep = PIX_CELL.x * (pixBit(PIX_3[row], n) ? 2.5 : (pixBit(PIX_2[row], n) ? 1.5 : 0.5));
    vec3 q = abs(vec3(p.xy - vec2((float(n.x) - 5.0) * PIX_CELL.x, -0.553 + float(n.y) * PIX_CELL.y), p.z)) - vec3(PIX_CELL * 0.5, deep);
    d = min(d, length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0));
  }
  return d - 0.015;
}

// The crystals (characters 24 and 59). Each is a stone
// cut from an outline: a flat front that carries the face, a ring of bevels
// down to the outline, and side walls, plus the odd extra cut. A facet is a
// plane, or part of a sphere where the cut is curved.
// GEM_F is a flat facet's outward normal and distance from the centre, or a
// curved facet's sphere centre and radius. GEM_R says which: 0 flat, otherwise
// curved, where the size less 2 is how far the cut faces forward, and below 0
// means the cut is hollow. GEM_T is the facet's tone (above 0 paler, below 0
// deeper). GEM_RANGE is each stone's facets: first, end of walls, end. GEM_K
// is how soft its outline and its cuts are.
/*GEMS*/
const vec4[37] GEM_F = vec4[37](
  vec4(0.9833, -0.1821, 0.0000, 0.5455), vec4(0.9006, 0.4347, 0.0000, 0.4515), vec4(0.5547, 0.8321, 0.0000, 0.5602),
  vec4(-0.8599, 0.5105, 0.0000, 0.5358), vec4(-0.9785, -0.2060, 0.0000, 0.4996), vec4(0.0000, 0.0000, 1.0000, 0.3200),
  vec4(0.6953, -0.1288, 0.7071, 0.4706), vec4(0.6953, -0.1288, -0.7071, 0.4706), vec4(0.6368, 0.3074, 0.7071, 0.3900),
  vec4(0.6368, 0.3074, -0.7071, 0.4041), vec4(0.3513, 0.5269, 0.7740, 0.4631), vec4(0.3922, 0.5883, -0.7071, 0.4810),
  vec4(-0.6080, 0.3610, 0.7071, 0.4637), vec4(-0.6080, 0.3610, -0.7071, 0.4637), vec4(-0.7314, -0.1540, 0.6644, 0.4664),
  vec4(-0.6919, -0.1457, -0.7071, 0.4381), vec4(-0.3994, -0.4993, 0.7689, 0.4657), vec4(0.3999, -0.5199, 0.7548, 0.4687),
  vec4(0.0000, 0.0000, -1.0000, 0.3000), vec4(0.9833, -0.1821, 0.0000, 0.5455), vec4(0.9006, 0.4347, 0.0000, 0.4515),
  vec4(0.5547, 0.8321, 0.0000, 0.5602), vec4(-0.8599, 0.5105, 0.0000, 0.5358), vec4(-0.9785, -0.2060, 0.0000, 0.4996),
  vec4(0.0000, 0.0000, 1.0000, 0.3200), vec4(0.7647, -0.1416, 0.6286, 0.5122), vec4(0.6953, -0.1288, -0.7071, 0.4706),
  vec4(0.6753, 0.3259, 0.6617, 0.4179), vec4(0.6368, 0.3074, -0.7071, 0.4041), vec4(0.3513, 0.5269, 0.7740, 0.4631),
  vec4(0.3922, 0.5883, -0.7071, 0.4810), vec4(0.4908, -0.0392, -0.3288, 1.0678), vec4(-0.6080, 0.3610, -0.7071, 0.4637),
  vec4(-0.7314, -0.1540, 0.6644, 0.5364), vec4(-0.6919, -0.1457, -0.7071, 0.4381), vec4(0.7000, -0.6000, 0.8500, 0.8000),
  vec4(0.0000, 0.0000, -1.0000, 0.3000));
const float[37] GEM_R = float[37](
  0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000,
  0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000,
  0.000, 0.000, 0.000, 2.707, 0.000, 0.000, 0.000, -2.769, 0.000);
const float[37] GEM_T = float[37](
  -1.00, -1.00, -0.29, 0.45, -0.51, 0.00, -1.00, -1.00, -0.39, -1.00, 0.24, -1.00, 0.75, -0.73,
  0.05, -1.00, -0.64, -1.00, -1.00, -1.00, -1.00, -0.29, 0.45, -0.51, 0.00, -1.00, -1.00, -0.39,
  -1.00, 0.24, -1.00, 0.75, -0.73, 0.05, -1.00, -0.75, -1.00);
const ivec3[2] GEM_RANGE = ivec3[2](ivec3(0, 5, 19), ivec3(19, 24, 37));
const vec2[2] GEM_K = vec2[2](vec2(0.004, 0.004), vec2(0.004, 0.004));
/*END GEMS*/
float gemFacet(int i, vec3 p){
  vec4 f = GEM_F[i];
  float R = GEM_R[i];
  if(R == 0.0) return dot(p, f.xyz) - f.w;
  float s = length(p - f.xyz) - f.w;
  return R > 0.0 ? s : -s;  // below 0 the cut is hollow: a scoop
}
// Which stone a character is, or -1.
int gemOf(int c){ return c == 24 ? 0 : (c == 59 ? 1 : -1); }
float sdGem(int v, vec3 p){
  ivec3 r = GEM_RANGE[v];
  float d = -(p.y + 0.62);
  for(int i = r.x; i < r.y; i++) d = smax(d, gemFacet(i, p), GEM_K[v].x);  // walls: how soft the outline is
  for(int i = r.y; i < r.z; i++) d = smax(d, gemFacet(i, p), GEM_K[v].y);  // cuts: how soft the facet edges are
  return d;
}
// Depth of the stone's front at (x, y): the nearest of its forward-facing cuts.
float gemFaceZ(int v, vec2 xy){
  ivec3 r = GEM_RANGE[v];
  float z = 1e3;
  for(int i = r.y; i < r.z; i++){
    vec4 f = GEM_F[i];
    float R = GEM_R[i];
    if(R == 0.0){
      if(f.z > 0.2) z = min(z, (f.w - dot(f.xy, xy)) / f.z);
    } else if(abs(R) > 2.2){
      vec2 o = xy - f.xy;
      float h = f.w * f.w - dot(o, o);
      if(R > 0.0) z = min(z, f.z + sqrt(max(h, 0.0)));
      else if(h > 0.0) z = min(z, f.z - sqrt(h));
    }
  }
  return z;
}
// Each facet carries its own tone, with a crisp line where two facets meet.
float gemTone(int v, vec3 q){
  ivec3 r = GEM_RANGE[v];
  float f1 = -1e3, f2 = -1e3, t1 = 0.0, t2 = 0.0;
  for(int i = r.x; i < r.z; i++){
    float f = gemFacet(i, q);
    if(f > f1){ f2 = f1; t2 = t1; f1 = f; t1 = GEM_T[i]; }
    else if(f > f2){ f2 = f; t2 = GEM_T[i]; }
  }
  return mix(t2, t1, clamp(0.5 + 0.5 * (f1 - f2) / (gPx * 1.2), 0.0, 1.0));
}

// Front surface depth of the body at a given (x, y), used to seat things on it.
float faceZ(vec2 xy){
  if(gGem >= 0) return gemFaceZ(gGem, xy);
  float dy = xy.y - clamp(xy.y, gDome.x, gDome.y);
  float grow = gTaper * (gEye.y - xy.y);  // tapered bodies are wider or narrower away from the eyes
  float R = gDome.z + grow;
  float z = gDome.w * sqrt(max(0.02, R * R - xy.x * xy.x - dy * dy));
  return mix(z, gSlab.y + grow, gSlab.x);
}
// Horizontal distance to the body wall: round for most, boxy for flat-fronted bodies.
float prof(vec2 xz){
  if(gGem >= 0) return sdGem(gGem, vec3(xz.x, -0.15, xz.y));  // faceted: follow the real walls
  float c = length(vec2(xz.x, xz.y / gDome.w)) - (gDome.z - 0.005);
  return mix(c, sdRect(xz, gBox.xy) - gBox.z, gSlab.x);
}

vec3 toLocal(vec3 p){
  vec3 q = p - vec3(uOffset.x, -0.72 + uOffset.y, 0.0);
  q = uRot * q;
  q.y /= uScale.y;
  q.xz /= uScale.x;
  q.y -= 0.62;
  return q;
}

Kit kitFor(int c){
  Kit k = Kit(vec3(0.225, 0.13, 0.531), 0.38, vec2(0.72, 1.0), vec3(1.0, 0.0, 1.0), vec4(-0.10, 0.10, 0.62, 0.92), vec2(0.0, 0.545), vec3(0.40, 0.33, 0.2), vec2(0.615, 0.10), 0.0, vec3(0.0), 0.0, 0.0);
  if(c == 5){ k.eye = vec3(0.32, 0.44, 0.465); k.tilt = 0.25; k.shape = vec3(1.0, 0.0, 1.25); k.hat = vec2(0.58, 0.55); k.dome = vec4(-0.14, -0.04, 0.62, 0.92); k.flags.z = 1.0; }
  else if(c == 6){ k.eye = vec3(0.21, 0.07, 0.548); k.tilt = 0.0; k.hat = vec2(0.70, 1.22); k.slab.x = 1.0; k.flags.x = 1.0; }
  else if(c == 11){ k.eye = vec3(0.21, 0.11, 0.125); k.tilt = 0.0; k.hat = vec2(0.68, 1.0); k.slab = vec2(1.0, 0.125); k.box = vec3(0.55, 0.07, 0.05); k.ear = vec2(0.60, 0.05); }
  else if(c == 12){ k.eye = vec3(0.16, 0.165, 0.412); k.tilt = 0.3; k.hat = vec2(0.74, 0.9); k.dome = vec4(-0.08, 0.26, 0.54, 0.85); k.ear = vec2(0.56, 0.0); k.flags.x = 1.0; }
  else if(c == 13){ k.eye = vec3(0.14, 0.394, 0.225); k.tilt = 0.0; k.hat = vec2(0.76, 0.8); k.slab = vec2(1.0, 0.222); k.box = vec3(0.24, 0.02, 0.2); k.ear = vec2(0.44, 0.40); k.flags.x = 1.0; }
  else if(c == 14){ k.eye = vec3(0.246, 0.117, 0.328); k.tilt = 0.0; k.hat = vec2(0.318, 0.72); k.ear = vec2(0.68, -0.15); k.slab = vec2(1.0, 0.323); k.box = vec3(0.646, 0.292, 0.03); k.flags.y = 1.0; }  // Pixel invader
  else if(c == 15){ k.eye = vec3(0.17, 0.06, 0.235); k.tilt = 0.0; k.hat = vec2(0.66, 0.6); k.slab = vec2(1.0, 0.23); k.box = vec3(0.26, 0.10, 0.13); k.ear = vec2(0.50, 0.17); }
  else if(c == 17){ k.eye = vec3(0.26, 0.37, 0.40); k.tilt = 0.5; k.shape = vec3(1.28, 0.0, 1.2); k.hat = vec2(0.72, 0.85); k.dome = vec4(-0.30, 0.22, 0.57, 0.95); k.ear = vec2(0.50, 0.22); }
  else if(c == 19){ k.eye = vec3(0.17, 0.06, 0.336); k.tilt = 0.46; k.hat = vec2(0.83, 0.6); k.dome = vec4(-0.40, 0.20, 0.375, 1.0); k.ear = vec2(0.34, 0.06); }
  else if(c == 21){ k.eye = vec3(0.17, -0.02, 0.23); k.tilt = 0.0; k.hat = vec2(0.56, 0.66); k.slab = vec2(1.0, 0.23); k.box = vec3(0.57, 0.10, 0.13); k.ear = vec2(0.62, -0.04); k.headX = 0.07; }
  else if(c == 60){ k.eye = vec3(0.225, 0.07, 0.531); k.hat = vec2(0.64, 1.0); k.dome = vec4(-0.30, 0.02, 0.62, 0.92); k.ear = vec2(0.615, 0.02); }  // Ghost
  else if(c == 22){ k.eye = vec3(0.15, 0.07, 0.20); k.tilt = 0.0; k.shape = vec3(1.0, 0.0, 0.9); k.hat = vec2(0.81, 0.5); k.slab = vec2(1.0, 0.20); k.headX = 0.02; k.box = vec3(0.35, 0.11, 0.09); k.ear = vec2(0.44, 0.07); }
  else if(c == 26){ k.eye = vec3(0.20, 0.06, 0.50); k.hat = vec2(0.76, 0.44); k.dome = vec4(-0.06, -0.06, 0.55, 1.0); k.ear = vec2(0.55, 0.12); }
  else if(c == 28){ k.eye = vec3(0.20, -0.02, 0.56); k.tilt = 0.0; k.hat = vec2(0.664, 0.8); k.slab = vec2(1.0, 0.56); k.box = vec3(0.39, 0.39, 0.17); k.ear = vec2(0.585, 0.06); }
  else if(c == 29){ k.eye = vec3(0.215, 0.06, 0.554); k.tilt = 0.37; k.hat = vec2(0.58, 0.97); k.dome = vec4(-0.02, -0.02, 0.60, 1.0); k.ear = vec2(0.595, 0.0); }
  else if(c == 32){ k.eye = vec3(0.19, -0.04, 0.38); k.tilt = 0.0; k.hat = vec2(0.444, 0.8); k.slab = vec2(1.0, 0.38); k.box = vec3(0.46, 0.26, 0.12); k.ear = vec2(0.605, 0.0); k.flags.x = 1.0; }
  else if(c == 33){ k.eye = vec3(0.20, 0.04, 0.519); k.tilt = 0.37; k.hat = vec2(0.54, 0.90); k.dome = vec4(-0.02, -0.02, 0.56, 1.0); k.ear = vec2(0.56, 0.0); k.flags.x = 1.0; }
  else if(c == 35){ k.eye = vec3(0.15, 0.17, 0.36); k.tilt = 0.0; k.hat = vec2(0.667, 0.62); k.slab = vec2(1.0, 0.36); k.box = vec3(0.37, 0.30, 0.06); k.ear = vec2(0.455, 0.26); k.flags.x = 1.0; }
  else if(c == 36){ k.eye = vec3(0.17, 0.17, 0.426); k.tilt = 0.38; k.hat = vec2(0.60, 0.74); k.dome = vec4(0.14, 0.14, 0.46, 1.0); k.ear = vec2(0.46, 0.14); k.flags.x = 1.0; }
  else if(c == 38){ k.eye = vec3(0.18, 0.18, 0.105); k.tilt = 0.0; k.hat = vec2(0.645, 0.56); k.slab = vec2(1.0, 0.10); k.box = vec3(0.50, 0.05, 0.05); k.ear = vec2(0.56, 0.16); k.flags.x = 1.0; }
  else if(c == 39){ k.eye = vec3(0.17, 0.01, 0.205); k.tilt = 0.0; k.shape = vec3(1.0, 0.0, 0.9); k.hat = vec2(0.32, 0.6); k.slab = vec2(1.0, 0.20); k.box = vec3(0.58, 0.14, 0.06); k.ear = vec2(0.66, -0.05); k.flags.x = 1.0; }
  else if(c == 40){ k.eye = vec3(0.16, 0.35, 0.225); k.tilt = 0.0; k.hat = vec2(0.727, 0.62); k.slab = vec2(1.0, 0.22); k.box = vec3(0.32, 0.14, 0.08); k.ear = vec2(0.42, 0.35); k.flags.x = 1.0; }
  else if(c == 41){ k.eye = vec3(0.12, 0.24, 0.155); k.tilt = 0.0; k.shape = vec3(1.0, 0.0, 0.9); k.hat = vec2(0.687, 0.62); k.slab = vec2(1.0, 0.15); k.box = vec3(0.37, 0.10, 0.05); k.ear = vec2(0.44, 0.24); k.flags.x = 1.0; }
  else if(c == 44){ k.eye = vec3(0.18, 0.16, 0.466); k.tilt = 0.37; k.hat = vec2(0.64, 0.81); k.dome = vec4(0.14, 0.14, 0.50, 1.0); k.ear = vec2(0.50, 0.14); k.flags.x = 1.0; k.taper = -0.30; }
  else if(c == 45){ k.eye = vec3(0.16, 0.24, 0.315); k.tilt = 0.0; k.hat = vec2(0.654, 0.7); k.slab = vec2(1.0, 0.31); k.box = vec3(0.275, 0.19, 0.12); k.ear = vec2(0.41, 0.24); k.flags.x = 1.0; k.taper = -0.12; }
  else if(c == 47){ k.shape = vec3(1.0, 0.0, 1.25); }
  else if(c == 48){ k.eye = vec3(0.15, 0.0, 0.225); k.tilt = 0.0; k.hat = vec2(0.60, 0.62); k.slab = vec2(1.0, 0.22); k.box = vec3(0.48, 0.13, 0.09); k.ear = vec2(0.60, 0.22); }
  else if(c == 49){ k.eye = vec3(0.19, 0.0, 0.225); k.tilt = 0.0; k.hat = vec2(0.66, 0.6); k.slab = vec2(1.0, 0.22); k.box = vec3(0.48, 0.13, 0.09); k.ear = vec2(0.66, -0.03); }
  else if(c == 50){ k.eye = vec3(0.18, 0.20, 0.225); k.tilt = 0.0; k.hat = vec2(0.636, 0.8); k.slab = vec2(1.0, 0.22); k.box = vec3(0.43, 0.13, 0.09); k.ear = vec2(0.52, 0.20); k.taper = -0.3; }
  else if(c == 53){ k.eye = vec3(0.13, 0.31, 0.313); k.tilt = 0.39; k.shape = vec3(1.0, 0.0, 0.9); k.hat = vec2(0.62, 0.55); k.dome = vec4(-0.30, 0.28, 0.34, 1.0); k.ear = vec2(0.36, 0.28); k.taper = 0.33; }
  else if(c == 62){ k.eye = vec3(0.18, 0.15, 0.408); k.tilt = 0.40; k.hat = vec2(0.75, 0.54); k.dome = vec4(-0.31, 0.14, 0.52, 0.85); k.ear = vec2(0.47, 0.18); k.headX = 0.03; }  // Pebble stack
  else if(c == 63){ k.eye = vec3(0.19, -0.02, 0.606); k.tilt = 0.28; k.shape = vec3(1.0, 0.0, 0.9); k.hat = vec2(0.40, 0.80); k.dome = vec4(-0.02, -0.02, 0.70, 0.9); k.ear = vec2(0.70, -0.02); k.flags.x = 1.0; }  // UFO 2
  else if(c == 64){ k.eye = vec3(0.246, 0.251, 0.328); k.tilt = 0.0; k.hat = vec2(0.72, 0.80); k.ear = vec2(0.68, 0.25); k.slab = vec2(1.0, 0.323); k.box = vec3(0.400, 0.292, 0.03); k.flags.y = 1.0; }  // Pixel heart
  else if(c == 65){ k.eye = vec3(0.246, 0.117, 0.328); k.tilt = 0.0; k.hat = vec2(0.586, 0.80); k.ear = vec2(0.56, 0.117); k.slab = vec2(1.0, 0.323); k.box = vec3(0.523, 0.292, 0.03); k.flags.y = 1.0; }  // Pixel skull
  else if(c == 66){ k.eye = vec3(0.246, 0.117, 0.205); k.tilt = 0.0; k.hat = vec2(0.318, 0.60); k.ear = vec2(0.56, 0.117); k.slab = vec2(1.0, 0.200); k.box = vec3(0.523, 0.292, 0.03); k.flags.y = 1.0; }  // Pixel cat
  else if(c == 67){ k.eye = vec3(0.246, 0.117, 0.328); k.tilt = 0.0; k.hat = vec2(0.452, 0.62); k.ear = vec2(0.56, 0.117); k.slab = vec2(1.0, 0.323); k.box = vec3(0.646, 0.292, 0.03); k.flags.y = 1.0; }  // Pixel slime
  else if(c == 68){ k.eye = vec3(0.123, 0.117, 0.205); k.tilt = 0.0; k.hat = vec2(0.72, 0.36); k.ear = vec2(0.31, 0.117); k.slab = vec2(1.0, 0.200); k.box = vec3(0.400, 0.170, 0.03); k.flags.y = 1.0; }  // Pixel rocket
  else if(c == 69){ k.eye = vec3(0.123, 0.251, 0.205); k.tilt = 0.0; k.hat = vec2(0.72, 0.54); k.ear = vec2(0.31, 0.251); k.slab = vec2(1.0, 0.200); k.box = vec3(0.646, 0.170, 0.03); k.flags.y = 1.0; }  // Pixel cactus
  else if(c == 70){ k.eye = vec3(0.246, 0.117, 0.205); k.tilt = 0.0; k.hat = vec2(0.72, 0.54); k.ear = vec2(0.44, 0.117); k.slab = vec2(1.0, 0.200); k.box = vec3(0.523, 0.292, 0.03); k.flags.y = 1.0; }  // Pixel potion
  else if(c == 71){ k.eye = vec3(0.246, 0.117, 0.205); k.tilt = 0.0; k.hat = vec2(0.72, 0.36); k.ear = vec2(0.68, 0.251); k.slab = vec2(1.0, 0.200); k.box = vec3(0.400, 0.170, 0.03); k.flags.y = 1.0; }  // Pixel star
  else if(c == 72){ k.eye = vec3(0.20, -0.02, 0.56); k.tilt = 0.0; k.hat = vec2(0.664, 0.8); k.slab = vec2(1.0, 0.56); k.box = vec3(0.36, 0.43, 0.13); k.ear = vec2(0.49, 0.06); k.lean = 0.28; }  // Parallelogram
  else if(c == 73){ k.eye = vec3(0.255, 0.38, 0.195); k.tilt = 0.0; k.shape = vec3(1.0, 0.0, 0.9); k.hat = vec2(0.72, 0.5); k.slab = vec2(1.0, 0.20); k.box = vec3(0.38, 0.01, 0.07); k.ear = vec2(0.42, 0.38); k.headX = 0.095; }  // Clippy
  else if(c == 54){ k.eye = vec3(0.20, -0.17, 0.125); k.tilt = 0.0; k.hat = vec2(0.68, 1.0); k.slab = vec2(1.0, 0.125); k.box = vec3(0.55, 0.07, 0.05); k.ear = vec2(0.60, 0.05); k.flags.x = 1.0; }
  else if(c == 55){ k.eye = vec3(0.243, 0.073, 0.461); k.tilt = 0.45; k.shape = vec3(1.0, 0.0, 0.9); k.hat = vec2(0.586, 0.9); k.dome = vec4(-0.152, 0.028, 0.558, 0.92); k.ear = vec2(0.56, 0.03); }
  else if(c == 56){ k.eye = vec3(0.21, 0.06, 0.446); k.tilt = 0.42; k.hat = vec2(0.66, 0.84); k.dome = vec4(0.16, 0.16, 0.52, 0.96); k.ear = vec2(0.52, 0.14); }
  /*GEM KITS*/
  else if(c == 24){ k.eye = vec3(0.150, 0.080, 0.320); k.tilt = 0.0; k.shape = vec3(1.0, 0.0, 0.95); k.hat = vec2(0.79, 0.60); k.slab = vec2(1.0, 0.320); k.box = vec3(0.36, 0.10, 0.22); k.ear = vec2(0.50, 0.12); k.headX = -0.040; }  // Kite
  else if(c == 59){ k.eye = vec3(0.150, 0.080, 0.320); k.tilt = 0.0; k.shape = vec3(1.0, 0.0, 0.95); k.hat = vec2(0.79, 0.60); k.slab = vec2(1.0, 0.320); k.box = vec3(0.36, 0.10, 0.22); k.ear = vec2(0.50, 0.12); k.headX = -0.050; }  // Scoop
  /*END GEM KITS*/
  return k;
}

// The cloud's outline: a flat-bottomed base with three puffs of different sizes.

// The lightning bolt's outline: two spikes off a wide middle band, the same
// shape turned half a turn about its centre, so it balances on its point.
float sdBolt(vec2 p){
  const vec2[6] v = vec2[6](vec2(0.10, 0.66), vec2(-0.52, -0.07), vec2(-0.03, -0.07), vec2(-0.10, -0.53), vec2(0.52, 0.20), vec2(0.03, 0.20));
  float d = dot(p - v[0], p - v[0]);
  float s = 1.0;
  for(int i = 0, j = 5; i < 6; j = i, i++){
    vec2 e = v[j] - v[i];
    vec2 w = p - v[i];
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= v[i].y, p.y < v[j].y, e.x * w.y > e.y * w.x);
    if(all(c) || all(not(c))) s = -s;
  }
  return s * sqrt(d);
}

// A five-pointed star, point up. rf sets how fat the arms are.
float sdStar5(vec2 p, float r, float rf){
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-0.809016994375, -0.587785252292);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}

// Turns a loose part about its pivot. Works in mirrored (abs x) space: side is
// the sign of the real x, so both ears trail the same way but splay apart.
vec2 loose(vec2 xy, vec2 pivot, float side, float flop){
  return rot(-(uSway.x * side + uSway.y) * flop) * (xy - pivot) + pivot;
}

float gum(vec3 p){
  vec3 q = p; q.z /= 0.92;
  float d = sdCapY(q, -0.10, 0.10, 0.62);
  return smax(d, -(p.y + 0.62), 0.16) * 0.92;
}

float charBody(int c, vec3 p){
  float d;
  vec3 a = vec3(abs(p.x), p.y, p.z);
  float side = p.x < 0.0 ? -1.0 : 1.0;
  if(c == 6){
    d = sdBox(p - vec3(0.0, 0.02, 0.0), vec3(0.40, 0.42, 0.33), 0.20);
  } else if(c == 5){
    vec3 q = p; q.z /= 0.92;
    d = sdCapY(q, -0.14, -0.04, 0.62);
    d = smax(d, -(p.y + 0.62), 0.16) * 0.92;
    d = smin(d, length(a - vec3(0.32, 0.42, 0.22)) - 0.25, 0.05);
  } else if(c == 60){
    // Ghost: a short dome with a deep wave along its hem.
    vec3 q = p; q.z /= 0.92;
    d = sdCapY(q, -0.50, 0.02, 0.62) * 0.92;
    // The wave dies away toward the middle of the underside, and the cut is
    // scaled by its slope so it stays a safe distance to march by.
    float rad = length(p.xz);
    float amp = 0.11 * smoothstep(0.12, 0.50, rad);
    float hem = -0.51 + amp * cos(atan(p.z, p.x) * 6.0);
    float slope = 6.0 * amp / max(rad, 0.12) + 0.45;
    d = smax(d, -(p.y - hem) / sqrt(1.0 + slope * slope), 0.05);
  } else if(c == 11 || c == 54){
    // Floppy disk (and its robot twin, 54): a thin slab with one clipped corner.
    d = sdBox(p - vec3(0.0, 0.03, 0.0), vec3(0.55, 0.60, 0.07), 0.05);
    d = smax(d, (p.x + p.y - 1.07) * 0.7071, 0.02);
  } else if(c == 12){
    // Pocket pet: an egg.
    vec3 q = p; q.z /= 0.85;
    d = sdCone(q, vec3(0.0, -0.08, 0.0), vec3(0.0, 0.26, 0.0), 0.58, 0.48);
    d = smax(d, -(p.y + 0.62), 0.14) * 0.85;
  } else if(c == 13){
    // Brick phone: a tall, soft slab.
    d = sdBox(p - vec3(0.0, 0.07, 0.0), vec3(0.24, 0.49, 0.02), 0.2);
  } else if(c == 15){
    // Star: a plump, pillowy five-pointed star standing on two points.
    vec2 w = vec2(sdStar5(p.xy - vec2(0.0, -0.02), 0.60, 0.58), abs(p.z) - 0.10);
    d = min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - 0.13;
  } else if(c == 17){
    // Rubber duck: a big round head sitting on a low, wide body, with a clear
    // crease between them, rounded wings at the shoulders and a tail flick.
    float head = length(p - vec3(0.0, 0.22, 0.0)) - 0.50;
    float body = smax(sdEll(p - vec3(0.0, -0.30, 0.0), vec3(0.70, 0.36, 0.56)), -(p.y + 0.62), 0.08);
    d = smin(head, body, 0.07);
    vec3 e = vec3(loose(a.xy, vec2(0.60, -0.10), side, 0.5), a.z) - vec3(0.66, -0.20, 0.02);
    e.xy = rot(-0.12) * e.xy;
    d = smin(d, sdEll(e, vec3(0.13, 0.15, 0.25)), 0.07);
    d = smin(d, sdCone(p, vec3(0.0, -0.16, -0.46), vec3(0.0, 0.10, -0.68), 0.15, 0.03), 0.08);
  } else if(c == 19){
    // Mushroom: a stout stem that carries the face, under a wide domed cap.
    float stem = smax(sdCone(p, vec3(0.0, -0.40, 0.0), vec3(0.0, 0.26, 0.0), 0.42, 0.36), -(p.y + 0.62), 0.12);
    // The underside is hollowed, so the brim droops below where it meets the stem.
    float cap = smax(sdEll(p - vec3(0.0, 0.27, 0.0), vec3(0.72, 0.52, 0.64)), -(p.y - 0.31 + 0.32 * dot(p.xz, p.xz)) * 0.8, 0.09);
    d = smin(stem, cap, 0.03);
  } else if(gemOf(c) >= 0){
    d = sdGem(gemOf(c), p);
  } else if(c == 26){
    // Raindrop: a heavy round bottom with straight sides running up to a soft
    // tip, like a cone set on a ball, with no waist where the two meet.
    d = sdRoundCone(p - vec3(0.0, -0.06, 0.0), 0.55, 0.10, 0.71);
    d = smax(d, -(p.y + 0.62), 0.10);
  } else if(c == 28){
    // Cube: equal on every side, its edges gently rounded.
    d = sdBox(p - vec3(0.0, -0.06, 0.0), vec3(0.39), 0.17);
  } else if(c == 72){
    // Parallelogram: the cube, a little narrower and leaning to one side.
    vec3 s = p - vec3(0.0, -0.06, 0.0);
    s.x -= 0.28 * s.y;
    d = sdBox(s, vec3(0.36, 0.43, 0.43), 0.13) * 0.87;
  } else if(c == 29){
    // Sphere: nothing but a ball.
    d = length(p - vec3(0.0, -0.02, 0.0)) - 0.60;
  } else if(c == 73){
    // Clippy: one wire bent into a paper clip. It stands on its outer loop,
    // which is open at the top left; the top loop runs down into the inner
    // one, and each of the top loop's legs carries a round eye.
    vec2 o = p.xy - vec2(-0.035, -0.155);
    float w = o.y < 0.0 ? abs(length(o) - 0.385) : min(length(vec2(o.x + 0.385, o.y - min(o.y, 0.315))), length(vec2(o.x - 0.385, o.y - min(o.y, 0.54))));
    vec2 t = p.xy - vec2(0.095, 0.385);
    w = min(w, t.y > 0.0 ? abs(length(t) - 0.255) : length(vec2(abs(t.x) - 0.255, t.y)));
    vec2 n = p.xy - vec2(-0.03, -0.14);
    w = min(w, n.y < 0.0 ? abs(length(n) - 0.13) : min(length(vec2(n.x + 0.13, n.y - min(n.y, 0.525))), length(vec2(n.x - 0.13, n.y - min(n.y, 0.26)))));
    d = length(vec2(w, p.z)) - 0.08;
    d = smin(d, length(vec3(abs(p.x - 0.095) - 0.255, p.y - 0.38, p.z - 0.04)) - 0.16, 0.02);
  } else if(c == 62){
    // Pebble stack: three fat stones pressed into each other, so they read as
    // one soft shape with two shallow creases. The middle one carries the face.
    vec3 b = p - vec3(-0.02, -0.31, 0.0); b.xy = rot(0.02) * b.xy;
    vec3 m = p - vec3(0.03, 0.14, 0.0); m.xy = rot(-0.03) * m.xy;
    vec3 t = p - vec3(0.02, 0.50, 0.0); t.xy = rot(0.04) * t.xy;
    d = sdEll(b, vec3(0.58, 0.31, 0.48));
    d = smin(d, sdEll(m, vec3(0.48, 0.30, 0.44)), 0.04);
    d = smin(d, sdEll(t, vec3(0.36, 0.24, 0.33)), 0.04);
  } else if(c == 32){
    // Television: a wide, deep box.
    d = sdBox(p - vec3(0.0, -0.12, 0.0), vec3(0.46, 0.30, 0.26), 0.12);
  } else if(c == 33){
    // Astronaut helmet: a ball; the collar and side fittings are separate parts.
    d = length(p - vec3(0.0, -0.02, 0.0)) - 0.56;
  } else if(c == 35){
    // Retro computer: a tall all-in-one box, screen above and a disk slot below.
    d = sdBox(p - vec3(0.0, -0.02, 0.0), vec3(0.37, 0.50, 0.30), 0.06);
  } else if(c == 36){
    // Light bulb: a glass ball that necks in toward the screw base, which is a separate part.
    d = length(p - vec3(0.0, 0.14, 0.0)) - 0.46;
    d = smin(d, sdCapY(p, -0.42, -0.20, 0.22), 0.14);
  } else if(c == 38){
    // Monitor: a thin, wide panel; the stem and dome base are separate parts.
    d = sdBox(p - vec3(0.0, 0.125, 0.0), vec3(0.50, 0.335, 0.05), 0.05);
  } else if(c == 39){
    // Boombox: a long, low case.
    d = sdBox(p - vec3(0.0, -0.22, 0.0), vec3(0.58, 0.34, 0.14), 0.06);
  } else if(c == 40){
    // Rover: a screen head over a deck of the same footprint. The neck and tracks are separate parts.
    d = sdBox(p - vec3(0.0, 0.35, 0.0), vec3(0.32, 0.17, 0.14), 0.08);
    d = min(d, sdBox(p - vec3(0.0, -0.29, 0.0), vec3(0.32, 0.13, 0.14), 0.08));
  } else if(c == 41){
    // Handheld console: a tall slab with tight corners, the bottom right one cut off at 45 degrees
    // and eased into the sides either end of the cut.
    vec2 b = abs(p.xy - vec2(0.0, -0.03)) - vec2(0.32, 0.49);
    float face = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.05;
    vec2 w = vec2(smax(face, (p.x - p.y - 0.76) * 0.7071, 0.04), abs(p.z) - 0.10);
    d = min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - 0.05;
  } else if(c == 44){
    // Spinning top: a ball that narrows to the point it balances on.
    d = sdRoundCone(vec3(p.x, 0.14 - p.y, p.z), 0.50, 0.035, 0.72);
  } else if(c == 45){
    // Unicycle bot: a pod that is wider at the top; the wheel under it is a separate part.
    vec3 u = p - vec3(0.0, 0.13, 0.0);
    float s = 1.0 + 0.35 * u.y;
    u.xz /= s;
    d = sdBox(u, vec3(0.26, 0.28, 0.18), 0.12) * min(s, 1.0) * 0.9;
  } else if(c == 21){
    // Cloud: an outline of round puffs over a flat-bottomed body, pressed out to
    // one flat plate with its edges rolled over.
    vec2 b = p.xy - vec2(clamp(p.x, -0.36, 0.42), -0.31);
    float o = min(length(b) - 0.23, length(p.xy - vec2(0.07, -0.10)) - 0.34);
    o = min(o, min(length(p.xy - vec2(-0.30, 0.06)) - 0.21, length(p.xy - vec2(0.48, -0.06)) - 0.18));
    o = min(o, min(length(p.xy - vec2(0.10, 0.20)) - 0.25, length(p.xy - vec2(-0.50, -0.20)) - 0.15));
    vec2 w = vec2(o, abs(p.z) - 0.15);
    d = min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - 0.08;
  } else if(c == 48){
    // Clover: four round lobes joined in the middle, pressed out thick. The
    // lobes point to the corners, so it stands on two of them.
    vec2 c2 = abs(p.xy - vec2(0.0, -0.025));
    float lobes = length(c2 - vec2(0.255)) - 0.25;
    lobes = smin(lobes, min(length(c2 - vec2(0.255, -0.255)), length(c2 - vec2(-0.255, 0.255))) - 0.25, 0.05);
    vec2 w = vec2(min(lobes, length(c2) - 0.20), abs(p.z) - 0.13);
    d = min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - 0.09;
  } else if(c == 49){
    // Hexagon: a six-sided tile standing on one edge.
    vec2 w = vec2(sdHex(p.xy - vec2(0.0, -0.03), 0.50), abs(p.z) - 0.13);
    d = min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - 0.09;
  } else if(c == 50){
    // Triangle: point down, balancing on its tip, with a flat top.
    vec2 w = vec2(sdTri(vec2(p.x, 0.08 - p.y), 0.50), abs(p.z) - 0.10);
    d = min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - 0.12;
  } else if(c == 53){
    // Penguin: a sitting penguin, pear-shaped, with a small head on a broad
    // belly and a flipper hanging at each side.
    d = smax(sdRoundCone(p - vec3(0.0, -0.22, 0.0), 0.50, 0.34, 0.50), -(p.y + 0.62), 0.12);
    vec3 e = vec3(loose(a.xy, vec2(0.44, 0.10), side, 0.8), a.z) - vec3(0.53, -0.16, 0.0);
    e.xy = rot(-0.30) * e.xy;
    d = smin(d, sdEll(e, vec3(0.09, 0.27, 0.17)), 0.05);
  } else if(c == 55){
    // Elephant: a round head with a big ear flap each side, a thick trunk that
    // hangs down the middle and hooks up to one side at its end, and two short tusks.
    d = gum((p - vec3(0.0, -0.062, 0.0)) / 0.9) * 0.9;
    vec3 e = vec3(loose(a.xy, vec2(0.48, 0.30), side, 0.5), a.z) - vec3(0.60, 0.26, -0.08);
    e.xy = rot(-0.15) * e.xy;
    d = smin(d, sdEll(e, vec3(0.26, 0.36, 0.07)), 0.05);
    float trunk = sdCone(p, vec3(0.0, 0.02, 0.42), vec3(0.0, -0.36, 0.56), 0.17, 0.105);
    trunk = smin(trunk, sdCone(p, vec3(0.0, -0.36, 0.56), vec3(0.13, -0.50, 0.58), 0.105, 0.09), 0.04);
    trunk = smin(trunk, sdCone(p, vec3(0.13, -0.50, 0.58), vec3(0.25, -0.40, 0.58), 0.09, 0.07), 0.04);
    d = smin(d, trunk, 0.06);
    d = smin(d, sdCone(a, vec3(0.19, -0.14, 0.44), vec3(0.25, -0.30, 0.56), 0.055, 0.022), 0.02);
  } else if(c == 56){
    // Octopus: a big soft head over eight fat tentacles that run out along the
    // floor and curl up at their ends.
    d = sdEll(p - vec3(0.0, 0.16, 0.0), vec3(0.52, 0.50, 0.50));
    float sector = 0.7853982;
    float ang = mod(atan(p.z, p.x), sector) - sector * 0.5;
    float len = length(p.xz);
    vec3 t = vec3(len * cos(ang), p.y, len * sin(ang));
    float arm = sdCone(t, vec3(0.20, -0.20, 0.0), vec3(0.50, -0.50, 0.0), 0.17, 0.11);
    arm = smin(arm, sdCone(t, vec3(0.50, -0.50, 0.0), vec3(0.66, -0.38, 0.0), 0.11, 0.075), 0.04);
    d = smin(d, arm, 0.09);
  } else if(c == 63){
    // UFO: a thick disc that hovers, swelling a little above and below. Its
    // rim carries the face; the cockpit bubble, emitter and antenna are separate parts.
    vec3 q = p - vec3(0.0, -0.02, 0.0); q.z /= 0.9;
    d = smin(sdCyl(q, 0.70, 0.20, 0.17), sdEll(q, vec3(0.56, 0.27, 0.56)), 0.06) * 0.9;
  } else if(pixOf(c) >= 0){
    d = sdPix(pixOf(c), p);
  } else if(c == 22){
    vec2 w = vec2(sdBolt(p.xy), abs(p.z) - 0.11);
    d = min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - 0.09;
  } else {
    d = gum(p);
  }
  if(c == 2){
    d = smin(d, sdEll(a - vec3(0.43, 0.60, 0.0), vec3(0.2, 0.2, 0.12)), 0.04);
  }
  if(c == 58){
    // Hedgehog: the plain body with a snout, and chunky soft spikes over the
    // top and sides: one ring round the outline and a shorter one over the brow.
    d = smin(d, length(p - vec3(0.0, -0.03, 0.54)) - 0.12, 0.08);
    for(int i = 0; i < 5; i++){
      float an = 1.5708 - float(i) * 0.50;
      vec2 dir = vec2(cos(an), sin(an));
      vec3 o = vec3(dir * 0.50 + vec2(0.0, 0.05), 0.0);
      d = smin(d, sdCone(a, o, o + vec3(dir * 0.30, 0.0), 0.15, 0.03), 0.04);
    }
    for(int i = 0; i < 3; i++){
      float an = 1.40 - float(i) * 0.46;
      vec2 dir = vec2(cos(an), sin(an));
      vec3 o = vec3(dir * 0.46 + vec2(0.0, 0.10), 0.30);
      d = smin(d, sdCone(a, o, o + vec3(dir * 0.24, 0.16), 0.13, 0.03), 0.04);
    }
  }
  if(c == 47){
    // Owl: the plain body with two ear tufts.
    d = smin(d, sdCone(a, vec3(0.30, 0.52, 0.0), vec3(0.42, 0.80, 0.0), 0.13, 0.025), 0.06);
  }
  return d;
}

// Parts that are not body-coloured: floppy ears, antenna, bolts.
vec2 charExtra(int c, vec3 p, float w){
  vec2 r = vec2(1e3, 0.0);
  vec3 a = vec3(abs(p.x), p.y, p.z);
  if(c == 4){
    float side = p.x < 0.0 ? -1.0 : 1.0;
    vec2 hung = rot(-(uSway.x * side - uSway.y) * 1.7) * (a.xy - vec2(0.60, 0.38)) + vec2(0.60, 0.38);
    vec3 e = vec3(hung, a.z) - vec3(0.61, 0.10, 0.10);
    e.xy = rot(0.14) * e.xy;
    r = U(r, vec2(sdEll(e, vec3(0.115, 0.29, 0.2) * w), 1.0));
  } else if(c == 12){
    vec3 t = p; t.xy = rot(-uSway.x * 1.6) * (t.xy - vec2(0.0, 0.70)) + vec2(0.0, 0.70);
    r = U(r, vec2(sdTorZ(t - vec3(0.0, 0.80, 0.0), 0.09 * w, 0.028 * w), 1.0));
  } else if(c == 47){
    r = U(r, vec2(sdCone(p, vec3(0.0, 0.03, 0.56), vec3(0.0, -0.07, 0.60), 0.07 * w, 0.015), 2.0));  // beak
    r = U(r, vec2(sdEll(a - vec3(0.21, -0.60, 0.30), vec3(0.14, 0.05, 0.19) * w), 1.0));           // feet
  } else if(c == 53){
    r = U(r, vec2(sdEll(p - vec3(0.0, 0.17, 0.33), vec3(0.12, 0.05, 0.11) * w), 1.0));           // a broad beak
    r = U(r, vec2(sdEll(a - vec3(0.25, -0.59, 0.30), vec3(0.19, 0.055, 0.24) * w), 1.0));        // big feet
  } else if(c == 17){
    // bill: a broad upper lip over a smaller lower one, in the darker shade so it stands out
    vec3 b = p - vec3(0.0, 0.09, 0.44); b.yz = rot(-0.12) * b.yz;
    float upper = sdEll(b - vec3(0.0, 0.03, 0.05), vec3(0.28, 0.085, 0.23) * w);
    float lower = sdEll(b - vec3(0.0, -0.06, 0.02), vec3(0.22, 0.06, 0.18) * w);
    r = U(r, vec2(min(upper, lower), 1.0));
  } else if(c == 32){
    r = U(r, vec2(sdBox(a - vec3(0.36, -0.58, 0.0), vec3(0.08, 0.03, 0.16) * w, 0.012), 1.0));  // feet
    // Rabbit-ear aerial. It comes off under a hat, which needs the same spot.
    if(uHead == 0 || uHead == 6){
      vec3 t = vec3(loose(a.xy, vec2(0.0, 0.30), p.x < 0.0 ? -1.0 : 1.0, 1.2), a.z);
      vec3 tip = vec3(0.03 + 0.21 * w, 0.30 + 0.30 * w, 0.0);
      r = U(r, vec2(sdCap(t, vec3(0.03, 0.30, 0.0), tip, 0.02), 1.0));
      r = U(r, vec2(length(t - tip) - 0.04 * w, 1.0));
      r = U(r, vec2(sdEll(p - vec3(0.0, 0.31, 0.0), vec3(0.09, 0.04, 0.07) * w), 1.0));
    }
  } else if(c == 33){
    r = U(r, vec2(sdCyl(p - vec3(0.0, -0.55, 0.0), 0.42 * w, 0.07, 0.03), 1.0));  // collar
    vec3 s = a - vec3(0.555, 0.0, 0.0);
    r = U(r, vec2(sdCyl(vec3(s.y, s.x, s.z), 0.13 * w, 0.035, 0.02), 1.0));       // side fittings
  } else if(c == 35){
    r = U(r, vec2(sdBox(p - vec3(0.0, -0.595, -0.02), vec3(0.36, 0.02, 0.30) * w, 0.008), 1.0));  // foot
  } else if(c == 36){
    // Screw base: a cap with three ribs, and the contact under it.
    float cap = sdCyl(p - vec3(0.0, -0.46, 0.0), 0.23 * w, 0.12, 0.02);
    vec3 rb = p; rb.y = p.y + 0.46 - 0.08 * clamp(floor((p.y + 0.46) / 0.08 + 0.5), -1.0, 1.0);
    cap = min(cap, sdTorY(rb, 0.23 * w, 0.032 * w));
    r = U(r, vec2(cap, 1.0));
    r = U(r, vec2(sdCyl(p - vec3(0.0, -0.595, 0.0), 0.11 * w, 0.025, 0.012), 1.0));
  } else if(c == 38){
    // A half-sphere base on the floor, and a round pipe from its crown up to the panel.
    r = U(r, vec2(smax(sdEll(p - vec3(0.0, -0.62, 0.0), vec3(0.28, 0.22, 0.28) * w), -(p.y + 0.62), 0.02), 1.0));
    r = U(r, vec2(sdCap(p, vec3(0.0, -0.44, 0.0), vec3(0.0, -0.22, 0.0), 0.04 * w), 1.0));
  } else if(c == 39){
    // Carry handle. It comes off under a hat, which needs the same spot.
    if(uHead == 0 || uHead == 6){
      float top = 0.14 + 0.22 * w;
      r = U(r, vec2(sdCap(a, vec3(0.34, 0.14, 0.0), vec3(0.34, top, 0.0), 0.03), 1.0));
      r = U(r, vec2(sdCap(p, vec3(-0.34, top, 0.0), vec3(0.34, top, 0.0), 0.036), 1.0));
    }
  } else if(c == 40){
    r = U(r, vec2(sdCyl(p - vec3(0.0, 0.01, 0.0), 0.07 * w, 0.11, 0.01), 1.0));  // neck
    // Tracks: a belt each side, round at both ends and flat on its faces, with
    // ridges running across it so it reads as tread.
    vec3 t = a - vec3(0.50, -0.45, 0.0);
    float belt = length(vec2(max(abs(t.z) - 0.22, 0.0), t.y)) - 0.15 * w;
    belt += 0.008 * cos((abs(t.z) > 0.22 ? t.y : t.z) * 52.0);
    vec2 tv = vec2(belt, abs(t.x) - 0.10 * w);
    r = U(r, vec2(min(max(tv.x, tv.y), 0.0) + length(max(tv, 0.0)) - 0.02, 1.0));
  } else if(c == 63){
    // A cockpit bubble on top, with an antenna that sways, and an emitter underneath.
    r = U(r, vec2(length(p - vec3(0.0, 0.22, 0.0)) - 0.21 * w, 1.0));
    vec3 t = p; t.xy = rot(-uSway.x * 1.6) * (t.xy - vec2(0.0, 0.42)) + vec2(0.0, 0.42);
    r = U(r, vec2(sdCap(t, vec3(0.0, 0.40, 0.0), vec3(0.0, 0.40 + 0.13 * w, 0.0), 0.018), 1.0));
    r = U(r, vec2(length(t - vec3(0.0, 0.42 + 0.13 * w, 0.0)) - 0.05 * w, 1.0));
    r = U(r, vec2(sdCyl(p - vec3(0.0, -0.30, 0.0), 0.20 * w, 0.035, 0.025), 1.0));
  } else if(c == 44){
    // The stem it is spun by. It comes off under anything worn on the head.
    if(uHead == 0) r = U(r, vec2(sdCyl(p - vec3(0.0, 0.68, 0.0), 0.055 * w, 0.07, 0.03), 1.0));
  } else if(c == 45){
    // One wheel, turned a little so its round side shows: a dark tyre around a
    // hub, held by a fork that runs up into the pod.
    vec3 wp = p - vec3(0.0, -0.38, 0.0); wp.xz = rot(0.6) * wp.xz;
    vec3 wa = vec3(abs(wp.x), wp.y, wp.z);
    r = U(r, vec2(length(vec2(length(wp.yz) - 0.165 * w, wp.x)) - 0.075 * w, 2.0));
    r = U(r, vec2(sdCyl(vec3(wp.z, wp.x, wp.y), 0.13 * w, 0.045, 0.02), 1.0));
    r = U(r, vec2(sdCap(wa, vec3(0.105, 0.0, 0.0), vec3(0.105, 0.30, 0.0), 0.03 * w), 1.0));
  } else if(c == 6){
    vec3 t = p; t.xy = rot(-uSway.x * 2.2) * (t.xy - vec2(-0.25, 0.60)) + vec2(-0.25, 0.60);
    r = U(r, vec2(sdCap(t, vec3(-0.25, 0.60, 0.0), vec3(-0.25, 0.60 + 0.2 * w, 0.0), 0.028), 1.0));
    r = U(r, vec2(length(t - vec3(-0.25, 0.60 + 0.25 * w, 0.0)) - 0.075 * w, 0.0));
    r = U(r, vec2(sdBox(a - vec3(0.62, 0.02, 0.0), vec3(0.03, 0.1, 0.1) * w, 0.03 * w), 1.0));
  }
  return r;
}

// The n8n mark, in its own units and centred (120 wide, 48 tall): a line
// crossed by three bars, with a curve filling every inner corner.
float sdN8n(vec2 p){
  p = abs(p);
  float line = length(vec2(max(p.x - 57.0, 0.0), p.y)) - 3.0;
  float bars = length(vec2(p.x > 18.0 ? p.x - 36.0 : p.x, max(p.y - 21.0, 0.0))) - 3.0;
  return smin(line, bars, 11.0);
}

vec2 headAcc(vec3 q, float body){
  vec2 r = vec2(1e3, 2.0);
  if(uHead == 9){
    // Ninja headband. The band is a thin shell of the body itself, so it hugs
    // any shape, tied just above the eyes (on the frog, whose eyes are on top,
    // just below them).
    float yb = gEye.y + 0.17 - 0.38 * gFrog;
    float band = smax(abs(body - 0.012) - 0.022, abs(q.y - yb) - 0.055, 0.018);
    // The knot is a lump on the band at one side, found by angle round the
    // body so that it lands on the surface whatever the shape.
    vec2 ax = vec2(q.x - midX(yb), q.z);
    float rxz = length(ax);
    vec2 dir = vec2(0.985, -0.17);
    float round_ = rxz * acos(clamp(dot(ax / max(rxz, 1e-3), dir), -1.0, 1.0));
    float knot = smax(abs(body - 0.035) - 0.055, length(vec2(q.y - yb, round_)) - 0.085, 0.03);
    // Two ribbon tails come out through the knot and hang down beside the
    // body: flat, wider toward their ends, and swinging as it moves.
    float reach = midX(yb) + gEar.x;
    vec3 t = q; t.xy = loose(q.xy, vec2(reach * 0.9, yb), 1.0, 1.2);
    t = vec3(t.x, t.y, (t.z + 0.09) * 2.6);
    vec3 tie = vec3(reach + 0.05, yb, 0.0);
    float tails = sdCone(t, vec3(midX(yb) + 0.12, yb, 0.0), tie, 0.035, 0.04);
    tails = min(tails, sdCone(t, tie, vec3(reach + 0.22, yb - 0.28, 0.0), 0.035, 0.055));
    tails = min(tails, sdCone(t, tie, vec3(reach + 0.09, yb - 0.37, 0.0), 0.035, 0.055)) / 2.6;
    return vec2(min(min(band, knot), tails), 2.0);
  }
  if(uHead == 6){
    // Chunky over-ear headphones: a broad padded band and fat round cups.
    vec3 s = q - vec3(midX(gEar.y), gEar.y, 0.0);
    float band = (length(vec2((length(s.xy) - (gEar.x + 0.11)) / 0.05, s.z / 0.085)) - 1.0) * 0.05;
    band = smax(band, -s.y, 0.03);
    vec3 c = vec3(abs(s.x) - (gEar.x + 0.07), s.y + 0.03, s.z);
    float cup = sdCyl(vec3(c.y, c.x, c.z), 0.21, 0.095, 0.07);
    return vec2(smin(band, cup, 0.03), 2.0);
  }
  if(uHead == 10){
    // Pencil, tucked behind where an ear would be: it rests against the side
    // of the head and runs close along it, point up and forward, eraser down and
    // back. It is painted like a real one: a yellow shaft, a metal band, a
    // pink eraser, bare wood and a dark point.
    vec3 l = (q - vec3(midX(gEar.y + 0.17) - gEar.x - 0.06, gEar.y + 0.17, 0.05)) / 1.4;
    l.yz = rot(0.50) * l.yz;
    l.xy = rot(0.10) * l.xy;
    l.y = -l.y;  // the parts below are laid out eraser up; turn it point up
    r = vec2(sdCyl(l - vec3(0.0, 0.010, 0.0), 0.036, 0.120, 0.006), 11.0);
    r = U(r, vec2(sdCyl(l - vec3(0.0, 0.153, 0.0), 0.040, 0.024, 0.006), 13.0));
    r = U(r, vec2(sdCyl(l - vec3(0.0, 0.204, 0.0), 0.036, 0.030, 0.014), 12.0));
    r = U(r, vec2(sdCone(l, vec3(0.0, -0.110, 0.0), vec3(0.0, -0.185, 0.0), 0.036, 0.012), 14.0));
    r = U(r, vec2(sdCone(l, vec3(0.0, -0.182, 0.0), vec3(0.0, -0.222, 0.0), 0.013, 0.003), 9.0));
    r.x *= 1.4;
    return r;
  }
  vec3 h = (q - vec3(midX(gHat.x - 0.16), gHat.x, 0.0)) / gHat.y;
  h.xy = rot(-uSway.x * 0.4) * h.xy;
  vec3 hs = h - vec3(0.0, -0.62, 0.0); hs.z /= 0.92;
  float skull = length(hs);
  if(uHead == 1){
    // Baseball cap, worn turned to one side and pushed back a little, so the
    // bill reads as a bill rather than a fringe over the eyes. It turns about
    // the middle of the head, which keeps it seated.
    vec3 c = h - vec3(0.0, -0.62, 0.0);
    c.xz = rot(0.62) * c.xz;
    c.yz = rot(-0.10) * c.yz;
    // Crown: a structured dome that stands a little proud of the head. Its walls
    // rise straight from the rim before they round over, so the front panel is
    // steep and makes a clear corner with the bill.
    vec3 cd = c - vec3(0.0, 0.38, 0.0); cd.z -= 0.05 * cd.y;
    vec2 cp = vec2(length(cd.xz) / 0.55, abs(cd.y) / 0.365);
    float dome = (pow(pow(cp.x, 2.4) + pow(cp.y, 2.4), 1.0 / 2.4) - 1.0) * 0.365;
    float crown = smax(dome, -cd.y, 0.03);
    // Bill: a rounded tongue sewn to the front of the rim. It slopes down toward
    // its tip and arches from side to side by just enough to meet the rim level.
    vec3 b = c - vec3(0.0, 0.395, 0.53);
    b.yz = rot(0.30) * b.yz;
    b.y += 0.375 * b.x * b.x;
    vec2 bd = vec2((length((b.xz + vec2(0.0, 0.28)) / vec2(0.47, 0.70)) - 1.0) * 0.47 + 0.03, abs(b.y) - 0.012);
    float bill = min(max(bd.x, bd.y), 0.0) + length(max(bd, 0.0)) - 0.03;
    bill = smax(bill, 0.20 - c.z, 0.03);
    r = vec2(smin(crown, bill, 0.012), 2.0);
    // Paper trim: the button on top and the n8n mark on the front panel, raised
    // like embroidery and wrapped round the curve of the crown.
    r = U(r, vec2(sdEll(cd - vec3(0.0, 0.38, 0.0), vec3(0.07, 0.045, 0.07)), 3.0));
    float badge = max(abs(dome - 0.002) - 0.012, sdN8n(vec2(atan(cd.x, cd.z) * 0.55, cd.y - 0.16) / 0.0031) * 0.0031);
    r = U(r, vec2(max(badge, -c.z), 3.0));
  } else if(uHead == 2){
    r = vec2(smax(skull - 0.68, -(h.y + 0.30), 0.02), 2.0);
    float rr = sqrt(0.68 * 0.68 - 0.34 * 0.34);
    r = U(r, vec2(length(vec2(length(vec2(h.x, h.z / 0.92)) - rr, h.y + 0.28)) - 0.07, 2.0));
    r = U(r, vec2(length(h - vec3(0.0, 0.10, 0.0)) - 0.105, 2.0));
  } else if(uHead == 12){
    // Bandana, tied round the head as a scarf: thin cloth pulled over the
    // crown, its edge slanting down to a knot at one side, with a folded hem
    // and the two ends of the cloth hanging from the knot.
    float edge = h.y + 0.30 + 0.16 * h.x;
    float cloth = smax(skull - 0.672, -edge, 0.02);
    float hem = smax(skull - 0.70, abs(edge - 0.04) - 0.04, 0.025);
    vec3 kn = h - vec3(0.63, -0.37, -0.10);
    vec3 t = vec3(kn.xy, kn.z * 2.4);
    float ends = min(sdCone(t, vec3(0.0), vec3(0.21, -0.30, 0.0), 0.035, 0.06), sdCone(t, vec3(0.0), vec3(0.05, -0.39, 0.0), 0.035, 0.06)) / 2.4;
    r = vec2(min(min(cloth, hem), min(length(kn) - 0.085, ends)), 2.0);
  }
  r.x *= gHat.y;
  return r;
}

// An outline pressed out to a plate centred on z, with rounded edges.
float sdSlab(float outline, float z, float deep, float rd){
  vec2 w = vec2(outline, abs(z) - deep) + rd;
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - rd;
}

vec2 faceAcc(vec3 q){
  q.x -= midX(gEye.y);
  vec2 r = vec2(1e3, 6.0);
  vec3 e = vec3(abs(q.x), q.y, q.z) - gEye;
  e.xz = rot(-gEyeTilt) * e.xz;
  float fz = faceZ(vec2(0.0, gEye.y));
  if(uFace == 1){
    float rim = sdTorZ(e - vec3(0.0, 0.0, 0.04), 0.155, 0.024);
    float br = sdCap(q, vec3(-(gEye.x - 0.145), gEye.y + 0.01, fz + 0.035), vec3(gEye.x - 0.145, gEye.y + 0.01, fz + 0.035), 0.021);
    r.x = min(rim, br);
  } else if(uFace == 2){
    vec2 s = e.xy / vec2(1.0, 0.82);
    float lens = max(pow(pow(abs(s.x), 4.0) + pow(abs(s.y), 4.0), 0.25) - 0.135, abs(e.z - 0.03) - 0.022);
    float br = sdCap(q, vec3(-gEye.x, gEye.y + 0.04, fz + 0.02), vec3(gEye.x, gEye.y + 0.04, fz + 0.02), 0.022);
    r.x = min(lens, br) * 0.8;
  } else if(uFace == 10){
    // Goggles: deep round rims on a strap, with pale lenses the eyes sit on.
    float ring = length(e.xy) - 0.15;
    float rim = max(abs(ring) - 0.028, abs(e.z - 0.02) - 0.075) - 0.008;
    float lens = max(ring + 0.02, abs(e.z - 0.02) - 0.078);  // nearly flush with the rim, so the rim never hides the eye
    float bridge = sdCap(q, vec3(-(gEye.x - 0.13), gEye.y, fz + 0.045), vec3(gEye.x - 0.13, gEye.y, fz + 0.045), 0.03);
    float strap = length(vec2(prof(q.xz), (q.y - gEye.y - 0.01) * 0.55)) - 0.022 + gFrog;
    r = U(vec2(min(rim, min(bridge, strap)), 6.0), vec2(lens, 8.0));
  } else if(uFace == 14){
    // Cat-eye sunglasses, all black. Each side is one leaf
    // shape: a shallow arc over the top and a deeper one underneath, meeting
    // in a soft corner at each end, the whole of it tipped so the outer corner
    // sits higher than the inner one. No wing and no straight edge, so it
    // reads as a lifted eye rather than a frown. The inner corners run into a
    // low bridge. Measured in units of the lens's half width. The lenses
    // shrink to fit eyes that sit close together.
    float unit = 0.205 * clamp((gEye.x - 0.035) / 0.19, 0.6, 1.0);
    vec2 t = rot(0.20) * ((e.xy - vec2(0.02, 0.0)) / unit);
    float leaf = smax(length(t - vec2(0.0, -0.98)) - 1.40, length(t - vec2(0.0, 0.50)) - 1.12, 0.10);
    float mid = -gEye.x / unit;
    vec2 f = e.xy / unit;
    float outer = smin(leaf - 0.15, sdRect(f - vec2(mid, -0.12), vec2(max(-mid - 0.9, 0.0) + 0.10, 0.07)) - 0.07, 0.22) * unit;
    float hole = leaf * unit;
    float frame = sdSlab(max(outer, -hole), e.z - 0.035, 0.030, 0.012);
    r.x = min(frame, sdSlab(hole - 0.004, e.z - 0.030, 0.022, 0.006)) * 0.8;
  } else if(uFace == 13){
    // Diamond sunglasses, all black: a lens cut as a diamond, wider than it is
    // tall, set a little back in a thin rim, on a slender bridge.
    float cut = (abs(e.x) / 0.185 + abs(e.y) / 0.125 - 1.0) * 0.1036 - 0.006;
    float rim = sdSlab(abs(cut) - 0.014, e.z - 0.032, 0.020, 0.008);
    float bridge = sdCap(q, vec3(-(gEye.x - 0.185), gEye.y, fz + 0.032), vec3(gEye.x - 0.185, gEye.y, fz + 0.032), 0.013);
    r.x = min(min(rim, bridge), sdSlab(cut, e.z - 0.030, 0.014, 0.006)) * 0.8;
  }
  return r;
}

vec2 bodyAcc(vec3 q){
  vec2 r = vec2(1e3, 6.0);
  if(uBody == 1){
    // Bow tie, worn at chest height. Two
    // wings flare out from a small knot, squared off at their ends, and stand
    // a little proud of the chest.
    // It hangs a fixed way below the eyes, so that on a character whose eyes
    // sit low it drops with them instead of landing where a mouth would be.
    float by = clamp(gEye.y - 0.50, -0.47, -0.34);
    vec3 b = vec3(abs(q.x - midX(by)), q.y - by, q.z - faceZ(vec2(midX(by), by)) - 0.035);
    vec3 f = vec3(b.xy, b.z * 1.7);
    float wing = smax(sdCone(f, vec3(0.03, 0.0, 0.0), vec3(0.21, 0.0, -0.05), 0.03, 0.105), f.x - 0.255, 0.025) / 1.7;
    r = vec2(min(wing, length(b) - 0.055), 6.0);
  }
  return r;
}

// Materials: 0 body, 1 shade, 2 line, 3 light, 5 eye, 6 line-on-face, 8 lens, 9 hat, 10 hat trim
vec2 map(vec3 p){
  vec3 q = toLocal(p);
  float db = charBody(uCA, q);
  if(uMorph > 0.001) db = mix(db, charBody(uCB, q), uMorph);
  vec2 r = vec2(db, 0.0);
  if(uMorph < 0.98) r = U(r, charExtra(uCA, q, 1.0 - uMorph));
  if(uMorph > 0.02) r = U(r, charExtra(uCB, q, uMorph));

  if(uFace != 2 && uFace < 12){  // sunglasses hide the eyes
    // Each eye sits on the surface and slides along it as the gaze moves, so it
    // never sinks in or pokes out. With goggles the surface is the lens.
    float fx = q.x - midX(gEye.y);
    vec3 e = vec3(abs(fx), q.y, q.z) - gEye;
    e.xz = rot(-gEyeTilt) * e.xz;
    e.xy -= vec2(uEye.x * 0.035 * (fx < 0.0 ? -1.0 : 1.0), uEye.y * 0.03);
    if(uFace == 10) e.z -= 0.098;
    float R = 0.078 * uEyeScale * gEyeShape.z;
    float am = abs(uMood);
    float open = fx < 0.0 ? uEye.z : uEye.w;
    vec3 eb = e; eb.xy = rot(gEyeShape.y) * eb.xy;
    float ball = sdEll(eb, vec3(R, R * gEyeShape.x * max(open * (1.0 - am), 0.07), R * 0.55));
    if(gSquare > 0.5) ball = sdBox(eb, vec3(R, R * max(open * (1.0 - am), 0.07), R * 0.45) * 0.84, 0.008);
    float de = ball;
    if(am > 0.35){
      vec3 t = e; t.y = t.y * sign(uMood) + R * 0.45;
      float arc = length(vec2(length(t.xy) - R * 1.05, t.z)) - 0.027 * gEyeShape.z * smoothstep(0.35, 1.0, am);
      arc = max(arc, -t.y + R * 0.3);
      de = am > 0.7 ? arc : min(ball, arc);
    }
    r = U(r, vec2(de, 5.0));
  }
  if(uHead > 0){
    // Hats sit against the page, not the body, so they are always ink with paper
    // trim. A piece that brings its own colours, like the pencil, keeps them.
    vec2 hat = headAcc(q, db);
    if(hat.y < 8.5) hat.y = hat.y < 2.5 ? 9.0 : 10.0;
    r = U(r, hat);
  }
  if(uFace > 0) r = U(r, faceAcc(q));
  if(uBody == 1) r = U(r, bodyAcc(q));

  return r;
}

vec3 paintChar(int c, vec3 q){
  vec3 col = uBase;
  vec3 a = vec3(abs(q.x), q.y, q.z);
  float front = step(0.0, q.z);
  if(c == 2){
    col = mix(col, uShade, aa(length(a.xy - vec2(0.43, 0.60)) - 0.10) * front);
    col = mix(col, mix(uBase, uLight, 0.5), aa((length((q.xy - vec2(0.0, -0.05)) / vec2(0.2, 0.15)) - 1.0) * 0.15) * front);
    col = mix(col, uLine, aa((length((q.xy - vec2(0.0, 0.01)) / vec2(0.068, 0.048)) - 1.0) * 0.05) * front);
  } else if(c == 4){
    col = mix(col, uLine, aa((length((q.xy - vec2(0.0, -0.02)) / vec2(0.078, 0.058)) - 1.0) * 0.06) * front);
  } else if(c == 5){
    col = mix(col, uLight, aa(length(a.xy - vec2(0.32, 0.44)) - 0.19) * step(0.25, q.z));
    float mouth = max(abs(length(q.xy - vec2(0.0, 0.20)) - 0.34) - 0.018, max(abs(q.x) - 0.2, q.y));
    col = mix(col, uLine, aa(mouth) * front);
  } else if(c == 6){
    vec2 d = abs(q.xy - vec2(0.0, 0.07)) - vec2(0.23, 0.03);
    float visor = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.19;
    col = mix(col, uLine, aa(visor) * step(0.3, q.z));
  } else if(c == 11){
    col = mix(col, uShade, aa(sdRect(q.xy - vec2(-0.05, 0.57), vec2(0.30, 0.23))) * front);
    col = mix(col, uBase, aa(sdRect(q.xy - vec2(0.08, 0.54), vec2(0.05, 0.11)) - 0.012) * front);
    col = mix(col, uLight, aa(sdRect(q.xy - vec2(0.0, -0.27), vec2(0.42, 0.19)) - 0.02) * front);
  } else if(c == 12){
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, 0.16), vec2(0.20, 0.10)) - 0.16) * step(0.2, q.z));
    float btn = min(length(vec2(a.x - 0.23, q.y + 0.33)), length(q.xy - vec2(0.0, -0.40))) - 0.06;
    col = mix(col, uShade, aa(btn) * front);
  } else if(c == 13){
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, 0.395), vec2(0.27, 0.16)) - 0.05) * front);  // a dark screen, like the robot's visor
    float row = clamp(floor((q.y + 0.275) / 0.153 + 0.5), -1.0, 1.0);
    vec2 key = vec2(a.x > 0.115 ? a.x - 0.23 : a.x, q.y + 0.275 - row * 0.153);
    float keys = min(sdRect(q.xy - vec2(0.0, 0.01), vec2(0.10, 0.012)), sdRect(key, vec2(0.045, 0.013))) - 0.034;
    col = mix(col, uShade, aa(keys) * front);
  } else if(c == 32){
    float f = step(0.2, q.z);
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, -0.06), vec2(0.34, 0.18)) - 0.10) * f);  // screen
    float knobs = min(length(q.xy - vec2(0.34, -0.44)), length(q.xy - vec2(0.46, -0.44))) - 0.04;
    knobs = min(knobs, sdRect(q.xy - vec2(-0.36, -0.44), vec2(0.10, 0.004)) - 0.012);
    col = mix(col, uShade, aa(knobs) * f);
  } else if(c == 33){
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, 0.02), vec2(0.20, 0.10)) - 0.20) * step(0.25, q.z));  // visor
  } else if(c == 35){
    float f = step(0.2, q.z);
    col = mix(col, uShade, aa(sdRect(q.xy - vec2(0.0, 0.17), vec2(0.30, 0.22)) - 0.07) * f);   // the recess around the screen
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, 0.17), vec2(0.27, 0.19)) - 0.05) * f);    // screen
    col = mix(col, uShade, aa(sdRect(q.xy - vec2(0.17, -0.33), vec2(0.13, 0.0)) - 0.016) * f); // disk slot
  } else if(c == 36){
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, 0.16), vec2(0.16, 0.06)) - 0.17) * step(0.22, q.z));  // visor
  } else if(c == 38){
    float f = step(0.05, q.z);
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, 0.16), vec2(0.42, 0.23)) - 0.03) * f);    // screen, inside a bezel thick enough to carry the colour
    col = mix(col, uShade, aa(length(q.xy - vec2(0.0, -0.18)) - 0.025) * f);                   // power light
  } else if(c == 39){
    float f = step(0.12, q.z);
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, 0.01), vec2(0.47, 0.045)) - 0.07) * f);   // display strip
    float sp = length(vec2(a.x - 0.36, q.y + 0.34));
    col = mix(col, uShade, aa(sp - 0.17) * f);                                                // speakers
    col = mix(col, uBase, aa(min(abs(sp - 0.10) - 0.012, sp - 0.04)) * f);
    col = mix(col, uShade, aa(sdRect(q.xy - vec2(0.0, -0.34), vec2(0.07, 0.07)) - 0.03) * f);  // tape door
    col = mix(col, uBase, aa(length(vec2(a.x - 0.045, q.y + 0.34)) - 0.025) * f);
  } else if(c == 40){
    float f = step(0.1, q.z);
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, 0.35), vec2(0.24, 0.09)) - 0.10) * f);    // screen
    col = mix(col, uShade, aa(sdRect(q.xy - vec2(0.0, -0.31), vec2(0.14, 0.0)) - 0.016) * f);  // slot
  } else if(c == 41){
    float f = step(0.1, q.z);
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, 0.24), vec2(0.245, 0.16)) - 0.03) * f);   // screen
    vec2 dp = abs(q.xy - vec2(-0.20, -0.22));
    float pad = min(sdRect(dp, vec2(0.085, 0.022)), sdRect(dp, vec2(0.022, 0.085))) - 0.012;   // direction pad
    float btn = min(length(q.xy - vec2(0.12, -0.25)), length(q.xy - vec2(0.26, -0.18))) - 0.052;
    col = mix(col, uShade, aa(min(pad, btn)) * f);
  } else if(c == 63){
    col = mix(col, uShade, aa(abs(q.y + 0.02) - 0.022) * step(0.55, length(vec2(q.x, q.z / 0.9))));       // a seam round the rim
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, -0.02), vec2(0.28, 0.0)) - 0.125) * step(0.2, q.z));  // visor
  } else if(pixOf(c) >= 0){
    // Whole cells painted darker or lighter, with hard edges like the cells themselves.
    ivec2 cell = pixCell(q.xy);
    int row = pixOf(c) * 10 + clamp(cell.y, 0, 9);
    if(pixBit(PIX_S[row], cell)) col = uShade;
    else if(pixBit(PIX_L[row], cell)) col = mix(uBase, uLight, 0.5);
  } else if(c == 44){
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, 0.16), vec2(0.17, 0.07)) - 0.17) * step(0.22, q.z));  // visor
    col = mix(col, uShade, aa(abs(q.y + 0.30) - 0.035));                                                  // a painted ring
  } else if(c == 45){
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, 0.24), vec2(0.22, 0.05)) - 0.13) * step(0.15, q.z));  // visor
  } else if(c == 47){
    // Owl: darker wings, and a disc round each eye and a belly in a lighter shade of the body's colour.
    col = mix(col, uShade, aa((length((a.xy - vec2(0.62, -0.20)) / vec2(0.24, 0.40)) - 1.0) * 0.24));
    float disc = length(a.xy - vec2(0.21, 0.15)) - 0.25;
    float belly = (length((q.xy - vec2(0.0, -0.36)) / vec2(0.30, 0.24)) - 1.0) * 0.24;
    col = mix(col, mix(uBase, uLight, 0.5), aa(min(disc, belly)) * front);
  } else if(c == 53){
    // A belly and a patch round each eye in a lighter shade of the body's colour.
    float belly = (length((q.xy - vec2(0.0, -0.26)) / vec2(0.36, 0.37)) - 1.0) * 0.36;
    float eyes = length(a.xy - vec2(0.12, 0.30)) - 0.15;
    col = mix(col, mix(uBase, uLight, 0.5), aa(min(belly, eyes)) * front);
  } else if(c == 54){
    // The robot floppy: the same shutter, and the label is a dark screen that carries the face.
    col = mix(col, uShade, aa(sdRect(q.xy - vec2(-0.05, 0.57), vec2(0.30, 0.23))) * front);
    col = mix(col, uBase, aa(sdRect(q.xy - vec2(0.08, 0.54), vec2(0.05, 0.11)) - 0.012) * front);
    col = mix(col, uLine, aa(sdRect(q.xy - vec2(0.0, -0.19), vec2(0.40, 0.28)) - 0.03) * front);
  } else if(c == 55){
    // Elephant: lighter inside the ears and on the tusks, and creases across the trunk.
    vec3 lt = mix(uBase, uLight, 0.5);
    col = mix(col, lt, aa((length((a.xy - vec2(0.68, 0.27)) / vec2(0.13, 0.24)) - 1.0) * 0.13) * step(0.575, a.x) * step(-0.10, q.z));
    col = mix(col, lt, step(sdCone(a, vec3(0.19, -0.14, 0.44), vec3(0.25, -0.30, 0.56), 0.055, 0.022), 0.012));
    float crease = abs(mod(q.y + 0.03, 0.10) - 0.05) - 0.008;
    col = mix(col, uShade, aa(crease) * step(0.52, q.z) * step(abs(q.x), 0.15) * step(q.y, -0.05) * step(-0.36, q.y));
  } else if(c == 56){
    // Octopus: a few lighter spots over the brow.
    float spots = min(length(q - vec3(-0.22, 0.50, 0.34)) - 0.085, min(length(q - vec3(0.05, 0.56, 0.30)) - 0.06, length(q - vec3(0.27, 0.44, 0.36)) - 0.07));
    col = mix(col, mix(uBase, uLight, 0.5), aa(spots));
  } else if(c == 73){
    // Clippy: the eyeballs are light.
    col = mix(col, uLight, aa(length(vec3(abs(q.x - 0.095) - 0.255, q.y - 0.38, q.z - 0.04)) - 0.168));
  } else if(c == 58){
    // Hedgehog: a lighter face and belly inside the spikes, and a dark nose on the snout.
    col = mix(col, mix(uBase, uLight, 0.5), aa((length((q.xy - vec2(0.0, -0.14)) / vec2(0.46, 0.44)) - 1.0) * 0.44) * step(0.2, q.z));
    col = mix(col, uLine, aa((length((q.xy - vec2(0.0, -0.02)) / vec2(0.06, 0.045)) - 1.0) * 0.045) * step(0.6, q.z));
  } else if(c == 19){
    // dark gills under the cap, a pale stem, and pale spots that wrap over the cap
    float brim = q.y - 0.34 + 0.32 * dot(q.xz, q.xz);
    float under = aa(brim);
    col = mix(col, uShade, under);
    col = mix(col, mix(uBase, uLight, 0.86), aa(max(q.y - 0.30, length(q.xz) - 0.445)));
    vec3 n = q - vec3(0.0, 0.27, 0.0);
    float spots = length(n - vec3(-0.30, 0.34, 0.44)) - 0.15;
    spots = min(spots, length(n - vec3(0.24, 0.20, 0.55)) - 0.10);
    spots = min(spots, length(n - vec3(0.56, 0.24, 0.20)) - 0.13);
    spots = min(spots, length(n - vec3(-0.56, 0.27, 0.14)) - 0.10);
    spots = min(spots, length(n - vec3(0.10, 0.51, 0.05)) - 0.12);
    spots = min(spots, length(n - vec3(-0.25, 0.28, -0.45)) - 0.15);
    spots = min(spots, length(n - vec3(0.40, 0.22, -0.40)) - 0.13);
    col = mix(col, uLight, aa(spots) * (1.0 - under));
  } else if(gemOf(c) >= 0){
    float t = gemTone(gemOf(c), q);
    // paler facets lean toward white; deeper ones go past the usual shade, as volcanic glass does
    col = t > 0.0 ? mix(col, uLight, t * 0.62) : mix(col, uShade, smoothstep(0.0, 0.5, -t)) * mix(1.0, 0.62, smoothstep(0.35, 1.0, -t));
  }
  return col;
}

vec3 paintBody(vec3 q){
  vec3 col = paintChar(uCA, q);
  if(uMorph > 0.001) col = mix(col, paintChar(uCB, q), uMorph);
  return col;
}

vec3 calcNormal(vec3 p){
  const vec2 e = vec2(0.0015, -0.0015);
  return normalize(e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x + e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x);
}
float softShadow(vec3 ro, vec3 rd){
  float res = 1.0, t = 0.03;
  for(int i = 0; i < 14; i++){
    float h = map(ro + rd * t).x;
    res = min(res, 9.0 * h / t);
    t += clamp(h, 0.03, 0.2);
    if(res < 0.01 || t > 2.2) break;
  }
  return clamp(res, 0.0, 1.0);
}
float calcAO(vec3 p, vec3 n){
  float occ = 0.0, sca = 1.0;
  for(int i = 1; i <= 4; i++){
    float h = 0.035 * float(i);
    occ += (h - map(p + n * h).x) * sca;
    sca *= 0.7;
  }
  return clamp(1.0 - 2.4 * occ, 0.0, 1.0);
}

vec3 shade(vec3 p, vec3 rd, float m){
  vec3 nor = calcNormal(p);
  vec3 q = toLocal(p);
  vec3 alb; float gloss = 0.10; float sp = 16.0;
  if(m < 0.5){
    alb = paintBody(q);
    if(gGem >= 0){ gloss = 0.26; sp = 46.0; }  // a satin sheen, between clay and glass
  }
  else if(m < 1.5) alb = uShade;
  else if(m < 2.5){ alb = uLine; gloss = 0.22; sp = 36.0; }
  else if(m < 3.5) alb = uOnLine;
  else if(m < 5.5){ alb = mix(uLine, uOnLine, gVisor); gloss = 0.4; sp = 30.0; }
  else if(m < 6.5){ alb = mix(uLine, uOnLine, gVisor); gloss = 0.22; sp = 36.0; }
  else if(m < 8.5) alb = mix(uOnLine, uLine, gVisor);
  else if(m < 9.5){ alb = vec3(0.098); gloss = 0.22; sp = 36.0; }
  else if(m < 10.5) alb = vec3(0.98);
  // The pencil keeps its own colours whatever the agent's colour is.
  else if(m < 11.5) alb = vec3(0.97, 0.78, 0.26);                              // shaft
  else if(m < 12.5) alb = vec3(1.0, 0.57, 0.675);                              // eraser
  else if(m < 13.5){ alb = vec3(0.80, 0.81, 0.84); gloss = 0.4; sp = 30.0; }   // metal band
  else alb = vec3(0.93, 0.79, 0.60);                                           // bare wood

  vec3 L = normalize(vec3(-0.45, 0.78, 0.55));
  float dif = smoothstep(-0.45, 0.85, dot(nor, L));
  float sh = softShadow(p + nor * 0.012, L);
  float ao = calcAO(p, nor);
  float lit = dif * mix(0.5, 1.0, sh) * mix(0.55, 1.0, ao);
  vec3 dark = pow(alb, vec3(1.75)) * 0.72 + alb * 0.08;
  vec3 col = mix(dark, alb, lit);
  col += alb * 0.07 * max(0.0, dot(nor, normalize(vec3(0.6, -0.4, 0.5))));
  col += gloss * pow(max(dot(nor, normalize(L - rd)), 0.0), sp) * sh;
  float fr = pow(1.0 - max(dot(nor, -rd), 0.0), 3.0);
  col += fr * 0.16 * sqrt(alb);
  return col;
}

void main(){
  vec2 uv = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
  uv = uv * uView.z + uView.xy;
  gPx = 2.2 * 1.07 * uView.z / uRes.y;

  Kit A = kitFor(uCA), B = kitFor(uCB);
  float k = uMorph;
  gEye = mix(A.eye, B.eye, k); gEyeTilt = mix(A.tilt, B.tilt, k); gHat = mix(A.hat, B.hat, k); gEyeShape = mix(A.shape, B.shape, k);
  gDome = mix(A.dome, B.dome, k); gSlab = mix(A.slab, B.slab, k); gBox = mix(A.box, B.box, k); gEar = mix(A.ear, B.ear, k); gHeadX = mix(A.headX, B.headX, k);
  vec3 flags = mix(A.flags, B.flags, k);
  gVisor = flags.x; gSquare = flags.y; gFrog = flags.z;
  gTaper = mix(A.taper, B.taper, k); gLean = mix(A.lean, B.lean, k);
  int lead = k < 0.5 ? uCA : uCB;
  gGem = gemOf(lead);

  vec3 ro = vec3(0.0, 0.8, 6.5);
  vec3 f = normalize(-ro);
  vec3 rt = normalize(cross(f, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, f);
  vec3 rd = normalize(f * length(ro) + (uv.x * rt + uv.y * up) * 1.07);

  float t = 4.6; float md = 1e3; float mt = t; float m = -1.0; bool hit = false;
  for(int i = 0; i < 96; i++){
    vec2 h = map(ro + rd * t);
    if(h.x < md){ md = h.x; mt = t; m = h.y; }
    if(h.x < 0.0002 * t){ hit = true; mt = t; m = h.y; break; }
    t += h.x;
    if(t > 9.0) break;
  }

  vec3 col = vec3(0.0); float alpha = 0.0;
  float edge = gPx * 0.75;
  if(hit) alpha = 1.0;
  else if(md < edge) alpha = 1.0 - md / edge;
  if(alpha > 0.0){
    col = shade(ro + rd * mt, rd, m);
    // In an accessory tile the character fades to a ghost, so that the piece
    // it wears stands out. Its body, parts and eyes fade; what it wears does not.
    if(uGhost > 0.0 && m < 5.75) alpha *= 1.0 - uGhost;
  }

  float ground = 0.0;
  if(uGround > 0.0 && rd.y < 0.0){
    vec3 g = ro + rd * ((-0.735 - ro.y) / rd.y);
    ground = uGround * 0.2 * smoothstep(1.25, 0.25, length(vec2(g.x / 0.56, g.z / 0.44)));
  }
  col = clamp(col, 0.0, 1.0);
  outColor = vec4(col * alpha, alpha + ground * (1.0 - alpha));
}`;

let gl = null;
let glCanvas = null;
let uni = {};
let state = 'untried';
const MAX = 720;
const active = new Set();

function setupProgram() {
  uni = {};
  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  gl.bindVertexArray(gl.createVertexArray());
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(prog, i);
    uni[name] = gl.getUniformLocation(prog, name);
  }
  gl.disable(gl.BLEND);
}

function init() {
  if (state !== 'untried') return state === 'ok' || state === 'lost';
  state = 'failed';
  try {
    glCanvas = document.createElement('canvas');
    glCanvas.width = glCanvas.height = MAX;
    gl = glCanvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return false;
    glCanvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      state = 'lost';
    });
    glCanvas.addEventListener('webglcontextrestored', () => {
      try {
        setupProgram();
        state = 'ok';
        for (const redraw of active) redraw();
      } catch (err) {
        state = 'failed';
        console.error('Clay renderer restore failed:', err);
      }
    });
    setupProgram();
    state = 'ok';
  } catch (err) {
    console.error('Clay renderer unavailable:', err);
  }
  return state === 'ok';
}

export const clayAvailable = () => init();

const REST = restPose();
// The view: centre x, centre y and zoom. The hero steps back a little to make
// room for its ground shadow.
const FRAME = [0, 0.143, 0.867];
const FRAME_GROUND = [0, 0.085, 0.925];
// The ghosted character of an accessory tile. What it wears is drawn in ink on
// paper, as on any light colour.
const GHOST = { base: '#b4b4b4', shade: '#9a9a9a', light: PAPER, line: INK, onLine: PAPER };

// The frame keeps headroom above the body for hats, which leaves the body low
// in its box. Lifting the canvas by half the spare headroom puts the body in
// the middle; a tall hat then rises out of the top of the box. Measured from
// the floor to a typical crown, as a share of the box height.
const FLOOR = -0.72 / 1.07, CROWN = 0.58 / 1.07;
const lift = ([, y, zoom]) => (y + zoom - CROWN - (FLOOR - (y - zoom))) / (4 * zoom);
const frameOf = (opts) => opts.ground ? FRAME_GROUND : FRAME;
const viewOf = (opts) => {
  const [x, y, zoom] = frameOf(opts);
  return [x, y, zoom * (opts.bleed || 1)];
};

function draw(ctx, px, look, pose, opts) {
  if (state !== 'ok' || !gl || gl.isContextLost()) return;
  const p = pose || REST;
  gl.viewport(0, 0, px, px);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);

  // The ghosted character of an accessory tile is a plain grey, whatever colour the agent is.
  const c = opts.ghost ? GHOST : roles(look.color);
  gl.uniform2f(uni.uRes, px, px);
  gl.uniform3fv(uni.uView, viewOf(opts));
  gl.uniform1i(uni.uCA, look.a);
  gl.uniform1i(uni.uCB, look.b);
  gl.uniform1f(uni.uMorph, look.morph);
  gl.uniform1i(uni.uHead, HEAD[look.head] || 0);
  gl.uniform1i(uni.uFace, FACE[look.face] || 0);
  gl.uniform1i(uni.uBody, BODY[look.body] || 0);
  gl.uniform3fv(uni.uBase, rgb(c.base));
  gl.uniform3fv(uni.uShade, rgb(c.shade));
  gl.uniform3fv(uni.uLine, rgb(c.line));
  gl.uniform3fv(uni.uLight, rgb(c.light));
  gl.uniform3fv(uni.uOnLine, rgb(c.onLine));

  const pitch = p.nod * 0.4 + p.eyeY * 0.16;
  const yaw = p.eyeX * 0.32;
  const roll = (-p.tilt * Math.PI) / 180;
  const cx = Math.cos(pitch), sx = Math.sin(pitch);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cz = Math.cos(roll), sz = Math.sin(roll);
  // Row-major R = Rz·Rx·Ry; uploaded as column-major it becomes Rᵀ, the world→local rotation.
  gl.uniformMatrix3fv(uni.uRot, false, [
    cz * cy - sz * sx * sy, -sz * cx, cz * sy + sz * sx * cy,
    sz * cy + cz * sx * sy, cz * cx, sz * sy - cz * sx * cy,
    -cx * sy, sx, cx * cy,
  ]);
  const unit = 1.07 / 60; // rig units to scene units
  const sq = p.squash;
  gl.uniform2f(uni.uOffset, p.shake * unit, p.bob * unit - p.nod * 0.02);
  gl.uniform2f(uni.uScale, (1 - 0.007 * p.breath) * (1 + 0.08 * sq), (1 + 0.014 * p.breath) * (1 - 0.1 * sq));
  gl.uniform4f(uni.uEye, p.eyeX, -p.eyeY, p.openL, p.openR);
  gl.uniform1f(uni.uMood, p.mood);
  const RAD = Math.PI / 180;
  gl.uniform2f(uni.uSway, p.swing * RAD, Math.max(-0.3, Math.min(0.3, 1.1 * p.lift * RAD)));
  gl.uniform1f(uni.uEyeScale, p.eyeScale);
  // The contact shadow tightens and fades as the body leaves the ground.
  gl.uniform1f(uni.uGround, opts.ground ? Math.max(0.35, 1 - p.bob / 14) : 0);
  gl.uniform1f(uni.uGhost, opts.ghost ? 0.8 : 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  ctx.clearRect(0, 0, px, px);
  ctx.drawImage(glCanvas, 0, MAX - px, px, px, 0, 0, px, px);
}

export function createClay(host, cfg, opts = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'avatar-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.transform = `translateY(${((-100 * lift(frameOf(opts))) / (opts.bleed || 1)).toFixed(1)}%)`;
  host.append(canvas);
  const ctx = canvas.getContext('2d');
  const first = (CHAR[cfg.character] ?? 0);
  const look = { a: first, b: first, morph: 0, color: cfg.color, head: cfg.head, face: cfg.face, body: cfg.body };
  let px = 0;

  function resize() {
    const css = host.clientWidth || 48;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    // Small avatars are supersampled so interior edges stay clean.
    const next = Math.min(MAX, Math.round(css * Math.max(dpr, 2) * (css < 72 ? 2 : 1)));
    if (next !== px) {
      px = next;
      canvas.width = canvas.height = px;
    }
  }
  resize();

  // Stills are drawn once, so redraw them if their box changes size later
  // (for example when they were created before being attached).
  let lastPose = null;
  const watch = opts.animated === false && 'ResizeObserver' in window ? new ResizeObserver(() => lastPose && api.render(lastPose)) : null;
  watch?.observe(host);

  const api = {
    update(next, instant = false) {
      const target = (CHAR[next.character] ?? 0);
      if (target !== look.b || instant) {
        // Stills, and swaps to a different agent, cut straight to the new character.
        if (opts.animated === false || instant) {
          look.a = look.b = target;
          look.morph = 0;
        } else {
          look.a = look.morph > 0.5 ? look.b : look.a;
          look.b = target;
          look.morph = 0;
        }
      }
      look.color = next.color;
      look.head = next.head;
      look.face = next.face;
      look.body = next.body;
      cfg = next;
    },
    render(pose, dt = 0) {
      if (look.a !== look.b) {
        look.morph = Math.min(1, look.morph + dt / MORPH);
        if (look.morph >= 1) {
          look.a = look.b;
          look.morph = 0;
        }
      }
      const eased = look.morph * look.morph * (3 - 2 * look.morph);
      lastPose = pose;
      resize();
      draw(ctx, px, { ...look, morph: eased }, pose, opts);
    },
    destroy() {
      active.delete(redraw);
      watch?.disconnect();
      canvas.remove();
    },
  };
  const redraw = () => api.render(lastPose || REST, 0);
  active.add(redraw);
  return api;
}

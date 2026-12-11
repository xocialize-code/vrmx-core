// 4×4 matrices, column-major as in glTF. Just what the item writer and the checker need.

export const IDENTITY = Object.freeze([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/**
 * The length of a vector of two, three or more parts: the same number in every JavaScript engine. `Math.hypot` is
 * left to each engine to approximate, and V8's and JavaScriptCore's give another last digit on about one call in
 * five, so what was built with it was not the same bytes in a browser and in the Mac app. These are V8's steps, each
 * of them exactly rounded everywhere: the largest part taken out, the squares summed with Kahan's compensation, one
 * square root. So it gives what `Math.hypot` gives in V8, bit for bit (tested on six million sets of numbers), and
 * what was made in V8 until now is made the same.
 */
export function hypot(a, b, c) {
  const n = arguments.length;
  if (n === 3) {
    a = Math.abs(a); b = Math.abs(b); c = Math.abs(c);
    let max = 0;
    if (a > max) max = a;
    if (b > max) max = b;
    if (c > max) max = c;
    if (max === Infinity) return Infinity;
    if (a !== a || b !== b || c !== c) return NaN;
    if (max === 0) return 0;
    const qa = a / max, qb = b / max, qc = c / max;
    const s1 = qa * qa, t2 = qb * qb, s2 = s1 + t2, t3 = qc * qc - ((s2 - s1) - t2);
    return Math.sqrt(s2 + t3) * max;
  }
  if (n === 2) {
    a = Math.abs(a); b = Math.abs(b);
    let max = 0;
    if (a > max) max = a;
    if (b > max) max = b;
    if (max === Infinity) return Infinity;
    if (a !== a || b !== b) return NaN;
    if (max === 0) return 0;
    const qa = a / max, qb = b / max;
    return Math.sqrt(qa * qa + qb * qb) * max;
  }
  let max = 0, nan = false;
  for (let i = 0; i < n; i++) { const x = Math.abs(+arguments[i]); if (x !== x) nan = true; else if (x > max) max = x; }
  if (max === Infinity) return Infinity;
  if (nan) return NaN;
  if (max === 0) return 0;
  let sum = 0, comp = 0;
  for (let i = 0; i < n; i++) { const q = Math.abs(+arguments[i]) / max, t = q * q - comp, pre = sum + t; comp = (pre - sum) - t; sum = pre; }
  return Math.sqrt(sum) * max;
}

export function multiply(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  return o;
}

/** A node's local matrix from its `matrix` or translation / rotation (x, y, z, w) / scale. */
export function localMatrix(node) {
  if (Array.isArray(node.matrix) && node.matrix.length === 16) return node.matrix.slice();
  const [tx, ty, tz] = node.translation || [0, 0, 0];
  const [x, y, z, w] = node.rotation || [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale || [1, 1, 1];
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * sx, 2 * (xy + wz) * sx, 2 * (xz - wy) * sx, 0,
    2 * (xy - wz) * sy, (1 - 2 * (xx + zz)) * sy, 2 * (yz + wx) * sy, 0,
    2 * (xz + wy) * sz, 2 * (yz - wx) * sz, (1 - 2 * (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

/** Parent of every node: Map(child → parent). */
export function parents(nodes) {
  const p = new Map();
  (nodes || []).forEach((n, i) => (Array.isArray(n.children) ? n.children : []).forEach((c) => p.set(c, i)));
  return p;
}

/** World matrix of node i at rest (its ancestors' locals composed). Cycles are cut off. */
export function worldMatrix(nodes, i, parentOf = parents(nodes)) {
  const chain = [];
  const seen = new Set();
  for (let n = i; n !== undefined && !seen.has(n); n = parentOf.get(n)) {
    seen.add(n);
    chain.push(n);
  }
  let m = IDENTITY.slice();
  for (let k = chain.length - 1; k >= 0; k--) m = multiply(m, localMatrix(nodes[chain[k]]));
  return m;
}

/** General 4×4 inverse; null when singular. */
export function invert(m) {
  const inv = new Array(16);
  inv[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10];
  inv[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10];
  inv[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9];
  inv[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9];
  inv[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10];
  inv[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10];
  inv[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9];
  inv[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9];
  inv[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6];
  inv[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6];
  inv[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5];
  inv[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5];
  inv[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6];
  inv[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6];
  inv[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5];
  inv[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5];
  const det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
  if (Math.abs(det) < 1e-20) return null;
  for (let i = 0; i < 16; i++) inv[i] /= det;
  return inv;
}

export const transformPoint = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];

export const transformDir = (m, d) => [
  m[0] * d[0] + m[4] * d[1] + m[8] * d[2],
  m[1] * d[0] + m[5] * d[1] + m[9] * d[2],
  m[2] * d[0] + m[6] * d[1] + m[10] * d[2],
];

/** The rotation of a matrix as a unit quaternion [x, y, z, w] (its axes' lengths are taken out; w is not negative). */
export function rotationOf(m) {
  // (lengths by a square root of a sum of squares, never Math.hypot: its last digit is not the same in every engine,
  // and what is written from this must be)
  const c = [0, 4, 8].map((o) => { const l = Math.sqrt(m[o] * m[o] + m[o + 1] * m[o + 1] + m[o + 2] * m[o + 2]) || 1; return [m[o] / l, m[o + 1] / l, m[o + 2] / l]; });
  const m00 = c[0][0], m10 = c[0][1], m20 = c[0][2], m01 = c[1][0], m11 = c[1][1], m21 = c[1][2], m02 = c[2][0], m12 = c[2][1], m22 = c[2][2];
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4]; }
  else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s]; }
  else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s]; }
  const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]) || 1, sg = q[3] < 0 ? -1 : 1;
  return q.map((x) => (sg * x) / l);
}

/** Round a matrix to 7 significant digits so float noise doesn't make two equal placements differ. */
export const tidy = (m) => m.map((v) => (Math.abs(v) < 1e-9 ? 0 : Number(v.toPrecision(7))));

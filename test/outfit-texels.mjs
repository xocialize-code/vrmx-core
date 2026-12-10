// What a baked part shows, read back on the part's own surface as built (`position`, `normal` and `index`, not the
// rest shapes the bake reads), for tests that ask where on the cloth a colour came out and how large a mark is.

/**
 * Each texel of a bake `b` of `part` that a triangle covers. → { W, H, cloth, at, facing }: cloth[o] the cloth a
 * texel stands for (m², −1 where no triangle covers it), at[3o…] its place and facing[3o…] its unit normal there.
 */
export function texelsOf(part, b) {
  const { width: W, height: H, uv } = b, I = part.index, P = part.position, N = part.normal;
  const cloth = new Float32Array(W * H).fill(-1), at = new Float32Array(W * H * 3), facing = new Float32Array(W * H * 3);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], q = I[t + 1], c = I[t + 2];
    const ax = uv[2 * a] * W, ay = uv[2 * a + 1] * H, bx = uv[2 * q] * W, by = uv[2 * q + 1] * H, cx = uv[2 * c] * W, cy = uv[2 * c + 1] * H;
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-9) continue;
    const ux = P[3 * q] - P[3 * a], uy = P[3 * q + 1] - P[3 * a + 1], uz = P[3 * q + 2] - P[3 * a + 2];
    const vx = P[3 * c] - P[3 * a], vy = P[3 * c + 1] - P[3 * a + 1], vz = P[3 * c + 2] - P[3 * a + 2];
    const each = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / Math.abs(d);
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(H - 1, Math.floor(Math.max(ay, by, cy))); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(W - 1, Math.floor(Math.max(ax, bx, cx))); x++) {
        const w0 = ((by - cy) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy)) / d, w1 = ((cy - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy)) / d, w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const o = y * W + x;
        cloth[o] = each;
        let len = 0;
        for (let k = 0; k < 3; k++) {
          at[3 * o + k] = w0 * P[3 * a + k] + w1 * P[3 * q + k] + w2 * P[3 * c + k];
          facing[3 * o + k] = w0 * N[3 * a + k] + w1 * N[3 * q + k] + w2 * N[3 * c + k];
          len += facing[3 * o + k] ** 2;
        }
        len = Math.sqrt(len) || 1;
        for (let k = 0; k < 3; k++) facing[3 * o + k] /= len;
      }
    }
  }
  return { W, H, cloth, at, facing };
}

/**
 * The marks a bake shows: a mark is the touching texels nearer `mark` than `ground` (colours as [r, g, b] bytes), a
 * whole one touches no edge of the part's UVs. → the whole marks' areas on the cloth in m², sorted
 */
export function markAreas(part, b, ground, mark) {
  const { W, H, cloth } = texelsOf(part, b), rgb = b.rgb;
  const way = mark.map((v, k) => v - ground[k]), len = way.reduce((s, v) => s + v * v, 0);
  const on = (o) => cloth[o] >= 0 && way.reduce((s, v, k) => s + (rgb[3 * o + k] - ground[k]) * v, 0) / len > 0.5;
  const seen = new Uint8Array(W * H), areas = [];
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || !on(s)) continue;
    let area = 0, whole = true;
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const o = stack.pop(), x = o % W, y = (o - x) / W;
      area += cloth[o];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy, o2 = yy * W + xx;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || cloth[o2] < 0) whole = false;
        else if (!seen[o2] && on(o2)) { seen[o2] = 1; stack.push(o2); }
      }
    }
    if (whole) areas.push(area);
  }
  return areas.sort((x, y) => x - y);
}

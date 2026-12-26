// The few pieces of three.js's math that front-motion.js uses (Vector3, Quaternion, Matrix4),
// written out here with the same names and the same maths as three.js, so the site needs no
// library, npm or CDN. Matrices are 4x4, stored column by column in `elements`, like three.js
// and WebGL. Only the methods front-motion.js calls are here.

export class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  clone() { return new Vector3(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
  cross(v) {
    const ax = this.x, ay = this.y, az = this.z;
    this.x = ay * v.z - az * v.y; this.y = az * v.x - ax * v.z; this.z = ax * v.y - ay * v.x;
    return this;
  }
  lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
  length() { return Math.sqrt(this.lengthSq()); }
  normalize() { return this.multiplyScalar(1 / (this.length() || 1)); }
  distanceTo(v) { const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z; return Math.sqrt(dx * dx + dy * dy + dz * dz); }
  applyMatrix4(m) {
    const x = this.x, y = this.y, z = this.z, e = m.elements;
    const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
    this.x = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
    this.y = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
    this.z = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
    return this;
  }
}

export class Quaternion {
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
  setFromAxisAngle(axis, angle) { // axis must be unit length
    const s = Math.sin(angle / 2);
    this.x = axis.x * s; this.y = axis.y * s; this.z = axis.z * s; this.w = Math.cos(angle / 2);
    return this;
  }
  setFromUnitVectors(from, to) { // both unit length
    let r = from.dot(to) + 1;
    if (r < Number.EPSILON) { // opposite directions: turn half way round any perpendicular axis
      r = 0;
      if (Math.abs(from.x) > Math.abs(from.z)) { this.x = -from.y; this.y = from.x; this.z = 0; this.w = r; }
      else { this.x = 0; this.y = -from.z; this.z = from.y; this.w = r; }
    } else {
      this.x = from.y * to.z - from.z * to.y; this.y = from.z * to.x - from.x * to.z;
      this.z = from.x * to.y - from.y * to.x; this.w = r;
    }
    return this.normalize();
  }
  normalize() {
    let l = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w);
    if (l === 0) { this.x = this.y = this.z = 0; this.w = 1; }
    else { l = 1 / l; this.x *= l; this.y *= l; this.z *= l; this.w *= l; }
    return this;
  }
}

export class Matrix4 {
  constructor() { this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
  clone() { const m = new Matrix4(); m.elements = this.elements.slice(); return m; }
  makeTranslation(x, y, z) { this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]; return this; }
  makeScale(x, y, z) { this.elements = [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]; return this; }
  makeRotationFromQuaternion(q) {
    const { x, y, z, w } = q, x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    this.elements = [1 - (yy + zz), xy + wz, xz - wy, 0, xy - wz, 1 - (xx + zz), yz + wx, 0,
      xz + wy, yz - wx, 1 - (xx + yy), 0, 0, 0, 0, 1];
    return this;
  }
  multiply(m) { // this = this * m
    const a = this.elements, b = m.elements, o = new Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    this.elements = o;
    return this;
  }
}

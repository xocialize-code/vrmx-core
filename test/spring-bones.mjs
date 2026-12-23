// Spring bones for the tests of the live view (src/edit/three/live.js), which needs three-vrm's and must not depend on
// it: VRMC_springBone 1.0's algorithm (sphere and capsule colliders, no centre) behind the calls three-vrm's
// VRMSpringBoneManager has. What matters here is when the rest pose is read: setInitState() takes it, and the tail, from
// the bone as it is at that moment; reset() puts the bone and the tail back to it; update() turns the bone from it.
// Checked against the engine's three-vrm (3.5.5) on 2026-12-23: a swinging skirt and a hair of 148 joints, 300 frames of
// motion, every joint within 0.01 degrees.
import * as THREE from 'three';

class Joint {
  constructor(bone, child, j, colliderGroups) {
    Object.assign(this, { bone, child, colliderGroups, tail: new THREE.Vector3(), prev: new THREE.Vector3(), restMatrix: new THREE.Matrix4(), restRotation: new THREE.Quaternion(), axis: new THREE.Vector3() });
    this.settings = { hitRadius: j.hitRadius ?? 0, stiffness: j.stiffness ?? 1, gravityPower: j.gravityPower ?? 0, gravityDir: new THREE.Vector3().fromArray(j.gravityDir ?? [0, -1, 0]), dragForce: j.dragForce ?? 0.5 };
    bone.matrixAutoUpdate = false; // as three-vrm: the springs write the bone's matrix
  }
  place() {
    this.bone.updateMatrix();
    this.bone.updateWorldMatrix(true, false);
  }
  tailHere() {
    this.tail.copy(this.child.position).applyMatrix4(this.bone.matrixWorld);
    this.prev.copy(this.tail);
  }
  setInitState() {
    this.place();
    this.restMatrix.copy(this.bone.matrix);
    this.restRotation.copy(this.bone.quaternion);
    this.axis.copy(this.child.position).normalize();
    this.tailHere();
  }
  reset() {
    this.bone.quaternion.copy(this.restRotation);
    this.place();
    this.tailHere();
  }
  update(dt) {
    this.place();
    const { hitRadius, stiffness, gravityPower, gravityDir, dragForce } = this.settings;
    const at = new THREE.Vector3().setFromMatrixPosition(this.bone.matrixWorld);
    // to where the child was before this bone's parents moved it on, as three-vrm measures it
    const length = at.distanceTo(new THREE.Vector3().setFromMatrixPosition(this.child.matrixWorld));
    const rest = new THREE.Matrix4().multiplyMatrices(this.bone.parent.matrixWorld, this.restMatrix);
    const next = this.tail.clone().addScaledVector(this.tail.clone().sub(this.prev), 1 - dragForce)
      .addScaledVector(this.axis.clone().transformDirection(rest), stiffness * dt).addScaledVector(gravityDir, gravityPower * dt);
    const onLength = () => next.sub(at).normalize().multiplyScalar(length).add(at);
    onLength();
    for (const g of this.colliderGroups) for (const c of g.colliders) {
      const from = c.localToWorld(c.shape.offset.clone());
      if (c.shape.tail) { // the nearest place on the capsule's line
        const line = c.localToWorld(c.shape.tail.clone()).sub(from);
        from.addScaledVector(line, Math.max(0, Math.min(1, next.clone().sub(from).dot(line) / (line.lengthSq() || 1))));
      }
      const out = next.clone().sub(from), deep = c.shape.radius + hitRadius - out.length();
      if (deep > 0) { next.addScaledVector(out.normalize(), deep); onLength(); }
    }
    this.prev.copy(this.tail);
    this.tail.copy(next);
    this.bone.quaternion.setFromUnitVectors(this.axis, next.applyMatrix4(rest.invert()).normalize()).premultiply(this.restRotation);
    this.place();
  }
}

/**
 * A model's springs, from its json and the object of each of its nodes, at rest as they are now. Joints come parent
 * first, as a spring lists them. state: true gives the manager getState and setState, which the engine's three-vrm
 * has and pixiv's own hasn't.
 */
export function springBones(json, objs, { state = true } = {}) {
  const ext = json.extensions?.VRMC_springBone || {};
  const colliders = (ext.colliders || []).map((c) => {
    const s = c.shape.sphere || c.shape.capsule, o = new THREE.Object3D();
    o.shape = { offset: new THREE.Vector3().fromArray(s.offset || [0, 0, 0]), radius: s.radius ?? 0, ...(s.tail ? { tail: new THREE.Vector3().fromArray(s.tail) } : {}) };
    objs[c.node].add(o);
    return o;
  });
  const groups = (ext.colliderGroups || []).map((g) => ({ colliders: g.colliders.map((c) => colliders[c]) }));
  const joints = new Set((ext.springs || []).flatMap((s) => s.joints.slice(0, -1).map((j, k) => new Joint(objs[j.node], objs[s.joints[k + 1].node], j, (s.colliderGroups || []).map((g) => groups[g])))));
  const each = (f) => { for (const j of joints) f(j); };
  const manager = {
    joints, colliders,
    setInitState: () => each((j) => j.setInitState()),
    reset: () => each((j) => j.reset()),
    update: (dt) => each((j) => j.update(dt)),
  };
  if (state) {
    manager.getState = () => Float64Array.from([...joints].flatMap((j) => [...j.tail.toArray(), ...j.prev.toArray()]));
    manager.setState = (s) => { let i = 0; each((j) => { j.tail.fromArray(s, i); j.prev.fromArray(s, i + 3); i += 6; }); };
  }
  objs[0].updateWorldMatrix(true, true);
  manager.setInitState();
  return manager;
}

/** How far two rotations are apart, in degrees. */
export const turnBetween = (a, b) => THREE.MathUtils.radToDeg(a.angleTo(b));

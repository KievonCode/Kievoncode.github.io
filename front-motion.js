// Moves the front suspension and steering. All points are mm in the STEP file's axes
// (X back, Y up, Z left), left side of the car, wheels level and steering straight.
// (Site notes: this is the tested linkage code. Two changes: the import line (the site has no npm
// or CDN, so the same Vector3, Quaternion and Matrix4 come from three-math.js), and solveFront can
// take a separate lift for the right wheel, so the Drive button can show the car rolling in
// corners. Without it, both wheels get the same lift, exactly as before.
// model-viewer.js loads this file for the Suspension, Steering and Drive controls.)
import { Matrix4, Quaternion, Vector3 } from './three-math.js';
export { solveRear, REAR_SPIN } from './rear-motion.js';       // the rear suspension and drivetrain
export { solveWings, WING_REST, wingTargets } from './wing-motion.js'; // the active front and rear wings
export { spin, at, carry, swing };                             // rear-motion.js and wing-motion.js use these too

const v = (x, y, z) => new Vector3(x, y, z);
const X = v(1, 0, 0), Y = v(0, 1, 0);
const REST = {
  upperHinge: v(0, 44.3, 20), lowerHinge: v(0, 19.7, 20),      // hinge pins run along X
  upperBall: v(0, 44.3, 77.5), lowerBall: v(-2.16, 19.7, 78.2),
  steerOuter: v(11.08, 33.29, 77.78), steerInner: v(21.1, 33.3, 20),
  pushLower: v(3.54, 26.3, 56.83), pushUpper: v(15.31, 52.03, 12.9),
  pivot: v(23.06, 50.03, 16.31), pivotAxis: v(0, 0.8625, 0.506).normalize(),
  shockFront: v(23.06, 55.14, 7.6), shockRear: v(69.9, 53.44, 10.5),
};
const ARM = 16;                                                // swinging arm length
const STEER_LEFT = v(37.1, 0, 6), STEER_RIGHT = v(37.1, 0, -6);
const ROD_FRONT = v(37.1, 33.85, 6), ROD_REAR = v(124, 33.85, 6);
export const LIMITS = { lift: 6, steer: 6 };                   // mm each way

const about = (point, q) => new Matrix4().makeTranslation(point.x, point.y, point.z)
  .multiply(new Matrix4().makeRotationFromQuaternion(q))
  .multiply(new Matrix4().makeTranslation(-point.x, -point.y, -point.z));
const spin = (point, axis, angle) => about(point, new Quaternion().setFromAxisAngle(axis, angle));
const at = (p, m) => p.clone().applyMatrix4(m);
// Carries the rest line a0-b0 onto a-b without twisting it.
const carry = (a0, b0, a, b) => {
  const q = new Quaternion().setFromUnitVectors(b0.clone().sub(a0).normalize(), b.clone().sub(a).normalize());
  return new Matrix4().makeTranslation(a.x, a.y, a.z)
    .multiply(new Matrix4().makeRotationFromQuaternion(q))
    .multiply(new Matrix4().makeTranslation(-a0.x, -a0.y, -a0.z));
};
// Smallest turn of p about an axis that puts it `length` away from target.
const swing = (p, origin, axis, target, length) => {
  const q = p.clone().sub(origin), w = target.clone().sub(origin);
  const along = axis.clone().multiplyScalar(q.dot(axis)), out = q.clone().sub(along);
  const a = w.dot(out), b = w.dot(axis.clone().cross(out));
  const c = (q.lengthSq() + w.lengthSq() - length * length) / 2 - w.dot(along);
  const mid = Math.atan2(b, a), d = Math.acos(Math.max(-1, Math.min(1, c / Math.hypot(a, b))));
  const wrap = (t) => Math.atan2(Math.sin(t), Math.cos(t));
  const [t1, t2] = [wrap(mid + d), wrap(mid - d)];
  return Math.abs(t1) < Math.abs(t2) ? t1 : t2;
};

function solveLeft(lift, steer) {
  const R = REST, back = ARM - Math.sqrt(ARM * ARM - steer * steer);
  const lowerArm = spin(R.lowerHinge, X, -Math.asin(lift / (R.lowerBall.z - R.lowerHinge.z)));
  const lowerBall = at(R.lowerBall, lowerArm);
  const upperArm = spin(R.upperHinge, X,
    swing(R.upperBall, R.upperHinge, X, lowerBall, R.upperBall.distanceTo(R.lowerBall)));
  const upperBall = at(R.upperBall, upperArm);
  const steerInner = R.steerInner.clone().add(v(back, 0, steer));
  const tilt = carry(R.lowerBall, R.upperBall, lowerBall, upperBall);
  const kingpin = upperBall.clone().sub(lowerBall).normalize();
  const knuckle = spin(lowerBall, kingpin, swing(at(R.steerOuter, tilt), lowerBall, kingpin,
    steerInner, R.steerOuter.distanceTo(R.steerInner))).multiply(tilt);
  const steeringLink = carry(R.steerInner, R.steerOuter, steerInner, at(R.steerOuter, knuckle));
  const pushLower = at(R.pushLower, lowerArm);
  const pivot = spin(R.pivot, R.pivotAxis,
    swing(R.pushUpper, R.pivot, R.pivotAxis, pushLower, R.pushUpper.distanceTo(R.pushLower)));
  const shockFront = at(R.shockFront, pivot);
  return {
    upperArm, lowerArm, knuckle, steeringLink, pivot,
    pushrod: carry(R.pushLower, R.pushUpper, pushLower, at(R.pushUpper, pivot)),
    shockShaft: carry(R.shockFront, R.shockRear, shockFront, R.shockRear),
    shockBody: carry(R.shockRear, R.shockFront, R.shockRear, shockFront),
  };
}

// lift and steer in mm, -6 to 6 (liftRight: the right wheel's own lift; the same as lift if left out).
// Returns one Matrix4 per moving group.
export function solveFront(lift, steer, liftRight = lift) {
  const mirror = new Matrix4().makeScale(1, 1, -1), right = solveLeft(liftRight, -steer);
  for (const key in right) right[key] = mirror.clone().multiply(right[key]).multiply(mirror);
  const turn = Math.asin(steer / ARM), back = ARM - Math.sqrt(ARM * ARM - steer * steer);
  const steeringArmRight = spin(STEER_RIGHT, Y, turn), front = at(ROD_FRONT, steeringArmRight);
  const reach = ROD_REAR.x - ROD_FRONT.x, side = ROD_REAR.z - front.z;
  const rear = v(front.x + Math.sqrt(reach * reach - side * side), ROD_REAR.y, ROD_REAR.z);
  return {
    left: solveLeft(lift, steer), right,
    center: {
      steeringArmLeft: spin(STEER_LEFT, Y, turn), steeringArmRight,
      steeringBar: new Matrix4().makeTranslation(back, 0, steer),
      servoRod: carry(ROD_FRONT, ROD_REAR, front, rear),
      servoRodEnd: new Matrix4().makeTranslation(rear.x - ROD_REAR.x, 0, 0),
    },
  };
}

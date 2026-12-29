// Moves the rear suspension and turns the drivetrain. All points are mm in the STEP file's axes
// (X back, Y up, Z left), left side of the car, wheels level. front-motion.js passes solveRear and
// REAR_SPIN on to model-viewer.js, which uses them for the Suspension and Drive controls.
import { Matrix4, Vector3 } from './three-math.js';
import { spin, at, carry, swing } from './front-motion.js';

const v = (x, y, z) => new Vector3(x, y, z);
const X = v(1, 0, 0);
const REST = {
  upperHinge: v(339, 52, 25), lowerHinge: v(321, 20.5, 28),    // hinge screws run along X
  upperBall: v(339, 55, 73), lowerBall: v(321, 20, 73),
  toeOuter: v(356, 42.2, 73), toeInner: v(356, 40.6, 25),
  pushLower: v(311, 37.5, 57), pushUpper: v(325.7176, 52.7137, 20.9354),
  pivot: v(315.4, 53.7, 17.9), pivotAxis: v(0, 0.95106, 0.30902).normalize(),
  shockRear: v(315.4, 57.7172, 5.5363), shockFront: v(268.4008, 57.801, 5.2785),
  driveInner: v(339, 39, 20.1359), driveOuter: v(339, 32.5, 76.7641),
  wheel: v(339, 32.5, 96.6),
};
// Parts that turn with the rear wheels: a point on the axis, its direction, and turns per wheel turn
// (gear teeth: ring 38 on pinion 13, then 29 on the motor's 14). driveshaft is the left one's axis.
export const REAR_SPIN = {
  rearDriveshaft: { at: [339, 39, 20.1359], axis: [0, -0.11403, 0.99348], turns: 1 },
  rearDiff: { at: [339, 39, 0], axis: [0, 0, 1], turns: 1 },
  rearPinion: { at: [308, 39, 0], axis: [1, 0, 0], turns: -38 / 13 },
  rearMotorGear: { at: [305, 27.6, 0], axis: [1, 0, 0], turns: 38 / 13 * 29 / 14 },
};

// Both arms and the hub for one angle of the lower arm; the toe link holds the hub straight.
function corner(angle) {
  const R = REST, rearLowerArm = spin(R.lowerHinge, X, angle), lowerBall = at(R.lowerBall, rearLowerArm);
  const rearUpperArm = spin(R.upperHinge, X,
    swing(R.upperBall, R.upperHinge, X, lowerBall, R.upperBall.distanceTo(R.lowerBall)));
  const upperBall = at(R.upperBall, rearUpperArm);
  const tilt = carry(R.lowerBall, R.upperBall, lowerBall, upperBall);
  const kingpin = upperBall.clone().sub(lowerBall).normalize();
  const rearHub = spin(lowerBall, kingpin, swing(at(R.toeOuter, tilt), lowerBall, kingpin,
    R.toeInner, R.toeOuter.distanceTo(R.toeInner))).multiply(tilt);
  return { rearLowerArm, rearUpperArm, rearHub };
}

function solveLeft(lift) {
  const R = REST;
  // the lower arm angle that puts the middle of the wheel exactly `lift` higher
  const miss = (angle) => at(R.wheel, corner(angle).rearHub).y - R.wheel.y - lift;
  let a0 = 0, m0 = -lift, a1 = -lift / (R.lowerBall.z - R.lowerHinge.z), m1 = miss(a1);
  for (let i = 0; i < 8 && Math.abs(m1) > 1e-6 && m1 !== m0; i++) {
    const a2 = a1 - m1 * (a1 - a0) / (m1 - m0);
    a0 = a1; m0 = m1; a1 = a2; m1 = miss(a1);
  }
  const m = corner(a1), pushLower = at(R.pushLower, m.rearLowerArm);
  const rearPivot = spin(R.pivot, R.pivotAxis,
    swing(R.pushUpper, R.pivot, R.pivotAxis, pushLower, R.pushUpper.distanceTo(R.pushLower)));
  const shockRear = at(R.shockRear, rearPivot);
  // the driveshaft slides in and out of the differential along its axis as the wheel moves
  const driveOuter = at(R.driveOuter, m.rearHub), dx = driveOuter.x - R.driveInner.x, dy = driveOuter.y - R.driveInner.y;
  const driveInner = v(R.driveInner.x, R.driveInner.y, driveOuter.z -
    Math.sqrt(R.driveInner.distanceTo(R.driveOuter) ** 2 - dx * dx - dy * dy));
  return {
    ...m, rearPivot,
    rearToeLink: carry(R.toeInner, R.toeOuter, R.toeInner, at(R.toeOuter, m.rearHub)),
    rearPushrod: carry(R.pushLower, R.pushUpper, pushLower, at(R.pushUpper, rearPivot)),
    rearShockShaft: carry(R.shockRear, R.shockFront, shockRear, R.shockFront),
    rearShockBody: carry(R.shockFront, R.shockRear, R.shockFront, shockRear),
    rearDriveshaft: carry(R.driveInner, R.driveOuter, driveInner, driveOuter),
  };
}

// Lift of each rear wheel in mm, -6 to 6. Returns one Matrix4 per moving group and side.
export function solveRear(liftLeft, liftRight = liftLeft) {
  const mirror = new Matrix4().makeScale(1, 1, -1), left = solveLeft(liftLeft), right = solveLeft(liftRight);
  for (const key in right) right[key] = mirror.clone().multiply(right[key]).multiply(mirror);
  return { left, right };
}

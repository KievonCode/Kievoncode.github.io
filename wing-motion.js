// Moves the active wings. All points are mm in the STEP file's axes (X back, Y up, Z left), left side
// of the car, with the wings as saved in CAD. front-motion.js passes solveWings, WING_REST and
// wingTargets on to model-viewer.js, which uses them for the Wings demo and while driving.
import { Matrix4, Vector3 } from './three-math.js';
import { spin, at, carry, swing } from './front-motion.js';

const v = (x, y, z) => new Vector3(x, y, z);
const X = v(1, 0, 0), Y = v(0, 1, 0), Z = v(0, 0, 1), DEG = Math.PI / 180;
// Every wing position runs from 0 (least drag: front fins flat, rear flap open) to 1 (most grip:
// fins steep, flap closed). WING_REST is the position the CAD is saved in.
export const WING_REST = { front: 0.5, flap: 0.5 };
const TRAVEL = { front: 34 * DEG, flap: 34 * DEG };            // top fin 14 to 48 degrees, flap 22 to 56
const REST = {
  low: v(-103, 21, 0), mid: v(-89.5, 28.4, 0), top: v(-76, 36, 0),            // fin shafts, along Z
  link1Top: v(-78.8, 40.85, 10.2), link1Mid: v(-93.15, 34.722, 10.2),           // top fin turns the middle one
  link2Mid: v(-95.559, 31.487, 3.8), link2Low: v(-112.088, 25.631, 3.8),      // middle fin turns the bottom one
  servo: v(-40.1, 0, 7.5), horn: v(-40.1, 48.2, 15.7), finBall: v(-72, 43, 11.1),
  flap: v(407, 96, 0), flapBall: v(397.28, 78.607, 0),
  flapServo: v(0, 46, 5.25), flapHorn: v(400.85, 46, -6.75),
};

function solveFins(position) {
  const R = REST, near = (p, z) => v(p.x, p.y, z);             // the shaft point level with a joint
  const wingTop = spin(R.top, Z, (position - WING_REST.front) * TRAVEL.front);
  const link1Top = at(R.link1Top, wingTop);
  const wingMid = spin(R.mid, Z,
    swing(R.link1Mid, near(R.mid, 10.2), Z, link1Top, R.link1Mid.distanceTo(R.link1Top)));
  const link2Mid = at(R.link2Mid, wingMid);
  const wingLow = spin(R.low, Z,
    swing(R.link2Low, near(R.low, 3.8), Z, link2Mid, R.link2Low.distanceTo(R.link2Mid)));
  const finBall = at(R.finBall, wingTop);
  const wingHorn = spin(R.servo, Y, swing(R.horn, R.servo, Y, finBall, R.horn.distanceTo(R.finBall)));
  return {
    wingTop, wingMid, wingLow, wingHorn,
    wingLink1: carry(R.link1Top, R.link1Mid, link1Top, at(R.link1Mid, wingMid)),
    wingLink2: carry(R.link2Mid, R.link2Low, link2Mid, at(R.link2Low, wingLow)),
    wingRod: carry(R.horn, R.finBall, at(R.horn, wingHorn), finBall),
  };
}

// Positions 0 to 1 for the left front fins, right front fins and rear flap. One Matrix4 per group.
export function solveWings(left, right, flapPosition) {
  const R = REST, mirror = new Matrix4().makeScale(1, 1, -1), r = solveFins(right);
  for (const key in r) r[key] = mirror.clone().multiply(r[key]).multiply(mirror);
  const flap = spin(R.flap, Z, (flapPosition - WING_REST.flap) * TRAVEL.flap), flapBall = at(R.flapBall, flap);
  const flapHorn = spin(R.flapServo, X, swing(R.flapHorn, R.flapServo, X, flapBall, R.flapHorn.distanceTo(R.flapBall)));
  return { left: solveFins(left), right: r,
    center: { flap, flapHorn, flapRod: carry(R.flapHorn, R.flapBall, at(R.flapHorn, flapHorn), flapBall) } };
}

// Where the wings should be. brake: 0 to 1. corner: -1 (hard left) to 1 (hard right), from how much of
// the tires' grip the corner uses. The tighter the corner, the more they move: the front fins on the
// inside go steepest, the ones on the outside less, and the rear flap closes.
export function wingTargets(brake, corner) {
  const ramp = (x, a, b) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  const b = ramp(brake, 0.1, 0.45), c = ramp(Math.abs(corner), 0.12, 0.75), inside = Math.max(b, c), outside = Math.max(b, 0.4 * c);
  return corner > 0 ? { left: outside, right: inside, flap: Math.max(b, ramp(Math.abs(corner), 0.08, 0.3)) }
    : { left: inside, right: outside, flap: Math.max(b, ramp(Math.abs(corner), 0.08, 0.3)) };
}

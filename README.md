# Portfolio site

A static site for GitHub Pages: plain HTML, CSS and JavaScript, with no build step.
All text lives in `data.js`; `main.js` builds every page from it. To preview, open the folder
in VS Code and use Live Preview (opening the HTML file straight from disk can't load the 3D models).

## Updating the 3D printed formula car

Everything about this project is one block in `data.js`, starting at the comment
`3D PRINTED FORMULA CAR`. The home page card and `rc-car.html` both read it, so change it there
and both stay in step.

### Update the page

The page is kept short on purpose: the 3D view, then `About the Project`, `Done So Far` and
`What’s Next`. Each step is a short title and one plain line:

```js
["Electronics", "Find places and design mounts for the steering servo, battery and electronics."],
```

When a step is finished, move its line from `What’s Next` to `Done So Far` and reword it. Steps with
`done: true` in their section get check marks; the others are numbered. Then update the two lines at
the top of the block, which show on the home page card and the page:

```js
status: "In progress: designing it in CAD",
updated: "January 2027",
```

### Replace the 3D model

1. Export the new assembly from SolidWorks as STEP and save it over
   `_cad/step/CarAssembly_smooth-intake_website.step` (a new name also works: change the path near the top of
   `_cad/build_model.py`). Keep the original file where it is on your computer. Folders starting
   with `_` aren't published by GitHub Pages, so visitors only get the converted model, never the
   STEP file. (The STEP file is still visible to anyone browsing the GitHub repo.)
2. Convert it (needs Python 3 and `pip install gmsh numpy`, no CAD software):

   ```
   python _cad/build_model.py
   ```

   This writes `models/front.json`. It keeps every part as its own mesh, centres the assembled model
   on 0, 0, 0 and lists every part with its copy number. Parts inside a subassembly (like the hubs)
   are named by the part, not the subassembly. At the end it checks `models/front-moves.json` and
   **stops with an error** listing any part that is missing, used twice, or not in the model.
   The mesh fineness is set by the three `Mesh.MeshSize...` lines. It is fine (about 1.2 million
   triangles, a 21 MB file) so curved parts look smooth; a coarser mesh (`MeshSizeFromCurvature` 8,
   `MeshSizeMax` 8) is about 480 000 triangles and 10 MB, and lighter on phones.
3. Fix any errors in `models/front-moves.json`. It has two parts:

   ```json
   {"groups": {"corner": [{"move": [0, 0, 85], "from": 0.5, "to": 0.68}]},
    "parts": [
     {"part": "FLKnuckle", "copy": 1, "right": ["FRKnuckle", 1], "label": "Front knuckle", "type": "printed", "motion": "knuckle", "groups": ["corner"]},
     {"part": "screw_M3x12_socket-head.step", "copy": 1, "right": ["screw_M3x12_socket-head.step", 4], "label": "Upper ball joint screw, M3",
      "type": "bought", "groups": ["corner"], "moves": [{"move": [0, 65, 0], "from": 0.6, "to": 0.76}]}]}
   ```

   - Each part is matched by its STEP name plus its copy number, counting from 1 for each name in
     the order the converter prints them. Names must match exactly, including endings like `.step`
     and `^FrontAssembly`.
   - A part's moves are the moves of every group it names plus its own `moves`. An entry with
     neither stays still (the chassis).
   - `right` is the matching part on the car's right side. It gets the same label, type and moves,
     with every Z value negated (group moves too).
   - `move` is a distance in mm: X points to the back of the car, Y is up, Z points to the car's
     left. `from` and `to` are slider positions (0 = assembled, 1 = exploded); each move eases in
     between them. The explode slider only slides parts; it never rotates them.
   - `type` is `printed` (purple) or `bought` (metal gray); a part with "tire" in its name is drawn
     as rubber.
   - `motion` is the suspension or steering group the part moves with when Suspension or Steering
     is on: `knuckle`, `upperArm`, `lowerArm`, `steeringLink`, `pushrod`, `pivot`, `shockShaft`,
     `shockBody`, or the centre groups `steeringBar`, `steeringArmLeft`, `steeringArmRight`,
     `servoRod`, `servoRodEnd`. The rear groups are `rearHub` (the hub, wheel, axle and its bearings),
     `rearUpperArm`, `rearLowerArm`, `rearToeLink`, `rearPushrod`, `rearPivot`, `rearShockShaft`,
     `rearShockBody` and `rearDriveshaft`; `rearDiff`, `rearPinion` and `rearMotorGear` only turn, with
     the wheels while Drive plays. The wing groups are `wingTop`, `wingMid`, `wingLow`, `wingLink1`,
     `wingLink2`, `wingHorn`, `wingRod` (front, each side), `flap`, `flapHorn` and `flapRod`; they move
     with the Wings button and while Drive plays. Leave it out and the part never moves with them. The linkages are in
     `front-motion.js`, `rear-motion.js` and `wing-motion.js` (tested code, kept as it is;
     `three-math.js` gives them the three.js maths they need). `wingTargets` in `wing-motion.js` decides
     how the wings react to braking and corners. Their points are in the STEP file's own mm, so if the suspension
     geometry changes in CAD, those files need new points.
   - The Covers menu shows and hides the covers, each with its own toggle. Nose cover shows and hides
     the parts in the `noseCover` group (the nose cover and its screws; the group has no moves of its
     own). Parts in the `cover` group (the front cover, the top cover with the halo, and their screws)
     are the other two: Main cover shows and hides the ones also in the `topCover` group (the top cover
     with the halo and its screws); Front cover shows and hides the rest.
   - The Views menu has camera views (Normal, Front suspension, Rear suspension, Front wing, Rear wing).
     Each one orbits round its own parts, picked by group in `VIEWS` in model-viewer.js, and the parts
     in the way fade to see-through (clicks go through them). Drag and zoom work as normal; Reset goes
     back to Normal. If you rename a group or a part named there, update `VIEWS` too.
   - Realistic graphics (`graphics: "realistic"` in `data.js`, drawn by `car-graphics.js`, WebGL2):
     one colour per part, because each part prints in one colour (`materialFor` in `car-graphics.js`:
     Western purple for the nose, front and top covers, the fixed rear wing and the middle and bottom
     front wing fins; white for the endplates, side plates and top front wing fin; black for the rest;
     tires rubber, screws, rods and bearings steel). The car drives round a circuit at golden hour (a low,
     warm sun: `SUN` and `SUN_COL` in `car-graphics.js`), with the car's long shadow, rubber and tire marks, kerbs, a starting grid, plain concrete and
     white barriers with catch fences, grass, grandstands, a hotel, water, light beams, depth of
     field, bloom and a colour grade. The circuit fades away for
     Play and the exploded view, and the car is lit like a studio shot. The Camera menu picks Orbit,
     Trackside (a camera on the outside of every corner; the one at the next corner follows the car)
     or Cockpit (above the airbox). The lens is always a digital camera that sets itself: the
     aperture by the shot and the exposure by how much sun and floodlight reaches the car (kept bright
     enough to see the car: `meterT` in `car-graphics.js`). Motion blur is off (`lens.shutter` in
     model-viewer.js) because it slowed the page down. Tap a part to focus on it. In Orbit, anything standing
     between the camera and the car (a wall, a fence) is cut away so the car stays in view; the
     trackside cameras look through the fence instead. With the circuit showing, the orbit camera
     stops at road level. The tires have an offset V tread drawn by the shader (`uTire` in
     `car-graphics.js`; 30 V's round each tire).
     Browsers without WebGL2 keep the CAD look. The cockpit camera sits just above the highest point
     of `Top cover and halo`, so keep that part's name.
   - Speed on phones and laptops: `car-graphics.js` picks one of three quality levels (`LEVELS`)
     from the device (phones and software rendering get the lowest, built-in graphics the middle),
     then lowers the resolution, and then the level, if frames get slow. Each level has a drawing
     distance (`far`: 70 m, 120 m or 200 m at the model's size); past it the circuit fades into the
     warm haze and isn't drawn. Without multisampling the picture is smoothed with FXAA.
   - The circuit is built in the browser (`buildWorld` in `car-graphics.js`) from a simple layout:
     `models/circuit/track.json` (`track: ...` in `data.js`) and `models/circuit/ground.png` (the
     ground seen from above: grass, asphalt and paved ground in red, green and blue; black is water).
     Its textures are drawn on canvases when the page opens (`TEX` in `car-graphics.js`). The circuit
     is made up (not a real track) by `_cad/make_track.py`:
     ```
     python _cad/make_track.py
     ```
     `LAYOUT` near the top lists the straights and corners (length, angle and radius in real
     metres); two straights marked `FIX` are stretched so the lap closes, and the last corner turns
     whatever is left of 360 degrees. `M` sizes it to the car (75 mm per real metre). It also finds
     the racing line (as little turning as possible, using the whole road, straightening early out
     of corners), the road height and tilt, the barriers, the grandstands, pits, hotel and buildings
     (as blocks), the floodlights and the 10 grid slots (`grid`; the car starts on pole). It saves
     `_cad/circuit_check.png` to check the layout by eye.
   - The lap time is `lapTime` in `track.json`: the lap length divided by `AVG_SPEED` in
     make_track.py (4 m/s, 1:16 now). `RACE` in model-viewer.js works out speeds from grip, braking
     and power limits along the racing line, then scales them so the lap takes that long. Without
     `track.json` the car drives the old made-up loop (`madeUp` in `RACE`).
   - Sound (`makeSound` in model-viewer.js, made with Web Audio, no sound files): the brushless
     motor's tone, pitched from its speed (about 19,000 rpm at top speed), louder on the throttle;
     each servo (left wing, right wing, flap, and the steering servo, which isn't modelled) has its own
     voice, pitched a little apart, with a click when it starts, so more servos moving is louder (Wings,
     Steering and Drive); the tires squeal in the hardest corners (above 70% of the lap's most
     sideways force). In the trackside cameras it all gets quieter with the car's distance. It starts on the first
     tap or key in the viewer (browsers need that), pauses off screen or in a hidden tab, and the
     Sound button turns it off.
   - Suspension, Drive and the lift slider stop the body at the first point that would touch the
     ground (`liftMax` in model-viewer.js).
   - For a new part, move fasteners first, along their own axis, and then the parts they hold.
   - If you added or removed solids before a part with the same name, its copy number shifts:
     check that every copy still points at the right part (hover it on the page to see its label).
   - The Labels button names only the parts listed in `labelParts` in `data.js`; hover or tap
     names any part.
4. Refresh `rc-car.html`, drag the slider from Assembled to Exploded and back, tap a few parts, and
   turn on Suspension and Steering, assembled and exploded, to check that the joints stay together.
5. If the model looks different, update the images: `images/rc-car-front-cover-still.png` (shown
   at the top of the page only if the browser can't run the 3D view) and
   `images/rc-car-front-cover.png` (the image on the home page card). Screenshots of the assembled
   view at the start angle work for both.
6. Update the text: the `Done So Far` and `What’s Next` steps, and the `status` and `updated` lines,
   so the home page card matches the page.

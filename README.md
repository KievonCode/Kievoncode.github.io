# Portfolio site

A static site for GitHub Pages: plain HTML, CSS and JavaScript, with no build step.
All text lives in `data.js`; `main.js` builds every page from it. To preview, open the folder
in VS Code and use Live Preview (opening the HTML file straight from disk can't load the 3D models).

## Updating the 3D printed formula car

Everything about this project is one block in `data.js`, starting at the comment
`3D PRINTED FORMULA CAR`. The home page card and `rc-car.html` both read it, so change it there
and both stay in step.

### Add a build log entry

In the `Build Log` section, add an entry at the **top** of `log` (newest first):

```js
{ date: "January 2027", title: "Front suspension CAD", items: [
  "What you did, one short line each",
  "Another thing you finished"] },
```

Then update the two lines at the top of the block, which show on the home page card and the page:

```js
status: "In progress: front suspension CAD",
updated: "January 2027",
```

If the work also changes what's done, add it to the `Done` group in `Progress So Far`, and take it
out of the `In progress` group.

### Move a roadmap item to done

In `What's Next`, change the item's `status`. Use exactly one of these three, which set its badge:

```js
{ title: "Front corner CAD", status: "Done", text: "..." },
```

`"Done"` (filled purple), `"In progress"` (purple outline) or `"Planned"` (gray). Then mark the
next item `"In progress"` and add a build log entry for it.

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
   The mesh fineness is set by the three `Mesh.MeshSize...` lines; it is kept coarse so the page
   stays smooth on phones.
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
6. Update the text: the `Front End` paragraph (part count), a build log entry, and the `status`
   and `updated` lines, so the home page card matches the page.

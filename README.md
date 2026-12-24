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
   `_cad/fl-corner/FLHubAssembly_website.step`. Keep the original file where it is on your computer.
   Folders starting with `_` aren't published by GitHub Pages, so visitors only get the converted
   model, never the STEP file. (The STEP file is still visible to anyone browsing the GitHub repo.)
2. Convert it (needs Python 3 and `pip install gmsh numpy`, no CAD software):

   ```
   python _cad/build_model.py
   ```

   This writes `models/fl-corner.json`, keeps every part as its own mesh, centres the model on
   0, 0, 0, and lists every part with its copy number. At the end it checks the moves file and
   prints a `WARNING` for any part with no entry (it stays in place) or any entry with no part.
3. Fix the warnings in `models/fl-corner-moves.json`. Each part is matched by its STEP name plus its
   copy number, counting from 1 in the order the parts appear in the STEP tree (the converter prints
   them in that order). Names must match exactly, including a trailing `.step`.

   ```json
   {"part": "screw_M3x12_socket-head.step", "copy": 1, "label": "Top ball joint screw, M3", "type": "bought",
    "steps": [{"move": [0, 65, 0], "from": 0.35, "to": 0.6}]}
   ```

   - `move` is a distance in mm: +Y is up, +Z points out from the car to the wheel, -X is the front.
   - `from` and `to` are slider positions (0 = assembled, 1 = exploded). A part's offset is the sum of
     its steps, each eased in between its `from` and `to`. Parts only slide; they never rotate.
   - `type` is `printed` (purple) or `bought` (metal gray); a part with "tire" in its name is drawn
     as rubber.
   - For a new part, move fasteners first, along their own axis, and then the parts they hold.
   - If you added or removed solids before a part with the same name, its copy number shifts:
     check that every copy still points at the right part (hover it on the page to see its label).
4. Refresh `rc-car.html`, drag the slider from Assembled to Exploded and back, and tap a few parts.
5. If the model looks different from the front, update the still image and cover:
   `images/rc-car-front-corner-poster.png` (shown until the 3D view loads) and
   `images/rc-car-front-corner.png` (the cover at the top of the page). Screenshots of the assembled
   view at the start angle work for both.
6. Update the text: the `Front Left Corner` paragraph (part count), a build log entry, and the
   `status` and `updated` lines, so the home page card matches the page.

/* ALL SITE CONTENT LIVES HERE.
   Photos: put image files in the images/ folder, then replace an empty {} in a
   project's "photos" list with {src:"images/name.jpg", alt:"What it shows", caption:"Optional caption"}.
   Each project's photos correspond to its sections in order. A section can define
   its own "photos" list to override its matching project-level photo slot. */
window.SITE = {
  name: "Kevin Chang",
  tagline: "Mechanical and Artificial Intelligence Systems Engineering student at Western University",
  availability: "Open to Summer 2027 engineering internships",  // shown under the tagline on the home page; "" hides it
  email: "kevinchang1822@gmail.com",
  links: { linkedin: "https://www.linkedin.com/in/kevin-chang-99557b300", github: "https://github.com/kievoncode" },  // paste full URLs

  projects: [
    {
      id: "botbrawl", nav: "Bot Brawl", title: "Bot Brawl",
      meta: "Mechanical Weapons Team Lead",
      tools: ["OnShape", "SolidWorks", "FEA", "Mass properties", "3D printing"],
      cover: { src: "images/botbrawl-robot-cad.png", alt: "CAD model of the team's combat robot with the horizontal spinner weapon at the front", position: "50% 50%" },
      summary: "Developed asymmetrical horizontal spinner weapon blades and a modular weapon mount for quick blade swaps and pulley ratio changes, analyzed the blade and pulley using FEA, tested balance with 3D printed prototypes, taught team members the general concepts behind designing combat robot parts.",
      sections: [
        { heading: "My Role", text: [
          "I am the mechanical weapons team lead for WE First's Bot Brawl. This is the first year that the team is running, so I am responsible for doing the appropriate research and teaching the team members."],
          centered: true, photos: [] },
        { heading: "Teaching the Team", text: [
          "I teach team members the general concepts behind developing combat robot weapons:"],
          bullets: ["Gyroscopic effects", "Reusability of parts", "Bite angle", "Material selection"],
          photos: [] },
        { heading: "Asymmetric Weapon Blades", text: [
          "There are many benefits to using an asymmetric weapon blade rather than a symmetrical blade, however it introduces new design challenges. An asymmetric blade increases weapon bite and results in harder hits, however it wears unevenly and is difficult to balance.",
          "I modeled multiple asymmetric blades in OnShape, using mass tools to align the center of mass with the rotation axis, and tested the balance with 3D printed prototypes."],
          photos: [
            { src: "images/botbrawl-blade-prototype.jpg", alt: "3D-printed black asymmetric spinner blade prototype on a table", caption: "3D-printed asymmetric blade prototype" },
            { src: "images/botbrawl-blade-design.png", alt: "Dimensioned CAD sketch of the asymmetric spinner blade", caption: "Dimensioned blade design sketch" },
            { src: "images/botbrawl-blade-prototype-sketch-2.png", alt: "Dimensioned second sketch of the asymmetric spinner blade with angle, radius, and diameter callouts", caption: "Second asymmetric blade prototype sketch" }
          ] },
        { heading: "Modular Weapon Mount", text: [
          "The weapon blade and pulley need to be easy to swap between matches, whether a blade is damaged or the team wants to change the pulley ratio. I led the development of a two-part hub mount, where the blade is clamped between a top and bottom hub with two screws, the pulley fits onto the bottom hub, and the hub spins on a bearing at each end.",
          "The blade will be made from S7 tool steel, with the top and bottom hubs machined from aluminum and the pulley made from carbon fiber nylon. The pulley is intentionally the weakest point in the weapon system, which reduces the chances of damaging parts that are difficult to machine, such as the top hub, and if the pulley breaks we can just 3D print a replacement.",
          "I modeled the mount in OnShape and analyzed the weapon blade and pulley using linear static FEA studies in SolidWorks, which let me see both the stress and displacement of each part in one study."],
          // 3D view: models/weapon-mount.json is made from the OnShape STEP export (see model-viewer.js)
          model: {
            src: "models/weapon-mount.json",
            alt: "3D model of the weapon mount prototype",
            caption: "Weapon mount prototype - drag to rotate, slide to explode the assembly",
            parts: [["Top and bottom hubs", "mount"], ["Bearings", "bearing"], ["#6-32 screws", "screw"], ["Weapon blade", "blade"], ["Pulley", "pulley"]]
          },
          // shown under the 3D view, above the FEA images
          textAfter: [
            "For the pulley, I applied the torque from a 20 kN blade hit at 96 mm (about 1920 N·m) to the half of the teeth that the belt wraps around, along with the centrifugal load from spinning at 1100 rad/s. The peak stress was about 1.86 GPa at the key slots, far above the roughly 65 MPa yield strength of carbon fiber nylon, with a maximum displacement of about 1.65 mm, while the stress from spinning alone was negligible. In a real hit, the belt slips long before that torque reaches the pulley, which prevents damage to the motor and other components in the weapon drive."],
          photos: [
            { src: "images/botbrawl-blade-fea-stress.png", alt: "Von Mises stress plot of the weapon blade with the highest stress near the corners of the hub cutout", caption: "Weapon Blade - FEA Linear Static Study Results" },
            { src: "images/botbrawl-pulley-fea-displacement-top.png", alt: "Top view displacement plot of the pulley ring and its drive tabs", caption: "Pulley - FEA Linear Static Study Results (Top View)" },
            { src: "images/botbrawl-pulley-fea-displacement-side.png", alt: "Side view displacement plot of the pulley teeth with the belt loads shown", caption: "Pulley - FEA Linear Static Study Results (Side View)" }
          ] }
      ],
      photos: []
    },
    /* ===== 3D PRINTED FORMULA CAR (rc-car.html) =====
       Everything about this project is in this one block: the home page card and the project
       page both read it. See README.md, "Updating the 3D printed formula car", for how to add a
       build log entry, move a roadmap item to Done, or replace the 3D model. */
    {
      id: "rc-car", nav: "3D Printed Formula Car", title: "3D Printed Formula Car",
      meta: "Personal project",
      status: "In progress: active wing CAD done, electronics mounts next",   // shown on the home page card and at the top of the page
      updated: "December 30, 2026",                                     // date of the latest build log entry
      tools: ["SolidWorks", "3D printing"],
      card: { src: "images/rc-car-front-cover.png", alt: "CAD render of the 3D printed formula car so far, with its halo, sidepods and front suspension" },   // image on the home page card
      summary: "Designing a radio controlled, open wheel formula-style car from scratch at about 1/10 scale, with most of its structure 3D printed. So far I have modeled the front end, the chassis and most of the body in SolidWorks: the front suspension and steering, the chassis with a ground effect floor, the top cover with its halo, the rear suspension with its gearbox, and the front and rear wings, which move with small servos.",
      // The 3D view at the top of the page, in place of a photo. models/front.json is converted from the
      // SolidWorks STEP file in _cad/step/ by _cad/build_model.py; models/front-moves.json says how each
      // part slides apart and which parts move with the suspension and steering (front-motion.js, rear-motion.js).
      model: {
        src: "models/front.json",
        moves: "models/front-moves.json",
        motion: "front-motion.js",                       // adds the Suspension, Steering, Wings, Covers (nose, front, main), Views and Drive controls
        wheelParts: ["Tire, 64 x 27 mm", "Rim", "Wheel nut, M4", "Wheel hex, 12 mm",
          "Rear tire, 64 x 27 mm", "Rear rim", "Rear wheel nut, M4", "Rear wheel hex, 12 mm", "Rear axle"],   // these spin while Drive plays
        poster: "images/rc-car-front-cover-still.png",   // shown only if the browser can't run the 3D view
        view: "-1,0.6,0.9", labels: true,
        // the Labels button names only these parts (hover or tap names any part)
        labelParts: ["Top cover and halo", "Front cover", "Front chassis", "Mid chassis", "Rear chassis", "Tire, 64 x 27 mm",
          "Front hub cover", "Upper arm", "Lower arm", "Pushrod", "Shock body", "Steering bar",
          "Rear hub", "Rear upper arm", "Rear lower arm", "Rear shock body", "Gearbox, upper half", "Motor, 540 size",
          "Nose cover", "Front wing, fixed part", "Front wing endplate", "Front wing fin, top", "Rear wing flap (DRS)", "Rear wing side plate"],
        alt: "3D model of the car so far",
        caption: "The car so far - drag to rotate, slide or press Play to explode the assembly, turn on Suspension, Steering or Wings to see them move or press Drive, tap a part to see what it is",
        note: "The way the wings react is an idea shown in this 3D view, not tested control code. The shocks have no springs, and the shocks, wing servos, ball joints, tires, motor, gears, differential and driveshafts are approximate shapes.",
        parts: [["3D printed parts", "printed"], ["Bought hardware", "bought"], ["Tires", "tire"]]
      },
      sections: [
        { heading: "About the Project", text: [
          "I’m designing a radio controlled, open wheel formula-style car from scratch. It is about 1/10 scale, and most of its structure will be 3D printed. It is my own design and doesn’t follow any competition’s rules.",
          "The goal is a small platform for vehicle dynamics, aerodynamics and control. First I want a car that drives well, and then I’ll add moving aerodynamics, active suspension, torque vectoring and self driving."],
          facts: [
            ["Size", "40 to 50 cm long, and about 226 mm wide at the front over the tires"],
            ["Tires", "Bought RC tires, 64 mm across and 27 mm wide, on rims I design myself"],
            ["Suspension", "Double wishbones with inboard, F1 style shocks worked by pushrods, front and rear. The shocks are 53 mm long RC shocks."],
            ["Drivetrain", "Rear wheel drive in CAD: one 540 size motor, spur gears, a bevel gear differential and dogbone driveshafts, about 6 to 1 in total"],
            ["Tools", "SolidWorks for CAD, and 3D printing at Western University’s Morrissette Entrepreneurship makerspace. I plan to use Ansys for FEA and CFD."]
          ],
          photos: [] },
        { heading: "Front End", text: [
          "The first part of the car I modeled was the front left corner. I then mirrored it to make the right side and designed the front chassis section, the steering and the inboard front suspension, and added a smooth top cover, so the whole front of the car is done in CAD. I also built CAD models of the bought parts, like the bearings, screws, ball joints, axles, shocks and tires, so everything can be fitted together before I order anything."],
          photos: [] },
        { heading: "Progress So Far", id: "progress",
          progress: [
            { status: "Done", title: "Active front and rear wing CAD, December 30, 2026", items: [
              "Designed a nose with a removable cover, and a front wing with three fins on each side that tilt together",
              "Gave the left and right fins their own small servo, so each side can move by itself",
              "Designed a rear wing with one large flap that opens and closes like an F1 DRS flap, worked by a third servo",
              "Modeled the links, servo arms and ball joint rods that move them"] },
            { status: "Done", title: "Rear suspension and gearbox CAD, December 28, 2026", items: [
              "Designed the rear double wishbone suspension, with pushrods and inboard shocks lying low under the top cover",
              "Designed a two piece printed gearbox that holds the motor, the gears and the differential, and slides out of the back as one unit",
              "Chose the differential, gears and driveshafts to design around, and modeled approximate versions of them",
              "Made the rear hubs reach below the axle, so the lower arm holds them from further down",
              "Replaced every heat insert in the car with longer screws or with nuts",
              "Checked in CAD that nothing hits with the rear wheels moving 6 mm up and down"] },
            { status: "Done", title: "Chassis and body CAD, December 27, 2026", items: [
              "Designed the mid and rear chassis, with sidepods and a ground effect floor built in",
              "Designed a one piece top cover with a halo, roll hoop, camera mount and fin, held by six screws",
              "Joined the front and mid chassis with six screws, and joined the mid and rear chassis with six more",
              "Checked in CAD that the front tires clear the body with the wheels moving 6 mm up and down, at full steering",
              "Designed a printed cover for each front hub that looks like an F1 brake duct"] },
            { status: "Done", title: "Front end CAD, December 26, 2026", items: [
              "Mirrored the front left corner to make the right side",
              "Designed the front chassis section, a 50 x 50 mm square tube with 3 mm walls",
              "Designed the steering linkage",
              "Designed the inboard, F1 style front suspension with pushrods, pivots and shocks",
              "Designed separate bolted shock mounts with several mounting holes",
              "Chose the shocks: 53 mm long RC shocks",
              "Added a smooth top cover, held by four screws, and shaped the chassis sides to blend into it",
              "Checked in CAD that the new parts don’t get in the way with the wheels moving 6 mm up and down, and at full steering",
              "Supported the right steering pivot pin at both ends, and filled in old screw cutouts in the chassis side walls"] },
            { status: "Done", title: "Front left corner CAD, December 2026", items: [
              "Chose the scale, tires and overall layout",
              "Modeled the front left corner in SolidWorks: rim, knuckle, wheel bearings, axle, upper and lower arms, and ball joints (25 parts)",
              "Built CAD models of the bought parts so everything can be fitted together before I order",
              "Gave the upper and lower arms an upside down airfoil shape",
              "Set the lower arm slightly longer than the upper one for about 1.6 degrees of negative camber",
              "Added an angled ball joint mount on the lower arm for the pushrod"] },
            { status: "In progress", title: "Electronics mounts", items: [
              "The places for the battery, the electronics and the steering servo come next"] },
            { status: "Planned", title: "Not started yet", items: [
              "Nothing has been printed, ordered, assembled, driven or tested yet",
              "No full FEA or CFD has been run, so I don’t know yet how much downforce or drag the wings make. The pivots, mounts and rear hubs only have rough strength estimates",
              "The electronics mounts aren’t designed yet, the steering servo isn’t placed, and there is no control code for the wings"] }
          ],
          photos: [] },
        { heading: "How It’s Designed", text: [
          "The front chassis section is a 50 x 50 mm square tube with 3 mm walls. The suspension arm mounts sit inside the tube, so the outside stays smooth. A smooth top cover, held by four screws, sits on top, and I shaped the chassis sides to blend into it.",
          "The rest of the chassis is two more printed pieces, a mid section and a rear section. The sidepods and the floor are part of them. The floor has fences at the front and tunnels underneath that rise into a diffuser at the back, like a 2022 F1 car, while the halo, roll hoop and body follow the 2021 shape. One top cover closes the car and comes off with six screws. The model at the top of this page has 412 parts.",
          "Each front hub has a printed cover shaped like an F1 brake duct, with a scoop in front of the axle and a round plate behind the wheel. The ball joint screws hold it on, and a hole in it lets a hex key reach the axle.",
          "The suspension is a double wishbone setup with inboard, F1 style shocks. A pushrod from each lower arm turns a pivot, which squeezes a shock lying along the chassis. The shock mounts are separate bolted pieces with several mounting holes, so I can tune the suspension and replace a broken mount without reprinting the chassis. The shocks are 53 mm long RC shocks.",
          "The rear suspension works the same way, with the shocks low and in front of the axle so the top cover fits over them. A toe link behind the axle keeps each rear wheel pointing straight. The rear hubs reach below the axle, and the lower arms bolt to the chassis through a cutout in each side of the floor.",
          "One 540 size motor will drive the rear wheels. A small gear on the motor turns a larger one, which turns a bevel gear and the differential, and a driveshaft runs from the differential to each wheel. The motor turns about six times for each turn of the wheels. All of it sits in a printed gearbox in two halves that also carries the pivots and shocks, so I can slide the whole unit out of the back after taking out the screws and disconnecting the lower arms.",
          "The front and rear wings are active, and their look is based on the 2021 Mercedes F1 car. On each side of the nose, three fins sit above a fixed front wing. A servo inside the nose tilts the top fin through a rod with ball joints, and two links turn the other two fins with it. The top fin tilts from 14 to 48 degrees. The left and right sides move separately.",
          "The rear wing has a fixed element and one large flap between two side plates. A servo in the box under the wing turns the flap from 56 degrees, closed, to 22 degrees, open, to cut drag on straights like DRS on an F1 car.",
          "In the 3D view, the Wings button plays a short demo, and the wings also react while Drive plays. On a straight, the front fins lie flat and the rear flap is open. Under braking, everything goes steep. In a corner, the tighter the turn, the more the wings move, and the front fins on the inside go steepest. This is one idea for the control, and I haven’t picked the final one.",
          "I don’t use heat inserts anywhere, because I expect them to pull out of the plastic. Each screw either goes deep into the printed part or through it into a nut.",
          "For the steering, one bar on two short swinging arms, running on small bearings, steers both front wheels. A long rod will connect it to the servo. The right arm’s pivot pin is held at both ends, by the chassis floor and by a small bar from the side wall. I checked in CAD that the new parts don’t get in the way with the wheels moving 6 mm up and down, and at full steering. In the 3D view at the top of the page, the Suspension and Steering buttons show this normal suspension and steering moving through that range, front and rear.",
          "I gave the upper and lower arms an upside down airfoil shape. The lower arm is slightly longer than the upper one, 43.7 mm against 43 mm, which gives the wheel about 1.6 degrees of negative camber.",
          "The tires are bought RC tires, 64 mm across and 27 mm wide, and I designed the rims myself to fit them. Before ordering anything, I modeled the bought parts in CAD, so I can check that everything fits together in the assembly first."],
          photos: [] },
        { heading: "What’s Next", text: [
          "These are the steps I have planned for the car. The first four get a car that drives well; the last four are the goals that the platform is for. Apart from the wings, I haven’t chosen their hardware yet."],
          roadmap: [
            { title: "Front corner CAD", status: "Done", text: "Finished the suspension and steering, and mirrored it to the right side." },
            { title: "Chassis, rear end and bodywork", status: "In progress", text: "The chassis, floor, sidepods, top cover, rear suspension, gearbox and wings are done in CAD. The electronics mounts aren’t designed yet." },
            { title: "Simulation", status: "Planned", text: "FEA on the suspension arms, CFD on the wings and body." },
            { title: "Print, assemble and drive", status: "Planned", text: "Build a first radio controlled version." },
            { title: "Active aero", status: "In progress", text: "The wings and their servos are modeled in CAD, and the control code comes later. The left front wing, right front wing and rear wing each move independently with their own servo, to cut drag on straights, add downforce for braking and cornering, and use different left and right settings in turns." },
            { title: "Active suspension", status: "Planned", text: "Actuators that adjust the suspension while driving, to control roll, pitch and ride height." },
            { title: "Torque vectoring with hub motors", status: "Planned", text: "Motors in the wheel hubs, each controlled separately, so the car can send different torque to each wheel and help itself turn. The current parts plan uses a single motor, so this is a later version of the car." },
            { title: "Autonomous driving", status: "Planned", text: "Sensors and an onboard computer, so the car can follow a course by itself." }
          ],
          photos: [] },
        { heading: "Build Log", id: "build-log",
          // newest entry first
          log: [
            { date: "December 30, 2026", title: "Smoother sidepod intakes", items: [
              "Reshaped the edge of the sidepod intakes on the top cover into one smooth curve"] },
            { date: "December 30, 2026", title: "Active front and rear wings", items: [
              "Designed a new nose that bolts to the front chassis with four screws, with a cover that comes off to reach the servos",
              "Designed a front wing with three tilting fins on each side. Two links join the fins, and one servo per side turns them",
              "Designed a rear wing with a large DRS style flap, a servo in the box under it, and two side plates",
              "Used ball joints at both ends of every servo rod",
              "Added a Wings button to the 3D view, and made the wings react to braking and corners while Drive plays"] },
            { date: "December 28, 2026", title: "Rear suspension and gearbox", items: [
              "Designed the rear double wishbone suspension: a pushrod from each lower arm turns a pivot, which squeezes a shock lying low under the top cover",
              "Designed a printed gearbox in two halves around a 540 size motor, spur gears and a bevel gear differential, with a dogbone driveshaft to each wheel",
              "Lowered the joint between each rear hub and its lower arm, and moved the lower arm mounts to the chassis, with a cutout in the floor for each arm",
              "Replaced all the heat inserts with longer screws or nuts",
              "Supported the front of the shock mount and held the toe link mounts from both sides",
              "Checked in CAD that nothing hits with the rear wheels moving 6 mm up and down",
              "Replaced the placeholder rear wheels in the 3D view, so the real rear suspension moves when you press Suspension or Drive, and the driveshafts turn with the wheels"] },
            { date: "December 27, 2026", title: "Front hub covers", items: [
              "Designed a printed cover for each front hub, with a scoop in front of the axle and a slot that points air into the wheel",
              "Made each front hub 2 mm longer, so the axle clears the ball joint screws",
              "Lined up the front cover with the sidepods, so the tops sit flush",
              "Added a lock nut and a longer screw to each front steering ball joint"] },
            { date: "December 27, 2026", title: "Chassis, floor and top cover", items: [
              "Designed the mid and rear chassis, with the sidepods and a ground effect floor built in",
              "Shaped the floor with fences at the front, tunnels underneath and a diffuser at the back",
              "Designed the top cover with a halo, roll hoop, camera mount and rear fin. The halo’s front pillar slides into a slot in the front cover",
              "Joined the front chassis to the mid chassis with six screws",
              "Joined the mid chassis to the rear chassis with six more screws into heat inserts, and added placeholder rear wheels until the rear suspension is designed"] },
            { date: "December 26, 2026", title: "Steering pin support", items: [
              "Added a small bar to the front chassis that holds the top of the right steering pivot pin, so the pin is held at both ends",
              "Made that pin longer, and added a cap on top and a spacer ring under the bar",
              "Filled in old screw cutouts in the chassis side walls"] },
            { date: "December 26, 2026", title: "The whole front end is modeled", items: [
              "Mirrored the front left corner to make the right side",
              "Designed the front chassis section around a 50 x 50 mm square tube with 3 mm walls. The arm mounts sit inside it, so the outside stays smooth",
              "Designed the steering: one bar on two short swinging arms, running on small bearings, that steers both front wheels. A long rod will connect it to the servo",
              "Designed the inboard, F1 style front suspension: a pushrod from each lower arm turns a pivot, which squeezes a shock lying along the chassis",
              "The shock mounts are separate bolted pieces with several mounting holes, so I can tune the suspension and replace a broken mount without reprinting the chassis",
              "Chose the shocks: 53 mm long RC shocks",
              "Added a smooth top cover, held by four screws, and shaped the chassis sides to blend into it",
              "Checked in CAD that the new parts don’t get in the way with the wheels moving 6 mm up and down, and at full steering"] },
            { date: "December 2026", title: "Front left corner CAD", items: [
              "Chose the scale, tires and overall layout, and made a parts budget",
              "Modeled the front left corner in SolidWorks, a 25 part assembly",
              "Built CAD models of the bought parts: bearings, screws, ball joints, axle and tire",
              "Shaped the upper and lower arms as upside down airfoils, with the lower arm 43.7 mm long against the upper arm’s 43 mm for about 1.6 degrees of negative camber",
              "Added an angled ball joint mount on the lower arm for the pushrod",
              "Started on the front suspension: pushrod, rocker, shock and steering link"] }
          ],
          photos: [] }
      ],
      photos: []
    },
    {
      id: "baja", nav: "Baja", title: "Western Baja Racing",
      meta: "Rear Suspension Team Member",
      tools: ["SolidWorks", "3D splines", "In-context design"],
      cover: { src: "images/baja-car-on-track.jpg", alt: "Western Baja Racing car number 6 kicking up dirt on a wooded off-road course", position: "50% 50%" },
      summary: "Researched and designed routing of brake lines, modeled routing in CAD in coordination with other subsystems, redesigned the master cylinder mounting bracket to reduce torsion during hard braking.",
      sections: [
        { heading: "Brake Lines", text: [
          "I was tasked with routing the front and rear brake lines from the master cylinders to the calipers. I first looked at our two previous cars to see where the brake lines were routed and what obstacles might be in the way. Then I made multiple revisions of 3d sketches in SolidWorks to find the optimal route.",
          "I sketched each line path as a 3D spline in the assembly, then created the lines as an in-context part by sweeping along those paths."],
          photos: [
            { src: "images/baja-brake-lines-assembly.png", alt: "Brake lines routed through a Baja rear suspension assembly", caption: "Brake lines in the rear suspension assembly" },
            { src: "images/baja-brake-lines-routing.png", alt: "CAD view showing the 3D spline path for Baja brake-line routing", caption: "Brake line spline routing path" }
          ] },
        { heading: "Master Cylinder Bracket", text: [
          "I redesigned the mounting bracket for the front and rear master cylinders. The previous mount used a smaller size square tube with the master cylinders mounted directly on top of it. During hard braking, the force from the brake pedal created a large torsional moment on the tube, which led to poor strength.",
          "I modeled the new bracket in SolidWorks with the master cylinders mounted in front of a plate that spans between two chassis tubes, with gussets supporting them so the braking load is carried into the frame instead of twisting the mount."],
          photos: [
            { src: "images/baja-master-cylinder-bracket.png", alt: "CAD model of the front and rear master cylinders on a gusseted bracket mounted between two chassis tubes", caption: "Master cylinder bracket mounted between the chassis tubes" }
          ] }
      ],
      photos: []
    },
    {
      id: "formula", nav: "Formula", title: "Western Formula Racing",
      meta: "Mechanical Team Member",
      tools: ["SolidWorks", "FEA", "Carbon fiber layup"],
      // wide image at the top of the project page; "position" picks which part of the photo stays in the crop
      cover: { src: "images/formula-car-side.jpg", alt: "Side view of the Western Formula Racing car, number 105, parked in front of a university building", position: "65% 50%" },
      summary: "CAD and analyze components using FEA in SolidWorks, manufactured carbon fiber components, performed pre competition checklists.",
      sections: [
        { heading: "Rear Wing Swan Mount", text: [
          "The carbon fiber swan mount had catastrophically failed during the previous season, so the team replaced it with an aluminum mount temporarily. I was tasked with designing a new carbon fibermount that would be able to withstand the increased downforce of the new wing.",
          "I worked in a team to research concepts, design a new mount in SolidWorks, and analyze using FEA."],
          photos: [
            { src: "images/formula-rear-wing-mount-cad.jpg", alt: "CAD assembly showing the rear wing swan mount on the car", caption: "Rear Wing Swan Mount - CAD Model" },
            { src: "images/formula-rear-wing-fea-results.jpg", alt: "Stress simulation results for the rear wing swan mount with annotated arrows", caption: "Rear Wing Swan Mount - FEA Results" },
            { src: "images/formula-rear-wing-temporary-aluminum-mount.jpg", alt: "Temporary aluminum mount supporting the rear wing on the car", caption: "Rear Wing Swan Mount - Temporary Aluminum Mount" }
          ] },
        { heading: "Carbon Aerodynamic Components", text: [
          "I manufactured carbon aerodynamic components and assisted with the carbon layup process and sanding."],
          photos: [
            { src: "images/formula-carbon-aerodynamic-components.jpg", alt: "Carbon fiber aerodynamic components in the workshop during fabrication", caption: "Carbon aerodynamic components during fabrication" }
          ] },
        { heading: "Chassis Assembly", text: [
          "I assembled components on the chassis, including drilling mounting holes, mounting the rear jack bar and installing electrical components inside the chassis."],
          photos: [
            { src: "images/formula-chassis-assembly.jpg", alt: "Formula race car chassis in the workshop during assembly", caption: "Formula car chassis during assembly" }
          ] }
      ],
      photos: []
    },
    {
      id: "aquaponics", nav: "Aquaponics", title: "Aquaponics System",
      meta: "Design Team Member",
      tools: ["OnShape", "Engineering drawings"],
      cover: { src: "images/aquaponics-presentation-board.jpg", alt: "Aquaponics project presentation board at the showcase", position: "50% 40%" },
      summary: "Designed a modular aquaponics system, created full CAD model of the system and its components, presented final product at Western University's ES1050 showcase.",
      sections: [
        { heading: "Design Process", text: [
          "The team generated multiple concepts for an efficient aquaponics system running off local wastewater. After refining our ideas and deciding on a final design, I created a full CAD model of the system with all appropriate drawings and components."],
          photos: [
            { src: "images/aquaponics-design-isometric.png", alt: "Isometric CAD view of the modular aquaponics system", caption: "Aquaponics system isometric view" },
            { src: "images/aquaponics-design-grow-pod-holder.png", alt: "Square-cropped engineering drawing of the grow pod holder", caption: "Grow pod holder engineering drawing" },
            { src: "images/aquaponics-design-solar-panel-bracket.png", alt: "Square-cropped engineering drawing of the solar panel bracket", caption: "Solar panel bracket engineering drawing" },
            { src: "images/aquaponics-design-system-drawing.png", alt: "Square-cropped engineering drawing of the aquaponics system", caption: "Aquaponics system engineering drawing" }
          ] },
        { heading: "Presentation", text: [
          "Our design team presented our aquaponics system at Western University's ES1050 Design Showcase, and went through 3 judging sessions, where walked through our design process and answered questions about our final design."],
          photos: [
            { src: "images/aquaponics-presentation-board.jpg", alt: "Aquaponics project presentation board at the showcase", caption: "Aquaponics project presentation board" }
          ] }
      ],
      photos: []
    },
    {
      id: "quant-research", nav: "Quantitative Research", title: "Quantitative Research",
      meta: "Quantitative Analyst Intern",
      tools: ["Python", "Ollama", "DDGS", "Backtesting"],
      summary: "I developed Python tools to research supply chains and back-test trading strategies.",
      sections: [
        { heading: "Supply Chain Research", text: [
          "I Integrated a local large language model using Ollama to research upstream and downstream suppliers of a company. This model used DDGS to retrieve SEC documents (10-K, 10-Q, 8-K, etc.) and press reports related to a company, and use deductive reasoning to find which companies mentioned in the documents are suppliers to the company. The program then continues down a 6000 ticker list, and verifies that a previously listed upstream supplier also lists the company as a downstream supplier in its own list. All data is exported in CSV files."],
          photos: [] },
        { heading: "Correlation Analysis", text: [
          "Developed a program that takes CSV files of upstream and downstream suppliers for a company, uses historical EOD data on report dates to calculate the correlation between the company and its listed suppliers. This program runs through the same 6000 ticker list, outputting a single CSV file with the highest correlation company pairs."],
          photos: [] },
        { heading: "Backtesting", text: [
          "I used the high correlation company pairs to back-test multiple trading strategies using historical return data to see if a new strategy would have been successful if applied previously."],
          photos: [] }
      ],
      photos: []
    }
  ],

  experience: [
    { title: "Mechanical Weapons Team Lead", org: "WE First – Bot Brawl", location: "London, ON", dates: "November 2026 – Present", page: "botbrawl",
      bullets: [
        "Designed a 450g weapon for 110m/s tip speed at 18,000RPM across 5 asymmetric horizontal spinner blade iterations, balancing the center of mass and testing balance on 3D-printed prototypes",
        "Enabled quick blade swaps and pulley ratio changes with a two-part hub mount for the blade and pulley; used FEA to find weak points and analyze performance under impact",
        "Protected the electronics from hard impacts with a 3D-printed carbon fiber nylon pulley designed to slip the belt; SolidWorks FEA showed the 1.92kN·m blade impact torque far exceeds what the pulley can carry (limit of 70N·m), confirming the load must be absorbed by belt slip",
        "Led an 8 person weapons subteam to build our first combat robot weapon ahead of its first competition in early 2027",
        "Trained teammates on gyroscopic effects, part reusability, bite angle, and asymmetry in weapon design"] },
    { title: "Rear Suspension Team Member", org: "Western Baja Racing", location: "London, ON", dates: "October 2026 – Present", page: "baja",
      bullets: [
        "Reduced torsion on the master cylinder mounts during hard braking by redesigning the bracket so brake force loads the mount straight through, instead of 4in off its side",
        "Defined the front and rear brake line routes in a single CAD assembly around the new chassis, based on research of previous years’ cars and the new rulebook",
        "Designed and modeled 3 mounting tabs of varying specifications for suspension arms and shocks"] },
    { title: "Mechanical Team Member", org: "Western Formula Racing", location: "London, ON", dates: "September 2025 – November 2026", page: "formula",
      bullets: [
        "Validated a rear wing swan mount concept in FEA with a factor of safety of 5, replacing the failed one-piece mounts with smaller mounts and support struts",
        "Manufactured carbon fiber aerodynamic components through layup and sanding, and prepared 8 plates used to cut chassis end plates",
        "Mounted the rear jack bar and electrical components on the chassis, including drilling the mounting holes; completed mock safety and rulebook checks before competitions"] },
    { title: "Quantitative Analyst Intern", org: "LXC Technologies", location: "Remote", dates: "June 2026 – August 2026", page: "quant-research",
      bullets: [
        "Automated supply chain research for 6,000 companies by integrating a local LLM into a Python program that applied custom supplier criteria to every company, replacing manual company-by-company prompting",
        "Identified the strongest supplier relationships with a Python pipeline that fed the results into a correlation analysis against end-of-day earnings data from 2000-2026",
        "Backtested multiple trading strategies against historical data"] }
  ],

  education: [
    { title: "Bachelor of Engineering Science, Mechanical Engineering", org: "Western University", location: "London, ON", dates: "September 2025 – April 2030",
      bullets: ["Dean’s Honor List, 82.5% YWA, 83.8% Core YWA", "Certifications: Certified SolidWorks Associate (CSWA)"] },
    { title: "Bachelor of Engineering Science, Artificial Intelligence Systems Engineering", org: "Western University", location: "London, ON", dates: "September 2026 – April 2030",
      bullets: ["Dual degree with Mechanical Engineering"] }
  ],

  // Projects section of the resume (shown on resume.html)
  resumeProjects: [
    { title: "Aquaponics System", tools: "Onshape", dates: "January 2026 – April 2026", page: "aquaponics",
      bullets: [
        "Designed a fully modular aquaponics system in Onshape, built to scale easily and run off local wastewater, after generating and comparing multiple concepts",
        "Presented the research and design to the class as part of a 6-person team"] }
  ],

  // Line under your name at the top of the resume page; "" hides it
  seeking: "Seeking a 4-month Summer 2027 engineering internship (May – August 2027)",

  /* Site structure (used by main.js for grouping, navigation and links). */
  categories: { formula: "Student teams", baja: "Student teams", botbrawl: "Student teams", "rc-car": "Personal projects", aquaponics: "Course projects" },
  /* Internships: each one appears in the home page's Internships section, in the Internships
     dropdown, and on its own page (internship.html?id=<project id>).
     To add an internship:
       1. add a project for it to "projects" above (id, title, summary, sections, photos),
       2. add its resume entry to "experience" with page: "<that project id>",
       3. add a line below. "nav" is the name shown in the dropdown. Newest first. */
  internships: [
    { project: "quant-research", nav: "LXC Technologies", title: "Quantitative Analyst Intern, LXC Technologies" }
  ],
  resumePdf: "Kevin_Chang_Resume.pdf",  // PDF in the repo root

  /* About page (about.html): a more personal page than the resume.
     Photos: put image files in the images/ folder, then replace an empty {} with
     {src:"images/name.jpg", alt:"What it shows", caption:"Optional caption"}.
     Photos keep their own shape (tall, wide or square) and are laid out in columns.
     Add as many photos to an interest as you like; delete the empty {} placeholders you don't need. */
  about: {
    intro: [
      "I’m an engineering student at Western University, studying Mechanical Engineering and Artificial Intelligence Systems Engineering.",
      "Outside of class I’m usually working on race cars and combat robots, or out with a camera."
    ],
    // the photo of you beside the intro (cropped to a tall frame; "position" picks what stays in view)
    portrait: { src: "images/gallery/jet-ski-ride.jpg", thumb: "images/gallery/thumbs/jet-ski-ride.jpg",
      alt: "Kevin giving a thumbs up while riding a jet ski", position: "53% 50%" },
    // a few quick lines on what you are up to right now
    now: [
      ["Studying", "Mechanical and Artificial Intelligence Systems Engineering at Western University"],
      ["Racing", "Rear suspension with Western Baja Racing"],
      ["Building", "Combat robot weapons as mechanical weapons team lead for WE First’s Bot Brawl"]
    ],
    // Photo gallery at the bottom of the About page.
    // To add a photo: put the file in images/gallery/ and add a line below, e.g.
    //   {src:"images/gallery/name.jpg", alt:"What it shows", caption:"Optional caption"}
    // Any size or shape works: each photo keeps its own shape, and clicking it opens "src"
    // at full resolution. "thumb" (optional) is a smaller copy shown in the grid so the page
    // loads quickly; without it the full file is shown in the grid too. An empty {} shows a
    // blank spot.
    gallery: {
      heading: "Gallery",
      text: [
        "When I’m not working on cars or robots, I love travelling, taking photos of cars, and spending time with my friends. Here are some of my favourite moments."
      ],
      photos: [
        { src: "images/gallery/river-town-dusk.jpg", thumb: "images/gallery/thumbs/river-town-dusk.jpg", alt: "Looking down from the castle at the Latrán riverside and the Vltava weir below the castle at dusk", caption: "Český Krumlov – Latrán" },
        { src: "images/gallery/purple-porsche-964-rooftop.jpg", thumb: "images/gallery/thumbs/purple-porsche-964-rooftop.jpg", alt: "A purple Porsche 964 on a rooftop with city towers behind it", caption: "Porsche 964 at the Vaulture in Yorkdale, Toronto" },
        { src: "images/gallery/friends-jet-ski-dock.jpg", thumb: "images/gallery/thumbs/friends-jet-ski-dock.jpg", alt: "Kevin and two friends in life jackets on a jet ski dock", caption: "Cancún, México" },
        { src: "images/gallery/monaco-hairpin.jpg", thumb: "images/gallery/thumbs/monaco-hairpin.jpg", alt: "Looking down on the Monaco hairpin corner with a yellow Porsche driving through", caption: "Fairmont Hairpin, Monaco" },
        { src: "images/gallery/porsche-gt3-rs-showroom-purple.jpg", thumb: "images/gallery/thumbs/porsche-gt3-rs-showroom-purple.jpg", alt: "A purple Porsche 911 GT3 RS in a showroom, framed by palm leaves", caption: "Porsche 911 GT3 RS at Porsche London" },
        { src: "images/gallery/castle-tower-street.jpg", thumb: "images/gallery/thumbs/castle-tower-street.jpg", alt: "The painted tower of Český Krumlov Castle seen between buildings on a narrow street", caption: "Český Krumlov – Castle Tower" },
        { src: "images/gallery/blue-bmw-e46-m3-side.jpg", thumb: "images/gallery/thumbs/blue-bmw-e46-m3-side.jpg", alt: "Side profile of a blue BMW E46 M3 on a rooftop parking deck", caption: "BMW E46 M3 at the Vaulture in Yorkdale, Toronto" },
        { src: "images/gallery/purple-dodge-charger.jpg", thumb: "images/gallery/thumbs/purple-dodge-charger.jpg", alt: "A purple widebody Dodge Charger Super Bee in a parking lot at golden hour", caption: "Dodge Super Bee in Burlington, Ontario" },
        { src: "images/gallery/suv-mountain-pass.jpg", thumb: "images/gallery/thumbs/suv-mountain-pass.jpg", alt: "A black Toyota RAV4 parked on a gravel lot below snowy mountains", caption: "Toyota RAV4 at Loveland Pass, Colorado" },
        { src: "images/gallery/porsche-gt3-rs-rear.jpg", thumb: "images/gallery/thumbs/porsche-gt3-rs-rear.jpg", alt: "Rear view of a white Porsche 911 GT3 RS in a showroom", caption: "Weissach Porsche 911 GT3 RS at Porsche London" },
        { src: "images/gallery/bridge-sunset.jpg", thumb: "images/gallery/thumbs/bridge-sunset.jpg", alt: "Sitting on the steel arches of the Hackerbrücke over the rail tracks at sunset", caption: "Hackerbrücke, Munich" },
        { src: "images/gallery/white-porsche-911-sunset.jpg", thumb: "images/gallery/thumbs/white-porsche-911-sunset.jpg", alt: "A white Porsche 911 in a parking lot at sunset", caption: "Porsche 911 in Burlington, Ontario" },
        { src: "images/gallery/road-trip-highway.jpg", thumb: "images/gallery/thumbs/road-trip-highway.jpg", alt: "A highway through dry hills, seen through the windshield on a road trip", caption: "Denver, Colorado" },
        { src: "images/gallery/red-nsx-car-meet.jpg", thumb: "images/gallery/thumbs/red-nsx-car-meet.jpg", alt: "A red Honda NSX at a car meet outside the Kodawari Collective shop", caption: "Honda NSX at Kodawari Collective, Mississauga, Ontario" },
        { src: "images/gallery/red-bmw-m5-showroom.jpg", thumb: "images/gallery/thumbs/red-bmw-m5-showroom.jpg", alt: "A red BMW M5 on display at BMW Welt", caption: "BMW M5 at BMW Welt, Munich, Germany" },
        { src: "images/gallery/porsche-showroom-gt3-rs.jpg", thumb: "images/gallery/thumbs/porsche-showroom-gt3-rs.jpg", alt: "A white Porsche 911 GT3 RS among other cars in a showroom", caption: "Weissach Porsche 911 GT3 RS at Porsche London" },
        { src: "images/gallery/blue-bmw-m3-car-meet.jpg", thumb: "images/gallery/thumbs/blue-bmw-m3-car-meet.jpg", alt: "A lowered blue BMW F80 M3 at a car meet", caption: "Blue F80 M3 at Kodawari Collective, Mississauga, Ontario" }
      ],
      more: "More to come"   // the faded row of blank spots under the photos; "" hides it
    }
  },

  // Skills & Interests on the resume page. Items in a list are joined with commas; a value can
  // also be written as plain text, like "Languages & Interests" (it needs a semicolon).
  skills: {
    "CAD & Analysis": ["SolidWorks (CSWA)", "SolidWorks Simulation (FEA)", "Onshape", "Engineering Drawings", "MATLAB"],
    "Prototyping & Fabrication": ["Lathe", "Mill", "CNC", "3D Printing", "Band Saw", "Drill Press"],
    "Programming": ["Python", "Java", "C++", "HTML", "CSS", "PHP"],
    "Languages & Interests": "English, Mandarin; Motorsports, Robotics, Photography, Videography"
  }
};

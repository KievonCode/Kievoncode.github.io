(function () {
  // Always open at the top of the page on load and reload (unless the URL points at an anchor).
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  const toTop = () => { if (!location.hash) window.scrollTo(0, 0); };
  toTop();
  window.addEventListener("load", toTop);
  window.addEventListener("pageshow", (e) => { if (e.persisted) toTop(); });

  const S = window.SITE, page = document.body.dataset.page, app = document.getElementById("app");
  const h = (t, a, ...k) => {
    const e = document.createElement(t);
    for (const [x, v] of Object.entries(a || {})) if (v) e.setAttribute(x, v);
    k.flat().forEach((c) => e.append(c));
    return e;
  };
  // Internships (data.js "internships"): one shared page, internship.html?id=<project id>.
  const interns = S.internships || (S.internship ? [S.internship] : []);
  const isIntern = (id) => interns.some((x) => x.project === id);
  const url = (id) => (id === "home" ? "index.html" : isIntern(id) ? "internship.html?id=" + encodeURIComponent(id) : id + ".html");
  const wrap = (...k) => h("div", { class: "wrap" }, ...k);
  const section = (title, ...body) => h("section", {}, h("h2", {}, title), ...body);
  const list = (a) => h("ul", {}, a.map((x) => h("li", {}, x)));
  const hidden = (t) => h("span", { class: "visually-hidden" }, t);
  const readMore = (href, what) => h("a", { href }, "Read more", hidden(" about " + what));
  const linkOrSoon = (label, href) => href ? h("a", { href }, label) : h("span", { class: "soon" }, label + " (coming soon)");

  const navProjects = S.projects.filter((p) => !isIntern(p.id));
  // the internship shown on internship.html: ?id=..., or the first one listed
  const internId = page === "internship" ? (new URLSearchParams(location.search).get("id") || (interns[0] || {}).project) : null;
  const category = (p) => (S.categories || {})[p.id] || "Projects";

  /* ---------- Photos ---------- */
  const figure = (p) => h("figure", {},
    p.src ? h("img", { src: p.src, alt: p.alt || "", loading: "lazy" }) : h("div", { class: "ph", "aria-hidden": "true" }),
    p.caption ? h("figcaption", {}, p.caption) : "");
  const photos = (arr) => h("div", { class: "photos" }, arr.map(figure));
  const sectionPhotos = (p, s, i) => s.photos || [p.photos[i] || {}];

  /* ---------- Header and navigation ---------- */
  const cur = (id) => (id === page ? "page" : null);
  const homeLink = h("a", { href: "index.html", "aria-current": cur("home") }, "Home");
  const toggle = h("button", { type: "button", class: "menu-toggle", "aria-expanded": "false", "aria-controls": "site-nav" }, "Menu");
  // A top-bar item with a hover dropdown. Projects and Internships are sections of the
  // home page; their dropdowns link to the individual pages.
  const dropdown = (label, href, items, current) => {
    const link = h("a", { href }, label);
    const item = h("li", { class: "has-sub" + (current ? " is-current" : "") }, link,
      h("ul", { class: "sub" }, items.map(([text, to, here]) => h("li", {}, h("a", { href: to, "aria-current": here ? "page" : null }, text)))));
    item.addEventListener("keydown", (e) => { if (e.key === "Escape") { item.classList.add("closed"); link.focus(); } });
    item.addEventListener("mouseenter", () => item.classList.remove("closed"));
    item.addEventListener("focusout", (e) => { if (!item.contains(e.relatedTarget)) item.classList.remove("closed"); });
    return { item, link };
  };
  const projNav = dropdown("Projects", "index.html#projects",
    navProjects.map((p) => [p.nav, url(p.id), p.id === page]), navProjects.some((p) => p.id === page));
  const internNav = dropdown("Internships", "index.html#internships",
    interns.map((x) => [x.nav || x.title, url(x.project), x.project === internId]), page === "internship");
  const nav = h("nav", { id: "site-nav", "aria-label": "Main" }, h("ul", { class: "menu" },
    h("li", {}, homeLink),
    projNav.item,
    internNav.item,
    h("li", {}, h("a", { href: "resume.html", "aria-current": cur("resume") }, "Resume")),
    h("li", {}, h("a", { href: "about.html", "aria-current": cur("about") }, "About"))));
  // top-left: the KC logo, then the name
  document.getElementById("site-header").append(wrap(h("a", { class: "brand", href: "index.html" },
    h("img", { class: "brand-mark", src: "logo.svg", alt: "", width: "36", height: "36" }), S.name), toggle, nav));
  toggle.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("open", open);
  });

  /* ---------- Footer ----------
     Contact links on every page except the resume, which already lists them at the top;
     the name line closes every page. */
  document.getElementById("site-footer").append(
    page === "resume" ? "" : h("h2", {}, "Contact"),
    page === "resume" ? "" : h("ul", { class: "contact" }, [
      linkOrSoon("LinkedIn", S.links.linkedin),
      linkOrSoon(S.email || "Email", S.email && "mailto:" + S.email),
      h("a", { href: "resume.html" }, "Resume")
    ].map((x) => h("li", {}, x))),
    h("p", { class: "copy" }, "© " + new Date().getFullYear() + " " + S.name));

  /* ---------- Shared blocks ---------- */
  // tools used on a project, as one plain line: "SolidWorks · FEA · Carbon fiber layup"
  const stack = (p) => (p && (p.tools || []).length ? h("p", { class: "stack" }, p.tools.join(" · ")) : "");
  // the wide image at the top of a project page
  const cover = (p) => (p && p.cover && p.cover.src ? h("figure", { class: "cover" },
    h("img", { src: p.cover.src, alt: p.cover.alt || "", style: p.cover.position ? "object-position:" + p.cover.position : null })) : "");
  // a project still being built shows its status (data.js "status") above the tools line
  const status = (p) => (p && p.status ? h("p", { class: "status" }, p.status, p.updated ? h("span", {}, " · updated " + p.updated) : "") : "");
  // data.js "card": an image shown at the top of the project's home page card
  const projectBlock = (p, level) => h("article", { class: "project-block" + (p.card ? " has-image" : "") },
    p.card ? h("img", { class: "project-thumb", src: p.card.src, alt: p.card.alt || "", loading: "lazy" }) : "",
    h("h" + level, {}, p.title),
    status(p),
    stack(p),
    h("p", {}, p.summary),
    readMore(url(p.id), p.title));
  const projectGroups = (level) => {
    const groups = {};
    navProjects.forEach((p) => (groups[category(p)] = groups[category(p)] || []).push(p));
    return Object.entries(groups).map(([name, ps]) => h("div", { class: "project-group" },
      h("h" + level, {}, name),
      h("div", { class: "project-grid" }, ps.map((p) => projectBlock(p, level + 1)))));
  };
  const splitOrg = (x) => {
    const m = x.org.match(/^(.*?)\s*\(([^)]+)\)$/);
    return m ? [m[1], m[2]] : [x.org, x.location || ""];
  };
  // A 3D model with an explode slider (data.js section "model"); model-viewer.js draws it.
  // Optional keys: moves (a separate moves file), poster (still image shown until the viewer
  // loads), view ("x,y,z" camera direction), spin:false (no slow turn), labels:true (part names),
  // labelParts (with many parts, the Labels button names only these), note (small print under it),
  // motion (the suspension and steering module: adds the Suspension, Steering, cover and Drive controls).
  // top = true: the model is at the top of its page, in place of the photo. It loads straight away,
  // shows a loading message instead of the still image, and shows the still only if WebGL can't run.
  const model = (m, top) => {
    const id = "explode-" + m.src.replace(/\W+/g, "-");
    const named = !!m.labels;
    // Suspension and Steering: toggles, or small sliders for visitors with reduced motion (model-viewer.js picks)
    const motionControl = (key, label, range) => [
      h("button", { type: "button", class: "model-toggle", "data-motion": key, "aria-pressed": "false" }, label),
      h("label", { class: "model-motion-range", "data-motion": key, hidden: "hidden" }, h("span", {}, label),
        h("input", { type: "range", min: "-6", max: "6", step: "0.1", value: "0", "aria-label": range }))];
    return h("figure", { class: "model" + (top ? " model-top" : ""), "data-src": m.src, "data-moves": m.moves, "data-view": m.view, "data-spin": m.spin === false ? "off" : null,
      "data-labels": m.labelParts ? m.labelParts.join("|") : null, "data-motion": m.motion, "data-graphics": m.graphics, "data-track": m.track, "data-wheels": m.wheelParts ? m.wheelParts.join("|") : null, "data-eager": top ? "true" : null,
      "data-still": top ? m.poster : null, "data-still-alt": top ? m.alt : null },
      h("div", { class: "model-stage" },
        top ? h("div", { class: "model-loading", role: "status" }, h("span", {}, "Loading 3D model")) :
          m.poster ? h("img", { class: "model-poster", src: m.poster, alt: "", loading: "lazy" }) : "",
        h("canvas", { tabindex: "0", role: "img", "aria-label": (m.alt || "3D model") + ". Drag or use the arrow keys to turn it" +
          (named ? ", plus and minus to zoom, N and P to name each part." : ".") }),
        named ? h("div", { class: "model-zoom" },
          h("button", { type: "button", "data-zoom": "in", "aria-label": "Zoom in" }, "+"),
          h("button", { type: "button", "data-zoom": "out", "aria-label": "Zoom out" }, "−")) : "",
        // fills the screen with the 3D view and its controls (every viewer has it)
        h("button", { type: "button", class: "model-full" }, "Full screen"),
        h("p", { class: "model-hint", "aria-hidden": "true" }, named ? "Drag to rotate · tap a part to name it" : "Drag to rotate")),
      h("div", { class: "model-controls" },
        named ? h("button", { type: "button", class: "model-play", "aria-pressed": "false" }, "Play") : "",
        h("label", { for: id }, "Assembled"),
        h("input", { type: "range", id, min: "0", max: "1000", value: "0", "aria-label": "Explode the assembly" }),
        h("span", { "aria-hidden": "true" }, "Exploded"),
        named ? h("button", { type: "button", class: "model-labels-toggle", "aria-pressed": "false" }, "Labels") : "",
        h("button", { type: "button", class: "model-reset" }, "Reset")),
      m.motion ? h("div", { class: "model-motion", hidden: "hidden" },
        motionControl("lift", "Suspension", "Suspension: wheels down to up, 6 mm each way"),
        motionControl("steer", "Steering", "Steering: full left to full right"),
        // Wings: a demo of the active front and rear wings sweeping up and down through their full range
        h("button", { type: "button", class: "model-toggle model-wings", "aria-pressed": "false" }, "Wings"),
        h("label", { class: "model-motion-range", "data-motion": "wings", hidden: "hidden" }, h("span", {}, "Wings"),
          h("input", { type: "range", min: "0", max: "1", step: "0.01", value: "0", "aria-label": "Wings: least drag to most grip" })),
        // Covers: a menu with one toggle per cover, each shown and hidden separately: the nose cover over the
        // wing servos ("noseCover" group in the moves file), the front cover over the front suspension, and
        // the main cover with the halo ("topCover" group)
        h("details", { class: "model-covers" },
          h("summary", { class: "model-toggle" }, "Covers"),
          h("div", { class: "model-cover-menu" },
            h("button", { type: "button", class: "model-toggle model-cover-toggle", "data-cover": "nose", "aria-pressed": "true" }, "Nose cover"),
            h("button", { type: "button", class: "model-toggle model-cover-toggle", "data-cover": "front", "aria-pressed": "true" }, "Front cover"),
            h("button", { type: "button", class: "model-toggle model-cover-toggle", "data-cover": "main", "aria-pressed": "true" }, "Main cover"))),
        // Views: camera views that orbit round one area, with the parts in the way see-through
        h("details", { class: "model-views" },
          h("summary", { class: "model-toggle" }, "Views"),
          h("div", { class: "model-view-menu" },
            [["normal", "Normal"], ["frontSusp", "Front suspension"], ["rearSusp", "Rear suspension"], ["frontWing", "Front wing"], ["rearWing", "Rear wing"]]
              .map(([v, label]) => h("button", { type: "button", class: "model-toggle model-view-btn", "data-view": v, "aria-pressed": String(v === "normal") }, label)))),
        // Camera (realistic graphics only): Orbit, Trackside or Cockpit (the lens sets itself, like a digital camera on auto)
        m.graphics ? h("details", { class: "model-camera" },
          h("summary", { class: "model-toggle" }, "Camera"),
          h("div", { class: "model-camera-menu" },
            [["orbit", "Orbit"], ["trackside", "Trackside"], ["cockpit", "Cockpit"]]
              .map(([v, label]) => h("button", { type: "button", class: "model-toggle model-cam-btn", "data-cam": v, "aria-pressed": String(v === "orbit") }, label)),
            h("p", { class: "model-camera-note" }, "The lens sets itself. Tap a part to focus on it."))) : "",
        // Drive: plays a lap of made-up track driving (turns Suspension and Steering off)
        h("button", { type: "button", class: "model-toggle model-drive", "aria-pressed": "false" }, "Drive"),
        // Sound: the motor, servo and tire sounds (made by the viewer), on until turned off
        h("button", { type: "button", class: "model-toggle model-sound", "aria-pressed": "true", hidden: "hidden" }, "Sound")) : "",
      m.parts ? h("ul", { class: "model-legend" }, m.parts.map(([name, kind]) => h("li", { "data-kind": kind }, name))) : "",
      m.caption ? h("figcaption", {}, m.caption, m.note ? h("span", { class: "model-fineprint" }, m.note) : "") : "");
  };
  // Facts as a two-column list: [["Size", "40 to 50 cm long"], ...]
  const facts = (rows) => h("dl", { class: "skills facts" }, rows.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]));
  // Steps: a short title and one line each. done:true shows check marks, otherwise the steps are numbered
  const steps = (items, done) => h(done ? "ul" : "ol", { class: "steps" + (done ? " is-done" : "") },
    items.map(([title, text]) => h("li", {}, h("h3", {}, title), h("p", {}, text))));
  const projectBody = (p) => h("div", { class: "project-sections" }, p.sections.map((s, i) => {
    const ph = sectionPhotos(p, s, i);
    return h("section", { id: s.id }, h("h2", {}, s.heading),
      ...(s.text || []).map((t) => h("p", {}, t)), s.bullets ? list(s.bullets) : "",
      s.facts ? facts(s.facts) : "",
      s.steps ? steps(s.steps, s.done) : "",
      s.model ? model(s.model) : "",
      ...(s.textAfter || []).map((t) => h("p", { class: "after" }, t)), // text between the 3D view and the photos
      ph.length ? photos(ph) : "");
  }));
  // Resume entries laid out like the PDF: two lines, each with text on the left and right.
  const row = (cls, left, right) => h("div", { class: "row " + cls }, h("span", {}, left), right ? h("span", {}, right) : "");
  const resumeEntry = (x, kind) => {
    const [org, loc] = x.org ? splitOrg(x) : ["", x.location || ""];
    const head = kind === "education"
      ? [row("strong", x.org, loc), row("second", x.title, x.dates)]
      : kind === "project"
        ? [row("strong", h("span", {}, x.title, x.tools ? h("span", { class: "tools" }, " | ", h("em", {}, x.tools)) : ""), x.dates)]
        : [row("strong", x.title, x.dates), row("second", org, loc)];
    return h("article", { class: "resume-entry" }, ...head,
      x.bullets ? list(x.bullets) : "",
      x.page ? h("p", { class: "more" }, readMore(url(x.page), x.title + (org ? ", " + org : ""))) : "");
  };
  const back = (to) => to === "internships"
    ? h("p", { class: "back" }, h("a", { href: "index.html#internships" }, "Back to internships"))
    : h("p", { class: "back" }, h("a", { href: "index.html#projects" }, "Back to projects"));
  const internBlock = (x) => {
    const p = S.projects.find((q) => q.id === x.project) || {};
    const exp = S.experience.find((e) => e.page === x.project);
    return h("article", { class: "project-block" },
      h("h3", {}, x.title || p.title),
      exp ? h("p", { class: "meta" }, exp.dates) : "",
      stack(p),
      p.summary ? h("p", {}, p.summary) : "",
      readMore(url(x.project), x.title || p.title));
  };

  /* ---------- Pages ---------- */
  if (page === "home") {
    document.title = S.name + " | Portfolio";
    app.append(
      h("div", { id: "hero" }, wrap(h("h1", {}, S.name), h("p", { class: "lead" }, S.tagline),
        S.availability ? h("p", { class: "availability" }, S.availability) : "",
        // contact links right under the name
        h("ul", { class: "hero-links" }, [
          S.email && h("a", { href: "mailto:" + S.email }, "Email"),
          S.links.linkedin && h("a", { href: S.links.linkedin }, "LinkedIn"),
          S.links.github && h("a", { href: S.links.github }, "GitHub"),
          h("a", { href: "resume.html" }, "Resume"),
          h("a", { href: "about.html" }, "More about me")
        ].filter(Boolean).map((x) => h("li", {}, x))))),
      wrap(
        h("section", { id: "projects" }, h("h2", {}, "Projects"), projectGroups(3)),
        interns.length ? h("section", { id: "internships" }, h("h2", {}, "Internships"),
          h("div", { class: "project-grid" }, interns.map(internBlock))) : ""));
  } else if (page === "internship") {
    const x = interns.find((i) => i.project === internId) || interns[0] || {};
    const p = S.projects.find((q) => q.id === x.project);
    const exp = S.experience.find((e) => e.page === x.project);
    const [, loc] = exp ? splitOrg(exp) : [];
    document.title = (x.title || "Internships") + " | " + S.name;
    app.append(wrap(
      h("div", { class: "page-head" }, h("h1", {}, x.title || (p && p.title) || "Internships"),
        exp ? h("p", { class: "meta" }, exp.dates, loc ? h("span", { class: "exp-loc" }, " · " + loc.replace(/[()]/g, "")) : "") : "",
        stack(p),
        p ? h("p", { class: "lead" }, p.summary) : ""),
      p ? projectBody(p) : "",
      back("internships")));
  } else if (page === "about") {
    // About: intro with a portrait, what I'm up to now, then one photo gallery.
    const A = S.about || {}, G = A.gallery || {};
    document.title = "About | " + S.name;
    // empty spots alternate shapes so the gallery reads as one before photos are added
    const SHAPES = [[4, 3], [3, 4], [1, 1], [3, 2]];
    const tile = (p, i) => h("figure", { "data-i": String(i) },
      p.src ? h("img", { src: p.thumb || p.src, "data-full": p.src, alt: p.alt || "", "data-i": String(i) })
        : h("div", { class: "ph", "aria-hidden": "true", style: "aspect-ratio:" + SHAPES[i % SHAPES.length].join(" / ") }),
      p.caption ? h("figcaption", {}, p.caption) : "");

    // Gallery layout: photos keep their own shape and go, in order, into whichever column is
    // shortest so the columns stay even. Blank "more to come" spots then continue every column
    // and fade out a little below the lowest photo.
    const box = h("div", { class: "gallery masonry" });
    const figs = (G.photos || []).map(tile);
    const fade = h("div", { class: "gallery-fade" }, G.more ? h("p", {}, G.more) : "");
    let lastKey = "";
    const layout = () => {
      const W = box.clientWidth; if (!W) return;
      const n = W >= 720 ? 3 : W >= 360 ? 2 : 1, gap = 16, colW = (W - gap * (n - 1)) / n;
      const ratio = (f) => {
        const img = f.querySelector("img");
        if (img) return img.naturalWidth ? img.naturalHeight / img.naturalWidth : 0.75;
        const [a, b] = SHAPES[+f.dataset.i % SHAPES.length]; return b / a;
      };
      const key = n + ":" + figs.map((f) => ratio(f).toFixed(3)).join(",") + ":" + Math.round(colW);
      if (key === lastKey) return; lastKey = key;
      const cols = Array.from({ length: n }, () => ({ el: h("div", { class: "mcol" }), y: 0 }));
      figs.forEach((f) => {
        const c = cols.reduce((a, b) => (b.y < a.y - 1 ? b : a));
        c.el.append(f); c.y += colW * ratio(f) + (f.querySelector("figcaption") ? 30 : 0) + gap;
      });
      box.replaceChildren(...cols.map((c) => c.el));
      if (!G.more) return;
      // where the photos end, then enough blank spots under every column to fade through
      const real = Math.max(0, ...figs.map((f) => f.offsetTop + f.offsetHeight));
      const spot = colW * 0.75 + gap;
      cols.forEach((c) => {
        let y = c.el.offsetHeight;
        while (y < real + spot * 2) { c.el.append(h("div", { class: "ph more", "aria-hidden": "true" })); y += spot; }
      });
      box.style.height = Math.round(real + spot * 1.7) + "px";
      fade.style.top = Math.round(real + 8) + "px";
      box.append(fade);
    };
    figs.forEach((f) => { const img = f.querySelector("img"); if (img) img.addEventListener("load", layout); });
    if ("ResizeObserver" in window) new ResizeObserver(layout).observe(box); else window.addEventListener("resize", layout);
    const portrait = A.portrait || {};
    app.append(wrap(
      h("div", { class: "page-head about-head" },
        h("div", { class: "about-intro" }, h("h1", {}, "About"),
          ...(A.intro || []).map((t, i) => h("p", { class: i ? "" : "lead" }, t))),
        h("figure", { class: "portrait" },
          portrait.src ? h("img", { src: portrait.thumb || portrait.src, "data-full": portrait.src, alt: portrait.alt || S.name,
            style: portrait.position ? "object-position:" + portrait.position : null }) : h("div", { class: "ph", "aria-hidden": "true" }))),
      (A.now || []).length ? section("Right now", h("dl", { class: "skills now" },
        A.now.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]))) : "",
      G.photos ? h("section", { class: "photo-gallery" },
        h("h2", {}, G.heading || "Gallery"),
        ...(G.text || []).map((t) => h("p", { class: "lead" }, t)),
        box) : ""));
    layout();
  } else if (page === "resume") {
    // The resume, word for word as in the PDF.
    document.title = "Resume | " + S.name;
    const contact = [S.email && h("a", { href: "mailto:" + S.email }, S.email),
      S.links.linkedin && h("a", { href: S.links.linkedin }, "LinkedIn"), S.links.github && h("a", { href: S.links.github }, "GitHub")]
      .filter(Boolean).flatMap((x, i) => (i ? [" | ", x] : [x]));
    const block = (title, items, kind) => section(title, h("div", { class: "resume-list" }, items.map((x) => resumeEntry(x, kind))));
    app.append(wrap(
      h("div", { class: "page-head resume-head" }, h("h1", {}, S.name), S.seeking ? h("p", { class: "seeking" }, S.seeking) : "", h("p", { class: "contact-line" }, ...contact),
        h("p", {}, h("a", { href: S.resumePdf, download: S.resumePdf.split("/").pop() }, "Download resume (PDF)"))),
      block("Education", S.education, "education"),
      block("Experience", S.experience, "experience"),
      (S.resumeProjects || []).length ? block("Projects", S.resumeProjects, "project") : "",
      section("Skills & Interests", h("dl", { class: "skills" }, Object.entries(S.skills).flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, Array.isArray(v) ? v.join(", ") : v)])))));
  } else {
    const p = S.projects.find((x) => x.id === page);
    if (!p) return;
    document.title = p.title + " | " + S.name;
    app.append(wrap(
      // data.js "model" on a project: the 3D view takes the photo's place, right under the title,
      // and the intro follows it, so the view is in sight as the page opens
      p.model
        ? [h("div", { class: "page-head has-model" }, h("h1", {}, p.title), h("p", { class: "meta" }, p.meta), status(p), stack(p)),
          model(p.model, true)]
        : [h("div", { class: "page-head" }, h("h1", {}, p.title), h("p", { class: "meta" }, p.meta), status(p), stack(p), h("p", { class: "lead" }, p.summary)),
          cover(p)],
      projectBody(p),
      back()));
  }

  /* ---------- Home: Projects and Internships are sections, reached by scrolling ---------- */
  if (page === "home") {
    const hero = document.getElementById("hero"), header = document.getElementById("site-header");
    // top-bar items for each home section, in page order
    const sections = [
      { key: "projects", el: document.getElementById("projects"), nav: projNav },
      { key: "internships", el: document.getElementById("internships"), nav: internNav }
    ].filter((x) => x.el);
    const reduced = () => !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    const closeMenu = () => { toggle.setAttribute("aria-expanded", "false"); nav.classList.remove("open"); };
    const topOf = (el) => Math.round(el.getBoundingClientRect().top + window.scrollY - header.offsetHeight);
    const projectsY = () => (sections[0] ? topOf(sections[0].el) : 0);

    // Top bar: a section's item is white and underlined once that section is coming up; Home before.
    let active = null, lockUntil = 0;
    const setActive = (key) => {
      if (key === active) return;
      active = key;
      sections.forEach((x) => x.nav.item.classList.toggle("is-current", x.key === key));
      if (key === "home") homeLink.setAttribute("aria-current", "page"); else homeLink.removeAttribute("aria-current");
    };
    const spy = () => {
      if (performance.now() < lockUntil) return; // a glide already chose; don't flicker on the way
      let key = "home";
      const line = window.innerHeight * 0.65;
      sections.forEach((x) => { if (x.el.getBoundingClientRect().top <= line) key = x.key; });
      // at the very bottom the last section is current even if it is too short to reach the line
      if (sections.length && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2)
        key = sections[sections.length - 1].key;
      setActive(key);
    };
    const glideTo = (y, key) => {
      setActive(key);
      lockUntil = performance.now() + 1000;
      window.scrollTo({ top: Math.max(0, Math.round(y)), behavior: reduced() ? "auto" : "smooth" });
    };

    // the nav buttons scroll this page instead of loading another one, and swap the top bar at once;
    // a clicked dropdown closes and opens again the next time the mouse moves onto it
    homeLink.addEventListener("click", (e) => { e.preventDefault(); closeMenu(); glideTo(0, "home"); });
    sections.forEach((x) => x.nav.link.addEventListener("click", (e) => {
      e.preventDefault(); closeMenu();
      x.nav.item.classList.add("closed"); e.currentTarget.blur();
      glideTo(topOf(x.el), x.key);
    }));

    // Snap: when scrolling comes to rest anywhere between the fully shown car (hero-car.js stores
    // that scroll position on #hero as data-reveal-y) and the top of Projects, glide on in the
    // direction you were scrolling: down to the top of Projects, or up to the full car.
    // Nothing else about scrolling is changed. Skipped for reduced motion.
    let lastY = window.scrollY, dir = 0, idle = 0, touching = false;
    const settle = () => {
      if (touching || reduced() || performance.now() < lockUntil || !sections.length) return;
      const carY = +(hero && hero.dataset.revealY) || 0, projY = projectsY(), y = window.scrollY;
      if (!carY || projY <= carY + 8 || y <= carY + 4 || y >= projY - 4) return;
      glideTo(dir >= 0 ? projY : carY, dir >= 0 ? sections[0].key : "home");
    };
    const hasScrollEnd = "onscrollend" in window;
    const later = () => { clearTimeout(idle); idle = setTimeout(settle, 150); };
    window.addEventListener("scroll", () => {
      const y = window.scrollY;
      if (y !== lastY) dir = y > lastY ? 1 : -1;
      lastY = y;
      spy();
      if (!hasScrollEnd) later();
    }, { passive: true });
    if (hasScrollEnd) window.addEventListener("scrollend", () => { settle(); spy(); });
    window.addEventListener("touchstart", () => { touching = true; }, { passive: true });
    window.addEventListener("touchend", () => { touching = false; if (!hasScrollEnd) later(); }, { passive: true });
    window.addEventListener("resize", spy, { passive: true });

    // arriving from another page's top-bar link (index.html#projects or #internships): go to the
    // section once the layout has settled, then drop the # from the address so a reload starts at the top
    const arrive = sections.find((x) => "#" + x.key === location.hash);
    if (arrive) {
      arrive.nav.item.classList.add("closed"); // the cursor is still on the button from the click
      const jump = () => { window.scrollTo(0, topOf(arrive.el)); lastY = window.scrollY; setActive(arrive.key); lockUntil = performance.now() + 300; };
      window.addEventListener("load", () => {
        jump();
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(jump);
        history.replaceState(null, "", location.pathname + location.search);
      });
    }
    spy();
  }

  // 3D models: load the viewer (and its model file) only once a model is close to the screen;
  // until then the section shows its still image
  const models = app.querySelectorAll("figure.model");
  if (models.length) {
    const load = () => { if (!document.querySelector("script[src='model-viewer.js']")) document.body.append(h("script", { src: "model-viewer.js" })); };
    if (app.querySelector("figure.model[data-eager]")) load(); // a model at the top of the page loads straight away
    else if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); load(); } }, { rootMargin: "400px 0px" });
      models.forEach((m) => io.observe(m));
    } else load();
  }

  /* ---------- Image viewer: click a photo on any page to see it bigger ---------- */
  // Click the dark area around the photo, Close, or press Escape to close; clicking the photo keeps it open.
  // Images inside links keep going to their link.
  // When the photo is one of a group (the photos of a section, or a gallery), previous and
  // next buttons step through the group; the arrow keys and swiping do the same.
  const viewer = h("dialog", { class: "viewer", "aria-label": "Image viewer" });
  const big = h("img", { alt: "" });
  const caption = h("p", { class: "viewer-caption" });
  const count = h("p", { class: "viewer-count" });
  const stepBtn = (cls, label) => h("button", { type: "button", class: "viewer-step " + cls, "aria-label": label }, h("span", { "aria-hidden": "true" }));
  const prevBtn = stepBtn("prev", "Previous image"), nextBtn = stepBtn("next", "Next image");
  viewer.append(h("figure", {}, big, caption), prevBtn, nextBtn, count, h("button", { type: "button", class: "viewer-close", autofocus: "autofocus" }, "Close"));
  document.body.append(viewer);
  const zoomable = (img) => img && img.tagName === "IMG" && img.closest("#app") && !img.closest("a, .model, .project-block") && img.complete && img.naturalWidth;
  let group = [], at = 0, aim = 0;
  const show = (i) => {
    at = i; aim = i;
    const img = group[i], fig = img.closest("figure"), cap = fig && fig.querySelector("figcaption");
    big.src = img.dataset.full || img.currentSrc || img.src; // the full-resolution file where there is one
    big.alt = img.alt;
    caption.textContent = cap ? cap.textContent : img.alt;
    caption.hidden = !caption.textContent;
    prevBtn.hidden = i === 0;
    nextBtn.hidden = i === group.length - 1;
    count.hidden = group.length < 2;
    count.textContent = (i + 1) + " / " + group.length;
  };
  // stepping slides the photo out to one side and the next one in from the other
  const frame = big.parentNode;
  let turn = 0; // aim (above) is the photo the latest click is heading to, so quick clicks add up
  const step = (d) => {
    const i = aim + d;
    if (i < 0 || i >= group.length) return;
    aim = i;
    prevBtn.hidden = i === 0; nextBtn.hidden = i === group.length - 1; // update the arrows right away
    const still = !frame.animate || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    if (still) return show(i);
    const mine = ++turn, shift = 60;
    frame.getAnimations().forEach((a) => a.cancel());
    frame.animate([{ transform: "none", opacity: 1 }, { transform: `translateX(${-d * shift}px)`, opacity: 0 }],
      { duration: 160, easing: "cubic-bezier(.4,0,1,1)", fill: "forwards" }).finished.then(() => {
      if (mine !== turn) return;
      show(i);
      // wait for the next photo to be ready so it slides in whole, not half-loaded
      // (give up waiting after 1.5 s so a slow file can never leave the photo invisible)
      const ready = Promise.race([big.decode ? big.decode().catch(() => {}) : Promise.resolve(),
        new Promise((r) => setTimeout(r, 1500))]);
      ready.then(() => {
        if (mine !== turn) return;
        frame.getAnimations().forEach((a) => a.cancel());
        frame.animate([{ transform: `translateX(${d * shift}px)`, opacity: 0 }, { transform: "none", opacity: 1 }],
          { duration: 240, easing: "cubic-bezier(0,0,.2,1)" });
      });
    }).catch(() => {});
  };
  app.addEventListener("click", (e) => {
    const img = e.target;
    if (!zoomable(img)) return;
    const set = img.closest(".photos, .gallery");
    group = set ? [...set.querySelectorAll("img")].filter((x) => !x.closest("a")) : [img];
    // photos in the About gallery are spread over columns: step through them in their listed order
    group.sort((a, b) => (+a.dataset.i || 0) - (+b.dataset.i || 0));
    turn++; if (frame.getAnimations) frame.getAnimations().forEach((a) => a.cancel()); // no half-finished slide left over
    show(Math.max(0, group.indexOf(img)));
    if (viewer.showModal) viewer.showModal(); else viewer.setAttribute("open", "");
    document.documentElement.classList.add("viewing");
  });
  prevBtn.addEventListener("click", (e) => { e.stopPropagation(); step(-1); });
  nextBtn.addEventListener("click", (e) => { e.stopPropagation(); step(1); });
  viewer.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
    if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
  });
  // swipe sideways on a phone
  let sx = null, swiped = false;
  viewer.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; swiped = false; }, { passive: true });
  viewer.addEventListener("touchend", (e) => {
    if (sx === null) return;
    const dx = e.changedTouches[0].clientX - sx; sx = null;
    if (Math.abs(dx) > 50) { swiped = true; step(dx < 0 ? 1 : -1); }
  });
  viewer.addEventListener("click", (e) => {
    if (swiped) { swiped = false; return; } // a swipe is not a click to close
    if (e.target === big || e.target === caption) return; // clicking the photo itself keeps it open
    viewer.close ? viewer.close() : viewer.removeAttribute("open");
  });
  viewer.addEventListener("close", () => document.documentElement.classList.remove("viewing"));
  // mark zoomable photos so the cursor shows they can be opened
  new MutationObserver(() => mark()).observe(app, { childList: true, subtree: true });
  const mark = () => app.querySelectorAll("img").forEach((img) => { if (!img.closest("a, .model, .project-block")) img.classList.add("zoom"); });
  mark();
})();

/* Settings of the interactive twin (js/demo.js).
   Each twin folder is written by tools/export_twins.py:
   twin.json (joint, cameras, joint model, recorded take, rollout), splats.bin, sh.bin, poster.jpg. */
window.HAPTWIN_DEMO = {

  /* The object tabs, in this order. The first one is shown at start.
     tutorial: the clip of the left half, <tutorial>.mp4 and its still <tutorial>.webp (tools/export_tutorial.py).
     tags: the mechanism named on the twin while it acts under the drag,
       { within: d }       while the part moves within d deg (cm) of the closed pose: microwave, the learned resistance
                           jumps at 3.7 deg; drawer, it rises over the last 2.5 cm (read off twin.json)
       { when: "pushed" }  while the hand moves the part
       { when: "released" } while the part moves after the hand let go: the laptop lid falls shut, the oven spring
                           pulls the door shut */
  twins: [
    { id: "microwave", title: "Microwave", mechanism: "Latch",             base: "assets/twins/microwave/", poster: "assets/twins/microwave/poster.jpg", downloadMB: 50,
      tutorial: "assets/tutorial/microwave", tags: [{ label: "Latch", within: 3.7 }] },
    { id: "laptop",    title: "Laptop",    mechanism: "Friction Hinge",    base: "assets/twins/laptop/",    poster: "assets/twins/laptop/poster.jpg",    downloadMB: 29,
      tutorial: "assets/tutorial/laptop", tags: [{ label: "Friction Hinge", when: "pushed" }, { label: "Gravity", note: "hand released", when: "released" }] },
    { id: "oven",      title: "Oven",      mechanism: "Return Spring",     base: "assets/twins/oven/",      poster: "assets/twins/oven/poster.jpg",      downloadMB: 48,
      tutorial: "assets/tutorial/oven", tags: [{ label: "Return Spring", note: "hand released", when: "released" }] },
    { id: "drawer",    title: "Drawer",    mechanism: "Soft-Close Damper", base: "assets/twins/drawer/",    poster: "assets/twins/drawer/poster.jpg",    downloadMB: 37,
      tutorial: "assets/tutorial/drawer", tags: [{ label: "Soft-Close Damper", within: 2.5 }] },
  ],

  /* The view is locked to the arc between the two recording cameras of twin.json
     (Cam 1 -> Cam 0, set by ARC in tools/export_twins.py). A take with one camera has a fixed view. */
  view: {
    fit: 0.98,           /* size of the object: 1 = the box around the object and its moving part just fits the pane */
    dragSpeed: 0.006,    /* rad of view angle per pixel dragged on the background */
  },

  /* The twin: the hand. The drag vector is the force: it points from the grasped point to the cursor,
     and its length times the gain is the magnitude. Only the part along the joint's motion moves the part. */
  hand: {
    gain: 0.4,           /* N per cm of drag, start value of the slider */
    gainMin: 0.05,
    gainMax: 1.0,
    cap: Infinity,       /* N, cap of the force along the joint's motion; none, the drag force is applied as is */
    gaugeScale: 10,      /* N, minimum full scale of the force gauge, it grows with the force */
  },

};

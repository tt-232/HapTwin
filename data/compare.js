/* Baseline comparison of the results section (js/compare.js).
   One clip per take: the camera video and the open-loop replay of every method with its
   predicted contact force. The clips are cut from the shots of the video by
   tools/export_compare.py, which writes <base><id>.mp4 and the still <base><id>.webp. */
window.HAPTWIN_COMPARE = {
  base: "assets/compare/",

  /* The takes in the order of the results table. The first one is shown at start. */
  objects: [
    { title: "Microwave", takes: [{ id: "microwave_close1", label: "Close 1" }, { id: "microwave_close2", label: "Close 2" }, { id: "microwave_open", label: "Open" }] },
    { title: "Laptop",    takes: [{ id: "laptop_close", label: "Close" }, { id: "laptop_open", label: "Open" }] },
    { title: "Oven",      takes: [{ id: "oven_open", label: "Open" }, { id: "oven_close", label: "Close" }] },
    { title: "Drawer",    takes: [{ id: "drawer_close", label: "Close" }, { id: "drawer_open", label: "Open" }] },
  ],
};

/* Numbers of the result tables, copied from sec/4_experiment.tex.
   js/results.js builds the tables and the bar chart from this file,
   so a changed number is changed here only. */
window.HAPTWIN_RESULTS = {

  /* ---- tab:main, contact force of the open-loop rollouts ---- */
  force: {
    methods: [
      { id: "A", name: "VisionForce", group: "Baselines", note: "Adapted from EgoTac. Replaces the sensor magnitude with the fingertip force predicted zero-shot from RGB video." },
      { id: "B", name: "AssetGen",    group: "Baselines", note: "Adapted from Artisan. Replaces the learned resistance law with the constant mass, friction, and damping that its agents assign from appearance." },
      { id: "C", name: "SysID",       group: "Baselines", note: "Adapted from ForceTwin. Frame-by-frame regression of the measured torque on numerically differentiated poses." },
      { id: "D", name: "VideoTwin",   group: "Baselines", note: "Adapted from PhysTwin. Control springs attached to the tracked 3D hand, constant physical parameters, plus our measured force loss." },
      { id: "E", name: "MANOContact", group: "Ablations", note: "Places the contact point directly at the fitted MANO fingertip." },
      { id: "F", name: "ConstantLaw", group: "Ablations", note: "Constant friction, a linear spring of constant stiffness, and a constant damping." },
      { id: "",  name: "HapTwin",     group: "Ours",      note: "Measured force, surface-constrained contact, free-form resistance law learned in the simulation loop.", ours: true },
    ],
    /* one row per take, values in the order of `methods`. RMSE in N·m (N for the drawer). */
    rows: [
      { object: "Microwave", take: "close 1", rmse: [0.643, 0.580, 0.355, 0.927, 0.420, 0.574, 0.060], r: [0.59, 0.74, 0.89, 0.05, 0.83, 0.71, 1.00] },
      { object: "Microwave", take: "close 2", rmse: [0.646, 0.797, 0.120, 0.635, 0.331, 0.760, 0.080], r: [-0.02, -0.32, 0.98, 0.62, 0.90, -0.34, 0.99] },
      { object: "Microwave", take: "open",    rmse: [1.767, 2.023, 0.566, 2.107, 1.687, 1.981, 0.286], r: [0.55, 0.11, 0.94, -0.13, 0.38, -0.08, 0.97] },
      { object: "Laptop",    take: "close",   rmse: [0.374, 0.208, 0.156, 0.352, 0.080, 0.637, 0.057], r: [-0.11, 0.38, 0.62, -0.18, 0.85, 0.35, 0.93] },
      { object: "Laptop",    take: "open",    rmse: [0.401, 0.274, 0.148, 0.936, 0.259, 0.190, 0.073], r: [0.51, 0.88, 0.94, -0.19, 0.79, 0.93, 0.99] },
      { object: "Oven",      take: "open",    rmse: [0.474, 0.401, 0.243, 0.413, 0.844, 0.400, 0.086], r: [0.42, -0.41, 0.31, -0.07, -0.51, -0.41, 0.89] },
      { object: "Oven",      take: "close",   rmse: [0.353, 0.605, 0.116, 1.362, 0.212, 0.758, 0.043], r: [-0.45, 0.63, 0.88, 0.33, 0.76, 0.59, 0.98] },
      { object: "Drawer",    take: "close",   rmse: [2.287, 2.145, 0.811, 3.165, 1.319, 2.066, 0.227], r: [0.13, 0.46, 0.75, -0.61, 0.61, 0.39, 0.98] },
      { object: "Drawer",    take: "open",    rmse: [6.519, 6.828, 4.197, 12.589, 5.405, 6.828, 1.627], r: [0.03, -0.26, 0.61, 0.14, 0.41, -0.26, 0.94] },
    ],
    /* last row: mean over the takes, each RMSE as a multiple of ours */
    mean: { rmseX: [7.2, 7.4, 2.9, 12.0, 5.1, 8.4, 1.0], r: [0.18, 0.25, 0.77, 0.00, 0.56, 0.21, 0.96] },
  },

  /* ---- tab:sim2sim, our simulator vs. Newton ---- */
  sim2sim: {
    wf: ["0.1", "1", "10"],
    rows: [
      { object: "Microwave", peak: [5.94, 6.26, 6.23],   aae: 0.06, rmse: 0.04 },
      { object: "Laptop",    peak: [2.77, 2.91, 3.02],   aae: 0.31, rmse: 0.01 },
      { object: "Oven",      peak: [3.11, 3.10, 3.12],   aae: 0.77, rmse: 0.05 },
      { object: "Drawer",    peak: [15.70, 10.01, 6.70], aae: 0.06, rmse: 0.33 },
    ],
  },

  /* ---- tab:cosim, two twins trained at CP1 and CP2 ---- */
  cosim: {
    rows: [
      { train: "CP1", test: "CP1", zeroShot: false, human: [0.11, 0.06, 1.00], robot: [0.44, 0.16, 0.94] },
      { train: "CP2", test: "CP1", zeroShot: true,  human: [0.51, 0.23, 0.96], robot: [0.26, 0.17, 0.94] },
      { train: "CP2", test: "CP2", zeroShot: false, human: [0.72, 0.11, 0.99], robot: [0.09, 0.20, 0.92] },
      { train: "CP1", test: "CP2", zeroShot: true,  human: [0.86, 0.23, 0.96], robot: [0.41, 0.15, 0.84] },
    ],
  },
};

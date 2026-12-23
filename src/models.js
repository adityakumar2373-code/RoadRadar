export const categories = [
  "Hatchback",
  "Sedan",
  "SUV",
  "Luxury car",
  "Electric car",
  "Motorcycle",
  "Scooter",
  "Auto-rickshaw",
  "E-rickshaw",
  "City bus",
  "School bus",
  "Truck",
  "Delivery van",
  "Ambulance",
  "Police car",
  "Fire engine",
  "Bicycle",
];
export const sizes = [
  [1.76, 3.85, 1.53],
  [1.8, 4.6, 1.47],
  [1.94, 4.72, 1.77],
  [1.98, 5.1, 1.45],
  [1.82, 4.4, 1.48],
  [0.62, 2.1, 1.4],
  [0.63, 1.76, 1.38],
  [1.46, 2.8, 1.85],
  [1.5, 2.94, 1.9],
  [2.5, 10.8, 3.22],
  [2.42, 8.5, 3.1],
  [2.48, 8.6, 3.4],
  [2.02, 5.2, 2.46],
  [2.05, 5.54, 2.64],
  [1.91, 4.65, 1.57],
  [2.48, 7.4, 3.23],
  [0.55, 1.75, 1.55],
];
export const paints = [
  "#3489fb",
  "#f8fafc",
  "#273956",
  "#ff604e",
  "#c1cbd7",
  "#13898e",
  "#f7b933",
  "#454aaa",
  "#f0f4fa",
  "#415570",
];
export function mesh(type) {
  const [w, l, h] = sizes[type],
    faces = [],
    tyre = "#182434",
    glass = "#233952",
    trim = "#98abbe",
    white = "#f2f5fb";
  const paint =
    [
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "#11a45c",
      "#148ab3",
      "#388de4",
      "#ffb512",
      "#ef7325",
      white,
      white,
      white,
      "#e92e35",
      "",
    ][type] || "paint";
  function face(color, ...points) {
    faces.push({ color, points });
  }
  function box(x, y, z, a, b, c, color, top = 1, offset = 0, side = 1) {
    const corners = (Z, s, d, t) =>
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([i, j]) => [x + i * a * 0.5 * t, y + d + j * b * 0.5 * s, Z]);
    const low = corners(z, 1, 0, 1),
      high = corners(z + c, top, offset, side);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      face(color, low[i], low[j], high[j], high[i]);
    }
    face(color, ...high);
    face(color, ...low.reverse());
  }
  function wheel(x, y, r, thin = false) {
    const n = 10,
      d = thin ? 0.095 : 0.2;
    for (const [R, X, c] of [
      [r, d, tyre],
      [r * 0.53, d + 0.024, trim],
    ]) {
      const ring = (i) =>
        Array.from({ length: n }, (_, j) => [
          x + i * X * 0.5,
          y + Math.sin((2 * j * Math.PI) / n) * R,
          r + Math.cos((2 * j * Math.PI) / n) * R,
        ]);
      const a = ring(-1),
        b = ring(1);
      face(c, ...b.slice().reverse());
      face(c, ...a);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        face(c, a[i], b[i], b[j], a[j]);
      }
    }
  }
  const bike = [5, 6, 16].includes(type),
    auto = [7, 8].includes(type),
    bus = [9, 10].includes(type),
    truck = type === 11 || type === 15,
    van = type === 12 || type === 13;
  if (bike) {
    const r = type === 16 ? 0.32 : 0.26;
    for (const i of [-1, 1]) wheel(0, i * (l / 2 - r), r, true);
    box(0, 0, r, 0.18, l * 0.57, type === 16 ? 0.09 : 0.38, paint);
    box(0, 0.34, r, 0.1, 0.11, 0.65, trim);
    box(0, 0.34, 0.91, w, 0.08, 0.06, tyre);
    box(0, -0.16, 0.67, 0.36, 0.48, 0.53, "paint", 0.87, 0.1);
    box(0, 0.01, 1.18, 0.33, 0.34, 0.32, tyre, 0.72);
    box(0, 0.175, 1.23, 0.31, 0.06, 0.14, glass);
  } else {
    const r = bus || truck ? 0.46 : auto ? 0.235 : 0.32;
    for (const i of [-1, 1]) {
      wheel(i * (w / 2 - 0.08), -l * 0.31, r);
      if (!auto) wheel(i * (w / 2 - 0.08), l * 0.31, r);
      if (truck) wheel(i * (w / 2 - 0.08), -l * 0.17, r);
    }
    if (auto) wheel(0, l * 0.38, r, true);
    box(0, 0, r * 0.73, w * 0.99, l * 0.98, h * 0.28, paint);
    if (auto) {
      box(
        0,
        -0.04,
        h * 0.41,
        w * 0.93,
        l * 0.91,
        h * 0.52,
        glass,
        0.83,
        -0.13,
        0.95,
      );
      box(
        0,
        -0.1,
        h * 0.84,
        w,
        l * 0.91,
        h * 0.16,
        type === 7 ? "#ffcb25" : white,
        0.94,
        -0.04,
      );
      box(0, l * 0.29, h * 0.35, w, l * 0.27, 0.36, "#ffc315");
      for (const i of [-1, 1])
        box(i * w * 0.466, 0.18, h * 0.4, 0.055, 0.075, h * 0.47, paint);
    } else if (bus) {
      box(0, 0, 0.66, w, l, h * 0.3, paint);
      box(0, 0, h * 0.49, w * 0.99, l * 0.99, h * 0.41, glass, 0.99);
      box(0, 0, h * 0.9, w, l * 0.99, h * 0.1, paint, 0.99);
      for (const side of [-1, 1]) {
        for (let j = 0; j <= 8; j++)
          box(
            side * w * 0.493,
            (j / 8 - 0.5) * l * 0.96,
            h * 0.46,
            0.055,
            0.096,
            h * 0.46,
            paint,
          );
        box(
          side * w * 0.5,
          0,
          h * 0.39,
          0.04,
          l * 0.98,
          0.16,
          type === 10 ? tyre : white,
        );
      }
      box(0, -1, h, w * 0.7, l * 0.34, 0.13, trim);
    } else if (truck || van) {
      box(0, l * 0.33, 0.53, w, l * 0.33, h * 0.34, paint);
      box(
        0,
        l * 0.33,
        h * 0.49,
        w * 0.98,
        l * 0.312,
        h * 0.34,
        glass,
        0.75,
        -0.11,
      );
      box(0, l * 0.306, h * 0.82, w, l * 0.27, 0.16, paint);
      box(
        0,
        -l * 0.172,
        0.58,
        w,
        l * 0.64,
        h - 0.58,
        truck && type !== 15 ? "#b2c1cf" : paint,
      );
      for (const i of [-1, 1])
        box(
          i * w * 0.5,
          -l * 0.17,
          h * 0.51,
          0.045,
          l * 0.635,
          0.17,
          type === 13 || type === 15 ? "#f33436" : "#7185a2",
        );
      if (type === 15)
        for (const i of [-1, 1])
          box(i * 0.46, -0.25, h, 0.12, l * 0.68, 0.12, white);
      if (type === 13) {
        box(0, -0.95, h + 0.01, 0.3, 1.15, 0.02, "#f23942");
        box(0, -0.95, h + 0.02, 1.15, 0.3, 0.02, "#f23942");
      }
    } else {
      box(0, 0, h * 0.37, w, l * 0.98, h * 0.22, paint, 0.96, 0, 0.98);
      const hatch = type === 0 || type === 2;
      box(
        0,
        -l * 0.068,
        h * 0.585,
        w * 0.945,
        l * (hatch ? 0.78 : 0.7),
        h * 0.38,
        glass,
        hatch ? 0.73 : 0.55,
        -0.11,
        0.86,
      );
      box(
        0,
        -l * 0.068 - 0.11,
        h * 0.945,
        w * 0.81,
        l * (hatch ? 0.58 : 0.4),
        h * 0.055,
        paint,
        0.96,
      );
      for (const i of [-1, 1])
        box(i * w * 0.46, -l * 0.04, h * 0.57, 0.06, 0.12, h * 0.36, paint);
      if (type === 4) box(0, -0.2, h, w * 0.69, l * 0.32, 0.025, glass);
      if (type === 14)
        for (const i of [-1, 1])
          box(i * w * 0.51, 0, h * 0.36, 0.045, l * 0.94, 0.14, "#1864e4");
    }
    for (const i of [-1, 1]) {
      box(i * w * 0.34, l * 0.495, r + 0.16, w * 0.22, 0.076, 0.14, "head");
      box(i * w * 0.34, -l * 0.495, r + 0.19, w * 0.22, 0.08, 0.16, "tail");
      if (!auto)
        box(i * w * 0.525, l * 0.216, h * 0.62, 0.15, 0.18, 0.115, paint);
    }
    box(0, l * 0.504, r + 0.13, w * 0.42, 0.05, 0.135, tyre);
    if ([13, 14, 15].includes(type))
      for (const i of [-1, 1])
        box(
          i * 0.28,
          0.23,
          h,
          0.54,
          0.24,
          0.16,
          i === 1 ? "#ff3848" : "#2678fc",
        );
  }
  return faces;
}

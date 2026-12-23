// A copy of the specification's assets/spec/figures.json (format vrmxa-figures, version 1), taken 2026-12-23.
// Spec, Spec-F and Spec-M: the published shapes of Spec, as body values of the edit document (VRMX-A §5.1, D52).
// test/figures.test.mjs checks this copy against the specification's file. Update both together.
export default {
  "format": "vrmxa-figures",
  "version": 1,
  "base": {
    "name": "Spec",
    "sha256": "81dadc422ad70bd4cd72f724258afad70f35685ca5c3c7162c7d432bc424c253"
  },
  "figures": [
    {
      "id": "spec",
      "name": "Spec",
      "status": "standard",
      "body": {},
      "measurements": "spec.measurements.json",
      "note": "The android: gender-neutral, the base itself. Every item is based on this figure."
    },
    {
      "id": "spec-f",
      "name": "Spec-F",
      "status": "standard",
      "adopted": "2026-12-23",
      "body": {
        "slender": -0.3,
        "chestLength": 0.75,
        "chestSize": -0.2,
        "neckWidth": 0.25,
        "shoulderWidth": 0.4,
        "armLength": 0.6,
        "bustSize": 0.75,
        "waistLength": 0.85,
        "waistSize": 0.45,
        "hipSize": 0.6
      },
      "measurements": "spec-f.measurements.json",
      "note": "Female. In the proportions of a published female figure that sewing patterns are drawn for, at 0.866 of its size, with Spec's own legs."
    },
    {
      "id": "spec-m",
      "name": "Spec-M",
      "status": "provisional",
      "adopted": "2026-12-23",
      "body": {
        "physique": 1,
        "slender": -0.9,
        "chestLength": 0.8,
        "chestSize": 0.75,
        "neckWidth": 0.6,
        "shoulderWidth": 0.8,
        "armLength": 0.5,
        "handSize": 0.3,
        "waistLength": 0.5,
        "waistSize": 1.95,
        "hipSize": -0.65,
        "legLength": 0.2,
        "footSize": 0.3
      },
      "measurements": "spec-m.measurements.json",
      "note": "Male. Chest, waist and hips from a published male figure, at 0.866 of its size. Provisional: the length of his upper body is an estimate, and no garment drawn for a man has been tried on him."
    }
  ]
};

// The published figures (VRMX-A §5.1, D52): Spec, Spec-F and Spec-M. A figure is a set of body values on Spec and not
// a base of its own: a character stores the values, and every item stays based on Spec.
import LIST from '../data/figures.js';
import { BODY_SLIDERS } from './body.js';

export const FIGURES = Object.freeze(LIST.figures.map((f) => Object.freeze({ ...f, body: Object.freeze({ ...f.body }) })));
export const figureById = (id) => FIGURES.find((f) => f.id === id) || null;

/** The published figure these body values are, or null: every slider within a thousandth of the figure's. */
export const figureOf = (body = {}) => FIGURES.find((f) => Object.keys(BODY_SLIDERS)
  .every((k) => Math.abs((Number(body[k]) || 0) - (f.body[k] ?? 0)) < 1e-3)) || null;

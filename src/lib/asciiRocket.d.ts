/** Options: rows of detail (8+; width is rows / 0.6 columns), time in seconds (the spin), tilt and lean in degrees, flame. */
export function render(o?: { rows?: number; time?: number; tilt?: number; lean?: number; flame?: boolean }): { body: string; flame: string };

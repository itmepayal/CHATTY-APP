/** Keep provider URLs centralized so OpenFreeMap can be replaced without changing map UI. */
const customStyleUrl = process.env.EXPO_PUBLIC_MAP_STYLE_URL?.trim();
const customDarkStyleUrl = process.env.EXPO_PUBLIC_MAP_DARK_STYLE_URL?.trim();

export const MAP_STYLES = {
  light: customStyleUrl || "https://tiles.openfreemap.org/styles/bright",
  dark: customDarkStyleUrl || "https://tiles.openfreemap.org/styles/dark",
};

export const MAP_DEFAULT_CENTER: [number, number] = [0, 20];
export const MAP_DEFAULT_ZOOM = 2;

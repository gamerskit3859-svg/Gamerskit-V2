/** Apart from theme.ts because the root layout, a server component, needs these. */
export const THEME_KEY = "gk:theme";

/** Runs before the page is drawn, so a dark page does not flash white first. */
export const THEME_SCRIPT = `try{if(localStorage.getItem("${THEME_KEY}")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}`;

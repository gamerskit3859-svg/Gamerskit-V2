/** Apart from ad-tags.ts because the root layout, a server component, needs these. */
export const TAGS_URL = "/api/settings/tags";

/** Asks which ad tags are on while the page is still loading. Not in the admin. */
export const TAGS_SCRIPT = `if(!/^\\/(admin|connect)(\\/|$)/.test(location.pathname))window.__gkTags=fetch("${TAGS_URL}").then(function(r){return r.ok?r.json():null}).catch(function(){return null})`;

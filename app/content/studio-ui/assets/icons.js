/* Simple geometric icon paths used by the Studio UI via CSS mask (24x24 box). */
var ICONS = {
    folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
    file: "M6 3h8l5 5v13H6z M14 3v5h5",
    "file-plus": "M6 3h8l5 5v13H6z M14 3v5h5 M12 12v6 M9 15h6",
    "file-pen": "M6 3h8l5 5v6 M6 3v18h6 M16 22l5-5-2-2-5 5z",
    "file-x": "M6 3h8l5 5v13H6z M14 3v5h5 M9 13l4 4 M13 13l-4 4",
    "file-diff": "M6 3h8l5 5v13H6z M14 3v5h5 M12 10v4 M10 12h4 M10 18h4",
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M20 20l-4-4",
    check: "M5 13l4 4 10-11",
    "check-circle": "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z M8 12l3 3 5-6",
    "arrow-left": "M19 12H5 M11 18l-6-6 6-6",
    rocket: "M5 16l-2 5 5-2 M14 4l6 6-9 9-3-3z M14 4l-7 7 3 3 7-7",
    "chevron-right": "M9 6l6 6-6 6",
    image: "M3 5h18v14H3z M8 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M21 16l-5-5-7 7",
    upload: "M12 16V4 M7 9l5-5 5 5 M4 20h16",
    sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v3 M12 19v3 M5 5l2 2 M17 17l2 2 M2 12h3 M19 12h3 M5 19l2-2 M17 7l2-2",
    moon: "M21 13a8 8 0 1 1-9-10 6 6 0 0 0 9 10z",
    eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    code: "M9 8l-5 4 5 4 M15 8l5 4-5 4",
    list: "M8 6h13 M8 12h13 M8 18h13 M3 6h.5 M3 12h.5 M3 18h.5",
    logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9",
    bold: "M7 5h6a3.5 3.5 0 0 1 0 7H7z M7 12h7a3.5 3.5 0 0 1 0 7H7z",
    italic: "M19 4h-9 M14 20H5 M15 4L9 20",
    heading: "M6 4v16 M18 4v16 M6 12h12",
    quote: "M7 7H4v6h3l-1 4 M17 7h-3v6h3l-1 4",
    plus: "M12 5v14 M5 12h14",
    trash: "M4 7h16 M9 7V5h6v2 M6 7l1 13h10l1-13",
    pen: "M16 3l5 5L8 21H3v-5z",
    git: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M9 12h6 M12 9v6",
};
function iconCss(name) {
    var d = ICONS[name] || ICONS.file;
    var svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
    return `url('data:image/svg+xml;utf8,${encodeURIComponent(svg)}')`;
}
function _icon(name, cls) {
    var span = document.createElement("span");
    span.className = `ico${cls ? ` ${cls}` : ""}`;
    var u = iconCss(name);
    span.style.webkitMaskImage = u;
    span.style.maskImage = u;
    return span;
}
function _iconHTML(name, cls) {
    var u = iconCss(name).replace(/'/g, "&#39;");
    return `<span class="ico ${cls || ""}" style="-webkit-mask-image:${u};mask-image:${u}"></span>`;
}

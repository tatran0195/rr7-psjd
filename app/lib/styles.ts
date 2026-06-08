/** App styles (inlined; no external resources so SSR + preview work offline). */
export const appStyles = `
:root{--bg:#0d1117;--panel:#161b22;--border:#30363d;--text:#e6edf3;--muted:#8b949e;--accent:#2f81f7}
*{box-sizing:border-box}
body{margin:0;font:15px/1.6 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--text)}
a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}
.shell{display:grid;grid-template-columns:260px 1fr;min-height:100vh}
.side{border-right:1px solid var(--border);background:var(--panel);padding:18px}
.side .brand{font-weight:700;font-size:16px;margin-bottom:4px}
.side .sub{color:var(--muted);font-size:12px;margin-bottom:16px}
.side .search{width:100%;padding:7px 10px;border:1px solid var(--border);border-radius:7px;background:#0d1117;color:var(--text);margin-bottom:14px}
.nav-folder{margin:10px 0 4px;font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--muted)}
.nav a{display:block;padding:5px 8px;border-radius:6px;color:var(--text);font-size:14px}
.nav a:hover{background:#1f2630;text-decoration:none}
.nav a.active{background:#1f2630;color:var(--accent)}
.content{display:grid;grid-template-columns:1fr 220px;gap:32px;padding:36px 44px;max-width:1100px}
.prose h1{font-size:30px;border-bottom:1px solid var(--border);padding-bottom:8px}
.prose h2{font-size:22px;margin-top:32px}
.prose h3{font-size:18px}
.prose code{background:#1f2630;padding:1px 6px;border-radius:5px;font-size:.9em}
.prose pre{background:#0a0e14;border:1px solid var(--border);border-radius:8px;padding:14px;overflow:auto}
.prose pre code{background:none;padding:0}
.prose blockquote,.prose .callout{border-left:3px solid var(--accent);margin:14px 0;padding:8px 14px;background:#11161d;border-radius:0 6px 6px 0}
.toc{position:sticky;top:24px;align-self:start;font-size:13px}
.toc .t{color:var(--muted);text-transform:uppercase;font-size:11px;margin-bottom:8px}
.toc a{display:block;color:var(--muted);padding:3px 0}
.toc a:hover{color:var(--text)}
.toc a.d3{padding-left:12px}
.muted{color:var(--muted)}
.searchres{padding:36px 44px;max-width:780px}
.searchres .hit{border:1px solid var(--border);border-radius:8px;padding:12px 14px;margin-bottom:10px;background:var(--panel)}
.searchres .crumb{color:var(--muted);font-size:12px}
.searchres mark{background:#3b2f00;color:#ffd866;padding:0 2px;border-radius:3px}
.topbar{grid-column:1/-1;display:flex;gap:12px;align-items:center;padding:10px 18px;border-bottom:1px solid var(--border);background:var(--panel)}
.studio-link{margin-left:auto;font-size:13px}
.instant-results{position:absolute;left:0;right:0;top:38px;z-index:20;background:#0d1117;border:1px solid var(--border);border-radius:8px;overflow:hidden;box-shadow:0 8px 28px rgba(0,0,0,.5)}
.instant-hit{display:block;padding:8px 10px;border-bottom:1px solid var(--border)}
.instant-hit:hover{background:#1f2630;text-decoration:none}
.instant-title{display:block;font-size:13px;color:var(--text)}
.instant-snip{display:block;font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.instant-empty{padding:8px 10px;color:var(--muted);font-size:12px}
.pm-toolbar{display:flex;gap:6px;align-items:center;margin-bottom:10px;padding-bottom:10px;border-bottom:1px solid var(--border)}
.pm-toolbar button{background:transparent;border:1px solid var(--border);color:var(--text);border-radius:5px;padding:4px 10px;cursor:pointer;font-size:13px}
.pm-toolbar button:hover{border-color:var(--accent)}
.pm-editor{min-height:300px;outline:none;border:1px solid var(--border);border-radius:8px;padding:16px 20px;background:#0a0e14}
.pm-editor:focus-within{border-color:var(--accent)}
.pm-editor .ProseMirror{outline:none;position:relative;word-wrap:break-word;white-space:pre-wrap}
.pm-editor .ProseMirror pre{white-space:pre-wrap}
.pm-editor .ProseMirror li{position:relative}
.ProseMirror-selectednode{outline:2px solid var(--accent)}
.edit-link{font-size:12px;margin-left:12px}
.locale-switch{display:flex;gap:6px;margin:0 0 12px}
.locale-switch a{font-size:11px;padding:2px 8px;border:1px solid var(--border);border-radius:999px;color:var(--muted)}
.locale-switch a.active{color:var(--accent);border-color:var(--accent)}
.locale-switch a:hover{text-decoration:none;color:var(--text)}
`;

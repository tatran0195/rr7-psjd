/**
 * Studio UI styles — a clean-room port of nuxt/studio's look (Nuxt UI design
 * system): Nuxt green accent (#00DC82), black/white primary, light + dark mode,
 * neutral grays, soft/solid button variants, status colors for the review diffs.
 * Inline so it works offline / in sandboxed previews.
 */
export const STUDIO_CSS = `
/* ---- Nuxt UI design tokens ---- */
:root{
  --green-400:#00DC82;--green-500:#00C16A;--green-600:#00A155;
  --bg:#ffffff;--bg-muted:#f7f8f8;--bg-elevated:#f1f2f3;--bg-accented:#e6e8eb;
  --text:#0c0d0e;--text-muted:#6b7280;--text-dimmed:#9ca3af;--text-toned:#374151;
  --border:#e5e7eb;--border-strong:#d1d5db;--primary:#0c0d0e;--primary-fg:#ffffff;
  --success:#00C16A;--info:#3b82f6;--warning:#f59e0b;--error:#ef4444;
  --radius:6px;--shadow:0 1px 2px rgba(0,0,0,.06),0 1px 3px rgba(0,0,0,.1);
  color-scheme:light;
}
.dark{
  --bg:#0a0a0a;--bg-muted:#111113;--bg-elevated:#1a1a1c;--bg-accented:#27272a;
  --text:#fafafa;--text-muted:#a1a1aa;--text-dimmed:#71717a;--text-toned:#d4d4d8;
  --border:#27272a;--border-strong:#3f3f46;--primary:#fafafa;--primary-fg:#0a0a0a;
  color-scheme:dark;
}
*{box-sizing:border-box}
html,body,#app{height:100%}
body{margin:0;font:14px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;background:var(--bg);color:var(--text);-webkit-font-smoothing:antialiased}
button{font:inherit}
a{color:inherit;text-decoration:none}
.loading{display:flex;height:100%;align-items:center;justify-content:center;color:var(--text-dimmed)}

/* ---- icons (inline svg via mask) ---- */
.ico{display:inline-block;width:1em;height:1em;background:currentColor;-webkit-mask-size:contain;mask-size:contain;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;-webkit-mask-position:center;mask-position:center;vertical-align:-0.125em;flex:0 0 auto}

/* ---- app shell ---- */
.studio{display:flex;flex-direction:column;height:100%;background:var(--bg)}
.app-header{display:flex;align-items:center;gap:8px;height:48px;padding:0 12px;border-bottom:.5px solid var(--border);background:color-mix(in srgb,var(--bg-muted) 70%,transparent);backdrop-filter:blur(8px)}
.app-logo{display:flex;align-items:center;gap:7px;font-weight:600;font-size:13px;padding-right:6px}
.app-logo .dot{width:18px;height:18px;border-radius:5px;background:var(--green-400);display:flex;align-items:center;justify-content:center;color:#08160f;font-size:12px}
.tabs{display:flex;align-items:center;gap:2px}
.tab{display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:var(--radius);color:var(--text-muted);font-size:13px;font-weight:500;cursor:pointer;border:0;background:transparent;position:relative}
.tab:hover{color:var(--text);background:var(--bg-elevated)}
.tab.active{color:var(--text)}
.tab.active::after{content:"";position:absolute;left:8px;right:8px;bottom:-1px;height:2px;background:var(--primary);border-radius:2px}
.spacer{flex:1}
.repo-chip{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--text-muted);padding:4px 8px;border:.5px solid var(--border);border-radius:999px;background:var(--bg)}
.repo-chip .branch{color:var(--text-toned)}

/* ---- buttons ---- */
.btn{display:inline-flex;align-items:center;gap:6px;border:.5px solid transparent;border-radius:var(--radius);padding:6px 11px;font-size:13px;font-weight:500;cursor:pointer;transition:background .12s,border-color .12s,opacity .12s;white-space:nowrap}
.btn:disabled{opacity:.45;cursor:not-allowed}
.btn-primary{background:var(--primary);color:var(--primary-fg)}
.btn-primary:not(:disabled):hover{opacity:.85}
.btn-soft{background:var(--bg-elevated);color:var(--text)}
.btn-soft:not(:disabled):hover{background:var(--bg-accented)}
.btn-ghost{background:transparent;color:var(--text-muted)}
.btn-ghost:hover{background:var(--bg-elevated);color:var(--text)}
.btn-outline{background:transparent;border-color:var(--border-strong);color:var(--text)}
.btn-outline:hover{background:var(--bg-elevated)}
.btn-success{background:var(--green-500);color:#08160f}
.btn-success:not(:disabled):hover{background:var(--green-400)}
.btn-danger{background:transparent;color:var(--error);border-color:color-mix(in srgb,var(--error) 30%,transparent)}
.btn-danger:hover{background:color-mix(in srgb,var(--error) 12%,transparent)}
.btn-icon{padding:6px;width:30px;height:30px;justify-content:center}
.btn-sm{padding:4px 8px;font-size:12px}

/* ---- badges ---- */
.badge{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:600;padding:1px 7px;border-radius:999px;line-height:1.4}
.badge-neutral{background:var(--bg-accented);color:var(--text-toned)}
.badge-primary{background:color-mix(in srgb,var(--primary) 14%,transparent);color:var(--text)}
.badge-green{background:color-mix(in srgb,var(--green-500) 16%,transparent);color:var(--green-600)}
.badge-blue{background:color-mix(in srgb,var(--info) 16%,transparent);color:var(--info)}
.badge-red{background:color-mix(in srgb,var(--error) 16%,transparent);color:var(--error)}
.badge-amber{background:color-mix(in srgb,var(--warning) 16%,transparent);color:var(--warning)}

/* ---- subheader (breadcrumb + toolbar) ---- */
.subbar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 16px;border-bottom:.5px solid var(--border);background:color-mix(in srgb,var(--bg-muted) 70%,transparent)}
.crumb{display:flex;align-items:center;gap:6px;font-size:13px;color:var(--text-muted);min-width:0}
.crumb b{color:var(--text);font-weight:600}
.crumb .ico{color:var(--text-dimmed)}
.toolbar{display:flex;align-items:center;gap:4px}

/* ---- main layout: sidebar + editor + preview ---- */
.body{flex:1;display:grid;grid-template-columns:248px 1fr;min-height:0}
.sidebar{border-right:.5px solid var(--border);background:var(--bg-muted);overflow:auto;display:flex;flex-direction:column}
.sidebar .search{margin:12px;position:relative}
.sidebar .search input{width:100%;padding:7px 10px 7px 30px;border:.5px solid var(--border);border-radius:var(--radius);background:var(--bg);color:var(--text);font-size:13px}
.sidebar .search input:focus{outline:none;border-color:var(--border-strong);box-shadow:0 0 0 1px var(--border-strong)}
.sidebar .search .ico{position:absolute;left:9px;top:50%;transform:translateY(-50%);color:var(--text-dimmed);font-size:15px}
.section-head{display:flex;align-items:center;gap:6px;padding:4px 14px;margin-top:4px}
.section-head h3{margin:0;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--text-dimmed);font-weight:600}
.section-head .line{flex:1;height:1px;background:var(--border)}
.tree{padding:2px 8px 8px}
.tree-item{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:var(--radius);cursor:pointer;font-size:13px;color:var(--text-toned)}
.tree-item:hover{background:var(--bg-elevated)}
.tree-item.active{background:var(--bg-accented);color:var(--text);font-weight:500}
.tree-item .ico{color:var(--text-dimmed);font-size:15px}
.tree-item.active .ico{color:var(--text)}
.tree-item .status{margin-left:auto;width:7px;height:7px;border-radius:50%}
.status.created{background:var(--green-500)}
.status.updated{background:var(--warning)}
.status.deleted{background:var(--error)}

/* ---- editor area ---- */
.editor{display:flex;flex-direction:column;min-width:0;background:var(--bg)}
.editor-tabs{display:flex;gap:2px;padding:6px 14px;border-bottom:.5px solid var(--border)}
.etab{padding:5px 10px;font-size:12px;font-weight:500;color:var(--text-muted);border-radius:var(--radius);cursor:pointer}
.etab:hover{background:var(--bg-elevated);color:var(--text)}
.etab.active{background:var(--bg-accented);color:var(--text)}
.editor-body{flex:1;overflow:auto;min-height:0}
.empty{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:10px;color:var(--text-dimmed);text-align:center;padding:40px}
.empty .ico{font-size:40px;color:var(--border-strong)}
textarea.code{width:100%;height:100%;border:0;resize:none;background:var(--bg);color:var(--text);font:13px/1.7 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;padding:18px 22px;outline:none}
.fields{padding:18px 22px;display:flex;flex-direction:column;gap:14px;max-width:640px}
.fields label{display:block;font-size:12px;font-weight:600;color:var(--text-toned);margin-bottom:5px}
.fields input{width:100%;padding:7px 10px;border:.5px solid var(--border);border-radius:var(--radius);background:var(--bg);color:var(--text);font-size:13px}
.fields input:focus{outline:none;box-shadow:0 0 0 2px color-mix(in srgb,var(--primary) 20%,transparent)}
.prose-area{padding:22px 28px;max-width:760px;margin:0 auto}
.prose-area h1{font-size:28px;border-bottom:.5px solid var(--border);padding-bottom:8px}
.prose-area h2{font-size:21px;margin-top:28px}
.prose-area code{background:var(--bg-elevated);padding:1px 5px;border-radius:4px;font-size:.9em}
.prose-area pre{background:var(--bg-muted);border:.5px solid var(--border);border-radius:8px;padding:14px;overflow:auto}
.prose-area pre code{background:none;padding:0}
.prose-area blockquote{border-left:3px solid var(--green-400);margin:14px 0;padding:6px 14px;background:var(--bg-muted);color:var(--text-toned);border-radius:0 6px 6px 0}

/* ---- review page ---- */
.review{display:flex;flex-direction:column;height:100%}
.review-list{flex:1;overflow:auto;padding:18px;max-width:860px;margin:0 auto;width:100%}
.review-group{margin-bottom:22px}
.review-group .gh{display:flex;align-items:center;gap:7px;margin-bottom:10px}
.review-group .gh .ico{font-size:15px}
.review-group .gh.created .ico{color:var(--green-500)}
.review-group .gh.updated .ico{color:var(--warning)}
.review-group .gh.deleted .ico{color:var(--error)}
.review-group .gh span{font-size:12px;font-weight:700}
.diff-card{border:.5px solid var(--border);border-radius:8px;overflow:hidden;margin-bottom:10px;background:var(--bg)}
.diff-card .dh{display:flex;align-items:center;gap:8px;padding:8px 12px;background:var(--bg-muted);border-bottom:.5px solid var(--border);font-size:12px;cursor:pointer}
.diff-card .dh .path{font-family:ui-monospace,monospace;color:var(--text)}
.diff-card .dh .ico{color:var(--text-dimmed)}
.diff-card .dh .chev{margin-left:auto;transition:transform .15s}
.diff-card.open .dh .chev{transform:rotate(90deg)}
.diff-body{display:none;font-family:ui-monospace,monospace;font-size:12px;line-height:1.6;overflow:auto;max-height:340px}
.diff-card.open .diff-body{display:block}
.diff-line{display:flex;padding:0 12px;white-space:pre-wrap;word-break:break-word}
.diff-line .gutter{flex:0 0 24px;color:var(--text-dimmed);user-select:none;text-align:center}
.diff-line.add{background:color-mix(in srgb,var(--green-500) 12%,transparent)}
.diff-line.add .gutter{color:var(--green-600)}
.diff-line.del{background:color-mix(in srgb,var(--error) 12%,transparent)}
.diff-line.del .gutter{color:var(--error)}

/* ---- commit header (review) ---- */
.commit-bar{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:.5px solid var(--border);background:var(--bg-muted)}
.commit-bar input{flex:1;padding:7px 11px;border:.5px solid var(--border);border-radius:var(--radius);background:var(--bg);color:var(--text);font-size:13px}
.commit-bar input:focus{outline:none;box-shadow:0 0 0 1px var(--border-strong)}

/* ---- success page ---- */
.success{height:100%;display:flex;align-items:center;justify-content:center;background:var(--bg)}
.success .inner{display:flex;flex-direction:column;gap:24px;max-width:420px;text-align:center;padding:24px}
.success .circle{width:64px;height:64px;border-radius:50%;background:color-mix(in srgb,var(--success) 12%,transparent);display:flex;align-items:center;justify-content:center;margin:0 auto;color:var(--success);font-size:32px}
.success h1{font-size:24px;font-weight:700;margin:0 0 6px}
.success p{color:var(--text-dimmed);margin:0}
.success a.commit-link{color:var(--info)}

/* ---- login ---- */
.login{height:100%;display:flex;align-items:center;justify-content:center;background:var(--bg)}
.login .card{width:380px;border:.5px solid var(--border);border-radius:14px;padding:32px;text-align:center;background:var(--bg);box-shadow:var(--shadow)}
.login .dot{width:44px;height:44px;border-radius:11px;background:var(--green-400);display:flex;align-items:center;justify-content:center;color:#08160f;font-size:24px;margin:0 auto 18px}
.login h1{font-size:20px;margin:0 0 6px}
.login p{color:var(--text-muted);font-size:13px;margin:0 0 22px}

/* ---- media grid ---- */
.media-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:12px;padding:18px}
.media-cell{border:.5px solid var(--border);border-radius:8px;overflow:hidden;background:var(--bg);cursor:pointer;display:flex;flex-direction:column}
.media-cell:hover{border-color:var(--border-strong)}
.media-cell .thumb{height:96px;background:var(--bg-muted);display:flex;align-items:center;justify-content:center;overflow:hidden}
.media-cell .thumb img{max-width:100%;max-height:100%;object-fit:contain}
.media-cell .thumb .ico{font-size:28px;color:var(--text-dimmed)}
.media-cell .meta{padding:7px 9px;border-top:.5px solid var(--border)}
.media-cell .meta .nm{font-size:12px;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.media-cell .meta .sz{font-size:11px;color:var(--text-dimmed)}
.upload-zone{margin:18px;border:1.5px dashed var(--border-strong);border-radius:10px;padding:26px;text-align:center;color:var(--text-muted);cursor:pointer}
.upload-zone:hover{border-color:var(--green-400);color:var(--text)}

/* ---- toast ---- */
.toasts{position:fixed;bottom:18px;right:18px;display:flex;flex-direction:column;gap:8px;z-index:100}
.toast{display:flex;align-items:center;gap:9px;background:var(--bg);border:.5px solid var(--border);border-radius:8px;padding:10px 14px;font-size:13px;box-shadow:var(--shadow);max-width:380px;animation:slidein .2s ease}
.toast.success{border-color:color-mix(in srgb,var(--success) 40%,transparent)}
.toast.error{border-color:color-mix(in srgb,var(--error) 40%,transparent)}
.toast .ico{font-size:16px}
.toast.success .ico{color:var(--success)}.toast.error .ico{color:var(--error)}
.toast a{color:var(--info)}
@keyframes slidein{from{transform:translateY(8px);opacity:0}to{transform:translateY(0);opacity:1}}

/* ---- conflict banner ---- */
.conflict{margin:14px;border:.5px solid color-mix(in srgb,var(--warning) 45%,transparent);border-radius:8px;background:color-mix(in srgb,var(--warning) 8%,transparent);padding:12px 14px}
.conflict h4{margin:0 0 6px;color:var(--warning);font-size:13px;display:flex;align-items:center;gap:6px}
.conflict pre{margin:6px 0 0;font-size:11px;max-height:120px;overflow:auto;background:var(--bg-muted);padding:8px;border-radius:6px}
.muted{color:var(--text-muted)}.dimmed{color:var(--text-dimmed)}
.avatar{width:24px;height:24px;border-radius:50%}
`;

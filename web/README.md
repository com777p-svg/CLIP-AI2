# CLIP AI Web Studio

Browser-based Arabic RTL editor built with Vite and FFmpeg.wasm.

## Implemented in this milestone
- Import multiple local video files by file picker or drag-and-drop, then preview the selected clip.
- Timeline ordering, removal, splitting at the playhead, seeking within the selected clip, and per-clip in/out trimming.
- Import one background audio file, preview it, adjust its level, and mix it with source clip audio during MP4 export.
- Live brightness, contrast, and saturation adjustments, also applied during MP4 export.
- MP4 export in-browser with FFmpeg.wasm; output dimensions are even-numbered for H.264 compatibility, uses broadly supported yuv420p pixel format, and applies frame rate and encoding settings.
- Save/load a `.clipai` project metadata file, including clip trim points and export settings. Original video and audio media remain local and must be re-selected/re-imported when reopening a project.
- No video uploads or account credentials are sent to a server.
- Development and preview servers bind to localhost by default, rather than exposing the editor to the local network.
- Security note: the Vite development toolchain currently receives a high-severity `picomatch` ReDoS advisory through transitive development dependencies. It is not included in the production bundle; keep the development server bound to localhost. The full audit report is retained as a CI artifact while the production dependency audit is enforced.

## Run
```bash
npm install
npm run dev
npm run build
npm run preview
```

## Limitations
- FFmpeg.wasm core is downloaded from unpkg on first export; internet is required for initial engine loading. Export can exceed available RAM on long/high-resolution videos, especially on phones.
- This milestone is a single video sequence with one background audio layer, not a full multi-track compositor. Audio preview is separate from video preview; final export mixes the imported background track with source audio when present.
- Creator Workspace now combines transcript cue windows with nearby visual scene-change signals to rank review candidates. Scores expose their evidence and remain heuristic; the engine does not understand semantic events or guarantee publishability.
- Editable Arabic/English starter copy is a template, not model-generated writing or machine translation. Original audio is preserved.
- Control server code and Supabase SQL migration are included, but accounts and wallet remain inactive until Supabase is configured and the migration is applied.
- AI Lab execution, URL downloading, social publishing, and end-to-end automatic rendering are not active. They require provider integrations, credentials, security controls, and integration tests.
- HTTPS deployment still requires repository hosting configuration and a successful deployment run.

- A server-side multi-provider AI gateway now supports Gemini, OpenAI, and Anthropic for transcript-based semantic analysis. Configure provider keys and Supabase authentication in Netlify; see `docs/MULTI-PROVIDER-AI.md`.
- Creator Brain includes an explicit cloud-AI action. It sends transcript text/timestamps and sparse scene markers only; source video/audio are not uploaded. The AI gateway remains unavailable until server secrets and authentication are configured.

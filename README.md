# Partpile

A shared workspace for school research projects. Start with a blank board or the research-paper template. Owners and co-leaders can assign sections, set deadlines, request changes, and approve drafts. Groupmates can share sources and submit text, an HTTPS link, or a PDF. The Word export follows the saved section order and includes PDF filenames as references.

## Local development

Run `npm ci` and `npm run dev`. Copy `.env.example` to `.env.local` and fill in the Firebase web app configuration, or run with the Auth and Firestore emulators.

For emulator testing, install JDK 21, then run:

```shell
npx firebase-tools emulators:start --project demo-partpile --only auth,firestore
```

Set `VITE_USE_FIREBASE_EMULATOR=true` in `.env.local`. Emulator mode is restricted to Vite development builds.

## Production

1. Create a Firebase Spark project and register a web app. Use the project's web config for the four `VITE_FIREBASE_*` variables. Keep service-account credentials out of the frontend.
2. Enable Google under Authentication → Sign-in method and select a support email. Create a Cloud Firestore Standard database and deploy the rules and index configuration with `npx firebase-tools deploy --project YOUR_PROJECT_ID --only firestore:rules,firestore:indexes`.
3. Deploy the Vite app to Vercel, with the same four environment variables set for Production. Run `npm run build` and publish `dist`. Add the final Vercel hostname to Firebase Authentication's authorized domains before testing Google sign-in.

Pushes to `main` in the connected GitHub repository deploy the frontend to [Partpile](https://partpile.vercel.app/). Firestore rule and index changes deploy through the Firebase CLI.

Invites are private links that grant project access to signed-in recipients. External links retain the permissions set by their document provider. Project members can view and download attached PDFs. Each attached file can be up to 25 MiB (50 MiB per submission, 3 files) and uses the project's Firestore storage and transfer quotas.

Project chat, paragraph comments, meeting notes, and the defense plan are shared with project members. Chat shows the latest 80 messages. Unsent text and links, notification read markers, and theme preferences are stored in the current browser. The final Word submission can include a title page, a table of contents updated by Word, and a reference list from shared sources.

Owners can reset an invite, remove a member, archive a project, or move it to Trash. Archives stay readable and exportable. Trashed projects can be restored by their owners.

Install Partpile from Settings in a supported browser. The installed app uses the same shared workspace and needs internet access.

Owners can download a ZIP containing research parts, revision history, checklists, sources, and attached PDFs. Import creates a private copy with no members or assignments. Imported revisions are attributed to the importer. Chat, meeting notes, comments, and defense plans are excluded. Backups support 100 parts, 250 sources, 100 PDF attachments, and a 40 MiB archive.

## Features added in this version

- **Shared drafts.** When a part has co-authors, they write in the same draft at the same time. Changes merge by paragraph (and by word inside one paragraph); if two people change the exact same words, both versions are kept. Single-author parts don't use this. It stores `projects/{id}/parts/{id}/live/*`, so deploy the updated rules: `npx firebase-tools deploy --project YOUR_PROJECT_ID --only firestore:rules,firestore:indexes`.
- **Phone view** in the editor (default) and in the reader. Switch to "Page view" to see the real page layout.
- **Add source from DOI.** Uses the free Crossref lookup (needs internet).
- **Paper templates** when creating a project: Research paper, Thesis chapters 1–5, Lab report, Case study, Blank. Each part gets instructions and a word goal.
- **Teacher report** (project menu): a PDF showing who handled which part, drafts sent, word counts and dates.
- Motion and transitions respect "reduce motion" in the phone settings.
- **Page break** ends a whole paper and starts a new one (also in Phone view).
- **Margins** can be set for the top, bottom, left and right separately (Format > Margins).
- **Header and footer** with your own text, alignment and distance from the edge. Use `{page}` and `{pages}` for page numbers. They appear in Page view, PDF and Word downloads. The Firestore rules were updated for `sides`, `header` and `footer`, so redeploy them.
- **More writing tools:** text size for selected text, hanging indent (for references), copy and paste format, select all, copy, cut, paste, today's date, word count, read aloud. The tool bar is dark so it stays visible over white paper.
- **Chat reactions:** tap a message, then choose love, like, haha, wow, sad or angry. Reactions are stored in a `reactions` map on each chat message, so the rules must be redeployed.
- **Settings:** accent color, reduce motion, default editor view, spell check, keep screen on while writing, clear local drafts, What's new.
- **Meetings:** if the place is a link (Google Meet, Zoom), the meeting shows a Join call button.

<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Render question and answer-option LaTeX through the shared `MathText` component so exams and review screens display formulas consistently and safely.
- Original paper pages are stored per paper in `paper_pages` (image data URLs) and questions carry `source_page`; the shared `PageViewer` shows them instead of extracting diagrams. Why: keeps figures exact without cropping.
- Keep the authenticated paper-attempt library separate from the role-specific dashboard and list only published papers, so students can discover available tests without exposing drafts.

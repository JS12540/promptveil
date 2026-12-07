# Release and deployment

1. Require passing fixture, browser, agent, evaluation, packaging, and security checks on the release commit. Review the [compatibility matrix](compatibility.md) and [submission checklist](../evidence/submission-checklist.md).
2. Complete the physical-device mobile checks, desktop browser and provider-site checks, native agent checks, and live Codex relay acceptance using synthetic inputs.
3. Publish from the protected version tag. Attach the extension ZIP, CLI tarball, agent-plugin ZIP, static site ZIP, SHA-256 sums, attribution, compatibility, and evaluation results to GitHub Releases. The workflow attests the archives and verifies that the attestations match this repository, workflow, tag, and source commit before publication.
4. Deploy the site artifact with GitHub Pages and publish the PWA and demo links in release notes. Load the site, release, and evidence URLs signed out and validate the install links.
5. Keep the previous passing tagged artifact available. To roll back, deploy that artifact again and document the affected release and follow-up.

Run the packaging verification locally before pushing a release tag. Set the GitHub Pages build source to GitHub Actions. Protect version tags and configure the `release` and `github-pages` environments with allowed refs and approvers. Dispatch the workflow with `gh workflow run release.yml --ref v1.3.9 -f manual_checks_complete=true`. The workflow checks that the tag points to work on `main`, runs reusable CI, then publishes and deploys. Keep provider credentials out of fork CI, artifact paths, mock requests, and challenge records. [GitHub Pages custom workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) · [GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)

## Repository setup

- Enable private vulnerability reporting, Dependabot alerts, and the dependency graph. Use the checked-in CodeQL workflow as the advanced code scanning setup.
- Protect `main` with required Verify jobs and a code scanning rule for CodeQL. Protect tags matching `v*` against unauthorized creation or replacement. The release workflow accepts `vMAJOR.MINOR.PATCH` tags that match the version in `package.json`.
- Use PR labels `security`, `privacy`, `enhancement`, `bug`, `documentation`, and `dependencies` for generated release categories. Use `skip-changelog` for PRs that should be omitted. Suggested repository topics are `privacy`, `redaction`, `pii`, `chrome-extension`, `pwa`, `cli`, and `typescript`.

[Code scanning rules](https://docs.github.com/en/code-security/concepts/vulnerability-reporting-and-management/vulnerability-exposure) · [Generated release notes](https://docs.github.com/en/repositories/releasing-projects-on-github/automatically-generated-release-notes)

## Verify a downloaded release

From the directory with the downloaded assets, verify SHA-256 checksums. Set `release_repo` to the published GitHub repository and `release_tag` to the version you downloaded.

```sh
shasum -a 256 -c SHA256SUMS
gh attestation verify extension.zip --repo "$release_repo" \
  --signer-workflow "$release_repo/.github/workflows/release.yml" \
  --source-ref "refs/tags/$release_tag"
```

Repeat the attestation check for the site ZIP, agent-plugin ZIP, and CLI tarball. [GitHub artifact attestations](https://docs.github.com/en/actions/how-tos/secure-your-work/use-artifact-attestations/use-artifact-attestations) · [GitHub CLI verification](https://cli.github.com/manual/gh_attestation_verify)

## Vercel website deployment

Import the repository with its root as the project directory and select Node.js 22 or later. The root [Vercel configuration](../vercel.json) runs `npm run build:web` and publishes `dist/web` as static files. Vercel installs the pinned dependencies to package the local OCR runtime. For links to GitHub and its releases, enable Vercel system environment variables for a GitHub-connected project or set `GITHUB_REPOSITORY` to the GitHub owner and repository name. [Vercel static configuration](https://vercel.com/docs/project-configuration/vercel-json)

## Update Chrome and test Brave

Coding-agent hook updates do not require a Chrome Web Store upload. Submit a new browser package only when publishing extension changes; the agent hook and native installer updates in 1.3.8 and the coding-agent output-redaction update in 1.3.9 are distributed through their coding-agent integrations and GitHub package release.

1. Set the root and coding-agent package versions for a repository release. The browser extension has its own version in `apps/extension/package.json` and `apps/extension/manifest.json`; change those only when shipping extension changes. For this coding-agent-only 1.3.9 update, the extension remains at 1.3.7.
2. Build and verify the candidate. Run `npm run build` and `npm run release:check`. The Chrome upload is `dist/extension.zip`.
3. Open the existing PromptVeil item in the [Chrome Developer Dashboard](https://chrome.google.com/webstore/devconsole). Open **Package**, select **Upload new package**, and upload the entire ZIP. Confirm **1.3.7** appears on the draft and the package title reads **PromptVeil - Protect sensitive data before you share it with AI**.
4. Update **Store listing** with the image feature and the [actual extension screenshot](assets/image-guide/review-masks.png). Under **Privacy**, review the image-processing disclosure and verify that the public policy URL shows the updated text. Explain the offscreen permission as running the bundled OCR worker locally for chat attachments. Add the [automatic masking and blocking demo](image-guide.md#see-automatic-masking-and-blocking) under **Test instructions**.
5. Save the draft and select **Submit for Review**. After approval and publication, verify version 1.3.7 on the existing listing and test a clean installation or update. [Chrome update guide](https://developer.chrome.com/docs/webstore/update/)
6. In desktop Brave, open that same Chrome Web Store listing and select **Add to Brave**. In `brave://extensions/`, confirm the version and test **Attach image**, masked image export, and the chat text guard before claiming Brave compatibility. [Brave installation guide](https://brave.com/learn/using-chrome-extensions-in-brave/)

## Browser stores

The README documents the verified build inputs, listings, target-specific port requirements, and public installation steps. Store submissions follow the respective store review and release process. [Browser publication guide](../README.md#publish-the-extension)

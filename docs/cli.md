# Command-line reference

The CLI reads text from standard input or a local file and runs the scanner on your device. Use Node.js 22.18 or later. You can run the source CLI directly or install a built package.

## Run from source

From the repository root, check that the command starts.

```sh
node apps/cli/index.ts --help
```

On macOS or Linux:

```sh
printf '%s\n' 'Draft a friendly reply to a customer whose package arrived damaged. Customer ID: 48372651. Email: maya.patel@example.com. Offer a replacement or a $48 refund.' | node apps/cli/index.ts protect
```

On Windows PowerShell:

```powershell
'Draft a friendly reply to a customer whose package arrived damaged. Customer ID: 48372651. Email: maya.patel@example.com. Offer a replacement or a $48 refund.' | node apps/cli/index.ts protect
```

The protected text keeps the support request and refund and replaces the fictional ID and email.

## Install the CLI package

End users can install the packaged CLI directly from the tagged GitHub release; no repository checkout or downloaded release folder is needed. This release URL is available after v1.3.9 is published:

```sh
npm install -g https://github.com/JS12540/promptveil/releases/download/v1.3.9/promptveil-1.3.9.tgz
promptveil --help
```

For a development build, run `npm run build` from the repository root and install `./dist/cli/promptveil-1.3.9.tgz`. Windows users can use `npm.cmd` if PowerShell blocks the npm script. Update from a later release by changing both the tag and tarball version in the URL.

## Inspect a local file

Create `sample.txt` with the fictional prompt above. Use the following command to print finding types and offsets without detected values.

```sh
promptveil scan --file ./sample.txt --json
```

| Exit code | Meaning |
| --- | --- |
| 0 | The operation succeeded. |
| 2 | Protection blocked the input or a finding needs review. |
| 3 | Processing failed. |

Remove installed [coding-agent hooks](agents.md) before running `npm uninstall -g promptveil`.

## Protect an image

```sh
promptveil protect-image --file ./fixture.jpg --out ./protected.png
```

Run this command before attaching screenshots to a terminal-based coding agent. Review the output before sharing it. Exit code 2 means the image needs a manual review in the browser composer and no file was written. Exit code 3 means processing or writing failed. The output path must end in `.png` and must not already exist. See [image limits](usage.md#protect-images).
